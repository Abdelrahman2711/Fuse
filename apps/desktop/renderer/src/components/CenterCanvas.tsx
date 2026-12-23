import {
  MISSION_MESSAGE_MAX_LENGTH,
  type MissionEvent,
  type MissionSession,
} from '@fuse/shared';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  MISSION_STATUS_LABELS,
  STAGE_LABELS,
  formatEventTimestamp,
  formatIpcError,
} from '../lib/format.ts';
import { AlertIcon } from './Icons.tsx';

interface CenterCanvasProps {
  mission: MissionSession | null;
  recentMission: MissionSession | null;
  prioritizeAddWorkspace: boolean;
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

function TimelineRow({ event }: { event: MissionEvent }) {
  const timeText = formatEventTimestamp(event.createdAt);
  const typeLabel =
    event.kind === 'created'
      ? 'CREATED'
      : event.kind === 'stage-changed'
        ? 'STAGE'
        : 'NOTE';

  return (
    <li className="grid min-h-[28px] grid-cols-1 items-baseline gap-x-3 gap-y-0.5 border-b border-edge px-4 py-[4px] sm:grid-cols-[5.25rem_3.75rem_minmax(0,1fr)]">
      <time
        dateTime={new Date(event.createdAt).toISOString()}
        className="font-mono text-[11px] leading-[19px] whitespace-nowrap text-slate-400 tabular-nums"
      >
        {timeText}
      </time>
      <span className="font-mono text-[11px] leading-[19px] font-medium tracking-[0.04em] text-slate-300 uppercase">
        {typeLabel}
      </span>
      <div className="min-w-0 leading-[19px]">
        {event.kind === 'created' ? (
          <span className="text-xs leading-[19px] text-slate-300">Initialized in Plan</span>
        ) : event.kind === 'stage-changed' ? (
          <span className="font-mono text-xs leading-[19px] text-slate-100">
            {STAGE_LABELS[event.from]} → {STAGE_LABELS[event.to]}
          </span>
        ) : (
          <p className="text-xs leading-[19px] break-words whitespace-pre-wrap text-slate-100">
            {event.text}
          </p>
        )}
      </div>
    </li>
  );
}

export function CenterCanvas({
  mission,
  recentMission,
  prioritizeAddWorkspace,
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

  const addWorkspaceAction = {
    id: 'add-workspace',
    label: addingWorkspace ? 'Opening folder picker' : 'Add workspace',
    meta: null,
    onClick: onAddWorkspace,
    disabled: addingWorkspace,
  };

  const actions = [
    ...(prioritizeAddWorkspace ? [addWorkspaceAction] : []),
    ...(recentMission
      ? [
          {
            id: 'resume-latest',
            label: 'Resume latest mission',
            meta: `${recentMission.title} · ${STAGE_LABELS[recentMission.stage]}`,
            onClick: () => onSelectMission(recentMission.id),
            disabled: false,
          },
        ]
      : []),
    {
      id: 'new-feature',
      label: 'New mission: feature',
      meta: null,
      onClick: () => onQuickLaunchMission('Plan feature: '),
      disabled: false,
    },
    {
      id: 'new-bug',
      label: 'New mission: bug',
      meta: null,
      onClick: () => onQuickLaunchMission('Fix bug: '),
      disabled: false,
    },
    {
      id: 'new-refactor',
      label: 'New mission: refactor',
      meta: null,
      onClick: () => onQuickLaunchMission('Refactor: '),
      disabled: false,
    },
    ...(!prioritizeAddWorkspace ? [addWorkspaceAction] : []),
  ];

  const charCount = draft.length;
  const overLimit = draft.trim().length > MISSION_MESSAGE_MAX_LENGTH;
  const canSend = mission !== null && !sending && draft.trim().length > 0 && !overLimit;

  return (
    <main
      aria-label="Command and execution"
      className="flex min-h-0 min-w-0 flex-col bg-chassis max-[959px]:min-h-[28rem]"
    >
      {mission === null ? (
        <div className="zone-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
          <header className="shrink-0 border-b border-edge px-4 py-3">
            <h1 className="font-mono text-base font-semibold tracking-[0.04em] text-slate-100 uppercase">
              No active mission
            </h1>
          </header>

          <section aria-label="Actions" className="shrink-0">
            <ul>
              {actions.map((action) => (
                <li key={action.id} className="border-b border-edge">
                  <button
                    type="button"
                    disabled={action.disabled}
                    onClick={action.onClick}
                    className="flex h-10 w-full cursor-pointer items-center justify-between gap-4 px-4 text-left transition-colors duration-100 hover:bg-surface active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <span className="shrink-0 text-sm text-slate-100">{action.label}</span>
                    {action.meta !== null && (
                      <span
                        className="min-w-0 truncate font-mono text-[11px] text-slate-400 tabular-nums"
                        title={action.meta}
                      >
                        {action.meta}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : (
        <>
          {/* Mission Header — stage is shown in the title bar switch, not repeated here. */}
          <header className="shrink-0 border-b border-edge bg-chassis px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <h1 className="min-w-0 flex-1 text-base font-semibold leading-snug break-words text-slate-100">
                {mission.title}
              </h1>
              {mission.status === 'failed' ? (
                <span className="inline-flex shrink-0 items-baseline gap-1 font-mono text-[11px] leading-none font-medium tracking-[0.04em] text-slate-100 uppercase">
                  <AlertIcon width={11} height={11} className="relative top-[1.5px] shrink-0" />
                  {MISSION_STATUS_LABELS[mission.status]}
                </span>
              ) : (
                mission.status !== 'active' && (
                  <span className="shrink-0 font-mono text-[11px] leading-none font-medium tracking-[0.04em] text-slate-300 uppercase">
                    {MISSION_STATUS_LABELS[mission.status]}
                  </span>
                )
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-4 gap-y-0.5 font-mono text-[11px] text-slate-400">
              <span className="min-w-0 break-all" title={mission.workspacePath}>
                {mission.workspacePath}
              </span>
              {mission.worktreePath && (
                <span className="min-w-0 break-all" title={mission.worktreePath}>
                  worktree: {mission.worktreePath}
                </span>
              )}
            </div>
          </header>

          {/* Execution Timeline Log */}
          <section
            aria-label="Mission execution timeline"
            className="zone-scroll min-h-0 flex-1 overflow-y-auto"
          >
            {eventsLoading ? (
              <div
                role="status"
                aria-live="polite"
                className="min-h-[8rem] px-4 py-3 text-xs text-slate-400"
              >
                Loading
              </div>
            ) : eventsError ? (
              <div role="alert" className="space-y-2 border-b border-edge px-4 py-3 text-xs text-slate-100">
                <p className="flex items-start gap-1.5 font-medium">
                  <AlertIcon width={14} height={14} className="mt-0.5 shrink-0" />
                  <span>Could not load timeline</span>
                </p>
                <p className="text-slate-300">{eventsError}</p>
                <button
                  type="button"
                  onClick={onRetryEvents}
                  className="control inline-flex h-7 cursor-pointer items-center rounded px-2.5 text-xs font-medium text-slate-100"
                >
                  Retry
                </button>
              </div>
            ) : events.length === 0 ? (
              <p className="px-4 py-3 text-xs text-slate-400">No events recorded.</p>
            ) : (
              <div>
                <ol>
                  {events.map((event) => (
                    <TimelineRow key={event.id} event={event} />
                  ))}
                </ol>
                <div ref={timelineEndRef} />
              </div>
            )}
          </section>
        </>
      )}

      {/* Docked Full-Width Composer */}
      <footer className="shrink-0 border-t border-edge bg-surface px-4 py-2.5">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submitMessage();
          }}
          className="space-y-1.5"
        >
          <label htmlFor="mission-composer" className="sr-only">
            Note to save to this mission timeline
          </label>
          <div className="flex items-end gap-2">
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
                mission === null ? 'Select a mission to record a note' : 'Record a note'
              }
              className="well min-h-[2.75rem] max-h-36 flex-1 resize-y rounded px-2.5 py-1.5 text-sm leading-relaxed text-slate-100 placeholder:text-slate-400 disabled:cursor-not-allowed disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!canSend}
              className="control-primary inline-flex h-8 shrink-0 cursor-pointer items-center rounded px-3 text-xs font-medium"
              aria-label="Save note to mission timeline"
            >
              {sending ? 'Saving' : 'Save'}
            </button>
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[11px] leading-none text-slate-400">
            <span>Saved locally. No agent reads notes yet.</span>
            <span
              className={`shrink-0 font-mono tabular-nums ${
                overLimit ? 'font-medium text-slate-100' : 'text-slate-400'
              }`}
            >
              {charCount > 0
                ? `${charCount.toLocaleString()}/${MISSION_MESSAGE_MAX_LENGTH.toLocaleString()}`
                : 'Enter saves · Shift+Enter newline'}
            </span>
          </div>

          {sendError && (
            <div role="alert" className="flex items-start gap-1.5 pt-0.5 text-xs text-slate-100">
              <AlertIcon width={13} height={13} className="mt-0.5 shrink-0" />
              <span>{sendError}</span>
            </div>
          )}
        </form>
      </footer>
    </main>
  );
}
