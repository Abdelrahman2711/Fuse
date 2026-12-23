import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { HardwareProfile } from '@fuse/shared';
import { openStore } from './index.ts';

test('missions, stage history, and scans survive a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fuse-store-'));
  try {
    const path = join(dir, 'fuse.db');
    let store = openStore(path);
    store.addWorkspace(dir);
    const { id } = store.createMission({ title: 'Ship it', workspacePath: dir });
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
      [{ kind: 'created' }, { kind: 'stage-changed', from: 'plan', to: 'spec' }, { kind: 'message', text: 'hello' }],
    );
    assert.deepEqual(store.listHardwareScans(5), [scan]);
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('invalid references are rejected and leave nothing behind', () => {
  const store = openStore(':memory:');
  assert.throws(() => store.createMission({ title: 'x', workspacePath: '/nowhere' }), /workspace/);
  assert.throws(() => store.updateMissionStage({ missionId: 'nope', stage: 'ship' }), /does not exist/);
  assert.throws(() => store.postMissionMessage({ missionId: 'nope', text: 'x' }), /does not exist/);
  assert.deepEqual(store.listMissions(), []);
  store.close();
});
