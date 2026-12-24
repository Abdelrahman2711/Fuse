import { type ChildProcess, execFile, spawn } from 'node:child_process';
import type { AgentStreamEvent, LowMemoryWarning } from '@fuse/shared';
import { findExecutable } from '../cli.ts';
import { availableMemory } from '../local-brain/memory.ts';
import { describeProject, parseFiles, writeFiles } from './file-writer.ts';
import type { AgentRunner, RunRequest, RunResult } from './types.ts';

const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
const GIB = 1024 ** 3;
const SAFETY_BUFFER_BYTES = 3 * GIB;
/** Code has about three characters per token. Half of the context is kept for the answer. */
const PROMPT_CHARS_PER_CONTEXT_TOKEN = 1.5;
// Upper KV-cache estimate per token from routing.ts (qwen3.5:4b at 16-bit precision).
const KV_CACHE_BYTES_PER_TOKEN = 32_768;
// Cautious default when Ollama does not report a model's weight size (covers ~4B quantized weights).
const UNKNOWN_MODEL_SIZE_BYTES = 4 * GIB;
const TEXT_FLUSH_MS = 80;
const PROBE_TIMEOUT_MS = 1500;
// The first start after a boot can take 20 seconds on a busy PC.
const START_TIMEOUT_MS = 60_000;
const STOP_TIMEOUT_MS = 10_000;
const POLL_INTERVAL_MS = 250;

