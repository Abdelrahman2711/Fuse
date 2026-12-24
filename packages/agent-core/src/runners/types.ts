import type { AgentRunnerId, AgentStreamEvent, LowMemoryWarning, RunStatus } from '@fuse/shared';

export interface RunRequest {
  missionId: string;
  runId: string;
  /** The complete prompt. The runner adds nothing to it. */
  prompt: string;
  /** The folder the agent works in. */
  cwd: string;
  /** `read` runs must not be able to change files or run commands. */
  access: 'read' | 'edit';
  /** Aborting cancels the run and ends every process or request it started. */
  signal: AbortSignal;
  emit(event: AgentStreamEvent): void;
}

export interface RunResult {
  status: Exclude<RunStatus, 'running'>;
  /** The agent's complete final answer. Empty unless the run succeeded. */
  text: string;
}

export interface AgentRunner {
  readonly id: AgentRunnerId;
  /** Runs before `run`. A warning means the run would not be safe to start. */
  preflight(): Promise<LowMemoryWarning | null>;
  /**
   * Never rejects. Emits exactly one `done` or `error` event last, then resolves.
   * A cancelled run ends with `done` and the content "Stopped".
   */
  run(request: RunRequest): Promise<RunResult>;
}
