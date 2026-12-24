export type MarkdownBlock =
  /** A table keeps its rows as typed. They line up in a monospaced font. */
  | { kind: 'heading' | 'paragraph' | 'table'; text: string }
  | { kind: 'item'; depth: number; marker: string; text: string }
  | { kind: 'code'; language: string | null; path: string | null; code: string }
  | { kind: 'rule' };

export type InlinePart = { kind: 'text' | 'strong' | 'code'; text: string };

const FENCE = /^(\s*)(```+|~~~+)\s*([^\s`]*)[ \t]*([^`]*)$/;
/** How the local model and the managed API write a file. The same form as in `file-writer.ts`. */
const FILE = /^\s*<file path="([^"]+)">$/;
const HEADING = /^#{1,6}\s+(.*?)\s*#*$/;
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;

/**
 * Splits an agent's answer into blocks. An answer that is still arriving parses too: a fence without
 * its end runs to the last line.
 * shortcut: covers what coding agents write, not all of CommonMark. Use a real parser if that falls short.
 */
export function parseMarkdown(source: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const lines = source.replaceAll('\r\n', '\n').split('\n');
  let open: { kind: 'paragraph' | 'item' | 'table'; text: string } | null = null;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? '';
    if (!line.trim()) {
      open = null;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const [, indent = '', marks = '', language = '', path = ''] = fence;
      const code: string[] = [];
      while (++index < lines.length && !(lines[index] ?? '').trim().startsWith(marks)) {
        const inner = lines[index] ?? '';
        code.push(inner.startsWith(indent) ? inner.slice(indent.length) : inner.trimStart());
      }
      blocks.push({ kind: 'code', language: language || null, path: path.trim() || null, code: code.join('\n') });
      open = null;
      continue;
    }

    const file = FILE.exec(line);
    if (file) {
      const [, path = ''] = file;
      const code: string[] = [];
      while (++index < lines.length && (lines[index] ?? '').trim() !== '</file>') code.push(lines[index] ?? '');
      if (code.length > 1 && code[0]?.startsWith('```') && code.at(-1)?.trim() === '```') {
        code.shift();
        code.pop();
      }
      blocks.push({ kind: 'code', language: /\.(\w+)$/.exec(path)?.[1] ?? null, path, code: code.join('\n') });
      open = null;
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ kind: 'heading', text: heading[1] ?? '' });
      open = null;
      continue;
    }

    if (RULE.test(line)) {
      blocks.push({ kind: 'rule' });
      open = null;
      continue;
    }

    const item = ITEM.exec(line);
    if (item) {
      const [, indent = '', marker = '', text = ''] = item;
      const block = {
        kind: 'item' as const,
        depth: Math.min(4, Math.floor(indent.replaceAll('\t', '    ').length / 2)),
        marker: /\d/.test(marker) ? marker : '•',
        text,
      };
      blocks.push(block);
      open = block;
      continue;
    }

    const kind = line.trimStart().startsWith('|') ? 'table' : 'paragraph';
    if (open && (open.kind === kind || (open.kind === 'item' && kind === 'paragraph'))) {
      open.text += `\n${line.trim()}`;
    } else {
      const block: { kind: 'paragraph' | 'table'; text: string } = { kind, text: line.trim() };
      blocks.push(block);
      open = block;
    }
  }
  return blocks;
}

/** Bold and inline code. A link keeps its words only, because the page never opens addresses. */
export function parseInline(text: string): InlinePart[] {
  const parts: InlinePart[] = [];
  let end = 0;
  const plain = (piece: string) => {
    if (!piece) return;
    // Only the escapes that MISSION_SPEC.md uses, so that a Windows path keeps its backslashes.
    parts.push({ kind: 'text', text: piece.replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1').replace(/\\([#<>+*~`|-])/g, '$1') });
  };
  for (const match of text.matchAll(/`([^`]+)`|\*\*(?=\S)([\s\S]+?)\*\*/g)) {
    const [whole, code, strong] = match;
    plain(text.slice(end, match.index));
    if (code !== undefined) parts.push({ kind: 'code', text: code });
    else if (strong !== undefined) parts.push({ kind: 'strong', text: strong.replaceAll('`', '') });
    end = match.index + whole.length;
  }
  plain(text.slice(end));
  return parts;
}
