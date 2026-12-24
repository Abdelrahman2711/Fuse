import { findExecutable, runCommand } from './cli.ts';

/** Null outside a repository, on a detached HEAD, and when git is missing. */
export async function readGitBranch(directory: string): Promise<string | null> {
  const git = await findExecutable('git');
  if (!git) return null;
  const output = await runCommand(git, ['-C', directory, 'branch', '--show-current'], 2000);
  // stdout comes first, and is empty on a detached HEAD.
  return output?.split('\n')[0]?.trim() || null;
}

/** Paths of the files git does not ignore, relative to the directory. Empty outside a repository. */
export async function listProjectFiles(directory: string, limit: number): Promise<string[]> {
  const git = await findExecutable('git');
  if (!git) return [];
  const output = await runCommand(git, ['-C', directory, '-c', 'core.quotepath=false', 'ls-files', '--cached', '--others', '--exclude-standard'], 5000);
  return (output ?? '').split('\n').filter(Boolean).slice(0, limit);
}
