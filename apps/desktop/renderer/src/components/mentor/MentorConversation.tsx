import {
  type BuildEngineType,
  MISSION_MESSAGE_MAX_LENGTH,
  type MentorSession,
  type MentorSource,
  SPEC_CHECKPOINTS,
  type SpecCheckpointId,
  isReadyToLock,
} from '@fuse/shared';
import { ArrowRight, ArrowUp, Lock } from 'lucide-react';
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { ErrorNote } from '../ErrorNote.tsx';
import { FuseLogo } from '../FuseLogo.tsx';
import { Markdown } from '../Markdown.tsx';
import { EngineMenu } from './EngineMenu.tsx';
import { ProgressRail } from './ProgressRail.tsx';
import { SpecDrawer } from './SpecDrawer.tsx';

export interface MentorEngineOption {
  engine: BuildEngineType;
  /** For example "Claude Code" */
  name: string;
  /** Why it cannot be linked now, for example "Not installed", or null when it can */
  blocker: string | null;
  /** What linking does, one line, shown before the user allows it */
  consent: string;
}

export interface MentorConversationProps {
  /** Null shows the opening screen */
  session: MentorSession | null;
  /** The idea in progress on the opening screen. The parent keeps it. */
  idea: string;
  onChangeIdea: (idea: string) => void;
  /** Controls left of the submit button on the opening screen, such as the folder picker */
  openingControls: ReactNode;
  onStart: () => void;
  /** Resolves to true once the message is on its way, so the draft can go. On false the draft stays. */
  onSend: (text: string) => Promise<boolean>;
  /** The message that is waiting for the mentor's reply, or null */
  pendingText: string | null;
  /** True while the mission is created, a reply is written, or the spec is locked */
  busy: boolean;
  onCancel: () => void;
  engineOptions: MentorEngineOption[];
  /** Null goes back to guided questions */
  onChooseEngine: (engine: BuildEngineType | null) => void;
  onLock: () => void;
  error: string | null;
}

const ENGINE_FALLBACK_NAMES: Record<BuildEngineType, string> = {
  mcp: 'Your agent',
  opencode: 'OpenCode',
  'local-brain': 'Local Brain',
  'managed-api': 'Fuse Managed API',
};

function checkpointTitle(id: SpecCheckpointId): string {
  return SPEC_CHECKPOINTS.find((checkpoint) => checkpoint.id === id)?.title ?? id;
}

function fallbackEngineName(
  source: MentorSource | null,
  sessionEngine: BuildEngineType | null,
  options: MentorEngineOption[],
): string {
  const engine = source && source !== 'guided' ? source : sessionEngine;
  if (!engine) return 'The linked engine';
  const match = options.find((option) => option.engine === engine);
  if (match) return match.name;
  return ENGINE_FALLBACK_NAMES[engine];
}

