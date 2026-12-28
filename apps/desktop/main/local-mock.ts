import { settings, why } from '../demoQuestions.ts';
import { demoKind } from '../demoKind.ts';
import type { AgentRunner } from '@fuse/agent-core';
import type { ProxyChatRequest, SpecCheckpointId } from '@fuse/shared';

export function useLocalMock(packaged: boolean, flag?: string, url?: string, key?: string): boolean {
  return !packaged && (flag === '1' || !url?.trim() || !key?.trim());
}

export const demoRunner: AgentRunner = {
  id: 'managed-api',
  preflight: async () => null,
  async run({ missionId, runId, emit, signal }) {
    const event = { missionId, runId, runnerId: 'managed-api' as const };
    emit({ ...event, type: 'status', content: 'Simulating the build', timestamp: Date.now() });
    await new Promise(resolve => setTimeout(resolve, 400));
    const text = 'Demo build complete. This simulation shows the build steps. No app files were created.';
    if (!signal.aborted) emit({ ...event, type: 'text', content: text, timestamp: Date.now() });
    emit({ ...event, type: 'done', content: signal.aborted ? 'Stopped' : '', timestamp: Date.now() });
    return signal.aborted ? { status: 'cancelled', text: '' } : { status: 'succeeded', text };
  },
};

/** The saved spec, not the length of the chat, tracks the current decision. */
export const mockChat: typeof fetch = async (_url, init) => {
  const { messages, taskType, sessionState }: ProxyChatRequest = JSON.parse(String(init?.body));
  if (taskType !== 'plan') {
    const reply = taskType === 'direct'
      ? 'Choose Start build to try a simulated build. Demo mode does not create app files.'
      : 'This is a demo. No app files were created or published.';
    return Response.json({ persona: taskType === 'direct' ? 'agent' : 'bot', reply, usage: { inputTokens: 0, outputTokens: 0 } });
  }
  const text = messages.at(-1)?.content.trim() ?? '';
  const spec = sessionState?.spec;
  const answer = (reply: string, quickReplies?: string[], specUpdate?: object) => Response.json({
    persona: 'mentor', reply, quickReplies, specUpdate,
    usage: { inputTokens: Math.ceil(JSON.stringify(messages).length / 4), outputTokens: Math.ceil(reply.length / 4) },
  });
  if (messages.length === 1 && !spec?.idea) {
    return answer(settings('problem', text)[0], settings('problem', text).slice(1), { idea: text, title: text.slice(0, 60) });
  }

  // Older demo conversations never saved the audience or the idea.
  const legacy = !spec?.idea && messages.some(m => m.role === 'assistant' && m.content === 'What is the first thing someone should be able to do?');
  const topic = legacy ? 'pitch' : spec?.currentCheckpoint ?? 'problem';
  if (topic === 'review') {
    return answer('Choose Change beside an answer, or approve your plan to try a demo build.');
  }
  const idea = spec?.idea || messages[0]?.content || '';
  const weather = demoKind(idea) === 'weather';
  const [, first, second, third] = settings(topic, idea);
  const choices = [first, second, third];
  switch (text.toLowerCase().replace(/[?.!]+$/, '')) {
    case 'show me an example':
    case 'give me another answer to my previous message':
      if (weather && topic === 'pitch') {
        return answer('For example, open the app to see the current temperature, how hot it feels and the next few hours at a glance.',
          ['Check current weather', 'Suggest a default', 'What are my options?']);
      }
      return answer(topic === 'pitch' && demoKind(idea) === 'tasks'
        ? `For example, someone taps “${first}” and types “Buy milk”.`
        : `For example, you could pick “${first}” now and try “${second}” later.`,
        [first, 'Suggest a default', 'What are my options?']);
    case 'suggest a default':
      return answer(`I’d start with “${first}” to keep the first version simple. You can pick a different option below.`,
        [first, 'Show me an example', 'What are my options?']);
    case 'what are my options':
      return answer(`You can choose “${first}”, “${second}” or “${third}”. You can also type your own answer.`, choices);
  }
  const previous = messages.at(-2);
  // Corrections can intervene between a proposal and its confirmation.
  const candidate = previous?.role === 'assistant'
    ? previous.content.match(/(?:^|\n\n)Should I save this answer\? “([\s\S]+)” You can also type a replacement\.$/)?.[1]
    : undefined;
  const choice = choices.find(value => value.toLowerCase() === text.toLowerCase());
  const decision = choice || (text === 'Use my answer' ? candidate : undefined);
  if (!decision) {
    if (/\?|？|^(why|how|can|could|what|which|help|explain|maybe|not sure|no|skip|i don.t know|let.s adjust|use my answer)\b/i.test(text)) {
      return answer(why[topic] + ' For a simple first version, try “' + first +
        '”. You can choose below or describe a different approach.', choices);
    }
    if (text.length > 500) return answer('Can you shorten that to 500 characters so the whole decision fits?', choices);
    return answer('Should I save this answer? “' + text + '” You can also type a replacement.',
      ['Use my answer', 'What are my options?', 'Suggest a default']);
  }
  const checkpoints = [{ id: topic, decisions: [decision], complete: true }];
  const prior = legacy ? messages.filter(m => m.role === 'user')[1]?.content : undefined;
  if (prior && !/^(show me|suggest|what are my options)/i.test(prior)) {
    checkpoints.unshift({ id: 'problem', decisions: [prior], complete: true });
  }
  const next = (Object.keys(why) as Exclude<SpecCheckpointId, 'review'>[]).find(id =>
    !checkpoints.some(c => c.id === id) && !spec?.checkpoints[id].completedAt);
  const upcoming = next && settings(next, idea);
  const prompt = upcoming?.[0] ?? 'Check your answers below. Choose Change to fix an answer before you approve the plan.';
  // Keep the generic help buttons for the initial question. Later turns offer direct answers.
  const suggestions = next === 'pitch' && !weather ? undefined : upcoming?.slice(1);
  return answer(prompt, suggestions, {
    idea, checkpoints,
    ...(topic === 'scope' && { mustHaves: [decision] }),
    ...(topic === 'milestones' && { milestones: [{ title: decision, tasks: [decision] }] }),
  });
};
