import { labels } from '../../../../demoQuestions.ts';
import { type FusePersonaConfig, type MissionSpec, SPEC_CHECKPOINTS, specProgress } from '@fuse/shared';
import { Check, ChevronDown, FileText } from 'lucide-react';
import { type RefObject, useId, useState } from 'react';
import { StatusDot } from '../StatusDot.tsx';
import { PersonaBadge } from '../personas/PersonaBadge.tsx';

interface ProgressRailProps {
  spec: MissionSpec;
  persona: FusePersonaConfig;
  working: boolean;
  specDrawerId: string;
  viewSpecButtonRef: RefObject<HTMLButtonElement | null>;
}

const GROUPS = [
  { label: 'Plan', items: SPEC_CHECKPOINTS.filter(({ stage }) => stage === 'plan') },
  { label: 'Spec', items: SPEC_CHECKPOINTS.filter(({ stage }) => stage === 'spec') },
];

/** Who is talking, and how much of the spec is settled. The conversation itself never mentions checkpoints. */
export function ProgressRail({ spec, persona, working, specDrawerId, viewSpecButtonRef }: ProgressRailProps) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();

  return (
    <div className="shrink-0 border-b border-line px-4 py-2.5">
      <div className="mx-auto w-full max-w-[740px]">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <PersonaBadge persona={persona} working={working} progress={spec.lockedAt === null ? specProgress(spec) : null} />
          </div>
          <button
            ref={viewSpecButtonRef}
            type="button"
            popoverTarget={specDrawerId}
            className="btn h-7 gap-1.5 px-2.5 text-xs"
          >
            <FileText size={14} />
            View plan
          </button>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={panelId}
            aria-label={expanded ? 'Hide what is settled' : 'Show what is settled'}
            title={expanded ? 'Hide what is settled' : 'Show what is settled'}
            onClick={() => setExpanded((prev) => !prev)}
            className="icon-btn"
          >
            <ChevronDown size={14} className={`transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </button>
        </div>

        {expanded && (
          <div
            id={panelId}
            className="mt-3 grid max-h-[45vh] grid-cols-2 gap-6 overflow-y-auto rounded-xl border border-line bg-card p-4"
          >
            {GROUPS.map(({ label, items }) => (
              <section key={label} aria-label={label}>
                <h3 className="mb-1.5 text-micro font-medium text-dim">{label}</h3>
                <ul className="space-y-2 text-xs">
                  {items.map(({ id }) => {
                    const { decisions, completedAt } = spec.checkpoints[id];
                    const done = completedAt !== null;
                    return (
                      <li key={id} className="flex items-start gap-2">
                        {done ? (
                          <Check size={14} aria-label="Settled" className="mx-px mt-px text-dim" />
                        ) : (
                          <StatusDot state="off" srLabel="Open" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className={done ? 'text-ink' : 'text-dim'}>{labels[id]}</p>
                          {decisions.length > 0 && (
                            <p className="mt-0.5 truncate text-dim" title={decisions.join(' · ')}>
                              {decisions.join(' · ')}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
