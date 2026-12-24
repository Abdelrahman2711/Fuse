import {
  DEFAULT_PERSONAS,
  FUSE_PERSONA_IDS,
  type FusePersonaId,
  LIFECYCLE_STAGES,
  type MissionSpec,
  PERSONA_NAME_MAX_LENGTH,
  type ProxyChatMessage,
  type ProxySessionState,
  type ProxyTaskType,
  readSpecUpdate,
  SPEC_CHECKPOINTS,
} from '@fuse/shared';

/** The first one is the persona's default. */
const PERSONA_TASKS: Record<FusePersonaId, readonly [ProxyTaskType, ...ProxyTaskType[]]> = {
  mentor: ['plan'],
  agent: ['direct', 'build'],
  bot: ['verify', 'ship'],
};

const MAX_MESSAGES = 60;
const MAX_CLIENT_ID_CHARS = 64;
const MAX_PATHS = 200;
const MAX_CHECKS = 10;
/** A build order brings the project's files with it. */
const MAX_CHARS = { build: 300_000, talk: 100_000 };

export interface ChatRequest {
  persona: FusePersonaId;
  task: ProxyTaskType;
  personaName: string;
  messages: ProxyChatMessage[];
  state: ProxySessionState | null;
  clientId: string | null;
}

export class BadRequest extends Error {}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
const paths = (value: unknown): string[] => listOf(value).map(textOf).filter(Boolean).slice(0, MAX_PATHS);

/** Builds a spec from what is known to be one, so nothing unexpected gets into a prompt. */
function readSpec(value: unknown): MissionSpec {
  if (!isObject(value) || !isObject(value.checkpoints)) throw new BadRequest('sessionState.spec is not a spec.');
  const known = value.checkpoints;
  const text = readSpecUpdate({
    ...value,
    checkpoints: SPEC_CHECKPOINTS.map(({ id }) => {
      const state = known[id];
      if (!isObject(state) || !Array.isArray(state.decisions)) throw new BadRequest(`sessionState.spec has no ${id}.`);
      return { id, decisions: state.decisions };
    }),
  });
  const checkpoint = (id: (typeof SPEC_CHECKPOINTS)[number]['id']) => {
    const state = known[id];
    const completedAt = isObject(state) && typeof state.completedAt === 'number' ? state.completedAt : null;
    return { decisions: text?.checkpoints.find((item) => item.id === id)?.decisions ?? [], completedAt };
  };
  return {
    missionId: '',
    title: text?.title ?? '',
    idea: text?.idea ?? '',
    checkpoints: {
      problem: checkpoint('problem'),
      pitch: checkpoint('pitch'),
      scope: checkpoint('scope'),
      journey: checkpoint('journey'),
      brand: checkpoint('brand'),
      stack: checkpoint('stack'),
      integrations: checkpoint('integrations'),
      security: checkpoint('security'),
      constraints: checkpoint('constraints'),
      milestones: checkpoint('milestones'),
      review: checkpoint('review'),
    },
    currentCheckpoint: SPEC_CHECKPOINTS.find(({ id }) => id === value.currentCheckpoint)?.id ?? 'problem',
    mustHaves: text?.mustHaves ?? [],
    cutList: text?.cutList ?? [],
    milestones: text?.milestones ?? [],
    lockedAt: typeof value.lockedAt === 'number' ? value.lockedAt : null,
  };
}

function readState(value: unknown): ProxySessionState | null {
  if (value === undefined || value === null) return null;
  const stage = isObject(value) ? LIFECYCLE_STAGES.find((known) => known === value.stage) : undefined;
  if (!isObject(value) || !stage) throw new BadRequest('sessionState has no known stage.');
  return {
    stage,
    spec: readSpec(value.spec),
    files: paths(value.files),
    changedFiles: paths(value.changedFiles),
    checks: listOf(value.checks)
      .flatMap((check) =>
        isObject(check) ? [{ command: textOf(check.command), passed: check.passed === true, output: textOf(check.output) }] : [],
      )
      .slice(0, MAX_CHECKS),
  };
}

/** Reads the body of `POST /v1/chat`. Throws a `BadRequest` that says what is wrong with it. */
export function readChatRequest(value: unknown): ChatRequest {
  if (!isObject(value)) throw new BadRequest('The body is not a JSON object.');
  const persona = FUSE_PERSONA_IDS.find((id) => id === value.persona);
  if (!persona) throw new BadRequest('That persona does not exist.');
  const tasks = PERSONA_TASKS[persona];
  const task = value.taskType === undefined || value.taskType === null ? tasks[0] : tasks.find((known) => known === value.taskType);
  if (!task) throw new BadRequest('That persona has no such taskType.');

  // The system prompt is the proxy's own, so a system message from outside goes nowhere.
  const messages = listOf(value.messages).flatMap((message): ProxyChatMessage[] => {
    if (!isObject(message) || typeof message.content !== 'string' || !message.content.trim()) return [];
    return message.role === 'user' || message.role === 'assistant' ? [{ role: message.role, content: message.content }] : [];
  });
  if (messages.at(-1)?.role !== 'user') throw new BadRequest('The last message has to come from the user.');
  if (messages.length > MAX_MESSAGES) throw new BadRequest(`Send at most ${MAX_MESSAGES} messages.`);
  const chars = messages.reduce((sum, { content }) => sum + content.length, 0);
  const maxChars = task === 'build' ? MAX_CHARS.build : MAX_CHARS.talk;
  if (chars > maxChars) throw new BadRequest(`Send at most ${maxChars} characters.`);

  const name = textOf(value.personaName).replace(/[\s\p{Cc}]+/gu, ' ').trim();
  const clientId = textOf(value.clientId);
  return {
    persona,
    task,
    personaName: name && name.length <= PERSONA_NAME_MAX_LENGTH ? name : DEFAULT_PERSONAS[persona].defaultName,
    messages,
    state: readState(value.sessionState),
    clientId: clientId && clientId.length <= MAX_CLIENT_ID_CHARS ? clientId : null,
  };
}
