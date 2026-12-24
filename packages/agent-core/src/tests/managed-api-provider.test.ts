import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_ROLE_ROUTING,
  PROVIDER_ENDPOINTS,
  type ApiKeyEntry,
  type PoolProviderId,
  type KeyHealthCheckResult,
  type ModelRoute,
  type TokenUsageRecord,
} from '@fuse/shared';
import {
  chatCompletionsUrl,
  createManagedApiKeyPool,
  createManagedApiProvider,
  type ManagedApiKeyStore,
} from '../providers/managed-api-provider.ts';

const encoder = new TextEncoder();

interface StoredKey {
  entry: ApiKeyEntry;
  secret: string;
}

function makeKey(
  id: string,
  provider: PoolProviderId,
  overrides: Partial<ApiKeyEntry> = {},
): ApiKeyEntry {
  return {
    id,
    provider,
    label: `Key ${id}`,
    maskedKey: `sk-...${id.slice(-4).padStart(4, '0')}`,
    accountId: provider === 'cloudflare' ? 'acct-123' : null,
    status: 'active',
    cooldownUntil: null,
    lastErrorCode: null,
    requestsToday: 0,
    tokensUsedToday: 0,
    lastUsedAt: null,
    ...overrides,
  };
}

function createMemoryStore(
  initial: Array<{ entry: ApiKeyEntry; secret?: string }>,
): ManagedApiKeyStore & {
  get(id: string): ApiKeyEntry | undefined;
  setStatus(id: string, status: ApiKeyEntry['status']): void;
  remove(id: string): void;
} {
  const rows: StoredKey[] = initial.map(({ entry, secret }) => ({
    entry: { ...entry },
    secret: secret ?? `secret-for-${entry.id}`,
  }));

  return {
    list: () => rows.map((row) => ({ ...row.entry })),
    save(entry: ApiKeyEntry) {
      const target = rows.find((row) => row.entry.id === entry.id);
      if (target) target.entry = { ...entry };
    },
    readSecret(keyId: string) {
      const target = rows.find((row) => row.entry.id === keyId);
      if (!target) throw new Error(`Missing secret for ${keyId}`);
      return target.secret;
    },
    get(id: string) {
      const target = rows.find((row) => row.entry.id === id);
      return target ? { ...target.entry } : undefined;
    },
    setStatus(id: string, status: ApiKeyEntry['status']) {
      const target = rows.find((row) => row.entry.id === id);
      if (target) target.entry = { ...target.entry, status };
    },
    remove(id: string) {
      const index = rows.findIndex((row) => row.entry.id === id);
      if (index !== -1) rows.splice(index, 1);
    },
  };
}

function sseResponse(chunks: Array<string | Uint8Array>, headers: Record<string, string> = {}): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream', ...headers },
  });
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

interface RecordedRequest {
  url: string;
  auth: string | null;
  redirect: RequestInit['redirect'];
  body: Record<string, unknown>;
}

function createFakeFetch(
  handler: (req: RecordedRequest, init: RequestInit | undefined) => Response | Promise<Response>,
) {
  const requests: RecordedRequest[] = [];
  const fetchFn: typeof globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    const bodyText = typeof init?.body === 'string' ? init.body : '{}';
    const parsedBody = JSON.parse(bodyText) as Record<string, unknown>;
    const recorded: RecordedRequest = {
      url,
      auth: headers.get('authorization'),
      redirect: init?.redirect,
      body: parsedBody,
    };
    requests.push(recorded);
    return handler(recorded, init);
  };
  return { fetchFn, requests };
}

