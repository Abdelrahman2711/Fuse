import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { findChecks, runChecks } from './verify.ts';

function project(t: TestContext, pkg: object | null) {
  const dir = mkdtempSync(join(tmpdir(), 'fuse-verify-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  if (pkg) writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg));
  return dir;
}

test('checks come from the scripts a project defines, with its own package manager', async (t) => {
  const none = project(t, null);
  assert.deepEqual(await findChecks(none, { install: true, root: none }), []);

  const placeholder = project(t, { scripts: { test: 'echo "Error: no test specified" && exit 1' }, dependencies: {} });
  assert.deepEqual(await findChecks(placeholder, { install: true, root: placeholder }), []);

  const root = project(t, { scripts: { test: 'x', 'type-check': 'x', lint: 'x' }, devDependencies: {} });
  assert.deepEqual(await findChecks(root, { install: false, root }), ['npm run type-check', 'npm run test']);
  assert.equal((await findChecks(root, { install: true, root }))[0], 'npm install --no-audit --no-fund --no-package-lock');

  writeFileSync(join(root, 'pnpm-lock.yaml'), '');
  mkdirSync(join(root, 'packages'));
  writeFileSync(join(root, 'packages', 'package.json'), JSON.stringify({ scripts: { build: 'x' }, dependencies: {} }));
  assert.deepEqual(await findChecks(join(root, 'packages'), { install: true, root }), ['pnpm install', 'pnpm run build']);
});

test('each check reports its real exit code and output, and a failure does not hide the next one', async (t) => {
  const dir = project(t, {
    scripts: {
      typecheck: `node -e "console.log('\\u001b[31mbad type\\u001b[0m'); process.exit(2)"`,
      test: `node -e "console.log('CI=' + process.env.CI)"`,
    },
  });
  const signal = new AbortController().signal;
  const [typecheck, tests] = await runChecks(await findChecks(dir, { install: false, root: dir }), dir, signal);
  assert.equal(typecheck?.passed, false);
  assert.equal(typecheck?.exitCode, 2);
  assert.match(typecheck?.output ?? '', /^bad type$/m);
  assert.equal(tests?.passed, true);
  assert.match(tests?.output ?? '', /CI=1/);
});

test('stopping ends the checks at the one that runs', async (t) => {
  const dir = project(t, { scripts: { build: `node -e "setInterval(() => {}, 1000)"`, test: 'node -v' } });
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 700);
  const results = await runChecks(['npm run build', 'npm run test'], dir, controller.signal);
  assert.deepEqual(results.map(({ passed, exitCode }) => [passed, exitCode]), [[false, -1]]);
  assert.match(results[0]?.output ?? '', /Stopped$/);
});
