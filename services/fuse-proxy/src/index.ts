import {
  applySpecUpdate,
  type FuseAgentRole,
  type ProxyChatResponse,
  type ProxyErrorResponse,
  type ProxyHealth,
  type ProxyTaskType,
  specProgress,
} from '@fuse/shared';
import { BadRequest, type ChatRequest, readChatRequest } from './chat-request.ts';
import { createKeyPool, type KeyPool, loadKeys, parseJson, type PoolDeps, PoolExhaustedError, readSecrets } from './key-pool.ts';
import { buildSystemPrompt, readAnswer } from './prompts.ts';
import { selectSkillsForTurn } from './skills.ts';

interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  /** More parts of the pool are in `FUSE_KEY_POOL_JSON_2` and so on. `readSecrets` finds them by name. */
  FUSE_KEY_POOL_JSON?: string;
  CLIENT_LIMITER?: RateLimiter;
  IP_LIMITER?: RateLimiter;
}

export interface ProxyDeps extends PoolDeps {
  /** An answer that takes longer starts with spaces, so that no connection on the way gives up. */
  slowAfterMs: number;
  heartbeatMs: number;
}

const ROLES: Record<ProxyTaskType, FuseAgentRole> = {
  plan: 'mentor',
  direct: 'director',
  build: 'builder',
  verify: 'verifier',
  ship: 'ship',
};
/** A reasoning model spends part of the tokens before its answer starts. */
const TALK = { maxTokens: 8192, attemptTimeoutMs: 45_000, totalTimeoutMs: 150_000 };
const BUILD = { maxTokens: 16_384, attemptTimeoutMs: 240_000, totalTimeoutMs: 600_000 };
const MAX_BODY_BYTES = 1_000_000;

const BUSY = 'Fuse is very busy right now. Try again in a minute.';
const NO_KEYS = 'The Fuse service has no capacity set up yet.';
const TOO_FAST = 'You are sending messages very fast. Wait a minute and try again.';

interface Result {
  status: number;
  body: ProxyChatResponse | ProxyErrorResponse | ProxyHealth;
}

const HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  // `no-transform` keeps Cloudflare from holding the first spaces back to compress them.
  'cache-control': 'no-store, no-transform',
  'x-content-type-options': 'nosniff',
};
const respond = ({ status, body }: Result, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...headers } });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

export function createProxy(deps: ProxyDeps) {
  let current: { secrets: string; pool: KeyPool } | null = null;

  /** One pool per isolate, so it remembers its keys' limits between requests. A new secret starts a new pool. */
  function getPool(env: Env): KeyPool {
    const parts = readSecrets(env);
    const secrets = JSON.stringify(parts);
    if (current?.secrets !== secrets) current = { secrets, pool: createKeyPool(loadKeys(parts, deps.log), deps) };
    return current.pool;
  }

  const hasKeys = (pool: KeyPool): boolean => Object.values(pool.availableKeys()).some((count) => count > 0);

  async function answer(pool: KeyPool, { persona, task, personaName, messages, state }: ChatRequest, signal: AbortSignal): Promise<Result> {
    const { maxTokens, attemptTimeoutMs, totalTimeoutMs } = task === 'build' ? BUILD : TALK;
    const activeSkills = selectSkillsForTurn({ persona, taskType: task, messages, sessionState: state });
    deps.log(`Skills for ${task}: ${activeSkills.join(', ')}`);
    try {
      const { text, usage } = await pool.complete({
        role: ROLES[task],
        messages: [{ role: 'system', content: buildSystemPrompt(task, personaName, state, activeSkills) }, ...messages],
        maxTokens,
        attemptTimeoutMs,
        signal: AbortSignal.any([signal, AbortSignal.timeout(totalTimeoutMs)]),
        accepts: (candidate) => readAnswer(candidate, task).reply !== '',
      });
      const { reply, specUpdate, buildPlan, quickReplies } = readAnswer(text, task);
      const spec = task === 'plan' && state ? (specUpdate ? applySpecUpdate(state.spec, specUpdate, deps.now()) : state.spec) : null;
      const goalProgress = spec && specProgress(spec);
      return {
        status: 200,
        body: {
          reply,
          ...(quickReplies && { quickReplies }),
          persona,
          ...(goalProgress && { goalProgress }),
          ...(goalProgress?.readyToComplete && { handoffTo: 'agent' }),
          ...(specUpdate && { specUpdate }),
          ...(buildPlan !== null && { buildPlan }),
          ...(usage && { usage }),
        },
      };
    } catch (error) {
      if (!(error instanceof PoolExhaustedError) && !signal.aborted) {
        deps.log(`The request stopped: ${error instanceof Error ? error.name : 'unknown'}`);
      }
      return fail(503, BUSY);
    }
  }

  async function chat(request: Request, env: Env): Promise<Response> {
    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return respond(fail(413, 'That message is too long.'));
    const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
    const isOver = async (limiter: RateLimiter | undefined, key: string) => limiter !== undefined && !(await limiter.limit({ key })).success;
    if (await isOver(env.IP_LIMITER, ip)) return respond(fail(429, TOO_FAST), { 'retry-after': '60' });

    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return respond(fail(413, 'That message is too long.'));
    let input: ChatRequest;
    try {
      input = readChatRequest(parseJson(text));
    } catch (error) {
      if (error instanceof BadRequest) return respond(fail(400, error.message));
      throw error;
    }
    if (await isOver(env.CLIENT_LIMITER, input.clientId ?? ip)) return respond(fail(429, TOO_FAST), { 'retry-after': '60' });

    const pool = getPool(env);
    if (!hasKeys(pool)) return respond(fail(503, NO_KEYS));

    const gone = new AbortController();
    const work = answer(pool, input, AbortSignal.any([request.signal, gone.signal]));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slow = new Promise<null>((resolve) => {
      timer = setTimeout(resolve, deps.slowAfterMs, null);
    });
    const first = await Promise.race([work, slow]);
    clearTimeout(timer);
    if (first) return respond(first);

    // Spaces before JSON are valid JSON. The status is sent by now, so an error has to be in the body.
    const encoder = new TextEncoder();
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(encoder.encode(' '));
        heartbeat = setInterval(() => controller.enqueue(encoder.encode(' ')), deps.heartbeatMs);
        const { body: result } = await work;
        clearInterval(heartbeat);
        if (gone.signal.aborted) return;
        controller.enqueue(encoder.encode(JSON.stringify(result)));
        controller.close();
      },
      cancel() {
        clearInterval(heartbeat);
        gone.abort();
      },
    });
    return new Response(body, { headers: HEADERS });
  }

  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const { pathname } = new URL(request.url);
      const methods: Record<string, string> = { '/health': 'GET', '/v1/chat': 'POST' };
      const method = methods[pathname];
      if (!method) return respond(fail(404, 'There is nothing here.'));
      if (request.method !== method) return respond(fail(405, `Use ${method}.`), { allow: method });
      if (pathname === '/v1/chat') return chat(request, env);
      const pool = getPool(env);
      return respond({ status: 200, body: { status: hasKeys(pool) ? 'ok' : 'no-keys', providers: pool.availableKeys() } });
    },
  };
}

export default createProxy({
  // Workers refuse a global `fetch` that is called as a method of something else.
  fetch: (url, init) => fetch(url, init),
  now: Date.now,
  random: Math.random,
  log: (line) => console.log(line),
  slowAfterMs: 20_000,
  heartbeatMs: 10_000,
});
