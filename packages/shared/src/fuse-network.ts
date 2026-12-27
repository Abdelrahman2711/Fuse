import type { LifecycleStage } from './mission.ts';
import type { MissionSpec } from './spec-checkpoints.ts';
import type { SessionGoalProgress, SpecUpdate } from './spec-update.ts';

/** What the Fuse app and its cloud proxy (`services/fuse-proxy`) say to each other, and the personas in front of it. */

/** The providers behind the proxy, in fallback order. The app never names them to the user. */
export const API_PROVIDER_IDS = ['nvidia', 'groq', 'mistral', 'gonka', 'cloudflare', 'clod', 'inpherio'] as const;
export type ApiProviderId = (typeof API_PROVIDER_IDS)[number];

export const FUSE_PERSONA_IDS = ['mentor', 'agent', 'bot'] as const;
export type FusePersonaId = (typeof FUSE_PERSONA_IDS)[number];

/** The jobs behind the personas. The proxy picks its models by role. */
export const FUSE_AGENT_ROLES = ['mentor', 'director', 'builder', 'verifier', 'ship'] as const;
export type FuseAgentRole = (typeof FUSE_AGENT_ROLES)[number];

export interface FusePersonaConfig {
  id: FusePersonaId;
  defaultName: string;
  /** The name to show. The same as `defaultName` until the user changes it. */
  customName: string;
  roleLabel: string;
  description: string;
}

export const DEFAULT_PERSONAS = {
  mentor: {
    id: 'mentor',
    defaultName: 'Fuse Mentor',
    customName: 'Fuse Mentor',
    roleLabel: 'Planning & Spec',
    description: 'Talks your idea through and writes the spec',
  },
  agent: {
    id: 'agent',
    defaultName: 'Fuse Agent',
    customName: 'Fuse Agent',
    roleLabel: 'Director & Builder',
    description: 'Plans the work and writes the code',
  },
  bot: {
    id: 'bot',
    defaultName: 'Fuse Bot',
    customName: 'Fuse Bot',
    roleLabel: 'Verifier & Ship',
    description: 'Explains the checks and gets the mission ready to ship',
  },
} as const satisfies Record<FusePersonaId, FusePersonaConfig>;

export const PERSONA_NAME_MAX_LENGTH = 32;

/** The persona that talks to the user in each stage. */
export const STAGE_PERSONAS: Record<LifecycleStage, FusePersonaId> = {
  plan: 'mentor',
  spec: 'mentor',
  build: 'agent',
  verify: 'bot',
  ship: 'bot',
};

export interface RenamePersonaInput {
  id: FusePersonaId;
  /** 1 to `PERSONA_NAME_MAX_LENGTH` characters after trimming. */
  customName: string;
}

/** `window.fuse.personas`. Every method resolves with all three personas, in the order of `FUSE_PERSONA_IDS`. */
export interface FusePersonasApi {
  list(): Promise<FusePersonaConfig[]>;
  rename(input: RenamePersonaInput): Promise<FusePersonaConfig[]>;
  /** Gives every persona its default name back. */
  resetNames(): Promise<FusePersonaConfig[]>;
}

/** `plan`: the Mentor. `direct` and `build`: the Agent. `verify` and `ship`: the Bot. */
export const PROXY_TASK_TYPES = ['plan', 'direct', 'build', 'verify', 'ship'] as const;
export type ProxyTaskType = (typeof PROXY_TASK_TYPES)[number];

/** The proxy writes the system prompt itself, so the app sends none. */
export interface ProxyChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** What a persona has to know about the mission. */
export interface ProxySessionState {
  stage: LifecycleStage;
  spec: MissionSpec;
  /** Paths in the project folder. Empty for the Mentor, who gets no files. */
  files: string[];
  /** Paths that this mission has changed so far. */
  changedFiles: string[];
  /** The last run of the project's own checks. Empty before the first one. */
  checks: { command: string; passed: boolean; output: string }[];
}

/**
 * The body of `POST /v1/chat`. Here and in the answer, a field with a `?` can be missing: the app and the
 * proxy are released apart, so either side can be older than the other.
 */
export interface ProxyChatRequest {
  persona: FusePersonaId;
  /** Without it, the proxy takes the persona's first job. */
  taskType?: ProxyTaskType;
  /** The name the user gave the persona. */
  personaName?: string;
  /** Oldest first. The last one is from the user. */
  messages: ProxyChatMessage[];
  /** Left out for `build`, whose message holds the complete order. */
  sessionState?: ProxySessionState;
  /** A random id of this installation, for the rate limit. It says nothing about the user. */
  clientId?: string;
}

export interface ProxyChatResponse {
  quickReplies?: string[];
  /** For the user, except for `build`: there it holds the files, in the format that the message asked for. */
  reply: string;
  persona: FusePersonaId;
  /** Set when the persona's goal is reached and another one goes on. */
  handoffTo?: FusePersonaId;
  /** Only from the Mentor. */
  goalProgress?: SessionGoalProgress;
  /** Only from the Mentor: what this message adds to the spec. */
  specUpdate?: SpecUpdate;
  /** Only for `direct`, and only when the user asked for work: numbered steps for the build. Without it, nothing is built. */
  buildPlan?: string;
  usage?: { inputTokens: number; outputTokens: number };
}

/**
 * The body of every answer that is not a `ProxyChatResponse`. A slow request has already sent status 200 when
 * it fails, so look for `error` before the status.
 */
export interface ProxyErrorResponse {
  /** For the user. Never names a provider, a model, or a key. */
  error: string;
}

/** The body of `GET /health`. */
export interface ProxyHealth {
  status: 'ok' | 'no-keys';
  /** How many keys each provider can use now. Never the keys. */
  providers: Record<ApiProviderId, number>;
}

/** Validate both hidden notes and responses from independently deployed proxies. */
export function readQuickReplies(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const labels = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const label = item.trim();
    if (label && label.length <= 64 && !/[\r\n]/.test(label)) labels.add(label);
    if (labels.size === 3) break;
  }
  return labels.size ? [...labels] : undefined;
}
