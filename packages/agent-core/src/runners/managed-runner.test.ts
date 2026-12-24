import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import type { AgentStreamEvent } from '@fuse/shared';
import type { PersonaRequest } from '../providers/fuse-proxy-client.ts';
import { createManagedRunner } from './managed-runner.ts';

function setup(t: TestContext, answer: (request: PersonaRequest) => Promise<string>) {
  const cwd = realpathSync.native(mkdtempSync(join(tmpdir(), 'fuse-managed-')));
  t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 5 }));
  execFileSync('git', ['-C', cwd, 'init'], { stdio: 'ignore' });
  writeFileSync(join(cwd, 'app.ts'), 'const app = 1;');
  writeFileSync(join(cwd, '.env'), 'TOKEN=very-secret');
  const events: AgentStreamEvent[] = [];
  const requests: PersonaRequest[] = [];
  const controller = new AbortController();
  const runner = createManagedRunner(async (request) => {
    requests.push(request);
    return { reply: await answer(request), specUpdate: null, buildPlan: null };
  });
  const run = (access: 'none' | 'edit' = 'edit') =>
    runner.run({ missionId: 'm', runId: 'r', prompt: 'Change it', cwd, access, signal: controller.signal, emit: (event) => events.push(event) });
  const said = () => events.filter(({ type }) => type !== 'status').map(({ type, content, filePath }) => [type, filePath ?? content]);
  return { cwd, controller, requests, events, run, said };
}

test('a build sends the project without its secrets, writes the files, and says only what is around them', async (t) => {
  const { cwd, requests, events, run, said } = setup(
    t,
    async () => 'Here it is.\n\n<file path="app.ts">\nconst app = 2;\n</file>\n\nThe app is 2 now.\n<file path="half.ts">\nx',
  );
  assert.deepEqual(await run(), { status: 'succeeded', text: 'Here it is.\n\nThe app is 2 now.' });
  assert.equal(readFileSync(join(cwd, 'app.ts'), 'utf8'), 'const app = 2;\n');
  assert.equal(existsSync(join(cwd, 'half.ts')), false);
  assert.deepEqual(said(), [
    ['tool_use', 'app.ts'],
    ['text', 'Here it is.\n\nThe app is 2 now.'],
    ['done', ''],
  ]);
  assert.ok(events.some(({ type, content }) => type === 'status' && /cut off/.test(content)));
  const [request] = requests;
  const sent = request?.messages[0]?.content ?? '';
  assert.deepEqual([request?.persona, request?.taskType, request?.missionId, request?.sessionState], ['agent', 'build', 'm', null]);
  assert.match(sent, /const app = 1;/);
  assert.match(sent, /^\.env$/m);
  assert.doesNotMatch(sent, /very-secret/);
});

test('a file with secrets is not replaced by a model that could not see it', async (t) => {
  const { cwd, run, said } = setup(t, async () => '<file path=".env">\nTOKEN=\n</file>\n<file path="app.ts">\nx\n</file>\n');
  assert.equal((await run()).status, 'failed');
  assert.match(said().at(-1)?.join(' ') ?? '', /^error Fuse did not write \.env/);
  assert.equal(readFileSync(join(cwd, '.env'), 'utf8'), 'TOKEN=very-secret');
  assert.equal(readFileSync(join(cwd, 'app.ts'), 'utf8'), 'const app = 1;');
});

test('a failure is one error, a stop is no error, and without the right to edit nothing is asked', async (t) => {
  const broken = setup(t, () => Promise.reject(new Error('Fuse is busy.')));
  assert.deepEqual(await broken.run(), { status: 'failed', text: '' });
  assert.deepEqual(broken.said(), [['error', 'Fuse is busy.']]);

  const stopped = setup(t, ({ signal }) => {
    stopped.controller.abort();
    return Promise.reject(signal.reason);
  });
  assert.deepEqual(await stopped.run(), { status: 'cancelled', text: '' });
  assert.deepEqual(stopped.said(), [['done', 'Stopped']]);

  const talk = setup(t, async () => '<file path="app.ts">\nx\n</file>');
  assert.equal((await talk.run('none')).status, 'failed');
  assert.deepEqual(talk.requests, []);
});
