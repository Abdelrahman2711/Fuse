export type DotState = 'active' | 'on' | 'off';

const DOT_CLASSES: Record<DotState, string> = {
  active: 'bg-accent',
  on: 'bg-dim',
  off: 'border border-mute',
};

/** Sits in the same 16px column as the icons. The text next to it, or `srLabel`, says what it means. */
export function StatusDot({ state, srLabel }: { state: DotState; srLabel?: string }) {
  return (
    <span className="inline-flex size-4 shrink-0 items-center justify-center" title={srLabel}>
      <span aria-hidden="true" className={`size-1.5 rounded-full ${DOT_CLASSES[state]}`} />
      {srLabel !== undefined && <span className="sr-only">{srLabel}</span>}
    </span>
  );
}
