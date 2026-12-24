import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ApiKeyEntry, ApiKeyStatus } from '@fuse/shared';
import { engineName, listMentorEngines } from './engines.ts';

test('an engine is named after its program', () => {
  const named = (command: string) => engineName({ engine: 'mcp', command });
  assert.equal(named('claude'), 'Claude Code');
  assert.equal(named('"C:\\Program Files\\Claude\\claude.exe" --verbose'), 'Claude Code');
  assert.equal(named('codex exec -'), 'codex');
  assert.equal(named('/usr/local/bin/aider'), 'aider');
  assert.equal(named(''), 'Command-line agent');
  assert.equal(engineName({ engine: 'opencode' }), 'OpenCode');
});

test('the managed API can write the mentor side only with an active key', () => {
  const key = (status: ApiKeyStatus): ApiKeyEntry => ({
    id: status,
    provider: 'groq',
    label: 'Key 1',
    maskedKey: 'gsk_...a4f2',
    accountId: null,
    status,
    cooldownUntil: null,
    lastErrorCode: null,
    requestsToday: 0,
    tokensUsedToday: 0,
    lastUsedAt: null,
  });
  const blocker = (keys: ApiKeyEntry[] | null) =>
    listMentorEngines([], null, keys).find(({ engine }) => engine === 'managed-api')?.blocker;
  assert.equal(blocker(null), 'Not checked yet');
  assert.equal(blocker([]), 'No active key. Add one in Settings');
  assert.equal(blocker([key('invalid'), key('cooldown'), key('disabled')]), 'No active key. Add one in Settings');
  assert.equal(blocker([key('invalid'), key('active')]), null);
});
