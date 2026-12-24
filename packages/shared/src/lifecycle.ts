import type { MissionExecution } from './execution.ts';
import type { LifecycleStage, MissionStatus } from './mission.ts';

/**
 * The stage gates. Returns why a mission cannot enter a stage now, or null when it can.
 * The main process enforces it, and the renderer uses it to disable what would be refused.
 */
export function stageBlocker(
  stage: LifecycleStage,
  status: MissionStatus,
  execution: MissionExecution,
): string | null {
  if (status === 'completed') return 'This mission is finished';
  const { runs, plan, verified } = execution;
  if (runs.some((run) => run.status === 'running')) return 'Stop the run first';
  switch (stage) {
    case 'plan':
    case 'spec':
      return null;
    case 'build':
      return plan === null ? 'Needs a plan first' : null;
    case 'verify':
      return runs.some((run) => run.stage === 'build' && run.status === 'succeeded')
        ? null
        : 'Needs a finished build first';
    case 'ship':
      return verified ? null : 'Needs passing checks first';
  }
}
