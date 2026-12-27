import { demoKind } from '../demoKind.ts';
import type { AgentRunner } from '@fuse/agent-core';
import type { ProxyChatRequest, SpecCheckpointId } from '@fuse/shared';

export function useLocalMock(packaged: boolean, flag?: string, url?: string, key?: string): boolean {
  return !packaged && (flag === '1' || !url?.trim() || !key?.trim());
}

type Topic = Exclude<SpecCheckpointId, 'review'>;
const topics: Record<Topic, [string, string, string, string]> = {
  problem: ['Who will use this app?', 'Just me', 'My team', 'Anyone'],
  pitch: ['What should people do when they open the app?', 'Create a new item', 'Try an example', 'Open a saved item'],
  scope: ['What else should the first version include?', 'Edit saved items', 'Search', 'Share a link'],
  journey: ['What should people see when they come back?', 'Their last open item', 'A list of recent items', 'A blank page'],
  brand: ['Which style do you like?', 'Simple and clean', 'Bright and playful', 'Dark and bold'],
  stack: ['Where will people use it?', 'In a web browser', 'On a computer', 'On a phone'],
  integrations: ['Should the app connect to any other services?', 'No other services', 'Calendar', 'Cloud storage'],
  security: ['Who can see saved information?', 'Only the person who saved it', 'Invited teammates', 'Everyone'],
  constraints: ['What should happen without internet?', 'Save a draft', 'Show saved items', 'Ask me to reconnect'],
  milestones: ['What should we try first?', 'Creating an item', 'Saving changes', 'Using the app offline'],
};

const weatherTopics: Partial<typeof topics> = {
  pitch: ['Which forecast should appear first?', 'Check current weather', 'See hourly forecast', 'View weekly outlook'],
  scope: ['Which extra detail would you like to see?', 'Feels-like temperature', 'Wind and humidity', 'Rain alerts'],
  journey: ['Which city should open next time?', 'My last city', 'My current location', 'A city I choose'],
  brand: ['How should the forecast look?', 'Large numbers', 'Weather icons', 'A simple chart'],
  integrations: ['Where should the forecast come from?', 'A weather service', 'Sample data for now', 'My own weather station'],
  security: ['Where should the app save your favorite cities?', 'On this device only', 'In a private account', 'Don’t save them'],
  constraints: ['What should you see when the internet goes out?', 'Last forecast with its time', 'An offline message', 'A retry button'],
  milestones: ['What should we test first?', 'Opening the forecast', 'Changing cities', 'Checking offline weather'],
};

function settings(topic: Topic, idea: string): [string, string, string, string] {
  if (demoKind(idea) === 'weather') {
    if (topic === 'journey' && /dubai/i.test(idea)) {
      return ['Which city should open next time?', 'Always Dubai', 'My last city', 'My current location'];
    }
    return weatherTopics[topic] ?? topics[topic];
  }
  if (demoKind(idea) === 'tasks') {
    if (topic === 'pitch') return ['How should people start their list?', 'Add a task', 'Import a checklist', 'Try a sample list'];
    if (topic === 'scope') return ['What should people be able to do with a task?', 'Set a due date', 'Assign it to someone', 'Add a reminder'];
  }
  return topics[topic];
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
    return answer(topics.problem[0], topics.problem.slice(1), { idea: text, title: text.slice(0, 60) });
  }

  // Older demo conversations never saved the audience or the idea.
  const legacy = !spec?.idea && messages.some(m => m.role === 'assistant' && m.content === 'What is the first thing someone should be able to do?');
  const topic = legacy ? 'pitch' : spec?.currentCheckpoint ?? 'problem';
  if (topic === 'review') {
    return answer('The plan is ready. Open View Spec to review it before locking. The next step is a simulated build.');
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
      return answer(topic === 'pitch'
        ? `For example, someone taps “${first}”, enters a title and saves. They see the new entry immediately.`
        : `For example, you could pick “${first}” now and try “${second}” later.`,
        [first, 'Suggest a default', 'What are my options?']);
    case 'suggest a default':
      return answer(`I’d start with “${first}” to keep the first version simple. You can pick a different option below.`,
        [first, 'Show me an example', 'What are my options?']);
    case 'what are my options':
      return answer(`You can choose “${first}”, “${second}” or “${third}”. You can also type your own answer.`, choices);
  }
  const checkpoints = [{ id: topic, decisions: [text], complete: true }];
  const prior = legacy ? messages.filter(m => m.role === 'user')[1]?.content : undefined;
  if (prior && !/^(show me|suggest|what are my options)/i.test(prior)) {
    checkpoints.unshift({ id: 'problem', decisions: [prior], complete: true });
  }
  const next = (Object.keys(topics) as Topic[]).find(id =>
    !checkpoints.some(c => c.id === id) && !spec?.checkpoints[id].completedAt);
  const upcoming = next && settings(next, idea);
  const prompt = upcoming?.[0] ?? 'Your plan is ready. Review it before starting a simulated build.';
  // Keep the generic help buttons for the initial question. Later turns offer direct answers.
  const suggestions = next === 'pitch' && !weather ? undefined : upcoming?.slice(1);
  return answer(prompt, suggestions, {
    idea, checkpoints,
    ...(topic === 'scope' && { mustHaves: [text] }),
    ...(topic === 'milestones' && { milestones: [{ title: text, tasks: [text] }] }),
  });
};
