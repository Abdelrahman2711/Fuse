import { LIFECYCLE_STAGES, type LifecycleStage, type MissionSession } from '@fuse/shared';
import { STAGE_DESCRIPTIONS, STAGE_LABELS } from '../lib/format.ts';
import type { MockHardwarePreset } from '../lib/fuseClient.ts';
import { AlertIcon, FuseMarkIcon } from './Icons.tsx';
import { StatusLed } from './StatusLed.tsx';

export type SystemStatus = 'ready' | 'scanning' | 'degraded';

interface TopMissionBarProps {
  systemStatus: SystemStatus;
  selectedMission: MissionSession | null;
  updatingStage: boolean;
  stageError: string | null;
  onChangeStage: (stage: LifecycleStage) => void;
  isMock: boolean;
  mockPreset: MockHardwarePreset;
  onChangeMockPreset?: (preset: MockHardwarePreset) => void;
}

export function TopMissionBar({
  systemStatus,
  selectedMission,
  updatingStage,
  stageError,
  onChangeStage,
  isMock,
  mockPreset,
  onChangeMockPreset,
}: TopMissionBarProps) {
  const activeStageIndex = selectedMission
    ? LIFECYCLE_STAGES.indexOf(selectedMission.stage)
    : -1;
  const stepperDisabled = selectedMission === null || updatingStage;

  return (
    <header
      className="app-drag-region relative z-20 min-h-12 shrink-0 border-b border-edge bg-chassis min-[960px]:h-12"
      aria-label="Mission command bar"
    >
      <div
        className="flex h-full flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 max-[959px]:py-2 min-[960px]:flex-nowrap"
        style={{
          marginLeft: 'env(titlebar-area-x, 0px)',
          width: 'env(titlebar-area-width, 100%)',
        }}
      >
        {/* Left: neutral mark, wordmark, system state */}
        <div className="flex shrink-0 items-baseline gap-3 text-slate-100">
          <div className="inline-flex items-baseline gap-2">
            <FuseMarkIcon className="self-center" />
            <span className="text-sm leading-none font-semibold tracking-[0.14em]">FUSE</span>
          </div>
          <span aria-hidden="true" className="h-4 w-px self-center bg-edge" />
          {systemStatus === 'degraded' ? (
            <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap font-mono text-[11px] leading-none font-medium tracking-[0.04em] text-slate-100 uppercase">
              <AlertIcon width={12} height={12} className="relative top-[1.5px] shrink-0" />
              Degraded
            </span>
          ) : (
            <StatusLed
              state="on"
              label={systemStatus === 'scanning' ? 'Scanning' : 'Ready'}
              mono
              uppercase
            />
          )}
        </div>

        {/* Center: joined 5-position lifecycle segmented switch */}
        <nav
          aria-label="Mission lifecycle stage"
          className="app-no-drag flex min-w-0 items-center gap-3 max-[959px]:order-3 max-[959px]:w-full max-[959px]:justify-start max-[959px]:overflow-x-auto max-[959px]:py-0.5"
        >
          <ol className="flex shrink-0 items-stretch rounded border border-edge bg-chassis">
            {LIFECYCLE_STAGES.map((stage, index) => {
              const isCurrent = selectedMission?.stage === stage;
              const isCompleted = activeStageIndex > index;
              const disabledReason =
                selectedMission === null
                  ? 'Select a mission to change its lifecycle stage.'
                  : updatingStage
                    ? 'Updating lifecycle stage.'
                    : undefined;
              const radiusClass =
                index === 0
                  ? 'rounded-l-[3px]'
                  : index === LIFECYCLE_STAGES.length - 1
                    ? 'rounded-r-[3px]'
                    : '';

              return (
                <li
                  key={stage}
                  className={index > 0 ? 'flex border-l border-edge' : 'flex'}
                >
                  <button
                    type="button"
                    disabled={stepperDisabled}
                    aria-current={isCurrent ? 'step' : undefined}
                    aria-label={`${STAGE_LABELS[stage]} stage${
                      isCurrent ? ' (current)' : isCompleted ? ' (completed)' : ''
                    }`}
                    title={disabledReason ?? `${STAGE_LABELS[stage]} — ${STAGE_DESCRIPTIONS[stage]}`}
                    onClick={() => onChangeStage(stage)}
                    className={`flex h-7 items-center justify-center px-2.5 whitespace-nowrap transition-colors duration-100 focus-visible:relative focus-visible:z-10 ${radiusClass} ${
                      isCurrent
                        ? 'switch-key-active font-semibold'
                        : isCompleted
                          ? 'bg-chassis font-medium text-slate-100 hover:bg-surface'
                          : 'bg-chassis font-medium text-slate-400 hover:bg-surface hover:text-slate-100'
                    } ${
                      stepperDisabled
                        ? 'cursor-not-allowed opacity-45'
                        : 'cursor-pointer active:translate-y-px'
                    }`}
                  >
                    <span className="inline-flex items-baseline gap-1.5">
                      <span
                        aria-hidden="true"
                        className={`font-mono text-[11px] leading-none tabular-nums ${
                          isCurrent ? 'text-slate-100' : 'text-slate-400'
                        }`}
                      >
                        {index + 1}
                      </span>
                      <span className="text-xs leading-none">{STAGE_LABELS[stage]}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>

          {stageError && (
            <span
              role="alert"
              className="inline-flex max-w-[14rem] items-center gap-1 truncate text-[11px] font-medium text-slate-100"
              title={stageError}
            >
              <AlertIcon width={12} height={12} className="shrink-0" />
              <span className="truncate">{stageError}</span>
            </span>
          )}
        </nav>

        {/* Right: dev mock preset switcher (DEV only) or empty spacer */}
        <div className="app-no-drag flex shrink-0 items-center justify-end gap-2">
          {import.meta.env.DEV && isMock && onChangeMockPreset && (
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="mock-preset-select"
                className="font-mono text-[11px] tracking-[0.04em] text-slate-400 uppercase"
              >
                Mock
              </label>
              <select
                id="mock-preset-select"
                value={mockPreset}
                onChange={(e) => onChangeMockPreset(e.target.value as MockHardwarePreset)}
                className="h-7 cursor-pointer rounded border border-edge bg-surface px-2 font-mono text-[11px] text-slate-100"
              >
                <option value="intel-iris-xe">Iris Xe · Ollama</option>
                <option value="nvidia-rtx">RTX 4070 · Magnitude</option>
                <option value="cpu-only">CPU only · None</option>
              </select>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
