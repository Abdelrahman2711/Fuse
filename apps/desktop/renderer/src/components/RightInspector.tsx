import type {
  GpuProfile,
  HardwareProfile,
  LocalEngineStatus,
  LocalRuntimeId,
  TelemetrySnapshot,
} from '@fuse/shared';
import { type RefObject } from 'react';
import {
  RUNTIME_LABELS,
  formatBytes,
  formatBytesOrDash,
  formatClockTime,
  formatContextTokens,
  formatNumber,
  formatPercent,
} from '../lib/format.ts';
import { AlertIcon, CpuIcon, GpuIcon, RefreshIcon } from './Icons.tsx';
import { type LedTone, StatusLed } from './StatusLed.tsx';

function CapabilityChip({
  label,
  value,
}: {
  label: string;
  value: boolean | null;
}) {
  const tone: LedTone = value === true ? 'ready' : value === false ? 'warn' : 'offline';
  const statusLabel = value === true ? 'Supported' : value === false ? 'Unsupported' : 'Unknown';

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded border border-edge bg-chassis px-2 py-1.5">
      <span className="font-mono text-[10px] leading-none text-slate-300">
        {label}
      </span>
      <StatusLed tone={tone} label={statusLabel} mono />
    </div>
  );
}

function GpuCard({ gpu }: { gpu: GpuProfile }) {
  const memoryMissing = gpu.vramBytes === null && gpu.sharedMemoryBytes === null;

  return (
    <article className="panel-recessed space-y-2 rounded-md p-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-1.5">
          <GpuIcon width={14} height={14} className="mt-0.5 shrink-0 text-glow" />
          <h4 className="break-words text-xs font-semibold leading-snug text-slate-100">
            {gpu.name}
          </h4>
        </div>
        <span className="shrink-0 rounded border border-edge bg-surface px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-300">
          {gpu.vendor}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 font-mono text-[11px]">
        <div>
          <dt className="text-[10px] text-slate-400">Driver</dt>
          <dd className="truncate text-slate-200">{gpu.driverVersion ?? 'Not reported'}</dd>
        </div>
        <div>
          <dt className="text-[10px] text-slate-400">
            {gpu.vramBytes !== null ? 'Dedicated VRAM' : 'Shared memory'}
          </dt>
          <dd className="text-slate-200 tabular-nums">
            {gpu.vramBytes !== null
              ? formatBytes(gpu.vramBytes)
              : gpu.sharedMemoryBytes !== null
                ? formatBytes(gpu.sharedMemoryBytes)
                : 'Not measured'}
          </dd>
        </div>
        {gpu.vramBytes !== null && gpu.sharedMemoryBytes !== null && (
          <div className="col-span-2 flex items-center justify-between text-[10px]">
            <dt className="text-slate-400">Shared memory</dt>
            <dd className="text-slate-300 tabular-nums">{formatBytes(gpu.sharedMemoryBytes)}</dd>
          </div>
        )}
        {memoryMissing && (
          <div className="col-span-2 text-[10px] text-slate-400">
            VRAM and shared memory were not reported by the probe.
          </div>
        )}
      </dl>

      <div className="space-y-1 pt-0.5">
        <CapabilityChip label="Vulkan" value={gpu.vulkanSupported} />
        <CapabilityChip label="shaderBufferInt64Atomics" value={gpu.shaderBufferInt64Atomics} />
        {(gpu.vulkanSupported === null || gpu.shaderBufferInt64Atomics === null) && (
          <p className="text-[10px] leading-snug text-slate-400">
            Unknown capabilities are treated as unsupported during engine routing.
          </p>
        )}
      </div>
    </article>
  );
}

function TelemetryTile({
  label,
  value,
  subtext,
  percent,
  unavailable = false,
}: {
  label: string;
  value: string;
  subtext?: string;
  percent?: number | null;
  unavailable?: boolean;
}) {
  return (
    <div className="panel-recessed flex flex-col justify-between gap-1 rounded-md p-2.5">
      <div className="flex items-center justify-between gap-1">
        <span className="text-[10px] font-semibold tracking-[0.07em] text-slate-400 uppercase">
          {label}
        </span>
      </div>
      <div className="font-mono text-base font-semibold leading-tight tabular-nums">
        <span className={unavailable ? 'text-slate-400' : 'text-glow'}>{value}</span>
      </div>
      {percent !== undefined && percent !== null && (
        <div
          aria-hidden="true"
          className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-surface"
        >
          <div
            className="h-full rounded-full bg-electric transition-[width] duration-300"
            style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
          />
        </div>
      )}
      <span className="truncate font-mono text-[10px] text-slate-400 tabular-nums">
        {unavailable ? 'Not measured' : (subtext ?? '\u00A0')}
      </span>
    </div>
  );
}

