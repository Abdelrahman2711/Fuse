/** The key pool behind the Fuse Managed API engine. All four providers speak the OpenAI chat protocol. */

/** In fallback order. */
export const API_PROVIDER_IDS = ['nvidia', 'groq', 'mistral', 'cloudflare'] as const;
export type ApiProviderId = (typeof API_PROVIDER_IDS)[number];

export const API_PROVIDER_NAMES: Record<ApiProviderId, string> = {
  nvidia: 'NVIDIA NIM',
  groq: 'Groq',
  mistral: 'Mistral',
  cloudflare: 'Cloudflare',
};

/** Base URLs without a trailing slash. `{accountId}` stands for the account that the key belongs to. */
export const PROVIDER_ENDPOINTS: Record<ApiProviderId, string> = {
  nvidia: 'https://integrate.api.nvidia.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  mistral: 'https://api.mistral.ai/v1',
  cloudflare: 'https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/v1',
};

export const FUSE_AGENT_ROLES = ['mentor', 'director', 'builder', 'verifier', 'ship'] as const;
export type FuseAgentRole = (typeof FUSE_AGENT_ROLES)[number];

export const AGENT_ROLE_NAMES: Record<FuseAgentRole, string> = {
  mentor: 'Mentor',
  director: 'Director',
  builder: 'Builder',
  verifier: 'Verifier',
  ship: 'Ship',
};

/**
 * - `active`: in rotation. A new key starts here.
 * - `cooldown`: rate limited (HTTP 429). It comes back by itself at `cooldownUntil`.
 * - `exhausted`: the account has no quota or no billing (HTTP 402). Stays out until a check succeeds.
 * - `invalid`: the provider refused the key (HTTP 401). Stays out until a check succeeds.
 * - `disabled`: switched off by the user.
 */
export type ApiKeyStatus = 'active' | 'cooldown' | 'exhausted' | 'invalid' | 'disabled';

/** A key without its secret, which never leaves the main process. */
export interface ApiKeyEntry {
  id: string;
  provider: ApiProviderId;
  /** For example "Key 12" */
  label: string;
  /** The start and the last four characters, for example "nvapi-...a4f2" */
  maskedKey: string;
  /** Set for Cloudflare only. */
  accountId: string | null;
  status: ApiKeyStatus;
  /** Epoch milliseconds. Set while the status is `cooldown`. */
  cooldownUntil: number | null;
  /** The HTTP status of the last failure, or null after a success. */
  lastErrorCode: number | null;
  /** Since midnight, local time. */
  requestsToday: number;
  /** Input and output, since midnight, local time. */
  tokensUsedToday: number;
  /** Epoch milliseconds, or null when it was never used. */
  lastUsedAt: number | null;
}

export interface ModelRoute {
  provider: ApiProviderId;
  /** As the provider spells it. */
  model: string;
}

export interface RoleRoutingRule {
  role: FuseAgentRole;
  primary: ModelRoute;
  /** Tried in this order when the primary has no usable key or does not answer. */
  fallbacks: ModelRoute[];
}

/** Model ids as each provider listed them on 2026-12-25. */
export const DEFAULT_ROLE_ROUTING: Record<FuseAgentRole, RoleRoutingRule> = {
  mentor: {
    role: 'mentor',
    primary: { provider: 'nvidia', model: 'nvidia/nemotron-3-ultra-550b-a55b' },
    fallbacks: [
      { provider: 'groq', model: 'openai/gpt-oss-120b' },
      { provider: 'mistral', model: 'mistral-large-4-0' },
      { provider: 'cloudflare', model: '@cf/openai/gpt-oss-120b' },
    ],
  },
  director: {
    role: 'director',
    primary: { provider: 'nvidia', model: 'nvidia/nemotron-3-ultra-550b-a55b' },
    fallbacks: [
      { provider: 'groq', model: 'openai/gpt-oss-120b' },
      { provider: 'mistral', model: 'mistral-large-4-0' },
      { provider: 'cloudflare', model: '@cf/openai/gpt-oss-120b' },
    ],
  },
  builder: {
    role: 'builder',
    primary: { provider: 'nvidia', model: 'moonshotai/kimi-k3.1-pro' },
    fallbacks: [
      // NVIDIA retired deepseek-v4.1-flash on 2026-11-16 and answers it with HTTP 410.
      { provider: 'nvidia', model: 'nvidia/nemotron-3.5-super-vl-120b-a12b' },
      { provider: 'groq', model: 'qwen/qwen3.8-27b' },
      { provider: 'mistral', model: 'mistral-5-flash' },
      { provider: 'cloudflare', model: '@cf/openai/gpt-oss-120b' },
    ],
  },
  verifier: {
    role: 'verifier',
    primary: { provider: 'nvidia', model: 'nvidia/nemotron-3.5-super-vl-120b-a12b' },
    fallbacks: [
      { provider: 'nvidia', model: 'qwen/qwen4-35b-a3b' },
      { provider: 'groq', model: 'qwen/qwen3.8-27b' },
      { provider: 'mistral', model: 'mistral-small-latest' },
      { provider: 'cloudflare', model: '@cf/openai/gpt-oss-120b' },
    ],
  },
  ship: {
    role: 'ship',
    primary: { provider: 'nvidia', model: 'nvidia/nemotron-3.5-lightning-30b-a3b' },
    fallbacks: [
      { provider: 'nvidia', model: 'nvidia/nemotron-3.5-bolt-e4b' },
      { provider: 'groq', model: 'openai/gpt-oss-20b' },
      { provider: 'mistral', model: 'mistral-5-nano' },
      { provider: 'cloudflare', model: '@cf/openai/gpt-oss-20b' },
    ],
  },
};

