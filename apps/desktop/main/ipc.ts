import { createManagedRunner, createProxyClient, readGitBranch, scanHardware } from '@fuse/agent-core';
import {
  DEFAULT_PERSONAS,
  type FuseAuthInvokeApi,
  type FuseInvokeApi,
  type FusePersonasApi,
  type HardwareProfile,
  IPC_AUTH_CHANNELS,
  IPC_INVOKE_CHANNELS,
  IPC_PERSONA_CHANNELS,
  IPC_RUN_EVENT_CHANNEL,
  LIFECYCLE_STAGES,
} from '@fuse/shared';
import { BrowserWindow, dialog, ipcMain, type OpenDialogOptions } from 'electron';
import type { Store, StoredWorkspace } from './db/index.ts';
import { createExecution } from './execution.ts';
import { mockChat, demoRunner } from './local-mock.ts';
import { createMentor } from './mentor.ts';
import { readOverview } from './overview.ts';
import { createPersonas } from './personas.ts';
import { createAuthHandlers } from './sign-in.ts';

/** Registers one handler per method. The two maps have the same keys, which the compiler checks. */
function handleAll<Api extends object>(channels: Record<keyof Api, string>, handlers: Api): void {
  for (const method of Object.keys(channels) as (keyof Api)[]) {
    const handler = handlers[method] as (...args: unknown[]) => Promise<unknown>;
    ipcMain.handle(channels[method], (_event, ...args: unknown[]) => handler(...args));
  }
}

function sendToPage(channel: string, payload: object): void {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload);
}

export interface Services {
  /** Ends every build, check, and reply. Call it before Fuse quits. */
  shutdown(): Promise<void>;
}

export async function registerIpcHandlers(store: Store, showWindow: () => void, mock: boolean): Promise<Services> {
  const auth = await createAuthHandlers(showWindow, mock);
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

  const ask = createProxyClient({
    // The variable of the shell wins, so that a build can be pointed at a proxy on this PC.
    ...(mock && { fetch: mockChat }),
    url: mock ? 'http://127.0.0.1' : process.env.FUSE_PROXY_URL ?? import.meta.env.VITE_FUSE_PROXY_URL ?? '',
    clientId: store.getClientId(),
    personaName: (id) => store.listPersonaNames().get(id) ?? DEFAULT_PERSONAS[id].defaultName,
    onUsage: store.addTokenUsage,
  });
  const mentor = createMentor({ store, ask });
  const execution = createExecution({
    store,
    ask,
    runner: mock ? demoRunner : createManagedRunner(ask),
    send: (event) => sendToPage(IPC_RUN_EVENT_CHANNEL, event),
  });

  /** Reading the branch runs git in the folder, so it waits until the user has allowed a build there. */
  async function withBranch(workspace: StoredWorkspace) {
    return { ...workspace, branch: store.isWorkspaceApproved(workspace.path) ? await readGitBranch(workspace.path) : null };
  }

  const listWorkspaces = () => Promise.all(store.listWorkspaces().map(withBranch));

  const handlers: FuseInvokeApi = {
    scanHardware: rescan,
    getTokenUsage: async () => store.getTokenUsage(),
    getOverview: async () => readOverview(store),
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
    cancelReply: async (missionId) => {
      await Promise.all([mentor.cancel(missionId), missionId !== null && execution.cancelReply(missionId)]);
    },
    lockSpec: mentor.lockSpec,
    grantEnginePermission: execution.grantEngine,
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
    sendMissionMessage: execution.sendMessage,
    getMissionExecution: execution.getExecution,
    cancelRun: execution.cancelRun,
    createWorktree: execution.createWorktree,
    getDiff: execution.getDiff,
    commitAndMerge: execution.commitAndMerge,
    discardWorktree: execution.discardWorktree,
    runVerify: execution.runVerify,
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
  handleAll<FusePersonasApi>(IPC_PERSONA_CHANNELS, createPersonas(store));
  handleAll<FuseAuthInvokeApi>(IPC_AUTH_CHANNELS, auth);
  return {
    async shutdown() {
      await Promise.all([mentor.shutdown(), execution.shutdown()]);
    },
  };
}
