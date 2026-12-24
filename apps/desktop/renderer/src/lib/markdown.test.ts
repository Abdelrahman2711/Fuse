import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseInline, parseMarkdown } from './markdown.ts';

test('an answer is split into headings, text, lists, tables, and code', () => {
  assert.deepEqual(
    parseMarkdown(
      '## Goal ##\nFirst line\nsecond line\n\n- one\n  more\n  - nested\n2. two\n   ```ts src/a.ts\n   const a = 1;\n     indented\n   ```\n---\n| a | b |\n|---|---|\n| 1 | 2 |',
    ),
    [
      { kind: 'heading', text: 'Goal' },
      { kind: 'paragraph', text: 'First line\nsecond line' },
      { kind: 'item', depth: 0, marker: '•', text: 'one\nmore' },
      { kind: 'item', depth: 1, marker: '•', text: 'nested' },
      { kind: 'item', depth: 0, marker: '2.', text: 'two' },
      { kind: 'code', language: 'ts', path: 'src/a.ts', code: 'const a = 1;\n  indented' },
      { kind: 'rule' },
      { kind: 'table', text: '| a | b |\n|---|---|\n| 1 | 2 |' },
    ],
  );
});

test('a code block that is still arriving is already code', () => {
  assert.deepEqual(parseMarkdown('Text\n```sh\nnpm te'), [
    { kind: 'paragraph', text: 'Text' },
    { kind: 'code', language: 'sh', path: null, code: 'npm te' },
  ]);
});

test('a file that a model writes is code, also while it arrives', () => {
  assert.deepEqual(
    parseMarkdown(
      'Two files.\n<file path="src/a.ts">\n# not a heading\n\n  b();\n</file>\n\n<file path="b.css">\n```css\na {}\n```\n</file>\nDone.\n<file path="Makefile">\nall:',
    ),
    [
      { kind: 'paragraph', text: 'Two files.' },
      { kind: 'code', language: 'ts', path: 'src/a.ts', code: '# not a heading\n\n  b();' },
      { kind: 'code', language: 'css', path: 'b.css', code: 'a {}' },
      { kind: 'paragraph', text: 'Done.' },
      { kind: 'code', language: null, path: 'Makefile', code: 'all:' },
    ],
  );
});

test('bold, code, and links are read inside a line', () => {
  assert.deepEqual(parseInline('Use **the `store`** and `a*b` in [App.tsx](src/App.tsx), 2 ** 3'), [
    { kind: 'text', text: 'Use ' },
    { kind: 'strong', text: 'the store' },
    { kind: 'text', text: ' and ' },
    { kind: 'code', text: 'a*b' },
    { kind: 'text', text: ' in App.tsx, 2 ** 3' },
  ]);
});

test('escaped marks lose their backslash, and a Windows path keeps its own', () => {
  assert.deepEqual(parseInline('\\# Not a heading \\<b> in C:\\Users\\me'), [
    { kind: 'text', text: '# Not a heading <b> in C:\\Users\\me' },
  ]);
});
