import type { GpuProfile, HardwareProfile, TelemetrySnapshot } from '@fuse/shared';
import { RefreshCw, X } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  formatBytes,
  formatClockTime,
  formatNumber,
  shortCpuName,
  shortGpuName,
} from '../lib/format.ts';
import { ErrorNote } from './ErrorNote.tsx';

/** Does not break, so a wrapped value never leaves the dot alone at the end of a line. */
const DOT = '\u00a0·\u00a0';

function Row({
  label,
  value,
  title,
  monoLabel = false,
}: {
  label: string;
  value: string;
  title?: string;
  monoLabel?: boolean;
}) {
  return (
    <div className="flex min-h-6 items-baseline justify-between gap-4">
      <dt className={`shrink-0 text-dim ${monoLabel ? 'font-mono text-xs' : ''}`}>{label}</dt>
      <dd className="min-w-0 text-right font-mono text-xs leading-5 break-words" title={title}>
        {value}
      </dd>
    </div>
  );
}

/** Cobalt is reserved for the mission, so a load bar is neutral. */
function Meter({ label, value, percent }: { label: string; value: string; percent: number }) {
  const filled = Math.max(0, Math.min(100, percent));
  return (
    <div className="space-y-0.5">
      <dl>
        <Row label={label} value={value} />
      </dl>
      <div aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-line">
        <div
          className="h-full rounded-full bg-dim transition-transform"
          style={{ transform: `translateX(${filled - 100}%)` }}
        />
      </div>
    </div>
  );
}

function SystemLoad({
  telemetry,
  hardware,
}: {
  telemetry: TelemetrySnapshot | null;
  hardware: HardwareProfile | null;
}) {
  const ram = telemetry
    ? { total: telemetry.ramTotalBytes, free: telemetry.ramFreeBytes }
    : hardware && { total: hardware.ram.totalBytes, free: hardware.ram.freeBytes };
  const cpu = telemetry?.cpuLoadPercent ?? null;
  const gpu = telemetry?.gpuLoadPercent ?? null;
  const vram = telemetry?.vramUsedBytes ?? null;
  const tokens = telemetry ? telemetry.inputTokens + telemetry.outputTokens : 0;
  const speed = telemetry?.tokensPerSecond ?? null;
  const latency = telemetry?.latencyMs ?? null;

  return (
    <section aria-label="System load" className="card space-y-3 px-4 pt-3 pb-4">
      <h3 className="flex h-7 items-center font-medium">System load</h3>
      {!ram && <p className="text-dim">Reading sensors</p>}
      {cpu !== null && <Meter label="CPU" value={`${Math.round(cpu)}%`} percent={cpu} />}
      {ram && ram.total > 0 && (
        <Meter
          label="RAM"
          value={`${((ram.total - ram.free) / 1024 ** 3).toFixed(1)} / ${formatBytes(ram.total)}`}
          percent={((ram.total - ram.free) / ram.total) * 100}
        />
      )}
      {gpu !== null && <Meter label="GPU" value={`${Math.round(gpu)}%`} percent={gpu} />}
      {(vram !== null || tokens > 0 || speed !== null || latency !== null) && (
        <dl className="space-y-0.5">
          {vram !== null && <Row label="VRAM used" value={formatBytes(vram)} />}
          {telemetry && tokens > 0 && (
            <Row
              label="Tokens in / out"
              value={`${formatNumber(telemetry.inputTokens)} / ${formatNumber(telemetry.outputTokens)}`}
            />
          )}
          {speed !== null && <Row label="Speed" value={`${speed.toFixed(1)} tok/s`} />}
          {latency !== null && (
            <Row label="Latency" value={`${formatNumber(Math.round(latency))} ms`} />
          )}
        </dl>
      )}
    </section>
  );
}

/** A GPU that only reported its name has nothing more to list. */
function hasSpecs(gpu: GpuProfile): boolean {
  return [
    gpu.driverVersion,
    gpu.vramBytes,
    gpu.sharedMemoryBytes,
    gpu.vulkanSupported,
    gpu.shaderBufferInt64Atomics,
  ].some((value) => value !== null);
}

