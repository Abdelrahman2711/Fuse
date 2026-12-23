import os from 'node:os';
import type { TelemetrySnapshot } from '@fuse/shared';

// shortcut: only RAM is measured, the other metrics land in Milestone 1.
export function getTelemetrySnapshot(): TelemetrySnapshot {
  return {
    timestamp: Date.now(),
    cpuLoadPercent: null,
    ramTotalBytes: os.totalmem(),
    ramFreeBytes: os.freemem(),
    gpuLoadPercent: null,
    vramUsedBytes: null,
    inputTokens: 0,
    outputTokens: 0,
    tokensPerSecond: null,
    latencyMs: null,
  };
}