test('LRU rotation picks never-used keys first, rotates within the same millisecond, and honors skip', () => {
  const store = createMemoryStore([
    { entry: makeKey('k1', 'nvidia') },
    { entry: makeKey('k2', 'nvidia') },
    { entry: makeKey('k3', 'nvidia') },
  ]);
  let time = new Date(2026, 11, 25, 10, 0, 0).getTime();
  const pool = createManagedApiKeyPool(store, () => time);

  const first = pool.acquire('nvidia');
  const second = pool.acquire('nvidia');
  const third = pool.acquire('nvidia');
  assert.deepEqual([first?.id, second?.id, third?.id], ['k1', 'k2', 'k3']);
  assert.equal(store.get('k1')?.requestsToday, 1);
  assert.equal(store.get('k1')?.lastUsedAt, time);

  const skipped = pool.acquire('nvidia', new Set(['k1']));
  assert.equal(skipped?.id, 'k2');
  const next = pool.acquire('nvidia');
  assert.equal(next?.id, 'k1');

  pool.reportSuccess('k1', 42);
  assert.equal(store.get('k1')?.tokensUsedToday, 42);

  // Move past local midnight: counters reset when listed and acquired.
  time = new Date(2026, 11, 26, 0, 5, 0).getTime();
  const listed = pool.list();
  assert.deepEqual(
    listed.map((k) => [k.requestsToday, k.tokensUsedToday]),
    [
      [0, 0],
      [0, 0],
      [0, 0],
    ],
  );
  const afterMidnight = pool.acquire('nvidia');
  assert.equal(afterMidnight?.id, 'k3');
  assert.equal(afterMidnight?.requestsToday, 1);
  assert.equal(afterMidnight?.tokensUsedToday, 0);
});

test('429 backoff steps 30s, 60s, 120s max, and resets on success', () => {
  const store = createMemoryStore([{ entry: makeKey('k1', 'nvidia') }]);
  let time = 1_000_000;
  const pool = createManagedApiKeyPool(store, () => time);

  pool.reportFailure('k1', 429, null);
  assert.equal(store.get('k1')?.status, 'cooldown');
  assert.equal(store.get('k1')?.cooldownUntil, time + 30_000);
  assert.equal(pool.nextAvailableAt(), time + 30_000);
  assert.equal(pool.acquire('nvidia'), null);

  time += 30_000;
  assert.equal(pool.list()[0]?.status, 'active');
  assert.equal(pool.nextAvailableAt(), null);

  pool.reportFailure('k1', 429, null);
  assert.equal(store.get('k1')?.cooldownUntil, time + 60_000);

  time += 60_000;
  pool.reportFailure('k1', 429, null);
  assert.equal(store.get('k1')?.cooldownUntil, time + 120_000);

  time += 120_000;
  pool.reportFailure('k1', 429, null);
  assert.equal(store.get('k1')?.cooldownUntil, time + 120_000);

  pool.reportSuccess('k1', 10);
  assert.equal(store.get('k1')?.status, 'active');
  assert.equal(store.get('k1')?.lastErrorCode, null);

  pool.reportFailure('k1', 429, null);
  assert.equal(store.get('k1')?.cooldownUntil, time + 30_000);
});

test('429 parses Retry-After in seconds and as an HTTP date, ignoring invalid values', async () => {
  const nowMs = Date.parse('Fri, 25 Dec 2026 12:00:00 GMT');
  const store = createMemoryStore([
    { entry: makeKey('k1', 'nvidia') },
    { entry: makeKey('k2', 'nvidia') },
    { entry: makeKey('k3', 'nvidia') },
  ]);
  const pool = createManagedApiKeyPool(store, () => nowMs);
  const { fetchFn, requests } = createFakeFetch((req) => {
    if (req.auth === 'Bearer secret-for-k1') {
      return jsonResponse({ error: 'slow down' }, 429, { 'retry-after': '17' });
    }
    if (req.auth === 'Bearer secret-for-k2') {
      return jsonResponse({ error: 'slow down' }, 429, {
        'retry-after': 'Fri, 25 Dec 2026 12:00:45 GMT',
      });
    }
    return jsonResponse({ error: 'slow down' }, 429, { 'retry-after': 'not-a-date' });
  });

  const provider = createManagedApiProvider({
    pool,
    readSecret: store.readSecret,
    onUsage: () => {},
    fetch: fetchFn,
    now: () => nowMs,
  });

  await assert.rejects(
    () =>
      provider.complete({
        role: 'mentor',
        missionId: 'm1',
        messages: [{ role: 'user', content: 'hi' }],
        maxOutputTokens: 16,
        signal: new AbortController().signal,
        onRoute: () => {},
        onText: () => {},
      }),
    /17s/,
  );

  assert.equal(requests.length, 3);
  assert.equal(store.get('k1')?.cooldownUntil, nowMs + 17_000);
  assert.equal(store.get('k2')?.cooldownUntil, nowMs + 45_000);
  assert.equal(store.get('k3')?.cooldownUntil, nowMs + 30_000);
});

