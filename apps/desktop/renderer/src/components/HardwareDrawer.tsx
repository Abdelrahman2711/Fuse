import type {
  GpuProfile,
  HardwareProfile,
  LocalEngineStatus,
  TelemetrySnapshot,
} from '@fuse/shared';
import { ChevronRight, Power, RefreshCw, X } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import {
  RUNTIME_LABELS,
  describeEngine,
  formatBytes,
  formatClockTime,
  formatContextTokens,
  formatNumber,
  shortCpuName,
  shortGpuName,
} from '../lib/format.ts';
import { ErrorNote } from './ErrorNote.tsx';
import { StatusDot } from './StatusDot.tsx';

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

/** Closed by default, so the card keeps its short form. */
function Details({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="-mx-2 flex h-8 list-none items-center gap-1.5 rounded-lg px-2 text-dim transition-colors hover:bg-hover hover:text-ink">
        <ChevronRight size={14} className="text-dim transition-transform group-open:rotate-90" />
        {label}
      </summary>
      <div className="space-y-2 pt-1 pb-2">{children}</div>
    </details>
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

function EngineStatus({
  engine,
  busy,
  switching,
  onSwitch,
  onRefresh,
  onRescan,
}: {
  engine: LocalEngineStatus;
  busy: boolean;
  switching: boolean;
  onSwitch: (on: boolean) => void;
  onRefresh: () => void;
  onRescan: () => void;
}) {
  const { recommendation, availableModels, runningModelId } = engine;
  const { ollama } = engine.runtimes;
  const missingModel =
    ollama.running && engine.engine === 'ollama' && availableModels.length === 0 && recommendation.runtime === 'ollama'
      ? recommendation.modelId
      : null;
  const state = describeEngine(engine);
  const model = [
    recommendation.modelId,
    recommendation.modelSizeBytes !== null && formatBytes(recommendation.modelSizeBytes),
    recommendation.contextCapTokens !== null && formatContextTokens(recommendation.contextCapTokens),
  ].filter(Boolean);
  // Only a new hardware scan reads free memory again, which is what this state is waiting for.
  const needsRescan = recommendation.modelId === null;

  return (
    <>
      <dl className="space-y-0.5">
        <Row
          label="Engine"
          value={state.version ? `${state.name} ${state.version}` : state.name}
        />
        {engine.engine !== 'none' && recommendation.runtime !== engine.engine && (
          <Row label="Suggested" value={`${RUNTIME_LABELS[recommendation.runtime]}, not installed`} />
        )}
        {runningModelId !== null && <Row label="Loaded" value={runningModelId} />}
      </dl>
      {model.length > 0 && (
        <div>
          <p className="text-dim">Recommended model</p>
          <p className="font-mono text-xs leading-5 break-words">{model.join(' · ')}</p>
        </div>
      )}
      <p className="text-xs text-dim">{recommendation.reason}</p>
      {missingModel !== null && (
        <div className="space-y-1.5">
          <p>No model installed. Run this in a terminal</p>
          <p className="rounded-md bg-well px-3 py-2 font-mono text-xs select-all">ollama pull {missingModel}</p>
        </div>
      )}
      {availableModels.length > 0 && (
        <Details label={`Installed models (${availableModels.length})`}>
          <ul className="space-y-0.5 font-mono text-xs leading-5">
            {availableModels.map((installed) => (
              <li key={installed.id} className="flex justify-between gap-4">
                <span className="min-w-0 break-words">{installed.id}</span>
                {installed.sizeBytes !== null && (
                  <span className="shrink-0 text-dim">{formatBytes(installed.sizeBytes)}</span>
                )}
              </li>
            ))}
          </ul>
        </Details>
      )}
      <div className="flex gap-2">
        {ollama.installed && (
          <button
            type="button"
            onClick={() => onSwitch(!ollama.running)}
            disabled={switching}
            className="btn flex-1"
          >
            <Power size={14} />
            {ollama.running
              ? switching
                ? 'Stopping'
                : 'Stop Ollama'
              : switching
                ? 'Starting'
                : 'Start Ollama'}
          </button>
        )}
        <button
          type="button"
          onClick={needsRescan ? onRescan : onRefresh}
          disabled={busy || switching}
          className="btn flex-1"
        >
          <RefreshCw size={14} />
          {busy ? 'Checking' : needsRescan ? 'Rescan memory' : 'Refresh'}
        </button>
      </div>
    </>
  );
}

interface HardwareDrawerProps {
  drawerRef: RefObject<HTMLElement | null>;
  hardware: HardwareProfile | null;
  hardwareScanning: boolean;
  hardwareError: string | null;
  onRescanHardware: () => void;

  engine: LocalEngineStatus | null;
  engineLoading: boolean;
  engineError: string | null;
  onRefreshEngine: () => void;
  /** True while Ollama starts or stops. */
  engineSwitching: boolean;
  engineSwitchError: string | null;
  onSwitchEngine: (on: boolean) => void;
  engineSectionRef: RefObject<HTMLElement | null>;

  telemetry: TelemetrySnapshot | null;
  /** Only in the browser preview with sample data. */
  mockControls: ReactNode;
}

/** A native popover: the telemetry pill toggles it, and Esc or a click outside closes it. */
export function HardwareDrawer({
  drawerRef,
  hardware,
  hardwareScanning,
  hardwareError,
  onRescanHardware,
  engine,
  engineLoading,
  engineError,
  onRefreshEngine,
  engineSwitching,
  engineSwitchError,
  onSwitchEngine,
  engineSectionRef,
  telemetry,
  mockControls,
}: HardwareDrawerProps) {
  const engineState = engine ? describeEngine(engine) : null;

  return (
    <aside
      ref={drawerRef}
      id="hardware-drawer"
      popover="auto"
      aria-label="Hardware and Local Brain"
      className="drawer"
    >
      <div className="flex h-full flex-col">
        <div className="flex h-12 shrink-0 items-center justify-between pr-3 pl-5">
          <h2 className="font-medium">Hardware and Local Brain</h2>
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

          <section aria-label="Hardware" className="card space-y-3 px-4 pt-3 pb-4">
            <h3 className="flex h-7 items-center font-medium">Hardware</h3>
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

          <section
            ref={engineSectionRef}
            tabIndex={-1}
            aria-label="Local Brain"
            className="card space-y-3 px-4 pt-3 pb-4 outline-none"
          >
            <div className="flex h-7 items-center justify-between">
              <h3 className="font-medium">Local Brain</h3>
              {engineState && (
                <span className="flex items-center gap-1 text-dim">
                  <StatusDot state={engineState.running ? 'on' : 'off'} />
                  {engineState.status}
                </span>
              )}
            </div>
            {engineError && <ErrorNote message={engineError} onRetry={onRefreshEngine} />}
            {engineSwitchError && <ErrorNote message={engineSwitchError} />}
            {engine ? (
              <EngineStatus
                engine={engine}
                busy={engineLoading || hardwareScanning}
                switching={engineSwitching}
                onSwitch={onSwitchEngine}
                onRefresh={onRefreshEngine}
                onRescan={onRescanHardware}
              />
            ) : (
              !engineError && <p className="text-dim">Checking</p>
            )}
          </section>
        </div>
      </div>
    </aside>
  );
}
