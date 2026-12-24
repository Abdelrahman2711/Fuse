import {
  type AuthCallback,
  type FuseAuthInvokeApi,
  type FuseInvokeApi,
  type FuseIpcApi,
  type FuseManagedInvokeApi,
  type FusePersonasApi,
  type AgentStreamEvent,
  IPC_AUTH_CALLBACK_CHANNEL,
  IPC_AUTH_CHANNELS,
  IPC_INVOKE_CHANNELS,
  IPC_KEY_UPDATE_CHANNEL,
  IPC_MANAGED_API_CHANNELS,
  IPC_PERSONA_CHANNELS,
  IPC_RUN_EVENT_CHANNEL,
  IPC_TELEMETRY_CHANNEL,
  type KeyUpdate,
  type TelemetrySnapshot,
} from '@fuse/shared';
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';

const invoke =
  <Method extends keyof FuseInvokeApi>(method: Method) =>
  (...args: Parameters<FuseInvokeApi[Method]>) =>
    ipcRenderer.invoke(IPC_INVOKE_CHANNELS[method], ...args);

const invokeAuth =
  <Method extends keyof FuseAuthInvokeApi>(method: Method) =>
  (...args: Parameters<FuseAuthInvokeApi[Method]>) =>
    ipcRenderer.invoke(IPC_AUTH_CHANNELS[method], ...args);

const invokeManaged =
  <Method extends keyof FuseManagedInvokeApi>(method: Method) =>
  (...args: Parameters<FuseManagedInvokeApi[Method]>) =>
    ipcRenderer.invoke(IPC_MANAGED_API_CHANNELS[method], ...args);

const invokePersonas =
  <Method extends keyof FusePersonasApi>(method: Method) =>
  (...args: Parameters<FusePersonasApi[Method]>) =>
    ipcRenderer.invoke(IPC_PERSONA_CHANNELS[method], ...args);

/** Forwards one push channel and returns the unsubscribe function. */
const subscribe =
  <Payload>(channel: string) =>
  (listener: (payload: Payload) => void) => {
    const handler = (_event: IpcRendererEvent, payload: Payload) => listener(payload);
    ipcRenderer.on(channel, handler);
    return () => {
      ipcRenderer.off(channel, handler);
    };
  };

const api: FuseIpcApi = {
  auth: {
    startOAuth: invokeAuth('startOAuth'),
    onCallback: subscribe<AuthCallback>(IPC_AUTH_CALLBACK_CHANNEL),
    getItem: invokeAuth('getItem'),
    setItem: invokeAuth('setItem'),
    removeItem: invokeAuth('removeItem'),
  },
  managedApi: {
    importKeys: invokeManaged('importKeys'),
    listKeys: invokeManaged('listKeys'),
    removeKey: invokeManaged('removeKey'),
    toggleKey: invokeManaged('toggleKey'),
    verifyPool: invokeManaged('verifyPool'),
    getUsageSummary: invokeManaged('getUsageSummary'),
    onKeyUpdate: subscribe<KeyUpdate>(IPC_KEY_UPDATE_CHANNEL),
  },
  personas: {
    list: invokePersonas('list'),
    rename: invokePersonas('rename'),
    resetNames: invokePersonas('resetNames'),
  },
  scanHardware: invoke('scanHardware'),
  getLocalEngineStatus: invoke('getLocalEngineStatus'),
  listWorkspaces: invoke('listWorkspaces'),
  addWorkspace: invoke('addWorkspace'),
  deleteWorkspace: invoke('deleteWorkspace'),
  listMissions: invoke('listMissions'),
  startMentor: invoke('startMentor'),
  getMentorSession: invoke('getMentorSession'),
  sendMentorMessage: invoke('sendMentorMessage'),
  cancelMentorTurn: invoke('cancelMentorTurn'),
  setMentorEngine: invoke('setMentorEngine'),
  lockSpec: invoke('lockSpec'),
  grantEnginePermission: invoke('grantEnginePermission'),
  checkOpenCode: invoke('checkOpenCode'),
  sendDirectorOrder: invoke('sendDirectorOrder'),
  deleteMission: invoke('deleteMission'),
  updateMissionStage: invoke('updateMissionStage'),
  listMissionEvents: invoke('listMissionEvents'),
  postMissionMessage: invoke('postMissionMessage'),
  startLocalBrain: invoke('startLocalBrain'),
  stopLocalBrain: invoke('stopLocalBrain'),
  getMissionExecution: invoke('getMissionExecution'),
  cancelRun: invoke('cancelRun'),
  createWorktree: invoke('createWorktree'),
  getDiff: invoke('getDiff'),
  commitAndMerge: invoke('commitAndMerge'),
  discardWorktree: invoke('discardWorktree'),
  runVerify: invoke('runVerify'),
  listAgents: invoke('listAgents'),
  controlWindow: invoke('controlWindow'),
  onRunEvent: subscribe<AgentStreamEvent>(IPC_RUN_EVENT_CHANNEL),
  onTelemetry: subscribe<TelemetrySnapshot>(IPC_TELEMETRY_CHANNEL),
};

contextBridge.exposeInMainWorld('fuse', api);
