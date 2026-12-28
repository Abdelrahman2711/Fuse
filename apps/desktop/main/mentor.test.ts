import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { type TestContext, test } from 'node:test';
import type { AskPersona, PersonaRequest } from '@fuse/agent-core';
import { isReadyToLock, SPEC_CHECKPOINTS, type SpecUpdate } from '@fuse/shared';
import { openStore } from './db/index.ts';
import { createMentor } from './mentor.ts';
import { addMission } from './testing.ts';

const update = (change: Partial<SpecUpdate>): SpecUpdate => ({
  title: null,
  idea: null,
  checkpoints: [],
  mustHaves: [],
  cutList: [],
  milestones: [],
  ...change,
});
const say = (reply: string, change?: Partial<SpecUpdate>) => ({ reply, buildPlan: null, specUpdate: change ? update(change) : null });
const settle = (stage: 'plan' | 'spec') =>
  SPEC_CHECKPOINTS.filter((checkpoint) => checkpoint.stage === stage && checkpoint.id !== 'review').map(({ id }) => ({
    id,
    decisions: [`Decided ${id}`],
    complete: true,
  }));

function setup(t: TestContext) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.addWorkspace('/w');
  const asked: PersonaRequest[] = [];
  let ask: AskPersona = async () => say('Hey, good to see you. What are you thinking about building?');
  const mentor = createMentor({
    store,
    ask(request) {
      asked.push(request);
      return ask(request);
    },
  });
  const start = (text = 'hi') => mentor.start({ text, workspacePath: '/w' });
  const answerWith = (next: AskPersona) => (ask = next);
  return { store, mentor, asked, start, answerWith };
}

