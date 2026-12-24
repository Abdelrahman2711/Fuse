import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createCommandRunner, isClaudeCommand, locateCommand } from './command-runner.ts';

test('a command is split and found without running it', async () => {
  const { file, args } = await locateCommand(`"${process.execPath}" exec --model=x/y -`);
  assert.equal(file, process.execPath);
  assert.deepEqual(args, ['exec', '--model=x/y', '-']);
  assert.match((await locateCommand('node --version')).file, /node(\.exe)?$/i);
});

test('what Fuse cannot start safely is refused with a reason', async () => {
  await assert.rejects(locateCommand('https://example.com/mcp'), /address of an MCP server/);
  await assert.rejects(locateCommand('node a & calc'), /cannot pass "&"/);
  await assert.rejects(locateCommand('node %PATH%'), /cannot pass "%PATH%"/);
  await assert.rejects(locateCommand('node "$(calc)"'), /cannot pass/);
  await assert.rejects(locateCommand('../evil'), /command on PATH/);
  await assert.rejects(locateCommand('surely-not-installed-anywhere'), /not on PATH/);
  await assert.rejects(locateCommand('   '), /Enter the command/);
  assert.deepEqual(['claude', 'CLAUDE.exe', 'claude -p', 'claude2'].map(isClaudeCommand), [true, true, false, false]);
});

test('an unknown agent gets the prompt on stdin, and is never started only to talk', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'fuse-command-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 5 }));
  writeFileSync(
    join(cwd, 'agent.mjs'),
    `import { readFileSync } from 'node:fs'; process.stdout.write('\\u001b[1mGot\\u001b[0m ' + readFileSync(0, 'utf8') + '\\nend');`,
  );
  const runner = createCommandRunner(`"${process.execPath}" agent.mjs`);
  const run = async (access: 'none' | 'edit') => {
    const seen: [string, string][] = [];
    const signal = new AbortController().signal;
    const emit = ({ type, content }: { type: string; content: string }) => seen.push([type, content]);
    const result = await runner.run({ missionId: 'm', runId: 'r', prompt: 'Do it', cwd, access, signal, emit });
    return { result, seen };
  };
  assert.deepEqual(await run('edit'), {
    result: { status: 'succeeded', text: 'Got Do it\nend' },
    seen: [['text', 'Got Do it\n'], ['text', 'end\n'], ['done', '']],
  });
  const refused = await run('none');
  assert.equal(refused.result.status, 'failed');
  assert.match(refused.seen[0]?.[1] ?? '', /can only link/);
});
