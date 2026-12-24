import type { AgentNode, AgentRun, AgentStreamEvent, MissionEvent, MissionSession } from '@fuse/shared';
import { Blocks, Bug, FolderPlus, SquarePlus, TriangleAlert } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { splitNote } from '../lib/code.ts';
import { MISSION_STATUS_LABELS, agentLabel, eventLabel, formatEventTimestamp } from '../lib/format.ts';
import type { MissionActivity, MissionView } from '../lib/useMission.ts';
import { CodeCard } from './CodeCard.tsx';
import { ErrorNote } from './ErrorNote.tsx';
import { FuseLogo } from './FuseLogo.tsx';
import { PathText } from './PathText.tsx';
import { StatusDot } from './StatusDot.tsx';
import { DiffViewer } from './execution/DiffViewer.tsx';
import { StreamOutputCard } from './execution/StreamOutputCard.tsx';
import { VerifyPanel } from './execution/VerifyPanel.tsx';

/** The start screen, the mission, and the command dock share one centered column. */
export const COLUMN = 'mx-auto w-full max-w-[780px]';

function Note({ text }: { text: string }) {
  const parts = useMemo(() => splitNote(text), [text]);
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
          <p key={index} className="text-base break-words whitespace-pre-wrap">
            {part.text}
          </p>
        ),
      )}
    </div>
  );
}

function TimelineItem({ event }: { event: MissionEvent }) {
  const isNote = event.kind === 'message';
  return (
    <li className={isNote ? 'space-y-2' : undefined}>
      <div className="flex items-baseline justify-between gap-6 text-dim">
        <p>{eventLabel(event)}</p>
        <time
          dateTime={new Date(event.createdAt).toISOString()}
          title={new Date(event.createdAt).toLocaleString()}
          className="font-mono text-micro text-mute"
        >
          {formatEventTimestamp(event.createdAt)}
        </time>
      </div>
      {isNote && <Note text={event.text} />}
    </li>
  );
}

const NO_EVENTS: AgentStreamEvent[] = [];

type TimelineEntry = { at: number } & ({ event: MissionEvent } | { run: AgentRun });

/** A run starts in the same moment as the message that asked for it, and comes after it. */
function buildTimeline(events: MissionEvent[], runs: AgentRun[]): TimelineEntry[] {
  return [
    ...events.map((event) => ({ at: event.createdAt, event })),
    ...runs.map((run) => ({ at: run.startedAt, run })),
  ].sort((a, b) => a.at - b.at);
}

interface CenterCanvasProps {
  mission: MissionSession | null;
  /** The git branch of the open workspace, or null when there is none to show. */
  branch: string | null;
  agents: AgentNode[];
  /** Null while it loads, or when it could not. */
  view: MissionView | null;
  loadError: string | null;
  onRetry: () => void;
  /** Events of running runs, by run. */
  live: Record<string, AgentStreamEvent[]>;
  activity: MissionActivity | null;
  addingWorkspace: boolean;
  onAddWorkspace: () => void;
  onStartMission: (prefillTitle: string) => void;
}

