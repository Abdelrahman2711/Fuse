import { isReadyToLock, type MissionSpec, type SpecCheckpointState } from '@fuse/shared';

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
