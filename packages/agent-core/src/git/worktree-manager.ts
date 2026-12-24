import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access, appendFile, copyFile, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { FileDiffSummary, WorktreeInfo } from '@fuse/shared';
import { findExecutable, terminalEnv } from '../cli.ts';

/** What Fuse stores about a worktree. The rest is read from git when asked for. */
export type WorktreeRecord = Omit<WorktreeInfo, 'dirtyFilesCount'>;

const WORKTREES_FOLDER = '.fuse-worktrees';
const GIT_TIMEOUT_MS = 120_000;

interface GitOptions {
  input?: string;
  env?: Record<string, string>;
}

/** Resolves to stdout. Rejects with git's own message. */
async function git(directory: string, args: string[], { input, env }: GitOptions = {}): Promise<string> {
  const file = await findExecutable('git');
  if (!file) throw new Error('Git is not installed.');
  // longpaths: a worktree adds to every path, and Windows stops at 260 characters by default.
  const fullArgs = ['-C', directory, '-c', 'core.longpaths=true', '-c', 'core.quotepath=false', ...args];
  return new Promise((resolvePromise, reject) => {
    const child = execFile(
      file,
      fullArgs,
      {
        // Never wait for a password, and answer in English so that messages can be matched.
        env: terminalEnv({ GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', ...env }),
        timeout: GIT_TIMEOUT_MS,
        windowsHide: true,
        maxBuffer: 64 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (!error) return resolvePromise(stdout);
        if (error.killed) return reject(new Error('Git took too long and was stopped.'));
        reject(new Error((stderr.trim() || stdout.trim() || error.message).replace(/^(fatal|error): /gm, '')));
      },
    );
    child.stdin?.on('error', () => {});
    child.stdin?.end(input);
  });
}

const succeeds = (work: Promise<unknown>) =>
  work.then(
    () => true,
    () => false,
  );

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** `fuse/fix-login-race`. A title without Latin letters or digits uses the mission's id. */
function branchSlug(title: string, shortId: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 48)
    .replace(/^-+|-+$/g, '');
  return slug || `mission-${shortId}`;
}

/** Hides the worktrees from the workspace's own `git status` without changing a tracked file. */
async function excludeWorktrees(root: string): Promise<void> {
  const file = resolve(root, (await git(root, ['rev-parse', '--git-path', 'info/exclude'])).trim());
  const line = `/${WORKTREES_FOLDER}/`;
  const current = await readFile(file, 'utf8').catch(() => '');
  if (current.split(/\r?\n/).includes(line)) return;
  await mkdir(dirname(file), { recursive: true });
  await appendFile(file, `${current && !current.endsWith('\n') ? '\n' : ''}${line}\n`);
}

/** Null when there is nothing to branch from: no git, no repository, or no commit yet. */
export async function createWorktree(
  workspacePath: string,
  mission: { id: string; title: string },
): Promise<WorktreeRecord | null> {
  if (!(await findExecutable('git'))) return null;
  let root: string;
  try {
    root = resolve((await git(workspacePath, ['rev-parse', '--show-toplevel'])).trim());
  } catch (error) {
    if (/not a git repository/i.test(messageOf(error))) return null;
    // Such as a folder owned by another user. Editing it without isolation would be a surprise.
    throw error;
  }
  if (!(await succeeds(git(root, ['rev-parse', '--verify', 'HEAD'])))) return null;

  const baseBranch = (await git(root, ['branch', '--show-current'])).trim();
  if (!baseBranch) throw new Error('Check out a branch in this workspace first. The mission merges back into it.');

  const shortId = mission.id.slice(0, 8);
  const slug = branchSlug(mission.title, shortId);
  const taken = await succeeds(git(root, ['show-ref', '--verify', '--quiet', `refs/heads/fuse/${slug}`]));
  const branchName = `fuse/${taken ? `${slug}-${shortId}` : slug}`;
  const worktreePath = join(root, WORKTREES_FOLDER, `mission-${shortId}`);

  await excludeWorktrees(root);
  await git(root, ['worktree', 'add', '-b', branchName, worktreePath, 'HEAD']);
  return { missionId: mission.id, branchName, worktreePath, baseBranch };
}

/** The folder a run works in: the worktree, or the same subfolder in it when the workspace is one. */
export async function worktreeDirectory(workspacePath: string, record: WorktreeRecord): Promise<string> {
  const prefix = (await git(workspacePath, ['rev-parse', '--show-prefix'])).trim();
  const directory = resolve(record.worktreePath, prefix);
  if (!(await succeeds(access(directory)))) {
    throw new Error(
      prefix && (await succeeds(access(record.worktreePath)))
        ? `Commit something in ${prefix} first. The mission's worktree has only committed files.`
        : "The mission's worktree is missing. Discard it to start again.",
    );
  }
  return directory;
}

export async function describeWorktree(record: WorktreeRecord): Promise<WorktreeInfo> {
  const status = await git(record.worktreePath, ['status', '--porcelain', '-z', '--no-renames', '-uall']);
  return { ...record, dirtyFilesCount: status.split('\0').filter(Boolean).length };
}

/** True when the workspace has changes that its new worktree does not get. */
export async function hasUncommittedChanges(workspacePath: string): Promise<boolean> {
  return (await git(workspacePath, ['status', '--porcelain'])).trim() !== '';
}

/**
 * The id of the worktree's exact content, new files included. Equal ids mean equal content.
 * It stages into a copy of the index, so the worktree and its real index stay as they are.
 */
export async function snapshotWorktree(record: WorktreeRecord): Promise<string> {
  const { worktreePath } = record;
  const index = resolve(worktreePath, (await git(worktreePath, ['rev-parse', '--git-path', 'index'])).trim());
  const copy = join(tmpdir(), `fuse-index-${randomUUID()}`);
  try {
    await copyFile(index, copy);
    const env = { GIT_INDEX_FILE: copy };
    await git(worktreePath, ['add', '-A'], { env });
    return (await git(worktreePath, ['write-tree'], { env })).trim();
  } finally {
    await rm(copy, { force: true });
  }
}

const DIFF_STATUS: Record<string, FileDiffSummary['status']> = { A: 'added', D: 'deleted' };

export async function getDiff(record: WorktreeRecord): Promise<FileDiffSummary[]> {
  const { worktreePath, baseBranch } = record;
  const [base, tree] = await Promise.all([
    git(worktreePath, ['merge-base', `refs/heads/${baseBranch}`, 'HEAD']),
    snapshotWorktree(record),
  ]);
  const diff = (...format: string[]) =>
    git(worktreePath, ['diff', '--no-renames', '--no-ext-diff', '--no-color', ...format, base.trim(), tree]);
  const [names, counts, patches] = await Promise.all([
    diff('--name-status', '-z'),
    diff('--numstat', '-z'),
    diff('-p'),
  ]);

  // All three list the same files in the same order.
  const nameFields = names.split('\0');
  const sections = patches.split(/^(?=diff --git )/m).filter(Boolean);
  return counts
    .split('\0')
    .filter(Boolean)
    .map((line, file) => {
      const [additions = '', deletions = '', ...path] = line.split('\t');
      const letter = nameFields[file * 2] ?? '';
      // Git prints a file that became a symlink, or the reverse, as a deletion and an addition.
      const patch = sections.splice(0, letter === 'T' ? 2 : 1).join('');
      const isBinary = additions === '-';
      return {
        path: path.join('\t'),
        status: DIFF_STATUS[letter] ?? 'modified',
        additions: isBinary ? 0 : Number(additions),
        deletions: isBinary ? 0 : Number(deletions),
        patch: isBinary ? '' : patch,
      };
    });
}

/**
 * Commits the worktree and moves the base branch up to it. Never leaves a conflict in the workspace:
 * the base branch is merged into the mission first, and the workspace only fast-forwards.
 */
export async function mergeWorktree(
  workspacePath: string,
  record: WorktreeRecord,
  message: string,
  verifiedTree: string,
): Promise<void> {
  const { worktreePath, branchName, baseBranch } = record;
  const checkedOut = (await git(workspacePath, ['branch', '--show-current'])).trim();
  if (checkedOut !== baseBranch) {
    throw new Error(`Check out ${baseBranch} in the workspace first. It is on ${checkedOut || 'no branch'} now.`);
  }
  if ((await snapshotWorktree(record)) !== verifiedTree) {
    throw new Error('Files changed after the checks passed. Run the checks again.');
  }

  if ((await describeWorktree(record)).dirtyFilesCount > 0) {
    await git(worktreePath, ['add', '-A']);
    await git(worktreePath, ['commit', '-F', '-'], { input: message });
  }

  const base = `refs/heads/${baseBranch}`;
  if (!(await succeeds(git(worktreePath, ['merge-base', '--is-ancestor', base, 'HEAD'])))) {
    try {
      await git(worktreePath, ['merge', '--no-edit', base]);
    } catch (error) {
      await git(worktreePath, ['merge', '--abort']).catch(() => {});
      throw new Error(
        /conflict/i.test(messageOf(error))
          ? `${baseBranch} changed the same lines as this mission. Merge ${baseBranch} into ${branchName} in ${worktreePath}, then run the checks again.`
          : messageOf(error),
      );
    }
    throw new Error(
      `${baseBranch} has new commits. They are part of this mission now. Run the checks again, then merge.`,
    );
  }
  const [head, baseHead] = await Promise.all([
    git(worktreePath, ['rev-parse', 'HEAD']),
    git(worktreePath, ['rev-parse', base]),
  ]);
  if (head === baseHead) throw new Error('This mission changed no files, so there is nothing to merge.');
  // Git refuses, and changes nothing, when this would overwrite uncommitted work in the workspace.
  await git(workspacePath, ['merge', '--ff-only', `refs/heads/${branchName}`]);
}

/** Deletes the worktree, its branch, and every change in it. */
export async function removeWorktree(workspacePath: string, record: WorktreeRecord): Promise<void> {
  const { worktreePath, branchName } = record;
  if (basename(dirname(worktreePath)) !== WORKTREES_FOLDER || !branchName.startsWith('fuse/')) {
    throw new Error('Fuse deletes only the worktrees it created.');
  }
  // Not `git worktree remove`: on Windows it can follow a linked folder and delete what the link points to.
  await rm(worktreePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await git(workspacePath, ['worktree', 'prune']);
  if (await succeeds(git(workspacePath, ['show-ref', '--verify', '--quiet', `refs/heads/${branchName}`]))) {
    await git(workspacePath, ['branch', '-D', branchName]);
  }
}
