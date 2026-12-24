import { relative } from 'node:path';
import type { AgentStreamEvent, AgentStreamEventType } from '@fuse/shared';
import { findExecutable, runTool, terminalEnv } from '../cli.ts';
import type { AgentRunner, RunRequest, RunResult } from './types.ts';

/** Shown as "Opus 5.6" in the agent list. */
const MODEL = 'claude-opus-5-6';

const READ_TOOLS = 'Read,Glob,Grep';
const EDIT_TOOLS = `${READ_TOOLS},Edit,Write,Bash`;

const TERMINAL_MAX_CHARS = 8000;
const STDERR_MAX_CHARS = 2000;

const NOT_INSTALLED =
  'Claude Code is not installed. Run "npm install -g @anthropic-ai/claude-code" in a terminal, then try again.';
const NOT_SIGNED_IN = 'Claude is not signed in. Run "claude" in a terminal and sign in, then try again.';

type Json = Record<string, unknown>;

const isJson = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const jsonList = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isJson) : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Keeps the end, where commands print what went wrong. */
function keepEnd(output: string, maxChars: number): string {
  return output.length > maxChars ? `…${output.slice(-maxChars)}` : output;
}

function resultText(content: unknown): string {
  return typeof content === 'string' ? content : jsonList(content).map((part) => text(part.text)).join('\n');
}

/** Rebuilds a unified diff from the hunks Claude Code reports for an edit. */
function patchOf(toolResult: unknown): string {
  return jsonList(isJson(toolResult) ? toolResult.structuredPatch : null)
    .map(({ oldStart, oldLines, newStart, newLines, lines }) =>
      [
        `@@ -${oldStart},${oldLines} +${newStart},${newLines} @@`,
        ...(Array.isArray(lines) ? lines.map(String) : []),
      ].join('\n'),
    )
    .join('\n');
}

export type ClaudeOutcome = { ok: true; text: string } | { ok: false; message: string };

/**
 * Reads `claude --output-format stream-json`, one line at a time.
 * `outcome` stays null until Claude reports its result. Exported for tests.
 */
export function createClaudeReader(
  cwd: string,
  emit: (type: AgentStreamEventType, content: string, filePath?: string) => void,
) {
  const tools = new Map<string, { name: string; filePath: string | undefined }>();
  let outcome: ClaudeOutcome | null = null;
  let afterText = false;

  function send(type: AgentStreamEventType, content: string, filePath?: string): void {
    afterText = type === 'text';
    emit(type, content, filePath);
  }

  function readStreamEvent({ type, content_block: block, delta }: Json): void {
    if (type === 'content_block_start' && isJson(block) && block.type === 'text' && afterText) send('text', '\n\n');
    if (type === 'content_block_delta' && isJson(delta) && delta.type === 'text_delta' && text(delta.text)) {
      send('text', text(delta.text));
    }
  }

  function readToolUse({ id, name, input }: Json): void {
    const details = isJson(input) ? input : {};
    const path = text(details.file_path);
    const filePath = path ? relative(cwd, path).replaceAll('\\', '/') : undefined;
    tools.set(text(id), { name: text(name), filePath });
    if (name === 'Bash') send('tool_use', text(details.command));
    else send('tool_use', [text(name), text(details.pattern)].filter(Boolean).join(' '), filePath);
  }

  function readToolResult(block: Json, toolResult: unknown): void {
    const tool = tools.get(text(block.tool_use_id));
    const output = resultText(block.content).trim();
    if (tool?.name === 'Bash' && output) send('terminal', keepEnd(output, TERMINAL_MAX_CHARS));
    else if (block.is_error === true && output) send('status', output.slice(0, 300));
    else if (tool?.filePath !== undefined && patchOf(toolResult)) send('diff', patchOf(toolResult), tool.filePath);
  }

  function readResult(message: Json): void {
    const denied = new Set(
      jsonList(message.permission_denials).map(({ tool_name: name, tool_input: input }) =>
        [text(name), isJson(input) ? text(input.command) || text(input.file_path) : ''].filter(Boolean).join(' '),
      ),
    );
    for (const action of denied) send('status', `Not allowed: ${action}`);
    const answer = text(message.result).trim();
    if (message.subtype === 'success' && message.is_error !== true) {
      outcome = { ok: true, text: answer };
      return;
    }
    const reason = answer || (Array.isArray(message.errors) ? message.errors.map(String).join('\n') : '');
    outcome = { ok: false, message: explain(reason) };
  }

  return {
    get outcome(): ClaudeOutcome | null {
      return outcome;
    },
    readLine(line: string): void {
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      // Messages with a parent come from a subagent. Its parent reports what matters.
      if (!isJson(message) || message.parent_tool_use_id) return;
      const blocks = jsonList(isJson(message.message) ? message.message.content : null);
      if (message.type === 'system' && message.subtype === 'init') send('status', `Working with ${text(message.model)}`);
      else if (message.type === 'stream_event' && isJson(message.event)) readStreamEvent(message.event);
      else if (message.type === 'assistant') blocks.filter(({ type }) => type === 'tool_use').forEach(readToolUse);
      else if (message.type === 'user') {
        blocks.filter(({ type }) => type === 'tool_result').forEach((block) => readToolResult(block, message.tool_use_result));
      } else if (message.type === 'result') readResult(message);
    },
  };
}

