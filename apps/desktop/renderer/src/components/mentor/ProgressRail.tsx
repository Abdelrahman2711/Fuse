import {
  type MissionSpec,
  SPEC_CHECKPOINTS,
  checkpointNumber,
} from '@fuse/shared';
import { Check, ChevronDown, FileText } from 'lucide-react';
import { type RefObject, useId, useState } from 'react';
import { StatusDot } from '../StatusDot.tsx';

interface ProgressRailProps {
  spec: MissionSpec;
  specDrawerId: string;
  viewSpecButtonRef: RefObject<HTMLButtonElement | null>;
}

const PLAN_CHECKPOINTS = SPEC_CHECKPOINTS.filter((checkpoint) => checkpoint.stage === 'plan');
const SPEC_STAGE_CHECKPOINTS = SPEC_CHECKPOINTS.filter((checkpoint) => checkpoint.stage === 'spec');

function isCheckpointDone(spec: MissionSpec, id: (typeof SPEC_CHECKPOINTS)[number]['id']): boolean {
  if (spec.checkpoints[id].completedAt !== null) return true;
  return spec.lockedAt !== null && id === 'review';
}

export function ProgressRail({ spec, specDrawerId, viewSpecButtonRef }: ProgressRailProps) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const currentId = spec.currentCheckpoint;
  const currentMeta =
    SPEC_CHECKPOINTS.find((checkpoint) => checkpoint.id === currentId) ?? SPEC_CHECKPOINTS[0];
  const currentNum = checkpointNumber(currentId);
  const total = SPEC_CHECKPOINTS.length;

  function renderGroup(label: string, items: readonly (typeof SPEC_CHECKPOINTS)[number][]) {
    return (
      <div>
        <h3 className="mb-1.5 text-micro font-medium tracking-wider text-mute uppercase">
          {label}
        </h3>
        <ul className="space-y-1">
          {items.map((checkpoint) => {
            const done = isCheckpointDone(spec, checkpoint.id);
            const current = !done && checkpoint.id === currentId;
            const decisions = spec.checkpoints[checkpoint.id].decisions;
            return (
              <li
                key={checkpoint.id}
                className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-xs"
              >
                <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
                  {done ? (
                    <>
                      <Check size={14} className="text-dim" />
                      <span className="sr-only">Done</span>
                    </>
                  ) : current ? (
                    <StatusDot state="active" srLabel="Current checkpoint" />
                  ) : (
                    <StatusDot state="off" srLabel="Open checkpoint" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p
                    className={
                      current
                        ? 'font-medium text-ink'
                        : done
                          ? 'text-dim'
                          : 'text-mute'
                    }
                  >
                    <span className="mr-1.5 font-mono text-micro tabular-nums">
                      {checkpointNumber(checkpoint.id)}
                    </span>
                    {checkpoint.title}
                  </p>
                  {done && decisions.length > 0 && (
                    <p
                      className="mt-0.5 truncate text-xs text-dim"
                      title={decisions.join(' · ')}
                    >
                      {decisions.join(' · ')}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  return (
    <div className="shrink-0 border-b border-line px-4 py-2.5">
      <div className="mx-auto w-full max-w-[780px]">
        <div className="flex items-center gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="shrink-0 text-xs font-medium text-ink tabular-nums">
              Checkpoint {currentNum} of {total}
            </span>
            <span className="min-w-0 truncate text-xs text-dim">{currentMeta.title}</span>
          </div>

          <div
            role="img"
            aria-label={`${SPEC_CHECKPOINTS.filter((c) => isCheckpointDone(spec, c.id)).length} of ${total} checkpoints complete`}
            className="hidden shrink-0 items-center gap-1 sm:flex"
          >
            {SPEC_CHECKPOINTS.map((checkpoint) => {
              const done = isCheckpointDone(spec, checkpoint.id);
              const current = !done && checkpoint.id === currentId;
              return (
                <span
                  key={checkpoint.id}
                  title={checkpoint.title}
                  className={`h-1 w-3 rounded-full transition-colors ${
                    current ? 'bg-cobalt' : done ? 'bg-dim' : 'bg-line-strong'
                  }`}
                />
              );
            })}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              ref={viewSpecButtonRef}
              type="button"
              popoverTarget={specDrawerId}
              className="btn h-7 gap-1.5 px-2.5 text-xs"
            >
              <FileText size={14} />
              View Spec
            </button>
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={panelId}
              aria-label={expanded ? 'Collapse checkpoints' : 'Expand checkpoints'}
              title={expanded ? 'Collapse checkpoints' : 'Expand checkpoints'}
              onClick={() => setExpanded((prev) => !prev)}
              className="icon-btn"
            >
              <ChevronDown
                size={14}
                className={`transition-transform ${expanded ? 'rotate-180' : ''}`}
              />
            </button>
          </div>
        </div>

        {expanded && (
          <div
            id={panelId}
            className="mt-3 max-h-[45vh] space-y-4 overflow-y-auto rounded-xl border border-line bg-card p-4"
          >
            {renderGroup('Plan', PLAN_CHECKPOINTS)}
            {renderGroup('Spec', SPEC_STAGE_CHECKPOINTS)}
          </div>
        )}
      </div>
    </div>
  );
}
