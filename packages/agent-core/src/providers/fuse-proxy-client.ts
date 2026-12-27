import {
  type FusePersonaId,
  type ProxyChatMessage,
  type ProxyChatRequest,
  type ProxySessionState,
  type ProxyTaskType,
  readQuickReplies,
  readSpecUpdate,
  type SpecUpdate,
  type TokenUsageRecord,
} from '@fuse/shared';

/** What the proxy accepts for a conversation, with room to spare. A build order has a limit of its own. */
const MAX_TALK_MESSAGES = 40;
const MAX_TALK_CHARS = 90_000;
const MAX_CHECK_CHARS = 3000;
const MAX_PATHS = 200;
/** A little more than the proxy gives itself, so its own error arrives first. */
const TIMEOUT_MS = { build: 630_000, talk: 165_000 };

export interface PersonaRequest {
  /** For the usage ledger. Null for a conversation that has no mission yet. */
  missionId: string | null;
  persona: FusePersonaId;
  taskType: ProxyTaskType;
  /** Oldest first. The last one is from the user. */
  messages: ProxyChatMessage[];
  /** Null for `build`, whose message holds the complete order. */
  sessionState: ProxySessionState | null;
  signal: AbortSignal;
}

export interface PersonaReply {
  reply: string;
  quickReplies?: string[];
  specUpdate: SpecUpdate | null;
  /** Set when the user asked for work. */
  buildPlan: string | null;
}

/** Rejects with a readable Error, or with the reason of the signal when it is aborted. */
export type AskPersona = (request: PersonaRequest) => Promise<PersonaReply>;

export interface ProxyClientOptions {
  /** The address of the proxy. Empty when this build has none. */
  url: string;
  /** A random id of this installation. */
  clientId: string;
  personaName(id: FusePersonaId): string;
  onUsage(usage: TokenUsageRecord): void;
  /** For tests. */
  fetch?: typeof fetch;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** The address of `POST /v1/chat`. Only a proxy on this PC may do without TLS. */
function chatAddress(url: string): URL {
  if (!url.trim()) {
    throw new Error('This copy of Fuse has no cloud address. Set VITE_FUSE_PROXY_URL in apps/desktop/.env, then start Fuse again.');
  }
  const address = URL.canParse(url) ? new URL(url) : null;
  const isLocal = address !== null && ['localhost', '127.0.0.1'].includes(address.hostname);
  if (address === null || (address.protocol !== 'https:' && !(isLocal && address.protocol === 'http:'))) {
    throw new Error('The cloud address in VITE_FUSE_PROXY_URL has to start with https://.');
  }
  return new URL('/v1/chat', address);
}

/** The newest messages that fit. Some models want the first one to come from the user. */
function trimTalk(messages: ProxyChatMessage[]): ProxyChatMessage[] {
  let left = MAX_TALK_CHARS;
  let start = messages.length;
  while (start > 0 && messages.length - start < MAX_TALK_MESSAGES) {
    left -= messages[start - 1]?.content.length ?? 0;
    if (left < 0) break;
    start -= 1;
  }
  const recent = messages.slice(start);
  const first = recent.findIndex(({ role }) => role === 'user');
  return first < 0 ? messages.slice(-1) : recent.slice(first);
}

const trimState = (state: ProxySessionState): ProxySessionState => ({
  ...state,
  files: state.files.slice(0, MAX_PATHS),
  changedFiles: state.changedFiles.slice(0, MAX_PATHS),
  checks: state.checks.map(({ command, passed, output }) => ({ command, passed, output: output.slice(-MAX_CHECK_CHARS) })),
});

/** Talks to the personas behind Fuse's cloud proxy. Which model answers is the proxy's own business. */
export function createProxyClient(options: ProxyClientOptions): AskPersona {
  const send = options.fetch ?? fetch;
  return async ({ missionId, persona, taskType, messages, sessionState, signal }) => {
    const address = chatAddress(options.url);
    const isBuild = taskType === 'build';
    const timeout = AbortSignal.timeout(isBuild ? TIMEOUT_MS.build : TIMEOUT_MS.talk);
    const request: ProxyChatRequest = {
      persona,
      taskType,
      personaName: options.personaName(persona),
      messages: isBuild ? messages : trimTalk(messages),
      clientId: options.clientId,
      ...(sessionState && { sessionState: trimState(sessionState) }),
    };

    let text: string;
    try {
      const response = await send(address, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
        redirect: 'error',
        signal: AbortSignal.any([signal, timeout]),
      });
      text = await response.text();
    } catch (error) {
      signal.throwIfAborted();
      if (timeout.aborted) throw new Error('Fuse took too long to answer. Send it again.', { cause: error });
      throw new Error('Fuse cannot reach its cloud service. Check your connection, then send it again.', { cause: error });
    }

    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      // Not from the proxy. The check below says so.
    }
    // A slow request has sent status 200 before it failed, so the body decides.
    if (isObject(body) && typeof body.error === 'string' && body.error) throw new Error(body.error);
    if (!isObject(body) || typeof body.reply !== 'string' || !body.reply.trim()) {
      throw new Error('Fuse got an answer that it cannot read. Send it again.');
    }
    const quickReplies = readQuickReplies(body.quickReplies);
    const { reply, usage, specUpdate, buildPlan } = body;
    if (isObject(usage) && isCount(usage.inputTokens) && isCount(usage.outputTokens)) {
      options.onUsage({
        missionId,
        persona,
        inputTokens: Math.round(usage.inputTokens),
        outputTokens: Math.round(usage.outputTokens),
      });
    }
    return {
      reply,
      ...(quickReplies && { quickReplies }),
      specUpdate: readSpecUpdate(specUpdate),
      buildPlan: typeof buildPlan === 'string' ? buildPlan.trim() || null : null,
    };
  };
}
