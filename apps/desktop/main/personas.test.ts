import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openStore } from './db/index.ts';
import { createPersonas } from './personas.ts';

test('a persona keeps its new name until the names are reset', async () => {
  const store = openStore(':memory:');
  const names = async () => (await createPersonas(store).list()).map(({ customName }) => customName);
  assert.deepEqual(await names(), ['Fuse Mentor', 'Fuse Agent', 'Fuse Bot']);

  const { rename, resetNames } = createPersonas(store);
  await rename({ id: 'agent', customName: '  Ada\n Lovelace ' });
  assert.deepEqual(await names(), ['Fuse Mentor', 'Ada Lovelace', 'Fuse Bot']);
  await assert.rejects(rename({ id: 'bot', customName: ' \n ' }), /cannot be empty/);
  await assert.rejects(rename({ id: 'bot', customName: 'x'.repeat(33) }), /longer than 32/);
  assert.deepEqual((await resetNames()).map(({ customName }) => customName), ['Fuse Mentor', 'Fuse Agent', 'Fuse Bot']);
  store.close();
});
