import type { LocalEngineStatus } from '@fuse/shared';

// shortcut: always reports no engine, Magnitude/Ollama detection and routing land in Milestone 1.
export async function getLocalEngineStatus(): Promise<LocalEngineStatus> {
  return {
    engine: 'none',
    version: null,
    availableModels: [],
    runningModelId: null,
    recommendedTier: null,
    contextCapTokens: null,
  };
}