function HardwareSpecs({ hardware }: { hardware: HardwareProfile }) {
  const { cpu, ram, gpus } = hardware;
  const cores =
    cpu.physicalCores !== null
      ? `${cpu.physicalCores}c/${cpu.logicalCores}t`
      : `${cpu.logicalCores}t`;

  return (
    <>
      <dl className="space-y-0.5">
        <Row label="CPU" value={`${shortCpuName(cpu.model)}${DOT}${cores}`} title={cpu.model} />
        {/* The OS holds back a little, so 31.7 GB usable is a 32 GB machine. */}
        <Row label="RAM" value={`${Math.round(ram.totalBytes / 1024 ** 3)} GB`} />
        {gpus.length === 0 && <Row label="GPU" value="None found" />}
        {gpus.map((gpu, index) => (
          <Row
            key={index}
            label="GPU"
            value={`${shortGpuName(gpu.name)}${gpu.vulkanSupported ? `${DOT}Vulkan` : ''}`}
            title={gpu.name}
          />
        ))}
      </dl>
      {gpus.filter(hasSpecs).map((gpu, index) => (
        <div key={index} className="space-y-1">
          {gpus.length > 1 && <h4>{shortGpuName(gpu.name)}</h4>}
          <dl className="space-y-0.5">
            {gpu.driverVersion !== null && <Row label="Driver" value={gpu.driverVersion} />}
            {gpu.vramBytes !== null && <Row label="VRAM" value={formatBytes(gpu.vramBytes)} />}
            {gpu.sharedMemoryBytes !== null && (
              <Row label="Shared memory" value={formatBytes(gpu.sharedMemoryBytes)} />
            )}
            {gpu.vulkanSupported !== null && (
              <Row label="Vulkan" value={gpu.vulkanSupported ? 'Yes' : 'No'} />
            )}
            {gpu.shaderBufferInt64Atomics !== null && (
              <Row
                label="shaderBufferInt64Atomics"
                value={gpu.shaderBufferInt64Atomics ? 'Yes' : 'No'}
                monoLabel
              />
            )}
          </dl>
        </div>
      ))}
      <dl>
        <Row label="Scanned" value={formatClockTime(hardware.scannedAt)} />
      </dl>
    </>
  );
}

interface HardwareDrawerProps {
  hardware: HardwareProfile | null;
  hardwareScanning: boolean;
  hardwareError: string | null;
  onRescanHardware: () => void;

  telemetry: TelemetrySnapshot | null;
  /** Only in the browser preview with sample data. */
  mockControls: ReactNode;
}

/** A native popover: the telemetry pill toggles it, and Esc or a click outside closes it. */
export function HardwareDrawer({
  hardware,
  hardwareScanning,
  hardwareError,
  onRescanHardware,
  telemetry,
  mockControls,
}: HardwareDrawerProps) {
  return (
    <aside
      id="hardware-drawer"
      popover="auto"
      aria-label="Hardware"
      className="drawer"
    >
      <div className="flex h-full flex-col">
        <div className="flex h-12 shrink-0 items-center justify-between pr-3 pl-5">
          <h2 className="font-medium">Hardware</h2>
          <button
            type="button"
            popoverTarget="hardware-drawer"
            popoverTargetAction="hide"
            aria-label="Close"
            title="Close"
            className="icon-btn"
          >
            <X />
          </button>
        </div>
        <div className="zone-scroll min-h-0 flex-1 space-y-3 px-1 pb-3">
          {mockControls}
          <SystemLoad telemetry={telemetry} hardware={hardware} />

          <section aria-label="Specs" className="card space-y-3 px-4 pt-3 pb-4">
            <h3 className="flex h-7 items-center font-medium">Specs</h3>
            {hardwareError && <ErrorNote message={hardwareError} />}
            {hardware ? (
              <HardwareSpecs hardware={hardware} />
            ) : (
              !hardwareError && <p className="text-dim">Scanning</p>
            )}
            <button
              type="button"
              onClick={onRescanHardware}
              disabled={hardwareScanning}
              className="btn w-full"
            >
              <RefreshCw size={14} />
              {hardwareScanning ? 'Scanning' : 'Rescan'}
            </button>
          </section>
        </div>
      </div>
    </aside>
  );
}
