import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createKeyPool, type KeyRotationStrategy, type ManagedApiConfig } from '../providers/managed-api-provider.ts';

const config = (strategy: KeyRotationStrategy, ids = ['a', 'b', 'c']): ManagedApiConfig => ({
  strategy,
  keys: ids.map((id) => ({ id, provider: 'anthropic', secretRef: `vault/${id}` })),
  defaultCooldownMs: 60_000,
});

const spend = (keyId: string, tokens: number) => ({ keyId, modelId: 'm', inputTokens: tokens, outputTokens: 1 });

test('round-robin takes the keys in turn and skips one that rests', () => {
  const pool = createKeyPool(config('round-robin'));
  const take = () => pool.acquire(0)?.id;
  assert.deepEqual([take(), take(), take(), take()], ['a', 'b', 'c', 'a']);
  pool.reportFailure('b', { kind: 'rate-limited', retryAfterMs: null }, 0);
  assert.deepEqual([take(), take(), take()], ['c', 'a', 'c']);
});

test('least-used takes the key with the fewest tokens', () => {
  const pool = createKeyPool(config('least-used'));
  pool.recordUsage(spend('a', 500));
  pool.recordUsage(spend('b', 20));
  pool.recordUsage(spend('c', 90));
  assert.equal(pool.acquire(0)?.id, 'b');
});

test('failover stays on the first key, moves on after a 429, and returns after the wait', () => {
  const pool = createKeyPool(config('failover'));
  assert.deepEqual([pool.acquire(0)?.id, pool.acquire(0)?.id], ['a', 'a']);
  pool.reportFailure('a', { kind: 'rate-limited', retryAfterMs: 5_000 }, 1_000);
  assert.equal(pool.acquire(5_999)?.id, 'b');
  assert.equal(pool.acquire(6_000)?.id, 'a');
  // Without Retry-After the default applies, and a shorter wait never cuts a longer one.
  pool.reportFailure('a', { kind: 'rate-limited', retryAfterMs: null }, 6_000);
  pool.reportFailure('a', { kind: 'rate-limited', retryAfterMs: 1 }, 6_000);
  assert.equal(pool.acquire(65_999)?.id, 'b');
  assert.equal(pool.acquire(66_000)?.id, 'a');
});

test('an exhausted key stays out until it is reset, and an empty pool answers null', () => {
  const pool = createKeyPool(config('failover', ['a']));
  pool.reportFailure('a', { kind: 'quota-exhausted' }, 0);
  assert.equal(pool.acquire(Number.MAX_SAFE_INTEGER), null);
  pool.reset('a');
  assert.equal(pool.acquire(0)?.id, 'a');
  assert.equal(createKeyPool(config('round-robin', [])).acquire(0), null);
});

test('usage adds up for each key', () => {
  const pool = createKeyPool(config('round-robin', ['a', 'b']));
  pool.recordUsage(spend('a', 10));
  pool.recordUsage(spend('a', 5));
  assert.deepEqual(pool.usage(), [
    { keyId: 'a', requests: 2, inputTokens: 15, outputTokens: 2 },
    { keyId: 'b', requests: 0, inputTokens: 0, outputTokens: 0 },
  ]);
});

test('a wrong id throws, and callers cannot change the pool from outside', () => {
  const source = config('failover', ['a']);
  const pool = createKeyPool(source);
  assert.throws(() => pool.recordUsage(spend('x', 1)), /no key with the id "x"/);
  assert.throws(() => pool.reportFailure('x', { kind: 'quota-exhausted' }, 0), /no key with the id "x"/);
  assert.throws(() => createKeyPool(config('failover', ['a', 'a'])), /same id/);
  const taken = pool.acquire(0);
  if (taken) taken.secretRef = 'changed';
  assert.equal(pool.acquire(0)?.secretRef, 'vault/a');
  assert.deepEqual(source, config('failover', ['a']));
});
