import type { DirectorDispatch } from './director.ts';
import type { EnginePermissionGrant } from './engine.ts';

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

export type AgentProvider = 'claude' | 'opencode' | 'antigravity' | 'codex' | 'local-brain';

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

export interface Workspace {
  /** Absolute path. Also the workspace's identity. */
  path: string;
  /** Folder name, for display. */
  name: string;
  /** The checked-out git branch. Null outside a repository, on a detached HEAD, and until an engine is approved here. */
  branch: string | null;
}

/** An answer to one of the questions that Fuse asked before it had the mentor. */
export interface IntakeAnswer {
  questionId: string;
  question: string;
  /** Labels of the chosen options. */
  selected: string[];
  /** The user's own words, or null. */
  custom: string | null;
}

/** What a mission from before Fuse had specs started from. */
export interface MissionBrief {
  idea: string;
  /** Skipped questions are left out. */
  answers: IntakeAnswer[];
}

interface MissionEventBase {
  id: number;
  missionId: string;
  /** Epoch milliseconds. */
  createdAt: number;
}

export type MissionEvent = MissionEventBase &
  (
    | { kind: 'created' }
    /** Only in missions from before Fuse had specs. */
    | { kind: 'brief'; brief: MissionBrief }
    | { kind: 'stage-changed'; from: LifecycleStage; to: LifecycleStage }
    | { kind: 'message'; text: string }
    | { kind: 'spec-locked' }
    | { kind: 'engine-granted'; grant: EnginePermissionGrant }
    /** An order the Director turned into the run `runId`. */
    | { kind: 'order'; runId: string; dispatch: DirectorDispatch }
    | { kind: 'merged'; branchName: string; baseBranch: string }
    | { kind: 'discarded'; branchName: string }
  );

export const MISSION_TITLE_MAX_LENGTH = 200;
export const MISSION_MESSAGE_MAX_LENGTH = 20_000;

export interface UpdateMissionStageInput {
  missionId: string;
  stage: LifecycleStage;
}

export interface PostMissionMessageInput {
  missionId: string;
  /** 1 to `MISSION_MESSAGE_MAX_LENGTH` characters after trimming. */
  text: string;
}
