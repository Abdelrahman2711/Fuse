import { labels } from '../demoQuestions.ts';
import { type AskPersona, createMissionSpec, lockMissionSpec, renderMissionSpec } from '@fuse/agent-core';
import {
  applySpecUpdate,
  SPEC_CHECKPOINTS,
  isStageSpecified,
  type LifecycleStage,
  type MentorSession,
  MISSION_MESSAGE_MAX_LENGTH,
  type MissionSpec,
  type ProxyChatMessage,
  type SendMentorMessageInput,
  type StartMentorInput,
} from '@fuse/shared';
import type { MentorTurn, Store } from './db/index.ts';
import { requireText } from './text.ts';

/** Until the Mentor knows what the mission is about. */
const NEW_MISSION_TITLE = 'New mission';
const RESUME_MESSAGE =
  'This mission is from before Fuse wrote specs. Tell me where it stands and what you still want from it, and we will write its spec together.';

interface MentorOptions {
  store: Store;
  ask: AskPersona;
}

interface Turn {
  controller: AbortController;
  ended: Promise<unknown>;
}

const stageOf = (spec: MissionSpec): LifecycleStage => (isStageSpecified(spec, 'plan') ? 'spec' : 'plan');

/** Keeps the conversations with the Mentor and their specs. The user's Send is what lets a message out. */
export function createMentor({ store, ask }: MentorOptions) {
  /** The reply each mission waits for. The null key is the conversation that has no mission yet. */
  const turns = new Map<string | null, Turn>();

  function getSession(missionId: string): MentorSession {
    const mission = store.getMission(missionId);
    if (!store.getSpec(missionId)) {
      // A mission from before Fuse had specs starts the conversation with what it was created from.
      if (mission.status === 'completed') throw new Error('This mission was finished before Fuse had specs.');
      const idea = store.getBrief(missionId)?.idea ?? mission.title;
      const spec = createMissionSpec({ missionId, title: mission.title, idea });
      store.saveMentorTurn(missionId, turnOf(spec, idea, RESUME_MESSAGE), 'plan');
    }
    const saved = store.getSpec(missionId);
    if (!saved) throw new Error('This mission has no spec.');
    return { mission: store.getMission(missionId), ...saved, messages: store.listMentorMessages(missionId) };
  }

  const turnOf = (spec: MissionSpec, text: string, reply: string, quickReplies?: string[]): MentorTurn => ({
    spec,
    markdown: renderMissionSpec(spec),
    messages: [
      { role: 'user', text },
      { role: 'mentor', text: reply, ...(quickReplies && { quickReplies }) },
    ],
  });

  /** Asks for one reply. What it adds to the spec is in the turn, and nothing is saved yet. */
  async function takeTurn(missionId: string | null, spec: MissionSpec, history: ProxyChatMessage[], text: string): Promise<MentorTurn> {
    if (turns.has(missionId)) throw new Error('Wait for the reply first.');
    const controller = new AbortController();
    const asking = ask({
      missionId,
      persona: 'mentor',
      taskType: 'plan',
      messages: [...history, { role: 'user', content: text }],
      sessionState: { stage: stageOf(spec), spec, files: [], changedFiles: [], checks: [] },
      signal: controller.signal,
    });
    turns.set(missionId, { controller, ended: asking });
    try {
      const { reply, specUpdate, quickReplies } = await asking;
      // A reply that arrives together with the cancel must not be saved.
      if (controller.signal.aborted) throw new Error('The message was cancelled.');
      // A provider can return notes even for a help click. Keep the saved choices intact.
      const help = missionId !== null && (/^(show me an example|suggest a default|what are my options|give me another answer to my previous message)[?.!]*$/i.test(text)
        || /[?？]$/.test(text));
      return turnOf(specUpdate && !help ? applySpecUpdate(spec, specUpdate, Date.now()) : spec, text, reply, quickReplies);
    } finally {
      turns.delete(missionId);
    }
  }

  async function cancel(missionId: string | null): Promise<void> {
    const turn = turns.get(missionId);
    turn?.controller.abort(new Error('The message was cancelled.'));
    await turn?.ended.catch(() => {});
  }

  return {
    getSession: async (missionId: string) => getSession(missionId),
    cancel,

    async start({ text, workspacePath }: StartMentorInput): Promise<MentorSession> {
      const message = requireText(text, 'The message', MISSION_MESSAGE_MAX_LENGTH);
      if (!store.listWorkspaces().some(({ path }) => path === workspacePath)) {
        throw new Error('Add this folder as a workspace first.');
      }
      const empty = createMissionSpec({ missionId: '', title: NEW_MISSION_TITLE, idea: '' });
      const turn = await takeTurn(null, empty, [], message);
      const { id } = store.createMission(workspacePath, (missionId) => ({ ...turn, spec: { ...turn.spec, missionId } }));
      // One long message can settle everything that Plan asks for.
      if (stageOf(turn.spec) === 'spec') store.updateMissionStage({ missionId: id, stage: 'spec' });
      return getSession(id);
    },

    async send({ missionId, text }: SendMentorMessageInput): Promise<MentorSession> {
      const message = requireText(text, 'The message', MISSION_MESSAGE_MAX_LENGTH);
      const { spec, messages } = getSession(missionId);
      if (spec.lockedAt !== null) throw new Error('The spec is locked.');
      // A user-authored correction changes only the selected decision, without a model round trip.
      const edit = /^Update decision (\d+)\.(\d+):\s*([\s\S]*)$/.exec(message);
      if (edit) {
        if (turns.has(missionId)) throw new Error('Wait for the reply first.');
        const point = SPEC_CHECKPOINTS[Number(edit[1]) - 1];
        const index = Number(edit[2]) - 1;
        const value = requireText(edit[3], 'The decision', 500);
        if (!point || point.id === 'review') throw new Error('Choose an earlier decision.');
        const state = spec.checkpoints[point.id];
        const old = state.decisions[index];
        if (!old || state.completedAt === null) throw new Error('Choose a confirmed decision.');
        const replace = (item: string) => item === old ? value : item;
        const updated = {
          ...spec,
          checkpoints: { ...spec.checkpoints, [point.id]: {
            ...state, decisions: state.decisions.map((item, i) => i === index ? value : item),
          } },
          ...(point.id === 'scope' && { mustHaves: spec.mustHaves.map(replace), cutList: spec.cutList.map(replace) }),
          ...(point.id === 'milestones' && { milestones: spec.milestones.map(m => ({
            ...m, title: replace(m.title), tasks: m.tasks.map(replace),
          })) }),
        };
        const previous = messages.at(-1);
        const resume = spec.currentCheckpoint === 'review' ? 'Review the updated plan below.'
          : previous?.text.replace(/^Updated [^\n]+\. Your other decisions are unchanged\.\n\n/, '') ?? 'Continue with your current question.';
        const reply = 'Updated ' + labels[point.id] + '. Your other decisions are unchanged.\n\n' + resume;
        store.saveMentorTurn(missionId, turnOf(updated, 'Change my answer for “' + labels[point.id] + '” to “' + value + '”.', reply, previous?.quickReplies), stageOf(updated));
        return getSession(missionId);
      }
      const history = messages.map(({ role, text: content }) => ({ role: role === 'user' ? 'user' : 'assistant', content }) as const);
      const turn = await takeTurn(missionId, spec, history, message);
      store.saveMentorTurn(missionId, turn, stageOf(turn.spec));
      return getSession(missionId);
    },

    async lockSpec(missionId: string): Promise<MentorSession> {
      const { spec } = getSession(missionId);
      if (turns.has(missionId)) throw new Error('Wait for the reply first.');
      const locked = lockMissionSpec(spec, Date.now());
      store.lockSpec(missionId, locked, renderMissionSpec(locked));
      return getSession(missionId);
    },

    /** Ends every reply that is being written. Call it before Fuse quits. */
    async shutdown(): Promise<void> {
      await Promise.all([...turns.keys()].map(cancel));
    },
  };
}
