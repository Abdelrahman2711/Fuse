import type { HardwareProfile } from './hardware.ts';
import type { LocalEngineStatus } from './local-engine.ts';
import type {
  AgentNode,
  CreateMissionInput,
  MissionEvent,
  MissionSession,
  PostMissionMessageInput,
  UpdateMissionStageInput,
  Workspace,
} from './mission.ts';
import type { TelemetrySnapshot } from './telemetry.ts';

export type WindowAction = 'minimize' | 'toggle-maximize' | 'close';

/**
 * The only surface between the renderer and the main process, exposed as `window.fuse`.
 * Every promise rejects with a readable Error when the request is invalid or fails.
 */
export interface FuseIpcApi {
  /** Runs a fresh scan. Can take a few seconds. */
  scanHardware(): Promise<HardwareProfile>;
  getLocalEngineStatus(): Promise<LocalEngineStatus>;

  /** Most recently used first. */
  listWorkspaces(): Promise<Workspace[]>;
  /** Opens the native folder picker. Resolves to null when the user cancels. */
  addWorkspace(): Promise<Workspace | null>;

  /** Most recently updated first. */
  listMissions(): Promise<MissionSession[]>;
  /** New missions start in the `plan` stage. */
  createMission(input: CreateMissionInput): Promise<MissionSession>;
  updateMissionStage(input: UpdateMissionStageInput): Promise<MissionSession>;
  /** Oldest first. */
  listMissionEvents(missionId: string): Promise<MissionEvent[]>;
  /** Records the user's message in the mission timeline. No agent acts on it yet. */
  postMissionMessage(input: PostMissionMessageInput): Promise<MissionEvent>;

  listAgents(): Promise<AgentNode[]>;

  /** For the window buttons the page draws on Windows and Linux. macOS keeps its own. */
  controlWindow(action: WindowAction): Promise<void>;

  /** Fires about every two seconds. Returns the unsubscribe function. */
  onTelemetry(listener: (snapshot: TelemetrySnapshot) => void): () => void;
}

/** The request/response half of the contract. The main process must implement every one. */
export type FuseInvokeApi = Omit<FuseIpcApi, 'onTelemetry'>;

export const IPC_INVOKE_CHANNELS = {
  scanHardware: 'hardware:scan',
  getLocalEngineStatus: 'localBrain:status',
  listWorkspaces: 'workspaces:list',
  addWorkspace: 'workspaces:add',
  listMissions: 'missions:list',
  createMission: 'missions:create',
  updateMissionStage: 'missions:updateStage',
  listMissionEvents: 'missions:listEvents',
  postMissionMessage: 'missions:postMessage',
  listAgents: 'agents:list',
  controlWindow: 'window:control',
} as const satisfies Record<keyof FuseInvokeApi, string>;

export const IPC_TELEMETRY_CHANNEL = 'telemetry:snapshot';

declare global {
  interface Window {
    fuse: FuseIpcApi;
  }
}
