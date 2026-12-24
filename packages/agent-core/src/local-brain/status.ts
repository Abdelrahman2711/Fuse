import { access } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import type {
  HardwareProfile,
  LocalBuildModel,
  LocalEngineStatus,
  LocalModel,
  LocalRuntime,
  LocalRuntimeId,
} from '@fuse/shared';
import { findExecutable } from '../cli.ts';
import { requiredMemory } from '../runners/ollama-runner.ts';
import { availableMemory } from './memory.ts';
import { listBuildModels, recommendEngine } from './routing.ts';

// shortcut: default ports only, read OLLAMA_HOST and MAGNITUDE_PORT when users run custom ones.
const OLLAMA_URL = 'http://127.0.0.1:11434';
const MAGNITUDE_URL = 'http://127.0.0.1:10100';

const SERVER_TIMEOUT_MS = 1500;

interface Detected {
  runtime: LocalRuntime;
  models: LocalModel[];
  runningModelId: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

const numberOrNull = (value: unknown) => (typeof value === 'number' ? value : null);
const textOrNull = (value: unknown) => (typeof value === 'string' ? value : null);

/** Resolves to null when nothing answers, or when the answer is not a JSON object. */
async function getJson(url: string): Promise<Record<string, unknown> | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(SERVER_TIMEOUT_MS) });
    const body: unknown = response.ok ? await response.json() : null;
    return isRecord(body) ? body : null;
  } catch {
    return null;
  }
}

/** Reads Ollama's `/api/tags`. Exported for tests. */
export function parseOllamaModels(tags: Record<string, unknown>): LocalModel[] {
  return (
    records(tags.models)
      // Ollama lists its cloud models too. They are not local.
      .filter(({ name, remote_host }) => typeof name === 'string' && !remote_host)
      .map(({ name, size }) => ({ id: String(name), sizeBytes: numberOrNull(size), maxContextTokens: null }))
  );
}

// Both engines are only looked for: on PATH, on disk, and at their local address. Running even
// `ollama --version` would start a program that the user has not approved.
async function detectOllama(): Promise<Detected> {
  const [path, tags, loaded, version] = await Promise.all([
    findExecutable('ollama'),
    getJson(`${OLLAMA_URL}/api/tags`),
    getJson(`${OLLAMA_URL}/api/ps`),
    getJson(`${OLLAMA_URL}/api/version`),
  ]);
  return {
    runtime: {
      installed: path !== null || tags !== null,
      version: textOrNull(version?.version),
      running: tags !== null,
    },
    models: tags ? parseOllamaModels(tags) : [],
    runningModelId: textOrNull(records(loaded?.models)[0]?.name),
  };
}

async function detectMagnitude(): Promise<Detected> {
  const [path, server] = await Promise.all([findExecutable('magnitude'), getJson(`${MAGNITUDE_URL}/health`)]);
  return {
    runtime: { installed: path !== null || server !== null, version: null, running: server !== null },
    models: [],
    runningModelId: null,
  };
}

/** Looks for the model's manifest, because a stopped Ollama cannot be asked. */
function isOnDisk(modelId: string): Promise<boolean> {
  const [name = '', tag = 'latest'] = modelId.split(':');
  const root = process.env.OLLAMA_MODELS || join(os.homedir(), '.ollama', 'models');
  return access(join(root, 'manifests', 'registry.ollama.ai', 'library', name, tag)).then(
    () => true,
    () => false,
  );
}

/** A model that fits and is already downloaded, else the best one that fits. */
async function chooseBuildModel(ram: HardwareProfile['ram'], downloaded: LocalModel[]): Promise<LocalBuildModel> {
  const choices = await Promise.all(
    listBuildModels(ram).map(async ({ modelId, modelSizeBytes, contextCapTokens }) => ({
      modelId,
      sizeBytes: modelSizeBytes,
      contextTokens: contextCapTokens,
      requiredBytes: requiredMemory({ modelId, modelSizeBytes, contextTokens: contextCapTokens }),
      freeBytes: ram.freeBytes,
      installed: downloaded.some(({ id }) => id === modelId) || (await isOnDisk(modelId)),
    })),
  );
  const fitting = choices.filter(({ requiredBytes }) => requiredBytes <= ram.freeBytes);
  const best = fitting.find(({ installed }) => installed) ?? fitting[0] ?? choices.at(-1);
  if (!best) throw new Error('Fuse knows no local model.');
  return best;
}

/** Starts nothing, and never rejects because an engine is missing, stopped, or broken. */
export async function getLocalEngineStatus(hardware: HardwareProfile): Promise<LocalEngineStatus> {
  const [magnitude, ollama, freeBytes] = await Promise.all([detectMagnitude(), detectOllama(), availableMemory()]);
  const detected: Record<LocalRuntimeId, Detected> = { magnitude, ollama };
  // The scan can be old, and free RAM changes all the time.
  const ram = { ...hardware.ram, freeBytes };
  const recommendation = recommendEngine({ ...hardware, ram });
  // Ollama runs everywhere, so it also covers for a recommended Magnitude that is not installed.
  const engine = [recommendation.runtime, 'ollama' as const].find((id) => detected[id].runtime.installed) ?? 'none';
  return {
    engine,
    runtimes: { magnitude: magnitude.runtime, ollama: ollama.runtime },
    availableModels: engine === 'none' ? [] : detected[engine].models,
    runningModelId: engine === 'none' ? null : detected[engine].runningModelId,
    recommendation,
    buildModel: await chooseBuildModel(ram, ollama.models),
  };
}
