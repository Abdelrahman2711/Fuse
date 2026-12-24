import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { parseKeys, resolvePath, splitPool, upload } from '../../../scripts/upload-keys-to-cloudflare.mjs';
import { loadKeys } from '../src/key-pool.ts';

const FILE = [
  '# my keys',
  '[NVIDIA]',
  'secret-nvidia-1',
  '  secret-nvidia-2  # the second account',
  'secret-nvidia-1',
  '',
  '[Gonka Broker]',
  'secret-gonka-1',
  '[qwen3p5-9]',
  'secret-clod-1',
  'not a key',
  '[ Cloudflare ]',
  'account_id = "acc-1"',
  'secret-cloudflare-1',
].join('\r\n');

test('reads sections in any case, aliases, comments, and duplicates', () => {
  const { keys, accountId, skipped } = parseKeys(FILE);
  assert.deepEqual(keys, {
    nvidia: ['secret-nvidia-1', 'secret-nvidia-2'],
    groq: [],
    mistral: [],
    gonka: ['secret-gonka-1'],
    cloudflare: ['secret-cloudflare-1'],
    clod: ['secret-clod-1'],
    inpherio: [],
  });
  assert.equal(accountId, 'acc-1');
  assert.deepEqual(skipped, [11]);
});

test('stops at what it cannot place, without repeating the line', () => {
  assert.throws(() => parseKeys('[openai]\nsecret-openai-1'), /Line 1: there is no provider \[openai\]/);
  assert.throws(() => parseKeys('secret-lost-key'), (error) => /Line 1 comes before/.test(error.message) && !error.message.includes('secret'));
  assert.throws(() => parseKeys('[cloudflare]\nsecret-cloudflare-1'), /account_id/);
});

test('splits a long list into secrets that the proxy puts together again', () => {
  const many = (name) => Array.from({ length: 60 }, (_, index) => `secret-${name}-${String(index).padStart(60, '0')}`);
  const pool = { keys: { ...parseKeys('').keys, nvidia: many('nvidia'), cloudflare: many('cloudflare') }, accountId: 'acc-1' };
  const parts = splitPool(pool);
  assert.ok(parts.length > 1);
  for (const part of parts) assert.ok(Buffer.byteLength(part) <= 5000);
  const loaded = loadKeys(parts.map((json, index) => [`FUSE_KEY_POOL_JSON_${index}`, json]), assert.fail);
  assert.deepEqual(loaded.nvidia.map(({ secret }) => secret), pool.keys.nvidia);
  assert.deepEqual(loaded.cloudflare.map(({ secret }) => secret), pool.keys.cloudflare);
  assert.ok(loaded.cloudflare.every(({ accountId }) => accountId === 'acc-1'));
});

test('keys go to stdin only, and parts of an older upload go away', () => {
  const commands = [];
  const printed = [];
  upload(FILE, {
    print: (line) => printed.push(line),
    run(args, input) {
      commands.push({ command: args.join(' '), input });
      return 'wrangler\n[{"name":"FUSE_KEY_POOL_JSON"},{"name":"FUSE_KEY_POOL_JSON_2"},{"name":"OTHER"}]\n';
    },
  });
  assert.deepEqual(commands.map(({ command }) => command), ['secret put FUSE_KEY_POOL_JSON', 'secret list --format json', 'secret delete FUSE_KEY_POOL_JSON_2']);
  assert.equal(JSON.parse(commands[0].input).nvidia.length, 2);
  assert.doesNotMatch([...printed, ...commands.map(({ command }) => command)].join('\n'), /secret-|acc-1/);
  assert.match(printed.join('\n'), /nvidia +2\ngroq +0/);
  assert.throws(() => upload('[groq]\n', { run: assert.fail, print() {} }), /no key/);
});

test('finds the file behind a pasted path', () => {
  assert.equal(resolvePath('"keys.txt"'), resolve('keys.txt'));
  assert.equal(resolvePath('~/Desktop/my keys.txt'), join(homedir(), 'Desktop/my keys.txt'));
  assert.equal(resolvePath('My\\ Keys.txt', false), resolve('My Keys.txt'));
});
