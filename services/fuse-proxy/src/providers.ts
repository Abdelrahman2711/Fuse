import type { ApiProviderId, FuseAgentRole } from '@fuse/shared';

/** Base URLs without a trailing slash. All of them speak the OpenAI chat protocol. */
export const ENDPOINTS: Record<ApiProviderId, string> = {
  nvidia: 'https://integrate.api.nvidia.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  mistral: 'https://api.mistral.ai/v1',
  gonka: 'https://proxy.gonkabroker.com/v1',
  cloudflare: 'https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/v1',
  clod: 'https://api.clod.io/v1',
  inpherio: 'https://inpherio.co.uk/v1',
};

const everyRole = (...models: string[]): Record<FuseAgentRole, string[]> => ({
  mentor: models,
  director: models,
  builder: models,
  verifier: models,
  ship: models,
});

const ULTRA = 'nvidia/nemotron-3-ultra-550b-a55b';
const SUPER = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
const CLOD_GEMMA = 'clod/gemma-4-31b-it';
const CLOD_QWEN = 'clod/qwen3p5-9b';

/** First choice first. Model ids as each provider listed them on 2026-12-25. Null: ask the provider what it has. */
export const MODELS: Record<ApiProviderId, Record<FuseAgentRole, string[]> | null> = {
  nvidia: {
    // NVIDIA does not offer the first model to every account, so the smaller one of the family follows.
    mentor: [ULTRA, SUPER],
    director: [ULTRA, SUPER],
    // NVIDIA retired deepseek-v4.1-flash on 2026-11-16 and answers it with HTTP 410.
    builder: ['moonshotai/kimi-k3.1-pro', SUPER],
    verifier: [SUPER],
    ship: ['nvidia/nemotron-3.5-lightning-30b-a3b'],
  },
  groq: {
    mentor: ['openai/gpt-oss-120b'],
    director: ['openai/gpt-oss-120b'],
    builder: ['qwen/qwen3.8-27b'],
    verifier: ['qwen/qwen3.8-27b'],
    ship: ['openai/gpt-oss-20b'],
  },
  mistral: {
    mentor: ['mistral-large-4-0'],
    director: ['mistral-large-4-0'],
    builder: ['mistral-5-flash'],
    verifier: ['mistral-small-latest'],
    ship: ['mistral-5-nano'],
  },
  gonka: everyRole('MiniMaxAI/MiniMax-M2.7'),
  cloudflare: { ...everyRole('@cf/openai/gpt-oss-120b'), ship: ['@cf/openai/gpt-oss-20b'] },
  clod: { ...everyRole(CLOD_GEMMA, CLOD_QWEN), ship: [CLOD_QWEN, CLOD_GEMMA] },
  inpherio: null,
};

const NO_CHAT_MODEL = /embed|rerank|guard|whisper|tts|ocr|uncensored|abliterated/i;
/** Bigger ones are slow, and a mission does not fit into a smaller context. */
const MAX_BILLIONS = 130;
const MIN_CONTEXT = 32_000;

/** Picks the largest chat model that is not too big and has room for a mission. Reads the body of `GET /models`. */
export function pickChatModel(body: unknown): string | null {
  const data: unknown = typeof body === 'object' && body !== null && 'data' in body ? body.data : null;
  const models = (Array.isArray(data) ? data : []).flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null || !('id' in item) || typeof item.id !== 'string') return [];
    const { id } = item;
    if (('type' in item && item.type !== 'llm') || NO_CHAT_MODEL.test(id)) return [];
    const context = 'context_length' in item && typeof item.context_length === 'number' ? item.context_length : 0;
    const billions = Math.max(0, ...[...id.matchAll(/(\d+(?:\.\d+)?)b(?![a-z0-9])/gi)].map((match) => Number(match[1])));
    return billions <= MAX_BILLIONS ? [{ id, billions, context, fits: context >= MIN_CONTEXT ? 1 : 0 }] : [];
  });
  models.sort((a, b) => b.fits - a.fits || b.billions - a.billions || b.context - a.context);
  return models[0]?.id ?? null;
}
