import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import type { AskPersona, PersonaRequest, RunRequest, RunResult } from '@fuse/agent-core';
import {
  type AgentStreamEvent,
  type AgentStreamEventType,
  LIFECYCLE_STAGES,
  STAGE_LOCKED,
  stageBlocker,
} from '@fuse/shared';
import { openStore } from './db/index.ts';
import { createExecution } from './execution.ts';
import { addMission, ALL_ALLOWED, lockSpecOf } from './testing.ts';

type Script = (request: RunRequest, say: (type: AgentStreamEventType, content: string) => void) => Promise<RunResult>;

const answerOf = (reply: string, buildPlan: string | null = null) => ({ reply, buildPlan, specUpdate: null });

/** A mission in a throwaway folder, with a builder that does what `script` says and personas that say what `ask` says. */
function setup(t: TestContext, { git: useGit = true, scripts = { test: 'node check.mjs' } as object } = {}) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'fuse-exec-')));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts }));
  writeFileSync(join(dir, 'check.mjs'), "import { existsSync } from 'node:fs'; process.exit(existsSync('done.txt') ? 0 : 1);");
  if (useGit) {
    git('init', '-b', 'main');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.com');
    git('add', '-A');
    git('commit', '-m', 'first');
  }
  const store = openStore(':memory:');
  t.after(() => store.close());
  store.addWorkspace(dir);
  const mission = addMission(store, dir);

  const sent: AgentStreamEvent[] = [];
  const prompts: string[] = [];
  let script: Script = async () => ({ status: 'succeeded', text: '' });
  const waiting: (() => void)[] = [];
  /** Everything that was asked of a persona. It must stay empty until the user has allowed the build. */
  const asked: PersonaRequest[] = [];
  let ask: AskPersona = async () => answerOf('On it.', '1. Add done.txt');
  const execution = createExecution({
    store,
    ask(request) {
      asked.push(request);
      return ask(request);
    },
    send(event) {
      sent.push(event);
      if (event.type === 'done' || event.type === 'error') waiting.shift()?.();
    },
    runner: {
      id: 'managed-api',
      preflight: async () => null,
      async run(request) {
        prompts.push(request.prompt);
        const say = (type: AgentStreamEventType, content: string) =>
          request.emit({ missionId: request.missionId, runId: request.runId, runnerId: 'managed-api', type, content, timestamp: 1 });
        const result = await script(request, say);
        say(
          result.status === 'failed' ? 'error' : 'done',
          { succeeded: '', failed: 'It broke', cancelled: 'Stopped' }[result.status],
        );
        return result;
      },
    },
  });
  const order = (text: string, startsBuild = false) => execution.sendOrder({ missionId: mission.id, order: text, startsBuild });
  const tell = (text: string) => execution.sendMessage({ missionId: mission.id, text });
  /** Sends an order and waits until the page hears that its run ended. */
  async function run(text: string, next: Script) {
    script = next;
    const ended = new Promise<void>((resolve) => waiting.push(resolve));
    const result = await order(text);
    await ended;
    return result;
  }
  const grant = (permissions = ALL_ALLOWED) =>
    execution.grantEngine({ missionId: mission.id, permissions });
  /** Takes the mission to Build, as the user does: a locked spec, then the permission. */
  async function approve() {
    lockSpecOf(store, mission.id);
    await grant();
  }
  /** An agent that works until it is stopped. */
  const untilStopped: Script = ({ signal }) =>
    new Promise((resolve) => {
      const stop = () => resolve({ status: 'cancelled', text: '' });
      if (signal.aborted) stop();
      else signal.addEventListener('abort', stop);
    });
  const build = (file = 'done.txt') =>
    run('Build it', async ({ cwd }) => {
      writeFileSync(join(cwd, file), 'x\n');
      return { status: 'succeeded', text: 'Built' };
    });
  const use = (next: Script) => (script = next);
  const answerWith = (next: AskPersona) => (ask = next);
  /** A persona that writes until it is stopped. Resolves once it has started. */
  const neverAnswer = () =>
    new Promise<void>((resolve) =>
      answerWith(({ signal }) => {
        resolve();
        return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
      }),
    );
  /** The timeline without ids and times. */
  const said = () =>
    store.listMissionEvents(mission.id).flatMap((event) =>
      event.kind === 'message' ? [event.text] : event.kind === 'reply' ? [`${event.persona}: ${event.text}`] : [],
    );
  return {
    dir, git, store, id: mission.id, execution, sent, prompts, asked, order, tell, run, grant, approve, build, use, untilStopped,
    answerWith, neverAnswer, said,
  };
}

