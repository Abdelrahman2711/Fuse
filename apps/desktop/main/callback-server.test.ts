import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import type { AuthCallback } from '@fuse/shared';
import { createCallbackServer } from './callback-server.ts';

async function setUp(timeoutMs?: number) {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  const origin = `http://127.0.0.1:${port}`;
  const returned: AuthCallback[] = [];
  let timeouts = 0;
  const server = createCallbackServer({
    onReturn: (callback) => returned.push(callback),
    onTimeout: () => (timeouts += 1),
    address: `${origin}/auth/callback`,
    timeoutMs,
  });
  return { server, port, origin, returned, timeouts: () => timeouts };
}

const isClosed = (origin: string) => assert.rejects(fetch(origin), 'the server still answers');

test('the callback server hands over one result, answers the browser, and closes', async () => {
  const { server, origin, returned } = await setUp();
  await server.start();
  assert.equal((await fetch(`${origin}/favicon.ico`)).status, 404);
  assert.equal((await fetch(`${origin}/auth/callback?code=x`, { method: 'POST' })).status, 404);
  assert.deepEqual(returned, []);

  const page = await fetch(`${origin}/auth/callback?code=abc`);
  assert.match(await page.text(), /Signed in to Fuse — you can close this tab\./);
  assert.deepEqual(returned, [{ code: 'abc' }]);
  await isClosed(origin);

  // The next sign-in starts over, and what the request says never reaches the page.
  await server.start();
  const failed = await fetch(`${origin}/auth/callback?error=server_error&error_description=<script>x</script>`);
  const text = await failed.text();
  assert.match(text, /Sign-in did not finish/);
  assert.doesNotMatch(text, /<script>/);
  assert.deepEqual(returned[1], { error: '<script>x</script>' });
  await isClosed(origin);
});

test('a second sign-in shares the server, and it closes when nobody comes back', async () => {
  const { server, origin, returned, timeouts } = await setUp(400);
  await Promise.all([server.start(), server.start()]);
  assert.equal((await fetch(origin)).status, 404);
  await new Promise((resolve) => setTimeout(resolve, 700));
  await isClosed(origin);
  assert.deepEqual([returned.length, timeouts()], [0, 1]);
});

test('a port in use is reported, and the next try works', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { server, port, origin, returned } = await setUp();
  const other = createServer().listen(port, '127.0.0.1');
  await once(other, 'listening');
  await assert.rejects(server.start(), new RegExp(`Port ${port} is not free`));
  other.close();
  await once(other, 'close');
  await server.start();
  await fetch(`${origin}/auth/callback?code=abc`);
  assert.equal(returned.length, 1);
});
