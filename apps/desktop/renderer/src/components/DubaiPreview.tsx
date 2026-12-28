import { Haze, Sun, Wind } from 'lucide-react';
import { useState } from 'react';

const samples = [
  { time: '10 AM', sky: 'Sunny', c: 30, humidity: 42, wind: 12, Icon: Sun },
  { time: '2 PM', sky: 'Dusty', c: 35, humidity: 31, wind: 28, Icon: Wind },
  { time: '7 PM', sky: 'Evening haze', c: 28, humidity: 65, wind: 8, Icon: Haze },
];

export function DubaiPreview({ heading }: { heading: string }) {
  const [index, setIndex] = useState(0);
  const [unit, setUnit] = useState<'C' | 'F'>('C');
  const { time, sky, c, humidity, wind, Icon } = samples[index]!;
  const temperature = unit === 'C' ? c : Math.round(c * 9 / 5 + 32);

  return (
    <section aria-label="Dubai weather preview" className="card mt-3 space-y-4 bg-gradient-to-br from-[var(--preview-color)]/15 to-transparent p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 break-words font-semibold">{heading}</h3>
        <div className="flex gap-1" role="group" aria-label="Temperature unit">
          {(['C', 'F'] as const).map(value => (
            <button key={value} type="button" aria-pressed={unit === value} onClick={() => setUnit(value)}
              className="rounded-lg px-3 py-2 hover:bg-blue-500/20 aria-pressed:bg-[var(--preview-color)] aria-pressed:text-white">
              °{value}
            </button>
          ))}
        </div>
      </div>
      <div role="status" className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <Icon size={36} aria-hidden="true" className="text-amber-300" />
          <strong className="text-4xl tabular-nums">{temperature}°{unit}</strong>
          <span>{sky} · {time}</span>
        </div>
        <p>Humidity {humidity}% · Wind {wind} km/h</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-dim">Offline demo · {index + 1} of {samples.length}</span>
        <button type="button" className="btn h-9" onClick={() => setIndex(i => (i + 1) % samples.length)}>
          Next sample
        </button>
      </div>
    </section>
  );
}
