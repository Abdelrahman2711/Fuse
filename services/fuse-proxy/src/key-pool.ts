import { API_PROVIDER_IDS, type ApiProviderId, type FuseAgentRole, type ProxyChatMessage } from '@fuse/shared';
import { ENDPOINTS, MODELS, pickChatModel } from './providers.ts';

const SECRET_PREFIX = 'FUSE_KEY_POOL_JSON';
const HOUR_MS = 3_600_000;
const DEFAULT_COOLDOWN_MS = 60_000;
const MAX_KEYS_PER_MODEL = 3;
/** Cloudflare's free plan allows 50 outgoing requests for one incoming request. */
const MAX_REQUESTS = 30;

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** What tests replace. */
export interface PoolDeps {
  fetch: Fetch;
  /** Epoch milliseconds. */
  now: () => number;
  /** 0 up to 1. */
  random: () => number;
  /** Gets providers, models, and status codes. Never a key, and never what a provider wrote. */
  log: (line: string) => void;
}

export interface PoolCredential {
  secret: string;
  /** Cloudflare only. */
  accountId: string | null;
}

export type PoolKeys = Record<ApiProviderId, PoolCredential[]>;

export interface UpstreamMessage {
  role: 'system' | ProxyChatMessage['role'];
  content: string;
}

export interface CompletionRequest {
  role: FuseAgentRole;
  messages: UpstreamMessage[];
  maxTokens: number;
  /** How long one provider may take. */
  attemptTimeoutMs: number;
  signal: AbortSignal;
  /** False when the text is no answer. The next model then tries. */
  accepts: (text: string) => boolean;
}

export interface Completion {
  text: string;
  /** Null when the provider sent none. */
  usage: { inputTokens: number; outputTokens: number } | null;
}

export class PoolExhaustedError extends Error {}

export type KeyPool = ReturnType<typeof createKeyPool>;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The secrets that hold the pool, in one string. It changes when they do. */
export const readSecrets = (env: object): [name: string, json: string][] =>
  Object.entries(env)
    .filter((entry): entry is [string, string] => entry[0].startsWith(SECRET_PREFIX) && typeof entry[1] === 'string')
    .sort(([a], [b]) => a.localeCompare(b));

/** A secret holds 5 KB at most, so the pool can be split over several. Each is a JSON map of its own. */
export function loadKeys(secrets: [name: string, json: string][], log: PoolDeps['log']): PoolKeys {
  const keys: PoolKeys = { nvidia: [], groq: [], mistral: [], gonka: [], cloudflare: [], clod: [], inpherio: [] };
  const seen = new Set<string>();
  for (const [name, json] of secrets) {
    const part = parseJson(json);
    if (!isObject(part)) {
      log(`${name} is not a JSON object`);
      continue;
    }
    for (const provider of API_PROVIDER_IDS) {
      const value = part[provider];
      const accountId = isObject(value) && typeof value.accountId === 'string' ? value.accountId : null;
      if (provider === 'cloudflare' && accountId === null) continue;
      const list = isObject(value) && !Array.isArray(value) ? value.keys : value;
      for (const secret of Array.isArray(list) ? list : []) {
        if (typeof secret !== 'string' || !secret || seen.has(`${provider} ${secret}`)) continue;
        seen.add(`${provider} ${secret}`);
        keys[provider].push({ secret, accountId });
      }
    }
  }
  return keys;
}

/** The text of the first choice, without the model's thoughts. */
function readText(body: unknown): string {
  const choice: unknown = isObject(body) && Array.isArray(body.choices) ? body.choices[0] : null;
  const content = isObject(choice) && isObject(choice.message) ? choice.message.content : null;
  const text = Array.isArray(content)
    ? content.map((part: unknown) => (isObject(part) && typeof part.text === 'string' ? part.text : '')).join('')
    : typeof content === 'string'
      ? content
      : '';
  return text.replace(/^\s*<think>[\s\S]*?(?:<\/think>|$)/i, '').trim();
}

function readUsage(body: unknown): Completion['usage'] {
  const usage = isObject(body) && isObject(body.usage) ? body.usage : {};
  const { prompt_tokens: inputTokens, completion_tokens: outputTokens } = usage;
  return typeof inputTokens === 'number' && typeof outputTokens === 'number' ? { inputTokens, outputTokens } : null;
}

interface PoolKey extends PoolCredential {
  cooldownUntil: number;
  quarantined: boolean;
  /** Models that this key's account does not have, until when. */
  missing: Map<string, number>;
}

/** What to try after a failure. */
type Next = 'key' | 'model' | 'provider';

/**
 * Hands out keys in turn and moves on when a key, a model, or a provider fails.
 *
 * shortcut: cooldowns and quarantine live in one isolate, and Cloudflare runs many. Move them to a Durable
 * Object when the logs show the same key failing again and again.
 */