export interface OllamaModelChoice {
  modelId: string;
  /** Null when Ollama did not report it. */
  modelSizeBytes: number | null;
  /** Sent as `options.num_ctx`. */
  contextTokens: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const formatGb = (bytes: number): string => `${(bytes / GIB).toFixed(1)} GB`;

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const cleanErrorText = (text: string): string =>
  text.replace(/\s+/g, ' ').trim();

/** Model weights, KV cache, and a 3 GiB safety buffer. */
export function requiredMemory(model: OllamaModelChoice): number {
  const weightsBytes = model.modelSizeBytes ?? UNKNOWN_MODEL_SIZE_BYTES;
  return weightsBytes + Math.max(0, model.contextTokens) * KV_CACHE_BYTES_PER_TOKEN + SAFETY_BUFFER_BYTES;
}

export function checkMemoryHeadroom(
  model: OllamaModelChoice,
  availableBytes: number,
): LowMemoryWarning | null {
  const requiredBytes = requiredMemory(model);
  if (availableBytes >= requiredBytes) return null;
  return {
    modelId: model.modelId,
    requiredBytes,
    availableBytes,
    message: `${model.modelId} needs ${formatGb(requiredBytes)} free RAM, but only ${formatGb(availableBytes)} is available; close other apps or pick a smaller model`,
  };
}

function bufferOnlyWarning(modelId: string, availableBytes: number): LowMemoryWarning | null {
  if (availableBytes >= SAFETY_BUFFER_BYTES) return null;
  return {
    modelId,
    requiredBytes: SAFETY_BUFFER_BYTES,
    availableBytes,
    message: `${modelId} needs ${formatGb(SAFETY_BUFFER_BYTES)} free RAM headroom, but only ${formatGb(availableBytes)} is available; close other apps before running`,
  };
}

async function isModelLoaded(modelId: string, baseUrl: string): Promise<boolean> {
  try {
    const response = await fetch(`${baseUrl}/api/ps`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return false;
    }
    const body: unknown = await response.json();
    if (!isRecord(body) || !Array.isArray(body.models)) return false;
    return body.models.some(
      (entry) =>
        isRecord(entry) && (entry.name === modelId || entry.model === modelId),
    );
  } catch {
    return false;
  }
}

async function isServerReachable(baseUrl: string): Promise<boolean> {
  try {
    const response = await fetch(`${baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    await response.body?.cancel().catch(() => {});
    return response.ok;
  } catch {
    return false;
  }
}

async function readHttpErrorDetail(response: Response): Promise<string | null> {
  try {
    const text = await response.text();
    if (!text) return null;
    try {
      const parsed: unknown = JSON.parse(text);
      if (isRecord(parsed) && typeof parsed.error === 'string') {
        const cleaned = cleanErrorText(parsed.error);
        return cleaned || null;
      }
    } catch {
      // Response body was not JSON.
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Creates a runner backed by Ollama's `/api/chat` NDJSON stream.
 * `baseUrl` is optional and defaults to the local Ollama server.
 */
export function createOllamaRunner(
  model: OllamaModelChoice,
  baseUrl = DEFAULT_OLLAMA_URL,
): AgentRunner {
  const endpoint = baseUrl.replace(/\/+$/, '');

  return {
    id: 'local-brain',

    async preflight(): Promise<LowMemoryWarning | null> {
      const [available, loaded] = await Promise.all([
        availableMemory(),
        isModelLoaded(model.modelId, endpoint),
      ]);
      // A loaded model's memory is already accounted for in free RAM.
      if (loaded) return bufferOnlyWarning(model.modelId, available);
      return checkMemoryHeadroom(model, available);
    },

    async run(request: RunRequest): Promise<RunResult> {
      let terminated = false;
      let fullText = '';
      let pendingText = '';
      let flushTimer: ReturnType<typeof setTimeout> | null = null;

      const emitEvent = (type: AgentStreamEvent['type'], content: string, filePath?: string) => {
        if (terminated) return;
        if (type === 'done' || type === 'error') terminated = true;
        const event: AgentStreamEvent = {
          missionId: request.missionId,
          runId: request.runId,
          runnerId: 'local-brain',
          type,
          content,
          timestamp: Date.now(),
        };
        request.emit(filePath === undefined ? event : { ...event, filePath });
      };

      const clearFlushTimer = () => {
        if (flushTimer !== null) {
          clearTimeout(flushTimer);
          flushTimer = null;
        }
      };

      const flushPendingText = () => {
        clearFlushTimer();
        if (!pendingText) return;
        const chunk = pendingText;
        pendingText = '';
        emitEvent('text', chunk);
      };

      const queueText = (piece: string) => {
        if (!piece) return;
        fullText += piece;
        pendingText += piece;
        if (flushTimer === null) {
          flushTimer = setTimeout(flushPendingText, TEXT_FLUSH_MS);
        }
      };

      const finishCancelled = (): RunResult => {
        clearFlushTimer();
        pendingText = '';
        emitEvent('done', 'Stopped');
        return { status: 'cancelled', text: '' };
      };

      const finishError = (message: string): RunResult => {
        clearFlushTimer();
        pendingText = '';
        emitEvent('error', message);
        return { status: 'failed', text: '' };
      };

      const finishSuccess = async (): Promise<RunResult> => {
        flushPendingText();
        if (request.access === 'edit') {
          const { files, cutOff } = parseFiles(fullText);
          if (files.length === 0) {
            return finishError(
              cutOff > 0
                ? `${model.modelId} ran out of room before its first file was complete. Ask for a smaller step`
                : `${model.modelId} answered without a file, so nothing changed. Name the file to create or change`,
            );
          }
          try {
            await writeFiles(request.cwd, files);
          } catch (error) {
            return finishError(error instanceof Error ? error.message : String(error));
          }
          for (const { path } of files) emitEvent('tool_use', 'Write', path);
          if (cutOff > 0) emitEvent('status', 'The last file was cut off, so it was not written');
        }
        emitEvent('done', '');
        return { status: 'succeeded', text: fullText };
      };

      if (request.signal.aborted) {
        return finishCancelled();
      }

      emitEvent('status', `Loading ${model.modelId}`);

      let response: Response;
      try {
        const room = model.contextTokens * PROMPT_CHARS_PER_CONTEXT_TOKEN - request.prompt.length;
        const content =
          request.access === 'edit'
            ? `${request.prompt}\n\n${await describeProject(request.cwd, request.prompt, room)}`
            : request.prompt;
        response = await fetch(`${endpoint}/api/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            model: model.modelId,
            stream: true,
            messages: [{ role: 'user', content }],
            options: { num_ctx: model.contextTokens },
          }),
          signal: request.signal,
        });
      } catch (error) {
        if (request.signal.aborted) return finishCancelled();
        // Node gives up after five minutes without an answer, which a slow PC can need to load a model.
        if (error instanceof Error && isRecord(error.cause) && error.cause.code === 'UND_ERR_HEADERS_TIMEOUT') {
          return finishError(
            `Ollama took more than 5 minutes to load ${model.modelId}. Close other apps and try again`,
          );
        }
        return finishError(
          'Ollama is not running. Start Ollama in the hardware drawer and try again',
        );
      }

      if (request.signal.aborted) {
        await response.body?.cancel().catch(() => {});
        return finishCancelled();
      }

      if (!response.ok) {
        if (response.status === 404) {
          await response.body?.cancel().catch(() => {});
          return finishError(
            `Model ${model.modelId} is not installed. Run \`ollama pull ${model.modelId}\` and try again`,
          );
        }
        const detail = await readHttpErrorDetail(response);
        const suffix = detail ? `: ${detail}` : '. Check that Ollama is running and try again';
        return finishError(`Ollama returned HTTP ${response.status}${suffix}`);
      }

      if (!response.body) {
        return finishError('Ollama returned an empty response. Try again');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      const onAbort = () => {
        void reader.cancel().catch(() => {});
      };
      request.signal.addEventListener('abort', onAbort, { once: true });

      let buffer = '';
      let sawDone = false;
      let thinking = false;

      const processLine = (rawLine: string): string | null => {
        const line = rawLine.trim();
        if (!line) return null;
        let parsed: unknown;
        try {
          parsed = JSON.parse(line);
        } catch {
          return 'Ollama sent an unreadable response. Try again';
        }
        if (!isRecord(parsed)) {
          return 'Ollama sent an unreadable response. Try again';
        }
        if (typeof parsed.error === 'string' && parsed.error.trim()) {
          return `Ollama error: ${cleanErrorText(parsed.error)}`;
        }
        if (isRecord(parsed.message)) {
          // The reasoning is not the answer, so the page only hears that it started.
          if (!thinking && typeof parsed.message.thinking === 'string' && parsed.message.thinking) {
            thinking = true;
            emitEvent('status', 'Thinking');
          }
          if (typeof parsed.message.content === 'string') queueText(parsed.message.content);
        }
        if (parsed.done === true) {
          sawDone = true;
        }
        return null;
      };

      try {
        while (!sawDone) {
          const { done, value } = await reader.read();
          if (request.signal.aborted) return finishCancelled();
          if (done) {
            buffer += decoder.decode();
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          let newlineIndex = buffer.indexOf('\n');
          while (newlineIndex !== -1) {
            const line = buffer.slice(0, newlineIndex);
            buffer = buffer.slice(newlineIndex + 1);
            const errorMessage = processLine(line);
            if (errorMessage) {
              await reader.cancel().catch(() => {});
              return finishError(errorMessage);
            }
            if (sawDone) break;
            newlineIndex = buffer.indexOf('\n');
          }
        }

        if (!sawDone && buffer.trim()) {
          const errorMessage = processLine(buffer);
          if (errorMessage) {
            await reader.cancel().catch(() => {});
            return finishError(errorMessage);
          }
        }

        if (request.signal.aborted) return finishCancelled();
        if (!sawDone) {
          return finishError(
            'Ollama closed the stream before finishing. Check that Ollama is running and try again',
          );
        }
        await reader.cancel().catch(() => {});
        return await finishSuccess();
      } catch {
        if (request.signal.aborted) return finishCancelled();
        return finishError(
          'Lost connection to Ollama while streaming. Check that Ollama is running and try again',
        );
      } finally {
        clearFlushTimer();
        request.signal.removeEventListener('abort', onAbort);
        reader.releaseLock();
      }
    },
  };
}

