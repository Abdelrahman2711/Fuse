import { type AgentRun, FUSE_PERSONA_IDS, type FusePersonaId, type RunStatus } from '@fuse/shared';
import { type ReactNode, useState } from 'react';
import { formatNumber, RUN_STATUS_LABELS } from '../../lib/format.ts';
import { PERSONA_COLORS } from '../../lib/personaColors.ts';
import { ErrorNote } from '../ErrorNote.tsx';

/** What the pages about all missions share. */

export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${formatNumber(count)} ${count === 1 ? one : many}`;

/** A page with a title, that scrolls as a whole. */
export function PageFrame({
  title,
  note,
  action,
  children,
}: {
  title: string;
  /** One line under the title. */
  note: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="zone-scroll min-h-0 flex-1 px-5">
      <div className="@container mx-auto w-full max-w-[1240px] pt-7 pb-10">
        <header className="mb-5 flex flex-wrap items-end gap-3">
          <div className="min-w-0">
            <h2 className="text-display font-light">{title}</h2>
            <div className="mt-1 text-dim">{note}</div>
          </div>
          {action && <div className="ml-auto flex flex-wrap items-center gap-2">{action}</div>}
        </header>
        {children}
      </div>
    </div>
  );
}

/** In the place of a page that has nothing to show yet. */
export function PageWaiting({ name, error, onRetry }: { name: string; error: string | null; onRetry: () => void }) {
  return (
    <div className="flex-1 px-7 pt-8">
      {error !== null ? (
        <ErrorNote message={`Could not open ${name}: ${error}`} onRetry={onRetry} />
      ) : (
        <p role="status" className="text-dim">
          Loading
        </p>
      )}
    </div>
  );
}

export function CardHead({ title, note, action }: { title: string; note?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-start gap-2">
      <div className="min-w-0">
        <h3 className="text-[15px]/5 font-medium">{title}</h3>
        {note !== undefined && <p className="mt-0.5 text-xs text-dim">{note}</p>}
      </div>
      {action && <div className="ml-auto flex min-w-0 shrink-0">{action}</div>}
    </div>
  );
}

/** The first `limit` items, and a button for the rest. */
export function LongList<T>({
  items,
  limit,
  className,
  children,
}: {
  items: T[];
  limit: number;
  className: string;
  children: (item: T) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ul className={className}>{(open ? items : items.slice(0, limit)).map(children)}</ul>
      {items.length > limit && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="btn mt-3">
          {open ? 'Show fewer' : `Show all ${formatNumber(items.length)}`}
        </button>
      )}
    </>
  );
}

/** One of a few choices. */
export function Segments<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="segments">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

const RUN_BADGES: Record<RunStatus, string> = { running: '', succeeded: 'badge-ok', failed: 'badge-bad', cancelled: '' };

export function RunBadge({ status }: { status: RunStatus }) {
  return <span className={`badge ${RUN_BADGES[status]}`}>{RUN_STATUS_LABELS[status]}</span>;
}

/** Which color is which persona. */
export function PersonaLegend({ names }: { names: (id: FusePersonaId) => string }) {
  return (
    <ul aria-label="Colors" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-dim">
      {FUSE_PERSONA_IDS.map((id) => (
        <li key={id} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-xs" style={{ background: PERSONA_COLORS[id] }} />
          {names(id)}
        </li>
      ))}
    </ul>
  );
}

export interface DayColumn {
  /** The first moment of the day. */
  day: number;
  parts: { key: string; value: number; color: string }[];
  /** Read out, and shown on hover and focus. */
  detail: string;
}

/**
 * One column for each day. Up to two weeks have the number on top. A longer range has too little room for that, so
 * every column says its numbers on hover and on focus, and only some have a date.
 */
export function DayColumns({ label, columns, height }: { label: string; columns: DayColumn[]; height: number }) {
  const [active, setActive] = useState<number | null>(null);
  const totals = columns.map(({ parts }) => parts.reduce((sum, { value }) => sum + value, 0));
  const most = Math.max(1, ...totals);
  const roomy = columns.length <= 14;
  const every = roomy ? 1 : Math.ceil(columns.length / 8);
  const shown = active === null ? undefined : columns[active];
  return (
    <div className="relative">
      <ol aria-label={label} className={`flex items-end ${roomy ? 'gap-2' : 'gap-0.5'}`}>
        {columns.map(({ day, parts, detail }, index) => {
          const total = totals[index] ?? 0;
          const fromEnd = columns.length - 1 - index;
          const name =
            fromEnd === 0
              ? 'Today'
              : new Date(day).toLocaleDateString('en-US', roomy ? { weekday: 'short' } : { month: 'short', day: 'numeric' });
          return (
            <li key={day} className="min-w-0 flex-1 text-center text-micro">
              <button
                type="button"
                aria-label={detail}
                onPointerEnter={() => setActive(index)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(index)}
                onBlur={() => setActive(null)}
                className="group/day block w-full cursor-default rounded-sm"
              >
                {roomy && <span className={total > 0 ? '' : 'text-mute'}>{formatShort(total)}</span>}
                <span
                  className="mt-0.5 flex flex-col-reverse items-center gap-0.5 border-b border-line-strong transition-colors group-hover/day:bg-hover"
                  style={{ height }}
                >
                  {parts
                    .filter(({ value }) => value > 0)
                    .map(({ key, value, color }) => (
                      <span
                        key={key}
                        className="w-full max-w-7 last:rounded-t-[4px]"
                        style={{ height: Math.max(2, (value / most) * (height - 6)), background: color }}
                      />
                    ))}
                </span>
              </button>
              <span className="mt-1 block h-4 whitespace-nowrap text-dim">
                {fromEnd % every === 0 && (
                  <span className={`inline-flex w-0 ${fromEnd === 0 && !roomy ? 'justify-end' : 'justify-center'}`}>{name}</span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {shown && (
        <p
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 z-10 max-w-60 rounded-[10px] border border-line-strong bg-raised px-3 py-2 text-left text-xs whitespace-pre-line"
          style={
            (active ?? 0) < columns.length / 2
              ? { left: `${(((active ?? 0) + 1) / columns.length) * 100}%` }
              : { right: `${((columns.length - (active ?? 0)) / columns.length) * 100}%` }
          }
        >
          {shown.detail}
        </p>
      )}
    </div>
  );
}

/** "950", "12.4K", or "1.2M": above a column there is no room for more. */
const SHORT = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const formatShort = (value: number): string => SHORT.format(value);

export const longDate = (day: number): string =>
  new Date(day).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

/** How many runs started on each of `days`, which ends with the first moment after the last day. */
export function runColumns(days: number[], runs: AgentRun[]): DayColumn[] {
  return days.slice(0, -1).map((day, index) => {
    const end = index === days.length - 2 ? Infinity : (days[index + 1] ?? Infinity);
    const count = runs.filter(({ startedAt }) => startedAt >= day && startedAt < end).length;
    return {
      day,
      parts: [{ key: 'runs', value: count, color: 'var(--color-accent)' }],
      detail: `${longDate(day)}\n${plural(count, 'run')}`,
    };
  });
}