export function CenterCanvas({
  mission,
  branch,
  agents,
  view,
  loadError,
  onRetry,
  live,
  activity,
  addingWorkspace,
  onAddWorkspace,
  onStartMission,
}: CenterCanvasProps) {
  const scrollerRef = useRef<HTMLElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  /** True while the newest item is in view. New content then stays in view, and never moves a reader. */
  const atEndRef = useRef(true);
  const missionId = mission?.id ?? null;
  const entries = useMemo(() => (view ? buildTimeline(view.events, view.execution.runs) : []), [view]);
  const recorded = useMemo(() => Map.groupBy(view?.execution.events ?? [], ({ runId }) => runId), [view]);

  // Go to the newest item when a mission opens, and when something is added to its timeline.
  useLayoutEffect(() => {
    atEndRef.current = true;
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [missionId, entries.length]);

  // Text arrives, a diff opens, or the dock takes height: stay on the newest item.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    const observer = new ResizeObserver(() => {
      if (atEndRef.current) scroller.scrollTop = scroller.scrollHeight;
    });
    observer.observe(scroller);
    observer.observe(content);
    return () => observer.disconnect();
  }, [missionId]);

  if (mission === null) {
    const quickActions = [
      { icon: FolderPlus, label: 'Add workspace', disabled: addingWorkspace, run: onAddWorkspace },
      { icon: SquarePlus, label: 'New feature', run: () => onStartMission('Plan feature: ') },
      { icon: Bug, label: 'Fix bug', run: () => onStartMission('Fix bug: ') },
      { icon: Blocks, label: 'Refactor', run: () => onStartMission('Refactor: ') },
    ];
    return (
      <main aria-label="Mission" className="zone-scroll flex min-h-0 flex-1 px-4">
        {/* Auto margins center it and still let a short window scroll to the top. */}
        <div className={`${COLUMN} my-auto flex flex-col items-center py-8 text-center`}>
          <FuseLogo size={88} />
          <h1 className="mt-3 text-title font-bold">Start a mission</h1>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {quickActions.map(({ icon: Icon, label, disabled = false, run }) => (
              <button key={label} type="button" disabled={disabled} onClick={run} className="btn h-9">
                <Icon className="text-dim" />
                {label}
              </button>
            ))}
          </div>
        </div>
      </main>
    );
  }

  const running = view?.execution.runs.some((run) => run.status === 'running') ?? false;
  const checking = activity === 'checking';
  const showChanges =
    view !== null &&
    view.execution.worktree !== null &&
    !running &&
    (view.filesError !== null || view.files.length > 0) &&
    (mission.stage === 'build' || mission.stage === 'verify' || mission.stage === 'ship');

  return (
    <main
      ref={scrollerRef}
      aria-label="Mission"
      onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
        atEndRef.current = scrollHeight - scrollTop - clientHeight < 24;
      }}
      className="zone-scroll edge-fade min-h-0 flex-1 px-4"
    >
      <div ref={contentRef} className={COLUMN}>
        <header className="pt-8 pb-7">
          <h1 className="text-title font-bold break-words">{mission.title}</h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-dim">
            {branch !== null && (
              <>
                <span>
                  Branch: <span className="font-mono text-xs">{branch}</span>
                </span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className="-ml-1 flex items-center gap-1">
              {mission.status === 'failed' ? (
                <TriangleAlert size={14} className="text-ink" />
              ) : (
                <StatusDot state={mission.status === 'active' ? 'active' : 'off'} />
              )}
              {MISSION_STATUS_LABELS[mission.status]}
            </span>
          </p>
          {mission.worktreePath && (
            <p className="mt-1 text-dim">
              Worktree:{' '}
              <span className="font-mono text-xs">
                <PathText path={mission.worktreePath} />
              </span>
            </p>
          )}
        </header>

        <section aria-label="Mission timeline">
          {loadError ? (
            <ErrorNote message={`Could not load the timeline: ${loadError}`} onRetry={onRetry} />
          ) : view === null ? (
            <p role="status" className="text-dim">
              Loading
            </p>
          ) : (
            <ol className="space-y-5">
              {entries.map((entry) => {
                if ('event' in entry) return <TimelineItem key={`event-${entry.event.id}`} event={entry.event} />;
                const { run } = entry;
                const agent = agents.find(({ id }) => id === run.runnerId);
                return (
                  <li key={run.id}>
                    <StreamOutputCard
                      runnerLabel={agent ? agentLabel(agent) : run.runnerId}
                      run={run}
                      events={(run.status === 'running' ? live[run.id] : undefined) ?? recorded.get(run.id) ?? NO_EVENTS}
                    />
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {view && showChanges && (
          <div className="mt-5">
            {view.filesError ? (
              <ErrorNote message={`Could not read the changes: ${view.filesError}`} onRetry={onRetry} />
            ) : (
              <DiffViewer files={view.files} />
            )}
          </div>
        )}
        {view && mission.stage === 'verify' && (checking || view.execution.verifyResults !== null) && (
          <div className="mt-5">
            <VerifyPanel results={view.execution.verifyResults ?? []} running={checking} />
          </div>
        )}
        <div className="h-8" />
      </div>
    </main>
  );
}
