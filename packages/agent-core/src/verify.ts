import { access, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { VerifyResult } from '@fuse/shared';
import { findExecutable, runTool, terminalEnv } from './cli.ts';

const COMMAND_TIMEOUT_MS = 10 * 60_000;
const OUTPUT_MAX_CHARS = 64_000;

/** The first name a project defines is the one that runs. */
const CHECKS = [['typecheck', 'type-check', 'check-types'], ['build'], ['test']];

const LOCKFILES: [file: string, manager: string][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['package-lock.json', 'npm'],
];

interface PackageJson {
  scripts?: Record<string, string>;
  dependencies?: object;
  devDependencies?: object;
  workspaces?: unknown;
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

async function readPackageJson(directory: string): Promise<PackageJson | null> {
  const content = await readFile(join(directory, 'package.json'), 'utf8').catch(() => null);
  if (content === null) return null;
  try {
    return JSON.parse(content) as PackageJson;
  } catch {
    throw new Error('package.json is not valid JSON, so the checks cannot run.');
  }
}

/** Looks upward too, because a package in a monorepo has its lockfile at the root. */
async function findLockfile(directory: string, root: string): Promise<(typeof LOCKFILES)[number] | null> {
  for (let current = directory; ; current = dirname(current)) {
    for (const lockfile of LOCKFILES) if (await exists(join(current, lockfile[0]))) return lockfile;
    if (current === root || current === dirname(current)) return null;
  }
}

/**
 * The commands that check a project, in order: install, typecheck, build, test.
 * A worktree starts without `node_modules`, and Node would then fall back to the workspace's own
 * packages and check the wrong code, so `install` comes first there.
 */
export async function findChecks(directory: string, { install, root }: { install: boolean; root: string }): Promise<string[]> {
  const pkg = await readPackageJson(directory);
  if (!pkg) return [];
  const scripts = pkg.scripts ?? {};
  const names = CHECKS.flatMap((aliases) => aliases.find((name) => scripts[name]) ?? []).filter(
    // The placeholder that `npm init` writes always fails.
    (name) => !scripts[name]?.includes('no test specified'),
  );
  if (names.length === 0) return [];
  const lockfile = await findLockfile(directory, root);
  const manager = lockfile?.[1] ?? 'npm';
  const commands = names.map((name) => `${manager} run ${name}`);
  if (install && (pkg.dependencies || pkg.devDependencies || pkg.workspaces)) {
    const flags = manager === 'npm' ? ` --no-audit --no-fund${lockfile ? '' : ' --no-package-lock'}` : '';
    commands.unshift(`${manager} install${flags}`);
  }
  return commands;
}

async function runCheck(command: string, cwd: string, signal: AbortSignal): Promise<VerifyResult> {
  const startedAt = Date.now();
  const timeout = AbortSignal.timeout(COMMAND_TIMEOUT_MS);
  let output = '';
  const add = (text: string) => {
    output += text;
    if (output.length > OUTPUT_MAX_CHARS * 2) output = output.slice(-OUTPUT_MAX_CHARS);
  };
  let exitCode = -1;
  const [manager = '', ...args] = command.split(' ');
  try {
    const file = await findExecutable(manager);
    if (!file) throw new Error(`${manager} is not installed.`);
    const code = await runTool(file, args, {
      cwd,
      // CI makes test runners run once and exit instead of watching.
      env: terminalEnv({ CI: '1', NO_COLOR: '1' }),
      signal: AbortSignal.any([signal, timeout]),
      onOutput: (_stream, text) => add(text),
    });
    if (signal.aborted) add('\nStopped');
    else if (timeout.aborted) add(`\nStopped after ${COMMAND_TIMEOUT_MS / 60_000} minutes`);
    else exitCode = code ?? -1;
  } catch (error) {
    add(error instanceof Error ? error.message : String(error));
  }
  return {
    command,
    passed: exitCode === 0,
    exitCode,
    output: stripVTControlCharacters(output).slice(-OUTPUT_MAX_CHARS).trim(),
    durationMs: Date.now() - startedAt,
  };
}

/** Runs the commands one after another. Without a working install the rest would only repeat its failure. */
export async function runChecks(commands: string[], cwd: string, signal: AbortSignal): Promise<VerifyResult[]> {
  const results: VerifyResult[] = [];
  for (const command of commands) {
    const result = await runCheck(command, cwd, signal);
    results.push(result);
    if (signal.aborted || (!result.passed && / install\b/.test(command))) break;
  }
  return results;
}