let ownedChild: ChildProcess | null = null;
let startingPromise: Promise<void> | null = null;

function killProcessTree(pid: number, signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
  if (process.platform === 'win32') {
    return new Promise((resolve) => {
      execFile(
        'taskkill',
        ['/PID', String(pid), '/T', '/F'],
        { windowsHide: true },
        () => resolve(),
      );
    });
  }
  try {
    process.kill(-pid, signal);
  } catch {
    // Process group already exited.
  }
  return Promise.resolve();
}

async function waitForServer(
  shouldAnswer: boolean,
  timeoutMs: number,
  abortEarly?: () => Error | null,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const earlyError = abortEarly?.();
    if (earlyError) throw earlyError;
    if ((await isServerReachable(DEFAULT_OLLAMA_URL)) === shouldAnswer) {
      return true;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await delay(Math.min(POLL_INTERVAL_MS, remaining));
  }
  return (await isServerReachable(DEFAULT_OLLAMA_URL)) === shouldAnswer;
}

async function spawnAndWaitForOllama(): Promise<void> {
  if (await isServerReachable(DEFAULT_OLLAMA_URL)) return;

  const executable = await findExecutable('ollama');
  if (!executable) {
    throw new Error('Ollama is not installed. Install Ollama and try again');
  }

  let child: ChildProcess;
  try {
    child = spawn(executable, ['serve'], {
      stdio: 'ignore',
      windowsHide: true,
      detached: process.platform !== 'win32',
    });
  } catch {
    throw new Error('Could not start Ollama. Check that Ollama is installed and try again');
  }

  let earlyFailure: Error | null = null;
  let exited = false;

  const clearOwnedIfSame = () => {
    if (ownedChild === child) ownedChild = null;
  };

  child.on('error', () => {
    exited = true;
    clearOwnedIfSame();
    earlyFailure = new Error(
      'Could not start Ollama. Check that Ollama is installed and try again',
    );
  });

  child.on('exit', (code, signal) => {
    exited = true;
    clearOwnedIfSame();
    if (!earlyFailure) {
      const reason = signal ? `signal ${signal}` : `code ${code ?? 'unknown'}`;
      earlyFailure = new Error(`Ollama exited early (${reason})`);
    }
  });

  ownedChild = child;

  try {
    const ready = await waitForServer(true, START_TIMEOUT_MS, () => earlyFailure);
    if (!ready) {
      throw new Error('Ollama did not respond within 60 seconds');
    }
  } catch (error) {
    clearOwnedIfSame();
    if (!exited && child.pid !== undefined) {
      await killProcessTree(child.pid, 'SIGKILL');
    }
    throw error;
  }
}

