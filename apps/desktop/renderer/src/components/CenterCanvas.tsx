import {
  MISSION_MESSAGE_MAX_LENGTH,
  type MissionEvent,
  type MissionSession,
  type MissionStatus,
  type Workspace,
} from '@fuse/shared';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  MISSION_STATUS_LABELS,
  STAGE_LABELS,
  formatEventTimestamp,
  formatIpcError,
  workspaceNameFromPath,
} from '../lib/format.ts';
import {
  AlertIcon,
  ArrowRightIcon,
  BugIcon,
  CompassIcon,
  FlagIcon,
  FolderIcon,
  FolderPlusIcon,
  GitBranchIcon,
  LayersIcon,
  MessageIcon,
  RefreshIcon,
  SendIcon,
} from './Icons.tsx';
import { type LedTone, StatusLed } from './StatusLed.tsx';

function missionStatusTone(status: MissionStatus): LedTone {
  switch (status) {
    case 'active':
      return 'live';
    case 'paused':
      return 'warn';
    case 'completed':
      return 'ready';
    case 'failed':
      return 'error';
  }
}

interface CenterCanvasProps {
  mission: MissionSession | null;
  recentMission: MissionSession | null;
  workspaces: Workspace[];
  events: MissionEvent[];
  eventsLoading: boolean;
  eventsError: string | null;
  addingWorkspace: boolean;
  onRetryEvents: () => void;
  onSendMessage: (missionId: string, text: string) => Promise<void>;
  onAddWorkspace: () => void;
  onQuickLaunchMission: (prefillTitle: string) => void;
  onSelectMission: (missionId: string) => void;
}

function TimelineCard({ event }: { event: MissionEvent }) {
  const timeText = formatEventTimestamp(event.createdAt);

  if (event.kind === 'created') {
    return (
      <li className="relative flex gap-3">
        <span
          aria-hidden="true"
          className="relative z-10 mt-2.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-edge bg-chassis text-glow"
        >
          <FlagIcon width={13} height={13} />
        </span>
        <article className="panel-tactile flex-1 rounded-md px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-100">Mission created</h3>
            <time
              dateTime={new Date(event.createdAt).toISOString()}
              className="font-mono text-[11px] text-slate-400 tabular-nums"
            >
              {timeText}
            </time>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Initialized in the <span className="font-mono text-slate-200">Plan</span> stage.
          </p>
        </article>
      </li>
    );
  }

  if (event.kind === 'stage-changed') {
    return (
      <li className="relative flex gap-3">
        <span
          aria-hidden="true"
          className="relative z-10 mt-2.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-electric/50 bg-chassis text-glow"
        >
          <ArrowRightIcon width={13} height={13} />
        </span>
        <article className="panel-tactile flex-1 rounded-md px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-semibold text-slate-100">Stage updated</h3>
              <span className="rounded border border-edge bg-chassis px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                {STAGE_LABELS[event.from]}
              </span>
              <ArrowRightIcon width={12} height={12} className="text-slate-400" />
              <span className="rounded border border-electric/60 bg-cobalt/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-glow">
                {STAGE_LABELS[event.to]}
              </span>
            </div>
            <time
              dateTime={new Date(event.createdAt).toISOString()}
              className="font-mono text-[11px] text-slate-400 tabular-nums"
            >
              {timeText}
            </time>
          </div>
        </article>
      </li>
    );
  }

  return (
    <li className="relative flex gap-3">
      <span
        aria-hidden="true"
        className="relative z-10 mt-2.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-edge bg-surface text-slate-200"
      >
        <MessageIcon width={13} height={13} />
      </span>
      <article className="panel-tactile flex-1 rounded-md border-l-2 border-l-electric px-3.5 py-3">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
            You
            <span className="rounded border border-edge bg-chassis px-1.5 py-0.5 font-mono text-[10px] font-normal text-slate-400">
              Saved note
            </span>
          </span>
          <time
            dateTime={new Date(event.createdAt).toISOString()}
            className="font-mono text-[11px] text-slate-400 tabular-nums"
          >
            {timeText}
          </time>
        </div>
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-200">
          {event.text}
        </p>
      </article>
    </li>
  );
}

