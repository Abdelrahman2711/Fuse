import {
  type FuseIpcApi,
  IPC_INVOKE_CHANNELS,
  IPC_TELEMETRY_CHANNEL,
  type TelemetrySnapshot,
} from '@fuse/shared';
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

const api: FuseIpcApi = {
  scanHardware: () => ipcRenderer.invoke(IPC_INVOKE_CHANNELS.scanHardware),
  getLocalEngineStatus: () => ipcRenderer.invoke(IPC_INVOKE_CHANNELS.getLocalEngineStatus),
  listMissions: () => ipcRenderer.invoke(IPC_INVOKE_CHANNELS.listMissions),
  listAgents: () => ipcRenderer.invoke(IPC_INVOKE_CHANNELS.listAgents),
  onTelemetry: (listener) => {
    const handler = (_event: IpcRendererEvent, snapshot: TelemetrySnapshot) => listener(snapshot);
    ipcRenderer.on(IPC_TELEMETRY_CHANNEL, handler);
    return () => {
      ipcRenderer.off(IPC_TELEMETRY_CHANNEL, handler);
    };
  },
};

contextBridge.exposeInMainWorld('fuse', api);
