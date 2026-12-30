import type { FusePersonaConfig, SessionGoalProgress } from '@fuse/shared';
import { StatusDot } from '../StatusDot.tsx';
import { BotAvatar } from './BotAvatar.tsx';

export interface PersonaBadgeProps {
  persona: FusePersonaConfig;
  /** True while the persona is writing a reply. */
  working: boolean;
  /** Null when this persona has no checkpoints to count. */
  progress: SessionGoalProgress | null;
}

export function PersonaBadge({ persona, working, progress }: PersonaBadgeProps) {
  const statusLabel = working ? 'Working' : 'Ready';
  const done = progress?.completedCheckpoints.length ?? 0;
  const total = progress?.totalCheckpoints ?? 0;

  return (
    <span
      title={`${persona.customName} · ${persona.roleLabel}`}
      className="pill h-7 max-w-full gap-1.5 pr-2.5 pl-1"
    >
      <BotAvatar persona={persona.id} size={24} />
      <StatusDot state={working ? 'active' : 'on'} srLabel={statusLabel} />
      <span className="min-w-0 truncate font-medium text-ink">{persona.customName}</span>
      {progress && (
        <>
          <span aria-hidden="true" className="shrink-0 text-mute">
            ·
          </span>
          {progress.readyToComplete ? (
            <span className="shrink-0 whitespace-nowrap text-dim">Ready to wrap up</span>
          ) : (
            <span className="shrink-0 whitespace-nowrap text-dim">
              <span aria-hidden="true" className="font-mono tabular-nums">
                {done} / {total}
              </span>
              <span className="sr-only">
                {done} of {total} points settled
              </span>
            </span>
          )}
        </>
      )}
    </span>
  );
}