export function createKeyPool(credentials: PoolKeys, { fetch, now, random, log }: PoolDeps) {
  const newKey = (credential: PoolCredential): PoolKey => ({ ...credential, cooldownUntil: 0, quarantined: false, missing: new Map() });
  const lanes = new Map(
    API_PROVIDER_IDS.map((provider) => {
      const keys = credentials[provider].map(newKey);
      // Every isolate starts somewhere else, so they do not all wear out the first key.
      return [provider, { keys, turn: Math.floor(random() * keys.length) }] satisfies [ApiProviderId, { keys: PoolKey[]; turn: number }];
    }),
  );
  let picked: { model: string; until: number } | null = null;

  const isUsable = (key: PoolKey): boolean => !key.quarantined && key.cooldownUntil <= now();

  function nextKey(provider: ApiProviderId, model: string, tried: Set<PoolKey>): PoolKey | null {
    const lane = lanes.get(provider);
    if (!lane) return null;
    for (let step = 0; step < lane.keys.length; step++) {
      const index = (lane.turn + step) % lane.keys.length;
      const key = lane.keys[index];
      if (!key || tried.has(key) || !isUsable(key) || (key.missing.get(model) ?? 0) > now()) continue;
      lane.turn = index + 1;
      return key;
    }
    return null;
  }

  function cooldown(response: Response): number {
    const header = response.headers.get('retry-after');
    if (header === null) return DEFAULT_COOLDOWN_MS;
    const seconds = Number(header);
    const wait = Number.isNaN(seconds) ? Date.parse(header) - now() : seconds * 1000;
    return Number.isFinite(wait) && wait > 0 ? Math.min(wait, HOUR_MS) : DEFAULT_COOLDOWN_MS;
  }

  /** Remembers what the status says about the key, and says what to try next. */
  function judge(response: Response, provider: ApiProviderId, model: string, key: PoolKey): Next {
    switch (response.status) {
      case 429:
        key.cooldownUntil = now() + cooldown(response);
        return 'key';
      case 401:
      case 402:
        key.quarantined = true;
        return 'key';
      case 403:
        return 'key';
      case 404:
        // Another account can still have the model.
        key.missing.set(model, now() + HOUR_MS);
        return 'key';
      case 410:
        for (const other of lanes.get(provider)?.keys ?? []) other.missing.set(model, now() + HOUR_MS);
        return 'model';
      default:
        return response.status >= 500 ? 'provider' : 'model';
    }
  }

  async function send(
    provider: ApiProviderId,
    model: string,
    key: PoolKey,
    path: string,
    body: object | null,
    signal: AbortSignal,
    timeoutMs: number,
  ): Promise<{ body: unknown } | { next: Next }> {
    try {
      const response = await fetch(ENDPOINTS[provider].replace('{accountId}', encodeURIComponent(key.accountId ?? '')) + path, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${key.secret}`, ...(body && { 'content-type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      });
      if (response.ok) return { body: parseJson(await response.text()) };
      log(`${provider} ${model} answered with HTTP ${response.status}`);
      // An unread body keeps its connection, and a Worker has six of them.
      await response.body?.cancel();
      return { next: judge(response, provider, model, key) };
    } catch {
      signal.throwIfAborted();
      // The error itself stays out of the log: it can hold the request.
      log(`${provider} ${model} did not answer`);
      return { next: 'provider' };
    }
  }

  return {
    /** How many keys each provider can use now. */
    availableKeys(): Record<ApiProviderId, number> {
      const count = (provider: ApiProviderId) => lanes.get(provider)?.keys.filter(isUsable).length ?? 0;
      return {
        nvidia: count('nvidia'),
        groq: count('groq'),
        mistral: count('mistral'),
        gonka: count('gonka'),
        cloudflare: count('cloudflare'),
        clod: count('clod'),
        inpherio: count('inpherio'),
      };
    },

    /** Rejects with a `PoolExhaustedError` when nobody answers, and with the signal's reason when it aborts. */
    async complete({ role, messages, maxTokens, attemptTimeoutMs, signal, accepts }: CompletionRequest): Promise<Completion> {
      let requestsLeft = MAX_REQUESTS;

      /** Asks with one key after the other until one of them gets an answer. */
      async function ask(provider: ApiProviderId, model: string, path: string, body: object | null): Promise<{ body: unknown } | { next: Next }> {
        const tried = new Set<PoolKey>();
        while (tried.size < MAX_KEYS_PER_MODEL && requestsLeft > 0) {
          const key = nextKey(provider, model, tried);
          if (!key) break;
          tried.add(key);
          requestsLeft--;
          const result = await send(provider, model, key, path, body, signal, attemptTimeoutMs);
          if ('body' in result || result.next !== 'key') return result;
        }
        return { next: 'model' };
      }

      async function modelsOf(provider: ApiProviderId): Promise<string[]> {
        const models = MODELS[provider];
        if (models) return models[role];
        if (picked === null || picked.until <= now()) {
          const result = await ask(provider, 'model list', '/models', null);
          const model = 'body' in result ? pickChatModel(result.body) : null;
          picked = model === null ? null : { model, until: now() + HOUR_MS };
        }
        return picked ? [picked.model] : [];
      }

      for (const provider of API_PROVIDER_IDS) {
        if (!lanes.get(provider)?.keys.some(isUsable)) continue;
        for (const model of await modelsOf(provider)) {
          const result = await ask(provider, model, '/chat/completions', { model, messages, max_tokens: maxTokens, stream: false });
          if ('body' in result) {
            const text = readText(result.body);
            if (text && accepts(text)) return { text, usage: readUsage(result.body) };
            log(`${provider} ${model} sent no answer`);
          } else if (result.next === 'provider') break;
        }
      }
      signal.throwIfAborted();
      throw new PoolExhaustedError('No provider answered.');
    },
  };
}
