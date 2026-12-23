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

function SectionHeader({
  title,
  right,
}: {
  title: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-edge px-3">
      <h2 className="text-[11px] font-semibold tracking-[0.06em] text-slate-400 uppercase">
        {title}
      </h2>
      {right}
    </div>
  );
}

function Meter({ percent }: { percent: number }) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div aria-hidden="true" className="h-[2px] w-11 shrink-0 overflow-hidden bg-edge">
      <div
        className="h-full bg-slate-300 transition-[width] duration-100"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

function ReadoutRow({
  label,
  value,
  unit,
  reserveUnit = false,
  percent,
  unavailable = false,
  wrapValue = false,
}: {
  label: string;
  value: string;
  unit?: string;
  reserveUnit?: boolean;
  percent?: number | null;
  unavailable?: boolean;
  wrapValue?: boolean;
}) {
  const showUnitSlot = !unavailable && (unit !== undefined || reserveUnit);
  const showMeter = !unavailable && percent !== undefined && percent !== null;

  return (
    <div
      className={`grid min-h-7 items-center gap-x-2 border-b border-edge px-3 ${
        showMeter ? 'grid-cols-[4.25rem_2.75rem_minmax(0,1fr)]' : 'grid-cols-[auto_minmax(0,1fr)]'
      } ${wrapValue ? 'items-start py-1.5' : 'py-1'}`}
    >
      <span className="shrink-0 text-xs text-slate-400">{label}</span>
      {showMeter && <Meter percent={percent} />}
      <div
        className={`flex min-w-0 items-center justify-end gap-2 ${
          wrapValue ? 'text-right' : 'whitespace-nowrap'
        }`}
      >
        {unavailable ? (
          <span className="text-[11px] text-slate-400">Not measured</span>
        ) : (
          <span
            className={`font-mono text-xs text-slate-100 tabular-nums ${
              wrapValue ? 'min-w-0 break-words' : ''
            }`}
          >
            {value}
          </span>
        )}
        {showUnitSlot && (
          <span className="w-7 shrink-0 text-left font-mono text-[11px] text-slate-400 tabular-nums">
            {unit ?? ''}
          </span>
        )}
      </div>
    </div>
  );
}

function CapabilityRow({
  label,
  value,
}: {
  label: string;
  value: boolean | null;
}) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-2 border-b border-edge px-3 py-1">
      <span className="min-w-0 truncate font-mono text-[11px] text-slate-400" title={label}>
        {label}
      </span>
      {value === true ? (
        <StatusLed state="on" label="Supported" mono />
      ) : (
        <span className="shrink-0 font-mono text-[11px] text-slate-400">
          {value === false ? 'Unsupported' : 'Unknown'}
        </span>
      )}
    </div>
  );
}