test('nothing is sent, built, or read before the spec is locked and the user allows the build', async (t) => {
  const { dir, git, id, store, execution, asked, prompts, order, tell, grant } = setup(t);
  const nothingHappened = () => {
    assert.deepEqual([asked, prompts], [[], []]);
    assert.equal(existsSync(join(dir, '.fuse-worktrees')), false);
    assert.equal(git('branch', '--format=%(refname:short)'), 'main');
  };
  await assert.rejects(order('Build it'), /Lock the spec first/);
  await assert.rejects(grant(), /Lock the spec first/);
  lockSpecOf(store, id);
  await assert.rejects(order('Build it', true), /Allow the build first/);
  await assert.rejects(tell('hi'), /Move the mission to Verify first/);
  await assert.rejects(execution.createWorktree(id), /Allow the build first/);
  await assert.rejects(execution.runVerify(id), /Allow the build first/);
  await assert.rejects(execution.commitAndMerge(id, 'x'), /Allow the build first/);
  await assert.rejects(execution.updateStage(id, 'build'), /Allow the build first/);
  assert.equal(store.isWorkspaceApproved(dir), false);
  nothingHappened();

  for (const missing of ['allowWorkspaceRW', 'allowGitWorktree', 'allowTerminal'] as const) {
    await assert.rejects(grant({ ...ALL_ALLOWED, [missing]: false }), /all three permissions/);
  }
  assert.equal(store.getEngine(id), null);

  const mission = await grant();
  assert.equal(mission.stage, 'build');
  const { buildEngine } = await execution.getExecution(id);
  assert.deepEqual(buildEngine?.config, { engine: 'managed-api' });
  assert.deepEqual({ ...buildEngine?.grant, grantedAt: 0 }, { missionId: id, engine: 'managed-api', ...ALL_ALLOWED, grantedAt: 0 });
  assert.equal(store.isWorkspaceApproved(dir), true);
  nothingHappened();
});