test('complete retries the same model with the next key on 429 and never reuses a key per route', async () => {
  const store = createMemoryStore([
    { entry: makeKey('k1', 'nvidia') },
    { entry: makeKey('k2', 'nvidia') },
  ]);
  const nowMs = 5_000;
  const pool = createManagedApiKeyPool(store, () => nowMs);
  const routes: ModelRoute[] = [];
  const usages: TokenUsageRecord[] = [];
  const { fetchFn, requests } = createFakeFetch((req) => {
    if (req.auth === 'Bearer secret-for-k1') {
      return jsonResponse({}, 429, { 'retry-after': '5' });
    }
    return sseResponse([
      'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n',
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":2}}\n\n',
      'data: [DONE]\n\n',
    ]);
  });

  const provider = createManagedApiProvider({
    pool,
    readSecret: store.readSecret,
    onUsage: (u) => usages.push(u),
    fetch: fetchFn,
    now: () => nowMs,
  });

  const result = await provider.complete({
    role: 'mentor',
    missionId: 'm1',
    messages: [{ role: 'user', content: 'hello' }],
    maxOutputTokens: 64,
    signal: new AbortController().signal,
    onRoute: (r) => routes.push(r),
    onText: () => {},
  });

  assert.equal(result.text, 'ok');
  assert.equal(result.cutOff, false);
  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.body.model, DEFAULT_ROLE_ROUTING.mentor.primary.model);
  assert.equal(requests[1]?.body.model, DEFAULT_ROLE_ROUTING.mentor.primary.model);
  assert.equal(requests[0]?.auth, 'Bearer secret-for-k1');
  assert.equal(requests[1]?.auth, 'Bearer secret-for-k2');
  assert.equal(requests[0]?.redirect, 'error');
  assert.deepEqual(requests[0]?.body.stream_options, { include_usage: true });
  assert.equal(routes.length, 1);
  assert.equal(store.get('k1')?.status, 'cooldown');
  assert.equal(store.get('k2')?.status, 'active');
  assert.equal(usages.length, 1);
  assert.equal(usages[0]?.keyId, 'k2');
});

test('401 and 402 quarantine keys immediately without retrying them, and 403 tries the next key while staying active', async () => {
  const store = createMemoryStore([
    { entry: makeKey('k401', 'nvidia') },
    { entry: makeKey('k402', 'nvidia') },
    { entry: makeKey('k403', 'nvidia') },
    { entry: makeKey('kok', 'nvidia') },
  ]);
  const pool = createManagedApiKeyPool(store, () => 10_000);
  const { fetchFn, requests } = createFakeFetch((req) => {
    if (req.auth === 'Bearer secret-for-k401') return jsonResponse({}, 401);
    if (req.auth === 'Bearer secret-for-k402') return jsonResponse({}, 402);
    if (req.auth === 'Bearer secret-for-k403') return jsonResponse({}, 403);
    return sseResponse([
      'data: {"choices":[{"delta":{"content":"done"},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n',
    ]);
  });

  const provider = createManagedApiProvider({
    pool,
    readSecret: store.readSecret,
    onUsage: () => {},
    fetch: fetchFn,
    now: () => 10_000,
  });

  const result = await provider.complete({
    role: 'mentor',
    missionId: null,
    messages: [{ role: 'user', content: 'test' }],
    maxOutputTokens: 32,
    signal: new AbortController().signal,
    onRoute: () => {},
    onText: () => {},
  });

  assert.equal(result.text, 'done');
  assert.deepEqual(
    requests.map((r) => r.auth),
    [
      'Bearer secret-for-k401',
      'Bearer secret-for-k402',
      'Bearer secret-for-k403',
      'Bearer secret-for-kok',
    ],
  );
  assert.equal(store.get('k401')?.status, 'invalid');
  assert.equal(store.get('k401')?.lastErrorCode, 401);
  assert.equal(store.get('k402')?.status, 'exhausted');
  assert.equal(store.get('k402')?.lastErrorCode, 402);
  assert.equal(store.get('k403')?.status, 'active');
  assert.equal(store.get('k403')?.lastErrorCode, 403);
  assert.equal(store.get('kok')?.status, 'active');
});

