import { getLocalEngineStatus, scanHardware } from '@fuse/agent-core';
import { type FuseInvokeApi, IPC_INVOKE_CHANNELS } from '@fuse/shared';
import { ipcMain } from 'electron';

const handlers: FuseInvokeApi = {
  scanHardware,
  getLocalEngineStatus,
  // shortcut: always empty, replace when mission persistence and agent connections land.
  listMissions: async () => [],
  listAgents: async () => [],
};

export function registerIpcHandlers(): void {
  for (const method of Object.keys(IPC_INVOKE_CHANNELS) as (keyof FuseInvokeApi)[]) {
    ipcMain.handle(IPC_INVOKE_CHANNELS[method], () => handlers[method]());
  }
}
