import {
  findExecutable,
  getLocalEngineStatus,
  listAgents,
  readGitBranch,
  scanHardware,
  startOllama,
  stopOllama,
} from '@fuse/agent-core';
import {
  type EngineConfig,
  type FuseAuthInvokeApi,
  type FuseInvokeApi,
  type FuseManagedInvokeApi,
  type FusePersonasApi,
  type HardwareProfile,
  IPC_AUTH_CHANNELS,
  IPC_INVOKE_CHANNELS,
  IPC_KEY_UPDATE_CHANNEL,
  IPC_MANAGED_API_CHANNELS,
  IPC_PERSONA_CHANNELS,
  IPC_RUN_EVENT_CHANNEL,
  LIFECYCLE_STAGES,
  MISSION_MESSAGE_MAX_LENGTH,
} from '@fuse/shared';
import { BrowserWindow, dialog, ipcMain, type OpenDialogOptions, safeStorage } from 'electron';
import type { Store, StoredWorkspace } from './db/index.ts';
import { createEngineRunner } from './engines.ts';
import { createExecution } from './execution.ts';
import { createManagedApi } from './managed-api.ts';
import { createManagedApiStore } from './managed-api-store.ts';
import { createMentor } from './mentor.ts';
import { createPersonas } from './personas.ts';
import { createAuthHandlers, systemCipher } from './sign-in.ts';
import { requireText } from './text.ts';

/** Registers one handler per method. The two maps have the same keys, which the compiler checks. */
function handleAll<Api extends object>(channels: Record<keyof Api, string>, handlers: Api): void {
  for (const method of Object.keys(channels) as (keyof Api)[]) {
    const handler = handlers[method] as (...args: unknown[]) => Promise<unknown>;
    ipcMain.handle(channels[method], (_event, ...args: unknown[]) => handler(...args));
  }
}

/** On Linux without a keyring, Electron "encrypts" with a password that is the same everywhere. That is no vault. */
const hasKeyring = () => process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text';

function sendToPage(channel: string, payload: object): void {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload);
}

export interface Services {
  /** Ends every agent, check, and reply. Call it before Fuse quits. */
  shutdown(): Promise<void>;
}

export function registerIpcHandlers(store: Store, showWindow: () => void): Services {
  let scan: Promise<HardwareProfile> | null = null;
  let scanning = false;

  /** Requests that arrive during a scan share it. */
  function rescan(): Promise<HardwareProfile> {
    if (scan && scanning) return scan;
    scanning = true;
    scan = scanHardware()
      .then((profile) => {
        store.saveHardwareScan(profile);
        return profile;
      })
      .catch((error: unknown) => {
        scan = null;
        throw error;
      })
      .finally(() => {
        scanning = false;
      });
    return scan;
  }

  const engineStatus = async () => getLocalEngineStatus(await (scan ?? rescan()));

  const managedApi = createManagedApi(createManagedApiStore(store.db, hasKeyring() ? systemCipher() : null), (update) =>
    sendToPage(IPC_KEY_UPDATE_CHANNEL, update),
  );
  const createRunner = (config: EngineConfig) => createEngineRunner(config, engineStatus, managedApi.provider);
  const mentor = createMentor({ store, createRunner });
  const execution = createExecution({
    store,
    createRunner,
    planOrder: managedApi.planOrder,
    send: (event) => sendToPage(IPC_RUN_EVENT_CHANNEL, event),
  });

  /** Reading the branch runs git in the folder, so it waits until the user has approved an engine there. */
  async function withBranch(workspace: StoredWorkspace) {
    return { ...workspace, branch: store.isWorkspaceApproved(workspace.path) ? await readGitBranch(workspace.path) : null };
  }

  const listWorkspaces = () => Promise.all(store.listWorkspaces().map(withBranch));

  const handlers: FuseInvokeApi = {
    scanHardware: rescan,
    getLocalEngineStatus: engineStatus,
    startLocalBrain: async () => {
      await startOllama();
      return engineStatus();
    },
    stopLocalBrain: async () => {
      if (execution.missionOf('local-brain')) throw new Error('Stop the Local Brain run first.');
      if (mentor.isAnswering('local-brain')) throw new Error('Wait until the mentor has answered.');
      await stopOllama();
      return engineStatus();
    },
    listWorkspaces,
    addWorkspace: async () => {
      const options: OpenDialogOptions = { title: 'Add workspace', properties: ['openDirectory'] };
      const window = BrowserWindow.getAllWindows()[0];
      const { filePaths } = await (window
        ? dialog.showOpenDialog(window, options)
        : dialog.showOpenDialog(options));
      return filePaths[0] ? withBranch(store.addWorkspace(filePaths[0])) : null;
    },
    deleteWorkspace: async (workspaceId) => {
      const missions = store.listMissions().filter(({ workspacePath }) => workspacePath === workspaceId);
      await Promise.all(missions.map(({ id }) => mentor.cancel(id)));
      await execution.deleteWorkspace(workspaceId);
      return listWorkspaces();
    },
    listMissions: async () => store.listMissions(),
    startMentor: mentor.start,
    getMentorSession: mentor.getSession,
    sendMentorMessage: mentor.send,
    cancelMentorTurn: mentor.cancel,
    setMentorEngine: mentor.setEngine,
    lockSpec: mentor.lockSpec,
    grantEnginePermission: execution.grantEngine,
    // Only looks at PATH. OpenCode is not started to find out.
    checkOpenCode: async () => {
      const path = await findExecutable('opencode');
      return { installed: path !== null, path };
    },
    sendDirectorOrder: execution.sendOrder,
    deleteMission: async (missionId) => {
      await mentor.cancel(missionId);
      return execution.deleteMission(missionId);
    },
    updateMissionStage: async ({ missionId, stage }) => {
      if (!LIFECYCLE_STAGES.includes(stage)) throw new Error('That lifecycle stage does not exist.');
      return execution.updateStage(missionId, stage);
    },
    listMissionEvents: async (missionId) => store.listMissionEvents(missionId),
    postMissionMessage: async ({ missionId, text }) =>
      store.postMissionMessage({
        missionId,
        text: requireText(text, 'The message', MISSION_MESSAGE_MAX_LENGTH),
      }),
    getMissionExecution: execution.getExecution,
    cancelRun: execution.cancelRun,
    createWorktree: execution.createWorktree,
    getDiff: execution.getDiff,
    commitAndMerge: execution.commitAndMerge,
    discardWorktree: execution.discardWorktree,
    runVerify: execution.runVerify,
    listAgents: async () =>
      (await listAgents(await engineStatus())).map((agent) => {
        const missionId = execution.missionOf(agent.provider);
        return missionId ? { ...agent, status: 'running', missionId } : agent;
      }),
    controlWindow: async (action) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (action === 'minimize') window?.minimize();
      else if (action === 'close') window?.close();
      else if (action !== 'toggle-maximize') throw new Error('That window action does not exist.');
      else if (window?.isMaximized()) window.unmaximize();
      else window?.maximize();
    },
  };

  handleAll<FuseInvokeApi>(IPC_INVOKE_CHANNELS, handlers);
  handleAll<FuseManagedInvokeApi>(IPC_MANAGED_API_CHANNELS, managedApi.handlers);
  handleAll<FusePersonasApi>(IPC_PERSONA_CHANNELS, createPersonas(store));
  handleAll<FuseAuthInvokeApi>(IPC_AUTH_CHANNELS, createAuthHandlers(showWindow));
  return {
    async shutdown() {
      await Promise.all([mentor.shutdown(), execution.shutdown()]);
    },
  };
}
