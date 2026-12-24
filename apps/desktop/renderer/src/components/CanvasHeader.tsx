import {
  type HardwareProfile,
  LIFECYCLE_STAGES,
  type LifecycleStage,
  type LocalEngineStatus,
  type MissionExecution,
  type MissionSession,
  type TelemetrySnapshot,
  type WindowAction,
  type Workspace,
  stageBlocker,
} from '@fuse/shared';
import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { STAGE_DESCRIPTIONS, STAGE_LABELS, describeEngine, shortGpuName } from '../lib/format.ts';
import { IS_MAC } from '../lib/platform.ts';
import { WindowButtons } from './WindowButtons.tsx';

function Breadcrumb({
  workspace,
  mission,
  missionLabel,
  onOpenWorkspace,
}: {
  workspace: Workspace | null;
  mission: MissionSession | null;
  missionLabel: string | null;
  onOpenWorkspace: () => void;
}) {
  const separator = (
    <span aria-hidden="true" className="text-mute">
      /
    </span>
  );
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-2 whitespace-nowrap text-dim">
        {workspace && (
          <li className="flex shrink-0 items-center gap-2">
            {mission ? (
              <button
                type="button"
                onClick={onOpenWorkspace}
                title={workspace.path}
                className="max-w-24 truncate rounded-sm transition-colors hover:text-ink @5xl:max-w-40"
              >
                {workspace.name}
              </button>
            ) : (
              <span title={workspace.path} className="max-w-24 truncate @5xl:max-w-40">
                {workspace.name}
              </span>
            )}
            {separator}
          </li>
        )}
        {mission && (
          <li className="flex shrink-0 items-center gap-2">
            {missionLabel}
            {separator}
          </li>
        )}
        <li aria-current="page" title={mission?.title} className="min-w-0 truncate font-medium text-ink">
          {mission?.title ?? 'New mission'}
        </li>
      </ol>
    </nav>
  );
}

function StagePill({
  mission,
  execution,
  busy,
  onChange,
}: {
  mission: MissionSession | null;
  execution: MissionExecution | null;
  busy: boolean;
  onChange: (stage: LifecycleStage) => void;
}) {
  const current = mission ? LIFECYCLE_STAGES.indexOf(mission.stage) : -1;

  function blockerOf(stage: LifecycleStage): string | null {
    if (mission === null) return 'Open a mission to set its stage';
    if (mission.stage === stage) return null;
    if (execution === null || busy) return 'Wait until the mission is ready';
    return stageBlocker(stage, mission.status, execution);
  }

  return (
    <nav aria-label="Mission lifecycle stage">
      <ol className="pill p-1">
        {LIFECYCLE_STAGES.map((stage, index) => (
          <li key={stage} className="flex">
            <button
              type="button"
              disabled={blockerOf(stage) !== null}
              aria-current={index === current ? 'step' : undefined}
              title={blockerOf(stage) ?? STAGE_DESCRIPTIONS[stage]}
              onClick={() => {
                if (index !== current) onChange(stage);
              }}
              className={`h-6.5 rounded-full px-3 font-medium transition-colors ${
                index === current
                  ? 'bg-cobalt text-white'
                  : 'enabled:hover:text-ink enabled:active:bg-hover disabled:text-mute'
              }`}
            >
              {STAGE_LABELS[stage]}
              {index < current && <span className="sr-only"> (done)</span>}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function TelemetryPill({
  telemetry,
  hardware,
  engine,
  failed,
}: {
  telemetry: TelemetrySnapshot | null;
  hardware: HardwareProfile | null;
  engine: LocalEngineStatus | null;
  failed: boolean;
}) {
  const ramBytes = telemetry?.ramTotalBytes ?? hardware?.ram.totalBytes;
  // The GPU that would run a model: the one with its own memory, if there is one.
  const gpu = hardware?.gpus.find((candidate) => candidate.vramBytes !== null) ?? hardware?.gpus[0];
  const segments: { key: string; className?: string; content: ReactNode }[] = [];

  if (telemetry && telemetry.cpuLoadPercent !== null) {
    segments.push({
      key: 'cpu',
      content: (
        <>
          CPU{' '}
          <span className="inline-block min-w-[3ch] text-right text-ink">
            {Math.round(telemetry.cpuLoadPercent)}%
          </span>
        </>
      ),
    });
  }
  if (ramBytes) segments.push({ key: 'ram', content: `${Math.round(ramBytes / 1024 ** 3)}GB` });
  if (gpu) {
    segments.push({
      key: 'gpu',
      className: 'hidden @5xl:block',
      content: shortGpuName(gpu.name).replace(/^(Intel|AMD) /, ''),
    });
  }
  if (engine && engine.engine !== 'none') {
    segments.push({ key: 'engine', content: describeEngine(engine).name });
  }

  return (
    <button
      type="button"
      popoverTarget="hardware-drawer"
      aria-label="Hardware and Local Brain"
      title="Hardware and Local Brain"
      className="pill h-8 shrink-0 gap-2 px-3 font-mono whitespace-nowrap"
    >
      {failed && <TriangleAlert size={14} className="text-ink" />}
      {segments.length === 0 && 'Hardware'}
      {segments.map(({ key, className, content }, index) => (
        <span key={key} className={className}>
          {index > 0 && (
            <span aria-hidden="true" className="mr-2 text-mute">
              ·
            </span>
          )}
          {content}
        </span>
      ))}
    </button>
  );
}

interface CanvasHeaderProps {
  workspace: Workspace | null;
  mission: MissionSession | null;
  missionLabel: string | null;
  onOpenWorkspace: () => void;
  /** Null while it loads. */
  execution: MissionExecution | null;
  /** True while an action on the mission is not finished. */
  busy: boolean;
  onChangeStage: (stage: LifecycleStage) => void;
  telemetry: TelemetrySnapshot | null;
  hardware: HardwareProfile | null;
  engine: LocalEngineStatus | null;
  hardwareFailed: boolean;
  onControlWindow: (action: WindowAction) => void;
}

export function CanvasHeader({
  workspace,
  mission,
  missionLabel,
  onOpenWorkspace,
  execution,
  busy,
  onChangeStage,
  telemetry,
  hardware,
  engine,
  hardwareFailed,
  onControlWindow,
}: CanvasHeaderProps) {
  return (
    <header className="app-drag-region @container h-14 shrink-0">
      {/* Equal side columns center the lifecycle. A long GPU name may push it left, but never overlaps. */}
      <div className="grid h-full grid-cols-[minmax(0,1fr)_auto_minmax(min-content,1fr)] items-center gap-4 pr-3 pl-5">
        <Breadcrumb
          workspace={workspace}
          mission={mission}
          missionLabel={missionLabel}
          onOpenWorkspace={onOpenWorkspace}
        />
        <StagePill mission={mission} execution={execution} busy={busy} onChange={onChangeStage} />
        <div className="flex items-center justify-end gap-3">
          <TelemetryPill
            telemetry={telemetry}
            hardware={hardware}
            engine={engine}
            failed={hardwareFailed}
          />
          {!IS_MAC && <WindowButtons onControl={onControlWindow} />}
        </div>
      </div>
    </header>
  );
}
