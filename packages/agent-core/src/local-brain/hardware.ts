import os from 'node:os';
import type { HardwareProfile } from '@fuse/shared';

// shortcut: CPU and RAM only, GPU and physical-core probes land in Milestone 1.
export async function scanHardware(): Promise<HardwareProfile> {
  const cpus = os.cpus();
  return {
    cpu: {
      model: cpus[0]?.model.trim() ?? 'Unknown CPU',
      physicalCores: null,
      logicalCores: cpus.length,
    },
    ram: { totalBytes: os.totalmem(), freeBytes: os.freemem() },
    gpus: [],
    scannedAt: Date.now(),
  };
}
