import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseUnifiedDiff } from './diff.ts';

test('parses a unified diff with skipped git headers and tracked line numbers', () => {
  const patch = [
    'diff --git a/src/a.ts b/src/a.ts',
    'index 1111111..2222222 100644',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -10,3 +10,4 @@ function greet() {',
    ' const a = 1;',
    '-const b = 2;',
    '+const b = 3;',
    '+const c = 4;',
    ' return a + b;',
    '',
  ].join('\n');

  assert.deepEqual(parseUnifiedDiff(patch), [
    { kind: 'hunk', text: '@@ -10,3 +10,4 @@ function greet() {', sign: '', oldLine: null, newLine: null },
    { kind: 'context', text: 'const a = 1;', sign: ' ', oldLine: 10, newLine: 10 },
    { kind: 'deletion', text: 'const b = 2;', sign: '-', oldLine: 11, newLine: null },
    { kind: 'addition', text: 'const b = 3;', sign: '+', oldLine: null, newLine: 11 },
    { kind: 'addition', text: 'const c = 4;', sign: '+', oldLine: null, newLine: 12 },
    { kind: 'context', text: 'return a + b;', sign: ' ', oldLine: 12, newLine: 13 },
  ]);
});

test('returns an empty list for empty or whitespace patches', () => {
  assert.deepEqual(parseUnifiedDiff(''), []);
  assert.deepEqual(parseUnifiedDiff('   \n  '), []);
});

test('handles no-newline markers and CRLF line endings', () => {
  const patch = '@@ -1,1 +1,1 @@\r\n-old\r\n+new\r\n\\ No newline at end of file\r\n';
  assert.deepEqual(parseUnifiedDiff(patch), [
    { kind: 'hunk', text: '@@ -1,1 +1,1 @@', sign: '', oldLine: null, newLine: null },
    { kind: 'deletion', text: 'old', sign: '-', oldLine: 1, newLine: null },
    { kind: 'addition', text: 'new', sign: '+', oldLine: null, newLine: 1 },
    { kind: 'meta', text: '\\ No newline at end of file', sign: '', oldLine: null, newLine: null },
  ]);
});
