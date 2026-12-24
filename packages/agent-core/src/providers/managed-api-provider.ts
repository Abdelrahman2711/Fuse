import {
  API_PROVIDER_NAMES,
  DEFAULT_ROLE_ROUTING,
  PROVIDER_ENDPOINTS,
  type ApiKeyEntry,
  type ApiProviderId,
  type FuseAgentRole,
  type KeyHealthCheckResult,
  type ModelRoute,
  type RoleRoutingRule,
  type TokenUsageRecord,
} from '@fuse/shared';

const DEFAULT_TIMEOUT_MS = 60_000;
const VERIFY_POOL_CONCURRENCY = 5;
const RATE_LIMIT_BACKOFF_MS = [30_000, 60_000, 120_000] as const;
const MODEL_ERROR_STATUSES = new Set([400, 404, 410, 413, 422]);
const KEY_RETRY_STATUSES = new Set([401, 402, 403, 429]);
const HTTP_DATE_PREFIX = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),?\s+/i;

/** The vault, implemented elsewhere on SQLite. All three calls are synchronous. */
export interface ManagedApiKeyStore {
  /** Every key as it is on record now, oldest first. */
  list(): ApiKeyEntry[];
  /** Records a key's new status and numbers. Does nothing when the key was removed meanwhile. */
  save(entry: ApiKeyEntry): void;
  /** Decrypts a key. Throws when it was removed or cannot be decrypted. */
  readSecret(keyId: string): string;
}

