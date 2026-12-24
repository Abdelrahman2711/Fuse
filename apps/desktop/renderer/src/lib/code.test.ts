import assert from 'node:assert/strict';
import { test } from 'node:test';
import { highlight, splitNote } from './code.ts';

test('a note splits into text and fenced code', () => {
  assert.deepEqual(splitNote('Before\n\n```ts src/a.ts\nlet a = 1;\n\nlet b;\n```\nAfter'), [
    { kind: 'text', text: 'Before' },
    { kind: 'code', language: 'ts', path: 'src/a.ts', code: 'let a = 1;\n\nlet b;' },
    { kind: 'text', text: 'After' },
  ]);
  assert.deepEqual(splitNote('No code, only `ticks` and ``` inside a line'), [
    { kind: 'text', text: 'No code, only `ticks` and ``` inside a line' },
  ]);
  assert.deepEqual(splitNote('```\nnever closed'), [
    { kind: 'code', language: null, path: null, code: 'never closed' },
  ]);
  assert.equal(splitNote('```a\n1\n```\n```b\n2\n```').length, 2);
});

test('highlighting never changes the code', () => {
  const samples: [string, string | null][] = [
    ['const a = "return 1"; // const\n/* let */ foo(0x1f, `t${1}`)', 'ts'],
    ["def f(x):\n  # don't\n  return x // 2", 'python'],
    ['/* never closed', 'ts'],
    ["it's `odd", 'ts'],
    ['plain text', null],
    ['', 'ts'],
  ];
  for (const [code, language] of samples) {
    assert.equal(highlight(code, language).map((token) => token.text).join(''), code);
  }
});

test('words inside strings and comments are not keywords', () => {
  const tokens = highlight('const a = "return 1"; // const', 'ts').filter((t) => t.kind !== 'plain');
  assert.deepEqual(tokens, [
    { kind: 'keyword', text: 'const' },
    { kind: 'string', text: '"return 1"' },
    { kind: 'comment', text: '// const' },
  ]);
});

test('a note of the maximum length is parsed in a moment', () => {
  const worst = ['```\n'.repeat(5000), '`'.repeat(19_999), '"\\'.repeat(9_999), '/*'.repeat(9_999)];
  const start = performance.now();
  for (const text of worst) {
    splitNote(text);
    highlight(text, 'ts');
  }
  // Alone it takes about 0.4 s. A pattern that backtracks takes minutes, so a busy PC cannot fail this.
  assert.ok(performance.now() - start < 5000);
});
