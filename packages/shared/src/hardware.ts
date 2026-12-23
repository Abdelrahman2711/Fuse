export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'apple' | 'unknown';

export interface GpuProfile {
  name: string;
  vendor: GpuVendor;
  driverVersion: string | null;
  /** Dedicated VRAM. Null when the GPU has none or the probe could not read it. */
  vramBytes: number | null;
  /** System memory the GPU can borrow (integrated GPUs, Apple unified memory). */
  sharedMemoryBytes: number | null;
  /** Null means the probe could not tell. Engine routing must treat null as false. */
  vulkanSupported: boolean | null;
  /** Null means the probe could not tell. Engine routing must treat null as false. */
  shaderBufferInt64Atomics: boolean | null;
}

export interface HardwareProfile {
  cpu: {
    model: string;
    /** Null when the OS does not report it. */
    physicalCores: number | null;
    logicalCores: number;
  };
  ram: {
    totalBytes: number;
    freeBytes: number;
  };
  /** A list because many laptops pair an integrated GPU with a discrete one. Empty when none was found. */
  gpus: GpuProfile[];
  /** Epoch milliseconds. */
  scannedAt: number;
}
