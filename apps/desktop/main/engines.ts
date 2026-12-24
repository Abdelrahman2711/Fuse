import type { BuildEngine } from '@fuse/shared';

/** The one place that decides whether Fuse may work on files. Every build, check, and git command asks here. */
export function requireBuildEngine(engine: BuildEngine | null): BuildEngine {
  if (!engine) throw new Error('Allow the build first.');
  const { allowWorkspaceRW, allowGitWorktree, allowTerminal } = engine.grant;
  if (!allowWorkspaceRW || !allowGitWorktree || !allowTerminal) {
    throw new Error('A build needs all three permissions.');
  }
  return engine;
}
