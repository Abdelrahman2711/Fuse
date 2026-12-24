import { createMissionSpec, lockMissionSpec, renderMissionSpec } from '@fuse/agent-core';
import { type EnginePermissions, type MissionSpec, SPEC_CHECKPOINTS } from '@fuse/shared';
import type { MentorTurn, Store } from './db/index.ts';

/** Helpers for tests only. */

export const ALL_ALLOWED: EnginePermissions = { allowWorkspaceRW: true, allowGitWorktree: true, allowTerminal: true };

export const turnOf = (spec: MissionSpec): MentorTurn => ({ spec, markdown: renderMissionSpec(spec), messages: [] });

export function addMission(store: Store, workspacePath: string, title = 'Add done') {
  return store.createMission(title, workspacePath, (missionId) =>
    turnOf(createMissionSpec({ missionId, title, idea: 'Add a done file' })),
  );
}

/** Answers every checkpoint and locks the spec, without a conversation. */
export function lockSpecOf(store: Store, missionId: string): void {
  const saved = store.getSpec(missionId);
  if (!saved) throw new Error('No spec.');
  const spec: MissionSpec = { ...saved.spec, checkpoints: { ...saved.spec.checkpoints }, currentCheckpoint: 'review' };
  for (const { id } of SPEC_CHECKPOINTS) {
    if (id !== 'review') spec.checkpoints[id] = { decisions: ['Decided'], completedAt: 1 };
  }
  spec.mustHaves = ['A done file'];
  spec.milestones = [{ title: 'First', tasks: ['Add the file'] }];
  store.saveMentorTurn(missionId, turnOf(spec), 'spec');
  const locked = lockMissionSpec(spec, 2);
  store.lockSpec(missionId, locked, renderMissionSpec(locked));
}