test('walks the full NVIDIA, Groq, Mistral, Cloudflare chain and handles 410 and 503', async () => {
  const store = createMemoryStore([
    { entry: makeKey('nv1', 'nvidia') },
    { entry: makeKey('nv2', 'nvidia') },
    { entry: makeKey('gq1', 'groq') },
    { entry: makeKey('gq2', 'groq') },
    { entry: makeKey('ms1', 'mistral') },
    { entry: makeKey('cf1', 'cloudflare', { accountId: 'cf-acct-99' }) },
  ]);
  const pool = createManagedApiKeyPool(store, () => 20_000);
  const visited: ModelRoute[] = [];
  const { fetchFn, requests } = createFakeFetch((req) => {
    if (req.url.startsWith(PROVIDER_ENDPOINTS.nvidia)) return jsonResponse({}, 410);
    if (req.url.startsWith(PROVIDER_ENDPOINTS.groq)) return jsonResponse({}, 503);
    if (req.url.startsWith(PROVIDER_ENDPOINTS.mistral)) return jsonResponse({}, 502);
    return sseResponse([
      'data: {"choices":[{"delta":{"content":"from-cf"},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n',
    ]);
  });

  const provider = createManagedApiProvider({
    pool,
    readSecret: store.readSecret,
    onUsage: () => {},
    fetch: fetchFn,
    now: () => 20_000,
  });

  const result = await provider.complete({
    role: 'mentor',
    missionId: 'm2',
    messages: [{ role: 'user', content: 'hi' }],
    maxOutputTokens: 16,
    signal: new AbortController().signal,
    onRoute: (r) => visited.push(r),
    onText: () => {},
  });

  assert.equal(result.text, 'from-cf');
  assert.equal(result.route.provider, 'cloudflare');
  // 410 and 503 skip straight to the next route without trying the second key of that provider.
  assert.equal(requests.length, 4);
  assert.equal(requests[0]?.url, `${PROVIDER_ENDPOINTS.nvidia}/chat/completions`);
  assert.equal(requests[1]?.url, `${PROVIDER_ENDPOINTS.groq}/chat/completions`);
  assert.equal(requests[2]?.url, `${PROVIDER_ENDPOINTS.mistral}/chat/completions`);
  // Mistral answers a field outside its schema with HTTP 422.
  assert.deepEqual(
    requests.map((request) => 'stream_options' in request.body),
    [true, true, false, true],
  );
  assert.equal(
    requests[3]?.url,
    'https://api.cloudflare.com/client/v4/accounts/cf-acct-99/ai/v1/chat/completions',
  );
  assert.deepEqual(
    visited.map((r) => r.provider),
    ['nvidia', 'groq', 'mistral', 'cloudflare'],
  );
});

test('chatCompletionsUrl fills Cloudflare accountId and throws when missing', () => {
  assert.equal(
    chatCompletionsUrl('cloudflare', 'abc-123'),
    'https://api.cloudflare.com/client/v4/accounts/abc-123/ai/v1/chat/completions',
  );
  assert.throws(() => chatCompletionsUrl('cloudflare', null), /account ID/i);
  assert.throws(() => chatCompletionsUrl('cloudflare', '   '), /account ID/i);
  assert.equal(chatCompletionsUrl('groq', null), `${PROVIDER_ENDPOINTS.groq}/chat/completions`);
});

