/** Null metrics were not measurable for this sample. Render them as unavailable, never as zero. */
export interface TelemetrySnapshot {
  /** Epoch milliseconds. */
  timestamp: number;
  cpuLoadPercent: number | null;
  ramTotalBytes: number;
  ramFreeBytes: number;
  gpuLoadPercent: number | null;
  vramUsedBytes: number | null;
  /** Totals since Fuse started. */
  inputTokens: number;
  outputTokens: number;
  tokensPerSecond: number | null;
  latencyMs: number | null;
}
