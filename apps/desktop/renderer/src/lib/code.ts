export type NotePart =
  | { kind: 'text'; text: string }
  | { kind: 'code'; language: string | null; path: string | null; code: string };

/** ```language path, then lines up to a closing fence or the end of the note. */
const FENCE = /^```([^\s`]*)[ \t]*([^\n`]*)\n([\s\S]*?)(?:^```[ \t]*$|(?![\s\S]))/gm;

/** Splits a note into plain text and the code blocks fenced inside it. */
export function splitNote(note: string): NotePart[] {
  const parts: NotePart[] = [];
  const addText = (text: string) => {
    const trimmed = text.replace(/^\n+|\s+$/g, '');
    if (trimmed) parts.push({ kind: 'text', text: trimmed });
  };
  let end = 0;
  for (const match of note.matchAll(FENCE)) {
    const [fence, language = '', path = '', code = ''] = match;
    addText(note.slice(end, match.index));
    parts.push({
      kind: 'code',
      language: language || null,
      path: path.trim() || null,
      code: code.replace(/\n$/, ''),
    });
    end = match.index + fence.length;
  }
  addText(note.slice(end));
  return parts;
}

export type TokenKind = 'plain' | 'comment' | 'string' | 'number' | 'keyword';

const KEYWORDS = new Set(
  `abstract as async await break case catch class const continue def default delete do elif else enum
  except export extends false finally fn for from func function if impl implements import in instanceof
  interface is lambda let match mod mut new nil None not null of or and package pass pub private
  protected public raise readonly return self static struct super switch this throw trait true True
  False try type typeof undefined use var void when where while with yield`.split(/\s+/),
);

const HASH_COMMENTS = new Set(['py', 'python', 'sh', 'bash', 'shell', 'yaml', 'yml', 'toml', 'rb', 'ruby']);

const STRING = `"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\``;
const REST = `(${STRING})|(\\b\\d[\\w.]*)|([A-Za-z_$][\\w$]*)`;
const HASH_TOKENS = new RegExp(`(#[^\\n]*)|${REST}`, 'g');
const SLASH_TOKENS = new RegExp(`(//[^\\n]*|/\\*[\\s\\S]*?(?:\\*/|(?![\\s\\S])))|${REST}`, 'g');

/**
 * Colors comments, strings, numbers, and common keywords. The tokens joined together are the code.
 * shortcut: one word list for every language, use a real grammar when agents stream code.
 */
export function highlight(code: string, language: string | null): { kind: TokenKind; text: string }[] {
  if (!language) return [{ kind: 'plain', text: code }];
  const tokens: { kind: TokenKind; text: string }[] = [];
  let end = 0;
  for (const match of code.matchAll(HASH_COMMENTS.has(language) ? HASH_TOKENS : SLASH_TOKENS)) {
    const [text, comment, string, number] = match;
    const kind = comment ? 'comment' : string ? 'string' : number ? 'number' : 'keyword';
    if (kind === 'keyword' && !KEYWORDS.has(text)) continue;
    if (match.index > end) tokens.push({ kind: 'plain', text: code.slice(end, match.index) });
    tokens.push({ kind, text });
    end = match.index + text.length;
  }
  if (end < code.length) tokens.push({ kind: 'plain', text: code.slice(end) });
  return tokens;
}
