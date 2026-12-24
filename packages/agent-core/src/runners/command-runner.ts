import { stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { findExecutable } from '../cli.ts';
import { type CliCommand, createCliRunner, type Emit, type OutputReader } from './cli-runner.ts';
import type { AgentRunner } from './types.ts';

/** No quotes, variables, pipes, or redirects: a .cmd file runs in a shell, which would act on them. */
const SAFE_ARGUMENT = /^[\w.:/\\@=+,-]+$/;

/**
 * Splits a command the user typed and finds its program without running it.
 * Rejects with a readable Error when Fuse cannot start it.
 */
export async function locateCommand(command: string): Promise<CliCommand> {
  if (/\w:\/\//.test(command)) {
    throw new Error('Fuse starts a command, so it cannot use the address of an MCP server. Enter a command such as claude.');
  }
  const [program = '', ...args] = [...command.matchAll(/"([^"]*)"|(\S+)/g)].map(([, quoted, plain]) => quoted ?? plain ?? '');
  if (!program) throw new Error('Enter the command of your agent, such as claude.');
  const unsafe = args.find((argument) => !SAFE_ARGUMENT.test(argument));
  if (unsafe !== undefined) throw new Error(`Fuse cannot pass "${unsafe}" to a command. Use plain arguments only.`);

  if (isAbsolute(program)) {
    const isFile = await stat(program).then((entry) => entry.isFile(), () => false);
    if (!isFile || program.includes('"')) throw new Error(`There is no program at ${program}.`);
    return { file: program, args };
  }
  if (!/^[\w.-]+$/.test(program)) throw new Error('Enter a command on PATH, or the full path of a program.');
  const file = await findExecutable(program.replace(/\.(exe|cmd)$/i, ''));
  if (!file) throw new Error(`${program} is not on PATH. Install it, or enter the full path of the program.`);
  return { file, args };
}

/** True for a command that runs Claude Code as it is, which Fuse can limit and read in detail. */
export const isClaudeCommand = (command: string): boolean => /^claude(\.exe|\.cmd)?$/i.test(command.trim());

function createTextReader(_cwd: string, emit: Emit): OutputReader {
  let answer = '';
  return {
    readLine(line) {
      const content = `${stripVTControlCharacters(line).trimEnd()}\n`;
      answer += content;
      emit('text', content);
    },
    finish: (exitCode, errors) =>
      exitCode === 0
        ? { ok: true, text: answer.trim() }
        : { ok: false, message: errors || answer.trim().slice(-300) || `The agent ended with exit code ${exitCode}.` },
  };
}

/** Any other command-line agent: it reads its instructions from stdin and prints its answer. */
export function createCommandRunner(command: string): AgentRunner {
  return createCliRunner({
    id: 'cli',
    name: 'The agent',
    createReader: createTextReader,
    async locate(access) {
      // Fuse cannot limit an agent it does not know, so it never starts one that may only talk.
      if (access === 'none') throw new Error('Fuse can only link Claude Code, OpenCode, or Local Brain to a conversation.');
      return locateCommand(command);
    },
  });
}
