import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOllamaModels } from './status.ts';

test('Ollama lists local models only', () => {
  const tags = {
    models: [
      { name: 'qwen3.5:4b', size: 3324162336 },
      { name: 'big:cloud', size: 300, remote_host: 'https://ollama.com:443' },
      { size: 1 },
    ],
  };
  assert.deepEqual(parseOllamaModels(tags), [{ id: 'qwen3.5:4b', sizeBytes: 3324162336, maxContextTokens: null }]);
  assert.deepEqual(parseOllamaModels({ models: null }), []);
});
