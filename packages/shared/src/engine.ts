/**
 * What can write a mission's code. The app builds with `managed-api` only. The others have runners in agent-core
 * that no part of the app starts:
 * - `mcp`: the user's own command-line agent, such as Claude Code
 * - `opencode`: the OpenCode CLI
 * - `local-brain`: a local model in Ollama
 * - `managed-api`: Fuse Agent, through the cloud proxy
 */
export type BuildEngineType = 'mcp' | 'opencode' | 'local-brain' | 'managed-api';

/** What the user approved an engine with. A changed config needs a new approval. */
export type EngineConfig =
  /** `command` is a program and its arguments, such as "claude" or "codex exec -". The prompt goes to its stdin. */
  | { engine: 'mcp'; command: string }
  | { engine: 'opencode' }
  /** `modelId` as Ollama spells it. */
  | { engine: 'local-brain'; modelId: string }
  | { engine: 'managed-api' };

export interface EnginePermissions {
  /** Read and change files of the workspace. */
  allowWorkspaceRW: boolean;
  /** Create the mission's own git worktree and branch. */
  allowGitWorktree: boolean;
  /** Run commands: the agent's own, and the project's checks. */
  allowTerminal: boolean;
}

/** The user's explicit approval of one engine for one mission. Without one, nothing is built and no file is read. */
export interface EnginePermissionGrant extends EnginePermissions {
  missionId: string;
  engine: BuildEngineType;
  /** Epoch milliseconds. */
  grantedAt: number;
}

/** The engine that builds a mission, with what the user allowed it to do. */
export interface BuildEngine {
  config: EngineConfig;
  grant: EnginePermissionGrant;
}

export interface GrantEnginePermissionInput {
  missionId: string;
  permissions: EnginePermissions;
}