export interface ManagedApiKeyPool {
  /** Every key as it is now: an ended cooldown reads as `active`, and yesterday's numbers read as 0. */
  list(): ApiKeyEntry[];
  /** The least recently used active key of the provider that is not in `skip`, or null. Counts as used at once. */
  acquire(provider: ApiProviderId, skip?: ReadonlySet<string>): ApiKeyEntry | null;
  reportSuccess(keyId: string, tokens: number): void;
  /** `httpStatus` is null when no answer came. `retryAfterMs` is null when the provider sent none. */
  reportFailure(keyId: string, httpStatus: number | null, retryAfterMs: number | null): void;
  /** Epoch milliseconds when the first resting key comes back, or null when none rests. */
  nextAvailableAt(): number | null;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompletionRequest {
  role: FuseAgentRole;
  missionId: string | null;
  messages: ChatMessage[];
  /** Sent as `max_tokens`. */
  maxOutputTokens: number;
  signal: AbortSignal;
  /** Called before every attempt with another model, the first one included. Text from an earlier attempt no longer counts. */
  onRoute(route: ModelRoute): void;
  /** Each piece of the answer, in order. */
  onText(piece: string): void;
}

export interface CompletionResult {
  /** The answer of the last attempt only. */
  text: string;
  route: ModelRoute;
  /** True when the model stopped at `maxOutputTokens` (`finish_reason` is "length"). */
  cutOff: boolean;
}

export interface ManagedApiProviderOptions {
  pool: ManagedApiKeyPool;
  readSecret(keyId: string): string;
  /** Called once for every answered request, for the usage ledger. */
  onUsage(record: TokenUsageRecord): void;
  /** Defaults to DEFAULT_ROLE_ROUTING. */
  routing?: Record<FuseAgentRole, RoleRoutingRule>;
  /** For tests. */
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  /** How long to wait for the response headers, and then between two chunks. Default 60_000. */
  timeoutMs?: number;
}

export interface ManagedApiProvider {
  complete(request: CompletionRequest): Promise<CompletionResult>;
  verifyKey(keyId: string): Promise<KeyHealthCheckResult>;
  /** Null checks every provider. Skips disabled keys. `onResult` fires as each key is done. */
  verifyPool(
    provider: ApiProviderId | null,
    onResult?: (result: KeyHealthCheckResult) => void,
  ): Promise<KeyHealthCheckResult[]>;
}

const poolInvalidators = new WeakMap<ManagedApiKeyPool, (keyId: string, httpStatus: number) => void>();

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function isSameLocalDay(a: number, b: number): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

function normalizeEntry(entry: ApiKeyEntry, nowMs: number): ApiKeyEntry {
  const next: ApiKeyEntry = { ...entry };
  if (next.lastUsedAt === null || !isSameLocalDay(next.lastUsedAt, nowMs)) {
    next.requestsToday = 0;
    next.tokensUsedToday = 0;
  }
  if (next.status === 'cooldown' && (next.cooldownUntil === null || next.cooldownUntil <= nowMs)) {
    next.status = 'active';
    next.cooldownUntil = null;
  }
  return next;
}

function compareLru(
  a: ApiKeyEntry,
  b: ApiKeyEntry,
  lastUseSeq: ReadonlyMap<string, number>,
): number {
  if (a.lastUsedAt === null && b.lastUsedAt !== null) return -1;
  if (a.lastUsedAt !== null && b.lastUsedAt === null) return 1;
  if (a.lastUsedAt !== null && b.lastUsedAt !== null && a.lastUsedAt !== b.lastUsedAt) {
    return a.lastUsedAt - b.lastUsedAt;
  }
  return (lastUseSeq.get(a.id) ?? 0) - (lastUseSeq.get(b.id) ?? 0);
}

/** The chat URL of a provider, with `{accountId}` filled in for Cloudflare. Throws when Cloudflare has no account ID. */
export function chatCompletionsUrl(provider: ApiProviderId, accountId: string | null): string {
  const base = PROVIDER_ENDPOINTS[provider];
  if (provider !== 'cloudflare') {
    return `${base}/chat/completions`;
  }
  const trimmed = accountId?.trim() ?? '';
  if (!trimmed) {
    throw new Error('Cloudflare requires an account ID.');
  }
  return `${base.replace('{accountId}', encodeURIComponent(trimmed))}/chat/completions`;
}

export function createManagedApiKeyPool(
  store: ManagedApiKeyStore,
  now: () => number = Date.now,
): ManagedApiKeyPool {
  const rateLimitStreak = new Map<string, number>();
  const lastUseSeq = new Map<string, number>();
  let useSeq = 0;

  const findRaw = (keyId: string): ApiKeyEntry | undefined =>
    store.list().find((entry) => entry.id === keyId);

  const markInvalid = (keyId: string, httpStatus: number): void => {
    const raw = findRaw(keyId);
    if (!raw) return;
    const next: ApiKeyEntry = { ...raw, lastErrorCode: httpStatus };
    if (next.status !== 'disabled') {
      next.status = 'invalid';
      next.cooldownUntil = null;
    }
    store.save(next);
  };

  const pool: ManagedApiKeyPool = {
    list(): ApiKeyEntry[] {
      const nowMs = now();
      return store.list().map((entry) => normalizeEntry(entry, nowMs));
    },

    acquire(provider: ApiProviderId, skip?: ReadonlySet<string>): ApiKeyEntry | null {
      const nowMs = now();
      const candidates = store
        .list()
        .map((entry) => normalizeEntry(entry, nowMs))
        .filter((entry) => entry.provider === provider && entry.status === 'active' && !skip?.has(entry.id));

      candidates.sort((a, b) => compareLru(a, b, lastUseSeq));
      const chosen = candidates[0];
      if (!chosen) return null;

      useSeq += 1;
      lastUseSeq.set(chosen.id, useSeq);

      const updated: ApiKeyEntry = {
        ...chosen,
        requestsToday: chosen.requestsToday + 1,
        lastUsedAt: nowMs,
      };
      store.save(updated);
      return { ...updated };
    },

    reportSuccess(keyId: string, tokens: number): void {
      const raw = findRaw(keyId);
      if (!raw) return;
      const nowMs = now();
      rateLimitStreak.delete(keyId);

      const next = normalizeEntry(raw, nowMs);
      if (raw.status !== 'disabled') {
        next.status = 'active';
        next.cooldownUntil = null;
      }
      next.lastErrorCode = null;
      const addedTokens = Math.max(0, tokens);
      next.tokensUsedToday = Math.max(0, next.tokensUsedToday + addedTokens);
      if (addedTokens > 0 && (next.lastUsedAt === null || !isSameLocalDay(next.lastUsedAt, nowMs))) {
        next.lastUsedAt = nowMs;
      }
      store.save(next);
    },

    reportFailure(keyId: string, httpStatus: number | null, retryAfterMs: number | null): void {
      const raw = findRaw(keyId);
      if (!raw) return;
      const nowMs = now();

      const next: ApiKeyEntry = { ...raw, lastErrorCode: httpStatus };
      if (raw.status !== 'disabled') {
        if (httpStatus === 429) {
          const streak = (rateLimitStreak.get(keyId) ?? 0) + 1;
          rateLimitStreak.set(keyId, streak);
          const fallback =
            RATE_LIMIT_BACKOFF_MS[Math.min(streak - 1, RATE_LIMIT_BACKOFF_MS.length - 1)] ?? 120_000;
          const waitMs =
            retryAfterMs !== null && Number.isFinite(retryAfterMs) && retryAfterMs >= 0
              ? retryAfterMs
              : fallback;
          next.status = 'cooldown';
          next.cooldownUntil = nowMs + waitMs;
        } else if (httpStatus === 401) {
          next.status = 'invalid';
          next.cooldownUntil = null;
        } else if (httpStatus === 402) {
          next.status = 'exhausted';
          next.cooldownUntil = null;
        }
      }
      store.save(next);
    },

    nextAvailableAt(): number | null {
      const nowMs = now();
      let earliest: number | null = null;
      for (const entry of store.list()) {
        const current = normalizeEntry(entry, nowMs);
        if (current.status === 'cooldown' && current.cooldownUntil !== null) {
          if (earliest === null || current.cooldownUntil < earliest) {
            earliest = current.cooldownUntil;
          }
        }
      }
      return earliest;
    },
  };

  poolInvalidators.set(pool, markInvalid);
  return pool;
}

function parseRetryAfter(header: string | null, nowMs: number): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) ? seconds * 1000 : null;
  }
  if (HTTP_DATE_PREFIX.test(trimmed)) {
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) {
      return Math.max(0, parsed - nowMs);
    }
  }
  return null;
}

function extractTextContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  let result = '';
  for (const part of content) {
    if (isRecord(part) && part.type === 'text' && typeof part.text === 'string') {
      result += part.text;
    }
  }
  return result;
}

interface ParsedUsage {
  inputTokens: number;
  outputTokens: number;
}

function readUsageFields(value: unknown): ParsedUsage | null {
  if (!isRecord(value)) return null;
  const input = value.prompt_tokens;
  const output = value.completion_tokens;
  if (
    typeof input === 'number' &&
    Number.isFinite(input) &&
    input >= 0 &&
    typeof output === 'number' &&
    Number.isFinite(output) &&
    output >= 0
  ) {
    return { inputTokens: Math.round(input), outputTokens: Math.round(output) };
  }
  return null;
}

function extractUsage(payload: Record<string, unknown>): ParsedUsage | null {
  const direct = readUsageFields(payload.usage);
  if (direct) return direct;
  if (isRecord(payload.x_groq)) {
    return readUsageFields(payload.x_groq.usage);
  }
  return null;
}

function estimateTokens(charCount: number): number {
  return charCount <= 0 ? 0 : Math.ceil(charCount / 4);
}

function promptCharCount(messages: ChatMessage[]): number {
  let total = 0;
  for (const message of messages) {
    total += message.content.length;
  }
  return total;
}

function findShipModel(
  provider: ApiProviderId,
  routing: Record<FuseAgentRole, RoleRoutingRule>,
): string {
  const candidates = [
    routing.ship.primary,
    ...routing.ship.fallbacks,
    DEFAULT_ROLE_ROUTING.ship.primary,
    ...DEFAULT_ROLE_ROUTING.ship.fallbacks,
  ];
  const match = candidates.find((route) => route.provider === provider);
  if (!match) {
    throw new Error(`No check model is configured for ${API_PROVIDER_NAMES[provider]}.`);
  }
  return match.model;
}

interface AttemptTimer {
  signal: AbortSignal;
  didTimeout(): boolean;
  reset(): void;
  clear(): void;
  dispose(): void;
}

