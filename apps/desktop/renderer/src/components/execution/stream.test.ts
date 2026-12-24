import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AgentStreamEvent, AgentStreamEventType } from '@fuse/shared';
import { groupEvents } from './stream.ts';

const event = (type: AgentStreamEventType, content: string, filePath?: string): AgentStreamEvent => ({
  missionId: 'm',
  runId: 'r',
  runnerId: 'claude',
  type,
  content,
  timestamp: 1,
  ...(filePath === undefined ? {} : { filePath }),
});

const asStep = (text: string) => {
  const [content = '', filePath = null] = text.split(' ');
  return { content, filePath };
};

test('text is joined, steps are grouped, and a diff replaces the step that announced it', () => {
  assert.deepEqual(
    groupEvents([
      event('status', 'Working'),
      event('text', 'Hel'),
      event('text', 'lo'),
      event('tool_use', 'Read', 'a.ts'),
      event('tool_use', 'Read', 'b.ts'),
      event('tool_use', 'Edit', 'b.ts'),
      event('tool_use', 'Write', 'c.ts'),
      event('diff', '@@ b', 'b.ts'),
      event('tool_use', 'Edit', 'd.ts'),
      event('diff', '@@ d', 'd.ts'),
      event('tool_use', 'npm test'),
      event('terminal', 'ok'),
      event('done', 'Stopped'),
    ]),
    [
      { kind: 'steps', steps: [{ content: 'Working', filePath: null }] },
      { kind: 'text', content: 'Hello' },
      { kind: 'steps', steps: ['Read a.ts', 'Read b.ts', 'Write c.ts'].map(asStep) },
      { kind: 'diff', action: 'Edit', filePath: 'b.ts', content: '@@ b' },
      { kind: 'diff', action: 'Edit', filePath: 'd.ts', content: '@@ d' },
      { kind: 'steps', steps: [{ content: 'npm test', filePath: null }] },
      { kind: 'terminal', content: 'ok' },
    ],
  );
});