interface RightInspectorProps {
  hardware: HardwareProfile | null;
  hardwareLoading: boolean;
  hardwareScanning: boolean;
  hardwareError: string | null;
  onRescanHardware: () => void;

  engine: LocalEngineStatus | null;
  engineLoading: boolean;
  engineError: string | null;
  onRetryEngine: () => void;
  engineSectionRef: RefObject<HTMLElement | null>;

  telemetry: TelemetrySnapshot | null;
}

export function RightInspector({
  hardware,
  hardwareLoading,
  hardwareScanning,
  hardwareError,
  onRescanHardware,
  engine,
  engineLoading,
  engineError,
  onRetryEngine,
  engineSectionRef,
  telemetry,
}: RightInspectorProps) {
  const ram = telemetry
    ? { totalBytes: telemetry.ramTotalBytes, freeBytes: telemetry.ramFreeBytes }
    : hardware?.ram ?? null;
  const ramUsedBytes = ram ? Math.max(0, ram.totalBytes - ram.freeBytes) : null;
  const ramPercent =
    ram && ram.totalBytes > 0 && ramUsedBytes !== null
      ? (ramUsedBytes / ram.totalBytes) * 100
      : null;

  const runtimeOrder: LocalRuntimeId[] = ['magnitude', 'ollama'];

  return (
    <aside
      aria-label="Telemetry and hardware"
      className="flex min-h-0 flex-col border-edge bg-surface/40 min-[960px]:border-l max-[959px]:border-t"
    >
      <div className="zone-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
        {/* Live Telemetry Tiles */}
        <section aria-label="Live telemetry" className="panel-tactile rounded-md p-3">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-semibold tracking-[0.09em] text-slate-400 uppercase">
              Live telemetry
            </h2>
            {telemetry ? (
              <StatusLed
                tone="live"
                label={formatClockTime(telemetry.timestamp)}
                mono
                pulse
              />
            ) : (
              <StatusLed tone="offline" label="Waiting" mono />
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <TelemetryTile
              label="CPU load"
              value={formatPercent(telemetry?.cpuLoadPercent ?? null)}
              percent={telemetry?.cpuLoadPercent ?? null}
              subtext={telemetry?.cpuLoadPercent !== null && telemetry ? 'Host utilization' : undefined}
              unavailable={telemetry?.cpuLoadPercent === null || telemetry === null}
            />
            <TelemetryTile
              label="RAM used"
              value={ramPercent !== null ? formatPercent(ramPercent) : '—'}
              percent={ramPercent}
              subtext={
                ram && ramUsedBytes !== null
                  ? `${formatBytes(ramUsedBytes)} / ${formatBytes(ram.totalBytes)}`
                  : undefined
              }
              unavailable={ram === null}
            />
            <TelemetryTile
              label="GPU load"
              value={formatPercent(telemetry?.gpuLoadPercent ?? null)}
              percent={telemetry?.gpuLoadPercent ?? null}
              subtext={telemetry?.gpuLoadPercent !== null && telemetry ? 'Active adapter' : undefined}
              unavailable={telemetry?.gpuLoadPercent === null || telemetry === null}
            />
            <TelemetryTile
              label="VRAM used"
              value={formatBytesOrDash(telemetry?.vramUsedBytes ?? null)}
              subtext={telemetry?.vramUsedBytes !== null && telemetry ? 'Allocated VRAM' : undefined}
              unavailable={telemetry?.vramUsedBytes === null || telemetry === null}
            />
            <TelemetryTile
              label="Tokens in / out"
              value={
                telemetry
                  ? `${formatNumber(telemetry.inputTokens)} / ${formatNumber(telemetry.outputTokens)}`
                  : '—'
              }
              subtext={telemetry ? 'Session totals' : undefined}
              unavailable={telemetry === null}
            />
            <TelemetryTile
              label="Tokens / sec"
              value={
                telemetry?.tokensPerSecond !== null && telemetry !== null
                  ? `${telemetry.tokensPerSecond.toFixed(1)}`
                  : '—'
              }
              subtext={telemetry?.tokensPerSecond !== null && telemetry ? 't/s throughput' : undefined}
              unavailable={telemetry?.tokensPerSecond === null || telemetry === null}
            />
            <div className="col-span-2">
              <TelemetryTile
                label="Latency"
                value={
                  telemetry?.latencyMs !== null && telemetry !== null
                    ? `${Math.round(telemetry.latencyMs)} ms`
                    : '—'
                }
                subtext={telemetry?.latencyMs !== null && telemetry ? 'Round-trip sample' : undefined}
                unavailable={telemetry?.latencyMs === null || telemetry === null}
              />
            </div>
          </div>
        </section>

        {/* PC Spec Scanner */}
        <section aria-label="PC Spec Scanner" className="panel-tactile rounded-md p-3">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-semibold tracking-[0.09em] text-slate-400 uppercase">
              PC Spec Scanner
            </h2>
            <button
              type="button"
              onClick={onRescanHardware}
              disabled={hardwareScanning}
              className="btn-tactile inline-flex cursor-pointer items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium text-slate-100"
            >
              <RefreshIcon
                width={12}
                height={12}
                className={hardwareScanning ? 'animate-spin text-glow' : 'text-glow'}
              />
              <span>{hardwareScanning ? 'Scanning…' : 'Rescan Hardware'}</span>
            </button>
          </div>

          {hardwareScanning && (
            <div
              role="status"
              aria-live="polite"
              className="mb-2.5 rounded border border-electric/45 bg-cobalt/15 px-2.5 py-2 text-xs text-slate-200"
            >
              <p className="font-medium text-glow">Scanning CPU, RAM, and GPUs…</p>
              <p className="mt-0.5 text-[11px] text-slate-300">
                This can take about 5 seconds. Engine status reloads automatically when done.
              </p>
              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-chassis">
                <div className="h-full w-2/5 animate-pulse rounded-full bg-electric" />
              </div>
            </div>
          )}

          {hardwareError && (
            <div
              role="alert"
              className="mb-2.5 space-y-2 rounded border border-rose-500/35 bg-rose-950/35 p-2.5 text-xs text-rose-200"
            >
              <p className="flex items-start gap-1.5">
                <AlertIcon width={13} height={13} className="mt-0.5 shrink-0 text-rose-300" />
                <span>{hardwareError}</span>
              </p>
            </div>
          )}

          {hardwareLoading && !hardware ? (
            <div className="space-y-2 py-1" role="status" aria-live="polite">
              <div className="h-14 animate-pulse rounded bg-chassis" />
              <div className="h-24 animate-pulse rounded bg-chassis" />
              <span className="sr-only">Scanning hardware…</span>
            </div>
          ) : hardware ? (
            <div className="space-y-2.5">
              {/* CPU */}
              <div className="panel-recessed rounded-md p-2.5">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.07em] text-slate-400 uppercase">
                  <CpuIcon width={12} height={12} className="text-glow" />
                  <span>CPU</span>
                </div>
                <p className="break-words text-xs font-semibold text-slate-100">
                  {hardware.cpu.model}
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-300 tabular-nums">
                  {hardware.cpu.physicalCores !== null
                    ? `${hardware.cpu.physicalCores} cores · ${hardware.cpu.logicalCores} threads`
                    : `${hardware.cpu.logicalCores} logical threads (physical count unavailable)`}
                </p>
              </div>

              {/* RAM live bar */}
              <div className="panel-recessed rounded-md p-2.5">
                <div className="mb-1 flex items-center justify-between gap-2 text-[10px] font-semibold tracking-[0.07em] text-slate-400 uppercase">
                  <span>Memory (RAM)</span>
                  {ram && (
                    <span className="font-mono text-[11px] font-normal text-glow tabular-nums">
                      {formatBytes(ram.freeBytes)} free
                    </span>
                  )}
                </div>
                {ram && ramUsedBytes !== null && ramPercent !== null && (
                  <>
                    <div
                      role="progressbar"
                      aria-label="RAM usage"
                      aria-valuenow={Math.round(ramPercent)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-2 w-full overflow-hidden rounded-full bg-surface"
                    >
                      <div
                        className="h-full rounded-full bg-electric transition-[width] duration-300"
                        style={{ width: `${Math.max(0, Math.min(100, ramPercent))}%` }}
                      />
                    </div>
                    <p className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-slate-300 tabular-nums">
                      <span>{formatBytes(ramUsedBytes)} used</span>
                      <span>{formatBytes(ram.totalBytes)} total</span>
                    </p>
                  </>
                )}
              </div>

              {/* GPUs */}
              <div className="space-y-2">
                <h3 className="flex items-center justify-between text-[10px] font-semibold tracking-[0.07em] text-slate-400 uppercase">
                  <span>GPUs</span>
                  <span className="font-mono text-[10px] text-slate-300 tabular-nums">
                    {hardware.gpus.length} detected
                  </span>
                </h3>
                {hardware.gpus.length === 0 ? (
                  <p className="panel-recessed rounded-md p-2.5 text-xs text-slate-400">
                    No discrete or integrated GPU detected.
                  </p>
                ) : (
                  hardware.gpus.map((gpu, idx) => (
                    <GpuCard key={`${gpu.name}-${idx}`} gpu={gpu} />
                  ))
                )}
              </div>

              <p className="text-right font-mono text-[10px] text-slate-400 tabular-nums">
                Last scan: {formatClockTime(hardware.scannedAt)}
              </p>
            </div>
          ) : (
            <p className="panel-recessed rounded p-2.5 text-xs text-slate-400">
              No hardware profile available yet. Click Rescan Hardware to probe this PC.
            </p>
          )}
        </section>

        {/* Local Brain Engine Card */}
        <section
          ref={engineSectionRef}
          tabIndex={-1}
          aria-label="Local Brain engine"
          className="panel-tactile rounded-md p-3"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-semibold tracking-[0.09em] text-slate-400 uppercase">
              Local Brain engine
            </h2>
            <button
              type="button"
              onClick={onRetryEngine}
              disabled={engineLoading}
              aria-label="Reload local engine status"
              title="Reload engine status"
              className="btn-tactile flex h-6 w-6 cursor-pointer items-center justify-center rounded text-slate-300"
            >
              <RefreshIcon width={11} height={11} />
            </button>
          </div>

          {engineLoading && !engine ? (
            <div className="space-y-2 py-1" role="status" aria-live="polite">
              <div className="h-20 animate-pulse rounded bg-chassis" />
              <div className="h-20 animate-pulse rounded bg-chassis" />
              <span className="sr-only">Checking local engine…</span>
            </div>
          ) : engineError && !engine ? (
            <div
              role="alert"
              className="space-y-2 rounded border border-rose-500/35 bg-rose-950/35 p-2.5 text-xs text-rose-200"
            >
              <p className="flex items-start gap-1.5">
                <AlertIcon width={13} height={13} className="mt-0.5 shrink-0 text-rose-300" />
                <span>{engineError}</span>
              </p>
              <button
                type="button"
                onClick={onRetryEngine}
                className="btn-tactile inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] text-slate-100"
              >
                <RefreshIcon width={11} height={11} />
                Retry
              </button>
            </div>
          ) : engine ? (
            <div className="space-y-3">
              {/* Sub-block 1: RECOMMENDED (distinct from installed) */}
              <div className="rounded-md border border-electric/50 bg-cobalt/12 p-2.5">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold tracking-[0.08em] text-glow uppercase">
                    Recommended for this PC
                  </span>
                  <span className="rounded border border-electric/60 bg-cobalt/25 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                    {RUNTIME_LABELS[engine.recommendation.runtime]}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-200">
                  {engine.recommendation.reason}
                </p>

                <dl className="mt-2.5 grid grid-cols-2 gap-x-2 gap-y-2 border-t border-edge/80 pt-2 font-mono text-[11px]">
                  <div className="col-span-2">
                    <dt className="text-[10px] text-slate-400">Recommended model</dt>
                    <dd className="break-all text-slate-100">
                      {engine.recommendation.modelId ?? 'No safe local model'}
                      {engine.recommendation.modelSizeBytes !== null && (
                        <span className="ml-1.5 text-slate-400 tabular-nums">
                          ({formatBytes(engine.recommendation.modelSizeBytes)})
                        </span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-slate-400">Tier</dt>
                    <dd className="capitalize text-slate-200">
                      {engine.recommendation.tier ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-slate-400">Safe context cap</dt>
                    <dd className="text-slate-200 tabular-nums">
                      {formatContextTokens(engine.recommendation.contextCapTokens)}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Sub-block 2: INSTALLED & ROUTED */}
              <div className="panel-recessed space-y-2.5 rounded-md p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold tracking-[0.08em] text-slate-400 uppercase">
                    Installed runtimes
                  </span>
                  <span className="font-mono text-[10px] text-slate-300">
                    Routed:{' '}
                    <strong className="text-slate-100">
                      {engine.engine === 'none' ? 'None' : RUNTIME_LABELS[engine.engine]}
                    </strong>
                  </span>
                </div>

                <ul className="space-y-1.5">
                  {runtimeOrder.map((id) => {
                    const rt = engine.runtimes[id];
                    const isRecommended = engine.recommendation.runtime === id;
                    const isRouted = engine.engine === id;
                    const serverTone: LedTone = !rt.installed
                      ? 'offline'
                      : rt.running
                        ? 'ready'
                        : 'warn';
                    const serverLabel = !rt.installed
                      ? 'Not installed'
                      : rt.running
                        ? 'Running'
                        : 'Stopped';

                    return (
                      <li
                        key={id}
                        className={`rounded border px-2.5 py-2 ${
                          isRouted ? 'border-edge bg-surface' : 'border-edge/70 bg-chassis'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="text-xs font-semibold text-slate-100">
                              {RUNTIME_LABELS[id]}
                            </span>
                            {isRecommended && (
                              <span className="rounded border border-electric/45 px-1 py-0.5 font-mono text-[9px] leading-none text-glow uppercase">
                                Rec
                              </span>
                            )}
                          </div>
                          <StatusLed tone={serverTone} label={serverLabel} mono />
                        </div>
                        <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-slate-400">
                          <span>
                            {rt.installed ? 'Installed' : 'Missing'}
                            {rt.version !== null ? ` · v${rt.version}` : ''}
                          </span>
                          {isRouted && <span className="text-glow">Active route</span>}
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <div className="border-t border-edge pt-2 font-mono text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-400 uppercase">Loaded model</span>
                    <span className="truncate text-slate-100">
                      {engine.runningModelId ?? 'None loaded'}
                    </span>
                  </div>
                </div>

                {engine.engine === 'none' && (
                  <p className="rounded border border-amber-500/35 bg-amber-950/30 px-2 py-1.5 text-[11px] leading-snug text-amber-200">
                    No suitable runtime is installed yet. Install{' '}
                    {RUNTIME_LABELS[engine.recommendation.runtime]} to run local models.
                  </p>
                )}

                {engine.engine !== 'none' && (
                  <div className="border-t border-edge pt-2">
                    <p className="mb-1 text-[10px] font-semibold tracking-[0.07em] text-slate-400 uppercase">
                      Available models ({engine.availableModels.length})
                    </p>
                    {engine.availableModels.length === 0 ? (
                      <p className="text-[11px] text-slate-400">
                        {engine.runtimes[engine.engine].running
                          ? 'No models downloaded in this runtime yet.'
                          : `Start ${RUNTIME_LABELS[engine.engine]} to list installed models.`}
                      </p>
                    ) : (
                      <ul className="space-y-1">
                        {engine.availableModels.map((model) => (
                          <li
                            key={model.id}
                            className="flex items-center justify-between gap-2 rounded bg-surface px-2 py-1 font-mono text-[10px]"
                          >
                            <span className="truncate text-slate-200" title={model.id}>
                              {model.id}
                            </span>
                            <span className="shrink-0 text-slate-400 tabular-nums">
                              {model.sizeBytes !== null ? formatBytes(model.sizeBytes) : '—'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              {engineError && (
                <p role="alert" className="text-[11px] text-rose-300">
                  Refresh failed: {engineError}
                </p>
              )}
            </div>
          ) : null}
        </section>
      </div>
    </aside>
  );
}
