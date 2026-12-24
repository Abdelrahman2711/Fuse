import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readGitBranch } from './git.ts';

test('the branch is read from a repository and null everywhere else', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fuse-git-'));
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore' });
  try {
    assert.equal(await readGitBranch(dir), null);
    git('init', '-b', 'feat/local-scanner');
    assert.equal(await readGitBranch(dir), 'feat/local-scanner');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--allow-empty', '-m', 'x');
    git('checkout', '--detach');
    assert.equal(await readGitBranch(dir), null);
    assert.equal(await readGitBranch(join(dir, 'missing')), null);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
