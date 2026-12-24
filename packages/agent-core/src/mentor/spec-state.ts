import {
  isReadyToLock,
  type MissionSpec,
  SPEC_CHECKPOINTS,
  type SpecCheckpointId,
  type SpecCheckpointState,
  type SpecMilestone,
} from '@fuse/shared';

/** What one turn does to a spec. Every list is the whole list, not an addition. */
export interface SpecChange {
  /** For the current checkpoint. */
  decisions: string[];
  completesCheckpoint: boolean;
  mustHaves: string[];
  cutList: string[];
  milestones: SpecMilestone[];
  /** New decisions for checkpoints that are already done. */
  corrections: { id: SpecCheckpointId; decisions: string[] }[];
}

const open = (): SpecCheckpointState => ({ decisions: [], completedAt: null });

export function createMissionSpec(input: { missionId: string; title: string; idea: string }): MissionSpec {
  return {
    missionId: input.missionId,
    title: input.title,
    idea: input.idea,
    checkpoints: {
      problem: open(),
      pitch: open(),
      scope: open(),
      journey: open(),
      brand: open(),
      stack: open(),
      integrations: open(),
      security: open(),
      constraints: open(),
      milestones: open(),
      review: open(),
    },
    currentCheckpoint: 'problem',
    mustHaves: [],
    cutList: [],
    milestones: [],
    lockedAt: null,
  };
}

/** A change that changes nothing, to build others from. */
export const keepSpec = (spec: MissionSpec): SpecChange => ({
  decisions: spec.checkpoints[spec.currentCheckpoint].decisions,
  completesCheckpoint: false,
  mustHaves: spec.mustHaves,
  cutList: spec.cutList,
  milestones: spec.milestones,
  corrections: [],
});

/** Returns a new spec. Only the lock completes `review`. */
export function applyChange(spec: MissionSpec, change: SpecChange, now: number): MissionSpec {
  const current = spec.currentCheckpoint;
  const checkpoints = { ...spec.checkpoints };
  for (const { id, decisions } of change.corrections) checkpoints[id] = { ...checkpoints[id], decisions };
  checkpoints[current] = {
    decisions: change.decisions,
    completedAt: change.completesCheckpoint && current !== 'review' ? now : null,
  };
  return {
    ...spec,
    checkpoints,
    currentCheckpoint: SPEC_CHECKPOINTS.find(({ id }) => checkpoints[id].completedAt === null)?.id ?? 'review',
    mustHaves: change.mustHaves,
    cutList: change.cutList,
    milestones: change.milestones,
  };
}

/** Returns a locked copy: `review` completed and `lockedAt` set. */
export function lockMissionSpec(spec: MissionSpec, now: number): MissionSpec {
  if (spec.lockedAt !== null) throw new Error('The spec is already locked.');
  if (!isReadyToLock(spec)) throw new Error('Finish every checkpoint before you lock the spec.');
  return {
    ...spec,
    checkpoints: { ...spec.checkpoints, review: { ...spec.checkpoints.review, completedAt: now } },
    currentCheckpoint: 'review',
    lockedAt: now,
  };
}
