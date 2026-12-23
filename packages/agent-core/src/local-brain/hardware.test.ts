import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeWindowsGpus, parseNvidiaSmi, parseVulkanInfo, scanHardware } from './hardware.ts';
import { parseVmStat } from './memory.ts';

// Trimmed from a real vulkaninfo report on an Iris Xe laptop, with a software renderer added.
const VULKANINFO = `
VULKANINFO
Device Properties and Extensions:
=================================
GPU0:
VkPhysicalDeviceProperties:
	vendorID          = 0x8086
	deviceType        = PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU
	deviceName        = Intel(R) Iris(R) Xe Graphics
	driverInfo                                           = 101.7088
VkPhysicalDeviceMemoryProperties:
memoryHeaps: count = 1
	memoryHeaps[0]:
		size   = 17014562816 (0x3f625a000) (15.85 GiB)
		flags: count = 1
			MEMORY_HEAP_DEVICE_LOCAL_BIT
memoryTypes: count = 3
	shaderBufferInt64Atomics                           = false
GPU1:
VkPhysicalDeviceProperties:
	vendorID          = 0x10005
	deviceType        = PHYSICAL_DEVICE_TYPE_CPU
	deviceName        = llvmpipe
	shaderBufferInt64Atomics                           = true
`.replaceAll('\n', '\r\n');

const IRIS = 'Intel(R) Iris(R) Xe Graphics';
const irisAdapter = { name: IRIS, driverVersion: '32.0.101.7088', pnpId: 'PCI\\VEN_8086&DEV_A7A1', vramBytes: null };

test('scanHardware reports this machine', async () => {
  const { cpu, ram } = await scanHardware();
  assert.ok(cpu.model.length > 0);
  assert.ok(cpu.logicalCores > 0);
  assert.ok(ram.freeBytes > 0 && ram.freeBytes <= ram.totalBytes);
});

test('vulkaninfo gives capabilities and skips software renderers', () => {
  const devices = parseVulkanInfo(VULKANINFO);
  assert.deepEqual(devices, [
    {
      name: IRIS,
      vendor: 'intel',
      integrated: true,
      driverVersion: '101.7088',
      deviceLocalBytes: 17014562816,
      shaderBufferInt64Atomics: false,
    },
  ]);
  assert.deepEqual(parseVulkanInfo('Cannot create Vulkan instance.'), []);
});

test('Windows adapters keep unknown capabilities apart from missing ones', () => {
  const [checked] = mergeWindowsGpus([irisAdapter], parseVulkanInfo(VULKANINFO));
  assert.equal(checked?.shaderBufferInt64Atomics, false);
  assert.equal(checked?.sharedMemoryBytes, 17014562816);
  assert.equal(checked?.vramBytes, null);

  const [unchecked] = mergeWindowsGpus([irisAdapter], null);
  assert.equal(unchecked?.shaderBufferInt64Atomics, null);
  assert.equal(unchecked?.vulkanSupported, null);
});

test('nvidia-smi and vm_stat output', () => {
  assert.equal(parseNvidiaSmi('NVIDIA GeForce RTX 4070, 560.94, 12282\n')[0]?.vramBytes, 12282 * 1024 ** 2);
  assert.deepEqual(parseNvidiaSmi(''), []);
  const vmStat = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               10000.
Pages active:                            400000.
Pages inactive:                          300000.
Pages speculative:                         5000.
Pages purgeable:                           1000.`;
  assert.equal(parseVmStat(vmStat), 316000 * 16384);
  assert.equal(parseVmStat(''), null);
});
