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
  formatClockTime,
  formatContextTokens,
  formatNumber,
} from '../lib/format.ts';
import { AlertIcon, RefreshIcon } from './Icons.tsx';
import { type LedState, StatusLed } from './StatusLed.tsx';

function capitalize(value: string): string {
  return value.length === 0 ? value : `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}

function SectionHeader({
  title,
  right,
  alignBaseline = false,
}: {
  title: string;
  right?: React.ReactNode;
  alignBaseline?: boolean;
}) {
  return (
    <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-edge px-3">
      {alignBaseline ? (
        <div className="flex w-full items-baseline justify-between gap-2">
          <h2 className="text-[11px] leading-none font-semibold tracking-[0.06em] text-slate-400 uppercase">
            {title}
          </h2>
          {right}
        </div>
      ) : (
        <>
          <h2 className="text-[11px] leading-none font-semibold tracking-[0.06em] text-slate-400 uppercase">
            {title}
          </h2>
          {right}
        </>
      )}
    </div>
  );
}

function ReadoutRow({
  label,
  value,
  unit,
  percent,
  tone = 'static',
  unavailable = false,
  wrapValue = false,
}: {
  label: string;
  value: string;
  unit?: string;
  percent?: number | null;
  tone?: 'live' | 'static';
  unavailable?: boolean;
  wrapValue?: boolean;
}) {
  const showMeter = !unavailable && percent !== undefined && percent !== null;
  const clamped = showMeter ? Math.max(0, Math.min(100, percent)) : 0;
  const valueClass =
    tone === 'live'
      ? 'font-mono text-xs leading-4 font-medium text-slate-100 tabular-nums'
      : 'font-mono text-xs leading-4 font-normal text-slate-300 tabular-nums';

  return (
    <div
      className={`relative grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 px-3 ${
        wrapValue ? 'min-h-7 py-[4px] leading-4' : 'h-7 content-center leading-none'
      } ${showMeter ? '' : 'border-b border-edge'}`}
    >
      <span className="shrink-0 text-xs leading-4 text-slate-400">{label}</span>
      <div className="min-w-0 text-right leading-4">
        {unavailable ? (
          <span className="text-[11px] leading-4 text-slate-400">Not measured</span>
        ) : (
          <span className={`${valueClass} ${wrapValue ? 'break-words' : 'whitespace-nowrap'}`}>
            {value}
            {unit !== undefined && (
              <span className="ml-1 font-mono text-[11px] leading-4 font-normal text-slate-400 tabular-nums">
                {unit}
              </span>
            )}
          </span>
        )}
      </div>
      {showMeter && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-3 bottom-0 left-3 h-[2px] bg-edge"
        >
          <div
            className="h-full bg-slate-300 transition-[width] duration-100"
            style={{ width: `${clamped}%` }}
          />
        </div>
      )}
    </div>
  );
}

function CapabilityRow({
  label,
  value,
  monoLabel = false,
}: {
  label: string;
  value: boolean | null;
  monoLabel?: boolean;
}) {
  const statusText = value === true ? 'Supported' : value === false ? 'Unsupported' : 'Unknown';

  return (
    <div className="grid h-7 grid-cols-[auto_minmax(0,1fr)] items-baseline content-center gap-x-3 border-b border-edge px-3 leading-none">
      <span
        className={`min-w-0 truncate leading-4 text-slate-400 ${
          monoLabel ? 'font-mono text-[11px]' : 'text-xs'
        }`}
        title={label}
      >
        {label}
      </span>
      <span
        className={`text-right font-mono text-xs leading-4 font-normal whitespace-nowrap ${
          value === true ? 'text-slate-300' : 'text-slate-400'
        }`}
      >
        {statusText}
      </span>
    </div>
  );
}

function GpuRows({ gpu, index }: { gpu: GpuProfile; index: number }) {
  return (
    <div>
      <div className="grid h-7 grid-cols-[minmax(0,1fr)_auto] items-baseline content-center gap-2 border-b border-edge px-3">
        <span className="font-mono text-[11px] font-medium tracking-[0.04em] text-slate-300 uppercase">
          GPU {index + 1}
        </span>
        <span className="font-mono text-[11px] text-slate-400 uppercase">{gpu.vendor}</span>
      </div>
      <ReadoutRow label="Model" value={gpu.name} wrapValue />
      <ReadoutRow label="Driver" value={gpu.driverVersion ?? 'Not reported'} wrapValue />
      <ReadoutRow
        label="Dedicated VRAM"
        value={gpu.vramBytes !== null ? formatBytes(gpu.vramBytes) : ''}
        unavailable={gpu.vramBytes === null}
      />
      {(gpu.sharedMemoryBytes !== null || gpu.vramBytes === null) && (
        <ReadoutRow
          label="Shared memory"
          value={gpu.sharedMemoryBytes !== null ? formatBytes(gpu.sharedMemoryBytes) : ''}
          unavailable={gpu.sharedMemoryBytes === null}
        />
      )}
      <CapabilityRow label="Vulkan" value={gpu.vulkanSupported} />
      <CapabilityRow
        label="shaderBufferInt64Atomics"
        value={gpu.shaderBufferInt64Atomics}
        monoLabel
      />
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
      className="flex min-h-0 flex-col border-edge bg-surface max-[959px]:border-t min-[960px]:border-l"
    >
      <div className="zone-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
        {/* Live telemetry readout table */}
        <section aria-label="Live telemetry" className="shrink-0">
          <SectionHeader
            title="Telemetry"
            alignBaseline
            right={
              telemetry ? (
                <span className="font-mono text-[11px] leading-none text-slate-400 tabular-nums">
                  {formatClockTime(telemetry.timestamp)}
                </span>
              ) : (
                <span className="font-mono text-[11px] leading-none text-slate-400">Waiting</span>
              )
            }
          />
          <div>
            <ReadoutRow
              label="CPU load"
              value={
                telemetry?.cpuLoadPercent !== null && telemetry
                  ? `${Math.round(telemetry.cpuLoadPercent)}`
                  : ''
              }
              unit="%"
              percent={telemetry?.cpuLoadPercent ?? null}
              tone="live"
              unavailable={telemetry === null || telemetry.cpuLoadPercent === null}
            />
            <ReadoutRow
              label="RAM used"
              value={
                ram && ramUsedBytes !== null
                  ? `${formatBytes(ramUsedBytes)} / ${formatBytes(ram.totalBytes)}`
                  : ''
              }
              percent={ramPercent}
              tone="live"
              unavailable={ram === null}
            />
            <ReadoutRow
              label="GPU load"
              value={
                telemetry?.gpuLoadPercent !== null && telemetry
                  ? `${Math.round(telemetry.gpuLoadPercent)}`
                  : ''
              }
              unit="%"
              tone="live"
              unavailable={telemetry === null || telemetry.gpuLoadPercent === null}
            />
            <ReadoutRow
              label="VRAM used"
              value={
                telemetry?.vramUsedBytes !== null && telemetry
                  ? formatBytes(telemetry.vramUsedBytes)
                  : ''
              }
              tone="live"
              unavailable={telemetry === null || telemetry.vramUsedBytes === null}
            />
            <ReadoutRow
              label="Tokens in"
              value={telemetry ? formatNumber(telemetry.inputTokens) : ''}
              tone="live"
              unavailable={telemetry === null}
            />
            <ReadoutRow
              label="Tokens out"
              value={telemetry ? formatNumber(telemetry.outputTokens) : ''}
              tone="live"
              unavailable={telemetry === null}
            />
            <ReadoutRow
              label="Throughput"
              value={
                telemetry?.tokensPerSecond !== null && telemetry
                  ? telemetry.tokensPerSecond.toFixed(1)
                  : ''
              }
              unit="t/s"
              tone="live"
              unavailable={telemetry === null || telemetry.tokensPerSecond === null}
            />
            <ReadoutRow
              label="Latency"
              value={
                telemetry?.latencyMs !== null && telemetry
                  ? formatNumber(Math.round(telemetry.latencyMs))
                  : ''
              }
              unit="ms"
              tone="live"
              unavailable={telemetry === null || telemetry.latencyMs === null}
            />
          </div>
        </section>

        {/* Hardware readout table */}
        <section aria-label="Hardware" className="shrink-0">
          <SectionHeader
            title="Hardware"
            alignBaseline={hardwareScanning}
            right={
              hardwareScanning ? (
                <span
                  role="status"
                  aria-live="polite"
                  className="font-mono text-[11px] leading-none font-medium tracking-[0.04em] text-slate-300 uppercase"
                >
                  Scanning
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onRescanHardware}
                  className="control inline-flex h-6 shrink-0 cursor-pointer items-center self-center rounded px-2 text-[11px] font-medium whitespace-nowrap text-slate-100"
                >
                  Rescan
                </button>
              )
            }
          />

          {hardwareError && (
            <div role="alert" className="space-y-2 border-b border-edge px-3 py-2.5 text-xs text-slate-100">
              <p className="flex items-start gap-1.5 leading-snug">
                <AlertIcon width={13} height={13} className="mt-0.5 shrink-0" />
                <span className="break-words">{hardwareError}</span>
              </p>
              <button
                type="button"
                onClick={onRescanHardware}
                disabled={hardwareScanning}
                className="control inline-flex h-6 cursor-pointer items-center rounded px-2 text-[11px] font-medium text-slate-100"
              >
                Retry
              </button>
            </div>
          )}

          {hardwareLoading && !hardware ? (
            <div
              role="status"
              aria-live="polite"
              className="flex min-h-[140px] items-start border-b border-edge px-3 py-3 text-xs text-slate-400"
            >
              Loading
            </div>
          ) : hardware ? (
            <div>
              <ReadoutRow label="CPU" value={hardware.cpu.model} wrapValue />
              <ReadoutRow
                label="Cores"
                value={
                  hardware.cpu.physicalCores !== null
                    ? `${hardware.cpu.physicalCores} cores / ${hardware.cpu.logicalCores} threads`
                    : `${hardware.cpu.logicalCores} threads`
                }
              />
              <ReadoutRow label="RAM total" value={formatBytes(hardware.ram.totalBytes)} />
              <ReadoutRow label="Scanned" value={formatClockTime(hardware.scannedAt)} />
              {hardware.gpus.length === 0 ? (
                <div className="grid min-h-7 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 border-b border-edge px-3 py-1">
                  <span className="text-xs text-slate-400">GPU</span>
                  <span className="text-right font-mono text-[11px] text-slate-400">
                    None detected
                  </span>
                </div>
              ) : (
                hardware.gpus.map((gpu, idx) => (
                  <GpuRows key={`${gpu.name}-${idx}`} gpu={gpu} index={idx} />
                ))
              )}
            </div>
          ) : !hardwareError ? (
            <p className="border-b border-edge px-3 py-3 text-xs text-slate-400">
              No hardware profile.
            </p>
          ) : null}
        </section>

        {/* Local Brain readout table */}
        <section
          ref={engineSectionRef}
          tabIndex={-1}
          aria-label="Local Brain engine"
          className="shrink-0"
        >
          <SectionHeader
            title="Local Brain"
            right={
              <button
                type="button"
                onClick={onRetryEngine}
                disabled={engineLoading}
                aria-label="Reload local engine status"
                title="Reload engine status"
                className="control flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center self-center rounded text-slate-300 hover:text-slate-100"
              >
                <RefreshIcon width={12} height={12} />
              </button>
            }
          />

          {engineLoading && !engine ? (
            <div
              role="status"
              aria-live="polite"
              className="flex min-h-[120px] items-start border-b border-edge px-3 py-3 text-xs text-slate-400"
            >
              Loading
            </div>
          ) : engineError && !engine ? (
            <div role="alert" className="space-y-2 border-b border-edge px-3 py-2.5 text-xs text-slate-100">
              <p className="flex items-start gap-1.5 leading-snug">
                <AlertIcon width={13} height={13} className="mt-0.5 shrink-0" />
                <span className="break-words">{engineError}</span>
              </p>
              <button
                type="button"
                onClick={onRetryEngine}
                className="control inline-flex h-6 cursor-pointer items-center rounded px-2 text-[11px] font-medium text-slate-100"
              >
                Retry
              </button>
            </div>
          ) : engine ? (
            <div>
              <ReadoutRow
                label="Engine"
                value={engine.engine === 'none' ? 'None' : RUNTIME_LABELS[engine.engine]}
              />
              {engine.recommendation.runtime !== engine.engine && (
                <ReadoutRow
                  label="Recommended"
                  value={RUNTIME_LABELS[engine.recommendation.runtime]}
                />
              )}
              <ReadoutRow
                label="Loaded model"
                value={engine.runningModelId ?? 'None'}
                wrapValue
              />
              <ReadoutRow
                label="Model"
                value={engine.recommendation.modelId ?? 'None'}
                wrapValue
              />
              <ReadoutRow
                label="Size"
                value={
                  engine.recommendation.modelSizeBytes !== null
                    ? formatBytes(engine.recommendation.modelSizeBytes)
                    : ''
                }
                unavailable={engine.recommendation.modelSizeBytes === null}
              />
              <ReadoutRow
                label="Context"
                value={
                  engine.recommendation.contextCapTokens !== null
                    ? formatContextTokens(engine.recommendation.contextCapTokens)
                    : ''
                }
                unavailable={engine.recommendation.contextCapTokens === null}
              />
              <ReadoutRow
                label="Tier"
                value={engine.recommendation.tier !== null ? capitalize(engine.recommendation.tier) : ''}
                unavailable={engine.recommendation.tier === null}
              />

              <p className="border-b border-edge px-3 py-2 text-xs leading-relaxed text-slate-300">
                {engine.recommendation.reason}
              </p>

              <div className="flex h-7 items-center border-b border-edge px-3">
                <h3 className="text-[11px] leading-none font-semibold tracking-[0.06em] text-slate-400 uppercase">
                  Runtimes
                </h3>
              </div>
              <ul>
                {runtimeOrder.map((id) => {
                  const rt = engine.runtimes[id];
                  const isRecommended = engine.recommendation.runtime === id;
                  const state: LedState = rt.installed && rt.running ? 'on' : 'off';
                  const stateLabel = !rt.installed
                    ? 'Missing'
                    : rt.running
                      ? 'Running'
                      : 'Stopped';

                  return (
                    <li
                      key={id}
                      className="grid h-7 grid-cols-[minmax(0,1fr)_auto_auto] items-baseline content-center gap-2 border-b border-edge px-3 leading-4"
                    >
                      <div className="flex min-w-0 items-baseline gap-1.5">
                        <span className="truncate text-xs font-normal text-slate-300">
                          {RUNTIME_LABELS[id]}
                        </span>
                        {isRecommended && (
                          <span className="shrink-0 font-mono text-[11px] text-slate-400 uppercase">
                            rec
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                        {rt.version !== null ? `v${rt.version}` : ''}
                      </span>
                      <StatusLed
                        state={state}
                        label={stateLabel}
                        mono
                        className="justify-self-end"
                      />
                    </li>
                  );
                })}
              </ul>

              {engine.engine !== 'none' && (
                <div>
                  <div className="grid h-7 grid-cols-[minmax(0,1fr)_auto] items-baseline content-center gap-2 border-b border-edge px-3">
                    <h3 className="text-[11px] font-semibold tracking-[0.06em] text-slate-400 uppercase">
                      Models
                    </h3>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {engine.availableModels.length}
                    </span>
                  </div>
                  {engine.availableModels.length === 0 ? (
                    <p className="border-b border-edge px-3 py-2 text-xs text-slate-400">
                      {engine.runtimes[engine.engine].running
                        ? 'No models downloaded.'
                        : `Start ${RUNTIME_LABELS[engine.engine]} to list models.`}
                    </p>
                  ) : (
                    <ul>
                      {engine.availableModels.map((model) => (
                        <li
                          key={model.id}
                          className="grid min-h-7 grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 border-b border-edge px-3 pt-[5px] pb-[6px] font-mono text-[11px] leading-4"
                        >
                          <span className="min-w-0 truncate text-slate-300" title={model.id}>
                            {model.id}
                          </span>
                          <span className="shrink-0 text-slate-400 tabular-nums">
                            {model.sizeBytes !== null ? formatBytes(model.sizeBytes) : 'Not measured'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {engineError && (
                <div role="alert" className="space-y-1.5 border-b border-edge px-3 py-2 text-xs text-slate-100">
                  <p className="flex items-start gap-1.5">
                    <AlertIcon width={13} height={13} className="mt-0.5 shrink-0" />
                    <span className="break-words">Refresh failed: {engineError}</span>
                  </p>
                  <button
                    type="button"
                    onClick={onRetryEngine}
                    className="control inline-flex h-6 cursor-pointer items-center rounded px-2 text-[11px] font-medium text-slate-100"
                  >
                    Retry
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </section>
      </div>
    </aside>
  );
}
