import { readFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import type { GpuProfile, GpuVendor, HardwareProfile } from '@fuse/shared';
import { findExecutable, runCommand } from '../cli.ts';
import { availableMemory } from './memory.ts';

const PROBE_TIMEOUT_MS = 10_000;
const systemRoot = process.env.SystemRoot ?? 'C:\\Windows';

export interface VulkanDevice {
  name: string;
  vendor: GpuVendor;
  integrated: boolean;
  driverVersion: string | null;
  deviceLocalBytes: number;
  shaderBufferInt64Atomics: boolean;
}

const VENDOR_IDS: Record<string, GpuVendor> = {
  '10de': 'nvidia',
  '1002': 'amd',
  '8086': 'intel',
  '106b': 'apple',
};

function parseJson(text: string | null): unknown {
  try {
    return JSON.parse(text ?? '');
  } catch {
    return null;
  }
}

/** Reads the full text report of `vulkaninfo`. Exported for tests. */
export function parseVulkanInfo(output: string): VulkanDevice[] {
  const start = output.indexOf('Device Properties and Extensions:');
  if (start === -1) return [];
  return output
    .slice(start)
    .split(/^GPU\d+:/m)
    .slice(1)
    .flatMap((section) => {
      const field = (name: string) => new RegExp(`^\\s*${name}\\s*= (.+)$`, 'm').exec(section)?.[1]?.trim();
      const name = field('deviceName');
      const type = field('deviceType');
      // Software renderers report themselves as CPU devices.
      if (!name || !type || type.endsWith('_CPU')) return [];
      const heaps = [...section.matchAll(/memoryHeaps\[\d+\]:([\s\S]*?)(?=memoryHeaps\[|memoryTypes:)/g)]
        .map((match) => match[1] ?? '')
        .filter((heap) => heap.includes('MEMORY_HEAP_DEVICE_LOCAL_BIT'))
        .map((heap) => Number(/size\s*= (\d+)/.exec(heap)?.[1] ?? 0));
      return [
        {
          name,
          vendor: VENDOR_IDS[field('vendorID')?.replace(/^0x/, '').toLowerCase() ?? ''] ?? 'unknown',
          integrated: type.endsWith('_INTEGRATED_GPU'),
          driverVersion: field('driverInfo') ?? null,
          deviceLocalBytes: Math.max(0, ...heaps),
          shaderBufferInt64Atomics: field('shaderBufferInt64Atomics') === 'true',
        },
      ];
    });
}

async function readVulkanDevices(): Promise<VulkanDevice[] | null> {
  const vulkaninfo = await findExecutable('vulkaninfo');
  if (!vulkaninfo) return null;
  // On Windows vulkaninfo waits for a key press when it has a console to itself, so cmd shares one with it.
  const output = await (process.platform === 'win32'
    ? runCommand(join(systemRoot, 'System32/cmd.exe'), ['/d', '/c', vulkaninfo], PROBE_TIMEOUT_MS)
    : runCommand(vulkaninfo, [], PROBE_TIMEOUT_MS));
  return output ? parseVulkanInfo(output) : null;
}

const fromVulkan = (device: VulkanDevice): GpuProfile => ({
  name: device.name,
  vendor: device.vendor,
  driverVersion: device.driverVersion,
  vramBytes: device.integrated ? null : device.deviceLocalBytes || null,
  sharedMemoryBytes: device.integrated ? device.deviceLocalBytes || null : null,
  vulkanSupported: true,
  shaderBufferInt64Atomics: device.shaderBufferInt64Atomics,
});

// Win32_VideoController.AdapterRAM stops at 4 GB, so dedicated VRAM comes from the driver's registry key.
const WINDOWS_SCRIPT = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$class = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*'
$drivers = @(Get-ItemProperty $class -ErrorAction SilentlyContinue)
$gpus = @(Get-CimInstance Win32_VideoController | Where-Object PNPDeviceID -like 'PCI\\*' | ForEach-Object {
  $name = $_.Name
  $driver = $drivers | Where-Object DriverDesc -eq $name | Select-Object -First 1
  @{ name = $name; driverVersion = $_.DriverVersion; pnpId = $_.PNPDeviceID; vramBytes = $driver.'HardwareInformation.qwMemorySize' }
})
$cores = (Get-CimInstance Win32_Processor | Measure-Object NumberOfCores -Sum).Sum
@{ physicalCores = $cores; gpus = $gpus } | ConvertTo-Json -Depth 4 -Compress
`;

interface WindowsReport {
  physicalCores: number | null;
  gpus: { name: string; driverVersion: string | null; pnpId: string; vramBytes: number | null }[];
}

type Probe = Pick<HardwareProfile, 'gpus'> & { physicalCores: number | null };

/** Windows lists the adapters, Vulkan adds what each one can do. Exported for tests. */
export function mergeWindowsGpus(report: WindowsReport['gpus'], vulkan: VulkanDevice[] | null): GpuProfile[] {
  return report.map((adapter) => {
    const device = vulkan?.find(({ name }) => name === adapter.name);
    const vendorId = /VEN_([0-9A-F]{4})/i.exec(adapter.pnpId)?.[1]?.toLowerCase() ?? '';
    return {
      name: adapter.name,
      vendor: VENDOR_IDS[vendorId] ?? 'unknown',
      driverVersion: adapter.driverVersion,
      vramBytes: device?.integrated ? null : (adapter.vramBytes ?? (device?.deviceLocalBytes || null)),
      sharedMemoryBytes: device?.integrated ? device.deviceLocalBytes || null : null,
      vulkanSupported: vulkan ? device !== undefined : null,
      shaderBufferInt64Atomics: vulkan ? (device?.shaderBufferInt64Atomics ?? false) : null,
    };
  });
}

async function probeWindows(): Promise<Probe> {
  const powershell = join(systemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const encoded = Buffer.from(WINDOWS_SCRIPT, 'utf16le').toString('base64');
  const [output, vulkan] = await Promise.all([
    runCommand(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], PROBE_TIMEOUT_MS),
    readVulkanDevices(),
  ]);
  const json = output?.split('\n').find((line) => line.startsWith('{')) ?? null;
  const report = parseJson(json) as WindowsReport | null;
  return {
    physicalCores: report?.physicalCores ?? null,
    gpus: report ? mergeWindowsGpus(report.gpus, vulkan) : (vulkan ?? []).map(fromVulkan),
  };
}

interface MacDisplay {
  sppci_model?: string;
  spdisplays_vendor?: string;
}

async function probeMac(): Promise<Probe> {
  const [cores, displays] = await Promise.all([
    runCommand('/usr/sbin/sysctl', ['-n', 'hw.physicalcpu'], PROBE_TIMEOUT_MS),
    runCommand('/usr/sbin/system_profiler', ['SPDisplaysDataType', '-json'], PROBE_TIMEOUT_MS),
  ]);
  const report = parseJson(displays) as { SPDisplaysDataType?: MacDisplay[] } | null;
  return {
    physicalCores: Number.parseInt(cores ?? '', 10) || null,
    gpus: (report?.SPDisplaysDataType ?? []).map((display) => {
      const isApple = /apple/i.test(display.spdisplays_vendor ?? '');
      return {
        name: display.sppci_model ?? 'Unknown GPU',
        vendor: isApple ? 'apple' : 'unknown',
        driverVersion: null,
        vramBytes: null,
        sharedMemoryBytes: isApple ? os.totalmem() : null,
        // macOS has Metal instead of Vulkan.
        vulkanSupported: false,
        shaderBufferInt64Atomics: false,
      };
    }),
  };
}

/** Reads `nvidia-smi --format=csv,noheader,nounits`. Exported for tests. */
export function parseNvidiaSmi(output: string): GpuProfile[] {
  return output
    .split('\n')
    .map((line) => line.split(',').map((cell) => cell.trim()))
    .flatMap(([name, driverVersion, mebibytes]) =>
      name && driverVersion
        ? [
            {
              name,
              vendor: 'nvidia' as const,
              driverVersion,
              vramBytes: Number(mebibytes) * 1024 ** 2 || null,
              sharedMemoryBytes: null,
              vulkanSupported: null,
              shaderBufferInt64Atomics: null,
            },
          ]
        : [],
    );
}

async function probeLinux(): Promise<Probe> {
  const [cpuinfo, vulkan] = await Promise.all([
    readFile('/proc/cpuinfo', 'utf8').catch(() => ''),
    readVulkanDevices(),
  ]);
  const cores = new Set(
    cpuinfo.split('\n\n').flatMap((block) => {
      const core = /^core id\s*: (\d+)/m.exec(block)?.[1];
      return core ? [`${/^physical id\s*: (\d+)/m.exec(block)?.[1]}/${core}`] : [];
    }),
  );
  let gpus = (vulkan ?? []).map(fromVulkan);
  // shortcut: without vulkan-tools only NVIDIA GPUs are found, add lspci if Linux users report missing GPUs.
  if (gpus.length === 0) {
    const nvidiaSmi = await findExecutable('nvidia-smi');
    const query = ['--query-gpu=name,driver_version,memory.total', '--format=csv,noheader,nounits'];
    gpus = parseNvidiaSmi((nvidiaSmi && (await runCommand(nvidiaSmi, query, PROBE_TIMEOUT_MS))) ?? '');
  }
  return { physicalCores: cores.size || null, gpus };
}

const PROBES: Partial<Record<NodeJS.Platform, () => Promise<Probe>>> = {
  win32: probeWindows,
  darwin: probeMac,
  linux: probeLinux,
};

/** Never rejects because of a missing or broken system tool. Unknown values come back as null. */
export async function scanHardware(): Promise<HardwareProfile> {
  const cpus = os.cpus();
  const [probe, freeBytes] = await Promise.all([PROBES[process.platform]?.(), availableMemory()]);
  return {
    cpu: {
      model: cpus[0]?.model.trim() || 'Unknown CPU',
      physicalCores: probe?.physicalCores ?? null,
      logicalCores: cpus.length,
    },
    ram: { totalBytes: os.totalmem(), freeBytes },
    gpus: probe?.gpus ?? [],
    scannedAt: Date.now(),
  };
}
