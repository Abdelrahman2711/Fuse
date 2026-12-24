/**
 * What can write a mission's code, or write the mentor's side of the conversation:
 * - `mcp`: the user's own command-line agent, such as Claude Code
 * - `opencode`: the OpenCode CLI
 * - `local-brain`: a local model in Ollama
 * - `managed-api`: cloud models through Fuse's own key pool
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

/**
 * The user's explicit approval of one engine for one mission. Without one, Fuse does not start that engine.
 * With all three permissions off, the engine may only talk: it gets no folder and no tools.
 */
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
  config: EngineConfig;
  permissions: EnginePermissions;
}

export interface SetMentorEngineInput {
  missionId: string;
  /** Null goes back to guided questions, and withdraws the approval of the engine that was linked. */
  config: EngineConfig | null;
}

/** Found by looking at PATH. Nothing is started. */
export interface OpenCodeStatus {
  installed: boolean;
  /** Absolute path of the command, or null when it is not on PATH. */
  path: string | null;
}
