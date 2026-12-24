import type { AgentNode, MissionEvent, MissionSession } from '@fuse/shared';
import { Blocks, Bug, FolderPlus, SquarePlus, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { splitNote } from '../lib/code.ts';
import {
  AGENT_STATUS_LABELS,
  MISSION_STATUS_LABELS,
  STAGE_LABELS,
  agentLabel,
  formatEventTimestamp,
} from '../lib/format.ts';
import { CodeCard } from './CodeCard.tsx';
import { ErrorNote } from './ErrorNote.tsx';
import { FuseLogo } from './FuseLogo.tsx';
import { PathText } from './PathText.tsx';
import { StatusDot } from './StatusDot.tsx';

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
        <p>
          {event.kind === 'message'
            ? 'You'
            : event.kind === 'created'
              ? 'Mission created'
              : `Moved from ${STAGE_LABELS[event.from]} to ${STAGE_LABELS[event.to]}`}
        </p>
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

interface CenterCanvasProps {
  mission: MissionSession | null;
  /** The git branch of the open workspace, or null when there is none to show. */
  branch: string | null;
  agents: AgentNode[];
  events: MissionEvent[];
  eventsLoading: boolean;
  eventsError: string | null;
  stageError: string | null;
  addingWorkspace: boolean;
  onRetryEvents: () => void;
  onAddWorkspace: () => void;
  onStartMission: (prefillTitle: string) => void;
}

export function CenterCanvas({
  mission,
  branch,
  agents,
  events,
  eventsLoading,
  eventsError,
  stageError,
  addingWorkspace,
  onRetryEvents,
  onAddWorkspace,
  onStartMission,
}: CenterCanvasProps) {
  const timelineEndRef = useRef<HTMLDivElement | null>(null);
  const lastScrolledKeyRef = useRef<string | null>(null);
  const scrollerRef = useRef<HTMLElement | null>(null);
  const missionOpen = mission !== null;

  // Scroll to the newest item when a mission opens, its stage changes, or a note is added.
  useEffect(() => {
    if (!mission) {
      lastScrolledKeyRef.current = null;
      return;
    }
    if (eventsLoading || events.length === 0) return;

    const latestEvent = events[events.length - 1];
    if (!latestEvent) return;
    const latestKey = `${mission.id}:${latestEvent.id}`;
    if (latestKey !== lastScrolledKeyRef.current && timelineEndRef.current) {
      lastScrolledKeyRef.current = latestKey;
      timelineEndRef.current.scrollIntoView({ behavior: 'auto', block: 'end' });
    }
  }, [mission, events, eventsLoading]);

  // Stay on the newest item when the dock grows and takes height from the timeline.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!missionOpen || !scroller) return;
    let height = scroller.clientHeight;
    const observer = new ResizeObserver(() => {
      const wasAtEnd = scroller.scrollHeight - scroller.scrollTop - height < 8;
      height = scroller.clientHeight;
      if (wasAtEnd) scroller.scrollTop = scroller.scrollHeight;
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [missionOpen]);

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

  const working = agents.filter(
    (agent) => agent.missionId === mission.id && agent.status !== 'offline' && agent.status !== 'idle',
  );

  return (
    <main
      ref={scrollerRef}
      aria-label="Mission"
      className="zone-scroll edge-fade min-h-0 flex-1 px-4"
    >
      <div className={COLUMN}>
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
          {stageError && <ErrorNote message={`Stage not changed: ${stageError}`} className="mt-3" />}
        </header>

        <section aria-label="Mission timeline">
          {eventsLoading ? (
            <p role="status" className="text-dim">
              Loading
            </p>
          ) : eventsError ? (
            <ErrorNote
              message={`Could not load the timeline: ${eventsError}`}
              onRetry={onRetryEvents}
            />
          ) : (
            <ol className="space-y-5">
              {events.map((event) => (
                <TimelineItem key={event.id} event={event} />
              ))}
            </ol>
          )}
        </section>

        {working.length > 0 && (
          <ul aria-label="Agents on this mission" className="mt-5 space-y-1 text-dim">
            {working.map((agent) => (
              <li key={agent.id} className="flex items-center gap-1.5">
                {agent.status === 'running' ? (
                  <StatusDot state="active" />
                ) : (
                  <TriangleAlert size={14} className="mx-px text-ink" />
                )}
                {agentLabel(agent)} · {AGENT_STATUS_LABELS[agent.status]}
              </li>
            ))}
          </ul>
        )}
        <div ref={timelineEndRef} className="h-8" />
      </div>
    </main>
  );
}
