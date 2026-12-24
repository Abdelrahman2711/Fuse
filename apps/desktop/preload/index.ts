import {
  type FuseInvokeApi,
  type FuseIpcApi,
  IPC_INVOKE_CHANNELS,
  IPC_TELEMETRY_CHANNEL,
  type TelemetrySnapshot,
} from '@fuse/shared';
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

const invoke =
  <Method extends keyof FuseInvokeApi>(method: Method) =>
  (...args: Parameters<FuseInvokeApi[Method]>) =>
    ipcRenderer.invoke(IPC_INVOKE_CHANNELS[method], ...args);

const api: FuseIpcApi = {
  scanHardware: invoke('scanHardware'),
  getLocalEngineStatus: invoke('getLocalEngineStatus'),
  listWorkspaces: invoke('listWorkspaces'),
  addWorkspace: invoke('addWorkspace'),
  listMissions: invoke('listMissions'),
  createMission: invoke('createMission'),
  updateMissionStage: invoke('updateMissionStage'),
  listMissionEvents: invoke('listMissionEvents'),
  postMissionMessage: invoke('postMissionMessage'),
  listAgents: invoke('listAgents'),
  controlWindow: invoke('controlWindow'),
  onTelemetry: (listener) => {
    const handler = (_event: IpcRendererEvent, snapshot: TelemetrySnapshot) => listener(snapshot);
    ipcRenderer.on(IPC_TELEMETRY_CHANNEL, handler);
    return () => {
      ipcRenderer.off(IPC_TELEMETRY_CHANNEL, handler);
    };
  },
};

contextBridge.exposeInMainWorld('fuse', api);
