import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type AgentRunner,
  createMentorEngine,
  createMissionSpec,
  isClaudeCommand,
  lockMissionSpec,
  type MentorProvider,
  renderMissionSpec,
} from '@fuse/agent-core';
import {
  type BuildEngineType,
  type EngineConfig,
  isStageSpecified,
  type MentorSession,
  MISSION_MESSAGE_MAX_LENGTH,
  MISSION_TITLE_MAX_LENGTH,
  type MissionSession,
  type MissionSpec,
  type SendMentorMessageInput,
  type SetMentorEngineInput,
  type StartMentorInput,
} from '@fuse/shared';
import type { MentorTurn, Store } from './db/index.ts';
import { readEngineConfig, requireInstalled, TALK_ONLY } from './engines.ts';
import { requireText } from './text.ts';

/** Long enough for a local model that has to load first. */
const REPLY_TIMEOUT_MS = 180_000;

interface MentorOptions {
  store: Store;
  /** Rejects with a readable Error when the engine cannot run now. */
  createRunner(config: EngineConfig): Promise<AgentRunner>;
}

interface Turn {
  engine: BuildEngineType | null;
  controller: AbortController;
  ended: Promise<unknown>;
}

/** Keeps the mentor conversations and their specs. It talks with an engine only after the user linked one. */
export function createMentor({ store, createRunner }: MentorOptions) {
  /** The turn each mission waits for. */
  const turns = new Map<string, Turn>();

  /** Lets a linked engine write one answer, in an empty folder and without tools. */
  function createProvider(config: EngineConfig, missionId: string): MentorProvider {
    return {
      engine: config.engine,
      async complete(prompt, cancelled) {
        const runner = await createRunner(config);
        const warning = await runner.preflight();
        if (warning) throw new Error(warning.message);
        const cwd = await mkdtemp(join(tmpdir(), 'fuse-mentor-'));
        const timeout = AbortSignal.timeout(REPLY_TIMEOUT_MS);
        let failure = 'The engine gave no answer.';
        try {
          const { status, text } = await runner.run({
            missionId,
            runId: '',
            prompt,
            cwd,
            access: 'none',
            signal: AbortSignal.any([cancelled, timeout]),
            emit(event) {
              if (event.type === 'error') failure = event.content;
            },
          });
          if (timeout.aborted) throw new Error('The engine took too long to answer.');
          if (status !== 'succeeded') throw new Error(failure);
          return text;
        } finally {
          await rm(cwd, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
        }
      },
    };
  }

  /** The mentor's first message, which no engine writes. */
  function openConversation(spec: MissionSpec): MentorTurn {
    const checkpointId = spec.currentCheckpoint;
    return {
      spec,
      markdown: renderMissionSpec(spec),
      messages: [
        { role: 'user', text: spec.idea, checkpointId, source: null, fallbackReason: null },
        {
          role: 'mentor',
          text: createMentorEngine(null).open(spec),
          checkpointId,
          source: 'guided',
          fallbackReason: null,
        },
      ],
    };
  }

  function getSession(missionId: string): MentorSession {
    const mission = store.getMission(missionId);
    if (!store.getSpec(missionId)) {
      // A mission from before Fuse had specs starts the conversation with what it was created from.
      if (mission.status === 'completed') throw new Error('This mission was finished before Fuse had specs.');
      const idea = store.getBrief(missionId)?.idea ?? mission.title;
      store.saveMentorTurn(missionId, openConversation(createMissionSpec({ missionId, title: mission.title, idea })), 'plan');
    }
    const saved = store.getSpec(missionId);
    if (!saved) throw new Error('This mission has no spec.');
    return {
      mission: store.getMission(missionId),
      ...saved,
      messages: store.listMentorMessages(missionId),
      engine: store.getEngine(missionId, 'mentor')?.config.engine ?? null,
    };
  }

  /** Rejects when the spec can no longer change, or when the mentor is still answering. */
  function requireOpen(missionId: string): MentorSession {
    const session = getSession(missionId);
    if (session.spec.lockedAt !== null) throw new Error('The spec is locked.');
    if (turns.has(missionId)) throw new Error('Wait until the mentor has answered.');
    return session;
  }

  async function takeTurn(
    { mission, spec, messages }: MentorSession,
    text: string,
    config: EngineConfig | null,
    signal: AbortSignal,
  ): Promise<void> {
    const engine = createMentorEngine(config && createProvider(config, mission.id));
    const result = await engine.takeTurn({ spec, messages, userText: text, signal });
    if (signal.aborted) throw new Error('The message was cancelled.');
    store.saveMentorTurn(
      mission.id,
      {
        spec: result.spec,
        markdown: result.markdown,
        messages: [
          { role: 'user', text, checkpointId: spec.currentCheckpoint, source: null, fallbackReason: null },
          {
            role: 'mentor',
            text: result.reply,
            checkpointId: result.spec.currentCheckpoint,
            source: result.source,
            fallbackReason: result.fallbackReason,
          },
        ],
      },
      isStageSpecified(result.spec, 'plan') ? 'spec' : 'plan',
    );
  }

  async function cancel(missionId: string): Promise<void> {
    const turn = turns.get(missionId);
    turn?.controller.abort();
    await turn?.ended.catch(() => {});
  }

  return {
    getSession: async (missionId: string) => getSession(missionId),
    cancel,

    async start({ title, idea, workspacePath }: StartMentorInput): Promise<MentorSession> {
      const missionTitle = requireText(title, 'The mission title', MISSION_TITLE_MAX_LENGTH);
      const text = requireText(idea, 'The idea', MISSION_MESSAGE_MAX_LENGTH);
      const mission: MissionSession = store.createMission(missionTitle, workspacePath, (missionId) =>
        openConversation(createMissionSpec({ missionId, title: missionTitle, idea: text })),
      );
      return getSession(mission.id);
    },

    async send({ missionId, text }: SendMentorMessageInput): Promise<MentorSession> {
      const message = requireText(text, 'The message', MISSION_MESSAGE_MAX_LENGTH);
      const session = requireOpen(missionId);
      const link = store.getEngine(missionId, 'mentor');
      const controller = new AbortController();
      const ended = takeTurn(session, message, link?.config ?? null, controller.signal);
      turns.set(missionId, { engine: session.engine, controller, ended });
      try {
        await ended;
      } finally {
        turns.delete(missionId);
      }
      return getSession(missionId);
    },

    /** The approval has all three permissions off. Null withdraws it. */
    async setEngine({ missionId, config }: SetMentorEngineInput): Promise<MentorSession> {
      requireOpen(missionId);
      if (config === null) {
        store.revokeEngine(missionId, 'mentor');
      } else {
        const known = readEngineConfig(config);
        if (known.engine === 'mcp' && !isClaudeCommand(known.command)) {
          throw new Error('Fuse can only link Claude Code, OpenCode, Local Brain, or Fuse Managed API to a conversation.');
        }
        await requireInstalled(known, store);
        store.grantEngine(missionId, 'mentor', known, TALK_ONLY);
      }
      return getSession(missionId);
    },

    async lockSpec(missionId: string): Promise<MentorSession> {
      const { spec } = requireOpen(missionId);
      const locked = lockMissionSpec(spec, Date.now());
      store.lockSpec(missionId, locked, renderMissionSpec(locked));
      return getSession(missionId);
    },

    /** True while an engine of this kind writes a reply. */
    isAnswering: (engine: BuildEngineType): boolean => [...turns.values()].some((turn) => turn.engine === engine),

    /** Ends every reply that is being written. Call it before Fuse quits. */
    async shutdown(): Promise<void> {
      await Promise.all([...turns.keys()].map(cancel));
    },
  };
}

export type Mentor = ReturnType<typeof createMentor>;