export function CenterCanvas({
  mission,
  recentMission,
  workspaces,
  events,
  eventsLoading,
  eventsError,
  addingWorkspace,
  onRetryEvents,
  onSendMessage,
  onAddWorkspace,
  onQuickLaunchMission,
  onSelectMission,
}: CenterCanvasProps) {
  const [draftsByMission, setDraftsByMission] = useState<Record<string, string>>({});
  const [sendingByMission, setSendingByMission] = useState<Record<string, boolean>>({});
  const [sendErrorByMission, setSendErrorByMission] = useState<Record<string, string | null>>({});
  const timelineEndRef = useRef<HTMLDivElement | null>(null);
  const lastScrolledKeyRef = useRef<string | null>(null);

  const draft = mission ? (draftsByMission[mission.id] ?? '') : '';
  const sending = mission ? Boolean(sendingByMission[mission.id]) : false;
  const sendError = mission ? (sendErrorByMission[mission.id] ?? null) : null;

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

  async function submitMessage() {
    if (!mission) return;
    const targetMissionId = mission.id;
    if (sendingByMission[targetMissionId]) return;

    const rawDraft = draftsByMission[targetMissionId] ?? '';
    const trimmed = rawDraft.trim();
    if (!trimmed) return;
    if (trimmed.length > MISSION_MESSAGE_MAX_LENGTH) {
      setSendErrorByMission((prev) => ({
        ...prev,
        [targetMissionId]: `Message cannot exceed ${MISSION_MESSAGE_MAX_LENGTH.toLocaleString()} characters.`,
      }));
      return;
    }

    setSendingByMission((prev) => ({ ...prev, [targetMissionId]: true }));
    setSendErrorByMission((prev) => ({ ...prev, [targetMissionId]: null }));
    try {
      await onSendMessage(targetMissionId, trimmed);
      setDraftsByMission((prev) => {
        if ((prev[targetMissionId] ?? '').trim() !== trimmed) return prev;
        const next = { ...prev };
        delete next[targetMissionId];
        return next;
      });
    } catch (reason: unknown) {
      setSendErrorByMission((prev) => ({
        ...prev,
        [targetMissionId]: formatIpcError(reason),
      }));
    } finally {
      setSendingByMission((prev) => ({ ...prev, [targetMissionId]: false }));
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submitMessage();
    }
  }

  const quickCards = [
    {
      id: 'add-workspace',
      icon: FolderPlusIcon,
      title: 'Add a workspace',
      description:
        workspaces.length === 0
          ? 'Open the native folder picker to register your first project.'
          : `${workspaces.length} workspace${workspaces.length === 1 ? '' : 's'} registered. Add another project folder.`,
      actionLabel: addingWorkspace ? 'Opening picker…' : 'Open folder picker',
      onClick: onAddWorkspace,
      disabled: addingWorkspace,
    },
    {
      id: 'plan-feature',
      icon: CompassIcon,
      title: 'Plan a feature',
      description: 'Create a mission in the Plan stage with a prefilled feature brief.',
      actionLabel: 'Prefill mission',
      onClick: () => onQuickLaunchMission('Plan feature: '),
      disabled: false,
    },
    {
      id: 'investigate-bug',
      icon: BugIcon,
      title: 'Investigate a bug',
      description: 'Start a mission to capture reproduction notes, root cause, and checks.',
      actionLabel: 'Prefill mission',
      onClick: () => onQuickLaunchMission('Fix bug: '),
      disabled: false,
    },
    {
      id: 'refactor',
      icon: LayersIcon,
      title: 'Run a refactor',
      description: 'Open a new mission scoped to cleanup, extraction, or simplification.',
      actionLabel: 'Prefill mission',
      onClick: () => onQuickLaunchMission('Refactor: '),
      disabled: false,
    },
  ];

  const charCount = draft.length;
  const overLimit = draft.trim().length > MISSION_MESSAGE_MAX_LENGTH;
  const canSend = mission !== null && !sending && draft.trim().length > 0 && !overLimit;

  return (
    <main
      aria-label="Command and execution"
      className="flex min-h-0 min-w-0 flex-col bg-chassis max-[959px]:min-h-[34rem]"
    >
      {mission === null ? (
        <div className="zone-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-4">
          <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-3.5">
            <div className="space-y-1">
              <p className="font-mono text-[11px] font-semibold tracking-[0.12em] text-glow uppercase">
                Command &amp; Execution
              </p>
              <h1 className="text-xl font-semibold tracking-tight text-slate-100">
                No mission selected
              </h1>
              <p className="max-w-xl text-xs leading-relaxed text-slate-400">
                Select a mission from the left rail to inspect its timeline and record notes, or
                launch a new mission below. The lifecycle stepper unlocks once a mission is active.
              </p>
            </div>

            {recentMission && (
              <button
                type="button"
                onClick={() => onSelectMission(recentMission.id)}
                className="btn-tactile flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-3.5 py-2.5 text-left"
              >
                <div className="min-w-0">
                  <span className="block font-mono text-[10px] tracking-[0.08em] text-slate-400 uppercase">
                    Resume latest mission
                  </span>
                  <span className="mt-0.5 block truncate text-sm font-semibold text-slate-100">
                    {recentMission.title}
                  </span>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded border border-electric/50 bg-cobalt/20 px-2 py-1 font-mono text-[11px] text-glow">
                  {STAGE_LABELS[recentMission.stage]}
                  <ArrowRightIcon width={12} height={12} />
                </span>
              </button>
            )}

            <section aria-label="Quick launch actions" className="grid gap-2.5 sm:grid-cols-2">
              {quickCards.map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.id}
                    type="button"
                    disabled={card.disabled}
                    onClick={card.onClick}
                    className="panel-tactile group flex cursor-pointer flex-col items-start gap-2 rounded-md p-3.5 text-left transition-colors hover:border-electric/70 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded border border-edge bg-chassis text-glow transition-colors group-hover:border-electric/60">
                      <Icon width={15} height={15} />
                    </span>
                    <div className="space-y-0.5">
                      <h2 className="text-sm font-semibold text-slate-100">{card.title}</h2>
                      <p className="text-xs leading-snug text-slate-400">{card.description}</p>
                    </div>
                    <span className="mt-auto inline-flex items-center gap-1 pt-0.5 text-xs font-medium text-glow">
                      {card.actionLabel}
                      <ArrowRightIcon width={12} height={12} />
                    </span>
                  </button>
                );
              })}
            </section>
          </div>
        </div>
      ) : (
        <>
          {/* Mission Header */}
          <header className="shrink-0 border-b border-edge bg-surface/60 px-5 py-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h1 className="break-words text-lg font-semibold leading-snug text-slate-100">
                  {mission.title}
                </h1>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                  <span
                    className="inline-flex min-w-0 items-center gap-1.5"
                    title={mission.workspacePath}
                  >
                    <FolderIcon width={13} height={13} className="shrink-0 text-glow" />
                    <span className="font-medium text-slate-200">
                      {workspaceNameFromPath(mission.workspacePath)}
                    </span>
                    <span className="hidden truncate font-mono text-[11px] text-slate-400 sm:inline">
                      {mission.workspacePath}
                    </span>
                  </span>
                  {mission.worktreePath && (
                    <span
                      className="inline-flex min-w-0 items-center gap-1 font-mono text-[11px] text-slate-400"
                      title={mission.worktreePath}
                    >
                      <GitBranchIcon width={12} height={12} className="shrink-0 text-slate-400" />
                      <span className="truncate">{workspaceNameFromPath(mission.worktreePath)}</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <span className="rounded border border-electric/60 bg-cobalt/20 px-2.5 py-1 font-mono text-[11px] font-semibold tracking-wide text-glow">
                  {STAGE_LABELS[mission.stage]}
                </span>
                <div className="rounded border border-edge bg-chassis px-2.5 py-1">
                  <StatusLed
                    tone={missionStatusTone(mission.status)}
                    label={MISSION_STATUS_LABELS[mission.status]}
                    pulse={mission.status === 'active'}
                  />
                </div>
              </div>
            </div>
          </header>

          {/* Execution Timeline */}
          <section
            aria-label="Mission execution timeline"
            className="zone-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4"
          >
            {eventsLoading ? (
              <div className="space-y-3" role="status" aria-live="polite">
                <div className="h-16 animate-pulse rounded-md bg-surface" />
                <div className="h-14 animate-pulse rounded-md bg-surface" />
                <div className="h-20 animate-pulse rounded-md bg-surface" />
                <span className="sr-only">Loading mission timeline…</span>
              </div>
            ) : eventsError ? (
              <div
                role="alert"
                className="mx-auto max-w-lg space-y-3 rounded-md border border-rose-500/40 bg-rose-950/35 p-4 text-xs text-rose-200"
              >
                <p className="flex items-start gap-2 text-sm font-medium text-rose-100">
                  <AlertIcon width={16} height={16} className="mt-0.5 shrink-0 text-rose-300" />
                  <span>Could not load timeline</span>
                </p>
                <p>{eventsError}</p>
                <button
                  type="button"
                  onClick={onRetryEvents}
                  className="btn-tactile inline-flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium text-slate-100"
                >
                  <RefreshIcon width={12} height={12} />
                  Retry
                </button>
              </div>
            ) : events.length === 0 ? (
              <div className="panel-recessed mx-auto max-w-lg rounded-md p-5 text-center">
                <p className="text-sm font-medium text-slate-200">No events recorded yet</p>
                <p className="mt-1 text-xs text-slate-400">
                  Stage changes and notes you save below will appear here in chronological order.
                </p>
              </div>
            ) : (
              <div className="relative mx-auto max-w-3xl">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-4 bottom-4 left-3.5 w-px -translate-x-1/2 bg-edge"
                />
                <ol className="space-y-3">
                  {events.map((event) => (
                    <TimelineCard key={event.id} event={event} />
                  ))}
                </ol>
                <div ref={timelineEndRef} />
              </div>
            )}
          </section>
        </>
      )}

      {/* Pinned Command Composer */}
      <footer className="shrink-0 border-t border-edge bg-surface/60 px-5 py-3">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submitMessage();
          }}
          className="mx-auto max-w-3xl space-y-2"
        >
          <label htmlFor="mission-composer" className="sr-only">
            Message to save to this mission timeline
          </label>
          <div className="panel-recessed flex items-end gap-2 rounded-md p-2 focus-within:border-electric">
            <textarea
              id="mission-composer"
              rows={2}
              value={draft}
              disabled={mission === null || sending}
              onKeyDown={handleComposerKeyDown}
              onChange={(event) => {
                if (!mission) return;
                const missionId = mission.id;
                const nextValue = event.target.value;
                setDraftsByMission((prev) => ({ ...prev, [missionId]: nextValue }));
                if (sendErrorByMission[missionId]) {
                  setSendErrorByMission((prev) => ({ ...prev, [missionId]: null }));
                }
              }}
              placeholder={
                mission === null
                  ? 'Select a mission to record a note…'
                  : 'Write a mission note or command… (Enter to save, Shift+Enter for new line)'
              }
              className="min-h-[2.75rem] max-h-36 flex-1 resize-y bg-transparent px-1.5 py-1 text-sm leading-relaxed text-slate-100 placeholder:text-slate-400/75 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!canSend}
              className="btn-tactile-primary inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded px-3 text-xs font-semibold"
              aria-label="Save message to mission timeline"
            >
              <SendIcon width={13} height={13} />
              <span>{sending ? 'Saving…' : 'Save'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-slate-400">
            <span>Saved to timeline. No agent acts on messages yet.</span>
            <span
              className={`shrink-0 font-mono tabular-nums ${
                overLimit ? 'font-semibold text-rose-300' : 'text-slate-400'
              }`}
            >
              {charCount > 0 ? `${charCount.toLocaleString()}/${MISSION_MESSAGE_MAX_LENGTH.toLocaleString()}` : 'Enter saves · Shift+Enter newline'}
            </span>
          </div>

          {sendError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded border border-rose-500/40 bg-rose-950/35 px-3 py-1.5 text-xs text-rose-200"
            >
              <AlertIcon width={13} height={13} className="mt-0.5 shrink-0 text-rose-300" />
              <span>{sendError}</span>
            </div>
          )}
        </form>
      </footer>
    </main>
  );
}
