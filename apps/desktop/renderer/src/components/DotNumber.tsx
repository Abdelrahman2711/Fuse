import { DOT_ROWS, layoutDots } from '../lib/dotNumber.ts';
import { formatNumber } from '../lib/format.ts';

/** A count in dots, like a readout. `pitch` is the distance from the center of one dot to the next, in pixels. */
export function DotNumber({ value, pitch = 6 }: { value: number; pitch?: number }) {
  const text = formatNumber(value);
  const { columns, dots } = layoutDots(text);
  return (
    <span className="block">
      <span className="sr-only">{text}</span>
      {/* A number that is wider than its card shrinks as a whole. */}
      <svg
        aria-hidden="true"
        width={columns * pitch}
        height={DOT_ROWS * pitch}
        viewBox={`0 0 ${columns} ${DOT_ROWS}`}
        className="block h-auto max-w-full text-ink"
      >
        {/* A line without length and with round caps is a dot. */}
        <path
          d={dots.map(([x, y]) => `M${x + 0.5} ${y + 0.5}h0`).join('')}
          stroke="currentColor"
          strokeWidth={0.76}
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
