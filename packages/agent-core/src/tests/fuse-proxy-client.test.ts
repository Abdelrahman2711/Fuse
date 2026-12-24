import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProxyChatRequest, TokenUsageRecord } from '@fuse/shared';
import { createMissionSpec } from '../mentor/spec-state.ts';
import { createProxyClient, type PersonaRequest } from '../providers/fuse-proxy-client.ts';

const json = (body: object, status = 200) => new Response(`   ${JSON.stringify(body)}`, { status });

function setup(answer: (init: RequestInit) => Promise<Response>, url = 'https://proxy.example/') {
  const calls: { url: string; body: ProxyChatRequest; init: RequestInit }[] = [];
  const usage: TokenUsageRecord[] = [];
  const ask = createProxyClient({
    url,
    clientId: 'c1',
    personaName: () => 'Ada',
    onUsage: (record) => usage.push(record),
    fetch: (address, init = {}) => {
      calls.push({ url: String(address), body: JSON.parse(String(init.body)) as ProxyChatRequest, init });
      return answer(init);
    },
  });
  const say = (request: Partial<PersonaRequest> = {}) =>
    ask({
      missionId: 'm',
      persona: 'mentor',
      taskType: 'plan',
      messages: [{ role: 'user', content: 'hi' }],
      sessionState: null,
      signal: new AbortController().signal,
      ...request,
    });
  return { calls, usage, say };
}

test('"hi" goes to the proxy as it is, and the natural reply comes back as it is', async () => {
  const { calls, usage, say } = setup(async () =>
    json({ reply: 'Hey, good to see you.', persona: 'mentor', usage: { inputTokens: 900, outputTokens: 12 } }),
  );
  assert.deepEqual(await say(), { reply: 'Hey, good to see you.', specUpdate: null, buildPlan: null });
  assert.equal(calls[0]?.url, 'https://proxy.example/v1/chat');
  assert.deepEqual(calls[0]?.body, {
    persona: 'mentor',
    taskType: 'plan',
    personaName: 'Ada',
    messages: [{ role: 'user', content: 'hi' }],
    clientId: 'c1',
  });
  assert.deepEqual(usage, [{ missionId: 'm', persona: 'mentor', inputTokens: 900, outputTokens: 12 }]);
});

test('what the reply brings along is checked before anyone uses it', async () => {
  const { say, usage } = setup(async () =>
    json({ reply: 'Nice.', specUpdate: { title: 'Plants', checkpoints: [{ id: 'nope', decisions: ['x'] }] }, buildPlan: 7, usage: { inputTokens: '1' } }),
  );
  const { specUpdate, buildPlan } = await say();
  assert.deepEqual([specUpdate?.title, specUpdate?.checkpoints, buildPlan, usage], ['Plants', [], null, []]);
});

test('an error in the body counts, whatever the status is, and other failures have a readable reason', async () => {
  const cases: [() => Promise<Response>, RegExp][] = [
    [async () => json({ error: 'Fuse is busy right now.' }), /^Fuse is busy right now\.$/],
    [async () => json({ error: 'Too many messages.' }, 429), /^Too many messages\.$/],
    [async () => new Response('<html>Bad gateway', { status: 502 }), /cannot read/],
    [async () => json({ reply: ' ' }), /cannot read/],
    [() => Promise.reject(new TypeError('fetch failed')), /cannot reach its cloud service/],
  ];
  for (const [answer, reason] of cases) await assert.rejects(setup(answer).say(), { message: reason });
});

test('a cancelled request rejects with the reason of the signal', async () => {
  const controller = new AbortController();
  const { say } = setup(
    ({ signal }) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason));
        controller.abort();
      }),
  );
  await assert.rejects(say({ signal: controller.signal }), { name: 'AbortError' });
});

test('nothing is sent without an address, or without TLS to another computer', async () => {
  const answer = async () => json({ reply: 'x' });
  for (const [url, reason] of [
    ['', /no cloud address/],
    ['http://proxy.example', /https/],
    ['file:///c:/x', /https/],
    ['nonsense', /https/],
  ] as const) {
    const { calls, say } = setup(answer, url);
    await assert.rejects(say(), { message: reason });
    assert.equal(calls.length, 0);
  }
  assert.equal((await setup(answer, 'http://127.0.0.1:8787').say()).reply, 'x');
});

test('a long conversation keeps its newest messages and starts with the user, and a build order is never cut', async () => {
  const { calls, say } = setup(async () => json({ reply: 'x' }));
  const long = Array.from({ length: 100 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `${index}` }) as const);
  await say({ messages: [...long, { role: 'user', content: 'last' }] });
  const sent = calls[0]?.body.messages ?? [];
  assert.ok(sent.length <= 40 && sent[0]?.role === 'user' && sent.at(-1)?.content === 'last');

  const big = { role: 'user', content: 'x'.repeat(60_000) } as const;
  await say({ messages: [big, { role: 'assistant', content: 'ok' }, big] });
  assert.equal(calls[1]?.body.messages.length, 1);

  await say({ persona: 'agent', taskType: 'build', messages: [{ role: 'user', content: 'x'.repeat(200_000) }] });
  assert.equal(calls[2]?.body.messages[0]?.content.length, 200_000);
});

test('the session goes along without the bulk of the check output', async () => {
  const { calls, say } = setup(async () => json({ reply: 'x' }));
  const spec = createMissionSpec({ missionId: 'm', title: 'Plants', idea: '' });
  await say({
    sessionState: { stage: 'verify', spec, files: Array(500).fill('a.ts'), changedFiles: [], checks: [{ command: 'npm test', passed: false, output: `${'x'.repeat(9000)}END` }] },
  });
  const state = calls[0]?.body.sessionState;
  assert.equal(state?.files.length, 200);
  assert.ok(state?.checks[0]?.output.endsWith('END') && state.checks[0].output.length === 3000);
});
