import { relative } from 'node:path';
import { findExecutable } from '../cli.ts';
import { createCliRunner, type Emit, keepEnd, type Outcome, type OutputReader } from './cli-runner.ts';
import { isJson, type Json, jsonList, parseJson, text } from './json.ts';
import type { AgentRunner, RunRequest } from './types.ts';

/** Shown as "Opus 5.6" in the agent list. */
const MODEL = 'claude-opus-5-6';

/** The tool list is the boundary: a run that may only talk has no tool at all. */
const TOOLS: Record<RunRequest['access'], string> = { none: '', edit: 'Read,Glob,Grep,Edit,Write,Bash' };

const TERMINAL_MAX_CHARS = 8000;

const NOT_INSTALLED =
  'Claude Code is not installed. Run "npm install -g @anthropic-ai/claude-code" in a terminal, then try again.';
const NOT_SIGNED_IN = 'Claude is not signed in. Run "claude" in a terminal and sign in, then try again.';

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

/** Reads `claude --output-format stream-json`, one line at a time. Exported for tests. */
export function createClaudeReader(cwd: string, emit: Emit): OutputReader {
  const tools = new Map<string, { name: string; filePath: string | undefined }>();
  /** Null until Claude reports its result. */
  let outcome: Outcome | null = null;
  let afterText = false;

  const send: Emit = (type, content, filePath) => {
    afterText = type === 'text';
    emit(type, content, filePath);
  };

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
    finish: (exitCode, errors) =>
      outcome ?? { ok: false, message: explain(errors || `Claude ended early with exit code ${exitCode}.`) },
    readLine(line) {
      const message = parseJson(line);
      // Messages with a parent come from a subagent. Its parent reports what matters.
      if (!message || message.parent_tool_use_id) return;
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
    ...['--tools', TOOLS[access]],
    // The user allowed file changes and commands for this mission. Whatever else would ask a person is refused.
    ...(access === 'edit' ? ['--permission-mode', 'acceptEdits', '--allowedTools', 'Bash'] : []),
    ...['--permission-prompts', 'none'],
    // Only the project's own settings: the user's hooks, plugins, MCP servers, and browser stay out of missions.
    ...['--setting-sources', 'project', '--strict-mcp-config', '--no-chrome'],
    '--no-session-persistence',
  ];
}

/** `command` replaces the installed CLI in tests. */
export function createClaudeRunner(command?: { file: string; args: string[] }): AgentRunner {
  return createCliRunner({
    id: 'claude',
    name: 'Claude',
    createReader: createClaudeReader,
    async locate(access) {
      const file = command?.file ?? (await findExecutable('claude'));
      if (!file) throw new Error(NOT_INSTALLED);
      return { file, args: [...(command?.args ?? []), ...claudeArgs(access)] };
    },
  });
}