test('SSE parses split lines, split UTF-8 characters, CRLF, comments, Mistral parts, and ignores reasoning', async () => {
  const store = createMemoryStore([{ entry: makeKey('ms1', 'mistral') }]);
  const pool = createManagedApiKeyPool(store, () => 100);
  const fullStream = [
    ': keep-alive comment',
    '',
    'data: {"choices":[{"delta":{"reasoning_content":"secret","reasoning":"also-secret","content":[{"type":"thinking","text":"nope"},{"type":"text","text":"Hi "}]}}]}',
    'data: {"choices":[{"delta":{"content":"🚀"}}]}',
    'data: {"choices":[{"delta":{},"finish_reason":"length"}]}',
    'data: {"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":3}}',
    'data: [DONE]',
    '',
  ].join('\r\n');

  const rawBytes = encoder.encode(fullStream);
  const rocketIndex = rawBytes.indexOf(0xf0);
  assert.ok(rocketIndex > 0);
  // Split right inside the 4-byte UTF-8 sequence for the rocket emoji and mid-line.
  const chunks = [
    rawBytes.slice(0, 35),
    rawBytes.slice(35, rocketIndex + 2),
    rawBytes.slice(rocketIndex + 2),
  ];

  const { fetchFn } = createFakeFetch(() => sseResponse(chunks));
  const pieces: string[] = [];
  const usages: TokenUsageRecord[] = [];
  const provider = createManagedApiProvider({
    pool,
    readSecret: store.readSecret,
    onUsage: (u) => usages.push(u),
    fetch: fetchFn,
    now: () => 100,
    routing: {
      ...DEFAULT_ROLE_ROUTING,
      mentor: {
        role: 'mentor',
        primary: { provider: 'mistral', model: 'mistral-large-4-0' },
        fallbacks: [],
      },
    },
  });

  const result = await provider.complete({
    role: 'mentor',
    missionId: 'm-sse',
    messages: [{ role: 'user', content: 'emoji please' }],
    maxOutputTokens: 16,
    signal: new AbortController().signal,
    onRoute: () => {},
    onText: (piece) => pieces.push(piece),
  });

  assert.equal(result.text, 'Hi 🚀');
  assert.deepEqual(pieces, ['Hi ', '🚀']);
  assert.equal(result.cutOff, true);
  assert.equal(usages.length, 1);
  assert.equal(usages[0]?.inputTokens, 7);
  assert.equal(usages[0]?.outputTokens, 3);
  assert.equal(usages[0]?.estimated, false);
});

test('supports x_groq usage, non-streaming JSON fallback, and estimated usage when omitted', async () => {
  const store = createMemoryStore([
    { entry: makeKey('gq1', 'groq') },
    { entry: makeKey('ms1', 'mistral') },
  ]);
  const pool = createManagedApiKeyPool(store, () => 500);
  const usages: TokenUsageRecord[] = [];
  let mode: 'xgroq' | 'json' | 'estimated' = 'xgroq';

  const { fetchFn } = createFakeFetch(() => {
    if (mode === 'xgroq') {
      return sseResponse([
        'data: {"choices":[{"delta":{"content":"fast"},"finish_reason":"stop"}],"x_groq":{"usage":{"prompt_tokens":11,"completion_tokens":4}}}\n\n',
        'data: [DONE]\n\n',
      ]);
    }
    if (mode === 'json') {
      return jsonResponse({
        choices: [{ message: { content: 'plain json' }, finish_reason: 'stop' }],
      });
    }
    return sseResponse([
      'data: {"choices":[{"delta":{"content":"12345"},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n',
    ]);
  });

  const provider = createManagedApiProvider({
    pool,
    readSecret: store.readSecret,
    onUsage: (u) => usages.push(u),
    fetch: fetchFn,
    now: () => 500,
  });

  const req = {
    role: 'mentor' as const,
    missionId: 'm-u',
    messages: [{ role: 'user' as const, content: '123456' }],
    maxOutputTokens: 16,
    signal: new AbortController().signal,
    onRoute: () => {},
    onText: () => {},
  };

  await provider.complete(req);
  mode = 'json';
  const jsonRes = await provider.complete(req);
  assert.equal(jsonRes.text, 'plain json');
  mode = 'estimated';
  await provider.complete(req);

  assert.equal(usages.length, 3);
  assert.deepEqual(
    { in: usages[0]?.inputTokens, out: usages[0]?.outputTokens, est: usages[0]?.estimated },
    { in: 11, out: 4, est: false },
  );
  assert.deepEqual(
    { in: usages[1]?.inputTokens, out: usages[1]?.outputTokens, est: usages[1]?.estimated },
    { in: 2, out: 3, est: true },
  );
  assert.deepEqual(
    { in: usages[2]?.inputTokens, out: usages[2]?.outputTokens, est: usages[2]?.estimated },
    { in: 2, out: 2, est: true },
  );
});

