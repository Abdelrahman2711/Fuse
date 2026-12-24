import { type AgentRun, type AgentStreamEvent, STAGE_LABELS } from '@fuse/shared';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { formatDuration } from '../../lib/format.ts';
import { ErrorNote } from '../ErrorNote.tsx';
import { Markdown } from '../Markdown.tsx';
import { PathText } from '../PathText.tsx';
import { StatusDot } from '../StatusDot.tsx';
import { DiffLines } from './DiffLines.tsx';
import { type StreamItem, groupEvents } from './stream.ts';

const DIFF_LINE_LIMIT = 12;
const TERMINAL_LINE_LIMIT = 12;
const STEP_LIMIT = 6;

/** "Active 0:42" while it runs, so a long silence still shows that time passes. */
function RunStatusText({ run }: { run: AgentRun }) {
  const [now, setNow] = useState(Date.now);
  const running = run.status === 'running';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);

  const elapsed = Math.max(0, (run.endedAt ?? now) - run.startedAt);
  const duration = formatDuration(elapsed);
  switch (run.status) {
    case 'running': {
      const seconds = Math.floor(elapsed / 1000);
      return `Active ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    }
    case 'succeeded':
      return `Finished in ${duration}`;
    case 'failed':
      return `Failed after ${duration}`;
    case 'cancelled':
      return `Stopped after ${duration}`;
  }
}

function Steps({ steps }: { steps: Extract<StreamItem, { kind: 'steps' }>['steps'] }) {
  const [showAll, setShowAll] = useState(false);
  const hidden = showAll || steps.length <= STEP_LIMIT ? 0 : steps.length - STEP_LIMIT + 1;
  return (
    <ul className="space-y-1 text-xs text-dim">
      {hidden > 0 && (
        <li>
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="rounded-sm transition-colors hover:text-ink"
          >
            Show {hidden} earlier steps
          </button>
        </li>
      )}
      {steps.slice(hidden).map((step, index) => (
        <li key={hidden + index} className="flex min-w-0 items-baseline gap-2">
          {step.filePath === null ? (
            <span className="min-w-0 truncate" title={step.content}>
              {step.content}
            </span>
          ) : (
            <>
              <span className="shrink-0">{step.content}</span>
              <span className="min-w-0 truncate font-mono" title={step.filePath}>
                {step.filePath}
              </span>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

function TerminalOutput({ content }: { content: string }) {
  const lines = content.split('\n').length;
  const [open, setOpen] = useState(lines <= TERMINAL_LINE_LIMIT);
  return (
    <div className="overflow-hidden rounded-md bg-well text-xs text-dim">
      {lines > TERMINAL_LINE_LIMIT && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex h-8 w-full items-center gap-2 px-3 transition-colors hover:bg-hover hover:text-ink"
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          Terminal output ({lines} lines)
        </button>
      )}
      {open && (
        <pre
          tabIndex={0}
          aria-label="Terminal output"
          className="max-h-64 overflow-auto px-3.5 py-2.5 font-mono leading-5"
        >
          {content}
        </pre>
      )}
    </div>
  );
}

function Item({ item }: { item: StreamItem }) {
  switch (item.kind) {
    case 'text':
      return <Markdown text={item.content} />;
    case 'steps':
      return <Steps steps={item.steps} />;
    case 'terminal':
      return <TerminalOutput content={item.content} />;
    case 'error':
      return <ErrorNote message={item.content} />;
    case 'diff':
      return (
        <div className="space-y-1.5">
          <p className="flex min-w-0 items-baseline gap-2 text-xs text-dim">
            <span className="shrink-0">{item.action}</span>
            {item.filePath !== null && (
              <span className="min-w-0 font-mono text-ink">
                <PathText path={item.filePath} />
              </span>
            )}
          </p>
          <DiffLines patch={item.content} label={`Diff for ${item.filePath ?? 'a file'}`} limit={DIFF_LINE_LIMIT} />
        </div>
      );
  }
}

export interface StreamOutputCardProps {
  /** For example "Claude (Opus 5.6)". */
  runnerLabel: string;
  run: AgentRun;
  /** This run's events only, oldest first. */
  events: AgentStreamEvent[];
}

/** Drawn again only when its own run changes, not whenever another run adds text. */
export const StreamOutputCard = memo(function StreamOutputCard({
  runnerLabel,
  run,
  events,
}: StreamOutputCardProps) {
  const items = useMemo(() => groupEvents(events), [events]);
  return (
    <section aria-label={`${runnerLabel}, ${STAGE_LABELS[run.stage]}`} className="card">
      <div className="flex h-11 items-center gap-2 pr-4 pl-3">
        <StatusDot state={run.status === 'running' ? 'active' : run.status === 'succeeded' ? 'on' : 'off'} />
        <h2 className="truncate font-medium">{runnerLabel}</h2>
        <span className="shrink-0 text-xs text-dim">{STAGE_LABELS[run.stage]}</span>
        <span className="ml-auto shrink-0 text-xs text-dim">
          <RunStatusText run={run} />
        </span>
      </div>
      {items.length > 0 && (
        <div className="space-y-4 px-4 pt-1 pb-4">
          {items.map((item, index) => (
            <Item key={index} item={item} />
          ))}
        </div>
      )}
    </section>
  );
});
