import type { DirectorDispatch } from './director.ts';
import type { BuildEngine } from './engine.ts';
import type { LifecycleStage } from './mission.ts';
import type { MissionSpec } from './spec-checkpoints.ts';

/** `cli` is any other command-line agent the user connected. */
export type AgentRunnerId = 'claude' | 'opencode' | 'cli' | 'antigravity' | 'local-brain' | 'managed-api';

export type AgentStreamEventType = 'status' | 'text' | 'tool_use' | 'terminal' | 'diff' | 'error' | 'done';

/**
 * One step of a run. Every run ends with exactly one `done` or `error`, and nothing follows it.
 *
 * What `content` holds, by type:
 * - `status`: a short line about the run, such as "Loading qwen3.5:4b"
 * - `text`: a piece of the answer. Append consecutive pieces as they are, with nothing between them.
 * - `tool_use`: what the agent does, such as "Edit" or "npm test". `filePath` names the file, if any.
 * - `terminal`: output of a command
 * - `diff`: a unified diff of one file, named by `filePath`
 * - `error`: a readable message that says what to do next
 * - `done`: empty after a finished run, "Stopped" after a cancelled one
 */
export interface AgentStreamEvent {
  missionId: string;
  runId: string;
  runnerId: AgentRunnerId;
  type: AgentStreamEventType;
  content: string;
  /** Relative to the folder the run works in, with forward slashes. */
  filePath?: string;
  /** Epoch milliseconds. */
  timestamp: number;
}

export type RunStatus = 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface AgentRun {
  id: string;
  missionId: string;
  runnerId: AgentRunnerId;
  /** `build` for every new run. Missions from before Fuse had specs also have `plan` and `spec` runs. */
  stage: LifecycleStage;
  status: RunStatus;
  /** Epoch milliseconds. */
  startedAt: number;
  /** Epoch milliseconds, or null while it runs. */
  endedAt: number | null;
}

/** What a run was told and what it did, as it is on record. */
export interface RunRecord {
  /** Null for a run from before orders were stored. */
  dispatch: DirectorDispatch | null;
  /** Oldest first. Consecutive `text` pieces are joined. */
  events: AgentStreamEvent[];
}

/** Why a local run was refused: the model would leave the machine too little RAM. */
export interface LowMemoryWarning {
  modelId: string;
  /** Model, context, and safety buffer together. */
  requiredBytes: number;
  availableBytes: number;
  /** One readable sentence that says what to do. */
  message: string;
}

export interface WorktreeInfo {
  missionId: string;
  branchName: string;
  /** Absolute path. */
  worktreePath: string;
  /** The branch the mission started from and merges back into. */
  baseBranch: string;
  /** Files changed in the worktree and not committed yet. */
  dirtyFilesCount: number;
}

export interface FileDiffSummary {
  /** Relative to the repository root, with forward slashes. */
  path: string;
  /** A rename is one deleted file and one added file. */
  status: 'added' | 'modified' | 'deleted';
  additions: number;
  deletions: number;
  /** Unified diff of this file. Empty for a binary file. */
  patch: string;
}

export interface VerifyResult {
  /** As typed in a terminal, such as "npm run typecheck". */
  command: string;
  passed: boolean;
  /** -1 when the command could not start or was stopped. */
  exitCode: number;
  /** stdout and stderr in the order they arrived. Long output keeps its end. */
  output: string;
  durationMs: number;
}

/** Everything Fuse has recorded about a mission's agent work. */
export interface MissionExecution {
  missionId: string;
  /** Null only for a mission from before Fuse had specs, until its mentor conversation starts. */
  spec: MissionSpec | null;
  /** The engine the user approved for Build, or null. */
  buildEngine: BuildEngine | null;
  /** Oldest first. */
  runs: AgentRun[];
  /** Oldest first, across all runs. Consecutive `text` pieces of a run are joined. */
  events: AgentStreamEvent[];
  /** Null outside a git repository, before the first order, and after a merge or discard. */
  worktree: WorktreeInfo | null;
  /** True when a build finished since the mission started or was last discarded. */
  built: boolean;
  /** Null when the checks have not run. Empty when the workspace has no scripts to check with. */
  verifyResults: VerifyResult[] | null;
  /** True when every check passed and no file changed since. */
  verified: boolean;
}