/** One answered request, as it goes into the usage ledger. */
export interface TokenUsageRecord {
  keyId: string;
  /** Null for a request that belongs to no mission, such as a key check. */
  missionId: string | null;
  role: FuseAgentRole;
  provider: ApiProviderId;
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** True when the provider sent no usage and the numbers come from the length of the text. */
  estimated: boolean;
  /** Epoch milliseconds. */
  createdAt: number;
}

export interface TokenUsageSummary {
  /** Since Fuse started. */
  sessionInputTokens: number;
  sessionOutputTokens: number;
  /** Input and output, since midnight, local time. */
  dailyTotalTokens: number;
  /** Shares of `dailyTotalTokens`. */
  byProvider: Record<ApiProviderId, number>;
  /** Shares of `dailyTotalTokens`. */
  byRole: Record<FuseAgentRole, number>;
  /** Tokens left on the user's Fuse plan. Null while there is no plan: leave it out of the UI. */
  remainingBalance: number | null;
}

export interface KeyHealthCheckResult {
  keyId: string;
  provider: ApiProviderId;
  /** True when the key can be used now. */
  ok: boolean;
  /** Null when no answer came. */
  httpStatus: number | null;
  latencyMs: number;
  /** A readable reason without the key in it, or null when `ok`. */
  error: string | null;
}

export interface ImportKeysInput {
  provider: ApiProviderId;
  /** One key per item. Empty items are skipped. */
  rawKeys: string[];
  /** Required for Cloudflare, null for the others. */
  accountId: string | null;
}

export interface ImportKeysResult {
  added: number;
  /** Keys that the vault already had, or that were in the list twice. */
  duplicates: number;
  /** Lines that cannot be a key, for example because they contain a space. */
  rejected: number;
  /** Every key in the vault now. */
  keys: ApiKeyEntry[];
}

export interface KeyUpdate {
  key: ApiKeyEntry;
  /** Set when the update comes from `verifyPool`, which sends one for every key it has checked. */
  check: KeyHealthCheckResult | null;
}

/** `window.fuse.managedApi`. Secrets go in through `importKeys` and never come back out. */
export interface FuseManagedApi {
  /** Encrypts the keys with the operating system and stores them. Rejects when that encryption is not available. */
  importKeys(payload: ImportKeysInput): Promise<ImportKeysResult>;
  /** Oldest first. */
  listKeys(): Promise<ApiKeyEntry[]>;
  /** Deletes the key for good and returns what is left. */
  removeKey(keyId: string): Promise<ApiKeyEntry[]>;
  toggleKey(keyId: string, enabled: boolean): Promise<ApiKeyEntry>;
  /** Sends one tiny request with every key that is not disabled, of one provider or of all. */
  verifyPool(provider?: ApiProviderId): Promise<KeyHealthCheckResult[]>;
  getUsageSummary(): Promise<TokenUsageSummary>;
  /** Fires when a key's status or numbers change. Returns the unsubscribe function. */
  onKeyUpdate(listener: (update: KeyUpdate) => void): () => void;
}

/** The request/response half of the contract. */
export type FuseManagedInvokeApi = Omit<FuseManagedApi, 'onKeyUpdate'>;
