import type { FusePersonaId } from './fuse-network.ts';
import type { LifecycleStage } from './mission.ts';
import {
  checkpointNumber,
  isReadyToLock,
  isStageSpecified,
  type MissionSpec,
  SPEC_CHECKPOINTS,
  type SpecCheckpointId,
  type SpecMilestone,
} from './spec-checkpoints.ts';

/** How far a session is from its goal. */
export interface SessionGoalProgress {
  personaId: FusePersonaId;
  phase: LifecycleStage;
  /** Checkpoint numbers, from 1. */
  completedCheckpoints: number[];
  totalCheckpoints: number;
  /** True when only the user's own lock is missing. */
  readyToComplete: boolean;
  summary?: string;
}

/** What one message from the user adds to the spec. Null and an empty list both mean "no change". */
export interface SpecUpdate {
  /** A short name for the mission. */
  title: string | null;
  /** The idea in one or two sentences. */
  idea: string | null;
  checkpoints: {
    id: SpecCheckpointId;
    /** The complete list for this checkpoint, which replaces the one before it. */
    decisions: string[];
    /** True once the goal of the checkpoint is met. */
    complete: boolean;
  }[];
  /** Complete lists, like the decisions. */
  mustHaves: string[];
  cutList: string[];
  milestones: SpecMilestone[];
}

const MAX_TITLE_CHARS = 80;
const MAX_IDEA_CHARS = 2000;
const MAX_ITEMS = 20;
const MAX_ITEM_CHARS = 500;
const MAX_MILESTONES = 8;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const readList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const readLine = (value: unknown, maxChars: number): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, maxChars) : '';
const readLines = (value: unknown): string[] =>
  readList(value)
    .map((item) => readLine(item, MAX_ITEM_CHARS))
    .filter(Boolean)
    .slice(0, MAX_ITEMS);

/** Reads what a model or the network sent. Drops what does not fit, and returns null when nothing is left. */
export function readSpecUpdate(value: unknown): SpecUpdate | null {
  if (!isObject(value)) return null;
  const update: SpecUpdate = {
    title: readLine(value.title, MAX_TITLE_CHARS) || null,
    idea: readLine(value.idea, MAX_IDEA_CHARS) || null,
    checkpoints: readList(value.checkpoints).flatMap((item) => {
      if (!isObject(item)) return [];
      const id = SPEC_CHECKPOINTS.find((checkpoint) => checkpoint.id === item.id)?.id;
      const decisions = readLines(item.decisions);
      return id && decisions.length > 0 ? [{ id, decisions, complete: item.complete === true }] : [];
    }),
    mustHaves: readLines(value.mustHaves),
    cutList: readLines(value.cutList),
    milestones: readList(value.milestones)
      .flatMap((item) => {
        const title = isObject(item) ? readLine(item.title, MAX_ITEM_CHARS) : '';
        return isObject(item) && title ? [{ title, tasks: readLines(item.tasks) }] : [];
      })
      .slice(0, MAX_MILESTONES),
  };
  const { title, idea, checkpoints, mustHaves, cutList, milestones } = update;
  const isEmpty = title === null && idea === null && [checkpoints, mustHaves, cutList, milestones].every((list) => list.length === 0);
  return isEmpty ? null : update;
}

/**
 * Returns a new spec. A checkpoint is done only with decisions in it, the scope only with a must-have, and the
 * milestones only with a milestone. One that is done stays done. Only the user's lock completes `review`.
 */
export function applySpecUpdate(spec: MissionSpec, update: SpecUpdate, now: number): MissionSpec {
  if (spec.lockedAt !== null) return spec;
  const keep = <Item>(next: Item[], known: Item[]): Item[] => (next.length > 0 ? next : known);
  const mustHaves = keep(update.mustHaves, spec.mustHaves);
  const milestones = keep(update.milestones, spec.milestones);
  const checkpoints = { ...spec.checkpoints };
  for (const { id, decisions, complete } of update.checkpoints) {
    const canComplete =
      id !== 'review' && (id !== 'scope' || mustHaves.length > 0) && (id !== 'milestones' || milestones.length > 0);
    checkpoints[id] = { decisions, completedAt: checkpoints[id].completedAt ?? (complete && canComplete ? now : null) };
  }
  return {
    ...spec,
    title: update.title ?? spec.title,
    idea: update.idea ?? spec.idea,
    checkpoints,
    currentCheckpoint: SPEC_CHECKPOINTS.find(({ id }) => checkpoints[id].completedAt === null)?.id ?? 'review',
    mustHaves,
    cutList: keep(update.cutList, spec.cutList),
    milestones,
  };
}

/** The Mentor's progress. Counts what is done, in any order. */
export function specProgress(spec: MissionSpec): SessionGoalProgress {
  return {
    personaId: 'mentor',
    phase: isStageSpecified(spec, 'plan') ? 'spec' : 'plan',
    completedCheckpoints: SPEC_CHECKPOINTS.filter(({ id }) => spec.checkpoints[id].completedAt !== null).map(({ id }) =>
      checkpointNumber(id),
    ),
    totalCheckpoints: SPEC_CHECKPOINTS.length,
    readyToComplete: isReadyToLock(spec),
  };
}
