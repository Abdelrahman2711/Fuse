import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import type { AgentRunner, RunRequest, RunResult } from '@fuse/agent-core';
import { type AgentStreamEvent, type AgentStreamEventType, LIFECYCLE_STAGES, STAGE_LOCKED, stageBlocker } from '@fuse/shared';
import { openStore } from './db/index.ts';
import { createExecution } from './execution.ts';

type Script = (request: RunRequest, say: (type: AgentStreamEventType, content: string) => void) => Promise<RunResult>;

/** A mission in a throwaway folder, with an agent that does what `script` says. */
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
  const mission = store.createMission({
    title: 'Add done',
    workspacePath: dir,
    brief: {
      idea: 'Add a done file',
      answers: [{ questionId: 'q', question: 'Which name?', selected: ['done.txt'], custom: 'lower case' }],
    },
  });

  const sent: AgentStreamEvent[] = [];
  const prompts: string[] = [];
  let script: Script = async () => ({ status: 'succeeded', text: '' });
  const waiting: (() => void)[] = [];
  const execution = createExecution({
    store,
    send(event) {
      sent.push(event);
      if (event.type === 'done' || event.type === 'error') waiting.shift()?.();
    },
    createRunner: async (id): Promise<AgentRunner> => ({
      id,
      preflight: async () => null,
      async run(request) {
        prompts.push(request.prompt);
        const say = (type: AgentStreamEventType, content: string) =>
          request.emit({ missionId: request.missionId, runId: request.runId, runnerId: id, type, content, timestamp: 1 });
        const result = await script(request, say);
        say(
          result.status === 'failed' ? 'error' : 'done',
          { succeeded: '', failed: 'It broke', cancelled: 'Stopped' }[result.status],
        );
        return result;
      },
    }),
  });
  /** Starts a run and waits until the page hears that it ended. */
  async function run(prompt: string, next: Script) {
    script = next;
    const ended = new Promise<void>((resolve) => waiting.push(resolve));
    const result = await execution.startRun(mission.id, 'claude', prompt);
    await ended;
    return result;
  }
  /** An agent that works until it is stopped. */
  const untilStopped: Script = ({ signal }) =>
    new Promise((resolve) => {
      const stop = () => resolve({ status: 'cancelled', text: '' });
      if (signal.aborted) stop();
      else signal.addEventListener('abort', stop);
    });
  const plan = () => run('Plan it', async () => ({ status: 'succeeded', text: 'The plan' }));
  const build = (file = 'done.txt') =>
    run('Build it', async ({ cwd }) => {
      writeFileSync(join(cwd, file), 'x\n');
      return { status: 'succeeded', text: 'Built' };
    });
  const use = (next: Script) => (script = next);
  return { dir, git, store, id: mission.id, execution, sent, prompts, run, plan, build, use, untilStopped };
}

test('a mission goes from plan to a merged change, and every gate holds until its work is done', async (t) => {
  const { dir, git, id, execution, prompts, plan, build } = setup(t);
  await assert.rejects(execution.updateStage(id, 'spec'), /Needs a plan first/);
  await assert.rejects(execution.updateStage(id, 'build'), /Needs a plan first/);
  await plan();
  assert.match(prompts[0] ?? '', /<idea>\nAdd a done file\n<\/idea>/);
  assert.match(prompts[0] ?? '', /Q: Which name\?\nA: done\.txt; lower case/);
  await execution.updateStage(id, 'build');
  await assert.rejects(execution.updateStage(id, 'verify'), /Needs a finished build first/);
  await build('other.txt');
  assert.match(prompts[1] ?? '', /<approved_plan>\nThe plan\n<\/approved_plan>/);
  assert.equal(git('status', '--porcelain'), '', 'the workspace must stay untouched');

  await execution.updateStage(id, 'verify');
  assert.deepEqual((await execution.runVerify(id)).map(({ passed }) => passed), [false]);
  await assert.rejects(execution.updateStage(id, 'ship'), /Needs passing checks first/);
  await assert.rejects(execution.startRun(id, 'claude', 'x'), /Go back to Build/);

  await execution.updateStage(id, 'build');
  await build();
  assert.match(prompts[2] ?? '', /<failed_check command="npm run test">/);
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
  await assert.rejects(execution.startRun(id, 'claude', 'x'), /This mission is finished/);
});

