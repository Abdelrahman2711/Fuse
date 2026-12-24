import type { BuildEngineType } from './engine.ts';
import type { MissionSession } from './mission.ts';

interface SpecCheckpoint {
  id: string;
  title: string;
  /** The lifecycle stage the checkpoint belongs to. */
  stage: 'plan' | 'spec';
  /** What must be known before the checkpoint is done. */
  goal: string;
}

/** The mentor conversation, in order. The mentor, the page, and the stage gates all read this list. */
export const SPEC_CHECKPOINTS = [
  {
    id: 'problem',
    title: 'Core Problem & Audience',
    stage: 'plan',
    goal: 'One specific group of people, the problem they have, and what they do about it today',
  },
  {
    id: 'pitch',
    title: 'One-Sentence Pitch & Differentiation',
    stage: 'plan',
    goal: 'One sentence that says what it is and for whom, and one reason to pick it over the alternative',
  },
  {
    id: 'scope',
    title: 'MVP Scope (Must-Haves vs. Cut List)',
    stage: 'plan',
    goal: 'The few features the first version cannot ship without, and what is cut from it on purpose',
  },
  {
    id: 'journey',
    title: 'User Journey & Core Flows',
    stage: 'plan',
    goal: 'The steps from the first open to the first useful result, and the flow people repeat most',
  },
  {
    id: 'brand',
    title: 'Look, Feel & Brand Identity',
    stage: 'plan',
    goal: 'The character of the product in concrete words, with colors, type, or products to learn from',
  },
  {
    id: 'stack',
    title: 'Platform & Tech Stack',
    stage: 'spec',
    goal: 'Where it runs, and the language, framework, and storage it is built with',
  },
  {
    id: 'integrations',
    title: 'AI, Agents & Integrations',
    stage: 'spec',
    goal: 'Which AI models, agents, and outside services it needs, what each one does, or that it needs none',
  },
  {
    id: 'security',
    title: 'Auth, Data & Security',
    stage: 'spec',
    goal: 'Who can sign in, what data is stored and where, and what must stay private',
  },
  {
    id: 'constraints',
    title: 'Constraints, Hardware & Edge Cases',
    stage: 'spec',
    goal: 'Limits of budget, time, and hardware, and what happens when things go wrong',
  },
  {
    id: 'milestones',
    title: 'Milestones & Build Order',
    stage: 'spec',
    goal: 'Two to five milestones in build order, each one something that can be tried out',
  },
  {
    id: 'review',
    title: 'Final Blueprint Review & Spec Lock',
    stage: 'spec',
    goal: 'The user has read the whole spec and locks it',
  },
] as const satisfies readonly SpecCheckpoint[];

export type SpecCheckpointId = (typeof SPEC_CHECKPOINTS)[number]['id'];

export interface SpecCheckpointState {
  /** What the user decided, one short statement each. */
  decisions: string[];
  /** Epoch milliseconds, or null while the checkpoint is open. */
  completedAt: number | null;
}

export interface SpecMilestone {
  title: string;
  /** What to build in it, in order. */
  tasks: string[];
}

/** Everything the user and the mentor agreed on. `MISSION_SPEC.md` is this, rendered. */
export interface MissionSpec {
  missionId: string;
  title: string;
  /** The idea as the user typed it. */
  idea: string;
  checkpoints: Record<SpecCheckpointId, SpecCheckpointState>;
  /** The first open checkpoint. `review` once all others are done, and after the lock. */
  currentCheckpoint: SpecCheckpointId;
  /** From the `scope` checkpoint. */
  mustHaves: string[];
  /** From the `scope` checkpoint: what the first version leaves out on purpose. */
  cutList: string[];
  /** From the `milestones` checkpoint, in build order. */
  milestones: SpecMilestone[];
  /** Epoch milliseconds. Nothing changes a spec after it is locked. Null before. */
  lockedAt: number | null;
}

/** 1 to 11. */
export function checkpointNumber(id: SpecCheckpointId): number {
  return SPEC_CHECKPOINTS.findIndex((checkpoint) => checkpoint.id === id) + 1;
}

/** True once every checkpoint of a stage is done. The lock itself completes `review`. */
export function isStageSpecified(spec: MissionSpec, stage: SpecCheckpoint['stage']): boolean {
  return SPEC_CHECKPOINTS.every(
    (checkpoint) => checkpoint.stage !== stage || spec.checkpoints[checkpoint.id].completedAt !== null,
  );
}

/** True when only the final review is left. */
export function isReadyToLock(spec: MissionSpec): boolean {
  return (
    spec.lockedAt === null &&
    SPEC_CHECKPOINTS.every(({ id }) => id === 'review' || spec.checkpoints[id].completedAt !== null)
  );
}

/** What one mentor turn did to the spec. */
export interface MentorTurnResult {
  spec: MissionSpec;
  /** The new spec as `MISSION_SPEC.md`. */
  markdown: string;
  /** The mentor's reaction to the user, and at most one question. */
  reply: string;
  /** The checkpoints this turn completed. Usually none or one. */
  completed: SpecCheckpointId[];
  /** Who wrote the reply: the linked engine, or Fuse's own guided questions. */
  source: MentorSource;
  /** Why the linked engine could not answer, so that the guided questions did. Null otherwise. */
  fallbackReason: string | null;
}

export type MentorSource = BuildEngineType | 'guided';

export interface MentorMessage {
  id: number;
  role: 'mentor' | 'user';
  text: string;
  /** The checkpoint that was open when it was written. */
  checkpointId: SpecCheckpointId;
  /** Null for the user's own messages. */
  source: MentorSource | null;
  fallbackReason: string | null;
  /** Epoch milliseconds. */
  createdAt: number;
}

export interface MentorSession {
  mission: MissionSession;
  spec: MissionSpec;
  /** `MISSION_SPEC.md` as it stands now. */
  markdown: string;
  /** Oldest first. The first one is the idea. */
  messages: MentorMessage[];
  /** The engine the user linked to this conversation, or null for guided questions. */
  engine: BuildEngineType | null;
}

export interface StartMentorInput {
  /** 1 to `MISSION_TITLE_MAX_LENGTH` characters after trimming. */
  title: string;
  /** 1 to `MISSION_MESSAGE_MAX_LENGTH` characters after trimming. */
  idea: string;
  /** Must be the path of a known `Workspace`. */
  workspacePath: string;
}

export interface SendMentorMessageInput {
  missionId: string;
  /** 1 to `MISSION_MESSAGE_MAX_LENGTH` characters after trimming. */
  text: string;
}
