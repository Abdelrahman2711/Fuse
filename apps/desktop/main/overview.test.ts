import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { DirectorDispatch, RunStatus } from '@fuse/shared';
import { openStore, type Store } from './db/index.ts';
import { readOverview } from './overview.ts';
import { addMission, ALL_ALLOWED, lockSpecOf } from './testing.ts';

const ORDER: DirectorDispatch = { order: 'x', summary: 'x', enginePrompt: 'x', engine: 'managed-api' };

function runBuild(store: Store, missionId: string, status: RunStatus): string {
  const { id } = store.startRun(missionId, 'managed-api', ORDER);
  store.finishRun(id, status, '');
  return id;
}

/** The store takes its times from the clock, and two steps in one millisecond have no order. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 3));

test('without missions there is nothing to show', () => {
  const store = openStore(':memory:');
  assert.deepEqual(readOverview(store), { missions: [], runs: [] });
  store.close();
});

test('a mission without runs waits for the user from the first reply on', () => {
  const store = openStore(':memory:');
  store.addWorkspace('/w');
  const { id } = addMission(store, '/w');
  const attention = () => readOverview(store).missions[0]?.attention;
  assert.equal(attention(), null, 'nobody has said anything yet');

  const saved = store.getSpec(id);
  assert.ok(saved);
  const messages = [
    { role: 'user' as const, text: 'hi' },
    { role: 'mentor' as const, text: 'Hello.' },
  ];
  store.saveMentorTurn(id, { ...saved, messages }, 'plan');
  assert.equal(attention(), 'answer-mentor');

  lockSpecOf(store, id);
  assert.equal(attention(), 'allow-build');
  store.grantEngine(id, { engine: 'managed-api' }, ALL_ALLOWED);
  assert.deepEqual(readOverview(store), { missions: [{ missionId: id, attention: 'start-build' }], runs: [] });
  store.close();
});

test('builds, checks, and a discard change what a mission needs', async () => {
  const store = openStore(':memory:');
  store.addWorkspace('/w');
  const { id } = addMission(store, '/w');
  lockSpecOf(store, id);
  store.grantEngine(id, { engine: 'managed-api' }, ALL_ALLOWED);
  const attention = () => readOverview(store).missions[0]?.attention;
  const check = (passed: boolean) =>
    store.saveVerification(id, {
      verifiedAt: Date.now(),
      tree: null,
      results: [{ command: 'npm test', passed, exitCode: passed ? 0 : 1, output: '', durationMs: 1 }],
    });

  const first = store.startRun(id, 'managed-api', ORDER);
  assert.equal(attention(), null, 'the build runs');
  store.finishRun(first.id, 'succeeded', '');
  assert.equal(attention(), 'run-checks');
  await tick();
  check(false);
  assert.equal(attention(), 'checks-failed');

  await tick();
  const second = runBuild(store, id, 'succeeded');
  await tick();
  // The failed checks are about the build before.
  const third = runBuild(store, id, 'succeeded');
  assert.equal(attention(), 'run-checks');
  await tick();
  check(true);
  assert.equal(attention(), 'ship');

  await tick();
  const fourth = runBuild(store, id, 'failed');
  assert.equal(attention(), 'build-failed');
  await tick();
  store.discardWorktree(id, 'fuse/x');
  assert.equal(attention(), 'start-build', 'the failed build went with the discard');
  assert.deepEqual(readOverview(store).runs.map((run) => run.id), [fourth, third, second, first.id], 'newest first');
  store.close();
});

test('a mission that was finished before specs existed needs nothing, and keeps its runs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fuse-overview-'));
  try {
    const path = join(dir, 'fuse.db');
    openStore(path).close();
    const old = new DatabaseSync(path);
    old.exec(`
      INSERT INTO workspaces VALUES ('/w', 1);
      INSERT INTO missions (id, title, workspace_path, stage, status, created_at, updated_at) VALUES
        ('done', 'Old one', '/w', 'ship', 'completed', 1, 2), ('open', 'Old and open', '/w', 'build', 'active', 1, 1);
      INSERT INTO runs VALUES ('r', 'done', 'claude', 'plan', 'succeeded', '', 1, 2);
    `);
    old.close();

    const store = openStore(path);
    const { missions, runs } = readOverview(store);
    store.close();
    assert.deepEqual(missions, [
      { missionId: 'done', attention: null },
      { missionId: 'open', attention: null },
    ]);
    assert.deepEqual(runs.map(({ id, missionId }) => [id, missionId]), [['r', 'done']]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
