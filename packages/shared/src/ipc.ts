import type {
  AgentRunnerId,
  AgentStreamEvent,
  FileDiffSummary,
  MissionExecution,
  StartRunResult,
  VerifyResult,
  WorktreeInfo,
} from './execution.ts';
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
  /** Starts Ollama and resolves once its server answers. Does nothing when it already runs. */
  startLocalBrain(): Promise<LocalEngineStatus>;
  /** Stops the Ollama that Fuse started. Rejects when something else started it. */
  stopLocalBrain(): Promise<LocalEngineStatus>;

  /** Most recently used first. */
  listWorkspaces(): Promise<Workspace[]>;
  /** Opens the native folder picker. Resolves to null when the user cancels. */
  addWorkspace(): Promise<Workspace | null>;

  /** Most recently updated first. */
  listMissions(): Promise<MissionSession[]>;
  /** New missions start in the `plan` stage. */
  createMission(input: CreateMissionInput): Promise<MissionSession>;
  /** Rejects with the reason from `stageBlocker` when the mission may not enter the stage. */
  updateMissionStage(input: UpdateMissionStageInput): Promise<MissionSession>;
  /** Oldest first. */
  listMissionEvents(missionId: string): Promise<MissionEvent[]>;
  /** Records a note in the mission timeline. It starts no run. */
  postMissionMessage(input: PostMissionMessageInput): Promise<MissionEvent>;

  getMissionExecution(missionId: string): Promise<MissionExecution>;

  /**
   * Starts an agent on the mission's current stage and records the prompt in the timeline.
   * Plan and spec runs only read. Build runs edit files. Other stages take no runs.
   * One run per mission at a time. Creates the mission's worktree first when it has none.
   */
  startRun(missionId: string, runnerId: AgentRunnerId, prompt: string): Promise<StartRunResult>;
  /** Resolves once the agent and everything it started have ended. Does nothing for an ended run. */
  cancelRun(runId: string): Promise<void>;
  /** Fires for every event of every run. Returns the unsubscribe function. */
  onRunEvent(listener: (event: AgentStreamEvent) => void): () => void;

  /**
   * Returns the mission's worktree, creating it and its branch when there is none.
   * Null when the workspace is not a git repository with a commit. Runs then work in the folder itself.
   */
  createWorktree(missionId: string): Promise<WorktreeInfo | null>;
  /** The mission's changes since it left the base branch, committed or not. Empty without a worktree. */
  getDiff(missionId: string): Promise<FileDiffSummary[]>;
  /**
   * Commits the worktree, brings the base branch up to it, removes the worktree and its branch, and
   * completes the mission. Rejects and leaves the base branch as it was when anything stands in the way.
   */
  commitAndMerge(missionId: string, message: string): Promise<MissionSession>;
  /** Deletes the worktree, its branch, and every change in it. Returns the mission to `plan`. */
  discardWorktree(missionId: string): Promise<MissionSession>;

  /** Runs the workspace's typecheck, build, and test scripts. Can take minutes. */
  runVerify(missionId: string): Promise<VerifyResult[]>;

  listAgents(): Promise<AgentNode[]>;

  /** For the window buttons the page draws on Windows and Linux. macOS keeps its own. */
  controlWindow(action: WindowAction): Promise<void>;

  /** Fires about every two seconds. Returns the unsubscribe function. */
  onTelemetry(listener: (snapshot: TelemetrySnapshot) => void): () => void;
}

/** The request/response half of the contract. The main process must implement every one. */
export type FuseInvokeApi = Omit<FuseIpcApi, 'onTelemetry' | 'onRunEvent'>;

export const IPC_INVOKE_CHANNELS = {
  scanHardware: 'hardware:scan',
  getLocalEngineStatus: 'localBrain:status',
  startLocalBrain: 'localBrain:start',
  stopLocalBrain: 'localBrain:stop',
  listWorkspaces: 'workspaces:list',
  addWorkspace: 'workspaces:add',
  listMissions: 'missions:list',
  createMission: 'missions:create',
  updateMissionStage: 'missions:updateStage',
  listMissionEvents: 'missions:listEvents',
  postMissionMessage: 'missions:postMessage',
  getMissionExecution: 'missions:execution',
  startRun: 'runs:start',
  cancelRun: 'runs:cancel',
  createWorktree: 'git:createWorktree',
  getDiff: 'git:getDiff',
  commitAndMerge: 'git:commitAndMerge',
  discardWorktree: 'git:discardWorktree',
  runVerify: 'verify:run',
  listAgents: 'agents:list',
  controlWindow: 'window:control',
} as const satisfies Record<keyof FuseInvokeApi, string>;

export const IPC_TELEMETRY_CHANNEL = 'telemetry:snapshot';
export const IPC_RUN_EVENT_CHANNEL = 'runs:onEvent';

declare global {
  interface Window {
    fuse: FuseIpcApi;
  }
}