function explain(reason: string): string {
  if (/\/login|not logged in|invalid api key|authenticat|\b401\b/i.test(reason)) return NOT_SIGNED_IN;
  return reason || 'Claude stopped without an answer. Try again.';
}

function claudeArgs(access: RunRequest['access']): string[] {
  return [
    '--print',
    ...['--output-format', 'stream-json', '--verbose', '--include-partial-messages'],
    ...['--model', MODEL],
    // The tool list is the boundary: a read run has no tool that could change anything.
    ...['--tools', access === 'read' ? READ_TOOLS : EDIT_TOOLS],
    // Edits in the working folder are accepted. Whatever would ask a person is refused.
    ...['--permission-mode', access === 'read' ? 'default' : 'acceptEdits'],
    ...['--permission-prompts', 'none'],
    // Only the project's own settings: the user's hooks, plugins, MCP servers, and browser stay out of missions.
    ...['--setting-sources', 'project', '--strict-mcp-config', '--no-chrome'],
    '--no-session-persistence',
  ];
}

/** `command` replaces the installed CLI in tests. */
export function createClaudeRunner(command?: { file: string; args: string[] }): AgentRunner {
  return {
    id: 'claude',
    preflight: async () => null,
    async run({ missionId, runId, prompt, cwd, access, signal, emit }: RunRequest): Promise<RunResult> {
      const send = (type: AgentStreamEventType, content: string, filePath?: string): void => {
        const event: AgentStreamEvent = {
          missionId,
          runId,
          runnerId: 'claude',
          type,
          content,
          timestamp: Date.now(),
        };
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

      const file = command?.file ?? (await findExecutable('claude'));
      if (signal.aborted) return stopped();
      if (!file) return fail(NOT_INSTALLED);

      const reader = createClaudeReader(cwd, send);
      let pending = '';
      let errors = '';
      try {
        // The prompt goes through stdin, never through a command line.
        const exitCode = await runTool(file, [...(command?.args ?? []), ...claudeArgs(access)], {
          cwd,
          env: terminalEnv(),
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
        reader.readLine(pending);
        const { outcome } = reader;
        if (!outcome) return fail(explain(errors.trim() || `Claude ended early with exit code ${exitCode}.`));
        if (!outcome.ok) return fail(outcome.message);
        send('done', '');
        return { status: 'succeeded', text: outcome.text };
      } catch (error) {
        if (signal.aborted) return stopped();
        return fail(`Claude could not start: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
  };
}
