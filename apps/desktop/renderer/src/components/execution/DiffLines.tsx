import { useMemo, useState } from 'react';
import { type DiffLine, parseUnifiedDiff } from './diff.ts';

const LINE_CLASSES: Record<DiffLine['kind'], string> = {
  context: 'text-dim',
  addition: 'bg-[rgb(34_197_94/0.1)] text-ink',
  deletion: 'bg-[rgb(239_68_68/0.1)] text-ink',
  hunk: 'bg-hover text-dim',
  meta: 'text-dim',
};

function LineNumber({ value }: { value: number | null }) {
  return (
    <span aria-hidden="true" className="w-10 shrink-0 pr-2 text-right text-mute select-none">
      {value}
    </span>
  );
}

/** A cut that hides fewer lines than this saves no room. */
const MIN_HIDDEN = 5;

/** The lines of a unified diff in a recessed well. Long diffs open on request. */
export function DiffLines({ patch, label, limit }: { patch: string; label: string; limit: number }) {
  const [showAll, setShowAll] = useState(false);
  const lines = useMemo(() => parseUnifiedDiff(patch), [patch]);
  const hidden = showAll || lines.length < limit + MIN_HIDDEN ? 0 : lines.length - limit;

  return (
    <div className="overflow-hidden rounded-md bg-well font-mono text-xs leading-5">
      {/* tabIndex lets the keyboard scroll long lines. */}
      <div tabIndex={0} aria-label={label} className="overflow-x-auto py-2">
        <div className="w-max min-w-full">
          {(hidden > 0 ? lines.slice(0, limit) : lines).map((line, index) => (
            <div key={index} className={`flex pr-3 whitespace-pre ${LINE_CLASSES[line.kind]}`}>
              {line.kind === 'hunk' || line.kind === 'meta' ? (
                <span className="pl-3">{line.text}</span>
              ) : (
                <>
                  <LineNumber value={line.oldLine} />
                  <LineNumber value={line.newLine} />
                  <span className="w-4 shrink-0 text-center select-none">{line.sign}</span>
                  <span>{line.text || ' '}</span>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="flex h-8 w-full items-center px-3 font-sans text-dim transition-colors hover:bg-hover hover:text-ink"
        >
          Show {hidden} more lines
        </button>
      )}
    </div>
  );
}
