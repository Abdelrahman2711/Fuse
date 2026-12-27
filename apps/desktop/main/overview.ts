import { type AttentionFacts, attentionOf, type FuseOverview, isReadyToLock, type MissionSession } from '@fuse/shared';
import type { Store } from './db/index.ts';

/**
 * The stored checks of the newest finished build. Checks that are older than the build say nothing about it.
 * Whether a file has changed since takes git, so only the mission page knows that.
 */
function readChecks(store: Store, missionId: string, builtAt: number): AttentionFacts['checks'] {
  const verification = store.getVerification(missionId);
  if (!verification || verification.verifiedAt < builtAt) return 'none';
  return verification.results.every(({ passed }) => passed) ? 'passed' : 'failed';
}

function readFacts(store: Store, { id, stage, status }: MissionSession): AttentionFacts {
  const spec = store.getSpec(id)?.spec ?? null;
  const build = store.getBuild(id);
  return {
    stage,
    status,
    specLocked: spec !== null && spec.lockedAt !== null,
    readyToLock: spec !== null && isReadyToLock(spec),
    lastSpeaker: store.getLastSpeaker(id),
    buildAllowed: store.getEngine(id) !== null,
    lastRun: store.getLastBuild(id)?.status ?? null,
    built: build !== null,
    checks: readChecks(store, id, build?.endedAt ?? 0),
  };
}

/** What the pages show about all missions. Reads SQLite only: no git, no project folder. */
export function readOverview(store: Store): FuseOverview {
  return {
    missions: store.listMissions().map((mission) => ({
      missionId: mission.id,
      // Finished missions pile up and never need anything, so their records stay unread.
      attention: mission.status === 'active' ? attentionOf(readFacts(store, mission)) : null,
    })),
    runs: store.listAllRuns(),
  };
}
