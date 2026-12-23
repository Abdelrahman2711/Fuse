import type { HardwareProfile, LocalEngineStatus } from '@fuse/shared';

// Placeholder for the contract commit. Detection and routing replace it in this milestone.
export async function getLocalEngineStatus(_hardware: HardwareProfile): Promise<LocalEngineStatus> {
  const missing = { installed: false, version: null, running: false };
  return {
    engine: 'none',
    runtimes: { magnitude: missing, ollama: missing },
    availableModels: [],
    runningModelId: null,
    recommendation: {
      runtime: 'ollama',
      reason: 'Hardware has not been checked yet.',
      tier: null,
      modelId: null,
      modelSizeBytes: null,
      contextCapTokens: null,
    },
  };
}
