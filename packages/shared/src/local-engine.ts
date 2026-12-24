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
  /** Null when unknown. Only a running server reports it, because Fuse does not start a program to ask. */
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

/** The Ollama model that suits this machine for a build. Builds run on Ollama, whatever engine is recommended. */
export interface LocalBuildModel {
  /** As Ollama spells it. */
  modelId: string;
  sizeBytes: number;
  contextTokens: number;
  /** Model, context, and a 3 GB safety buffer together. The model fits when `freeBytes` covers it. */
  requiredBytes: number;
  /** RAM that programs can use now. */
  freeBytes: number;
  /** True when Ollama already has the model on disk. */
  installed: boolean;
}

export interface LocalEngineStatus {
  /** The installed runtime Fuse routes to. `none` when no suitable runtime is installed. */
  engine: LocalEngineId;
  runtimes: Record<LocalRuntimeId, LocalRuntime>;
  /** Models of the routed engine. Empty while its server is not running, and always for Magnitude. */
  availableModels: LocalModel[];
  /** `LocalModel.id` of the loaded model, or null when nothing is loaded. */
  runningModelId: string | null;
  recommendation: LocalEngineRecommendation;
  buildModel: LocalBuildModel;
}
