import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { test } from 'node:test';
import type { AgentStreamEvent } from '@fuse/shared';
import {
  type OllamaModelChoice,
  checkMemoryHeadroom,
  createOllamaRunner,
} from './ollama-runner.ts';

const GIB = 1024 ** 3;
const MODEL: OllamaModelChoice = {
  modelId: 'qwen3.5:4b',
  modelSizeBytes: 3 * GIB,
  contextTokens: 8192,
};

function startMockServer(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise((resolve, reject) => {
    const server = createServer(handler);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Expected TCP address'));
        return;
      }
      resolve({
        url: `http://127.0.0.1:${address.port}`,
        close: () =>
          new Promise<void>((resClose) => {
            server.closeAllConnections();
            server.close(() => resClose());
          }),
      });
    });
  });
}

function makeRequest(signal = new AbortController().signal) {
  const events: AgentStreamEvent[] = [];
  return {
    events,
    request: {
      missionId: 'm1',
      runId: 'r1',
      prompt: 'Say hi',
      cwd: '.',
      access: 'none' as const,
      signal,
      emit: (event: AgentStreamEvent) => events.push(event),
    },
  };
}

function assertSingleTerminalEvent(events: AgentStreamEvent[], expectedType: 'done' | 'error') {
  const terminals = events
    .map((event, index) => ({ event, index }))
    .filter(({ event }) => event.type === 'done' || event.type === 'error');
  assert.equal(terminals.length, 1, `expected exactly one terminal event, got ${terminals.length}`);
  const terminal = terminals[0];
  assert.ok(terminal);
  assert.equal(terminal.index, events.length - 1, 'terminal event must be last');
  assert.equal(terminal.event.type, expectedType);
}

test('streams a normal chat response, ignores thinking, and sends num_ctx', async () => {
  let receivedBody = '';
  const server = await startMockServer((req, res) => {
    req.on('data', (chunk: Buffer) => {
      receivedBody += chunk.toString('utf8');
    });
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      res.write(`${JSON.stringify({ message: { role: 'assistant', thinking: 'secret thought', content: 'Hel' }, done: false })}\n`);
      res.write(`${JSON.stringify({ message: { role: 'assistant', content: 'lo!' }, done: false })}\n`);
      res.end(`${JSON.stringify({ message: { role: 'assistant', content: '' }, done: true })}\n`);
    });
  });

  try {
    const runner = createOllamaRunner(MODEL, server.url);
    const { events, request } = makeRequest();
    const result = await runner.run(request);

    const parsed = JSON.parse(receivedBody) as {
      model: string;
      stream: boolean;
      messages: { role: string; content: string }[];
      options: { num_ctx: number };
    };
    assert.equal(parsed.model, 'qwen3.5:4b');
    assert.equal(parsed.stream, true);
    assert.deepEqual(parsed.messages, [{ role: 'user', content: 'Say hi' }]);
    assert.equal(parsed.options.num_ctx, 8192);

    assert.deepEqual(result, { status: 'succeeded', text: 'Hello!' });
    assert.equal(events[0]?.type, 'status');
    assert.equal(events.filter((e) => e.type === 'text').map((e) => e.content).join(''), 'Hello!');
    assert.ok(!events.some((e) => e.content.includes('secret thought')));
    assertSingleTerminalEvent(events, 'done');
    assert.equal(events.at(-1)?.content, '');
  } finally {
    await server.close();
  }
});

test('decodes lines and multi-byte UTF-8 characters split across chunks', async () => {
  const payload =
    `${JSON.stringify({ message: { content: 'café 🚀' }, done: false })}\n` +
    `${JSON.stringify({ message: { content: ' ok' }, done: false })}\n` +
    `${JSON.stringify({ message: { content: '' }, done: true })}\n`;
  const bytes = Buffer.from(payload, 'utf8');
  const rocketStart = bytes.indexOf(Buffer.from('🚀', 'utf8'));
  const splitPoints = [rocketStart + 2, payload.indexOf('\n') + 5];

  const server = await startMockServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    res.write(bytes.subarray(0, splitPoints[0]));
    setTimeout(() => {
      res.write(bytes.subarray(splitPoints[0], splitPoints[1]));
      setTimeout(() => {
        res.end(bytes.subarray(splitPoints[1]));
      }, 10);
    }, 10);
  });

  try {
    const runner = createOllamaRunner(MODEL, server.url);
    const { events, request } = makeRequest();
    const result = await runner.run(request);

    assert.deepEqual(result, { status: 'succeeded', text: 'café 🚀 ok' });
    assert.equal(events.filter((e) => e.type === 'text').map((e) => e.content).join(''), 'café 🚀 ok');
    assertSingleTerminalEvent(events, 'done');
  } finally {
    await server.close();
  }
});