test('"hi" starts a conversation with the natural reply as it came, and settles nothing', async (t) => {
  const { asked, start } = setup(t);
  const { mission, spec, messages, markdown } = await start('hi');
  assert.deepEqual(messages.map(({ role, text }) => [role, text]), [
    ['user', 'hi'],
    ['mentor', 'Hey, good to see you. What are you thinking about building?'],
  ]);
  assert.deepEqual([mission.title, mission.stage, spec.idea], ['New mission', 'plan', '']);
  assert.ok(Object.values(spec.checkpoints).every(({ decisions, completedAt }) => decisions.length === 0 && completedAt === null));
  assert.equal(spec.missionId, mission.id);
  assert.match(markdown, /## Idea\n\nOpen/);
  assert.deepEqual([asked[0]?.persona, asked[0]?.taskType, asked[0]?.missionId], ['mentor', 'plan', null]);
  assert.deepEqual(asked[0]?.messages, [{ role: 'user', content: 'hi' }]);
  assert.deepEqual(asked[0]?.sessionState?.files, [], 'the Mentor gets no files');
});

test('a conversation fills the spec in any order, names the mission, and ends with the lock of the user', async (t) => {
  const { store, mentor, asked, start, answerWith } = setup(t);
  const { id } = (await start()).mission;
  answerWith(async () => say('Nice.', { title: 'Plant reminder', idea: 'Reminds one person to water plants.', checkpoints: settle('spec').slice(0, 1) }));
  let session = await mentor.send({ missionId: id, text: 'An app that reminds me to water my plants, on Windows' });
  assert.deepEqual([session.mission.title, session.mission.stage, session.spec.idea], ['Plant reminder', 'plan', 'Reminds one person to water plants.']);
  assert.deepEqual(asked[1]?.messages.map(({ role }) => role), ['user', 'assistant', 'user']);
  await assert.rejects(mentor.lockSpec(id), /every checkpoint/);

  answerWith(async () => say('Good.', { checkpoints: settle('plan'), mustHaves: ['Reminders'] }));
  session = await mentor.send({ missionId: id, text: 'you decide the rest' });
  assert.equal(session.mission.stage, 'spec');
  answerWith(async () => say('That is all.', { checkpoints: settle('spec'), milestones: [{ title: 'Reminders', tasks: [] }] }));
  session = await mentor.send({ missionId: id, text: 'ok' });
  assert.equal(isReadyToLock(session.spec), true);

  answerWith(async () => say('You are welcome.'));
  session = await mentor.send({ missionId: id, text: 'thanks' });
  assert.equal(isReadyToLock(session.spec), true, 'small talk reopens nothing');
  session = await mentor.lockSpec(id);
  assert.notEqual(session.spec.lockedAt, null);
  assert.equal(session.mission.stage, 'spec', 'the lock alone does not open Build');
  await assert.rejects(mentor.send({ missionId: id, text: 'One more' }), /locked/);
  assert.equal(store.getEngine(id), null);
});

test('one long first message can settle all of Plan', async (t) => {
  const { start, answerWith } = setup(t);
  answerWith(async () => say('Clear.', { title: 'Plants', checkpoints: settle('plan'), mustHaves: ['Reminders'] }));
  const { mission } = await start('Everything at once');
  assert.deepEqual([mission.title, mission.stage], ['Plants', 'spec']);
});

test('without a reply there is no mission and no kept message', async (t) => {
  const { store, mentor, asked, start, answerWith } = setup(t);
  await assert.rejects(mentor.start({ text: 'hi', workspacePath: '/elsewhere' }), /workspace first/);
  await assert.rejects(start('  '), /cannot be empty/);
  assert.equal(asked.length, 0);

  const busy: AskPersona = async () => Promise.reject(new Error('Fuse is busy.'));
  answerWith(busy);
  await assert.rejects(start(), /Fuse is busy/);
  assert.deepEqual(store.listMissions(), []);

  answerWith(async () => say('Hello.'));
  const first = await start();
  answerWith(busy);
  await assert.rejects(mentor.send({ missionId: first.mission.id, text: 'Students' }), /Fuse is busy/);
  assert.deepEqual((await mentor.getSession(first.mission.id)).messages, first.messages);
});

test('a reply can be stopped, with and without a mission, and leaves everything as it was', async (t) => {
  const { store, mentor, start, answerWith } = setup(t);
  const first = await start();
  const { id } = first.mission;
  const neverAnswer = () =>
    new Promise<void>((resolve) =>
      answerWith(({ signal }) => {
        resolve();
        return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
      }),
    );
  let asking = neverAnswer();
  const sending = assert.rejects(mentor.send({ missionId: id, text: 'Students' }), /cancelled/);
  await asking;
  await assert.rejects(mentor.send({ missionId: id, text: 'Again' }), /Wait for the reply/);
  await assert.rejects(mentor.lockSpec(id), /Wait for the reply/);
  await mentor.cancel(id);
  await sending;
  assert.deepEqual(await mentor.getSession(id), first);

  asking = neverAnswer();
  const starting = assert.rejects(start('Another one'), /cancelled/);
  await asking;
  await mentor.cancel(null);
  await starting;
  assert.equal(store.listMissions().length, 1);
});

test('a mission from before Fuse had specs starts the conversation without a request, and its stage goes back to plan', async (t) => {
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
  const mentor = createMentor({ store, ask: () => assert.fail('Opening a mission sends nothing.') });
  const session = await mentor.getSession(id);
  assert.deepEqual([session.mission.stage, session.spec.idea, session.messages.length], ['plan', 'Old mission', 2]);
  assert.deepEqual((await mentor.getSession(id)).messages, session.messages, 'opening it again adds nothing');
});

test('revising decision two keeps later decisions and the next open question', async t => {
  const { mentor, start, answerWith } = setup(t);
  const { id: missionId } = (await start()).mission;
  const five = [...settle('plan'), ...settle('spec')].slice(0, 5);
  answerWith(async () => say('Which platform?', { checkpoints: five, mustHaves: ['Search'] }));
  const before = await mentor.send({ missionId, text: 'Confirm those choices' });
  const after = await mentor.send({ missionId, text: 'Update decision 2.1: Track watering' });
  assert.deepEqual(after.spec.checkpoints.pitch.decisions, ['Track watering']);
  assert.equal(after.spec.currentCheckpoint, before.spec.currentCheckpoint);
  for (const { id } of SPEC_CHECKPOINTS) {
    if (id !== 'pitch') assert.deepEqual(after.spec.checkpoints[id], before.spec.checkpoints[id]);
  }
  assert.match(after.messages.at(-1)!.text, /Which platform/);
  await assert.rejects(mentor.send({ missionId, text: 'Update decision 11.1: locked' }));
});

test('a help request cannot commit a decision even if the provider returns notes', async t => {
  const { mentor, start, answerWith } = setup(t);
  const initial = await start();
  answerWith(async () => say('A suggestion', { checkpoints: settle('plan'), mustHaves: ['Search'] }));
  for (const text of ['Why choose that?', 'Suggest a default', 'Show me an example']) {
    const session = await mentor.send({ missionId: initial.mission.id, text });
    assert.deepEqual(session.spec, initial.spec);
  }
});