test('broken stream after partial text retries on next route, reports both usages, and returns only the second answer', async () => {
  const store = createMemoryStore([
    { entry: makeKey('nv1', 'nvidia') },
    { entry: makeKey('gq1', 'groq') },
  ]);
  const pool = createManagedApiKeyPool(store, () => 1_000);
  const routes: ModelRoute[] = [];
  const usages: TokenUsageRecord[] = [];
  const { fetchFn } = createFakeFetch((req) => {
    if (req.url.startsWith(PROVIDER_ENDPOINTS.nvidia)) {
      return sseResponse(['data: {"choices":[{"delta":{"content":"partial"}}]}\n\n']);
    }
    return sseResponse([
      'data: {"choices":[{"delta":{"content":"complete"},"finish_reason":"stop"}],"usage":{"prompt_tokens":5,"completion_tokens":2}}\n\n',
      'data: [DONE]\n\n',
    ]);
  });

  const provider = createManagedApiProvider({
    pool,
    readSecret: store.readSecret,
    onUsage: (u) => usages.push(u),
    fetch: fetchFn,
    now: () => 1_000,
  });

  const result = await provider.complete({
    role: 'mentor',
    missionId: 'm-broken',
    messages: [{ role: 'user', content: 'hi' }],
    maxOutputTokens: 32,
    signal: new AbortController().signal,
    onRoute: (r) => routes.push(r),
    onText: () => {},
  });

  assert.equal(result.text, 'complete');
  assert.deepEqual(
    routes.map((r) => r.provider),
    ['nvidia', 'groq'],
  );
  assert.equal(usages.length, 2);
  assert.equal(usages[0]?.provider, 'nvidia');
  assert.equal(usages[0]?.estimated, true);
  assert.equal(usages[0]?.outputTokens, 2);
  assert.equal(usages[1]?.provider, 'groq');
  assert.equal(usages[1]?.estimated, false);
  assert.equal(usages[1]?.outputTokens, 2);
});

test('abort stops immediately without blaming the key or trying another route', async () => {
  const store = createMemoryStore([
    { entry: makeKey('nv1', 'nvidia') },
    { entry: makeKey('gq1', 'groq') },
  ]);
  const pool = createManagedApiKeyPool(store, () => 2_000);
  const controller = new AbortController();
  const reason = new Error('user cancelled');
  const usages: TokenUsageRecord[] = [];

  const { fetchFn, requests } = createFakeFetch(() => {
    const stream = new ReadableStream<Uint8Array>({
      start(streamController) {
        streamController.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"half"}}]}\n\n'));
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });
  });

  const provider = createManagedApiProvider({
    pool,
    readSecret: store.readSecret,
    onUsage: (u) => usages.push(u),
    fetch: fetchFn,
    now: () => 2_000,
  });

  await assert.rejects(
    () =>
      provider.complete({
        role: 'mentor',
        missionId: 'm-abort',
        messages: [{ role: 'user', content: 'hi' }],
        maxOutputTokens: 32,
        signal: controller.signal,
        onRoute: () => {},
        onText: () => controller.abort(reason),
      }),
    (err) => err === reason,
  );

  assert.equal(requests.length, 1);
  assert.equal(store.get('nv1')?.status, 'active');
  assert.equal(store.get('nv1')?.lastErrorCode, null);
  assert.equal(usages.length, 1);
  assert.equal(usages[0]?.outputTokens, 1);
  assert.equal(usages[0]?.estimated, true);
});

