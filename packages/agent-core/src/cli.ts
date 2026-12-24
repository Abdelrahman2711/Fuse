import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { access, constants, stat } from 'node:fs/promises';
import os from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';

const isWindows = process.platform === 'win32';
const EXTENSIONS = isWindows ? ['.exe', '.cmd'] : [''];
// Apps started from the macOS or Linux desktop do not inherit the shell's PATH.
const EXTRA_DIRS = isWindows
  ? []
  : ['/usr/local/bin', '/opt/homebrew/bin', join(os.homedir(), '.local/bin'), join(os.homedir(), '.magnitude/bin')];

async function isExecutableFile(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** Looks a command up on PATH without running it. */
export async function findExecutable(name: string): Promise<string | null> {
  const pathDirs = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute);
  for (const dir of [...pathDirs, ...EXTRA_DIRS]) {
    for (const extension of EXTENSIONS) {
      const path = join(dir, name + extension);
      if (await isExecutableFile(path)) return path;
    }
  }
  return null;
}

/** Resolves to stdout and stderr together, or null when the command fails, hangs, or is missing. */
export function runCommand(file: string, args: string[], timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      execFile(
        file,
        args,
        { timeout: timeoutMs, killSignal: 'SIGKILL', windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
        (error, stdout, stderr) => resolve(error ? null : `${stdout}\n${stderr}`),
      );
    } catch {
      // Windows throws synchronously for .cmd files, which cannot run without a shell.
      resolve(null);
    }
  });
}

/**
 * Left behind by whatever started Fuse: a Claude Code session, npm, or Electron.
 * They change how an agent or a script behaves, so commands start without them, as in a new terminal.
 */
const INHERITED_NOISE =
  /^(CLAUDECODE|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_CODE_(CHILD_|SESSION_|MESSAGING_|STARTER_|TASK_LIST_)\w+|CLAUDE_CODE_ENTRYPOINT|npm_\w+|ELECTRON_\w+|NODE_ENV|NODE_ENV_\w+|INIT_CWD)$/i;

export function terminalEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const inherited = Object.entries(process.env).filter(([name]) => !INHERITED_NOISE.test(name));
  return { ...Object.fromEntries(inherited), ...extra };
}

export interface ToolOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  signal: AbortSignal;
  /** Written to stdin, which then closes. */
  input?: string;
  onOutput(stream: 'stdout' | 'stderr', text: string): void;
}

/**
 * Runs a long command and streams its output. Rejects when it cannot start.
 * Aborting ends it and everything it started. It then still resolves, so check the signal first.
 */
export function runTool(command: string, args: string[], options: ToolOptions): Promise<number | null> {
  const { cwd, env, signal, input, onOutput } = options;
  // Windows cannot start a .cmd file without a shell. Callers pass only plain arguments, never the text of a prompt.
  const shell = isWindows && !command.toLowerCase().endsWith('.exe');
  const [file, fileArgs] = shell ? [[`"${command}"`, ...args.map((argument) => argument || '""')].join(' '), []] : [command, args];
  return new Promise((resolve, reject) => {
    const child = spawn(file, fileArgs, {
      cwd,
      env,
      shell,
      windowsHide: true,
      // Its own process group, so that killTree reaches everything it starts.
      detached: !isWindows,
    });
    const startedAt = Date.now();
    let killed: Promise<void> | null = null;
    const abort = () => {
      killed = killTree(child, startedAt);
    };
    child.stdout.setEncoding('utf8').on('data', (text: string) => onOutput('stdout', text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => onOutput('stderr', text));
    // A command that ends before it reads its input is reported by its exit code.
    child.stdin.on('error', () => {});
    child.stdin.end(input);

    child.once('spawn', () => {
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
    });
    child.once('error', (error) => {
      signal.removeEventListener('abort', abort);
      reject(error);
    });
    child.once('exit', (code) => {
      signal.removeEventListener('abort', abort);
      const finish = () => resolve(code);
      if (killed) {
        void killed.then(finish);
        return;
      }
      // `close` comes after the last output. A background process can hold the pipes open, so do not wait forever.
      child.once('close', finish);
      setTimeout(finish, 2000).unref();
    });
  });
}

async function killTree(child: ChildProcess, startedAt: number): Promise<void> {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (!isWindows) {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
    return;
  }
  // `taskkill /T` misses a process that starts while it lists the tree, so list and end until nothing new shows up.
  // `$known` keeps ended parents, because their children still name them. The start time rules out children of
  // an older process that had the same id.
  const script = `
    $since = [DateTimeOffset]::FromUnixTimeMilliseconds(${startedAt - 1000}).LocalDateTime
    $known = @{ ${child.pid} = $true }
    $targets = @(${child.pid})
    do {
      $recent = @(Get-CimInstance -Query 'SELECT ProcessId, ParentProcessId, CreationDate FROM Win32_Process' |
        Where-Object { $_.CreationDate -ge $since })
      do {
        $found = @($recent | Where-Object { $known[[int]$_.ParentProcessId] -and -not $known[[int]$_.ProcessId] } |
          ForEach-Object { [int]$_.ProcessId })
        foreach ($id in $found) { $known[$id] = $true }
        $targets += $found
      } while ($found.Count -gt 0)
      foreach ($id in $targets) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
      $more = $targets.Count -gt 0
      $targets = @()
    } while ($more)`;
  const done = await runCommand('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], 20_000);
  if (done === null) await runCommand('taskkill', ['/PID', String(child.pid), '/T', '/F'], 5000);
  if (child.exitCode === null) child.kill();
}
