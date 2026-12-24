import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type TestContext, test } from 'node:test';
import {
  createWorktree,
  describeWorktree,
  getDiff,
  mergeWorktree,
  removeWorktree,
  snapshotWorktree,
  worktreeDirectory,
} from './worktree-manager.ts';

const MISSION = { id: '0a1b2c3d-0000-4000-8000-000000000000', title: 'Fix: the Login race!' };

function folder(t: TestContext): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'fuse-wt-')));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

function repository(t: TestContext) {
  const dir = folder(t);
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'core.autocrlf', 'false');
  mkdirSync(join(dir, 'app'));
  writeFileSync(join(dir, 'app', 'a.txt'), 'one\ntwo\n');
  writeFileSync(join(dir, 'old.txt'), 'old\n');
  git('add', '-A');
  git('commit', '-m', 'first');
  return { dir, git };
}

async function worktreeOf(dir: string, mission = MISSION) {
  const record = await createWorktree(dir, mission);
  assert.ok(record);
  return record;
}

test('a folder without a commit to branch from gets no worktree', async (t) => {
  const dir = folder(t);
  assert.equal(await createWorktree(dir, MISSION), null);
  execFileSync('git', ['-C', dir, 'init'], { stdio: 'ignore' });
  assert.equal(await createWorktree(dir, MISSION), null);
});

test('a mission gets its own branch and folder, and the workspace stays clean', async (t) => {
  const { dir, git } = repository(t);
  const record = await worktreeOf(dir);
  assert.equal(record.branchName, 'fuse/fix-the-login-race');
  assert.equal(record.baseBranch, 'main');
  assert.equal(record.worktreePath, resolve(dir, '.fuse-worktrees', 'mission-0a1b2c3d'));
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(git('branch', '--show-current'), 'main');
  assert.equal(await worktreeDirectory(join(dir, 'app'), record), join(record.worktreePath, 'app'));

  const second = await worktreeOf(dir, { ...MISSION, id: 'ffffffff-0' });
  assert.equal(second.branchName, 'fuse/fix-the-login-race-ffffffff');
  assert.equal((await worktreeOf(dir, { id: 'eeeeeeee-0', title: 'إصلاح' })).branchName, 'fuse/mission-eeeeeeee');
});

test('a detached workspace is refused, because there is no branch to merge into', async (t) => {
  const { dir, git } = repository(t);
  git('checkout', '--detach');
  await assert.rejects(createWorktree(dir, MISSION), /Check out a branch/);
});

test('the diff covers edited, new, deleted, and binary files, committed or not', async (t) => {
  const { dir } = repository(t);
  const record = await worktreeOf(dir);
  const at = (...path: string[]) => join(record.worktreePath, ...path);
  assert.deepEqual(await getDiff(record), []);

  writeFileSync(at('app', 'a.txt'), 'one\n2\nthree\n');
  execFileSync('git', ['-C', record.worktreePath, 'commit', '-am', 'by the agent'], { stdio: 'ignore' });
  writeFileSync(at('new file é.txt'), 'diff --git a/fake b/fake\n');
  writeFileSync(at('logo.bin'), Buffer.from([0, 1, 2, 0]));
  rmSync(at('old.txt'));

  const files = await getDiff(record);
  const summary = files.map(({ path, status, additions, deletions }) => [path, status, additions, deletions]);
  assert.deepEqual(summary.sort(), [
    ['app/a.txt', 'modified', 2, 1],
    ['logo.bin', 'added', 0, 0],
    ['new file é.txt', 'added', 1, 0],
    ['old.txt', 'deleted', 0, 1],
  ]);
  const patch = (path: string) => files.find((file) => file.path === path)?.patch;
  assert.match(patch('app/a.txt') ?? '', /^-two\n\+2\n\+three$/m);
  assert.match(patch('new file é.txt') ?? '', /^\+diff --git a\/fake b\/fake$/m);
  assert.equal(patch('logo.bin'), '');
  assert.equal((await describeWorktree(record)).dirtyFilesCount, 3);
});

