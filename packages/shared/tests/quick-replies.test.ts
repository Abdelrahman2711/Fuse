import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readQuickReplies } from '../src/fuse-network.ts';

test('quick replies are distinct, concise, single-line and limited to three', () => {
  assert.deepEqual(readQuickReplies([' Yes ', 'Yes', 3, 'a\nb', 'x'.repeat(65), 'No', 'Maybe', 'Later']),
    ['Yes', 'No', 'Maybe']);
});

test('missing or unusable replies leave the client fallback available', () => {
  for (const value of [undefined, null, [], 'Yes', [' ', 1]]) assert.equal(readQuickReplies(value), undefined);
});
