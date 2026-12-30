import type { FuseAuthApi, FuseAuthInvokeApi } from './auth.ts';
import type { DirectorDispatchResult, SendDirectorOrderInput } from './director.ts';
import type { GrantEnginePermissionInput } from './engine.ts';
import type {
  AgentStreamEvent,
  FileDiffSummary,
  MissionExecution,
  RunRecord,
  VerifyResult,
  WorktreeInfo,
} from './execution.ts';
import type { FusePersonasApi } from './fuse-network.ts';
import type { HardwareProfile } from './hardware.ts';
import type {
  MissionEvent,
  MissionSession,
  SendMissionMessageInput,
  UpdateMissionStageInput,
  Workspace,
} from './mission.ts';
import type { DecisionRecord, FuseOverview, UsageRange, UsageRecord } from './overview.ts';
import type { MentorSession, SendMentorMessageInput, StartMentorInput } from './spec-checkpoints.ts';
import type { TelemetrySnapshot } from './telemetry.ts';
import type { TokenUsageSummary } from './token-usage.ts';

export type WindowAction = 'minimize' | 'toggle-maximize' | 'close';

/**
 * The only surface between the renderer and the main process, exposed as `window.fuse`.
 * Every promise rejects with a readable Error when the request is invalid or fails.
 */
export interface FuseIpcApi {
  auth: FuseAuthApi;
  /** The three names the user knows Fuse by. */
  personas: FusePersonasApi;

  /** Runs a fresh scan. Can take a few seconds. */
  scanHardware(): Promise<HardwareProfile>;
  getTokenUsage(): Promise<TokenUsageSummary>;
  cancelSite(id: string): Promise<void>;
  generateSite(id: string, direction: string, context?: string): Promise<string>;
  /** All missions and runs, for the pages. Reads the database only: no git, no project folder. */
  getOverview(): Promise<FuseOverview>;
  /** Every settled point of every spec, newest first. Reads the database only. */
  listDecisions(): Promise<DecisionRecord[]>;
  /** Today and the calendar days before it, oldest first. A day without an answer has no record. */
  getUsageHistory(days: UsageRange): Promise<UsageRecord[]>;
  /** The order, the prompt, and the output of one run. Reads the database only. */
  getRunRecord(runId: string): Promise<RunRecord>;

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
   * Sends the first message to the Mentor, and creates a mission in the `plan` stage once it has answered.
   * Creates nothing when it rejects.
   */
  startMentor(input: StartMentorInput): Promise<MentorSession>;
  /** Starts the conversation first for a mission from before Fuse had specs. */
  getMentorSession(missionId: string): Promise<MentorSession>;
  /**
   * Resolves with the Mentor's reply and the updated spec, and moves the mission to `spec` once the checkpoints
   * of `plan` are done. Rejects after the lock, and when no reply comes: the message is then not kept.
   */
  sendMentorMessage(input: SendMentorMessageInput): Promise<MentorSession>;
  /**
   * Stops the reply that a persona is writing in the mission, whose request then rejects. Does nothing when there
   * is none. Null stands for the conversation that has no mission yet.
   */
  cancelReply(missionId: string | null): Promise<void>;
  /** Locks the spec for good. Rejects before checkpoint 11. */
  lockSpec(missionId: string): Promise<MentorSession>;

  /**
   * Stores the user's permission to build, and opens `build`. Rejects before the spec is locked, and when a
   * permission that a build needs is off.
   */
  grantEnginePermission(input: GrantEnginePermissionInput): Promise<MissionSession>;
  /**
   * Talks to Fuse Agent, in `build` only. When the message asks for work, this turns it into a prompt, starts the
   * run, and records both. One run per mission at a time. Creates the mission's worktree when it has none.
   */
  sendDirectorOrder(input: SendDirectorOrderInput): Promise<DirectorDispatchResult>;

