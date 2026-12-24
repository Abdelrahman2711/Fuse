/**
 * - `round-robin`: each call gets the next key in the list.
 * - `least-used`: the key with the fewest recorded tokens.
 * - `failover`: the first key in the list until it fails, then the next one.
 */
export type KeyRotationStrategy = 'round-robin' | 'least-used' | 'failover';

export interface ApiKeyEntry {
  id: string;
  provider: string;
  /** Where the key is stored. Never the key itself. */
  secretRef: string;
}

export interface TokenUsageRecord {
  keyId: string;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
}

export interface ManagedApiConfig {
  strategy: KeyRotationStrategy;
  keys: ApiKeyEntry[];
  /** How long a key rests after an HTTP 429 that has no `Retry-After` header. */
  defaultCooldownMs: number;
}

/**
 * - `rate-limited`: HTTP 429. The key rests, then comes back by itself.
 * - `quota-exhausted`: the account has nothing left. The key stays out until `reset`.
 */
export type KeyFailure = { kind: 'rate-limited'; retryAfterMs: number | null } | { kind: 'quota-exhausted' };

export interface KeyUsage {
  keyId: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
}

/** `now` is in epoch milliseconds. An unknown key id throws. */
export interface KeyPoolProvider {
  /** The key for the next request, or null when every key is resting or exhausted. */
  acquire(now: number): ApiKeyEntry | null;
  recordUsage(record: TokenUsageRecord): void;
  /** Takes the key out of rotation. Call `acquire` again to fail over. */
  reportFailure(keyId: string, failure: KeyFailure, now: number): void;
  /** Puts a key back, for example after its quota was renewed. */
  reset(keyId: string): void;
  usage(): KeyUsage[];
}

interface PooledKey {
  entry: ApiKeyEntry;
  exhausted: boolean;
  restsUntil: number;
  usage: KeyUsage;
}

/** Bookkeeping only: it holds no key, sends no request, and forgets everything when Fuse closes. */
export function createKeyPool(config: ManagedApiConfig): KeyPoolProvider {
  const pool = config.keys.map(
    (entry): PooledKey => ({
      entry: { ...entry },
      exhausted: false,
      restsUntil: 0,
      usage: { keyId: entry.id, requests: 0, inputTokens: 0, outputTokens: 0 },
    }),
  );
  if (new Set(pool.map((key) => key.entry.id)).size < pool.length) throw new Error('Two keys in the pool have the same id.');
  let next = 0;

  function find(keyId: string): PooledKey {
    const key = pool.find((candidate) => candidate.entry.id === keyId);
    if (!key) throw new Error(`The key pool has no key with the id "${keyId}".`);
    return key;
  }

  function choose(usable: PooledKey[]): PooledKey | undefined {
    if (config.strategy === 'failover') return usable[0];
    if (config.strategy === 'round-robin') return usable.find((key) => pool.indexOf(key) >= next) ?? usable[0];
    const tokens = (key: PooledKey) => key.usage.inputTokens + key.usage.outputTokens;
    return usable.toSorted((a, b) => tokens(a) - tokens(b))[0];
  }

  return {
    acquire(now) {
      const key = choose(pool.filter((candidate) => !candidate.exhausted && candidate.restsUntil <= now));
      if (!key) return null;
      next = pool.indexOf(key) + 1;
      return { ...key.entry };
    },
    recordUsage(record) {
      const { usage } = find(record.keyId);
      usage.requests += 1;
      usage.inputTokens += record.inputTokens;
      usage.outputTokens += record.outputTokens;
    },
    reportFailure(keyId, failure, now) {
      const key = find(keyId);
      if (failure.kind === 'quota-exhausted') key.exhausted = true;
      else key.restsUntil = Math.max(key.restsUntil, now + (failure.retryAfterMs ?? config.defaultCooldownMs));
    },
    reset(keyId) {
      const key = find(keyId);
      key.exhausted = false;
      key.restsUntil = 0;
    },
    usage: () => pool.map((key) => ({ ...key.usage })),
  };
}
