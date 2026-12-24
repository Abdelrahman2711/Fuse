import type { MissionExecution } from './execution.ts';
import type { LifecycleStage, MissionSession } from './mission.ts';
import { isStageSpecified } from './spec-checkpoints.ts';

/** What the app calls each stage. Rename a stage here and nowhere else: its id is stored and never shown. */
export const STAGE_LABELS: Record<LifecycleStage, string> = {
  plan: 'Plan',
  spec: 'Spec',
  build: 'Build',
  verify: 'Verify',
  ship: 'Ship',
};

export const STAGE_LOCKED = 'Complete the current stage to unlock';

/** Every move a stage gate can offer. Only a discard, which returns a mission to `build`, goes around them. */
const STAGE_MOVES: Record<LifecycleStage, readonly LifecycleStage[]> = {
  plan: ['spec'],
  spec: ['build'],
  build: ['verify'],
  verify: ['build', 'ship'],
  ship: ['verify'],
};

/**
 * Why a mission cannot move to a stage now, or null when it can.
 * The main process enforces it, so a move is refused no matter what the page asks for.
 */
export function stageBlocker(
  to: LifecycleStage,
  { stage: from, status }: MissionSession,
  { runs, spec, buildEngine, built, verified }: MissionExecution,
): string | null {
  if (status === 'completed') return 'This mission is finished';
  if (!STAGE_MOVES[from].includes(to)) return STAGE_LOCKED;
  if (runs.some((run) => run.status === 'running')) return 'Stop the run first';
  switch (to) {
    case 'spec':
      return spec && isStageSpecified(spec, 'plan') ? null : 'Needs checkpoints 1 to 5 first';
    case 'build':
      if (!spec || spec.lockedAt === null) return 'Lock the spec first';
      return buildEngine === null ? 'Choose a build engine first' : null;
    case 'verify':
      return built ? null : 'Needs a finished build first';
    case 'ship':
      return verified ? null : 'Needs passing checks first';
    case 'plan':
      return null;
  }
}
