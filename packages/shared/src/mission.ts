export const LIFECYCLE_STAGES = ['plan', 'spec', 'build', 'verify', 'ship'] as const;

export type LifecycleStage = (typeof LIFECYCLE_STAGES)[number];

export type MissionStatus = 'active' | 'paused' | 'completed' | 'failed';

export interface MissionSession {
  id: string;
  title: string;
  /** Absolute path of the project the mission works on. */
  workspacePath: string;
  /** Absolute path of the mission's git worktree, or null when it runs in the workspace itself. */
  worktreePath: string | null;
  stage: LifecycleStage;
  status: MissionStatus;
  /** Epoch milliseconds. */
  createdAt: number;
  /** Epoch milliseconds. */
  updatedAt: number;
}

export type AgentProvider = 'claude' | 'antigravity' | 'codex' | 'local-brain';

export type AgentStatus = 'offline' | 'idle' | 'running' | 'blocked' | 'error';

export interface AgentNode {
  id: string;
  name: string;
  provider: AgentProvider;
  model: string | null;
  status: AgentStatus;
  /** The mission this agent is working on, or null when it is free. */
  missionId: string | null;
  /** The agent that delegated to this one, or null for a top-level agent. */
  parentId: string | null;
}
