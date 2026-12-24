import type { AgentNode, LocalEngineStatus } from '@fuse/shared';
import { findExecutable } from './cli.ts';

/** The Phase 1 squad. A cloud agent counts as ready when its CLI is on PATH. None is started to find out. */
export async function listAgents(engine: LocalEngineStatus): Promise<AgentNode[]> {
  const [claude, openCode, antigravity] = await Promise.all(['claude', 'opencode', 'agy'].map(findExecutable));
  const unassigned = { missionId: null, parentId: null };
  return [
    {
      id: 'claude',
      name: 'Claude',
      provider: 'claude',
      model: 'Opus 5.6',
      status: claude ? 'idle' : 'offline',
      ...unassigned,
    },
    {
      id: 'opencode',
      name: 'OpenCode',
      provider: 'opencode',
      model: null,
      status: openCode ? 'idle' : 'offline',
      ...unassigned,
    },
    {
      id: 'antigravity',
      name: 'Antigravity',
      provider: 'antigravity',
      model: null,
      status: antigravity ? 'idle' : 'offline',
      ...unassigned,
    },
    {
      id: 'local-brain',
      name: 'Local Brain',
      provider: 'local-brain',
      model: engine.runningModelId,
      status: engine.engine !== 'none' && engine.runtimes[engine.engine].running ? 'idle' : 'offline',
      ...unassigned,
    },
  ];
}