function formatLockDate(epochMs: number): string {
  return new Date(epochMs).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((prev) => prev + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="font-mono tabular-nums">{seconds} s</span>;
}

export function MentorConversation({
  session,
  idea,
  onChangeIdea,
  openingControls,
  onStart,
  onSend,
  pendingText,
  busy,
  onCancel,
  engineOptions,
  onChooseEngine,
  onLock,
  error,
}: MentorConversationProps): ReactNode {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const specDrawerId = useId();
  const drawerRef = useRef<HTMLElement | null>(null);
  const viewSpecButtonRef = useRef<HTMLButtonElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const atEndRef = useRef(true);

  const missionId = session?.mission.id ?? null;
  const messageCount = session?.messages.length ?? 0;

  useLayoutEffect(() => {
    if (missionId === null) return;
    atEndRef.current = true;
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [missionId]);

  useLayoutEffect(() => {
    if (missionId === null || !atEndRef.current) return;
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [missionId, messageCount, pendingText]);

  useEffect(() => {
    if (missionId === null) return;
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

  if (session === null) {
    const trimmedLength = idea.trim().length;
    const overLimit = trimmedLength > MISSION_MESSAGE_MAX_LENGTH;
    const canStart = trimmedLength > 0 && !overLimit && !busy;

    function handleStartKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
      if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (canStart) onStart();
    }

    return (
      <div className="mx-auto w-full max-w-[640px]">
        <div className="flex flex-col items-center text-center">
          <FuseLogo size={72} />
          <h1 className="mt-4 text-display font-bold">What is your idea?</h1>
        </div>
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            if (canStart) onStart();
          }}
          className="dock mt-8"
        >
          <label htmlFor="mentor-idea" className="sr-only">
            Your idea
          </label>
          <textarea
            id="mentor-idea"
            autoFocus
            rows={3}
            value={idea}
            disabled={busy}
            onChange={(event) => onChangeIdea(event.target.value)}
            onKeyDown={handleStartKeyDown}
            placeholder="Describe what you want to build or change"
            className="block field-sizing-content max-h-72 min-h-28 w-full resize-none px-5 pt-4.5 pb-2 text-base placeholder:text-mute"
          />
          <div className="flex flex-wrap items-center gap-2 p-2.5">
            <div className="flex min-w-0 flex-wrap items-center gap-2">{openingControls}</div>
            <button
              type="submit"
              disabled={!canStart}
              title="Enter to continue, Shift+Enter for a new line"
              className="btn btn-primary ml-auto"
            >
              Continue
              <ArrowRight size={14} />
            </button>
          </div>
        </form>
        {overLimit && (
          <ErrorNote
            message={`An idea can have ${MISSION_MESSAGE_MAX_LENGTH.toLocaleString('en-US')} characters. This one has ${trimmedLength.toLocaleString('en-US')}.`}
            className="mt-4"
          />
        )}
        {error && <ErrorNote message={error} className="mt-4" />}
      </div>
    );
  }

  const locked = session.spec.lockedAt !== null;
  const readyToLock = isReadyToLock(session.spec);
  const trimmedDraft = draft.trim();
  const draftLength = trimmedDraft.length;
  const overDraftLimit = draftLength > MISSION_MESSAGE_MAX_LENGTH;
  const canSend = !busy && !sending && pendingText === null && draftLength > 0 && !overDraftLimit;

  async function submitMessage() {
    if (!canSend) return;
    const text = trimmedDraft;
    atEndRef.current = true;
    setSending(true);
    let sent = false;
    try {
      sent = await onSend(text);
    } finally {
      setSending(false);
    }
    if (sent) {
      setDraft((prev) => (prev.trim() === text ? '' : prev));
    }
  }

  function handleDraftKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void submitMessage();
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ProgressRail
        spec={session.spec}
        specDrawerId={specDrawerId}
        viewSpecButtonRef={viewSpecButtonRef}
      />

      <div
        ref={scrollerRef}
        onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
          atEndRef.current = scrollHeight - scrollTop - clientHeight < 48;
        }}
        className="zone-scroll edge-fade min-h-0 flex-1 px-4"
      >
        <div ref={contentRef} className="mx-auto w-full max-w-[780px] space-y-5 py-6">
          {session.messages.map((message, index) => {
            const previous = index > 0 ? (session.messages[index - 1] ?? null) : null;
            const changedCheckpoint =
              previous !== null && previous.checkpointId !== message.checkpointId;

            return (
              <div key={message.id} className="space-y-4">
                {changedCheckpoint && (
                  <div className="flex items-center gap-3 py-1 text-xs text-dim">
                    <span aria-hidden="true" className="h-px flex-1 bg-line" />
                    <span className="max-w-full truncate">
                      {checkpointTitle(message.checkpointId)}
                    </span>
                    <span aria-hidden="true" className="h-px flex-1 bg-line" />
                  </div>
                )}

                {message.role === 'user' ? (
                  <div className="flex justify-end">
                    <p className="max-w-[85%] rounded-xl border border-line bg-raised px-4 py-2.5 text-base whitespace-pre-wrap [overflow-wrap:anywhere] text-ink">
                      {message.text}
                    </p>
                  </div>
                ) : (
                  <div className="min-w-0">
                    <Markdown text={message.text} />
                    {message.fallbackReason !== null && (
                      <p className="mt-2 break-words text-xs text-dim">
                        {fallbackEngineName(message.source, session.engine, engineOptions)} could
                        not answer, so this is a guided question. {message.fallbackReason}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {pendingText !== null && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <p className="max-w-[85%] rounded-xl border border-line bg-raised px-4 py-2.5 text-base whitespace-pre-wrap [overflow-wrap:anywhere] text-ink">
                  {pendingText}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs text-dim">
                <span role="status">The mentor is thinking</span>
                <Elapsed />
                <button type="button" onClick={onCancel} className="btn h-7 px-2.5 text-xs">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {locked ? (
        <footer className="shrink-0 border-t border-line px-4 py-4">
          <div className="mx-auto flex w-full max-w-[780px] items-center gap-2 text-xs text-dim">
            <Lock size={14} className="shrink-0" />
            <span>Spec locked</span>
            {session.spec.lockedAt !== null && (
              <span className="font-mono tabular-nums">
                {formatLockDate(session.spec.lockedAt)}
              </span>
            )}
          </div>
        </footer>
      ) : (
        <footer className="shrink-0 space-y-3 px-4 pt-2 pb-5">
          {error && (
            <div className="mx-auto w-full max-w-[780px]">
              <ErrorNote message={error} />
            </div>
          )}

          {readyToLock && (
            <div className="mx-auto flex w-full max-w-[780px] flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3 shadow-specular">
              <p className="min-w-0 flex-1 text-sm text-dim">
                The blueprint is complete. Nothing can change it after the lock
              </p>
              <button
                type="button"
                disabled={busy || pendingText !== null}
                onClick={onLock}
                className="btn btn-primary"
              >
                Lock Spec &amp; Choose Build Engine →
              </button>
            </div>
          )}

          <form
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              void submitMessage();
            }}
            className="dock mx-auto w-full max-w-[780px]"
          >
            <label htmlFor="mentor-reply" className="sr-only">
              Message for the mentor
            </label>
            <textarea
              id="mentor-reply"
              rows={1}
              value={draft}
              readOnly={sending}
              onKeyDown={handleDraftKeyDown}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={
                readyToLock
                  ? 'Request a correction before locking...'
                  : 'Answer the mentor...'
              }
              className="block field-sizing-content max-h-48 min-h-14 w-full resize-none px-4 pt-3.5 pb-2 text-base placeholder:text-mute"
            />
            <div className="flex items-center gap-2 p-2">
              <EngineMenu
                currentEngine={session.engine}
                options={engineOptions}
                disabled={busy || pendingText !== null}
                primaryLocked={readyToLock}
                onChooseEngine={onChooseEngine}
              />
              <span className="ml-auto flex shrink-0 items-center gap-3 text-xs text-dim">
                {draftLength > MISSION_MESSAGE_MAX_LENGTH * 0.8 && (
                  <span
                    role="status"
                    className={`font-mono tabular-nums ${overDraftLimit ? 'text-ink' : ''}`}
                  >
                    {draftLength.toLocaleString('en-US')} /{' '}
                    {MISSION_MESSAGE_MAX_LENGTH.toLocaleString('en-US')}
                  </span>
                )}
                <button
                  type="submit"
                  disabled={!canSend}
                  title="Enter to send, Shift+Enter for a new line"
                  className={readyToLock ? 'btn text-sm' : 'btn btn-primary text-sm'}
                >
                  {sending ? 'Sending' : 'Send'}
                  <ArrowUp size={14} />
                </button>
              </span>
            </div>
          </form>
        </footer>
      )}

      <SpecDrawer
        id={specDrawerId}
        drawerRef={drawerRef}
        triggerRef={viewSpecButtonRef}
        markdown={session.markdown}
      />
    </div>
  );
}