  /** Stops the mission's run, deletes its worktree and branch and everything on record, and returns what is left. */
  deleteMission(missionId: string): Promise<MissionSession[]>;
  /** For the stage gates only. Rejects with the reason from `stageBlocker` for a move that no gate allows. */
  updateMissionStage(input: UpdateMissionStageInput): Promise<MissionSession>;
  /** Oldest first. */
  listMissionEvents(missionId: string): Promise<MissionEvent[]>;
  /** Talks to Fuse Bot, in `verify` and `ship` only. Resolves once the message and the reply are on record. */
  sendMissionMessage(input: SendMissionMessageInput): Promise<void>;

  getMissionExecution(missionId: string): Promise<MissionExecution>;

  /** Resolves once the agent and everything it started have ended. Does nothing for an ended run. */
  cancelRun(runId: string): Promise<void>;
  /** Fires for every event of every run. Returns the unsubscribe function. */
  onRunEvent(listener: (event: AgentStreamEvent) => void): () => void;

  /**
   * Returns the mission's worktree, creating it and its branch when there is none. Needs the permission to build.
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
  /** Deletes the worktree, its branch, and every change in it. Returns the mission to `build`. */
  discardWorktree(missionId: string): Promise<MissionSession>;

  /** Runs the workspace's typecheck, build, and test scripts. Can take minutes. */
  runVerify(missionId: string): Promise<VerifyResult[]>;

  /** For the window buttons the page draws on Windows and Linux. macOS keeps its own. */
  controlWindow(action: WindowAction): Promise<void>;

  /** Fires about every two seconds. Returns the unsubscribe function. */
  onTelemetry(listener: (snapshot: TelemetrySnapshot) => void): () => void;
}

/** The request/response half of the contract. The main process must implement every one. */
export type FuseInvokeApi = Omit<FuseIpcApi, 'auth' | 'personas' | 'onTelemetry' | 'onRunEvent'>;

export const IPC_INVOKE_CHANNELS = {
  scanHardware: 'hardware:scan',
  getTokenUsage: 'usage:summary',
  cancelSite: 'site:cancel',
  generateSite: 'site:generate',
  getOverview: 'overview:get',
  listDecisions: 'overview:decisions',
  getUsageHistory: 'usage:history',
  getRunRecord: 'runs:record',
  listWorkspaces: 'workspaces:list',
  addWorkspace: 'workspaces:add',
  deleteWorkspace: 'workspaces:delete',
  listMissions: 'missions:list',
  startMentor: 'mentor:start',
  getMentorSession: 'mentor:session',
  sendMentorMessage: 'mentor:send',
  cancelReply: 'personas:cancelReply',
  lockSpec: 'spec:lock',
  grantEnginePermission: 'engine:grantPermission',
  sendDirectorOrder: 'director:sendOrder',
  deleteMission: 'missions:delete',
  updateMissionStage: 'missions:updateStage',
  listMissionEvents: 'missions:listEvents',
  sendMissionMessage: 'missions:sendMessage',
  getMissionExecution: 'missions:execution',
  cancelRun: 'runs:cancel',
  createWorktree: 'git:createWorktree',
  getDiff: 'git:getDiff',
  commitAndMerge: 'git:commitAndMerge',
  discardWorktree: 'git:discardWorktree',
  runVerify: 'verify:run',
  controlWindow: 'window:control',
} as const satisfies Record<keyof FuseInvokeApi, string>;

export const IPC_AUTH_CHANNELS = {
  isMock: 'auth:isMock',
  startOAuth: 'auth:startOAuth',
  getItem: 'auth:getItem',
  setItem: 'auth:setItem',
  removeItem: 'auth:removeItem',
} as const satisfies Record<keyof FuseAuthInvokeApi, string>;

export const IPC_PERSONA_CHANNELS = {
  list: 'personas:list',
  rename: 'personas:rename',
  resetNames: 'personas:resetNames',
} as const satisfies Record<keyof FusePersonasApi, string>;

export const IPC_AUTH_CALLBACK_CHANNEL = 'auth:onCallback';
export const IPC_TELEMETRY_CHANNEL = 'telemetry:snapshot';
export const IPC_RUN_EVENT_CHANNEL = 'runs:onEvent';

declare global {
  interface Window {
    fuse: FuseIpcApi;
  }
}
