import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { createOpenCodeReader, createOpenCodeRunner } from './opencode-runner.ts';

type Seen = [type: string, content: string, filePath?: string];

function read(messages: object[], exitCode: number | null = 0, errors = '') {
  const seen: Seen[] = [];
  const reader = createOpenCodeReader(process.cwd(), (type, content, filePath) =>
    seen.push(filePath === undefined ? [type, content] : [type, content, filePath]),
  );
  for (const message of messages) reader.readLine(JSON.stringify(message));
  return { seen, outcome: reader.finish(exitCode, errors) };
}

const tool = (name: string, state: object) => ({ type: 'tool_use', part: { tool: name, state } });
const says = (text: string) => ({ type: 'text', part: { type: 'text', text } });

test('the stream becomes text, tool, terminal, and diff events', () => {
  const patch = 'Index: src\\a.ts\n=====\n--- src\\a.ts\n+++ src\\a.ts\n@@ -1,1 +1,1 @@\n-a\n+b\n';
  const { seen, outcome } = read([
    { type: 'step_start', part: {} },
    says('First'),
    tool('read', { status: 'completed', input: { path: '.' }, output: 'a.ts' }),
    tool('edit', {
      status: 'completed',
      input: { path: join(process.cwd(), 'src', 'a.ts') },
      output: 'Edited',
      metadata: { metadata: { files: [{ file: 'src\\a.ts', patch }] } },
    }),
    tool('shell', { status: 'completed', input: { command: 'npm test' }, output: 'ok\n' }),
    tool('shell', { status: 'error', input: { command: 'rm x' }, error: 'Permission denied' }),
    says('Done'),
    { type: 'step_finish', part: { reason: 'stop' } },
  ]);
  assert.deepEqual(seen, [
    ['text', 'First'],
    ['tool_use', 'Read', '.'],
    ['tool_use', 'Edit', 'src/a.ts'],
    ['diff', '@@ -1,1 +1,1 @@\n-a\n+b', 'src/a.ts'],
    ['tool_use', 'npm test'],
    ['terminal', 'ok'],
    ['tool_use', 'rm x'],
    ['status', 'Permission denied'],
    ['text', '\n\nDone'],
  ]);
  assert.deepEqual(outcome, { ok: true, text: 'Done' });
});

test('OpenCode 1 gets a hint instead of its help text', () => {
  const help = '      --auto         auto-approve permissions\n                       [boolean] [default: false]';
  const { outcome } = read([], 1, help);
  assert.ok(!outcome.ok && /Fuse needs OpenCode 2/.test(outcome.message));
});

test('a failure that OpenCode reports with exit code 0 is still a failure', () => {
  const error = { type: 'error', error: { type: 'provider.no-route', message: 'Model unavailable: x' } };
  assert.deepEqual(read([says('Hm'), error]).outcome, { ok: false, message: 'Model unavailable: x' });
  assert.deepEqual(read([], 0).outcome.ok, false);
  assert.deepEqual(read([says('Hm')], 1, 'crashed').outcome, { ok: false, message: 'crashed' });
});

/** Stands in for the CLI and answers with the rules it got. */
async function rulesFor(t: TestContext, access: 'none' | 'edit') {
  const cwd = mkdtempSync(join(tmpdir(), 'fuse-opencode-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 5 }));
  writeFileSync(
    join(cwd, 'fake.mjs'),
    `const { OPENCODE_CONFIG_CONTENT: config, OPENCODE_CONFIG_PROJECT_DISABLE: closed } = process.env;
     const agent = process.argv[process.argv.indexOf('--agent') + 1];
     const text = JSON.stringify({ closed, auto: process.argv.includes('--auto'), rules: JSON.parse(config).agents[agent].permissions });
     console.log(JSON.stringify({ type: 'text', part: { text } }));`,
  );
  const runner = createOpenCodeRunner({ file: process.execPath, args: [join(cwd, 'fake.mjs')] });
  const signal = new AbortController().signal;
  const { text } = await runner.run({ missionId: 'm', runId: 'r', prompt: 'x', cwd, access, signal, emit() {} });
  return JSON.parse(text) as { closed: string; auto: boolean; rules: { action: string; effect: string }[] };
}

test('an engine that may only talk is denied every tool, and no project file can change the rules', async (t) => {
  const [talk, build] = await Promise.all([rulesFor(t, 'none'), rulesFor(t, 'edit')]);
  assert.deepEqual(talk, { closed: '1', auto: false, rules: [{ action: '*', resource: '*', effect: 'deny' }] });
  assert.equal(build.auto, false);
  const denied = build.rules.filter(({ effect }) => effect === 'deny').map(({ action }) => action);
  assert.deepEqual(denied, ['external_directory', 'question', 'read', 'read']);
});
