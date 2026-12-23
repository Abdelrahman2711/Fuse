export type LocalEngineId = 'magnitude' | 'ollama' | 'none';

export type ModelTier = 'small' | 'medium' | 'large';

export interface LocalModel {
  id: string;
  sizeBytes: number | null;
  /** The model's own maximum, before Fuse applies `contextCapTokens`. */
  maxContextTokens: number | null;
}

export interface LocalEngineStatus {
  /** The detected engine Fuse routes to. `none` when neither engine is usable. */
  engine: LocalEngineId;
  version: string | null;
  availableModels: LocalModel[];
  /** `LocalModel.id` of the loaded model, or null when nothing is loaded. */
  runningModelId: string | null;
  /** Null when this machine has no safe local tier. */
  recommendedTier: ModelTier | null;
  /** Largest context Fuse will request on this machine. Null when there is no safe local tier. */
  contextCapTokens: number | null;
}
