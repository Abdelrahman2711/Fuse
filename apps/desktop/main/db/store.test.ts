import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { type DirectorDispatch, type HardwareProfile, recentDays } from '@fuse/shared';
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
    store.grantEngine(id, { engine: 'managed-api' }, ALL_ALLOWED);
    const spec = store.getSpec(id);
    const engine = store.getEngine(id);
    const clientId = store.getClientId();
    store.addExchange(id, 'hello', 'agent', 'Hi there.');
    store.addTokenUsage({ missionId: id, persona: 'agent', inputTokens: 30, outputTokens: 4 });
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
        { kind: 'reply', persona: 'agent', text: 'Hi there.' },
      ],
    );
    assert.deepEqual(store.getSpec(id), spec);
    assert.match(spec?.markdown ?? '', /A done file/);
    assert.deepEqual(store.getEngine(id), engine);
    assert.deepEqual(engine?.config, { engine: 'managed-api' });
    assert.deepEqual(store.listHardwareScans(5), [scan]);
    assert.match(clientId, /^[0-9a-f]{32}$/);
    assert.equal(store.getClientId(), clientId);
    assert.equal(store.getTokenUsage().dailyTotalTokens, 34);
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
    assert.deepEqual([store.getBrief('m1'), store.getSpec('m1'), store.getEngine('m1')], [null, null, null]);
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

