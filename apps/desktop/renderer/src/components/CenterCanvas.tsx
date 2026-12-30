import { SiteBuilder } from './SiteBuilder.tsx';
import type {
  AgentRun,
  AgentStreamEvent,
  DirectorDispatch,
  FusePersonaId,
  FusePersonaConfig,
  LifecycleStage,
  MissionBrief,
  MissionEvent,
  MissionSession,
} from '@fuse/shared';
import { Blocks, Bug, FolderPlus, SquarePlus, TriangleAlert } from 'lucide-react';
import { STAGE_PERSONAS } from '@fuse/shared';
import { Milestone, Reply, useFollow } from './Chat.tsx';
import { useMemo } from 'react';
import { splitNote } from '../lib/code.ts';
import { MISSION_STATUS_LABELS, eventLabel, formatEventTimestamp, runnerLabel } from '../lib/format.ts';
import type { MissionActivity, MissionView } from '../lib/useMission.ts';
import { CodeCard } from './CodeCard.tsx';
import { ErrorNote } from './ErrorNote.tsx';
import { FuseLogo } from './FuseLogo.tsx';
import { Markdown } from './Markdown.tsx';
import { PathText } from './PathText.tsx';
import { StatusDot } from './StatusDot.tsx';
import { DemoPreview } from './DemoPreview.tsx';
import { DiffViewer } from './execution/DiffViewer.tsx';
import { DirectorPanel } from './execution/DirectorPanel.tsx';
import { StreamOutputCard } from './execution/StreamOutputCard.tsx';
import { VerifyPanel } from './execution/VerifyPanel.tsx';
import { Writing } from './personas/Writing.tsx';

/** The start screen, the mission, and the command dock share one centered column. */
export const COLUMN = 'mx-auto w-full max-w-[740px]';

/** Text from the user, with its code in cards. */
export function Note({ text }: { text: string }) {
  const parts = useMemo(() => splitNote(text), [text]);
  return (
    <div className="chat-user ml-auto max-w-[85%] space-y-3">
      {parts.map((part, index) =>
        part.kind === 'code' ? (
          <CodeCard key={index} action="Code" path={part.path} language={part.language} code={part.code} />
        ) : (
          <p key={index} className="text-base break-words whitespace-pre-wrap">
            {part.text}
          </p>
        ),
      )}
    </div>
  );
}

