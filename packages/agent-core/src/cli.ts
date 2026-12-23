import { execFile } from 'node:child_process';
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
