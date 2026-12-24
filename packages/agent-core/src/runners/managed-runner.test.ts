import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import type { AgentStreamEvent } from '@fuse/shared';
import type { CompletionRequest, CompletionResult } from '../providers/managed-api-provider.ts';
import { createManagedRunner } from './managed-runner.ts';

const KIMI = { provider: 'nvidia', model: 'kimi' } as const;
const QWEN = { provider: 'groq', model: 'qwen' } as const;

function setup(t: TestContext, complete: (request: CompletionRequest) => Promise<CompletionResult>) {
  const cwd = realpathSync.native(mkdtempSync(join(tmpdir(), 'fuse-managed-')));
  t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 5 }));
  execFileSync('git', ['-C', cwd, 'init'], { stdio: 'ignore' });
  writeFileSync(join(cwd, 'app.ts'), 'const app = 1;');
  writeFileSync(join(cwd, '.env'), 'TOKEN=very-secret');
  const events: AgentStreamEvent[] = [];
  const requests: CompletionRequest[] = [];
  const controller = new AbortController();
  const runner = createManagedRunner({
    complete(request) {
      requests.push(request);
      return complete(request);
    },
  });
  const run = (access: 'none' | 'edit') =>
    runner.run({ missionId: 'm', runId: 'r', prompt: 'Change it', cwd, access, signal: controller.signal, emit: (event) => events.push(event) });
  const said = () => events.map(({ type, content, filePath }) => [type, filePath ?? content]);
  return { cwd, controller, requests, run, said };
}

test('a build sends the project without its secrets, and writes only the answer of the last model', async (t) => {
  const answer = 'Done.\n<file path="app.ts">\nconst app = 2;\n</file>\n';
  const { cwd, requests, run, said } = setup(t, async ({ onRoute, onText }) => {
    onRoute(KIMI);
    onText('<file path="half.ts">\nx');
    onRoute(QWEN);
    onText(answer);
    return { text: answer, route: QWEN, cutOff: false };
  });
  assert.deepEqual(await run('edit'), { status: 'succeeded', text: answer });
  assert.equal(readFileSync(join(cwd, 'app.ts'), 'utf8'), 'const app = 2;\n');
  assert.equal(existsSync(join(cwd, 'half.ts')), false);
  assert.deepEqual(said(), [
    ['status', 'Asking kimi on NVIDIA NIM'],
    ['text', '<file path="half.ts">\nx'],
    ['status', 'Asking qwen on Groq'],
    ['text', answer],
    ['tool_use', 'app.ts'],
    ['done', ''],
  ]);
  const [request] = requests;
  const sent = request?.messages[0]?.content ?? '';
  assert.deepEqual([request?.role, request?.missionId], ['builder', 'm']);
  assert.match(sent, /const app = 1;/);
  assert.match(sent, /^\.env$/m);
  assert.doesNotMatch(sent, /very-secret/);
});

test('a file with secrets is not replaced by a model that could not see it', async (t) => {
  const text = '<file path=".env">\nTOKEN=\n</file>\n<file path="app.ts">\nx\n</file>\n';
  const { cwd, run, said } = setup(t, async () => ({ text, route: KIMI, cutOff: false }));
  assert.equal((await run('edit')).status, 'failed');
  assert.match(said().at(-1)?.join(' ') ?? '', /^error Fuse did not write \.env/);
  assert.equal(readFileSync(join(cwd, '.env'), 'utf8'), 'TOKEN=very-secret');
  assert.equal(readFileSync(join(cwd, 'app.ts'), 'utf8'), 'const app = 1;');
});

test('the mentor gets the prompt alone, a failure is one error, and a stop is no error', async (t) => {
  const talk = setup(t, async () => ({ text: 'Who is it for?', route: KIMI, cutOff: false }));
  assert.deepEqual(await talk.run('none'), { status: 'succeeded', text: 'Who is it for?' });
  assert.deepEqual([talk.requests[0]?.role, talk.requests[0]?.messages], ['mentor', [{ role: 'user', content: 'Change it' }]]);

  const broken = setup(t, () => Promise.reject(new Error('Add an API key first.')));
  assert.deepEqual(await broken.run('edit'), { status: 'failed', text: '' });
  assert.deepEqual(broken.said(), [['error', 'Add an API key first.']]);

  const stopped = setup(t, ({ onText, signal }) => {
    onText('half');
    stopped.controller.abort();
    return Promise.reject(signal.reason);
  });
  assert.deepEqual(await stopped.run('edit'), { status: 'cancelled', text: '' });
  assert.deepEqual(stopped.said(), [['done', 'Stopped']]);
});
