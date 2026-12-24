import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  POOL_PROVIDER_IDS,
  type ApiKeyEntry,
  type PoolProviderId,
  FUSE_AGENT_ROLES,
  type FuseAgentRole,
  type ImportKeysInput,
  type ImportKeysResult,
  type TokenUsageRecord,
  type TokenUsageSummary,
} from '@fuse/shared';
import type { Cipher } from './auth.ts';

const IMPORT_MAX_KEYS = 1000;
/** Printable characters without a space, as an HTTP header needs them. */
const KEY_FORMAT = /^[\x21-\x7e]{16,512}$/;
/** Keys that say whose they are. A key of one provider must never be sent to another. */
const KEY_PREFIXES: Partial<Record<PoolProviderId, string>> = { nvidia: 'nvapi-', groq: 'gsk_' };
const ACCOUNT_ID_FORMAT = /^[0-9a-f]{32}$/i;

const KEY_COLUMNS = `id, provider, label, masked_key AS maskedKey, account_id AS accountId, status,
  cooldown_until AS cooldownUntil, last_error_code AS lastErrorCode, requests_today AS requestsToday,
  tokens_used_today AS tokensUsedToday, last_used_at AS lastUsedAt`;

const startOfToday = (): number => new Date().setHours(0, 0, 0, 0);

const totals = <Id extends string>(ids: readonly Id[], rows: { id: Id; tokens: number }[]) =>
  Object.fromEntries(
    ids.map((id) => [id, rows.filter((row) => row.id === id).reduce((sum, { tokens }) => sum + tokens, 0)]),
  ) as Record<Id, number>;

function readAccountId({ provider, accountId }: ImportKeysInput): string | null {
  if (provider !== 'cloudflare') return null;
  const id = typeof accountId === 'string' ? accountId.trim() : '';
  if (!ACCOUNT_ID_FORMAT.test(id)) throw new Error('A Cloudflare account ID has 32 characters, 0 to 9 and a to f.');
  return id.toLowerCase();
}

/**
 * The key vault and the usage ledger. SQLite holds a key only as the operating system encrypted it, next to a
 * hash that finds duplicates. Only `readSecret` returns one, and it must not leave the main process.
 */
