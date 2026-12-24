import type { FuseAuthApi, FuseAuthInvokeApi } from './auth.ts';
import type { DirectorDispatchResult, SendDirectorOrderInput } from './director.ts';
import type { GrantEnginePermissionInput, OpenCodeStatus, SetMentorEngineInput } from './engine.ts';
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
import type { AskIntakeQuestionsInput, IntakeQuestions } from './intake.ts';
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
import type { MentorSession, SendMentorMessageInput, StartMentorInput } from './spec-checkpoints.ts';
import type { TelemetrySnapshot } from './telemetry.ts';

export type WindowAction = 'minimize' | 'toggle-maximize' | 'close';

/**
 * The only surface between the renderer and the main process, exposed as `window.fuse`.
 * Every promise rejects with a readable Error when the request is invalid or fails.
 */
export interface FuseIpcApi {
  auth: FuseAuthApi;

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
  /**
   * Stops the workspace's runs, removes it and its missions from Fuse, and returns what is left.
   * Never touches the folder, so worktrees in it stay too. `workspaceId` is the workspace's path.
   */
  deleteWorkspace(workspaceId: string): Promise<Workspace[]>;

  /** Most recently updated first. */
  listMissions(): Promise<MissionSession[]>;
  /**
   * Asks an agent for three or four questions about an idea. It only reads the workspace.
   * Resolves to standard questions when the agent cannot answer. Rejects when it is cancelled.
   */
  askIntakeQuestions(input: AskIntakeQuestionsInput): Promise<IntakeQuestions>;
  cancelIntakeQuestions(): Promise<void>;
  /** New missions start in the `plan` stage. The brief becomes the first entry of the timeline. */
  createMission(input: CreateMissionInput): Promise<MissionSession>;
  /** Creates a mission in the `plan` stage from an idea. The mentor's first question is already in the answer. */
  startMentor(input: StartMentorInput): Promise<MentorSession>;
  /** Starts the conversation first for a mission from before Fuse had specs. */
  getMentorSession(missionId: string): Promise<MentorSession>;
  /**
   * Answers the mentor. Resolves with the mentor's reply and the updated spec, and moves the mission to
   * `spec` after checkpoint 5. Rejects after the lock, and when the turn is cancelled: the message is then not kept.
   */
  sendMentorMessage(input: SendMentorMessageInput): Promise<MentorSession>;
  /** Stops the engine that writes the mentor's reply. Does nothing when none does. */
  cancelMentorTurn(missionId: string): Promise<void>;
  /** The user's explicit choice of who writes the mentor's side. The engine gets no folder and no tools. */
  setMentorEngine(input: SetMentorEngineInput): Promise<MentorSession>;
  /** Locks the spec for good. Rejects before checkpoint 11. */
  lockSpec(missionId: string): Promise<MentorSession>;

  /**
   * Stores the user's approval of a build engine, which replaces the one before it, and opens `build`.
   * Rejects before the spec is locked, and when a permission that a build needs is off.
   */
  grantEnginePermission(input: GrantEnginePermissionInput): Promise<MissionSession>;
  checkOpenCode(): Promise<OpenCodeStatus>;
  /** Turns an order in plain English into a prompt for the approved engine, and starts it. */
  sendDirectorOrder(input: SendDirectorOrderInput): Promise<DirectorDispatchResult>;

  /** Stops the mission's run, deletes its worktree and branch and everything on record, and returns what is left. */
  deleteMission(missionId: string): Promise<MissionSession[]>;
  /** For the stage gates only. Rejects with the reason from `stageBlocker` for a move that no gate allows. */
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
export type FuseInvokeApi = Omit<FuseIpcApi, 'auth' | 'onTelemetry' | 'onRunEvent'>;

export const IPC_INVOKE_CHANNELS = {
  scanHardware: 'hardware:scan',
  getLocalEngineStatus: 'localBrain:status',
  startLocalBrain: 'localBrain:start',
  stopLocalBrain: 'localBrain:stop',
  listWorkspaces: 'workspaces:list',
  addWorkspace: 'workspaces:add',
  deleteWorkspace: 'workspaces:delete',
  listMissions: 'missions:list',
  askIntakeQuestions: 'intake:ask',
  cancelIntakeQuestions: 'intake:cancel',
  createMission: 'missions:create',
  startMentor: 'mentor:start',
  getMentorSession: 'mentor:session',
  sendMentorMessage: 'mentor:send',
  cancelMentorTurn: 'mentor:cancel',
  setMentorEngine: 'mentor:setEngine',
  lockSpec: 'spec:lock',
  grantEnginePermission: 'engine:grantPermission',
  checkOpenCode: 'engine:checkOpenCode',
  sendDirectorOrder: 'director:sendOrder',
  deleteMission: 'missions:delete',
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

export const IPC_AUTH_CHANNELS = {
  startOAuth: 'auth:startOAuth',
  getItem: 'auth:getItem',
  setItem: 'auth:setItem',
  removeItem: 'auth:removeItem',
} as const satisfies Record<keyof FuseAuthInvokeApi, string>;

export const IPC_AUTH_CALLBACK_CHANNEL = 'auth:onCallback';
export const IPC_TELEMETRY_CHANNEL = 'telemetry:snapshot';
export const IPC_RUN_EVENT_CHANNEL = 'runs:onEvent';

declare global {
  interface Window {
    fuse: FuseIpcApi;
  }
}
