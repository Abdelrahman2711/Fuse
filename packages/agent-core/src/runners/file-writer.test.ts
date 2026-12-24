import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import type { AgentStreamEvent } from '@fuse/shared';
import { describeProject, parseFiles, writeFiles } from './file-writer.ts';
import { createOllamaRunner } from './ollama-runner.ts';

function setup(t: TestContext) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'fuse-files-')));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const project = join(root, 'project');
  mkdirSync(project);
  return { root, project };
}

test('files are read from an answer, with code fences removed and a cut-off file left out', () => {
  const answer = [
    'Here you go.',
    '<file path="src/a.ts">',
    'const a = 1;',
    '</file>',
    '<file path="b.md">\r\n```md\r\n# B\r\n```\r\n</file>',
    '<file path="c.ts">',
    'const c =',
  ].join('\n');
  assert.deepEqual(parseFiles(answer), {
    files: [
      { path: 'src/a.ts', content: 'const a = 1;\n' },
      { path: 'b.md', content: '# B\n' },
    ],
    cutOff: 1,
  });
  assert.deepEqual(parseFiles('Nothing to do'), { files: [], cutOff: 0 });
});

test('a path that leaves the project is refused, and then no file is written', async (t) => {
  const { root, project } = setup(t);
  mkdirSync(join(root, 'outside'));
  mkdirSync(join(project, '.git'));
  symlinkSync(join(root, 'outside'), join(project, 'link'), 'junction');
  const bad = ['../x.txt', 'a/../../x.txt', join(root, 'x.txt'), 'C:x.txt', 'a.txt:hidden', 'link/x.txt', '.git/config', '.GIT./config', '.'];
  for (const path of bad) {
    const files = [{ path: 'good.txt', content: 'x' }, { path, content: 'x' }];
    await assert.rejects(writeFiles(project, files), /outside the project/, path);
  }
  assert.equal(existsSync(join(project, 'good.txt')), false);
  assert.equal(existsSync(join(root, 'outside', 'x.txt')), false);
  await writeFiles(project, [{ path: 'new/deep/a.txt', content: 'x' }, { path: '.gitignore', content: 'y' }]);
  assert.equal(readFileSync(join(project, 'new/deep/a.txt'), 'utf8'), 'x');
  assert.equal(readFileSync(join(project, '.gitignore'), 'utf8'), 'y');
});

test('the model sees the files that the prompt names first, new ones included, and no binary', async (t) => {
  const { project } = setup(t);
  execFileSync('git', ['-C', project, 'init'], { stdio: 'ignore' });
  writeFileSync(join(project, 'big.ts'), `// big\n${'x'.repeat(300)}`);
  writeFileSync(join(project, 'small.ts'), '// small');
  writeFileSync(join(project, 'logo.png'), 'a\0b');
  writeFileSync(join(project, '.gitignore'), 'secret.txt\n');
  writeFileSync(join(project, 'secret.txt'), 'no');
  const text = await describeProject(project, 'Change big.ts', 312);
  assert.match(text, /<project_files>\n\.gitignore\nbig\.ts\nlogo\.png\nsmall\.ts\n<\/project_files>/);
  assert.match(text, /<file path="big\.ts">\n\/\/ big/);
  assert.doesNotMatch(text, /\/\/ small|a\0b|<file path="logo|secret/);
});

test('Local Brain writes the files of its answer, and an answer without files is a failed build', async (t) => {
  const { project } = setup(t);
  let answer = '<file path="hello.txt">\nhi\n</file>\nAdded a file.';
  let prompt = '';
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk)).on('end', () => {
      prompt = (JSON.parse(body) as { messages: { content: string }[] }).messages[0]?.content ?? '';
      response.end(`${JSON.stringify({ message: { content: answer }, done: true })}\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  const model = { modelId: 'm', modelSizeBytes: 1, contextTokens: 8192 };
  const run = async (access: 'none' | 'edit') => {
    const events: AgentStreamEvent[] = [];
    const signal = new AbortController().signal;
    const request = { missionId: 'm', runId: 'r', prompt: 'Say hi', cwd: project, access, signal };
    const { status } = await createOllamaRunner(model, `http://127.0.0.1:${port}`).run({
      ...request,
      emit: (event) => events.push(event),
    });
    return { status, events };
  };
  const { status, events } = await run('edit');
  assert.equal(status, 'succeeded');
  assert.match(prompt, /^Say hi\n\nYou cannot open files/);
  assert.equal(readFileSync(join(project, 'hello.txt'), 'utf8'), 'hi\n');
  assert.deepEqual(events.filter(({ type }) => type === 'tool_use').map(({ content, filePath }) => [content, filePath]), [
    ['Write', 'hello.txt'],
  ]);

  rmSync(join(project, 'hello.txt'));
  assert.equal((await run('none')).status, 'succeeded');
  assert.equal(prompt, 'Say hi');
  assert.equal(existsSync(join(project, 'hello.txt')), false, 'a run that may only talk writes nothing');

  answer = 'I would add a file.';
  const empty = await run('edit');
  assert.equal(empty.status, 'failed');
  assert.match(empty.events.at(-1)?.content ?? '', /answered without a file/);
});