test('a change after the checks closes the gate again', async (t) => {
  const { id, execution, plan, build } = setup(t);
  await plan();
  await execution.updateStage(id, 'build');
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
  const { id, store, execution, sent, run } = setup(t);
  const statusWhenHeard: (string | undefined)[] = [];
  const push = sent.push.bind(sent);
  sent.push = (event) => {
    if (event.type === 'done') statusWhenHeard.push(store.listRuns(id)[0]?.status);
    return push(event);
  };
  await run('Plan it', async (_request, say) => {
    say('text', 'Hel');
    say('text', 'lo');
    say('tool_use', 'Read');
    say('text', 'Bye');
    return { status: 'succeeded', text: 'Bye' };
  });
  assert.deepEqual(sent.map(({ content }) => content), ['Hel', 'lo', 'Read', 'Bye', '']);
  const { events, runs, plan } = await execution.getExecution(id);
  assert.deepEqual(events.map(({ type, content }) => [type, content]), [
    ['text', 'Hello'],
    ['tool_use', 'Read'],
    ['text', 'Bye'],
    ['done', ''],
  ]);
  assert.equal(plan, 'Bye');
  assert.equal(runs[0]?.status, 'succeeded');
  assert.deepEqual(statusWhenHeard, ['succeeded']);
  assert.deepEqual(store.listMissionEvents(id).at(-1), { ...store.listMissionEvents(id).at(-1), kind: 'message', text: 'Plan it' });
});

test('one run per mission, and stopping it frees the mission', async (t) => {
  const { id, execution, use, untilStopped } = setup(t);
  use(untilStopped);
  const first = await execution.startRun(id, 'claude', 'Plan it');
  assert.ok(first.started);
  assert.equal(execution.missionOf('claude'), id);
  await assert.rejects(execution.startRun(id, 'claude', 'Again'), /Wait until the run ends/);
  await assert.rejects(execution.updateStage(id, 'spec'), /Stop the run first/);
  await execution.cancelRun(first.run.id);
  assert.equal(execution.missionOf('claude'), null);
  assert.equal((await execution.getExecution(id)).runs[0]?.status, 'cancelled');
});

test('a discard deletes the work, returns to plan, and needs a new build', async (t) => {
  const { git, id, execution, plan, build } = setup(t);
  await plan();
  await execution.updateStage(id, 'build');
  await build();
  const mission = await execution.discardWorktree(id);
  assert.deepEqual([mission.stage, mission.status, mission.worktreePath], ['plan', 'active', null]);
  assert.equal(git('branch', '--format=%(refname:short)'), 'main');
  await execution.updateStage(id, 'build');
  await assert.rejects(execution.updateStage(id, 'verify'), /Needs a finished build first/);
  await assert.rejects(execution.discardWorktree(id), /no worktree/);
});

test('outside git the agent works in the folder itself, and the mission can still finish', async (t) => {
  const { dir, id, execution, plan, build } = setup(t, { git: false });
  await plan();
  await execution.updateStage(id, 'build');
  await build();
  assert.equal(existsSync(join(dir, 'done.txt')), true);
  assert.deepEqual(await execution.getDiff(id), []);
  await execution.updateStage(id, 'verify');
  assert.equal((await execution.runVerify(id))[0]?.passed, true);
  await execution.updateStage(id, 'ship');
  assert.equal((await execution.commitAndMerge(id, 'x')).status, 'completed');
});

test('Local Brain is not offered work it cannot do', async (t) => {
  const { id, execution, plan } = setup(t);
  await plan();
  await execution.updateStage(id, 'build');
  await assert.rejects(execution.startRun(id, 'local-brain', 'Build it'), /cannot|not edit files/);
});

test('a stage opens only from the stage before it', async (t) => {
  const { id, store, execution, plan, build } = setup(t);
  const locked = async () => {
    const mission = store.getMission(id);
    const state = await execution.getExecution(id);
    return LIFECYCLE_STAGES.filter((to) => to !== mission.stage && stageBlocker(to, mission, state) === STAGE_LOCKED);
  };
  assert.deepEqual(await locked(), ['verify', 'ship']);
  await assert.rejects(execution.updateStage(id, 'ship'), new RegExp(STAGE_LOCKED));
  await plan();
  await execution.updateStage(id, 'spec');
  assert.deepEqual(await locked(), ['plan', 'verify', 'ship']);
  await execution.updateStage(id, 'build');
  await build();
  assert.deepEqual(await locked(), ['plan', 'spec', 'ship']);
  await execution.updateStage(id, 'verify');
  await execution.runVerify(id);
  assert.deepEqual(await locked(), ['plan', 'spec']);
  assert.equal(store.getMission(id).stage, 'verify');
});

