import { createManagedApiKeyPool, createManagedApiProvider } from '@fuse/agent-core';
import { POOL_PROVIDER_IDS, type FuseManagedInvokeApi, type KeyUpdate } from '@fuse/shared';
import type { ManagedApiStore } from './managed-api-store.ts';

const PLAN_MAX_OUTPUT_TOKENS = 4096;

export interface PlanRequest {
  missionId: string;
  prompt: string;
  signal: AbortSignal;
}

/** Connects the vault to the key pool and its provider. `send` tells the page about a changed key. */
export function createManagedApi(store: ManagedApiStore, send: (update: KeyUpdate) => void) {
  const pool = createManagedApiKeyPool({
    list: store.list,
    readSecret: store.readSecret,
    save(entry) {
      store.save(entry);
      send({ key: entry, check: null });
    },
  });
  const provider = createManagedApiProvider({ pool, readSecret: store.readSecret, onUsage: store.addUsage });
  let checking = false;

  const handlers: FuseManagedInvokeApi = {
    importKeys: async (input) => ({ ...store.importKeys(input), keys: pool.list() }),
    listKeys: async () => pool.list(),
    removeKey: async (keyId) => {
      store.remove(keyId);
      return pool.list();
    },
    toggleKey: async (keyId, enabled) => {
      store.setEnabled(keyId, enabled === true);
      return store.get(keyId);
    },
    verifyPool: async (providerId) => {
      if (providerId !== undefined && !POOL_PROVIDER_IDS.includes(providerId)) throw new Error('That provider does not exist.');
      if (checking) throw new Error('A check is running already.');
      checking = true;
      try {
        return await provider.verifyPool(providerId ?? null, (check) => {
          const key = pool.list().find(({ id }) => id === check.keyId);
          if (key) send({ key, check });
        });
      } finally {
        checking = false;
      }
    },
    getUsageSummary: async () => store.usageSummary(),
  };

  return {
    handlers,
    provider,

    /** The Director's plan for an order. Rejects when no model can write one. */
    async planOrder({ missionId, prompt, signal }: PlanRequest): Promise<string> {
      const { text } = await provider.complete({
        role: 'director',
        missionId,
        messages: [{ role: 'user', content: prompt }],
        maxOutputTokens: PLAN_MAX_OUTPUT_TOKENS,
        signal,
        onRoute() {},
        onText() {},
      });
      return text;
    },
  };
}
