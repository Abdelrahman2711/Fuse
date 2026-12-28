import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mockChat, useLocalMock } from './local-mock.ts';

test('local auth defaults to configured credentials unless explicitly mocked', () => {
  assert.equal(useLocalMock(false), true);
  assert.equal(useLocalMock(false, undefined, 'https://example.test', 'public'), false);
  assert.equal(useLocalMock(false, '1', 'https://example.test', 'public'), true);
  assert.equal(useLocalMock(true, '1'), false);
});

test('existing weather demo can leave the repeated question without losing its audience', async () => {
  const messages = [
    {role:'user',content:'Weather app'},
    {role:'assistant',content:'Who is it for?'},
    {role:'user',content:'Just me'},
    {role:'assistant',content:'What is the first thing someone should be able to do?'},
  ];
  async function send(content: string) {
    messages.push({role:'user',content});
    const response = await mockChat('http://localhost', {body: JSON.stringify({taskType:'plan',messages})});
    const data = await response.json() as import('@fuse/shared').ProxyChatResponse;
    messages.push({role:'assistant',content:data.reply});
    return data;
  }
  assert.match((await send('Show me an example')).reply, /temperature/);
  assert.match((await send('Suggest a default')).reply, /current weather/);
  assert.ok((await send('What are my options?')).quickReplies?.includes('See hourly forecast'));
  const next = await send('See hourly forecast');
  assert.match(next.reply, /What else should the forecast show/);
  assert.deepEqual(next.specUpdate?.checkpoints.map((c: {decisions:string[]}) => c.decisions), [['Just me'], ['See hourly forecast']]);
});

test('questions and custom proposals wait for an explicit decision', async () => {
  const messages = [{role:'user',content:'Task list'}, {role:'assistant',content:'Who will use it?'}];
  async function send(content: string) {
    messages.push({role:'user',content});
    const result = await mockChat('http://localhost', {body: JSON.stringify({taskType:'plan',messages})});
    const data = await result.json() as import('@fuse/shared').ProxyChatResponse;
    messages.push({role:'assistant',content:data.reply});
    return data;
  }
  for (const text of ['Why does this matter?', 'Maybe', 'My class', 'My study group']) {
    assert.ok(!(await send(text)).specUpdate);
  }
  assert.deepEqual((await send('Use my answer')).specUpdate?.checkpoints,
    [{id:'problem',decisions:['My study group'],complete:true}]);
});
