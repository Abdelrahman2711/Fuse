import { relative, resolve } from 'node:path';
import { findExecutable } from '../cli.ts';
import { createCliRunner, type Emit, keepEnd, type OutputReader } from './cli-runner.ts';
import { isJson, type Json, jsonList, parseJson, text } from './json.ts';
import type { AgentRunner, RunRequest } from './types.ts';

const TERMINAL_MAX_CHARS = 8000;
const NOT_INSTALLED = 'OpenCode is not installed. Install it, then check again.';
const TOO_OLD = 'Fuse needs OpenCode 2. Install it with: npm install -g @opencode/cli';

type Rule = { action: string; resource: string; effect: 'allow' | 'deny' };

const deny = (action: string, resource = '*'): Rule => ({ action, resource, effect: 'deny' });

/** The last matching rule wins. A question would wait for an answer that nobody can give. */
const RULES: Record<RunRequest['access'], Rule[]> = {
  none: [deny('*')],
  edit: [
    { action: '*', resource: '*', effect: 'allow' },
    deny('external_directory'),
    deny('question'),
    deny('read', '*.env'),
    deny('read', '*.env.*'),
    { action: 'read', resource: '*.env.example', effect: 'allow' },
  ],
};

const AGENT = 'fuse';

/** Reads `opencode run --format json`, one line at a time. Exported for tests. */
export function createOpenCodeReader(cwd: string, emit: Emit): OutputReader {
  const answers: string[] = [];
  let failure: string | null = null;

  function readTool({ tool, state }: Json): void {
    if (!isJson(state)) return;
    const input = isJson(state.input) ? state.input : {};
    const name = text(tool);
    const path = text(input.path) || text(input.filePath);
    const filePath = path ? relative(cwd, resolve(cwd, path)).replaceAll('\\', '/') || '.' : undefined;
    if (name === 'shell') emit('tool_use', text(input.command));
    else emit('tool_use', [name.charAt(0).toUpperCase() + name.slice(1), text(input.pattern)].filter(Boolean).join(' '), filePath);

    const output = text(state.output).trim();
    if (state.status === 'error') {
      emit('status', (isJson(state.error) ? text(state.error.message) : text(state.error)).slice(0, 300) || `${name} failed`);
    } else if (name === 'shell' && output) {
      emit('terminal', keepEnd(output, TERMINAL_MAX_CHARS));
    }
    const metadata = isJson(state.metadata) ? state.metadata : {};
    for (const { file, patch } of jsonList((isJson(metadata.metadata) ? metadata.metadata : metadata).files)) {
      // The hunks alone. The header repeats the file name in another form.
      const hunks = text(patch).slice(Math.max(0, text(patch).search(/^@@ /m))).trimEnd();
      if (hunks) emit('diff', hunks, text(file).replaceAll('\\', '/'));
    }
  }

  return {
    readLine(line) {
      const message = parseJson(line);
      if (!message) return;
      const part = isJson(message.part) ? message.part : {};
      if (message.type === 'text' && text(part.text)) {
        emit('text', `${answers.length > 0 ? '\n\n' : ''}${text(part.text)}`);
        answers.push(text(part.text));
      } else if (message.type === 'tool_use') {
        readTool(part);
      } else if (message.type === 'error') {
        // OpenCode reports a failed run with exit code 0, so this line is the only sign of it.
        failure = (isJson(message.error) ? text(message.error.message) : text(message.error)) || 'OpenCode failed. Try again.';
      }
    },
    finish(exitCode, errors) {
      if (failure !== null) return { ok: false, message: failure };
      // OpenCode 1 does not know these options, and answers with its help text. Only that text names types.
      if (exitCode !== 0 && errors.includes('[boolean]')) return { ok: false, message: TOO_OLD };
      if (exitCode !== 0) return { ok: false, message: errors || `OpenCode ended early with exit code ${exitCode}.` };
      if (answers.length === 0) return { ok: false, message: errors || 'OpenCode stopped without an answer. Try again.' };
      return { ok: true, text: answers.at(-1) ?? '' };
    },
  };
}

/** `command` replaces the installed CLI in tests. */
export function createOpenCodeRunner(command?: { file: string; args: string[] }): AgentRunner {
  return createCliRunner({
    id: 'opencode',
    name: 'OpenCode',
    createReader: createOpenCodeReader,
    async locate(access) {
      const file = command?.file ?? (await findExecutable('opencode'));
      if (!file) throw new Error(NOT_INSTALLED);
      return {
        file,
        args: [
          ...(command?.args ?? []),
          'run',
          // A server of its own, which ends with the run. The shared one would stay behind.
          '--standalone',
          ...['--format', 'json', '--archived', '--agent', AGENT],
        ],
        env: {
          // An agent's rules come after all others, so no other config can loosen these.
          OPENCODE_CONFIG_CONTENT: JSON.stringify({
            agents: { [AGENT]: { description: 'Works on a Fuse mission', mode: 'primary', permissions: RULES[access] } },
          }),
          // A project's own config can add plugins and allow what Fuse denies. The first name is OpenCode 2, the second 1.
          OPENCODE_CONFIG_PROJECT_DISABLE: '1',
          OPENCODE_DISABLE_PROJECT_CONFIG: '1',
        },
      };
    },
  });
}
