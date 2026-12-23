import type { AgentNode, LocalEngineStatus } from '@fuse/shared';
import { findExecutable } from './cli.ts';

/** The Phase 1 squad. A cloud agent counts as ready when its CLI is installed. */
export async function listAgents(engine: LocalEngineStatus): Promise<AgentNode[]> {
  const [claude, antigravity] = await Promise.all([findExecutable('claude'), findExecutable('agy')]);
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
