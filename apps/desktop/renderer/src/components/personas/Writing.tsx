import { useEffect, useState } from 'react';

/** Stands where a reply is going to be. */
export function Writing({
  name,
  onStop,
  phase = 'Shaping the plan',
}: {
  phase?: string;
  name: string;
  onStop: () => void;
}) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((prev) => prev + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-dim">
      <span className="chat-working" role="status">
        <span key={seconds < 3 ? 'thinking' : 'doing'}>{seconds < 3 ? name + ' is thinking' : phase}…</span>
      </span>
      <span className="font-mono tabular-nums">{seconds} s</span>
      <button type="button" onClick={onStop} className="sr-only focus:not-sr-only">
        Stop
      </button>
    </div>
  );
}
