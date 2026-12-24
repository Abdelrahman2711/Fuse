import type { FileDiffSummary } from '@fuse/shared';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { PathText } from '../PathText.tsx';
import { type DiffLine, parseUnifiedDiff } from './diff.ts';

export interface DiffViewerProps {
  files: FileDiffSummary[];
}

const INITIAL_LINE_LIMIT = 2000;

const STATUS_LABELS: Record<FileDiffSummary['status'], string> = {
  added: 'Added',
  modified: 'Modified',
  deleted: 'Deleted',
};

const LINE_BG_CLASSES: Record<DiffLine['kind'], string> = {
  context: '',
  addition: 'bg-[rgb(34_197_94/0.1)]',
  deletion: 'bg-[rgb(239_68_68/0.1)]',
  hunk: 'bg-hover',
  meta: '',
};

function FilePatch({ file }: { file: FileDiffSummary }) {
  const [showAll, setShowAll] = useState(false);
  const lines = useMemo(() => parseUnifiedDiff(file.patch), [file.patch]);

  if (!file.patch) {
    return (
      <div className="mx-1.5 mb-1.5 rounded-md bg-well px-3.5 py-3 text-xs text-dim">
        Binary file
      </div>
    );
  }

  const truncated = lines.length > INITIAL_LINE_LIMIT && !showAll;
  const visibleLines = truncated ? lines.slice(0, INITIAL_LINE_LIMIT) : lines;
  const remaining = lines.length - INITIAL_LINE_LIMIT;

  return (
    <div className="mx-1.5 mb-1.5 space-y-2">
      {/* tabIndex lets keyboard users scroll long lines sideways. */}
      <div
        tabIndex={0}
        aria-label={`Diff for ${file.path}`}
        className="overflow-x-auto rounded-md bg-well py-2 font-mono text-xs leading-5"
      >
        <div className="w-max min-w-full">
          {visibleLines.map((line, index) => {
            if (line.kind === 'hunk') {
              return (
                <div
                  key={index}
                  className={`${LINE_BG_CLASSES.hunk} px-3 whitespace-pre text-dim`}
                >
                  {line.text}
                </div>
              );
            }
            if (line.kind === 'meta') {
              return (
                <div key={index} className="px-3 whitespace-pre text-mute">
                  {line.text}
                </div>
              );
            }
            return (
              <div
                key={index}
                className={`flex pr-3 ${LINE_BG_CLASSES[line.kind]}`}
              >
                <span
                  aria-hidden="true"
                  className="w-10 shrink-0 pr-2 text-right text-mute tabular-nums select-none"
                >
                  {line.oldLine ?? ''}
                </span>
                <span
                  aria-hidden="true"
                  className="w-10 shrink-0 pr-2 text-right text-mute tabular-nums select-none"
                >
                  {line.newLine ?? ''}
                </span>
                <span
                  className={`w-4 shrink-0 text-center select-none ${
                    line.kind === 'context' ? 'text-mute' : 'text-ink'
                  }`}
                >
                  {line.sign}
                </span>
                <span
                  className={`whitespace-pre ${
                    line.kind === 'context' ? 'text-dim' : 'text-ink'
                  }`}
                >
                  {line.text || ' '}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      {truncated && (
        <div className="flex justify-start px-2 pb-1">
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="btn h-7 text-xs"
          >
            Show remaining {remaining} {remaining === 1 ? 'line' : 'lines'}
          </button>
        </div>
      )}
    </div>
  );
}

export function DiffViewer({ files }: DiffViewerProps) {
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  if (files.length === 0) {
    return (
      <section aria-label="Changes" className="card p-4 text-sm text-dim">
        No changes yet
      </section>
    );
  }

  const totalAdditions = files.reduce((sum, file) => sum + file.additions, 0);
  const totalDeletions = files.reduce((sum, file) => sum + file.deletions, 0);

  return (
    <section aria-label="Changes" className="card overflow-hidden">
      <div className="flex h-10 items-center justify-between gap-4 px-4">
        <span className="text-sm font-medium text-ink tabular-nums">
          {files.length} {files.length === 1 ? 'file' : 'files'}
        </span>
        <span className="flex items-center gap-3 font-mono text-xs tabular-nums">
          <span className="text-ink">+{totalAdditions}</span>
          <span className="text-dim">-{totalDeletions}</span>
        </span>
      </div>

      <div className="space-y-1 pb-2">
        {files.map((file, index) => {
          const defaultOpen = index === 0 && files.length <= 5;
          const isOpen = toggled[file.path] ?? defaultOpen;

          return (
            <div key={`${file.path}:${file.status}`} className="min-w-0">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() =>
                  setToggled((prev) => ({ ...prev, [file.path]: !isOpen }))
                }
                className="flex min-h-8 w-full items-center gap-2 rounded-lg px-4 py-1 text-left transition-colors hover:bg-hover"
              >
                {isOpen ? (
                  <ChevronDown size={14} strokeWidth={1.5} className="shrink-0 text-dim" />
                ) : (
                  <ChevronRight size={14} strokeWidth={1.5} className="shrink-0 text-dim" />
                )}
                <span className="min-w-0 flex-1 font-mono text-xs text-ink">
                  <PathText path={file.path} />
                </span>
                <span className="shrink-0 text-xs text-dim">
                  {STATUS_LABELS[file.status]}
                </span>
                <span className="flex shrink-0 items-center gap-2 font-mono text-xs tabular-nums">
                  <span className="text-ink">+{file.additions}</span>
                  <span className="text-dim">-{file.deletions}</span>
                </span>
              </button>
              {isOpen && <FilePatch file={file} />}
            </div>
          );
        })}
      </div>
    </section>
  );
}