test('small talk in Build gets a reply and builds nothing, and a request for work starts a build with the plan', async (t) => {
  const { git, store, id, prompts, asked, order, approve, run, answerWith, said } = setup(t);
  await approve();
  answerWith(async () => answerOf('Hey. Shall I start with the first milestone?'));
  assert.deepEqual(await order('hi'), { dispatched: false, reply: 'Hey. Shall I start with the first milestone?' });
  assert.deepEqual([prompts, store.listRuns(id), store.getWorktree(id)], [[], [], null]);
  assert.equal(git('branch', '--format=%(refname:short)'), 'main');
  assert.deepEqual(said(), ['hi', 'agent: Hey. Shall I start with the first milestone?']);
  const [first] = asked;
  assert.deepEqual([first?.persona, first?.taskType, first?.sessionState?.stage], ['agent', 'direct', 'build']);
  assert.ok(first?.sessionState?.files.includes('check.mjs'));

  answerWith(async () => answerOf('I will add the file.', '1. Add done.txt'));
  const result = await run('yes please', async () => ({ status: 'succeeded', text: '' }));
  assert.deepEqual(
    asked[1]?.messages.map(({ role, content }) => `${role}: ${content}`),
    ['user: hi', 'assistant: Hey. Shall I start with the first milestone?', 'user: yes please'],
  );
  assert.match(prompts[0] ?? '', /## Plan\n[\s\S]*1\. Add done\.txt/);
  assert.equal(result.dispatched && result.dispatch.summary, 'I will add the file.', 'the user reads what the persona said');

  answerWith(async () => Promise.reject(new Error('Fuse is busy.')));
  await assert.rejects(order('And now?'), /^Error: Fuse is busy\.$/);
  assert.equal(said().includes('And now?'), false, 'a message without a reply is not kept');
});

test('the Start build button builds in any case, with or without a plan', async (t) => {
  const { id, store, prompts, sent, order, approve, answerWith } = setup(t);
  await approve();
  const ended = () => sent.filter(({ type }) => type === 'done').length;
  const build = async () => {
    const before = ended();
    assert.ok((await order('Build milestone 1', true)).dispatched);
    while (ended() === before) await new Promise((resolve) => setImmediate(resolve));
  };
  answerWith(async () => answerOf('Sure.'));
  await build();
  answerWith(async () => Promise.reject(new Error('Fuse is busy.')));
  await build();
  assert.equal(prompts.length, 2);
  for (const prompt of prompts) assert.doesNotMatch(prompt, /## Plan/);
  const dispatch = store.listMissionEvents(id).findLast((event) => event.kind === 'order')?.dispatch;
  assert.match(dispatch?.summary ?? '', /^Builds milestone 1/);
});

test('a reply can be stopped, blocks a second message, and does not keep a mission alive', async (t) => {
  const { id, execution, prompts, order, approve, neverAnswer, said } = setup(t);
  await approve();
  let asking = neverAnswer();
  const stopped = assert.rejects(order('Build it', true), /cancelled/);
  await asking;
  await assert.rejects(order('Again'), /Wait until the reply is here/);
  await execution.cancelReply(id);
  await stopped;
  assert.deepEqual(said(), []);

  asking = neverAnswer();
  const deleted = assert.rejects(order('Once more'), /cancelled/);
  await asking;
  assert.deepEqual(await execution.deleteMission(id), []);
  await deleted;
  assert.deepEqual(prompts, []);
});

test('Fuse Bot hears about the checks in Verify, and answers without running anything', async (t) => {
  const { id, execution, prompts, asked, tell, approve, build, answerWith, said } = setup(t);
  await approve();
  await build('other.txt');
  await execution.updateStage(id, 'verify');
  await execution.runVerify(id);
  answerWith(async () => answerOf('One check failed. done.txt is missing.'));
  await tell('What went wrong?');
  const last = asked.at(-1);
  assert.deepEqual([last?.persona, last?.taskType, last?.sessionState?.checks[0]?.passed], ['bot', 'verify', false]);
  assert.deepEqual(last?.sessionState?.changedFiles, ['other.txt']);
  assert.deepEqual(said().slice(-2), ['What went wrong?', 'bot: One check failed. done.txt is missing.']);
  assert.equal(prompts.length, 1);
});

test('an approval of one mission does not cover another', async (t) => {
  const { dir, id, store, execution, asked, approve } = setup(t);
  await approve();
  const other = addMission(store, dir, 'Other');
  lockSpecOf(store, other.id);
  await assert.rejects(execution.sendOrder({ missionId: other.id, order: 'x', startsBuild: true }), /Allow the build first/);
  await assert.rejects(execution.runVerify(other.id), /Allow the build first/);
  assert.equal(store.getEngine(other.id), null);
  assert.notEqual(store.getEngine(id), null);
  assert.deepEqual(asked, []);
});

test('a mission goes from an approved engine to a merged change, and every gate holds until its work is done', async (t) => {
  const { dir, git, id, store, execution, prompts, order, approve, build } = setup(t);
  await approve();
  await assert.rejects(execution.updateStage(id, 'verify'), /Needs a finished build first/);
  await build('other.txt');
  const dispatch = store.listMissionEvents(id).findLast((event) => event.kind === 'order')?.dispatch;
  assert.equal(dispatch?.order, 'Build it');
  assert.equal(dispatch?.enginePrompt, prompts[0], 'the prompt on record is the one that was sent');
  assert.match(prompts[0] ?? '', /Build it/);
  assert.equal(git('status', '--porcelain'), '', 'the workspace must stay untouched');

  await execution.updateStage(id, 'verify');
  assert.deepEqual((await execution.runVerify(id)).map(({ passed }) => passed), [false]);
  await assert.rejects(execution.updateStage(id, 'ship'), /Needs passing checks first/);
  await assert.rejects(order('x'), /Go back to Build/);

  await execution.updateStage(id, 'build');
  await build();
  assert.match(prompts[1] ?? '', /npm run test/, 'the failed check goes to the engine');
  await execution.updateStage(id, 'verify');
  assert.deepEqual((await execution.runVerify(id)).map(({ passed }) => passed), [true]);
  await execution.updateStage(id, 'ship');
  assert.deepEqual((await execution.getDiff(id)).map(({ path }) => path), ['done.txt', 'other.txt']);

  const worktree = (await execution.getExecution(id)).worktree;
  const merged = await execution.commitAndMerge(id, 'Add done');
  assert.equal(merged.status, 'completed');
  assert.equal(merged.worktreePath, null);
  assert.equal(existsSync(worktree?.worktreePath ?? dir), false);
  assert.equal(git('log', '-1', '--format=%s'), 'Add done');
  assert.equal(readFileSync(join(dir, 'done.txt'), 'utf8').trim(), 'x');
  await assert.rejects(order('x'), /This mission is finished/);
});

test('a change after the checks closes the gate again', async (t) => {
  const { id, execution, approve, build } = setup(t);
  await approve();
  await build();
  await execution.updateStage(id, 'verify');
  await execution.runVerify(id);
  await execution.updateStage(id, 'ship');
  const { worktree, verified } = await execution.getExecution(id);
  assert.equal(verified, true);
  writeFileSync(join(worktree?.worktreePath ?? '', 'sneaky.txt'), 'x');
  assert.equal((await execution.getExecution(id)).verified, false);
  await assert.rejects(execution.commitAndMerge(id, 'x'), /changed after the checks/);
});

test('a run is recorded as it was sent, with text joined, and is on record before the page hears it ended', async (t) => {
  const { id, store, execution, sent, run, approve } = setup(t);
  await approve();
  const statusWhenHeard: (string | undefined)[] = [];
  const push = sent.push.bind(sent);
  sent.push = (event) => {
    if (event.type === 'done') statusWhenHeard.push(store.listRuns(id)[0]?.status);
    return push(event);
  };
  await run('Build it', async (_request, say) => {
    say('text', 'Hel');
    say('text', 'lo');
    say('tool_use', 'Read');
    say('text', 'Bye');
    return { status: 'succeeded', text: 'Bye' };
  });
  assert.deepEqual(sent.map(({ content }) => content), ['Hel', 'lo', 'Read', 'Bye', '']);
  const { events, runs } = await execution.getExecution(id);
  assert.deepEqual(events.map(({ type, content }) => [type, content]), [
    ['text', 'Hello'],
    ['tool_use', 'Read'],
    ['text', 'Bye'],
    ['done', ''],
  ]);
  assert.equal(runs[0]?.status, 'succeeded');
  assert.deepEqual(statusWhenHeard, ['succeeded']);
  const last = store.listMissionEvents(id).at(-1);
  assert.ok(last?.kind === 'order' && last.runId === runs[0]?.id && last.dispatch.order === 'Build it');
});

test('one run per mission, and stopping it frees the mission', async (t) => {
  const { id, execution, order, approve, grant, use, untilStopped } = setup(t);
  await approve();
  use(untilStopped);
  const first = await order('Build it');
  assert.ok(first.dispatched);
  await assert.rejects(order('Again'), /Wait until the run ends/);
  await assert.rejects(grant(), /Wait until the run ends/);
  await assert.rejects(execution.updateStage(id, 'verify'), /Stop the run first/);
  await execution.cancelRun(first.run.id);
  assert.equal((await execution.getExecution(id)).runs[0]?.status, 'cancelled');
  use(async () => ({ status: 'succeeded', text: '' }));
  assert.ok((await order('Again')).dispatched);
});

test('a discard deletes the work, stays in build with the same engine, and needs a new build', async (t) => {
  const { git, id, execution, approve, build } = setup(t);
  await approve();
  await build();
  const mission = await execution.discardWorktree(id);
  assert.deepEqual([mission.stage, mission.status, mission.worktreePath], ['build', 'active', null]);
  assert.equal(git('branch', '--format=%(refname:short)'), 'main');
  await assert.rejects(execution.updateStage(id, 'verify'), /Needs a finished build first/);
  await assert.rejects(execution.discardWorktree(id), /no worktree/);
  await build();
  await execution.updateStage(id, 'verify');
});

test('outside git the agent works in the folder itself, and the mission can still finish', async (t) => {
  const { dir, id, execution, approve, build } = setup(t, { git: false });
  await approve();
  await build();
  assert.equal(existsSync(join(dir, 'done.txt')), true);
  assert.deepEqual(await execution.getDiff(id), []);
  await execution.updateStage(id, 'verify');
  assert.equal((await execution.runVerify(id))[0]?.passed, true);
  await execution.updateStage(id, 'ship');
  assert.equal((await execution.commitAndMerge(id, 'x')).status, 'completed');
});

test('a stage opens only from the stage before it', async (t) => {
  const { id, store, execution, grant, build } = setup(t);
  const locked = async () => {
    const mission = store.getMission(id);
    const state = await execution.getExecution(id);
    return LIFECYCLE_STAGES.filter((to) => to !== mission.stage && stageBlocker(to, mission, state) === STAGE_LOCKED);
  };
  assert.deepEqual(await locked(), ['build', 'verify', 'ship']);
  await assert.rejects(execution.updateStage(id, 'spec'), /Needs checkpoints 1 to 5 first/);
  await assert.rejects(execution.updateStage(id, 'build'), new RegExp(STAGE_LOCKED));
  await assert.rejects(execution.updateStage(id, 'ship'), new RegExp(STAGE_LOCKED));
  lockSpecOf(store, id);
  assert.deepEqual(await locked(), ['plan', 'verify', 'ship']);
  await grant();
  await build();
  assert.deepEqual(await locked(), ['plan', 'spec', 'ship']);
  await execution.updateStage(id, 'verify');
  await execution.runVerify(id);
  assert.deepEqual(await locked(), ['plan', 'spec']);
  assert.equal(store.getMission(id).stage, 'verify');
});

test('deleting a mission stops its agent and leaves no worktree, branch, or record', async (t) => {
  const { dir, git, id, store, execution, order, approve, build, use, untilStopped } = setup(t);
  await approve();
  await build();
  const worktreePath = store.getWorktree(id)?.worktreePath ?? '';
  assert.equal(existsSync(worktreePath), true);
  use(untilStopped);
  await order('Again');
  const other = addMission(store, dir, 'Other');

  assert.deepEqual((await execution.deleteMission(id)).map((mission) => mission.id), [other.id]);
  assert.equal(existsSync(worktreePath), false);
  assert.equal(git('branch', '--format=%(refname:short)'), 'main');
  assert.equal(git('status', '--porcelain'), '');
  assert.deepEqual([store.listRuns(id), store.listRunEvents(id), store.listMissionEvents(id)], [[], [], []]);
  assert.deepEqual([store.getSpec(id), store.getEngine(id), store.listMentorMessages(id)], [null, null, []]);
  await assert.rejects(execution.deleteMission(id), /does not exist/);
});

test('a mission can be deleted after its project folder is gone', async (t) => {
  const { dir, id, store, execution, approve, build } = setup(t);
  t.mock.method(console, 'warn', () => {});
  await approve();
  await build();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  assert.deepEqual(await execution.deleteMission(id), []);
  assert.deepEqual(store.listMissions(), []);
});

test('deleting a workspace forgets its missions and touches nothing in the folder', async (t) => {
  const { dir, git, id, store, execution, order, approve, build, use, untilStopped } = setup(t);
  await approve();
  await build();
  const worktreePath = store.getWorktree(id)?.worktreePath ?? '';
  use(untilStopped);
  await order('Again');

  await execution.deleteWorkspace(dir);
  assert.deepEqual([store.listWorkspaces(), store.listMissions(), store.listRuns(id)], [[], [], []]);
  assert.equal(existsSync(join(worktreePath, 'done.txt')), true);
  assert.equal(git('status', '--porcelain'), '');
  await assert.rejects(execution.deleteWorkspace(dir), /does not exist/);
});
