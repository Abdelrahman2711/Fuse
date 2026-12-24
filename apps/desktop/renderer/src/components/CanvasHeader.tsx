import {
  type HardwareProfile,
  LIFECYCLE_STAGES,
  type LifecycleStage,
  type LocalEngineStatus,
  type MissionSession,
  STAGE_LABELS,
  STAGE_LOCKED,
  type TelemetrySnapshot,
  type TokenUsageSummary,
  type WindowAction,
  type Workspace,
} from '@fuse/shared';
import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { STAGE_DESCRIPTIONS, type StageState, describeEngine, shortGpuName, stageState } from '../lib/format.ts';
import { IS_MAC } from '../lib/platform.ts';
import { WindowButtons } from './WindowButtons.tsx';
import { TokenUsagePill } from './managed-api/TokenUsagePanel.tsx';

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
        {/* In a narrow window the title needs this space more. */}
        {mission && (
          <li className="hidden shrink-0 items-center gap-2 @5xl:flex">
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

const STAGE_STYLES: Record<StageState, string> = {
  current: 'bg-cobalt text-white',
  done: 'hover:text-ink active:bg-hover',
  locked: 'cursor-not-allowed text-mute opacity-70',
};

/** Shows where the mission is. A finished stage opens for reading. No click here ever moves the mission. */
function StagePill({
  mission,
  inspected,
  onInspect,
}: {
  mission: MissionSession | null;
  /** The finished stage that is open for reading, or null. */
  inspected: LifecycleStage | null;
  onInspect: (stage: LifecycleStage | null) => void;
}) {
  function describe(stage: LifecycleStage, state: StageState): string {
    if (mission === null) return 'Open a mission first';
    if (state === 'locked') return STAGE_LOCKED;
    return state === 'done' ? `View ${STAGE_LABELS[stage]}, read-only` : STAGE_DESCRIPTIONS[stage];
  }

  return (
    <nav aria-label="Mission lifecycle stage">
      <ol className="pill p-1">
        {LIFECYCLE_STAGES.map((stage) => {
          const state = mission ? stageState(stage, mission) : 'locked';
          return (
            <li key={stage} className="flex">
              <button
                type="button"
                disabled={state === 'locked'}
                aria-current={state === 'current' ? 'step' : undefined}
                aria-pressed={state === 'done' ? inspected === stage : undefined}
                title={describe(stage, state)}
                onClick={() => onInspect(state === 'done' ? stage : null)}
                className={`h-6.5 rounded-full px-3 font-medium transition-colors ${STAGE_STYLES[state]} ${
                  inspected === stage ? 'bg-hover text-ink' : ''
                }`}
              >
                {STAGE_LABELS[stage]}
                {state === 'done' && <span className="sr-only"> (done)</span>}
              </button>
            </li>
          );
        })}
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
  inspectedStage: LifecycleStage | null;
  /** Null goes back to the current stage. */
  onInspectStage: (stage: LifecycleStage | null) => void;
  telemetry: TelemetrySnapshot | null;
  hardware: HardwareProfile | null;
  engine: LocalEngineStatus | null;
  hardwareFailed: boolean;
  /** Null while there is no key and nothing to count. */
  usage: TokenUsageSummary | null;
  onOpenUsage: () => void;
  onControlWindow: (action: WindowAction) => void;
}

export function CanvasHeader({
  workspace,
  mission,
  missionLabel,
  onOpenWorkspace,
  inspectedStage,
  onInspectStage,
  telemetry,
  hardware,
  engine,
  hardwareFailed,
  usage,
  onOpenUsage,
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
        <StagePill mission={mission} inspected={inspectedStage} onInspect={onInspectStage} />
        <div className="flex items-center justify-end gap-3">
          {usage && <TokenUsagePill usage={usage} onOpen={onOpenUsage} />}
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
