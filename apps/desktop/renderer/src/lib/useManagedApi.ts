import type {
  ApiKeyEntry,
  PoolProviderId,
  FuseManagedApi,
  ImportKeysInput,
  ImportKeysResult,
  KeyHealthCheckResult,
  TokenUsageSummary,
} from '@fuse/shared';
import { useCallback, useEffect, useState } from 'react';
import { formatIpcError } from './format.ts';

/** A run changes its key with every request. The totals are read again at most this often. */
const USAGE_REFRESH_MS = 500;
const HOUR_MS = 3_600_000;

export type ManagedApiPool = ReturnType<typeof useManagedApi>;

/** An IPC error with only its own message, for the component that asked. */
async function readable<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (reason: unknown) {
    throw new Error(formatIpcError(reason));
  }
}

/** The key pool and its token usage. Holds masked keys only: a secret goes out with `importKeys` and is not kept. */
export function useManagedApi(api: FuseManagedApi) {
  /** Null until the first answer. */
  const [keys, setKeys] = useState<ApiKeyEntry[] | null>(null);
  const [usage, setUsage] = useState<TokenUsageSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [check, setCheck] = useState<{ provider: PoolProviderId; done: number; total: number } | null>(null);
  const [results, setResults] = useState<ReadonlyMap<string, KeyHealthCheckResult>>(new Map());

  const reload = useCallback(async () => {
    try {
      const [list, summary] = await Promise.all([api.listKeys(), api.getUsageSummary()]);
      setKeys(list);
      setUsage(summary);
      setLoadError(null);
    } catch (reason: unknown) {
      setLoadError(formatIpcError(reason));
    }
  }, [api]);

  useEffect(() => {
    void reload();
    let timer = 0;
    const refreshUsage = () => {
      timer = 0;
      api.getUsageSummary().then(setUsage, () => {
        // The next key update tries again.
      });
    };
    const unsubscribe = api.onKeyUpdate(({ key, check: result }) => {
      setKeys((prev) => prev && prev.map((known) => (known.id === key.id ? key : known)));
      if (result) {
        setResults((prev) => new Map(prev).set(result.keyId, result));
        setCheck((prev) => prev && { ...prev, done: prev.done + 1 });
      }
      timer ||= window.setTimeout(refreshUsage, USAGE_REFRESH_MS);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [api, reload]);

  // A resting key comes back by itself, and nothing announces it.
  useEffect(() => {
    const ends = (keys ?? []).flatMap(({ cooldownUntil }) => (cooldownUntil === null ? [] : [cooldownUntil]));
    if (ends.length === 0) return;
    const wait = Math.min(Math.max(Math.min(...ends) - Date.now(), 0) + 100, HOUR_MS);
    const timer = window.setTimeout(() => void reload(), wait);
    return () => clearTimeout(timer);
  }, [keys, reload]);

  return {
    keys,
    usage,
    loadError,
    reload,
    check,
    results,
    async onImport(input: ImportKeysInput): Promise<ImportKeysResult> {
      const result = await readable(api.importKeys(input));
      setKeys(result.keys);
      return result;
    },
    async onVerify(provider: PoolProviderId): Promise<void> {
      const total = (keys ?? []).filter((key) => key.provider === provider && key.status !== 'disabled').length;
      setCheck({ provider, done: 0, total });
      // A result from an earlier check would look like one from this check.
      setResults((prev) => new Map([...prev].filter(([, result]) => result.provider !== provider)));
      try {
        await readable(api.verifyPool(provider));
      } finally {
        setCheck(null);
      }
    },
    async onToggle(keyId: string, enabled: boolean): Promise<void> {
      const key = await readable(api.toggleKey(keyId, enabled));
      setKeys((prev) => prev && prev.map((known) => (known.id === keyId ? key : known)));
    },
    async onRemove(keyId: string): Promise<void> {
      setKeys(await readable(api.removeKey(keyId)));
    },
  };
}
