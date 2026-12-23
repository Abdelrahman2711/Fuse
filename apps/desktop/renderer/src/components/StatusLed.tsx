export type LedTone = 'live' | 'ready' | 'warn' | 'error' | 'offline';

const DOT_CLASSES: Record<LedTone, string> = {
  live: 'bg-glow led-glow-live',
  ready: 'bg-emerald-400 led-glow-ready',
  warn: 'bg-amber-400 led-glow-warn',
  error: 'bg-rose-400 led-glow-error',
  offline: 'bg-slate-500',
};

const LABEL_CLASSES: Record<LedTone, string> = {
  live: 'text-glow',
  ready: 'text-emerald-300',
  warn: 'text-amber-300',
  error: 'text-rose-300',
  offline: 'text-slate-400',
};

interface StatusLedProps {
  tone: LedTone;
  label: string;
  pulse?: boolean;
  mono?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

export function StatusLed({
  tone,
  label,
  pulse = false,
  mono = false,
  size = 'sm',
  className = '',
}: StatusLedProps) {
  const dotSize = size === 'sm' ? 'h-2 w-2' : 'h-2.5 w-2.5';
  const textSize = size === 'sm' ? 'text-xs' : 'text-[13px]';

  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap ${className}`}>
      <span
        aria-hidden="true"
        className={`inline-block shrink-0 rounded-full ${dotSize} ${DOT_CLASSES[tone]} ${
          pulse ? 'animate-pulse' : ''
        }`}
      />
      <span className={`${textSize} font-medium leading-none ${mono ? 'font-mono' : ''} ${LABEL_CLASSES[tone]}`}>
        {label}
      </span>
    </span>
  );
}