test('deleting a mission stops its agent and leaves no worktree, branch, or record', async (t) => {
  const { dir, git, id, store, execution, plan, use, untilStopped } = setup(t);
  await plan();
  const worktreePath = store.getWorktree(id)?.worktreePath ?? '';
  assert.equal(existsSync(worktreePath), true);
  use(untilStopped);
  await execution.startRun(id, 'claude', 'Again');
  const other = store.createMission({ title: 'Other', workspacePath: dir, brief: { idea: 'Other', answers: [] } });

  assert.deepEqual((await execution.deleteMission(id)).map((mission) => mission.id), [other.id]);
  assert.equal(execution.missionOf('claude'), null);
  assert.equal(existsSync(worktreePath), false);
  assert.equal(git('branch', '--format=%(refname:short)'), 'main');
  assert.equal(git('status', '--porcelain'), '');
  assert.deepEqual([store.listRuns(id), store.listRunEvents(id), store.listMissionEvents(id)], [[], [], []]);
  await assert.rejects(execution.deleteMission(id), /does not exist/);
});

test('a mission can be deleted after its project folder is gone', async (t) => {
  const { dir, id, store, execution, plan } = setup(t);
  t.mock.method(console, 'warn', () => {});
  await plan();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  assert.deepEqual(await execution.deleteMission(id), []);
  assert.deepEqual(store.listMissions(), []);
});

test('deleting a workspace forgets its missions and touches nothing in the folder', async (t) => {
  const { dir, git, id, store, execution, plan, build, use, untilStopped } = setup(t);
  await plan();
  await execution.updateStage(id, 'build');
  await build();
  const worktreePath = store.getWorktree(id)?.worktreePath ?? '';
  use(untilStopped);
  await execution.startRun(id, 'claude', 'Again');

  await execution.deleteWorkspace(dir);
  assert.equal(execution.missionOf('claude'), null);
  assert.deepEqual([store.listWorkspaces(), store.listMissions(), store.listRuns(id)], [[], [], []]);
  assert.equal(existsSync(join(worktreePath, 'done.txt')), true);
  assert.equal(git('status', '--porcelain'), '');
  await assert.rejects(execution.deleteWorkspace(dir), /does not exist/);
});

test('the agent writes the intake questions, and standard ones step in when it cannot', async (t) => {
  const { dir, id, store, execution, prompts, use, untilStopped } = setup(t);
  const ask = (workspacePath = dir) => execution.askQuestions({ idea: 'Add dark mode', workspacePath, runnerId: 'claude' });
  const questions = ['a', 'b', 'c'].map((name) => ({ id: name, title: name, options: [{ label: '1' }, { label: '2' }] }));
  use(async ({ access }) => ({ status: 'succeeded', text: access === 'read' ? JSON.stringify(questions) : '' }));
  const asked = await ask();
  assert.deepEqual([asked.fallbackReason, asked.questions.map(({ title }) => title)], [null, ['a', 'b', 'c']]);
  assert.match(prompts[0] ?? '', /<idea>\nAdd dark mode\n<\/idea>/);
  assert.deepEqual(store.listRuns(id), []);

  use(async () => ({ status: 'failed', text: '' }));
  const failed = await ask();
  assert.deepEqual([failed.fallbackReason, failed.questions.length], ['It broke', 4]);
  use(async () => ({ status: 'succeeded', text: 'What do you mean?' }));
  assert.match((await ask()).fallbackReason ?? '', /cannot read/);

  use(untilStopped);
  const cancelled = assert.rejects(ask(), /cancelled/);
  await new Promise((resolve) => setTimeout(resolve, 200));
  await execution.cancelQuestions();
  await cancelled;
  await assert.rejects(ask('C:/somewhere/else'), /workspace first/);
});
