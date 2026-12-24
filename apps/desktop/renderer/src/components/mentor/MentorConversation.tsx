import {
  type BuildEngineType,
  MISSION_MESSAGE_MAX_LENGTH,
  type MentorSession,
  SPEC_CHECKPOINTS,
  type SpecCheckpointId,
  isReadyToLock,
} from '@fuse/shared';
import { ArrowUp } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { MentorEngineOption } from '../../lib/engines.ts';
import { ErrorNote } from '../ErrorNote.tsx';
import { Markdown } from '../Markdown.tsx';
import { EngineMenu } from './EngineMenu.tsx';
import { ProgressRail } from './ProgressRail.tsx';
import { SpecDrawer } from './SpecDrawer.tsx';

interface MentorConversationProps {
  session: MentorSession;
  /** A finished stage to read on its own. Null for the whole conversation, which then goes on. */
  readOnlyStage: 'plan' | 'spec' | null;
  draft: string;
  onChangeDraft: (draft: string) => void;
  /** Sends the draft. */
  onSend: () => void;
  /** The message that is waiting for the mentor's reply, or null */
  pendingText: string | null;
  /** True while a reply is written, an engine is linked, or the spec is locked */
  busy: boolean;
  onCancel: () => void;
  engineOptions: MentorEngineOption[];
  /** Null goes back to guided questions */
  onChooseEngine: (engine: BuildEngineType | null) => void;
  onLock: () => void;
  error: string | null;
}

const checkpointOf = (id: SpecCheckpointId) => SPEC_CHECKPOINTS.find((checkpoint) => checkpoint.id === id);

function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((prev) => prev + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="font-mono tabular-nums">{seconds} s</span>;
}

/** The mentor and the user agree on the spec, one checkpoint at a time, until the user locks it. */
export function MentorConversation({
  session,
  readOnlyStage,
  draft,
  onChangeDraft,
  onSend,
  pendingText,
  busy,
  onCancel,
  engineOptions,
  onChooseEngine,
  onLock,
  error,
}: MentorConversationProps) {
  const specDrawerId = useId();
  const drawerRef = useRef<HTMLElement | null>(null);
  const viewSpecButtonRef = useRef<HTMLButtonElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const atEndRef = useRef(true);

  const messages = readOnlyStage
    ? session.messages.filter(({ checkpointId }) => checkpointOf(checkpointId)?.stage === readOnlyStage)
    : session.messages;
  const missionId = session.mission.id;
  const messageCount = messages.length;

  useLayoutEffect(() => {
    atEndRef.current = true;
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [missionId, readOnlyStage]);

  useLayoutEffect(() => {
    if (!atEndRef.current) return;
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [missionId, messageCount, pendingText]);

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

  const readyToLock = isReadyToLock(session.spec);
  const draftLength = draft.trim().length;
  const overDraftLimit = draftLength > MISSION_MESSAGE_MAX_LENGTH;
  const canSend = !busy && draftLength > 0 && !overDraftLimit;

  function submitMessage() {
    if (!canSend) return;
    atEndRef.current = true;
    onSend();
  }

  function handleDraftKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submitMessage();
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ProgressRail spec={session.spec} specDrawerId={specDrawerId} viewSpecButtonRef={viewSpecButtonRef} />

      <div
        ref={scrollerRef}
        onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
          atEndRef.current = scrollHeight - scrollTop - clientHeight < 48;
        }}
        className="zone-scroll edge-fade min-h-0 flex-1 px-4"
      >
        <div ref={contentRef} className="mx-auto w-full max-w-[780px] space-y-5 py-6">
          {messages.map((message, index) => {
            const previous = index > 0 ? (messages[index - 1] ?? null) : null;
            const changedCheckpoint =
              previous !== null && previous.checkpointId !== message.checkpointId;

            return (
              <div key={message.id} className="space-y-4">
                {changedCheckpoint && (
                  <div className="flex items-center gap-3 py-1 text-xs text-dim">
                    <span aria-hidden="true" className="h-px flex-1 bg-line" />
                    <span className="max-w-full truncate">
                      {checkpointOf(message.checkpointId)?.title}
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
                        The linked engine could not answer, so this is a guided question. {message.fallbackReason}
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

      {readOnlyStage === null && (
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
                disabled={busy}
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
              submitMessage();
            }}
            className="dock mx-auto w-full max-w-[780px]"
          >
            <label htmlFor="mentor-reply" className="sr-only">
              Message for the mentor
            </label>
            <textarea
              id="mentor-reply"
              rows={1}
              autoFocus
              value={draft}
              onKeyDown={handleDraftKeyDown}
              onChange={(event) => onChangeDraft(event.target.value)}
              placeholder={readyToLock ? 'Ask for a correction before the lock' : 'Answer the mentor'}
              className="block field-sizing-content max-h-48 min-h-14 w-full resize-none px-4 pt-3.5 pb-2 text-base placeholder:text-mute"
            />
            <div className="flex items-center gap-2 p-2">
              <EngineMenu
                currentEngine={session.engine}
                options={engineOptions}
                disabled={busy}
                primaryLocked={readyToLock}
                onChooseEngine={onChooseEngine}
              />
              <span className="ml-auto flex shrink-0 items-center gap-3 text-xs text-dim">
                {draftLength > MISSION_MESSAGE_MAX_LENGTH * 0.8 ? (
                  <span
                    role="status"
                    className={`font-mono tabular-nums ${overDraftLimit ? 'text-ink' : ''}`}
                  >
                    {draftLength.toLocaleString('en-US')} /{' '}
                    {MISSION_MESSAGE_MAX_LENGTH.toLocaleString('en-US')}
                  </span>
                ) : (
                  <span>
                    {session.engine
                      ? `Runs ${engineOptions.find(({ engine }) => engine === session.engine)?.name ?? 'the linked engine'}`
                      : 'Asks the next question. No agent runs'}
                  </span>
                )}
                <button
                  type="submit"
                  disabled={!canSend}
                  title="Enter to send, Shift+Enter for a new line"
                  className={readyToLock ? 'btn text-sm' : 'btn btn-primary text-sm'}
                >
                  Send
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
