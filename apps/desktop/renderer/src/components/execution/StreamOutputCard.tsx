import type { AgentRun, AgentStreamEvent, RunStatus } from '@fuse/shared';
import { ChevronDown, ChevronRight, Terminal, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { splitNote } from '../../lib/code.ts';
import { CodeCard } from '../CodeCard.tsx';
import { PathText } from '../PathText.tsx';
import { type DotState, StatusDot } from '../StatusDot.tsx';
import { type DiffLine, parseUnifiedDiff } from './diff.ts';

export interface StreamOutputCardProps {
  /** For example "Claude (Opus 5.6)". */
  runnerLabel: string;
  run: AgentRun;
  /** This run's events only, oldest first. Consecutive `text` pieces are not joined yet. */
  events: AgentStreamEvent[];
  stopping: boolean;
  onStop: () => void;
}

const TERMINAL_COLLAPSE_THRESHOLD = 12;

const RUN_STATUS_LABELS: Record<RunStatus, string> = {
  running: 'Active',
  succeeded: 'Finished',
  failed: 'Failed',
  cancelled: 'Stopped',
};

const RUN_DOT_STATES: Record<RunStatus, DotState> = {
  running: 'active',
  succeeded: 'on',
  failed: 'off',
  cancelled: 'off',
};

const DIFF_LINE_BG: Record<DiffLine['kind'], string> = {
  context: '',
  addition: 'bg-[rgb(34_197_94/0.1)]',
  deletion: 'bg-[rgb(239_68_68/0.1)]',
  hunk: 'bg-hover',
  meta: '',
};

type GroupedEvent =
  | { kind: 'text'; key: string; content: string }
  | { kind: 'event'; key: string; event: AgentStreamEvent };

function groupEvents(events: AgentStreamEvent[]): GroupedEvent[] {
  const items: GroupedEvent[] = [];
  for (const [index, event] of events.entries()) {
    if (event.type === 'done' && !event.content.trim()) continue;
    if (event.type === 'text') {
      const previous = items.at(-1);
      if (previous?.kind === 'text') {
        previous.content += event.content;
      } else {
        items.push({ kind: 'text', key: `text-${index}`, content: event.content });
      }
      continue;
    }
    items.push({ kind: 'event', key: `event-${index}`, event });
  }
  return items;
}

function TextBlock({ content }: { content: string }) {
  const parts = useMemo(() => splitNote(content), [content]);
  return (
    <div className="space-y-3">
      {parts.map((part, index) =>
        part.kind === 'code' ? (
          <CodeCard
            key={index}
            action="Code"
            path={part.path}
            language={part.language}
            code={part.code}
          />
        ) : (
          <p
            key={index}
            className="text-sm leading-5 break-words whitespace-pre-wrap text-ink"
          >
            {part.text}
          </p>
        ),
      )}
    </div>
  );
}

function TerminalBlock({ content }: { content: string }) {
  const lines = useMemo(() => content.split('\n'), [content]);
  const collapsible = lines.length > TERMINAL_COLLAPSE_THRESHOLD;
  const [expanded, setExpanded] = useState(false);

  if (!collapsible) {
    return (
      <pre
        tabIndex={0}
        aria-label="Terminal output"
        className="overflow-x-auto rounded-md bg-well px-3.5 py-2.5 font-mono text-xs leading-5 text-dim"
      >
        {content}
      </pre>
    );
  }

  return (
    <div className="overflow-hidden rounded-md bg-well">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex h-8 w-full items-center gap-2 px-3 text-left text-xs text-dim transition-colors hover:bg-hover hover:text-ink"
      >
        {expanded ? (
          <ChevronDown size={14} strokeWidth={1.5} className="shrink-0" />
        ) : (
          <ChevronRight size={14} strokeWidth={1.5} className="shrink-0" />
        )}
        <Terminal size={14} strokeWidth={1.5} className="shrink-0" />
        <span className="tabular-nums">Terminal output ({lines.length} lines)</span>
      </button>
      {expanded && (
        <pre
          tabIndex={0}
          aria-label="Terminal output"
          className="max-h-64 overflow-auto px-3.5 pb-3 font-mono text-xs leading-5 text-dim"
        >
          {content}
        </pre>
      )}
    </div>
  );
}

function CompactDiff({ content, filePath }: { content: string; filePath?: string }) {
  const lines = useMemo(() => parseUnifiedDiff(content), [content]);

  return (
    <div className="space-y-1">
      {filePath && (
        <p className="font-mono text-xs text-dim">
          <PathText path={filePath} />
        </p>
      )}
      <div
        tabIndex={0}
        aria-label={filePath ? `Diff for ${filePath}` : 'Diff'}
        className="overflow-x-auto rounded-md bg-well py-2 font-mono text-xs leading-5"
      >
        <div className="w-max min-w-full">
          {lines.map((line, index) => {
            if (line.kind === 'hunk') {
              return (
                <div
                  key={index}
                  className={`${DIFF_LINE_BG.hunk} px-3 whitespace-pre text-dim`}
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
              <div key={index} className={`flex pr-3 ${DIFF_LINE_BG[line.kind]}`}>
                <span
                  aria-hidden="true"
                  className="w-8 shrink-0 pr-1.5 text-right text-mute tabular-nums select-none"
                >
                  {line.oldLine ?? ''}
                </span>
                <span
                  aria-hidden="true"
                  className="w-8 shrink-0 pr-1.5 text-right text-mute tabular-nums select-none"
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
    </div>
  );
}

export function StreamOutputCard({
  runnerLabel,
  run,
  events,
  stopping,
  onStop,
}: StreamOutputCardProps) {
  const items = useMemo(() => groupEvents(events), [events]);
  const running = run.status === 'running';

  return (
    <section aria-label={runnerLabel} className="card overflow-hidden">
      <div className="flex h-12 items-center justify-between gap-3 px-4">
        <div className="flex min-w-0 items-center gap-2">
          <StatusDot state={RUN_DOT_STATES[run.status]} />
          <span className="truncate text-sm font-medium text-ink">
            {runnerLabel}
          </span>
          <span className="shrink-0 text-xs text-dim">
            {RUN_STATUS_LABELS[run.status]}
          </span>
        </div>
        {running && (
          <button
            type="button"
            disabled={stopping}
            onClick={onStop}
            className="btn h-7 px-2.5 text-xs"
          >
            {stopping ? 'Stopping' : 'Stop'}
          </button>
        )}
      </div>

      {items.length > 0 && (
        <div className="space-y-3 px-4 pb-4">
          {items.map((item) => {
            if (item.kind === 'text') {
              return <TextBlock key={item.key} content={item.content} />;
            }
            const { event } = item;
            switch (event.type) {
              case 'status':
                return (
                  <p key={item.key} className="text-xs text-dim">
                    {event.content}
                  </p>
                );
              case 'tool_use':
                return (
                  <div
                    key={item.key}
                    className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-dim"
                  >
                    <span className="shrink-0">{event.content}</span>
                    {event.filePath && (
                      <span className="min-w-0 font-mono text-dim">
                        <PathText path={event.filePath} />
                      </span>
                    )}
                  </div>
                );
              case 'terminal':
                return <TerminalBlock key={item.key} content={event.content} />;
              case 'diff':
                return (
                  <CompactDiff
                    key={item.key}
                    content={event.content}
                    filePath={event.filePath}
                  />
                );
              case 'error':
                return (
                  <div
                    key={item.key}
                    role="alert"
                    className="flex items-start gap-2 text-sm text-ink"
                  >
                    <TriangleAlert size={14} strokeWidth={1.5} className="mt-0.5 shrink-0" />
                    <p className="min-w-0 break-words">{event.content}</p>
                  </div>
                );
              case 'done':
                return (
                  <p key={item.key} className="text-xs text-dim">
                    {event.content}
                  </p>
                );
            }
          })}
        </div>
      )}
    </section>
  );
}