function createAttemptTimer(parent: AbortSignal | null, timeoutMs: number): AttemptTimer {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;

  const onParentAbort = () => {
    controller.abort(parent?.reason);
  };

  if (parent) {
    if (parent.aborted) {
      controller.abort(parent.reason);
    } else {
      parent.addEventListener('abort', onParentAbort, { once: true });
    }
  }

  const clear = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const reset = () => {
    clear();
    if (controller.signal.aborted) return;
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error('Request timed out.'));
    }, timeoutMs);
  };

  const dispose = () => {
    clear();
    parent?.removeEventListener('abort', onParentAbort);
  };

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    reset,
    clear,
    dispose,
  };
}

function formatRestingError(nextAvailableAt: number, nowMs: number): string {
  const waitSeconds = Math.max(1, Math.ceil((nextAvailableAt - nowMs) / 1000));
  return `All API keys are rate limited. Next key available in ${waitSeconds}s.`;
}

async function cancelBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => {});
}

export function createManagedApiProvider(options: ManagedApiProviderOptions): ManagedApiProvider {
  const fetchFn = options.fetch ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const routing = options.routing ?? DEFAULT_ROLE_ROUTING;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const emitUsage = (
    keyId: string,
    missionId: string | null,
    role: FuseAgentRole,
    route: ModelRoute,
    reported: ParsedUsage | null,
    inputChars: number,
    outputChars: number,
  ): ParsedUsage => {
    const inputTokens = reported ? reported.inputTokens : estimateTokens(inputChars);
    const outputTokens = reported ? reported.outputTokens : estimateTokens(outputChars);
    options.onUsage({
      keyId,
      missionId,
      role,
      provider: route.provider,
      model: route.model,
      inputTokens,
      outputTokens,
      estimated: reported === null,
      createdAt: now(),
    });
    return { inputTokens, outputTokens };
  };

  const markKeyInvalidOnCheck = (keyId: string, httpStatus: number): void => {
    const invalidate = poolInvalidators.get(options.pool);
    if (invalidate) {
      invalidate(keyId, httpStatus);
      return;
    }
    options.pool.reportFailure(keyId, 401, null);
  };

  const complete = async (request: CompletionRequest): Promise<CompletionResult> => {
    if (request.signal.aborted) {
      throw request.signal.reason;
    }

    const rule = routing[request.role];
    const routes: ModelRoute[] = [rule.primary, ...rule.fallbacks];
    const inputChars = promptCharCount(request.messages);

    let lastFailure: string | null = null;
    let sawNonRateLimitFailure = false;

    for (const route of routes) {
      const providerName = API_PROVIDER_NAMES[route.provider];
      const triedKeys = new Set<string>();
      let announcedRoute = false;

      while (true) {
        if (request.signal.aborted) {
          throw request.signal.reason;
        }

        const key = options.pool.acquire(route.provider, triedKeys);
        if (!key) break;
        triedKeys.add(key.id);

        let url: string;
        try {
          url = chatCompletionsUrl(route.provider, key.accountId);
        } catch {
          sawNonRateLimitFailure = true;
          lastFailure = `${providerName} has no account ID`;
          continue;
        }

        let secret: string;
        try {
          secret = options.readSecret(key.id);
        } catch {
          sawNonRateLimitFailure = true;
          lastFailure = `Could not read ${providerName} API key`;
          continue;
        }

        if (!announcedRoute) {
          announcedRoute = true;
          request.onRoute(route);
        }

        const timer = createAttemptTimer(request.signal, timeoutMs);
        let response: Response;
        try {
          timer.reset();
          response = await fetchFn(url, {
            method: 'POST',
            headers: {
              authorization: `Bearer ${secret}`,
              'content-type': 'application/json',
            },
            body: JSON.stringify({
              model: route.model,
              messages: request.messages,
              max_tokens: request.maxOutputTokens,
              stream: true,
              stream_options: { include_usage: true },
            }),
            redirect: 'error',
            signal: timer.signal,
          });
        } catch {
          timer.dispose();
          if (request.signal.aborted) {
            throw request.signal.reason;
          }
          options.pool.reportFailure(key.id, null, null);
          sawNonRateLimitFailure = true;
          lastFailure = timer.didTimeout()
            ? `${providerName} timed out`
            : `Could not reach ${providerName}`;
          break;
        }

        if (request.signal.aborted) {
          timer.dispose();
          await cancelBody(response);
          throw request.signal.reason;
        }

        if (!response.ok) {
          timer.dispose();
          const status = response.status;
          const retryAfterMs =
            status === 429 ? parseRetryAfter(response.headers.get('retry-after'), now()) : null;
          await cancelBody(response);
          options.pool.reportFailure(key.id, status, retryAfterMs);
          lastFailure = `${providerName} answered with HTTP ${status}`;
          if (status !== 429) {
            sawNonRateLimitFailure = true;
          }
          if (KEY_RETRY_STATUSES.has(status)) {
            continue;
          }
          if (MODEL_ERROR_STATUSES.has(status) || status >= 500) {
            break;
          }
          break;
        }

        const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
        if (contentType.includes('application/json')) {
          try {
            timer.reset();
            const parsed: unknown = await response.json();
            timer.dispose();

            if (request.signal.aborted) {
              throw request.signal.reason;
            }
            if (!isRecord(parsed) || (parsed.error !== undefined && parsed.error !== null)) {
              sawNonRateLimitFailure = true;
              lastFailure = `${providerName} returned an error response`;
              break;
            }

            const usage = extractUsage(parsed);
            const firstChoice = Array.isArray(parsed.choices) ? parsed.choices[0] : undefined;
            const cutOff = isRecord(firstChoice) && firstChoice.finish_reason === 'length';
            const text =
              isRecord(firstChoice) && isRecord(firstChoice.message)
                ? extractTextContent(firstChoice.message.content)
                : '';

            if (text.length === 0) {
              if (usage) {
                emitUsage(key.id, request.missionId, request.role, route, usage, inputChars, 0);
              }
              sawNonRateLimitFailure = true;
              lastFailure = `${providerName} returned an empty answer`;
              break;
            }

            request.onText(text);
            const recorded = emitUsage(
              key.id,
              request.missionId,
              request.role,
              route,
              usage,
              inputChars,
              text.length,
            );
            options.pool.reportSuccess(key.id, recorded.inputTokens + recorded.outputTokens);
            return { text, route, cutOff };
          } catch {
            timer.dispose();
            if (request.signal.aborted) {
              throw request.signal.reason;
            }
            sawNonRateLimitFailure = true;
            lastFailure = timer.didTimeout()
              ? `${providerName} timed out`
              : `${providerName} sent an unreadable response`;
            break;
          }
        }

        if (!response.body) {
          timer.dispose();
          sawNonRateLimitFailure = true;
          lastFailure = `${providerName} returned an empty response`;
          break;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let text = '';
        let sawDone = false;
        let sawFinishReason = false;
        let cutOff = false;
        let lastUsage: ParsedUsage | null = null;
        let streamError: string | null = null;
        let usageRecorded = false;

        const recordAttemptUsage = (): ParsedUsage => {
          if (usageRecorded) {
            return lastUsage ?? {
              inputTokens: estimateTokens(inputChars),
              outputTokens: estimateTokens(text.length),
            };
          }
          usageRecorded = true;
          return emitUsage(
            key.id,
            request.missionId,
            request.role,
            route,
            lastUsage,
            inputChars,
            text.length,
          );
        };

        const processLine = (rawLine: string): void => {
          const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
          if (!line || line.startsWith(':') || !line.startsWith('data:')) return;
          const payload = line.slice(5).trim();
          if (!payload) return;
          if (payload === '[DONE]') {
            sawDone = true;
            return;
          }
          let parsed: unknown;
          try {
            parsed = JSON.parse(payload);
          } catch {
            streamError = `${providerName} sent an unreadable stream event`;
            return;
          }
          if (!isRecord(parsed)) {
            streamError = `${providerName} sent an unreadable stream event`;
            return;
          }
          if (parsed.error !== undefined && parsed.error !== null) {
            streamError = `${providerName} returned a stream error`;
            return;
          }
          const usage = extractUsage(parsed);
          if (usage) {
            lastUsage = usage;
          }
          if (Array.isArray(parsed.choices) && parsed.choices.length > 0) {
            const firstChoice = parsed.choices[0];
            if (isRecord(firstChoice)) {
              if (typeof firstChoice.finish_reason === 'string' && firstChoice.finish_reason.length > 0) {
                sawFinishReason = true;
                if (firstChoice.finish_reason === 'length') {
                  cutOff = true;
                }
              }
              if (isRecord(firstChoice.delta)) {
                const piece = extractTextContent(firstChoice.delta.content);
                if (piece.length > 0) {
                  text += piece;
                  request.onText(piece);
                }
              }
            }
          }
        };

        const onAttemptAbort = () => {
          void reader.cancel().catch(() => {});
        };
        timer.signal.addEventListener('abort', onAttemptAbort, { once: true });

        try {
          while (!sawDone && streamError === null) {
            timer.reset();
            const { done, value } = await reader.read();
            if (request.signal.aborted) {
              if (text.length > 0 || lastUsage !== null) {
                recordAttemptUsage();
              }
              throw request.signal.reason;
            }
            if (done) {
              buffer += decoder.decode();
              break;
            }
            buffer += decoder.decode(value, { stream: true });
            let newlineIndex = buffer.indexOf('\n');
            while (newlineIndex !== -1) {
              const line = buffer.slice(0, newlineIndex);
              buffer = buffer.slice(newlineIndex + 1);
              processLine(line);
              if (sawDone || streamError !== null || request.signal.aborted) break;
              newlineIndex = buffer.indexOf('\n');
            }
          }

          if (!sawDone && streamError === null && buffer.length > 0) {
            processLine(buffer);
          }

          if (request.signal.aborted) {
            if (text.length > 0 || lastUsage !== null) {
              recordAttemptUsage();
            }
            throw request.signal.reason;
          }

          if (streamError !== null) {
            await reader.cancel().catch(() => {});
            if (text.length > 0 || lastUsage !== null) {
              recordAttemptUsage();
            }
            sawNonRateLimitFailure = true;
            lastFailure = streamError;
            break;
          }

          if (!sawDone && !sawFinishReason) {
            await reader.cancel().catch(() => {});
            if (text.length > 0 || lastUsage !== null) {
              recordAttemptUsage();
            }
            sawNonRateLimitFailure = true;
            lastFailure = `${providerName} ended the stream early`;
            break;
          }

          await reader.cancel().catch(() => {});

          if (text.length === 0) {
            if (lastUsage !== null) {
              recordAttemptUsage();
            }
            sawNonRateLimitFailure = true;
            lastFailure = `${providerName} returned an empty answer`;
            break;
          }

          const recorded = recordAttemptUsage();
          options.pool.reportSuccess(key.id, recorded.inputTokens + recorded.outputTokens);
          return { text, route, cutOff };
        } catch {
          if (request.signal.aborted) {
            if (text.length > 0 || lastUsage !== null) {
              recordAttemptUsage();
            }
            throw request.signal.reason;
          }
          if (text.length > 0 || lastUsage !== null) {
            recordAttemptUsage();
          }
          sawNonRateLimitFailure = true;
          lastFailure = timer.didTimeout()
            ? `${providerName} timed out`
            : `${providerName} lost the stream`;
          break;
        } finally {
          timer.signal.removeEventListener('abort', onAttemptAbort);
          timer.dispose();
          reader.releaseLock();
        }
      }
    }

    const keys = options.pool.list();
    if (keys.length === 0) {
      throw new Error('Add an API key first.');
    }
    const nextAvailable = options.pool.nextAvailableAt();
    if (!sawNonRateLimitFailure && nextAvailable !== null) {
      throw new Error(formatRestingError(nextAvailable, now()));
    }
    if (lastFailure !== null) {
      throw new Error(lastFailure);
    }
    throw new Error('No active API key is available for this request.');
  };

  const verifyKey = async (keyId: string): Promise<KeyHealthCheckResult> => {
    const entry = options.pool.list().find((candidate) => candidate.id === keyId);
    if (!entry) {
      throw new Error(`Unknown API key "${keyId}".`);
    }

    const providerName = API_PROVIDER_NAMES[entry.provider];
    let model: string;
    try {
      model = findShipModel(entry.provider, routing);
    } catch {
      return {
        keyId: entry.id,
        provider: entry.provider,
        ok: false,
        httpStatus: null,
        latencyMs: 0,
        error: `No check model is configured for ${providerName}`,
      };
    }

    let url: string;
    try {
      url = chatCompletionsUrl(entry.provider, entry.accountId);
    } catch {
      return {
        keyId: entry.id,
        provider: entry.provider,
        ok: false,
        httpStatus: null,
        latencyMs: 0,
        error: `${providerName} requires an account ID`,
      };
    }

    let secret: string;
    try {
      secret = options.readSecret(entry.id);
    } catch {
      return {
        keyId: entry.id,
        provider: entry.provider,
        ok: false,
        httpStatus: null,
        latencyMs: 0,
        error: `Could not read ${providerName} API key`,
      };
    }

    const startedAt = now();
    const timer = createAttemptTimer(null, timeoutMs);
    let response: Response;
    try {
      timer.reset();
      response = await fetchFn(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${secret}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1,
          stream: false,
        }),
        redirect: 'error',
        signal: timer.signal,
      });
    } catch {
      timer.dispose();
      const latencyMs = Math.max(0, now() - startedAt);
      options.pool.reportFailure(entry.id, null, null);
      return {
        keyId: entry.id,
        provider: entry.provider,
        ok: false,
        httpStatus: null,
        latencyMs,
        error: timer.didTimeout() ? `${providerName} timed out` : `Could not reach ${providerName}`,
      };
    }

    const latencyMs = Math.max(0, now() - startedAt);

    if (response.ok) {
      let usage: ParsedUsage | null = null;
      let outputChars = 0;
      try {
        timer.reset();
        const parsed: unknown = await response.json();
        if (isRecord(parsed)) {
          usage = extractUsage(parsed);
          const firstChoice = Array.isArray(parsed.choices) ? parsed.choices[0] : undefined;
          if (isRecord(firstChoice) && isRecord(firstChoice.message)) {
            outputChars = extractTextContent(firstChoice.message.content).length;
          }
        }
      } catch {
        // Response succeeded without a readable JSON body.
      } finally {
        timer.dispose();
      }
      const recorded = emitUsage(
        entry.id,
        null,
        'ship',
        { provider: entry.provider, model },
        usage,
        'ping'.length,
        outputChars,
      );
      options.pool.reportSuccess(entry.id, recorded.inputTokens + recorded.outputTokens);
      return {
        keyId: entry.id,
        provider: entry.provider,
        ok: true,
        httpStatus: response.status,
        latencyMs,
        error: null,
      };
    }

    timer.dispose();
    const status = response.status;
    const retryAfterMs =
      status === 429 ? parseRetryAfter(response.headers.get('retry-after'), now()) : null;
    await cancelBody(response);

    if (status === 429) {
      options.pool.reportFailure(entry.id, 429, retryAfterMs);
    } else if (status === 402) {
      options.pool.reportFailure(entry.id, 402, null);
    } else if (status === 401) {
      options.pool.reportFailure(entry.id, 401, null);
    } else if (status === 403) {
      markKeyInvalidOnCheck(entry.id, 403);
    } else {
      options.pool.reportFailure(entry.id, status, null);
    }

    return {
      keyId: entry.id,
      provider: entry.provider,
      ok: false,
      httpStatus: status,
      latencyMs,
      error: `${providerName} answered with HTTP ${status}`,
    };
  };

  const verifyPool = async (
    provider: ApiProviderId | null,
    onResult?: (result: KeyHealthCheckResult) => void,
  ): Promise<KeyHealthCheckResult[]> => {
    const targets = options.pool
      .list()
      .filter(
        (entry) => entry.status !== 'disabled' && (provider === null || entry.provider === provider),
      );
    const results: KeyHealthCheckResult[] = new Array(targets.length);
    let nextIndex = 0;
    const workerCount = Math.min(VERIFY_POOL_CONCURRENCY, targets.length);

    const worker = async (): Promise<void> => {
      while (nextIndex < targets.length) {
        const index = nextIndex;
        nextIndex += 1;
        const target = targets[index];
        if (!target) continue;
        let result: KeyHealthCheckResult;
        try {
          result = await verifyKey(target.id);
        } catch {
          result = {
            keyId: target.id,
            provider: target.provider,
            ok: false,
            httpStatus: null,
            latencyMs: 0,
            error: 'Key check failed',
          };
        }
        results[index] = result;
        onResult?.(result);
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return results;
  };

  return { complete, verifyKey, verifyPool };
}