/** How missions began before Fuse had specs: the idea, and the answers to a few questions about it. */
function Brief({ brief: { idea, answers } }: { brief: MissionBrief }) {
  return (
    <div className="space-y-3">
      <Note text={idea} />
      {answers.length > 0 && (
        <dl className="card space-y-3 p-4">
          {answers.map(({ questionId, question, selected, custom }) => (
            <div key={questionId}>
              <dt className="break-words text-dim">{question}</dt>
              <dd className="mt-0.5 text-base break-words">
                {[...selected, custom].filter((answer) => answer !== null).join(', ')}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

type PersonaName = (id: FusePersonaId) => string;

interface ChatActions {
  personaOf: (id: FusePersonaId) => FusePersonaConfig;
  onReply?: (text: string) => void;
}

function TimelineItem({
  event,
  personaName,
  personaOf,
  onReply,
}: ChatActions & { event: MissionEvent; personaName: PersonaName }) {
  if (event.kind === 'stage-changed') {
    const from = personaName(STAGE_PERSONAS[event.from]);
    const to = personaName(STAGE_PERSONAS[event.to]);
    return (
      <li>
        <Milestone
          label={from === to ? eventLabel(event, personaName) : from + ' → ' + to}
          detail={eventLabel(event, personaName) + ' · ' + formatEventTimestamp(event.createdAt)}
        />
      </li>
    );
  }
  if (event.kind === 'reply')
    return (
      <li>
        <Reply
          text={event.text}
          quickReplies={event.quickReplies}
          persona={personaOf(event.persona)}
          animate={!!onReply}
          createdAt={event.createdAt}
          onReply={onReply}
          retry={onReply ? () => onReply('Explain your last answer another way.') : undefined}
        />
      </li>
    );
  const isNote = ['message', 'reply', 'brief', 'order'].includes(event.kind);
  return (
    <li className={isNote ? 'space-y-2' : undefined}>
      <div className="flex items-baseline justify-between gap-6 text-dim">
        <p>{eventLabel(event, personaName)}</p>
        <time
          dateTime={new Date(event.createdAt).toISOString()}
          title={new Date(event.createdAt).toLocaleString()}
          className="font-mono text-micro text-mute"
        >
          {formatEventTimestamp(event.createdAt)}
        </time>
      </div>
      {event.kind === 'message' && <Note text={event.text} />}

      {event.kind === 'brief' && <Brief brief={event.brief} />}
      {event.kind === 'order' && (
        <>
          <Note text={event.dispatch.order} />
          <p className="pt-2 text-dim">{personaName('agent')}</p>
          <Markdown text={event.dispatch.summary} />
        </>
      )}
    </li>
  );
}

const NO_EVENTS: AgentStreamEvent[] = [];

/** `stage` is the stage the mission was in at that moment. */
type TimelineEntry = { at: number; stage: LifecycleStage } & ({ event: MissionEvent } | { run: AgentRun });

/** A run starts in the same moment as the message that asked for it, and comes after it. */
function buildTimeline(events: MissionEvent[], runs: AgentRun[]): TimelineEntry[] {
  let stage: LifecycleStage = 'plan';
  let locked = false;
  return [
    ...events.map((event) => {
      if (event.kind === 'stage-changed') stage = event.to;
      else if (event.kind === 'spec-locked') locked = true;
      // A discard keeps the locked spec. Before Fuse had specs, it started the mission over.
      else if (event.kind === 'discarded') stage = locked ? 'build' : 'plan';
      return { at: event.createdAt, stage, event };
    }),
    ...runs.map((run) => ({ at: run.startedAt, stage: run.stage, run })),
  ].sort((a, b) => a.at - b.at);
}

interface CenterCanvasProps extends ChatActions {
  cancelSite: (id: string) => Promise<void>;
  generateSite: (id: string, direction: string, context?: string) => Promise<string>;
  demo: boolean;
  mission: MissionSession | null;
  /** The finished stage to show on its own, or null for the whole mission. */
  inspectedStage: LifecycleStage | null;
  /** The git branch of the open workspace, or null when there is none to show. */
  branch: string | null;
  personaName: PersonaName;
  /** Null while it loads, or when it could not. */
  view: MissionView | null;
  loadError: string | null;
  onRetry: () => void;
  /** Events of running runs, by run. */
  live: Record<string, AgentStreamEvent[]>;
  activity: MissionActivity | null;
  /** The message that waits for a persona's reply, or null. */
  pendingText: string | null;
  /** Who writes that reply. */
  writerName: string;
  onStopReply: () => void;
  addingWorkspace: boolean;
  onAddWorkspace: () => void;
  onStartMission: (prefillTitle: string) => void;
}

export function CenterCanvas({
  cancelSite, generateSite,
  demo,
  mission,
  inspectedStage,
  branch,
  personaName,
  personaOf,
  onReply,
  view,
  loadError,
  onRetry,
  live,
  activity,
  pendingText,
  writerName,
  onStopReply,
  addingWorkspace,
  onAddWorkspace,
  onStartMission,
}: CenterCanvasProps) {
  const missionId = mission?.id ?? null;
  const entries = useMemo(() => {
    const all = view ? buildTimeline(view.events, view.execution.runs) : [];
    return inspectedStage ? all.filter(({ stage }) => stage === inspectedStage) : all;
  }, [view, inspectedStage]);
  const dispatches = useMemo(
    () =>
      new Map<string, DirectorDispatch>(
        view?.events.flatMap((e) => (e.kind === 'order' ? [[e.runId, e.dispatch]] : [])),
      ),
    [view],
  );
  const recorded = useMemo(() => Map.groupBy(view?.execution.events ?? [], ({ runId }) => runId), [view]);

  const { scrollerRef, contentRef, button } = useFollow<HTMLElement>(missionId + ':' + inspectedStage);

  if (mission === null) {
    const quickActions = [
      { icon: FolderPlus, label: 'Add workspace', disabled: addingWorkspace, run: onAddWorkspace },
      { icon: SquarePlus, label: 'New feature', run: () => onStartMission('New feature: ') },
      { icon: Bug, label: 'Fix bug', run: () => onStartMission('Fix bug: ') },
      { icon: Blocks, label: 'Refactor', run: () => onStartMission('Refactor: ') },
    ];
    return (
      <main aria-label="Mission" className="zone-scroll flex min-h-0 flex-1 px-4">
        {/* Auto margins center it and still let a short window scroll to the top. */}
        <div className={`${COLUMN} my-auto flex flex-col items-center py-8 text-center`}>
          <FuseLogo size={88} />
          <h1 className="mt-3 text-title font-light">Start a mission</h1>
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

  const shownStage = inspectedStage ?? mission.stage;
  const checking = activity === 'checking';
  const showChanges =
    view !== null &&
    view.execution.worktree !== null &&
    (view.filesError !== null || view.files.length > 0) &&
    (shownStage === 'verify' || shownStage === 'ship');
  const lastRunId = view?.execution.runs.at(-1)?.id;

  return (
    <main ref={scrollerRef} aria-label="Mission" className="zone-scroll edge-fade min-h-0 flex-1 px-4">
      <div ref={contentRef} className={COLUMN}>
        <header className="pt-8 pb-7">
          <h1 className="text-title font-light break-words">{mission.title}</h1>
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
          ) : entries.length === 0 ? (
            <p className="text-dim">Nothing on record for this stage</p>
          ) : (
            <ol className="space-y-5">
              {entries.map((entry) => {
                if ('event' in entry)
                  return (
                    <TimelineItem
                      key={`event-${entry.event.id}`}
                      event={entry.event}
                      personaName={personaName}
                      personaOf={personaOf}
                      onReply={entry === entries.at(-1) && !inspectedStage && !pendingText ? onReply : undefined}
                    />
                  );
                const { run } = entry;
                const dispatch = dispatches.get(run.id);
                return (
                  <li key={run.id} className="space-y-1">
                    <StreamOutputCard
                      runnerLabel={runnerLabel(run, personaName)}
                      run={run}
                      events={
                        (run.status === 'running' ? live[run.id] : undefined) ?? recorded.get(run.id) ?? NO_EVENTS
                      }
                    />
                    {run.stage === 'build' && run.status === 'succeeded' && (
                      <SiteBuilder cancel={cancelSite} title={mission.title} key={run.id} id={mission.id} run={run.id} generate={generateSite} />
                    )}
                    {demo && run.stage === 'build' && run.status === 'succeeded' && (
                      <DemoPreview missionId={mission.id} runId={run.id} title={mission.title} />
                    )}
                    {dispatch && (
                      <DirectorPanel
                        dispatch={dispatch}
                        diff={
                          run.id === lastRunId && shownStage === 'build' && view.execution.worktree
                            ? { files: view.files, error: view.filesError, onRetry }
                            : null
                        }
                      />
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {pendingText !== null && inspectedStage === null && (
            <div className="mt-5 space-y-2">
              <p className="text-dim">You</p>
              <Note text={pendingText} />
              <div className="pt-2">
                <Writing
                  phase={
                    shownStage === 'verify'
                      ? 'Verifying changes'
                      : shownStage === 'ship'
                        ? 'Preparing the handoff'
                        : 'Working on the build'
                  }
                  name={writerName}
                  onStop={onStopReply}
                />
              </div>
            </div>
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
        {view && shownStage === 'verify' && (checking || view.execution.verifyResults !== null) && (
          <div className="mt-5">
            <VerifyPanel results={view.execution.verifyResults ?? []} running={checking} />
          </div>
        )}
        <div className="h-8" />
      </div>
      {button}
    </main>
  );
}
