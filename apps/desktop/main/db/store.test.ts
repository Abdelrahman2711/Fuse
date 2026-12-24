import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { HardwareProfile, MissionBrief } from '@fuse/shared';
import { openStore } from './index.ts';

const brief: MissionBrief = {
  idea: 'Ship it',
  answers: [{ questionId: 'when', question: 'When?', selected: ['Now', 'Soon'], custom: null }],
};

test('missions, stage history, and scans survive a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fuse-store-'));
  try {
    const path = join(dir, 'fuse.db');
    let store = openStore(path);
    store.addWorkspace(dir);
    const { id } = store.createMission({ title: 'Ship it', workspacePath: dir, brief });
    store.updateMissionStage({ missionId: id, stage: 'spec' });
    store.updateMissionStage({ missionId: id, stage: 'spec' });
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
    assert.equal(mission?.stage, 'spec');
    assert.deepEqual(
      store.listMissionEvents(id).map(({ id: _id, missionId: _missionId, createdAt: _createdAt, ...detail }) => detail),
      [
        { kind: 'created' },
        { kind: 'brief', brief },
        { kind: 'stage-changed', from: 'plan', to: 'spec' },
        { kind: 'message', text: 'hello' },
      ],
    );
    assert.deepEqual(store.getBrief(id), brief);
    assert.deepEqual(store.listHardwareScans(5), [scan]);
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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
    assert.equal(store.getBrief('m1'), null);
    store.startRun('m1', 'claude', 'spec', 'Write it');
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
  assert.throws(() => store.createMission({ title: 'x', workspacePath: '/nowhere', brief }), /workspace/);
  assert.throws(() => store.updateMissionStage({ missionId: 'nope', stage: 'ship' }), /does not exist/);
  assert.throws(() => store.postMissionMessage({ missionId: 'nope', text: 'x' }), /does not exist/);
  assert.deepEqual(store.listMissions(), []);
  store.close();
});
