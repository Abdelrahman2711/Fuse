import type { AgentNode, AgentRunnerId, LifecycleStage } from '@fuse/shared';

/** An agent that can run missions. */
export type Runner = AgentNode & { id: AgentRunnerId };

/** Claude and Local Brain. The other agents in the squad cannot run missions yet. */
export function listRunners(agents: AgentNode[]): Runner[] {
  return agents.flatMap((agent) =>
    agent.provider === 'claude' || agent.provider === 'local-brain' ? [{ ...agent, id: agent.provider }] : [],
  );
}

/** Why an agent cannot work on a stage, or null when it can. */
export function runnerBlocker(runner: Runner, stage: LifecycleStage): string | null {
  if (runner.status === 'offline') return runner.id === 'claude' ? 'Not installed' : 'Ollama is stopped';
  if (stage === 'build' && runner.id === 'local-brain') return 'Can only plan';
  return null;
}
