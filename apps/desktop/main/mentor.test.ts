import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { type TestContext, test } from 'node:test';
import type { AgentRunner, RunRequest, RunResult } from '@fuse/agent-core';
import { type EngineConfig, isReadyToLock, isStageSpecified, SPEC_CHECKPOINTS } from '@fuse/shared';
import { openStore } from './db/index.ts';
import { TALK_ONLY } from './engines.ts';
import { createMentor } from './mentor.ts';
import { addMission } from './testing.ts';

function setup(t: TestContext) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.addWorkspace('/w');
  const started: string[] = [];
  const requests: RunRequest[] = [];
  let answer: (request: RunRequest) => Promise<RunResult> = async () => ({ status: 'failed', text: '' });
  const mentor = createMentor({
    store,
    createRunner: async (config: EngineConfig): Promise<AgentRunner> => {
      started.push(config.engine);
      return {
        id: 'claude',
        preflight: async () => null,
        run(request) {
          requests.push(request);
          return answer(request);
        },
      };
    },
  });
  const start = () => mentor.start({ title: 'Habit app', idea: 'An app that tracks habits', workspacePath: '/w' });
  const answerWith = (next: typeof answer) => (answer = next);
  return { store, mentor, started, requests, start, answerWith };
}

/** Good enough for every guided question. */
const ANSWERS = [
  'Students who forget to revise, and who use paper lists today',
  'A habit tracker for students that plans around exams, unlike general trackers',
  'Must have: daily check-in, exam calendar. Cut: social feed, themes',
  'Open the app, add an exam, get a daily plan, check it off',
  'Calm and exact, dark, like Linear',
  'A web app with TypeScript, React, and SQLite',
  'No AI and no outside services',
  'Email sign-in, habits stored in the database, notes stay private',
  'One developer, two weeks, must work offline',
  '1. Daily check-in 2. Exam calendar 3. Daily plan',
];

test('guided questions take an idea to a locked spec without starting anything', async (t) => {
  const { store, mentor, started, start } = setup(t);
  let session = await start();
  const { id } = session.mission;
  assert.equal(session.engine, null);
  assert.deepEqual(session.messages.map(({ role, source }) => [role, source]), [['user', null], ['mentor', 'guided']]);
  assert.equal(session.messages[0]?.text, 'An app that tracks habits');
  await assert.rejects(mentor.lockSpec(id));

  let turns = 0;
  while (!isReadyToLock(session.spec)) {
    const text = ANSWERS[SPEC_CHECKPOINTS.findIndex((checkpoint) => checkpoint.id === session.spec.currentCheckpoint)] ?? 'Yes';
    session = await mentor.send({ missionId: id, text });
    assert.equal(session.mission.stage, isStageSpecified(session.spec, 'plan') ? 'spec' : 'plan');
    assert.ok(++turns < 40, `stuck at ${session.spec.currentCheckpoint}`);
  }
  session = await mentor.lockSpec(id);
  assert.notEqual(session.spec.lockedAt, null);
  assert.equal(session.mission.stage, 'spec', 'the lock alone does not open Build');
  await assert.rejects(mentor.send({ missionId: id, text: 'One more' }), /locked/);
  await assert.rejects(mentor.setEngine({ missionId: id, config: { engine: 'opencode' } }), /locked/);
  assert.deepEqual(started, []);
  assert.equal(store.getEngine(id, 'build'), null);
});

test('an engine answers only after the user linked it, without tools, in an empty folder that is then removed', async (t) => {
  const { store, mentor, started, requests, start, answerWith } = setup(t);
  const { id } = (await start()).mission;
  await mentor.send({ missionId: id, text: 'Students' });
  assert.deepEqual(started, []);

  store.grantEngine(id, 'mentor', { engine: 'mcp', command: 'claude' }, TALK_ONLY);
  let files: string[] | null = null;
  answerWith(async ({ cwd }) => {
    files = readdirSync(cwd);
    return { status: 'succeeded', text: 'no valid answer' };
  });
  const session = await mentor.send({ missionId: id, text: 'Students who forget to revise' });
  assert.ok(started.length > 0 && started.every((engine) => engine === 'mcp'));
  assert.ok(requests.every(({ access }) => access === 'none'));
  assert.deepEqual(files, []);
  assert.ok(requests.every(({ cwd }) => !existsSync(cwd)));
  const reply = session.messages.at(-1);
  assert.equal(reply?.source, 'guided', 'an unreadable answer falls back to a guided question');
  assert.ok(reply?.fallbackReason);

  await mentor.setEngine({ missionId: id, config: null });
  const before = started.length;
  await mentor.send({ missionId: id, text: 'They use paper lists' });
  assert.equal(started.length, before);
});

test('what cannot be limited to talking cannot be linked', async (t) => {
  const { store, mentor, start } = setup(t);
  const { id } = (await start()).mission;
  await assert.rejects(mentor.setEngine({ missionId: id, config: { engine: 'mcp', command: 'node agent.mjs' } }), /can only link/);
  await assert.rejects(mentor.setEngine({ missionId: id, config: { engine: 'managed-api' } }), /not available yet/);
  assert.equal(store.getEngine(id, 'mentor'), null);
});

test('a cancelled reply keeps neither the message nor a change to the spec', async (t) => {
  const { store, mentor, start, answerWith } = setup(t);
  const first = await start();
  const { id } = first.mission;
  store.grantEngine(id, 'mentor', { engine: 'opencode' }, TALK_ONLY);
  const running = new Promise<void>((resolve) =>
    answerWith(({ signal }) => {
      resolve();
      return new Promise((end) => signal.addEventListener('abort', () => end({ status: 'cancelled', text: '' })));
    }),
  );
  const sending = assert.rejects(mentor.send({ missionId: id, text: 'Students' }));
  await running;
  assert.equal(mentor.isAnswering('opencode'), true);
  await assert.rejects(mentor.send({ missionId: id, text: 'Again' }), /Wait until the mentor has answered/);
  await mentor.cancel(id);
  await sending;
  assert.equal(mentor.isAnswering('opencode'), false);
  const after = await mentor.getSession(id);
  assert.deepEqual([after.spec, after.messages], [first.spec, first.messages]);
});

test('a mission from before Fuse had specs starts the conversation, and its stage goes back to plan', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fuse-mentor-test-'));
  const path = join(dir, 'fuse.db');
  const before = openStore(path);
  before.addWorkspace('/w');
  const { id } = addMission(before, '/w', 'Old mission');
  before.close();
  const db = new DatabaseSync(path);
  db.exec("DELETE FROM mission_specs; DELETE FROM mentor_messages; UPDATE missions SET stage = 'spec'");
  db.close();

  const store = openStore(path);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const mentor = createMentor({ store, createRunner: () => assert.fail('No engine is linked.') });
  const session = await mentor.getSession(id);
  assert.deepEqual([session.mission.stage, session.spec.idea, session.messages.length], ['plan', 'Old mission', 2]);
  assert.deepEqual((await mentor.getSession(id)).messages, session.messages, 'opening it again adds nothing');
});
