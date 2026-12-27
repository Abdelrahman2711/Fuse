import type { AgentRun, RunStatus } from './execution.ts';
import type { LifecycleStage, MissionStatus } from './mission.ts';

/** What a mission waits for the user to do. */
export type AttentionReason =
  | 'answer-mentor'
  | 'lock-spec'
  | 'allow-build'
  | 'start-build'
  | 'build-failed'
  | 'run-checks'
  | 'checks-failed'
  | 'ship';

/** What is on record about a mission. Nothing here needs git or the project folder. */
export interface AttentionFacts {
  stage: LifecycleStage;
  status: MissionStatus;
  specLocked: boolean;
  /** True when only the lock is left. */
  readyToLock: boolean;
  /** Who wrote the last message before the lock. Null without a conversation. */
  lastSpeaker: 'mentor' | 'user' | null;
  buildAllowed: boolean;
  /** The newest build since the last discard, or null. */
  lastRun: RunStatus | null;
  /** True when a build finished since the last discard. */
  built: boolean;
  /** The stored checks of the newest finished build. Files can have changed since. */
  checks: 'none' | 'passed' | 'failed';
}

/** What the user has to do next, or null when nothing waits for them. The first rule that fits wins. */
export function attentionOf(facts: AttentionFacts): AttentionReason | null {
  if (facts.status !== 'active' || facts.lastRun === 'running') return null;
  if (!facts.specLocked) {
    if (facts.readyToLock) return 'lock-spec';
    return facts.lastSpeaker === 'mentor' ? 'answer-mentor' : null;
  }
  if (!facts.buildAllowed) return 'allow-build';
  if (facts.lastRun === 'failed') return 'build-failed';
  if (!facts.built) return 'start-build';
  switch (facts.checks) {
    case 'none':
      return 'run-checks';
    case 'failed':
      return 'checks-failed';
    case 'passed':
      return 'ship';
  }
}

export interface MissionOverview {
  missionId: string;
  /** Null when nothing waits for the user. */
  attention: AttentionReason | null;
}

/** What the pages show about all missions. Read from the database only. */
export interface FuseOverview {
  missions: MissionOverview[];
  /** Of all missions, newest first. */
  runs: AgentRun[];
}

/**
 * The first moment of each of the last `count` calendar days in local time, oldest first, and of the day after
 * them. So day `i` runs from `[i]` up to `[i + 1]`, also when a clock change makes it 23 or 25 hours long.
 */
export function recentDays(count: number, now: number): number[] {
  const today = new Date(now);
  return Array.from({ length: count + 1 }, (_, index) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - count + 1 + index).getTime(),
  );
}
