export type LedState = 'running' | 'on' | 'off';

const DOT_CLASSES: Record<LedState, string> = {
  running: 'bg-electric led-running',
  on: 'bg-slate-100',
  off: 'border border-slate-400 bg-transparent',
};

const LABEL_CLASSES: Record<LedState, string> = {
  running: 'text-slate-100',
  on: 'text-slate-300',
  off: 'text-slate-400',
};

interface StatusLedProps {
  state: LedState;
  label: string;
  mono?: boolean;
  uppercase?: boolean;
  className?: string;
}

export function StatusLed({
  state,
  label,
  mono = false,
  uppercase = false,
  className = '',
}: StatusLedProps) {
  return (
    <span className={`inline-flex items-baseline gap-1.5 whitespace-nowrap ${className}`}>
      <span
        aria-hidden="true"
        className={`relative -top-[1px] inline-block h-1.5 w-1.5 shrink-0 rounded-full ${DOT_CLASSES[state]}`}
      />
      <span
        className={`text-[11px] font-medium leading-none ${
          mono ? 'font-mono tabular-nums' : ''
        } ${uppercase ? 'tracking-[0.04em] uppercase' : ''} ${LABEL_CLASSES[state]}`}
      >
        {label}
      </span>
    </span>
  );
}
