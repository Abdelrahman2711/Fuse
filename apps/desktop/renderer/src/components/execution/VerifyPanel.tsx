import type { VerifyResult } from '@fuse/shared';
import { Check, ChevronDown, ChevronRight, TriangleAlert } from 'lucide-react';
import { useState } from 'react';

export interface VerifyPanelProps {
  results: VerifyResult[];
  running: boolean;
}

function formatDuration(durationMs: number): string {
  if (durationMs < 1000) return `${Math.round(durationMs)} ms`;
  return `${(durationMs / 1000).toFixed(1)} s`;
}

function summarizeResults(results: VerifyResult[]): string {
  const failed = results.filter((result) => !result.passed).length;
  const passed = results.length - failed;
  if (failed === 0) return `${passed} passed`;
  if (passed === 0) return `${failed} failed`;
  return `${failed} failed, ${passed} passed`;
}

export function VerifyPanel({ results, running }: VerifyPanelProps) {
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  return (
    <section aria-label="Checks" className="card overflow-hidden">
      <div className="flex h-10 items-center justify-between gap-4 px-4">
        <span className="text-sm font-medium text-ink">
          {running ? 'Running checks' : 'Checks'}
        </span>
        {!running && results.length > 0 && (
          <span className="text-xs text-dim tabular-nums">
            {summarizeResults(results)}
          </span>
        )}
      </div>

      {results.length === 0 && !running && (
        <p className="px-4 pb-4 text-sm text-dim">
          No typecheck, build, or test scripts found
        </p>
      )}

      {results.length > 0 && (
        <div className="space-y-1 pb-2">
          {results.map((result, index) => {
            const key = `${index}:${result.command}`;
            const isOpen = toggled[key] ?? !result.passed;

            return (
              <div key={key} className="min-w-0">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() =>
                    setToggled((prev) => ({ ...prev, [key]: !isOpen }))
                  }
                  className="flex min-h-8 w-full items-center gap-2 rounded-lg px-4 py-1 text-left transition-colors hover:bg-hover"
                >
                  {isOpen ? (
                    <ChevronDown size={14} strokeWidth={1.5} className="shrink-0 text-dim" />
                  ) : (
                    <ChevronRight size={14} strokeWidth={1.5} className="shrink-0 text-dim" />
                  )}
                  {result.passed ? (
                    <Check size={14} strokeWidth={1.5} className="shrink-0 text-dim" />
                  ) : (
                    <TriangleAlert size={14} strokeWidth={1.5} className="shrink-0 text-ink" />
                  )}
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink" title={result.command}>
                    {result.command}
                  </span>
                  <span className={`shrink-0 text-xs ${result.passed ? 'text-dim' : 'text-ink'}`}>
                    {result.passed ? 'Passed' : 'Failed'}
                  </span>
                  <span className="shrink-0 font-mono text-xs text-dim tabular-nums">
                    {formatDuration(result.durationMs)}
                  </span>
                </button>
                {isOpen && (
                  <pre
                    tabIndex={0}
                    aria-label={`Output for ${result.command}`}
                    className="mx-1.5 mb-1.5 max-h-64 overflow-auto rounded-md bg-well px-3.5 py-3 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-dim"
                  >
                    {result.output || 'No output'}
                  </pre>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
