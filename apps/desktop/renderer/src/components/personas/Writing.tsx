import { useEffect, useState } from 'react';

/** Stands where a reply is going to be. */
export function Writing({ name, onStop }: { name: string; onStop: () => void }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((prev) => prev + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-dim">
      <span role="status">{name} is writing</span>
      <span className="font-mono tabular-nums">{seconds} s</span>
      <button type="button" onClick={onStop} className="btn h-7 px-2.5 text-xs">
        Stop
      </button>
    </div>
  );
}
