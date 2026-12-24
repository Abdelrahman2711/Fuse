export interface DiffLine {
  kind: 'context' | 'addition' | 'deletion' | 'hunk' | 'meta';
  /** Line content without the leading +, -, or space prefix on body lines. */
  text: string;
  sign: '+' | '-' | ' ' | '';
  oldLine: number | null;
  newLine: number | null;
}

const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
const FILE_HEADER =
  /^(?:diff --git |index |--- |\+\+\+ |new file mode |deleted file mode |old mode |new mode |similarity index |rename from |rename to |Binary files )/;

/** Parses a unified diff string into numbered lines for display. */
export function parseUnifiedDiff(patch: string): DiffLine[] {
  if (!patch.trim()) return [];
  const rawLines = patch.split('\n');
  if (rawLines.at(-1) === '') rawLines.pop();

  const lines: DiffLine[] = [];
  let inHunk = false;
  let oldLine = 0;
  let newLine = 0;

  for (const raw of rawLines) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (!inHunk && FILE_HEADER.test(line)) continue;

    const hunk = HUNK_HEADER.exec(line);
    if (hunk) {
      inHunk = true;
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      lines.push({ kind: 'hunk', text: line, sign: '', oldLine: null, newLine: null });
      continue;
    }

    if (line.startsWith('+')) {
      lines.push({ kind: 'addition', text: line.slice(1), sign: '+', oldLine: null, newLine: newLine++ });
    } else if (line.startsWith('-')) {
      lines.push({ kind: 'deletion', text: line.slice(1), sign: '-', oldLine: oldLine++, newLine: null });
    } else if (line.startsWith(' ')) {
      lines.push({ kind: 'context', text: line.slice(1), sign: ' ', oldLine: oldLine++, newLine: newLine++ });
    } else if (line.startsWith('\\')) {
      lines.push({ kind: 'meta', text: line, sign: '', oldLine: null, newLine: null });
    } else {
      lines.push({ kind: 'context', text: line, sign: ' ', oldLine: oldLine++, newLine: newLine++ });
    }
  }

  return lines;
}
