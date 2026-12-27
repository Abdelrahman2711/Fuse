import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createSecretStore, isSignInAddress, readAuthCallback, systemCipher } from './auth.ts';

test('only /auth/callback is a sign-in result', () => {
  assert.deepEqual(readAuthCallback('/auth/callback?code=abc-123'), { code: 'abc-123' });
  assert.deepEqual(readAuthCallback('/auth/callback?error=access_denied&error_description=The+user+denied'), {
    error: 'Sign-in was cancelled in the browser.',
  });
  assert.deepEqual(readAuthCallback('/auth/callback?error=server_error&error_description=Unable+to+exchange'), {
    error: 'Unable to exchange',
  });
  assert.deepEqual(readAuthCallback('/auth/callback'), { error: 'The browser sent no sign-in code.' });
  for (const other of ['/', '//', '/favicon.ico', '/auth/other?code=1', '/auth/callback/x?code=1', '/?code=1']) {
    assert.equal(readAuthCallback(other), null);
  }
});

test('the page can open its own Supabase sign-in and nothing else', () => {
  const project = 'https://abc.supabase.co';
  assert.equal(isSignInAddress(`${project}/auth/v1/authorize?provider=github`, project), true);
  assert.equal(isSignInAddress(`${project}/auth/v1/authorize?provider=github`, `${project}/`), true);
  for (const address of [
    'https://abc.supabase.co.evil.com/auth/v1/authorize',
    'http://abc.supabase.co/auth/v1/authorize',
    `${project}/auth/v1/../../other`,
    'file:///C:/Windows/System32/calc.exe',
    'nonsense',
    null,
  ]) {
    assert.equal(isSignInAddress(address, project), false);
  }
  assert.equal(isSignInAddress(`${project}/auth/v1/authorize`, ''), false);
});

test('the session survives a restart encrypted, and an unreadable file means signed out', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fuse-auth-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  t.mock.method(console, 'warn', () => {});
  const path = join(dir, 'session.bin');
  const cipher = {
    encrypt: (text: string) => Buffer.from(text).map((byte) => byte ^ 7) as Buffer,
    decrypt: (data: Buffer) => Buffer.from(data.map((byte) => byte ^ 7)).toString(),
  };
  const store = createSecretStore(path, cipher);
  store.set('session', 'token');
  store.set('verifier', 'v');
  store.remove('verifier');
  assert.equal(readFileSync(path, 'utf8').includes('token'), false);
  const reopened = createSecretStore(path, cipher);
  assert.deepEqual([reopened.get('session'), reopened.get('verifier')], ['token', null]);

  writeFileSync(path, 'broken');
  assert.equal(createSecretStore(path, cipher).get('session'), null);

  const memoryOnly = createSecretStore(join(dir, 'none.bin'), null);
  memoryOnly.set('session', 'token');
  assert.equal(memoryOnly.get('session'), 'token');
  assert.equal(createSecretStore(join(dir, 'none.bin'), null).get('session'), null);
});

for (const available of [true, false]) {
  test(`session storage uses only the async availability check (available=${available})`, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'fuse-cipher-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, 'session.bin');
    const storage = {
      isAsyncEncryptionAvailable: t.mock.fn(async () => available),
      isEncryptionAvailable: t.mock.fn(() => assert.fail('Deprecated availability check')),
      encryptString: t.mock.fn((text: string) => Buffer.from(text).reverse()),
      decryptString: t.mock.fn((data: Buffer) => Buffer.from(data).reverse().toString()),
    };
    const cipher = await systemCipher(storage);
    assert.equal(storage.isAsyncEncryptionAvailable.mock.callCount(), 1);
    assert.equal(storage.isEncryptionAvailable.mock.callCount(), 0);
    if (available) {
      assert.ok(cipher);
      const legacy = createSecretStore(path, { encrypt: storage.encryptString, decrypt: storage.decryptString });
      legacy.set('session', 'existing');
      const store = createSecretStore(path, cipher);
      assert.equal(store.get('session'), 'existing');
      store.set('session', 'replacement');
      assert.equal(readFileSync(path).includes('replacement'), false);
      assert.equal(createSecretStore(path, cipher).get('session'), 'replacement');
    } else {
      assert.equal(cipher, null);
      const store = createSecretStore(path, cipher);
      store.set('session', 'temporary');
      assert.equal(store.get('session'), 'temporary');
      assert.equal(createSecretStore(path, cipher).get('session'), null);
      assert.deepEqual(readdirSync(dir), []);
      assert.equal(storage.encryptString.mock.callCount(), 0);
      assert.equal(storage.decryptString.mock.callCount(), 0);
    }
  });
}
