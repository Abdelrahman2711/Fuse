import type { AgentRunnerId, AgentStreamEvent, LowMemoryWarning, RunStatus } from '@fuse/shared';

export interface RunRequest {
  missionId: string;
  runId: string;
  /** Complete, except that Local Brain, which has no tools, also gets the project's files. */
  prompt: string;
  /** The folder the agent works in. */
  cwd: string;
  /** `edit` runs change files and run commands in the folder. `none` runs only talk, and get no tools. */
  access: 'none' | 'edit';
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
