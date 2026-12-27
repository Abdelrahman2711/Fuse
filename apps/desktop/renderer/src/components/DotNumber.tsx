import { DOT_ROWS, layoutDots } from '../lib/dotNumber.ts';
import { formatNumber } from '../lib/format.ts';

/** From the center of one dot to the next, in pixels. */
const PITCH = 6;

/** A count on the electrical panel. Only for the one or two main figures of a page. */
export function DotNumber({ value }: { value: number }) {
  const text = formatNumber(value);
  const { columns, dots } = layoutDots(text);
  return (
    <span className="block">
      <span className="sr-only">{text}</span>
      {/* A number that is wider than its card shrinks as a whole. */}
      <svg
        aria-hidden="true"
        width={columns * PITCH}
        height={DOT_ROWS * PITCH}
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
