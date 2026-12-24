import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { AgentStreamEvent } from '@fuse/shared';
import { createClaudeReader, createClaudeRunner } from './claude-runner.ts';

type Seen = [type: string, content: string, filePath?: string];

function read(messages: object[], cwd = '/repo') {
  const seen: Seen[] = [];
  const reader = createClaudeReader(cwd, (type, content, filePath) =>
    seen.push(filePath === undefined ? [type, content] : [type, content, filePath]),
  );
  for (const message of messages) reader.readLine(JSON.stringify(message));
  return { seen, outcome: reader.finish(0, '') };
}

const delta = (text: string) => ({
  type: 'stream_event',
  event: { type: 'content_block_delta', delta: { type: 'text_delta', text } },
});
const blockStart = { type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text' } } };
const use = (id: string, name: string, input: object) => ({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', id, name, input }] },
});
const result = (id: string, content: unknown, extra: object = {}, isError = false) => ({
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] },
  ...extra,
});

test('the stream becomes text, tool, terminal, and diff events', () => {
  const { seen, outcome } = read([
    { type: 'system', subtype: 'init', model: 'claude-opus-5-6' },
    blockStart,
    delta('Hello'),
    delta(' there'),
    blockStart,
    delta('Second'),
    use('1', 'Edit', { file_path: '/repo/src/a.ts' }),
    result('1', 'The file has been updated', {
      tool_use_result: { structuredPatch: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-a', '+b'] }] },
    }),
    use('2', 'Bash', { command: 'ls' }),
    result('2', [{ type: 'text', text: 'a.ts\n' }]),
    use('3', 'Grep', { pattern: 'x' }),
    { ...use('4', 'Read', { file_path: '/repo/b.ts' }), parent_tool_use_id: '9' },
    { type: 'result', subtype: 'success', is_error: false, result: 'Done.', permission_denials: [] },
  ]);
  assert.deepEqual(seen, [
    ['status', 'Working with claude-opus-5-6'],
    ['text', 'Hello'],
    ['text', ' there'],
    ['text', '\n\n'],
    ['text', 'Second'],
    ['tool_use', 'Edit', 'src/a.ts'],
    ['diff', '@@ -1,1 +1,1 @@\n-a\n+b', 'src/a.ts'],
    ['tool_use', 'ls'],
    ['terminal', 'a.ts'],
    ['tool_use', 'Grep x'],
  ]);
  assert.deepEqual(outcome, { ok: true, text: 'Done.' });
});

test('a refused action is named once, and a sign-in failure says what to do', () => {
  const denied = { tool_name: 'Bash', tool_input: { command: 'npm install' } };
  const { seen } = read([
    { type: 'result', subtype: 'success', is_error: false, result: 'ok', permission_denials: [denied, denied] },
  ]);
  assert.deepEqual(seen, [['status', 'Not allowed: Bash npm install']]);

  const { outcome } = read([
    { type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' },
  ]);
  assert.ok(!outcome.ok);
  assert.match(outcome.message, /Run "claude" in a terminal and sign in/);
});

/** Stands in for the CLI: a Node script that gets the same arguments, stdin, and folder. */
function fakeClaude(t: TestContext, script: string, access: 'none' | 'edit' = 'none') {
  const cwd = mkdtempSync(join(tmpdir(), 'fuse-claude-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 5 }));
  writeFileSync(join(cwd, 'fake.mjs'), script);
  const events: AgentStreamEvent[] = [];
  const controller = new AbortController();
  const runner = createClaudeRunner({ file: process.execPath, args: [join(cwd, 'fake.mjs')] });
  const run = () =>
    runner.run({
      missionId: 'm',
      runId: 'r',
      prompt: 'Say "hi" & %PATH% $HOME',
      cwd,
      access,
      signal: controller.signal,
      emit: (event) => events.push(event),
    });
  return { cwd, events, controller, run };
}

const ECHO = `import { readFileSync } from 'node:fs';
     const tools = process.argv[process.argv.indexOf('--tools') + 1];
     const answer = readFileSync(0, 'utf8') + '|' + tools + '|' + (process.env.CLAUDECODE ?? 'clean');
     const line = JSON.stringify({ type: 'result', subtype: 'success', result: answer });
     process.stdout.write(line.slice(0, 20)); setTimeout(() => process.stdout.write(line.slice(20)), 50);`;

test('the prompt arrives untouched on stdin, and a run that may only talk gets no tool', async (t) => {
  const { events, run } = fakeClaude(t, ECHO);
  const { status, text } = await run();
  assert.equal(status, 'succeeded');
  assert.equal(text, 'Say "hi" & %PATH% $HOME||clean');
  assert.deepEqual(events.map(({ type, content }) => [type, content]), [['done', '']]);
  assert.match((await fakeClaude(t, ECHO, 'edit').run()).text, /\|Read,Glob,Grep,Edit,Write,Bash\|/);
});

test('a crash becomes one readable error', async (t) => {
  const { events, run } = fakeClaude(t, `console.error('out of tokens'); process.exit(3);`);
  assert.deepEqual(await run(), { status: 'failed', text: '' });
  assert.deepEqual(events.map(({ type, content }) => [type, content]), [['error', 'out of tokens']]);
});

test('stopping ends the CLI and the processes it started', async (t) => {
  const { cwd, events, controller, run } = fakeClaude(
    t,
    `import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs';
     const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
     writeFileSync('child.pid', String(child.pid));
     console.log(JSON.stringify({ type: 'system', subtype: 'init', model: 'm' })); setInterval(() => {}, 1000);`,
  );
  const running = run();
  while (events.length === 0) await sleep(20);
  controller.abort();
  assert.deepEqual(await running, { status: 'cancelled', text: '' });
  assert.deepEqual(events.map(({ type, content }) => [type, content]), [
    ['status', 'Working with m'],
    ['done', 'Stopped'],
  ]);
  const pid = Number(readFileSync(join(cwd, 'child.pid'), 'utf8'));
  await sleep(200);
  assert.throws(() => process.kill(pid, 0), 'the grandchild must be gone');
});
