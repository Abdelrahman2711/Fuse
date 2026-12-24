import { existsSync } from 'node:fs';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import type { AgentStreamEventType } from '@fuse/shared';
import { listProjectFiles } from '../git.ts';

const LISTED_FILES_MAX = 400;
/** Larger files are listed by name only. */
const SHOWN_FILE_MAX_CHARS = 24_000;

/** Files that usually hold passwords or keys. A model hears their names, but never what is in them. */
const SECRET_FILE =
  /^(?:\.env(?:\.(?!example$|sample$|template$).+)?|\.npmrc|\.netrc|\.pypirc|id_(?:rsa|dsa|ecdsa|ed25519)|credentials(?:\.json)?|service-account.*\.json|.+\.(?:pem|key|p12|pfx|jks|keystore))$/i;
const isSecretFile = (path: string): boolean => SECRET_FILE.test(path.split(/[\\/]/).at(-1) ?? '');

const ANSWER_FORMAT = `You cannot open files or run commands. Fuse writes the files for you.
Answer with every file you create or change, each one complete from its first line to its last, in exactly this form:

<file path="src/example.ts">
the whole content of the file
</file>

Use paths relative to the project folder, with forward slashes. Do not shorten a file with a comment such as "rest unchanged". After the files, say in one to three sentences what you changed.`;

export interface WrittenFile {
  /** Relative to the folder, with forward slashes. */
  path: string;
  content: string;
}

/**
 * What a model without tools needs in order to change a project: the form of the answer, the names of the files,
 * and the content of those that fit in `maxChars`. Files that the prompt names come first, then short ones.
 * Files that usually hold secrets are listed without their content.
 */
export async function describeProject(directory: string, prompt: string, maxChars: number): Promise<string> {
  const names = await listProjectFiles(directory, LISTED_FILES_MAX);
  const files = await Promise.all(
    names.map(async (name) => ({
      name,
      named: prompt.includes(name.split('/').at(-1) ?? name),
      content: isSecretFile(name) ? null : await readFile(resolve(directory, name), 'utf8').catch(() => null),
    })),
  );
  let left = maxChars;
  const shown: string[] = [];
  for (const { name, content } of files.sort(
    (a, b) => Number(b.named) - Number(a.named) || (a.content?.length ?? 0) - (b.content?.length ?? 0),
  )) {
    // A NUL character marks a binary file.
    if (!content || content.includes('\0') || content.length > Math.min(left, SHOWN_FILE_MAX_CHARS)) continue;
    left -= content.length;
    shown.push(`<file path="${name}">\n${content.trimEnd()}\n</file>`);
  }
  return [
    ANSWER_FORMAT,
    names.length > 0 && `<project_files>\n${names.join('\n')}\n</project_files>`,
    shown.length > 0 && `<current_content>\n${shown.join('\n\n')}\n</current_content>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

const FILE_BLOCK = /^[ \t]*<file path="([^"\n]+)">\n([\s\S]*?)^[ \t]*<\/file>/gm;

/** What a model says around its files. A file that was cut off is not something it says. */
export const withoutFiles = (answer: string): string =>
  answer
    .replaceAll('\r\n', '\n')
    .replace(FILE_BLOCK, '')
    .replace(/^[ \t]*<file path="[\s\S]*$/m, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** The files in a model's answer. A file that was cut off before its end is left out and counted. */
export function parseFiles(answer: string): { files: WrittenFile[]; cutOff: number } {
  const normalized = answer.replaceAll('\r\n', '\n');
  const files = [...normalized.matchAll(FILE_BLOCK)].map(
    ([, path = '', body = '']) => {
      // Many models wrap a file in a code fence, although nobody asked for one.
      const fenced = /^\s*(`{3,})[^\n`]*\n([\s\S]*?)\n\1\s*$/.exec(body)?.[2];
      return { path: path.trim(), content: fenced === undefined ? body : `${fenced}\n` };
    },
  );
  const opened = normalized.match(/^[ \t]*<file path="/gm)?.length ?? 0;
  return { files, cutOff: opened - files.length };
}

/** The real path of the nearest folder or file that exists, with links followed. */
async function resolveExisting(path: string): Promise<{ real: string; rest: string }> {
  for (let current = path; ; current = dirname(current)) {
    const real = await realpath(current).catch(() => null);
    if (real !== null) return { real, rest: relative(current, path) };
    if (current === dirname(current)) throw new Error(`${path} does not exist.`);
  }
}

/** Rejects a path that leaves the folder, also through a link, or that reaches git's own files. */
async function requireInside(directory: string, path: string): Promise<string> {
  const refuse = () => new Error(`Fuse did not write ${path}, because it is outside the project.`);
  // A colon is a drive or a hidden stream on Windows.
  if (isAbsolute(path) || /[:\0]/.test(path)) throw refuse();
  const target = resolve(directory, path);
  const [root, { real, rest }] = await Promise.all([realpath(directory), resolveExisting(target)]);
  const inside = relative(root, resolve(real, rest));
  if (!inside || isAbsolute(inside) || inside.split(sep)[0] === '..') throw refuse();
  // Windows ignores dots and spaces at the end of a name, so ".git." is ".git" too.
  if (inside.split(sep).some((part) => part.replace(/[. ]+$/, '').toLowerCase() === '.git')) throw refuse();
  return target;
}

/** Writes all files or, when one path is refused, none. */
export async function writeFiles(directory: string, files: WrittenFile[]): Promise<void> {
  const targets = await Promise.all(files.map(({ path }) => requireInside(directory, path)));
  for (const [index, { path }] of files.entries()) {
    if (isSecretFile(path) && existsSync(targets[index] ?? '')) {
      throw new Error(`Fuse did not write ${path}, because the model cannot see what is in it. Change that file yourself.`);
    }
  }
  for (const [index, { content }] of files.entries()) {
    const target = targets[index] ?? '';
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}

/** Writes the files of an answer and reports each one. Returns a readable reason when nothing was written. */
export async function applyAnswer(
  directory: string,
  answer: string,
  /** Who answered, for the reason. */
  name: string,
  say: (type: AgentStreamEventType, content: string, filePath?: string) => void,
): Promise<string | null> {
  const { files, cutOff } = parseFiles(answer);
  if (files.length === 0) {
    return cutOff > 0
      ? `${name} ran out of room before its first file was complete. Ask for a smaller step`
      : `${name} answered without a file, so nothing changed. Name the file to create or change`;
  }
  try {
    await writeFiles(directory, files);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  for (const { path } of files) say('tool_use', 'Write', path);
  if (cutOff > 0) say('status', 'The last file was cut off, so it was not written');
  return null;
}
