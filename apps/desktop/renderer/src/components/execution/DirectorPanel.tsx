import type { DirectorDispatch, FileDiffSummary } from '@fuse/shared';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';
import { ErrorNote } from '../ErrorNote.tsx';
import { DiffViewer } from './DiffViewer.tsx';

export interface LiveDiff {
  files: FileDiffSummary[];
  /** Why the changes could not be read, or null. */
  error: string | null;
  onRetry: () => void;
}

/** What the engine was told, word for word. */
export function PromptText({ text }: { text: string }) {
  return (
    <pre
      tabIndex={0}
      aria-label="Director prompt"
      className="max-h-80 overflow-auto rounded-xl border border-line bg-well px-4 py-3 font-mono text-xs leading-5 whitespace-pre-wrap [overflow-wrap:anywhere] text-dim"
    >
      {text}
    </pre>
  );
}

/** The prompt, and what the engine has changed so far. */
export function DirectorPanel({
  dispatch,
  diff,
}: {
  dispatch: DirectorDispatch;
  /** Null for an earlier order, whose changes are part of a later one's. */
  diff: LiveDiff | null;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const additions = diff?.files.reduce((sum, file) => sum + file.additions, 0) ?? 0;
  const deletions = diff?.files.reduce((sum, file) => sum + file.deletions, 0) ?? 0;

  return (
    <section aria-label="Director">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
        className="row"
      >
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        {diff ? 'Director Prompt & Live Diff' : 'Director Prompt'}
        {diff && diff.files.length > 0 && (
          <span className="ml-auto flex gap-3 font-mono text-xs tabular-nums">
            <span>
              {diff.files.length} {diff.files.length === 1 ? 'file' : 'files'}
            </span>
            <span className="text-ink">+{additions}</span>
            <span>-{deletions}</span>
          </span>
        )}
      </button>
      {open && (
        <div id={panelId} className="mt-2 space-y-3">
          <PromptText text={dispatch.enginePrompt} />
          {diff &&
            (diff.error ? (
              <ErrorNote message={`Could not read the changes: ${diff.error}`} onRetry={diff.onRetry} />
            ) : (
              <DiffViewer files={diff.files} />
            ))}
        </div>
      )}
    </section>
  );
}
