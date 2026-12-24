import { getLocalEngineStatus, listAgents, readGitBranch, scanHardware } from '@fuse/agent-core';
import {
  type FuseInvokeApi,
  type HardwareProfile,
  IPC_INVOKE_CHANNELS,
  LIFECYCLE_STAGES,
  MISSION_MESSAGE_MAX_LENGTH,
  MISSION_TITLE_MAX_LENGTH,
} from '@fuse/shared';
import { BrowserWindow, dialog, ipcMain, type OpenDialogOptions } from 'electron';
import type { Store, StoredWorkspace } from './db/index.ts';

/** Milestone 2 channels, until their handlers land. */
const notReady = async (): Promise<never> => {
  throw new Error('This is not available yet.');
};

function requireText(value: unknown, label: string, maxLength: number): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new Error(`${label} cannot be empty.`);
  if (text.length > maxLength) throw new Error(`${label} cannot be longer than ${maxLength} characters.`);
  return text;
}

async function withBranch(workspace: StoredWorkspace) {
  return { ...workspace, branch: await readGitBranch(workspace.path) };
}

export function registerIpcHandlers(store: Store): void {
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

  const handlers: FuseInvokeApi = {
    scanHardware: rescan,
    getLocalEngineStatus: engineStatus,
    listWorkspaces: () => Promise.all(store.listWorkspaces().map(withBranch)),
    addWorkspace: async () => {
      const options: OpenDialogOptions = { title: 'Add workspace', properties: ['openDirectory'] };
      const window = BrowserWindow.getAllWindows()[0];
      const { filePaths } = await (window
        ? dialog.showOpenDialog(window, options)
        : dialog.showOpenDialog(options));
      return filePaths[0] ? withBranch(store.addWorkspace(filePaths[0])) : null;
    },
    listMissions: async () => store.listMissions(),
    createMission: async ({ title, workspacePath }) =>
      store.createMission({
        title: requireText(title, 'The mission title', MISSION_TITLE_MAX_LENGTH),
        workspacePath,
      }),
    updateMissionStage: async ({ missionId, stage }) => {
      if (!LIFECYCLE_STAGES.includes(stage)) throw new Error('That lifecycle stage does not exist.');
      return store.updateMissionStage({ missionId, stage });
    },
    listMissionEvents: async (missionId) => store.listMissionEvents(missionId),
    postMissionMessage: async ({ missionId, text }) =>
      store.postMissionMessage({
        missionId,
        text: requireText(text, 'The message', MISSION_MESSAGE_MAX_LENGTH),
      }),
    startLocalBrain: notReady,
    stopLocalBrain: notReady,
    getMissionExecution: notReady,
    startRun: notReady,
    cancelRun: notReady,
    createWorktree: notReady,
    getDiff: notReady,
    commitAndMerge: notReady,
    discardWorktree: notReady,
    runVerify: notReady,
    listAgents: async () => listAgents(await engineStatus()),
    controlWindow: async (action) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (action === 'minimize') window?.minimize();
      else if (action === 'close') window?.close();
      else if (action !== 'toggle-maximize') throw new Error('That window action does not exist.');
      else if (window?.isMaximized()) window.unmaximize();
      else window?.maximize();
    },
  };

  for (const method of Object.keys(IPC_INVOKE_CHANNELS) as (keyof FuseInvokeApi)[]) {
    const handler = handlers[method] as (...args: unknown[]) => Promise<unknown>;
    ipcMain.handle(IPC_INVOKE_CHANNELS[method], (_event, ...args: unknown[]) => handler(...args));
  }
}
