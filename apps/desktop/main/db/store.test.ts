import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { HardwareProfile } from '@fuse/shared';
import { TALK_ONLY } from '../engines.ts';
import { addMission, ALL_ALLOWED, lockSpecOf, turnOf } from '../testing.ts';
import { openStore } from './index.ts';

test('missions, specs, approvals, and scans survive a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fuse-store-'));
  try {
    const path = join(dir, 'fuse.db');
    let store = openStore(path);
    store.addWorkspace(dir);
    const { id } = addMission(store, dir);
    lockSpecOf(store, id);
    store.grantEngine(id, 'mentor', { engine: 'opencode' }, TALK_ONLY);
    store.grantEngine(id, 'build', { engine: 'mcp', command: 'claude' }, ALL_ALLOWED);
    const spec = store.getSpec(id);
    const engine = store.getEngine(id, 'build');
    store.postMissionMessage({ missionId: id, text: 'hello' });
    const scan: HardwareProfile = {
      cpu: { model: 'x', physicalCores: null, logicalCores: 1 },
      ram: { totalBytes: 2, freeBytes: 1 },
      gpus: [],
      scannedAt: 5,
    };
    store.saveHardwareScan(scan);
    store.close();

    store = openStore(path);
    const [mission] = store.listMissions();
    assert.equal(mission?.id, id);
    assert.equal(mission?.stage, 'build');
    assert.deepEqual(
      store.listMissionEvents(id).map(({ id: _id, missionId: _missionId, createdAt: _createdAt, ...detail }) => detail),
      [
        { kind: 'created' },
        { kind: 'stage-changed', from: 'plan', to: 'spec' },
        { kind: 'spec-locked' },
        { kind: 'engine-granted', grant: engine?.grant },
        { kind: 'stage-changed', from: 'spec', to: 'build' },
        { kind: 'message', text: 'hello' },
      ],
    );
    assert.deepEqual(store.getSpec(id), spec);
    assert.match(spec?.markdown ?? '', /A done file/);
    assert.deepEqual(store.getEngine(id, 'build'), engine);
    assert.deepEqual(engine?.config, { engine: 'mcp', command: 'claude' });
    assert.equal(store.getEngine(id, 'mentor')?.grant.allowTerminal, false);
    store.revokeEngine(id, 'mentor');
    assert.equal(store.getEngine(id, 'mentor'), null);
    assert.deepEqual(store.getEngine(id, 'build'), engine);
    assert.deepEqual(store.listHardwareScans(5), [scan]);
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('nothing changes a locked spec', () => {
  const store = openStore(':memory:');
  store.addWorkspace('/w');
  const { id } = addMission(store, '/w');
  lockSpecOf(store, id);
  const saved = store.getSpec(id);
  assert.ok(saved && saved.spec.lockedAt !== null);
  const changed = { ...saved.spec, title: 'Changed', lockedAt: null };
  assert.throws(() => store.saveMentorTurn(id, turnOf(changed), 'plan'), /locked/);
  assert.throws(() => store.lockSpec(id, changed, ''), /locked/);
  assert.deepEqual([store.getSpec(id), store.getMission(id).stage], [saved, 'spec']);
  store.close();
});

test('a Milestone 1 database is upgraded in place and keeps its missions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fuse-store-'));
  try {
    const path = join(dir, 'fuse.db');
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE workspaces (path TEXT PRIMARY KEY, last_used_at INTEGER NOT NULL) STRICT;
      CREATE TABLE missions (id TEXT PRIMARY KEY, title TEXT NOT NULL,
        workspace_path TEXT NOT NULL REFERENCES workspaces (path), worktree_path TEXT, stage TEXT NOT NULL,
        status TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL) STRICT;
      CREATE TABLE mission_events (id INTEGER PRIMARY KEY, mission_id TEXT NOT NULL REFERENCES missions (id),
        created_at INTEGER NOT NULL, detail TEXT NOT NULL) STRICT;
      CREATE INDEX mission_events_by_mission ON mission_events (mission_id, id);
      CREATE TABLE hardware_scans (id INTEGER PRIMARY KEY, scanned_at INTEGER NOT NULL, profile TEXT NOT NULL) STRICT;
      INSERT INTO workspaces VALUES ('/w', 1);
      INSERT INTO missions VALUES ('m1', 'Old one', '/w', NULL, 'spec', 'active', 1, 2);
      PRAGMA user_version = 1;
    `);
    old.close();

    const store = openStore(path);
    assert.deepEqual(store.listMissions().map(({ id, stage }) => [id, stage]), [['m1', 'spec']]);
    assert.deepEqual([store.getBrief('m1'), store.getSpec('m1'), store.getEngine('m1', 'build')], [null, null, null]);
    store.startRun('m1', 'claude', { order: 'x', summary: 'x', enginePrompt: 'x', engine: 'mcp' });
    store.close();

    const reopened = openStore(path);
    reopened.failInterruptedRuns();
    assert.equal(reopened.listRuns('m1')[0]?.status, 'failed');
    reopened.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('invalid references are rejected and leave nothing behind', () => {
  const store = openStore(':memory:');
  assert.throws(() => addMission(store, '/nowhere'), /workspace/);
  assert.throws(() => store.updateMissionStage({ missionId: 'nope', stage: 'ship' }), /does not exist/);
  assert.throws(() => store.postMissionMessage({ missionId: 'nope', text: 'x' }), /does not exist/);
  assert.deepEqual(store.listMissions(), []);
  store.close();
});