export function createManagedApiStore(db: DatabaseSync, cipher: Cipher | null) {
  const sessionStartedAt = Date.now();

  const list = (): ApiKeyEntry[] =>
    db.prepare(`SELECT ${KEY_COLUMNS} FROM managed_api_keys ORDER BY created_at, rowid`).all() as unknown as ApiKeyEntry[];

  function get(keyId: string): ApiKeyEntry {
    const row = db.prepare(`SELECT ${KEY_COLUMNS} FROM managed_api_keys WHERE id = ?`).get(keyId);
    if (!row) throw new Error('That key does not exist.');
    return row as unknown as ApiKeyEntry;
  }

  return {
    list,
    get,

    /** Does nothing when the key was removed meanwhile. */
    save({ id, status, cooldownUntil, lastErrorCode, requestsToday, tokensUsedToday, lastUsedAt }: ApiKeyEntry): void {
      db.prepare(
        `UPDATE managed_api_keys SET status = ?, cooldown_until = ?, last_error_code = ?, requests_today = ?,
         tokens_used_today = ?, last_used_at = ? WHERE id = ?`,
      ).run(status, cooldownUntil, lastErrorCode, requestsToday, tokensUsedToday, lastUsedAt, id);
    },

    readSecret(keyId: string): string {
      const { label } = get(keyId);
      const row = db.prepare('SELECT encrypted_key AS encrypted FROM managed_api_keys WHERE id = ?').get(keyId);
      try {
        if (!cipher || !(row?.encrypted instanceof Uint8Array)) throw new Error('No cipher.');
        return cipher.decrypt(Buffer.from(row.encrypted));
      } catch {
        // Another user or PC encrypted it. The cause is left out, because nothing about a key belongs in a message.
        throw new Error(`${label} cannot be decrypted on this PC. Remove it and add it again.`);
      }
    },

    /** Skips keys that the vault has already. Nothing is stored when the operating system cannot encrypt. */
    importKeys(input: ImportKeysInput): ImportKeysResult {
      const { provider, rawKeys } = input;
      if (!POOL_PROVIDER_IDS.includes(provider)) throw new Error('That provider does not exist.');
      if (!Array.isArray(rawKeys) || !rawKeys.every((key) => typeof key === 'string')) throw new Error('Add at least one key.');
      if (rawKeys.length > IMPORT_MAX_KEYS) throw new Error(`Add at most ${IMPORT_MAX_KEYS} keys at once.`);
      const accountId = readAccountId(input);
      if (!cipher) throw new Error('This system cannot encrypt keys, so Fuse does not store them.');

      const keys = rawKeys.map((key) => key.trim()).filter(Boolean);
      const prefix = KEY_PREFIXES[provider] ?? '';
      const valid = keys.filter((key) => KEY_FORMAT.test(key) && key.startsWith(prefix));
      const last = db
        .prepare('SELECT coalesce(max(CAST(substr(label, 5) AS INTEGER)), 0) AS number FROM managed_api_keys WHERE provider = ?')
        .get(provider);
      let number = Number(last?.number);
      let added = 0;
      const insert = db.prepare(
        `INSERT INTO managed_api_keys (id, provider, label, key_hash, encrypted_key, masked_key, account_id, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?) ON CONFLICT (key_hash) DO NOTHING`,
      );
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const key of valid) {
          // One Cloudflare key can work for several accounts.
          const hash = createHash('sha256').update(`${provider}\n${accountId ?? ''}\n${key}`).digest('hex');
          const { changes } = insert.run(
            randomUUID(),
            provider,
            `Key ${number + 1}`,
            hash,
            cipher.encrypt(key),
            `${prefix}...${key.slice(-4)}`,
            accountId,
            Date.now(),
          );
          if (changes === 0) continue;
          added += 1;
          number += 1;
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return { added, duplicates: valid.length - added, rejected: keys.length - valid.length, keys: list() };
    },

    remove(keyId: string): void {
      get(keyId);
      db.prepare('DELETE FROM managed_api_keys WHERE id = ?').run(keyId);
    },

    /** A key that is on already keeps its status, so this cannot end a cooldown early. */
    setEnabled(keyId: string, enabled: boolean): void {
      get(keyId);
      db.prepare(
        `UPDATE managed_api_keys SET status = ?, cooldown_until = NULL, last_error_code = NULL
         WHERE id = ? AND (status = 'disabled') = ?`,
      ).run(enabled ? 'active' : 'disabled', keyId, enabled ? 1 : 0);
    },

    addUsage({ missionId, role, provider, model, inputTokens, outputTokens, createdAt }: TokenUsageRecord): void {
      // The mission can be deleted while its last request still runs. Its tokens count all the same.
      db.prepare(
        `INSERT INTO token_usage_ledger (mission_id, role, provider, model, input_tokens, output_tokens, created_at)
         VALUES ((SELECT id FROM missions WHERE id = ?), ?, ?, ?, ?, ?, ?)`,
      ).run(missionId, role, provider, model, inputTokens, outputTokens, createdAt);
    },

    usageSummary(): TokenUsageSummary {
      const session = db
        .prepare(
          `SELECT coalesce(sum(input_tokens), 0) AS input, coalesce(sum(output_tokens), 0) AS output
           FROM token_usage_ledger WHERE created_at >= ?`,
        )
        .get(sessionStartedAt);
      const today = db
        .prepare(
          `SELECT provider, role, sum(input_tokens + output_tokens) AS tokens
           FROM token_usage_ledger WHERE created_at >= ? GROUP BY provider, role`,
        )
        .all(startOfToday()) as { provider: PoolProviderId; role: FuseAgentRole; tokens: number }[];
      return {
        sessionInputTokens: Number(session?.input),
        sessionOutputTokens: Number(session?.output),
        dailyTotalTokens: today.reduce((sum, { tokens }) => sum + tokens, 0),
        byProvider: totals(POOL_PROVIDER_IDS, today.map(({ provider, tokens }) => ({ id: provider, tokens }))),
        byRole: totals(FUSE_AGENT_ROLES, today.map(({ role, tokens }) => ({ id: role, tokens }))),
        remainingBalance: null,
      };
    },
  };
}

export type ManagedApiStore = ReturnType<typeof createManagedApiStore>;
