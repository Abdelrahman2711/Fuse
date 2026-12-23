import os from 'node:os';
import type { TelemetrySnapshot } from '@fuse/shared';
import { availableMemory } from './local-brain/memory.ts';

function readCpuTimes() {
  const times = os.cpus().map((cpu) => cpu.times);
  const idle = times.reduce((sum, time) => sum + time.idle, 0);
  const total = times.reduce((sum, time) => sum + time.user + time.nice + time.sys + time.idle + time.irq, 0);
  return { idle, total };
}

let previousCpu = readCpuTimes();

// shortcut: GPU, token, and latency metrics stay unmeasured until Fuse runs models itself.
export async function getTelemetrySnapshot(): Promise<TelemetrySnapshot> {
  const cpu = readCpuTimes();
  const elapsed = cpu.total - previousCpu.total;
  const cpuLoadPercent = elapsed > 0 ? 100 * (1 - (cpu.idle - previousCpu.idle) / elapsed) : null;
  previousCpu = cpu;
  return {
    timestamp: Date.now(),
    cpuLoadPercent,
    ramTotalBytes: os.totalmem(),
    ramFreeBytes: await availableMemory(),
    gpuLoadPercent: null,
    vramUsedBytes: null,
    inputTokens: 0,
    outputTokens: 0,
    tokensPerSecond: null,
    latencyMs: null,
  };
}
