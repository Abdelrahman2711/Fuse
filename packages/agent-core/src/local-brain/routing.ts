import type {
  GpuProfile,
  HardwareProfile,
  LocalEngineRecommendation,
  LocalRuntimeId,
  ModelTier,
} from '@fuse/shared';

const GIB = 1024 ** 3;

interface CandidateModel {
  id: string;
  tier: ModelTier;
  /** Download size, including the image projector. */
  sizeBytes: number;
  /** Attention cache per context token, from the model's GGUF header, at 16-bit precision. */
  cacheBytesPerToken: number;
  /** Mixture-of-experts models can keep idle experts in RAM. Dense models are only fast fully in VRAM. */
  spillsToRam: boolean;
}

interface RuntimePlan {
  /** Best first. */
  models: CandidateModel[];
  /** Largest first. */
  contexts: number[];
}

// shortcut: a fixed list with estimated memory use, replace with measured results once Fuse can run models.
const PLANS: Record<LocalRuntimeId, RuntimePlan> = {
  magnitude: {
    models: [
      { id: 'qwen3.6-35b-a3b', tier: 'large', sizeBytes: 22.85e9, cacheBytesPerToken: 20_480, spillsToRam: true },
      { id: 'gemma-4-12b-it-qat', tier: 'medium', sizeBytes: 6.9e9, cacheBytesPerToken: 16_384, spillsToRam: false },
      { id: 'qwen3.5-4b', tier: 'small', sizeBytes: 3.67e9, cacheBytesPerToken: 32_768, spillsToRam: false },
    ],
    // Magnitude refuses to serve a model below 32K.
    contexts: [131_072, 65_536, 32_768],
  },
  ollama: {
    // No dense model above 4B: without a fast GPU they fall below about 10 tokens per second.
    models: [
      { id: 'qwen3.5:35b', tier: 'large', sizeBytes: 22.07e9, cacheBytesPerToken: 20_480, spillsToRam: true },
      { id: 'qwen3.5:4b', tier: 'medium', sizeBytes: 3.32e9, cacheBytesPerToken: 32_768, spillsToRam: true },
      { id: 'qwen3.5:2b', tier: 'small', sizeBytes: 2.68e9, cacheBytesPerToken: 12_288, spillsToRam: true },
      { id: 'qwen3.5:0.8b', tier: 'small', sizeBytes: 1.32e9, cacheBytesPerToken: 12_288, spillsToRam: true },
    ],
    contexts: [32_768, 16_384, 8192],
  },
};

/** Working buffers an engine allocates next to the model and its cache. */
const ENGINE_OVERHEAD_BYTES = GIB;

/** Smallest VRAM that holds a streamed model's shared layers, its active experts, and the cache. */
const MIN_STREAMING_VRAM_BYTES = 6e9;

/** RAM Fuse may use: what is free now, less a reserve for the OS and the user's other apps. */
function ramBudget({ totalBytes, freeBytes }: HardwareProfile['ram']): number {
  return Math.max(0, freeBytes - Math.max(2 * GIB, totalBytes * 0.1));
}

/**
 * Magnitude's Vulkan backend cannot start without 64-bit buffer atomics. NVIDIA and Apple GPUs use
 * CUDA and Metal instead. For every other GPU an unknown capability counts as missing.
 */
function runsMagnitude(gpu: GpuProfile): boolean {
  if (gpu.vendor === 'apple') return true;
  if (gpu.vendor === 'nvidia') return gpu.shaderBufferInt64Atomics !== false;
  return gpu.shaderBufferInt64Atomics === true;
}

function pickModel({ models, contexts }: RuntimePlan, ramBytes: number, vramBytes: number) {
  for (const model of models) {
    if (model.spillsToRam && vramBytes > 0 && vramBytes < MIN_STREAMING_VRAM_BYTES) continue;
    const memory = model.spillsToRam ? ramBytes + vramBytes : vramBytes;
    const contextCapTokens = contexts.find(
      (context) => model.sizeBytes + context * model.cacheBytesPerToken + ENGINE_OVERHEAD_BYTES <= memory,
    );
    if (contextCapTokens) {
      return { tier: model.tier, modelId: model.id, modelSizeBytes: model.sizeBytes, contextCapTokens };
    }
  }
  return null;
}

function explainOllama(gpus: GpuProfile[]): string {
  const gpu = gpus.find(runsMagnitude) ?? gpus[0];
  if (!gpu) return 'No supported GPU, so Ollama runs on the CPU';
  if (runsMagnitude(gpu)) return 'Too little free GPU memory for Magnitude';
  const atomics = gpu.shaderBufferInt64Atomics === null ? 'Unconfirmed' : 'No';
  // Ollama ignores integrated GPUs unless OLLAMA_IGPU_ENABLE=1 is set.
  const result = gpu.sharedMemoryBytes === null ? 'Fuse uses Ollama' : 'Ollama runs on the CPU';
  return `${atomics} int64 atomics, so ${result}`;
}

/**
 * The Ollama models that fit in free RAM, best first, each with the largest context that does.
 * When none fits, the smallest one, so that the user sees what is missing.
 */
export function listBuildModels(ram: HardwareProfile['ram']) {
  const { models, contexts } = PLANS.ollama;
  const budget = ramBudget(ram);
  const fitting = models.flatMap((model) => pickModel({ models: [model], contexts }, budget, 0) ?? []);
  if (fitting.length > 0) return fitting;
  const smallest = pickModel({ models: models.slice(-1), contexts: contexts.slice(-1) }, Infinity, 0);
  return smallest ? [smallest] : [];
}

/** The locked two-engine rule: Magnitude when a GPU can run it, Ollama for everything else. */
export function recommendEngine({ ram, gpus }: HardwareProfile): LocalEngineRecommendation {
  const ramBytes = ramBudget(ram);

  for (const gpu of gpus.filter(runsMagnitude)) {
    // Apple Silicon has one memory pool, so count it once.
    const unified = gpu.vendor === 'apple' || gpu.vramBytes === null;
    const pick = unified
      ? pickModel(PLANS.magnitude, 0, ramBytes)
      : pickModel(PLANS.magnitude, ramBytes, gpu.vramBytes ?? 0);
    if (pick) {
      return { runtime: 'magnitude', reason: 'This GPU can run Magnitude', ...pick };
    }
  }

  const pick = pickModel(PLANS.ollama, ramBytes, 0);
  if (pick) return { runtime: 'ollama', reason: explainOllama(gpus), ...pick };
  return {
    runtime: 'ollama',
    reason: 'Not enough free RAM for a local model. Close some apps, then rescan',
    tier: null,
    modelId: null,
    modelSizeBytes: null,
    contextCapTokens: null,
  };
}
