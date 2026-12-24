import type { AgentRunnerId, AgentStreamEvent, AgentStreamEventType } from '@fuse/shared';
import { runTool, terminalEnv } from '../cli.ts';
import type { AgentRunner, RunRequest, RunResult } from './types.ts';

const STDERR_MAX_CHARS = 2000;

export type Emit = (type: AgentStreamEventType, content: string, filePath?: string) => void;
export type Outcome = { ok: true; text: string } | { ok: false; message: string };

/** Turns a CLI's stdout into events. */
export interface OutputReader {
  readLine(line: string): void;
  /** What the run came to, once the CLI has ended. */
  finish(exitCode: number | null, errors: string): Outcome;
}

export interface CliCommand {
  file: string;
  /** Fixed by Fuse or approved by the user, never taken from a prompt: a .cmd file runs in a shell. */
  args: string[];
  env?: Record<string, string>;
}

export interface CliAgent {
  id: AgentRunnerId;
  name: string;
  /** Rejects with a readable Error when the CLI is not installed. */
  locate(access: RunRequest['access']): Promise<CliCommand>;
  createReader(cwd: string, emit: Emit): OutputReader;
}

/** Keeps the end, where commands print what went wrong. */
export function keepEnd(output: string, maxChars: number): string {
  return output.length > maxChars ? `…${output.slice(-maxChars)}` : output;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Runs a command-line agent. The prompt goes through stdin, never through a command line. */
export function createCliRunner(agent: CliAgent): AgentRunner {
  return {
    id: agent.id,
    preflight: async () => null,
    async run({ missionId, runId, prompt, cwd, access, signal, emit }: RunRequest): Promise<RunResult> {
      const send: Emit = (type, content, filePath) => {
        const event: AgentStreamEvent = { missionId, runId, runnerId: agent.id, type, content, timestamp: Date.now() };
        emit(filePath === undefined ? event : { ...event, filePath });
      };
      const fail = (message: string): RunResult => {
        send('error', message);
        return { status: 'failed', text: '' };
      };
      const stopped = (): RunResult => {
        send('done', 'Stopped');
        return { status: 'cancelled', text: '' };
      };

      let command: CliCommand;
      try {
        command = await agent.locate(access);
      } catch (error) {
        return signal.aborted ? stopped() : fail(messageOf(error));
      }
      if (signal.aborted) return stopped();

      const reader = agent.createReader(cwd, send);
      let pending = '';
      let errors = '';
      try {
        const exitCode = await runTool(command.file, command.args, {
          cwd,
          env: terminalEnv(command.env),
          signal,
          input: prompt,
          onOutput(stream, chunk) {
            if (signal.aborted) return;
            if (stream === 'stderr') {
              errors = keepEnd(errors + chunk, STDERR_MAX_CHARS);
              return;
            }
            const lines = (pending + chunk).split('\n');
            pending = lines.pop() ?? '';
            lines.forEach(reader.readLine);
          },
        });
        if (signal.aborted) return stopped();
        if (pending) reader.readLine(pending);
        const outcome = reader.finish(exitCode, errors.trim());
        if (!outcome.ok) return fail(outcome.message);
        send('done', '');
        return { status: 'succeeded', text: outcome.text };
      } catch (error) {
        return signal.aborted ? stopped() : fail(`${agent.name} could not start: ${messageOf(error)}`);
      }
    },
  };
}
