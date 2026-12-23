import type {
  HardwareProfile,
  LocalEngineStatus,
  LocalModel,
  LocalRuntime,
  LocalRuntimeId,
} from '@fuse/shared';
import { findExecutable, runCommand } from '../cli.ts';
import { recommendEngine } from './routing.ts';

// shortcut: default ports only, read OLLAMA_HOST and MAGNITUDE_PORT when users run custom ones.
const OLLAMA_URL = 'http://127.0.0.1:11434';
const MAGNITUDE_URL = 'http://127.0.0.1:10100';

const SERVER_TIMEOUT_MS = 1500;
const CLI_TIMEOUT_MS = 5000;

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

async function readVersion(path: string): Promise<string | null> {
  const output = await runCommand(path, ['--version'], CLI_TIMEOUT_MS);
  return /\d+\.\d+\.\d+[\w.-]*/.exec(output ?? '')?.[0] ?? null;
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

/** Reads `magnitude models list --json`. Exported for tests. */
export function parseMagnitudeModels(list: unknown): Pick<Detected, 'models' | 'runningModelId'> {
  const installed = records(isRecord(list) ? list.models : null).flatMap((model) => {
    const state = model.acquisitionState;
    if (typeof model.modelId !== 'string' || !isRecord(state) || !isRecord(state.residencyState)) return [];
    return [
      { id: model.modelId, sizeBytes: numberOrNull(model.storageBytes), ready: state.residencyState._tag === 'Ready' },
    ];
  });
  return {
    models: installed.map(({ id, sizeBytes }) => ({ id, sizeBytes, maxContextTokens: null })),
    runningModelId: installed.find(({ ready }) => ready)?.id ?? null,
  };
}

// The CLIs' own list commands can start Ollama's background app, so ask its server instead.
async function detectOllama(): Promise<Detected> {
  const [path, tags, loaded] = await Promise.all([
    findExecutable('ollama'),
    getJson(`${OLLAMA_URL}/api/tags`),
    getJson(`${OLLAMA_URL}/api/ps`),
  ]);
  const runningModel = records(loaded?.models)[0]?.name;
  return {
    runtime: {
      installed: path !== null || tags !== null,
      version: path && (await readVersion(path)),
      running: tags !== null,
    },
    models: tags ? parseOllamaModels(tags) : [],
    runningModelId: typeof runningModel === 'string' ? runningModel : null,
  };
}

async function detectMagnitude(): Promise<Detected> {
  const [path, server] = await Promise.all([findExecutable('magnitude'), getJson(`${MAGNITUDE_URL}/health`)]);
  const [version, list] = await Promise.all([
    path && readVersion(path),
    path && server && runCommand(path, ['models', 'list', '--json'], CLI_TIMEOUT_MS),
  ]);
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(list ?? '');
  } catch {
    // Stopped, or a Magnitude version with another output format: report no models.
  }
  return {
    runtime: { installed: path !== null || server !== null, version, running: server !== null },
    ...parseMagnitudeModels(parsed),
  };
}

/** Never rejects because an engine is missing, stopped, or broken. */
export async function getLocalEngineStatus(hardware: HardwareProfile): Promise<LocalEngineStatus> {
  const [magnitude, ollama] = await Promise.all([detectMagnitude(), detectOllama()]);
  const detected: Record<LocalRuntimeId, Detected> = { magnitude, ollama };
  const recommendation = recommendEngine(hardware);
  // Ollama runs everywhere, so it also covers for a recommended Magnitude that is not installed.
  const engine = [recommendation.runtime, 'ollama' as const].find((id) => detected[id].runtime.installed) ?? 'none';
  return {
    engine,
    runtimes: { magnitude: magnitude.runtime, ollama: ollama.runtime },
    availableModels: engine === 'none' ? [] : detected[engine].models,
    runningModelId: engine === 'none' ? null : detected[engine].runningModelId,
    recommendation,
  };
}