test('key disabled or removed during a request stays disabled or removed', async () => {
  const store = createMemoryStore([
    { entry: makeKey('nv1', 'nvidia') },
    { entry: makeKey('nv2', 'nvidia') },
  ]);
  const pool = createManagedApiKeyPool(store, () => 3_000);

  const { fetchFn } = createFakeFetch((req) => {
    if (req.auth === 'Bearer secret-for-nv1') {
      store.setStatus('nv1', 'disabled');
      return sseResponse([
        'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    }
    store.remove('nv2');
    return jsonResponse({}, 401);
  });

  const provider = createManagedApiProvider({
    pool,
    readSecret: store.readSecret,
    onUsage: () => {},
    fetch: fetchFn,
    now: () => 3_000,
  });

  await provider.complete({
    role: 'mentor',
    missionId: null,
    messages: [{ role: 'user', content: 'hi' }],
    maxOutputTokens: 16,
    signal: new AbortController().signal,
    onRoute: () => {},
    onText: () => {},
  });
  assert.equal(store.get('nv1')?.status, 'disabled');

  await assert.rejects(() =>
    provider.complete({
      role: 'mentor',
      missionId: null,
      messages: [{ role: 'user', content: 'hi' }],
      maxOutputTokens: 16,
      signal: new AbortController().signal,
      onRoute: () => {},
      onText: () => {},
    }),
  );
  assert.equal(store.get('nv2'), undefined);
});

test('empty pool and all-failed routes produce clear readable errors', async () => {
  const emptyStore = createMemoryStore([]);
  const emptyProvider = createManagedApiProvider({
    pool: createManagedApiKeyPool(emptyStore, () => 0),
    readSecret: emptyStore.readSecret,
    onUsage: () => {},
    fetch: createFakeFetch(() => jsonResponse({})).fetchFn,
  });
  await assert.rejects(
    () =>
      emptyProvider.complete({
        role: 'mentor',
        missionId: null,
        messages: [{ role: 'user', content: 'hi' }],
        maxOutputTokens: 16,
        signal: new AbortController().signal,
        onRoute: () => {},
        onText: () => {},
      }),
    /^Error: Add an API key first\.$/,
  );

  const mistralStore = createMemoryStore([{ entry: makeKey('ms1', 'mistral') }]);
  const mistralProvider = createManagedApiProvider({
    pool: createManagedApiKeyPool(mistralStore, () => 0),
    readSecret: mistralStore.readSecret,
    onUsage: () => {},
    fetch: createFakeFetch(() => jsonResponse({}, 503)).fetchFn,
  });
  await assert.rejects(
    () =>
      mistralProvider.complete({
        role: 'mentor',
        missionId: null,
        messages: [{ role: 'user', content: 'hi' }],
        maxOutputTokens: 16,
        signal: new AbortController().signal,
        onRoute: () => {},
        onText: () => {},
      }),
    /Mistral answered with HTTP 503/,
  );
});

test('verifyKey checks with ship model, updates statuses honestly, and rejects only unknown keys', async () => {
  const store = createMemoryStore([
    { entry: makeKey('nv-ok', 'nvidia', { status: 'invalid', lastErrorCode: 401 }) },
    { entry: makeKey('gq-403', 'groq') },
    { entry: makeKey('ms-402', 'mistral') },
    { entry: makeKey('cf-500', 'cloudflare', { accountId: 'acct-9' }) },
  ]);
  let time = 1_000;
  const usages: TokenUsageRecord[] = [];
  const { fetchFn, requests } = createFakeFetch((req) => {
    time += 25;
    if (req.auth === 'Bearer secret-for-nv-ok') {
      return jsonResponse({
        choices: [{ message: { content: 'pong' } }],
        usage: { prompt_tokens: 2, completion_tokens: 1 },
      });
    }
    if (req.auth === 'Bearer secret-for-gq-403') return jsonResponse({}, 403);
    if (req.auth === 'Bearer secret-for-ms-402') return jsonResponse({}, 402);
    return jsonResponse({}, 500);
  });

  const pool = createManagedApiKeyPool(store, () => time);
  const provider = createManagedApiProvider({
    pool,
    readSecret: store.readSecret,
    onUsage: (u) => usages.push(u),
    fetch: fetchFn,
    now: () => time,
  });

  const okRes = await provider.verifyKey('nv-ok');
  assert.equal(okRes.ok, true);
  assert.equal(okRes.latencyMs, 25);
  assert.equal(store.get('nv-ok')?.status, 'active');
  assert.equal(requests[0]?.body.stream, false);
  assert.equal(requests[0]?.body.max_tokens, 16);
  assert.equal(requests[0]?.body.model, DEFAULT_ROLE_ROUTING.ship.primary.model);
  assert.equal(usages[0]?.role, 'ship');
  assert.equal(usages[0]?.missionId, null);

  const res403 = await provider.verifyKey('gq-403');
  assert.equal(res403.ok, false);
  assert.equal(res403.httpStatus, 403);
  assert.equal(store.get('gq-403')?.status, 'invalid');
  assert.equal(store.get('gq-403')?.lastErrorCode, 403);

  const res402 = await provider.verifyKey('ms-402');
  assert.equal(res402.ok, false);
  assert.equal(store.get('ms-402')?.status, 'exhausted');

  const res500 = await provider.verifyKey('cf-500');
  assert.equal(res500.ok, false);
  assert.equal(store.get('cf-500')?.status, 'active');
  assert.equal(store.get('cf-500')?.lastErrorCode, 500);

  await assert.rejects(() => provider.verifyKey('missing'), /Unknown API key/);
});

test('verifyPool skips disabled keys, caps concurrency at 5, and returns results in key order', async () => {
  const entries = Array.from({ length: 8 }, (_, index) => ({
    entry: makeKey(`k${index}`, 'nvidia', {
      status: index === 2 ? 'disabled' : 'active',
    }),
  }));
  const store = createMemoryStore(entries);
  let active = 0;
  let maxActive = 0;
  const streamed: KeyHealthCheckResult[] = [];

  const { fetchFn } = createFakeFetch(async (req) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    const delayMs = req.auth === 'Bearer secret-for-k0' ? 20 : 2;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    active -= 1;
    if (req.auth === 'Bearer secret-for-k4') return jsonResponse({}, 503);
    return jsonResponse({ choices: [{ message: { content: 'p' } }] });
  });

  const provider = createManagedApiProvider({
    pool: createManagedApiKeyPool(store, () => 0),
    readSecret: store.readSecret,
    onUsage: () => {},
    fetch: fetchFn,
    now: () => 0,
  });

  const results = await provider.verifyPool(null, (r) => streamed.push(r));
  assert.equal(maxActive, 5);
  assert.deepEqual(
    results.map((r) => r.keyId),
    ['k0', 'k1', 'k3', 'k4', 'k5', 'k6', 'k7'],
  );
  assert.equal(results[3]?.ok, false);
  assert.equal(streamed.length, 7);
});

test('provider secrets in error bodies never leak into errors, results, or stored entries', async () => {
  const secret = 'nvapi-TOP-SECRET-LEAK-TEST-9999';
  const store = createMemoryStore([
    { entry: makeKey('nv1', 'nvidia'), secret },
    { entry: makeKey('gq1', 'groq'), secret },
  ]);
  const pool = createManagedApiKeyPool(store, () => 0);

  const { fetchFn } = createFakeFetch((req) => {
    if (req.url.startsWith(PROVIDER_ENDPOINTS.nvidia)) {
      return jsonResponse({ error: { message: `Invalid key ${secret}` } }, 401);
    }
    return sseResponse([
      `data: {"error":{"message":"Quota issue for ${secret}"}}\n\n`,
      'data: [DONE]\n\n',
    ]);
  });

  const provider = createManagedApiProvider({
    pool,
    readSecret: store.readSecret,
    onUsage: () => {},
    fetch: fetchFn,
    now: () => 0,
  });

  let caughtMessage = '';
  try {
    await provider.complete({
      role: 'mentor',
      missionId: 'm-sec',
      messages: [{ role: 'user', content: 'hi' }],
      maxOutputTokens: 16,
      signal: new AbortController().signal,
      onRoute: () => {},
      onText: () => {},
    });
  } catch (error) {
    caughtMessage = error instanceof Error ? error.message : String(error);
  }
  assert.ok(caughtMessage.length > 0);
  assert.ok(!caughtMessage.includes(secret));

  const checkResult = await provider.verifyKey('nv1');
  assert.ok(!JSON.stringify(checkResult).includes(secret));
  assert.ok(!JSON.stringify(pool.list()).includes(secret));
});
