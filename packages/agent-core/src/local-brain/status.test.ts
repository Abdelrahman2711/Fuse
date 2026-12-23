import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMagnitudeModels, parseOllamaModels } from './status.ts';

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

test('Magnitude lists installed models and the loaded one', () => {
  const model = (modelId: string, acquisitionState: object) => ({ modelId, storageBytes: 5, acquisitionState });
  const list = {
    models: [
      model('a', { _tag: 'Installed', residencyState: { _tag: 'Unloaded' } }),
      model('b', { _tag: 'Installed', residencyState: { _tag: 'Ready' } }),
      model('c', { _tag: 'NotInstalled' }),
    ],
  };
  const { models, runningModelId } = parseMagnitudeModels(list);
  assert.deepEqual(models.map(({ id }) => id), ['a', 'b']);
  assert.equal(runningModelId, 'b');
  assert.deepEqual(parseMagnitudeModels({ error: { code: 'no_service_running' } }), { models: [], runningModelId: null });
});