test('cancels in the middle of a stream and emits done with Stopped', async () => {
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  const server = await startMockServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    res.write(`${JSON.stringify({ message: { content: 'First ' }, done: false })}\n`);
    holdTimer = setTimeout(() => {
      if (!res.destroyed) {
        res.end(`${JSON.stringify({ message: { content: 'Never' }, done: true })}\n`);
      }
    }, 5000);
  });

  try {
    const controller = new AbortController();
    const runner = createOllamaRunner(MODEL, server.url);
    const { events, request } = makeRequest(controller.signal);

    setTimeout(() => controller.abort(), 120);
    const result = await runner.run(request);

    assert.deepEqual(result, { status: 'cancelled', text: '' });
    assertSingleTerminalEvent(events, 'done');
    assert.equal(events.at(-1)?.content, 'Stopped');
  } finally {
    if (holdTimer) clearTimeout(holdTimer);
    await server.close();
  }
});

test('handles a signal that is already aborted before running', async () => {
  const controller = new AbortController();
  controller.abort();
  const runner = createOllamaRunner(MODEL, 'http://127.0.0.1:1');
  const { events, request } = makeRequest(controller.signal);

  const result = await runner.run(request);
  assert.deepEqual(result, { status: 'cancelled', text: '' });
  assertSingleTerminalEvent(events, 'done');
  assert.equal(events.at(-1)?.content, 'Stopped');
});

test('turns HTTP 404 into an ollama pull hint', async () => {
  const server = await startMockServer((_req, res) => {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: `model '${MODEL.modelId}' not found` }));
  });

  try {
    const runner = createOllamaRunner(MODEL, server.url);
    const { events, request } = makeRequest();
    const result = await runner.run(request);

    assert.deepEqual(result, { status: 'failed', text: '' });
    assertSingleTerminalEvent(events, 'error');
    assert.match(events.at(-1)?.content ?? '', /ollama pull qwen3\.5:4b/);
  } finally {
    await server.close();
  }
});

test('turns an error object inside the stream into an error event', async () => {
  const server = await startMockServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    res.write(`${JSON.stringify({ message: { content: 'Partial' }, done: false })}\n`);
    res.end(`${JSON.stringify({ error: 'out of memory' })}\n`);
  });

  try {
    const runner = createOllamaRunner(MODEL, server.url);
    const { events, request } = makeRequest();
    const result = await runner.run(request);

    assert.deepEqual(result, { status: 'failed', text: '' });
    assertSingleTerminalEvent(events, 'error');
    assert.match(events.at(-1)?.content ?? '', /out of memory/i);
  } finally {
    await server.close();
  }
});

test('errors when a stream ends without done: true', async () => {
  const server = await startMockServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    res.end(`${JSON.stringify({ message: { content: 'Cut off' }, done: false })}\n`);
  });

  try {
    const runner = createOllamaRunner(MODEL, server.url);
    const { events, request } = makeRequest();
    const result = await runner.run(request);

    assert.deepEqual(result, { status: 'failed', text: '' });
    assertSingleTerminalEvent(events, 'error');
    assert.match(events.at(-1)?.content ?? '', /closed the stream before finishing/i);
  } finally {
    await server.close();
  }
});

test('errors cleanly when the server is not running', async () => {
  const server = await startMockServer((_req, res) => res.end());
  const closedUrl = server.url;
  await server.close();

  const runner = createOllamaRunner(MODEL, closedUrl);
  const { events, request } = makeRequest();
  const result = await runner.run(request);

  assert.deepEqual(result, { status: 'failed', text: '' });
  assertSingleTerminalEvent(events, 'error');
  const message = events.at(-1)?.content ?? '';
  assert.match(message, /hardware drawer/i);
  assert.ok(!/fetch failed/i.test(message));
});

test('checks memory headroom on both sides of the required limit', () => {
  const weights = 3 * GIB;
  const context = 8192 * 32_768;
  const buffer = 3 * GIB;
  const exactRequired = weights + context + buffer;

  assert.equal(checkMemoryHeadroom(MODEL, exactRequired), null);

  const warning = checkMemoryHeadroom(MODEL, exactRequired - 1);
  assert.ok(warning !== null);
  assert.equal(warning.modelId, MODEL.modelId);
  assert.equal(warning.requiredBytes, exactRequired);
  assert.equal(warning.availableBytes, exactRequired - 1);
  assert.match(warning.message, /\d+\.\d+ GB/);

  const unknownSizeWarning = checkMemoryHeadroom(
    { modelId: 'custom:latest', modelSizeBytes: null, contextTokens: 4096 },
    1 * GIB,
  );
  assert.ok(unknownSizeWarning !== null);
  assert.ok(unknownSizeWarning.requiredBytes > 7 * GIB);
});
