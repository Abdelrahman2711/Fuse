import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineName } from './engines.ts';

test('an engine is named after its program', () => {
  const named = (command: string) => engineName({ engine: 'mcp', command });
  assert.equal(named('claude'), 'Claude Code');
  assert.equal(named('"C:\\Program Files\\Claude\\claude.exe" --verbose'), 'Claude Code');
  assert.equal(named('codex exec -'), 'codex');
  assert.equal(named('/usr/local/bin/aider'), 'aider');
  assert.equal(named(''), 'Command-line agent');
  assert.equal(engineName({ engine: 'opencode' }), 'OpenCode');
});