test('the change to the cloud proxy drops the key vault and old approvals, and keeps the token counts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fuse-store-'));
  try {
    const path = join(dir, 'fuse.db');
    const fresh = openStore(path);
    fresh.addWorkspace('/w');
    const [byClaude, byPool] = [addMission(fresh, '/w', 'One'), addMission(fresh, '/w', 'Two')];
    for (const { id } of [byClaude, byPool]) lockSpecOf(fresh, id);
    fresh.grantEngine(byClaude.id, { engine: 'mcp', command: 'claude' }, ALL_ALLOWED);
    fresh.grantEngine(byPool.id, { engine: 'managed-api' }, ALL_ALLOWED);
    fresh.close();

    const old = new DatabaseSync(path);
    old.exec(`
      DROP TABLE settings;
      DROP TABLE token_usage_ledger;
      CREATE TABLE managed_api_keys (id TEXT PRIMARY KEY, encrypted_key BLOB NOT NULL) STRICT;
      INSERT INTO managed_api_keys VALUES ('k', x'00');
      CREATE TABLE token_usage_ledger (id INTEGER PRIMARY KEY, mission_id TEXT REFERENCES missions (id) ON DELETE SET NULL,
        role TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, input_tokens INTEGER NOT NULL,
        output_tokens INTEGER NOT NULL, created_at INTEGER NOT NULL) STRICT;
      INSERT INTO engine_permissions VALUES ('${byPool.id}', 'mentor', 'managed-api', 0, 0, 0, 1);
      INSERT INTO engine_configs VALUES ('${byPool.id}', 'mentor', '{"engine":"managed-api"}');
      PRAGMA user_version = 5;
    `);
    const add = old.prepare("INSERT INTO token_usage_ledger VALUES (NULL, ?, ?, 'groq', 'x', ?, 0, ?)");
    for (const [role, tokens] of [['mentor', 1], ['director', 10], ['builder', 100], ['verifier', 1000], ['ship', 10000]] as const) {
      add.run(byPool.id, role, tokens, Date.now());
    }
    old.close();

    const store = openStore(path);
    assert.deepEqual(store.getTokenUsage().byPersona, { mentor: 1, agent: 110, bot: 11000 });
    assert.equal(store.getTokenUsage().sessionInputTokens, 0, 'a session starts with the app');
    assert.equal(store.getEngine(byClaude.id), null);
    assert.equal(store.getEngine(byPool.id)?.grant.allowTerminal, true);
    assert.equal(store.listMissions().length, 2);
    store.addTokenUsage({ missionId: 'deleted-meanwhile', persona: 'bot', inputTokens: 1, outputTokens: 2 });
    assert.deepEqual([store.getTokenUsage().sessionInputTokens, store.getTokenUsage().sessionOutputTokens], [1, 2]);
    store.close();

    const file = new DatabaseSync(path);
    assert.equal(file.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'managed_api_keys'").get(), undefined);
    file.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('invalid references are rejected and leave nothing behind', () => {
  const store = openStore(':memory:');
  assert.throws(() => addMission(store, '/nowhere'), /workspace/);
  assert.throws(() => store.updateMissionStage({ missionId: 'nope', stage: 'ship' }), /does not exist/);
  assert.throws(() => store.addExchange('nope', 'x', 'bot', 'x'), /FOREIGN KEY/);
  assert.deepEqual(store.listMissions(), []);
  store.close();
});

test('the pages read runs, settled points, and usage from the record', () => {
  const store = openStore(':memory:');
  store.addWorkspace('C:/work');
  const { id } = addMission(store, 'C:/work');
  lockSpecOf(store, id);
  const dispatch: DirectorDispatch = { order: 'Add it', summary: 'A file', enginePrompt: 'Do it', engine: 'managed-api' };
  const run = store.startRun(id, 'managed-api', dispatch);
  const other = store.startRun(id, 'managed-api', { ...dispatch, enginePrompt: 'Again' });
  const event = { missionId: id, runId: run.id, runnerId: 'managed-api', type: 'text', content: 'Done.', timestamp: 1 } as const;
  store.addRunEvent(event);
  assert.deepEqual(store.getRunRecord(run.id), { dispatch, events: [event] });
  assert.equal(store.getRunRecord(other.id).dispatch?.enginePrompt, 'Again');
  assert.throws(() => store.getRunRecord('nope'), /does not exist/);

  // Ten points are settled. The lock is the eleventh, and it is not a decision.
  const decisions = store.listDecisions();
  assert.equal(decisions.length, 10);
  assert.deepEqual(decisions[0], { missionId: id, checkpointId: 'problem', decisions: ['Decided'], completedAt: 1 });

  store.addTokenUsage({ missionId: id, persona: 'mentor', inputTokens: 10, outputTokens: 1 });
  store.addTokenUsage({ missionId: id, persona: 'mentor', inputTokens: 20, outputTokens: 2 });
  store.addTokenUsage({ missionId: id, persona: 'agent', inputTokens: 5, outputTokens: 5 });
  const day = new Date().setHours(0, 0, 0, 0);
  assert.deepEqual(store.getUsageHistory(7), [
    { day, persona: 'mentor', missionId: id, answers: 2, inputTokens: 30, outputTokens: 3 },
    { day, persona: 'agent', missionId: id, answers: 1, inputTokens: 5, outputTokens: 5 },
  ]);
  store.deleteMission(id);
  assert.deepEqual(store.listDecisions(), []);
  assert.deepEqual(store.getUsageHistory(7).map(({ missionId, answers }) => [missionId, answers]), [[null, 2], [null, 1]]);
  store.close();
});

test('usage falls on its calendar day, and answers before the range are left out', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fuse-usage-'));
  try {
    const path = join(dir, 'fuse.db');
    openStore(path).close();
    const midnight = new Date().setHours(0, 0, 0, 0);
    const db = new DatabaseSync(path);
    const add = db.prepare("INSERT INTO token_usage_ledger (persona, input_tokens, output_tokens, created_at) VALUES ('bot', 1, 0, ?)");
    const start = recentDays(7, Date.now())[0] ?? 0;
    for (const at of [start - 1, start, midnight - 1, midnight, Date.now() + 3 * 86_400_000]) add.run(at);
    db.close();
    const store = openStore(path);
    assert.deepEqual(
      store.getUsageHistory(7).map(({ day, answers }) => [day, answers]),
      [[start, 1], [new Date(midnight - 1).setHours(0, 0, 0, 0), 1], [midnight, 2]],
    );
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
