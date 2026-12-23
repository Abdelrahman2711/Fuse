import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GpuProfile, HardwareProfile } from '@fuse/shared';
import { recommendEngine } from './routing.ts';

const GIB = 1024 ** 3;

const baseGpu: GpuProfile = {
  name: 'GPU',
  vendor: 'unknown',
  driverVersion: null,
  vramBytes: null,
  sharedMemoryBytes: null,
  vulkanSupported: null,
  shaderBufferInt64Atomics: null,
};

function machine(totalGib: number, freeGib: number, ...gpus: Partial<GpuProfile>[]): HardwareProfile {
  return {
    cpu: { model: 'CPU', physicalCores: 8, logicalCores: 16 },
    ram: { totalBytes: totalGib * GIB, freeBytes: freeGib * GIB },
    gpus: gpus.map((gpu) => ({ ...baseGpu, ...gpu })),
    scannedAt: 0,
  };
}

const irisXe: Partial<GpuProfile> = {
  vendor: 'intel',
  sharedMemoryBytes: 16 * GIB,
  vulkanSupported: true,
  shaderBufferInt64Atomics: false,
};
const rtx4070: Partial<GpuProfile> = {
  vendor: 'nvidia',
  vramBytes: 12 * GIB,
  vulkanSupported: true,
  shaderBufferInt64Atomics: true,
};

test('GPUs that can run Magnitude get Magnitude', () => {
  assert.equal(recommendEngine(machine(32, 24, rtx4070)).runtime, 'magnitude');
  assert.equal(recommendEngine(machine(32, 24, { ...rtx4070, vendor: 'amd' })).runtime, 'magnitude');
  assert.equal(recommendEngine(machine(32, 24, { vendor: 'apple', sharedMemoryBytes: 32 * GIB })).runtime, 'magnitude');
  // Linux without vulkan-tools: NVIDIA uses CUDA, so an unknown Vulkan flag does not matter.
  assert.equal(recommendEngine(machine(32, 24, { ...rtx4070, shaderBufferInt64Atomics: null })).runtime, 'magnitude');
  // A laptop with both GPUs uses the discrete one.
  assert.equal(recommendEngine(machine(32, 24, irisXe, rtx4070)).runtime, 'magnitude');
});

test('everything else falls back to Ollama', () => {
  assert.equal(recommendEngine(machine(32, 18, irisXe)).runtime, 'ollama');
  assert.equal(recommendEngine(machine(32, 18)).runtime, 'ollama');
  assert.equal(recommendEngine(machine(32, 18, { ...rtx4070, vendor: 'amd', shaderBufferInt64Atomics: null })).runtime, 'ollama');
  assert.equal(recommendEngine(machine(16, 10, { ...rtx4070, vramBytes: 2 * GIB })).runtime, 'ollama');
});

test('the recommendation always fits in free RAM with headroom to spare', () => {
  for (let freeGib = 0; freeGib <= 64; freeGib += 0.5) {
    const { modelSizeBytes, contextCapTokens, tier, modelId } = recommendEngine(machine(64, freeGib, irisXe));
    if (modelSizeBytes === null) {
      assert.deepEqual([contextCapTokens, tier, modelId], [null, null, null]);
      assert.ok(freeGib < 10, `no model at ${freeGib} GiB free`);
    } else {
      assert.ok(modelSizeBytes < (freeGib - 6.4) * GIB, `${modelId} is too big for ${freeGib} GiB free`);
      assert.ok(contextCapTokens !== null && contextCapTokens >= 8192);
    }
  }
});
