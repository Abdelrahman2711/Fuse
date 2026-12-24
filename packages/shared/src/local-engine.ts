export type LocalRuntimeId = 'magnitude' | 'ollama';

export type LocalEngineId = LocalRuntimeId | 'none';

export type ModelTier = 'small' | 'medium' | 'large';

export interface LocalModel {
  id: string;
  sizeBytes: number | null;
  /** The model's own maximum, before Fuse applies the recommended context cap. */
  maxContextTokens: number | null;
}

export interface LocalRuntime {
  installed: boolean;
  /** Null when not installed, or when the CLI did not report a version. */
  version: string | null;
  /** True when its local server answers. */
  running: boolean;
}

/** What suits this machine, whether or not it is installed yet. */
export interface LocalEngineRecommendation {
  runtime: LocalRuntimeId;
  /** A short note for the user that says why. Aim for one line in the inspector, about 45 characters. */
  reason: string;
  /** Null when no local model fits safely in memory. The three fields below are then null too. */
  tier: ModelTier | null;
  /** Model name as the recommended runtime spells it. */
  modelId: string | null;
  modelSizeBytes: number | null;
  /** Largest context Fuse will request on this machine. */
  contextCapTokens: number | null;
}

export interface LocalEngineStatus {
  /** The installed runtime Fuse routes to. `none` when no suitable runtime is installed. */
  engine: LocalEngineId;
  runtimes: Record<LocalRuntimeId, LocalRuntime>;
  /** Models of the routed engine. Empty while its server is not running. */
  availableModels: LocalModel[];
  /** `LocalModel.id` of the loaded model, or null when nothing is loaded. */
  runningModelId: string | null;
  recommendation: LocalEngineRecommendation;
}