test('a merge commits the work, moves the base branch, and removes the worktree', async (t) => {
  const { dir, git } = repository(t);
  const record = await worktreeOf(dir);
  writeFileSync(join(record.worktreePath, 'new.txt'), 'new\n');
  writeFileSync(join(dir, 'notes.txt'), 'uncommitted work in the workspace\n');
  const verified = await snapshotWorktree(record);
  assert.equal((await describeWorktree(record)).dirtyFilesCount, 1, 'a snapshot must not stage anything');

  await mergeWorktree(dir, record, 'Add "new" & more\n\n$HOME', verified);
  await removeWorktree(dir, record);
  assert.equal(git('log', '-1', '--format=%B'), 'Add "new" & more\n\n$HOME');
  assert.equal(readFileSync(join(dir, 'new.txt'), 'utf8'), 'new\n');
  assert.equal(git('branch', '--format=%(refname:short)'), 'main');
  assert.equal(git('status', '--porcelain'), '?? notes.txt');
  assert.equal(existsSync(record.worktreePath), false);
});

test('a merge is refused, and the base branch stays put, when it would not be safe', async (t) => {
  const { dir, git } = repository(t);
  const record = await worktreeOf(dir);
  const first = git('rev-parse', 'main');
  const edit = (content: string) => writeFileSync(join(record.worktreePath, 'app', 'a.txt'), content);
  const merge = async (tree?: string) =>
    mergeWorktree(dir, record, 'x', tree ?? (await snapshotWorktree(record)));

  await assert.rejects(merge(), /nothing to merge/);
  const checked = await snapshotWorktree(record);
  edit('one\nmission\n');
  await assert.rejects(merge(checked), /changed after the checks/);

  git('checkout', '-b', 'other');
  await assert.rejects(merge(), /Check out main in the workspace first. It is on other now/);
  git('checkout', 'main');

  writeFileSync(join(dir, 'app', 'a.txt'), 'one\nuncommitted\n');
  await assert.rejects(merge(), /overwritten by merge/);
  assert.equal(readFileSync(join(dir, 'app', 'a.txt'), 'utf8'), 'one\nuncommitted\n');
  assert.equal(git('rev-parse', 'main'), first);

  git('commit', '-am', 'conflicting');
  const second = git('rev-parse', 'main');
  await assert.rejects(merge(), /changed the same lines/);
  assert.equal(git('rev-parse', 'main'), second);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal((await describeWorktree(record)).dirtyFilesCount, 0, 'the conflict must be undone');
});

test('new commits on the base branch join the mission and need another check', async (t) => {
  const { dir, git } = repository(t);
  const record = await worktreeOf(dir);
  writeFileSync(join(record.worktreePath, 'new.txt'), 'new\n');
  writeFileSync(join(dir, 'base.txt'), 'base\n');
  git('add', '-A');
  git('commit', '-m', 'meanwhile');
  const verified = await snapshotWorktree(record);

  await assert.rejects(mergeWorktree(dir, record, 'x', verified), /main has new commits/);
  await assert.rejects(mergeWorktree(dir, record, 'x', verified), /changed after the checks/);
  assert.deepEqual((await getDiff(record)).map(({ path }) => path), ['new.txt']);
  await mergeWorktree(dir, record, 'x', await snapshotWorktree(record));
  assert.equal(existsSync(join(dir, 'new.txt')), true);
});

test('a discard deletes the work, and only what Fuse created', async (t) => {
  const { dir, git } = repository(t);
  const record = await worktreeOf(dir);
  writeFileSync(join(record.worktreePath, 'new.txt'), 'new\n');
  await assert.rejects(removeWorktree(dir, { ...record, worktreePath: dir }), /only the worktrees it created/);
  await assert.rejects(removeWorktree(dir, { ...record, branchName: 'main' }), /only the worktrees it created/);
  await removeWorktree(dir, record);
  assert.equal(existsSync(record.worktreePath), false);
  assert.equal(git('branch', '--format=%(refname:short)'), 'main');
  assert.equal(git('worktree', 'list', '--porcelain').match(/^worktree /gm)?.length, 1);
});
