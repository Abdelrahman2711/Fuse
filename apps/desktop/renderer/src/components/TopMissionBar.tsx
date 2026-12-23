import { LIFECYCLE_STAGES, type LifecycleStage, type MissionSession } from '@fuse/shared';
import { STAGE_DESCRIPTIONS, STAGE_LABELS } from '../lib/format.ts';
import type { MockHardwarePreset } from '../lib/fuseClient.ts';
import { CheckIcon, FuseMarkIcon } from './Icons.tsx';
import { type LedTone, StatusLed } from './StatusLed.tsx';

interface TopMissionBarProps {
  systemTone: LedTone;
  systemLabel: string;
  systemPulse?: boolean;
  selectedMission: MissionSession | null;
  updatingStage: boolean;
  stageError: string | null;
  onChangeStage: (stage: LifecycleStage) => void;
  isMock: boolean;
  mockPreset: MockHardwarePreset;
  onChangeMockPreset?: (preset: MockHardwarePreset) => void;
}

export function TopMissionBar({
  systemTone,
  systemLabel,
  systemPulse = false,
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
        {/* Left: Wordmark + System LED */}
        <div className="flex shrink-0 items-center gap-3">
          <div className="flex items-center gap-2 text-slate-100">
            <FuseMarkIcon className="text-glow" />
            <span className="text-sm font-semibold tracking-[0.14em]">FUSE</span>
          </div>
          <span aria-hidden="true" className="h-4 w-px bg-edge" />
          <StatusLed
            tone={systemTone}
            label={systemLabel}
            pulse={systemPulse}
            mono
          />
        </div>

        {/* Center: 5-stage lifecycle stepper */}
        <nav
          aria-label="Mission lifecycle stage"
          className="app-no-drag flex min-w-0 items-center gap-2 max-[959px]:order-3 max-[959px]:w-full max-[959px]:overflow-x-auto max-[959px]:justify-start"
        >
          <ol className="flex items-center gap-1 rounded-md border border-edge bg-surface p-0.5 shadow-inner">
            {LIFECYCLE_STAGES.map((stage, index) => {
              const isCurrent = selectedMission?.stage === stage;
              const isCompleted = activeStageIndex > index;
              const disabledReason =
                selectedMission === null
                  ? 'Select a mission to change its lifecycle stage.'
                  : updatingStage
                    ? 'Updating lifecycle stage…'
                    : undefined;

              return (
                <li key={stage} className="flex items-center">
                  {index > 0 && (
                    <span
                      aria-hidden="true"
                      className={`mx-0.5 h-px w-2.5 ${
                        activeStageIndex >= index ? 'bg-electric' : 'bg-edge'
                      }`}
                    />
                  )}
                  <button
                    type="button"
                    disabled={stepperDisabled}
                    aria-current={isCurrent ? 'step' : undefined}
                    aria-label={`${STAGE_LABELS[stage]} stage${
                      isCurrent ? ' (current)' : isCompleted ? ' (completed)' : ''
                    }`}
                    title={disabledReason ?? `${STAGE_LABELS[stage]} — ${STAGE_DESCRIPTIONS[stage]}`}
                    onClick={() => onChangeStage(stage)}
                    className={`flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium tracking-wide transition-colors ${
                      isCurrent
                        ? 'keycap-active border font-semibold'
                        : isCompleted
                          ? 'border border-edge bg-chassis text-glow hover:border-electric/60'
                          : 'border border-transparent text-slate-300 hover:border-edge hover:bg-chassis hover:text-slate-100'
                    } ${stepperDisabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer active:translate-y-px'}`}
                  >
                    {isCompleted ? (
                      <CheckIcon width={12} height={12} className="text-glow" />
                    ) : (
                      <span
                        aria-hidden="true"
                        className={`font-mono text-[10px] ${
                          isCurrent ? 'text-white' : 'text-slate-400'
                        }`}
                      >
                        {index + 1}
                      </span>
                    )}
                    <span>{STAGE_LABELS[stage]}</span>
                  </button>
                </li>
              );
            })}
          </ol>

          {selectedMission === null && (
            <span className="hidden whitespace-nowrap text-[11px] text-slate-400 min-[1140px]:inline">
              <span className="min-[1360px]:hidden">Select a mission</span>
              <span className="hidden min-[1360px]:inline">Select a mission to change stage</span>
            </span>
          )}
          {stageError && (
            <span
              role="alert"
              className="max-w-[14rem] truncate text-[11px] font-medium text-rose-300"
              title={stageError}
            >
              {stageError}
            </span>
          )}
        </nav>

        {/* Right: Preview indicator (DEV mock only) or spacer */}
        <div className="app-no-drag flex shrink-0 items-center gap-2">
          {import.meta.env.DEV && isMock && onChangeMockPreset ? (
            <div className="flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-950/40 px-2 py-1">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" aria-hidden="true" />
              <span className="text-[11px] font-semibold tracking-wide text-amber-200">
                Preview data
              </span>
              <label className="sr-only" htmlFor="mock-preset-select">
                Mock hardware profile
              </label>
              <select
                id="mock-preset-select"
                value={mockPreset}
                onChange={(e) => onChangeMockPreset(e.target.value as MockHardwarePreset)}
                className="rounded border border-edge bg-chassis px-1.5 py-0.5 font-mono text-[11px] text-slate-200"
              >
                <option value="intel-iris-xe">Iris Xe · Ollama</option>
                <option value="nvidia-rtx">RTX 4070 · Magnitude</option>
                <option value="cpu-only">CPU only · None</option>
              </select>
            </div>
          ) : (
            <span className="hidden font-mono text-[11px] text-slate-400 lg:inline">
              Milestone 1
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