/** Starts `ollama serve` if it is not already running. Concurrent callers share one start. */
export function startOllama(): Promise<void> {
  if (startingPromise) return startingPromise;
  const promise = spawnAndWaitForOllama().finally(() => {
    if (startingPromise === promise) startingPromise = null;
  });
  startingPromise = promise;
  return promise;
}

/** Stops the Ollama process started by Fuse. Rejects if an external Ollama is running. */
export async function stopOllama(): Promise<void> {
  const child = ownedChild;
  if (!child || child.pid === undefined) {
    if (await isServerReachable(DEFAULT_OLLAMA_URL)) {
      throw new Error('Ollama was not started by Fuse. Quit it where it was started');
    }
    return;
  }

  const pid = child.pid;
  ownedChild = null;
  await killProcessTree(pid, 'SIGTERM');

  const stopped = await waitForServer(false, Math.min(STOP_TIMEOUT_MS, 5000));
  if (stopped) return;

  if (process.platform !== 'win32') {
    await killProcessTree(pid, 'SIGKILL');
  }
  const stoppedAfterKill = await waitForServer(false, Math.min(STOP_TIMEOUT_MS, 5000));
  if (!stoppedAfterKill) {
    throw new Error('Ollama did not stop within 10 seconds. Quit it manually');
  }
}
