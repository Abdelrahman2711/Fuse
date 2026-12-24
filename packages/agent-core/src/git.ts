import { findExecutable, runCommand } from './cli.ts';

/** Null outside a repository, on a detached HEAD, and when git is missing. */
export async function readGitBranch(directory: string): Promise<string | null> {
  const git = await findExecutable('git');
  if (!git) return null;
  const output = await runCommand(git, ['-C', directory, 'branch', '--show-current'], 2000);
  // stdout comes first, and is empty on a detached HEAD.
  return output?.split('\n')[0]?.trim() || null;
}
