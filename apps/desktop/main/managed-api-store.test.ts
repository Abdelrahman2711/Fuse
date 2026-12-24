import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import type { PoolProviderId, FuseAgentRole } from '@fuse/shared';
import type { Cipher } from './auth.ts';
import { openStore } from './db/index.ts';
import { createManagedApiStore } from './managed-api-store.ts';
import { addMission } from './testing.ts';

/** Not a real cipher, but the stored bytes no longer contain the text. */
const cipher: Cipher = {
  encrypt: (text) => Buffer.from(Buffer.from(text).map((byte) => byte ^ 0x5a)),
  decrypt: (data) => Buffer.from(data.map((byte) => byte ^ 0x5a)).toString(),
};
const nvidia = (end: string) => `nvapi-${'x'.repeat(30)}${end}`;
const ACCOUNT = '0123456789abcdef0123456789abcdef';

function setup(t: TestContext, use: Cipher | null = cipher) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const vault = createManagedApiStore(store.db, use);
  const add = (provider: PoolProviderId, rawKeys: string[], accountId: string | null = null) =>
    vault.importKeys({ provider, rawKeys, accountId });
  return { store, vault, add };
}

test('keys are stored encrypted, masked for the page, and each one only once', (t) => {
  const { store, vault, add } = setup(t);
  const first = add('nvidia', [nvidia('a4f2'), ` ${nvidia('b001')} `, nvidia('a4f2'), '', 'nvapi-two words in one line', 'gsk_a_groq_key_in_the_wrong_tab']);
  assert.deepEqual([first.added, first.duplicates, first.rejected], [2, 1, 2]);
  const second = add('nvidia', [nvidia('a4f2'), nvidia('c002')]);
  assert.deepEqual([second.added, second.duplicates, second.rejected], [1, 1, 0]);
  assert.deepEqual(second.keys.map(({ label, maskedKey, status }) => [label, maskedKey, status]), [
    ['Key 1', 'nvapi-...a4f2', 'active'],
    ['Key 2', 'nvapi-...b001', 'active'],
    ['Key 3', 'nvapi-...c002', 'active'],
  ]);
  assert.equal(vault.readSecret(second.keys[0]?.id ?? ''), nvidia('a4f2'));

  const everything = JSON.stringify([second, store.db.prepare('SELECT * FROM managed_api_keys').all()], (_name, value) =>
    value instanceof Uint8Array ? Buffer.from(value).toString('latin1') : value,
  );
  assert.ok(!everything.includes('xxxxxxxx'), 'neither the page nor SQLite gets the key in plain text');
});

test('a Cloudflare key needs its account, and may be added once per account', (t) => {
  const { add } = setup(t);
  const key = 'c'.repeat(40);
  assert.throws(() => add('cloudflare', [key]), /account ID/);
  assert.throws(() => add('cloudflare', [key], '../../evil'), /account ID/);
  assert.equal(add('cloudflare', [key], ACCOUNT).keys[0]?.accountId, ACCOUNT);
  assert.equal(add('cloudflare', [key], ACCOUNT.toUpperCase()).duplicates, 1);
  assert.equal(add('cloudflare', [key], ACCOUNT.replace('0', 'f')).added, 1);
});

test('without encryption nothing is stored, and a key from another PC says so without its text', (t) => {
  const { store, vault, add } = setup(t, null);
  assert.throws(() => add('nvidia', [nvidia('a4f2')]), /cannot encrypt/);
  assert.deepEqual(vault.list(), []);

  const [key] = createManagedApiStore(store.db, cipher).importKeys({ provider: 'nvidia', rawKeys: [nvidia('a4f2')], accountId: null }).keys;
  assert.throws(() => vault.readSecret(key?.id ?? ''), /Key 1 cannot be decrypted/);
});

test('only a key that can be used counts as active', (t) => {
  const { store, vault, add } = setup(t);
  assert.equal(store.hasActiveKey(), false);
  const [key] = add('groq', [`gsk_${'y'.repeat(40)}`]).keys;
  assert.ok(key);
  assert.equal(store.hasActiveKey(), true);
  for (const status of ['exhausted', 'invalid'] as const) {
    vault.save({ ...key, status });
    assert.equal(store.hasActiveKey(), false, status);
  }
  vault.save({ ...key, status: 'cooldown', cooldownUntil: Date.now() + 60_000 });
  assert.equal(store.hasActiveKey(), false);
  vault.setEnabled(key.id, true);
  assert.equal(vault.get(key.id).status, 'cooldown', 'switching on a key that is on does not end its cooldown');
  vault.save({ ...key, status: 'cooldown', cooldownUntil: Date.now() - 1 });
  assert.equal(store.hasActiveKey(), true);
  vault.setEnabled(key.id, false);
  assert.deepEqual([vault.get(key.id).status, store.hasActiveKey()], ['disabled', false]);
  vault.setEnabled(key.id, true);
  assert.equal(store.hasActiveKey(), true);
  vault.remove(key.id);
  vault.save(key);
  assert.deepEqual(vault.list(), [], 'a late save does not bring a removed key back');
  assert.throws(() => vault.remove(key.id), /does not exist/);
});

test('usage is summed for this session and for today, and outlives its mission', (t) => {
  const { store, vault } = setup(t);
  store.addWorkspace('/w');
  const { id } = addMission(store, '/w');
  const now = Date.now();
  const use = (provider: PoolProviderId, role: FuseAgentRole, inputTokens: number, outputTokens: number, createdAt: number) =>
    vault.addUsage({ keyId: 'k', missionId: id, role, provider, model: 'm', inputTokens, outputTokens, estimated: false, createdAt });
  use('nvidia', 'builder', 100, 20, now + 1000);
  use('groq', 'mentor', 7, 3, now + 1000);
  use('nvidia', 'builder', 1, 1, new Date(now).setHours(0, 0, 0, 0));
  use('nvidia', 'builder', 5000, 5000, now - 2 * 86_400_000);
  const summary = {
    sessionInputTokens: 107,
    sessionOutputTokens: 23,
    dailyTotalTokens: 132,
    byProvider: { nvidia: 122, groq: 10, mistral: 0, cloudflare: 0 },
    byRole: { mentor: 10, director: 0, builder: 122, verifier: 0, ship: 0 },
    remainingBalance: null,
  };
  assert.deepEqual(vault.usageSummary(), summary);
  store.deleteMission(id);
  use('mistral', 'ship', 0, 0, now);
  assert.deepEqual(vault.usageSummary(), summary);
});