function GpuRows({ gpu, index }: { gpu: GpuProfile; index: number }) {
  return (
    <div>
      <div className="flex h-7 items-center justify-between gap-2 border-b border-edge px-3">
        <span className="font-mono text-[11px] font-medium tracking-[0.04em] text-slate-300 uppercase">
          GPU {index + 1}
        </span>
        <span className="font-mono text-[11px] text-slate-400 uppercase">{gpu.vendor}</span>
      </div>
      <ReadoutRow label="Model" value={gpu.name} wrapValue />
      <ReadoutRow
        label="Driver"
        value={gpu.driverVersion ?? 'Not reported'}
        unavailable={false}
        wrapValue
      />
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
      <CapabilityRow label="shaderBufferInt64Atomics" value={gpu.shaderBufferInt64Atomics} />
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
        {/* Telemetry readout table */}
        <section aria-label="Live telemetry" className="shrink-0">
          <SectionHeader
            title="Telemetry"
            right={
              telemetry ? (
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {formatClockTime(telemetry.timestamp)}
                </span>
              ) : (
                <span className="font-mono text-[11px] text-slate-400">Waiting</span>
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
              unavailable={telemetry === null || telemetry.gpuLoadPercent === null}
            />
            <ReadoutRow
              label="VRAM used"
              value={
                telemetry?.vramUsedBytes !== null && telemetry
                  ? formatBytes(telemetry.vramUsedBytes)
                  : ''
              }
              unavailable={telemetry === null || telemetry.vramUsedBytes === null}
            />
            <ReadoutRow
              label="Tokens in"
              value={telemetry ? formatNumber(telemetry.inputTokens) : ''}
              reserveUnit
              unavailable={telemetry === null}
            />
            <ReadoutRow
              label="Tokens out"
              value={telemetry ? formatNumber(telemetry.outputTokens) : ''}
              reserveUnit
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
              unavailable={telemetry === null || telemetry.tokensPerSecond === null}
            />
            <ReadoutRow
              label="Latency"
              value={
                telemetry?.latencyMs !== null && telemetry
                  ? `${Math.round(telemetry.latencyMs)}`
                  : ''
              }
              unit="ms"
              unavailable={telemetry === null || telemetry.latencyMs === null}
            />
          </div>
        </section>

        {/* Hardware readout table */}
        <section aria-label="Hardware" className="shrink-0">
          <SectionHeader
            title="Hardware"
            right={
              hardwareScanning ? (
                <span
                  role="status"
                  aria-live="polite"
                  className="font-mono text-[11px] font-medium tracking-[0.04em] text-slate-300 uppercase"
                >
                  Scanning
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onRescanHardware}
                  className="control inline-flex h-6 shrink-0 cursor-pointer items-center rounded px-2 text-[11px] font-medium whitespace-nowrap text-slate-100"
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
                    ? `${hardware.cpu.physicalCores} / ${hardware.cpu.logicalCores} thr`
                    : `${hardware.cpu.logicalCores} thr`
                }
              />
              <ReadoutRow label="RAM total" value={formatBytes(hardware.ram.totalBytes)} />
              <ReadoutRow label="RAM free" value={formatBytes(hardware.ram.freeBytes)} />
              <ReadoutRow label="Scanned" value={formatClockTime(hardware.scannedAt)} />
              {hardware.gpus.length === 0 ? (
                <div className="flex h-7 items-center justify-between border-b border-edge px-3">
                  <span className="text-xs text-slate-400">GPU</span>
                  <span className="font-mono text-[11px] text-slate-400">None detected</span>
                </div>
              ) : (
                hardware.gpus.map((gpu, idx) => (
                  <GpuRows key={`${gpu.name}-${idx}`} gpu={gpu} index={idx} />
                ))
              )}
            </div>
          ) : (
            <p className="border-b border-edge px-3 py-3 text-xs text-slate-400">
              No hardware profile.
            </p>
          )}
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
                className="control flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-slate-300 hover:text-slate-100"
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
              <ReadoutRow
                label="Loaded model"
                value={engine.runningModelId ?? 'None'}
                wrapValue
              />
              <ReadoutRow
                label="Recommended"
                value={RUNTIME_LABELS[engine.recommendation.runtime]}
              />
              <ReadoutRow
                label="Target model"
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
                value={engine.recommendation.tier ?? ''}
                unavailable={engine.recommendation.tier === null}
              />

              <p className="border-b border-edge px-3 py-2 text-xs leading-relaxed text-slate-300">
                {engine.recommendation.reason}
              </p>

              <div className="flex h-7 items-center border-b border-edge px-3">
                <h3 className="text-[11px] font-semibold tracking-[0.06em] text-slate-400 uppercase">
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
                      className="grid h-8 grid-cols-[minmax(0,1fr)_auto_4.5rem] items-center gap-2 border-b border-edge px-3"
                    >
                      <div className="flex min-w-0 items-baseline gap-1.5">
                        <span className="truncate text-xs font-medium text-slate-100">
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
                      <StatusLed state={state} label={stateLabel} mono />
                    </li>
                  );
                })}
              </ul>

              {engine.engine !== 'none' && (
                <div>
                  <div className="flex h-7 items-center justify-between border-b border-edge px-3">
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
                          className="flex min-h-7 items-center justify-between gap-2 border-b border-edge px-3 py-1 font-mono text-[11px]"
                        >
                          <span className="min-w-0 truncate text-slate-100" title={model.id}>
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
