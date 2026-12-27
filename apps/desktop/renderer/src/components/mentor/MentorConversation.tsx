import { Reply, Milestone, useFollow } from '../Chat.tsx';
import {
  type FusePersonaConfig,
  MISSION_MESSAGE_MAX_LENGTH,
  type MentorSession,
  isReadyToLock,
  specProgress,
} from '@fuse/shared';
import { ArrowUp, Square } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useState, useId, useRef } from 'react';
import { ErrorNote } from '../ErrorNote.tsx';
import { Markdown } from '../Markdown.tsx';
import { Writing } from '../personas/Writing.tsx';
import { ProgressRail } from './ProgressRail.tsx';
import { SpecDrawer } from './SpecDrawer.tsx';

interface MentorConversationProps {
  session: MentorSession;
  persona: FusePersonaConfig;
  /** Reads the finished conversation, or the finished spec. Null while the conversation goes on. */
  readOnlyStage: 'plan' | 'spec' | null;
  draft: string;
  onChangeDraft: (draft: string) => void;
  /** Sends the draft. */
  onSend: (reply?: string) => void;
  retry?: () => void;
  blocked: boolean;
  dismiss: () => void;
  failedText?: string;
  /** The message that waits for a reply, or null. */
  pendingText: string | null;
  /** True while a reply is written, and while the spec is being locked. */
  busy: boolean;
  onCancel: () => void;
  onLock: () => void;
  error: string | null;
}

function UserMessage({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="chat-user max-w-[85%] px-4 py-2.5 text-base whitespace-pre-wrap [overflow-wrap:anywhere] text-ink">
        {text}
      </p>
    </div>
  );
}

/** An open conversation. What it settles goes into the spec, until the user locks it. */
export function MentorConversation({
  session,
  persona,
  readOnlyStage,
  draft,
  onChangeDraft,
  onSend, retry, blocked, dismiss, failedText,
  pendingText,
  busy,
  onCancel,
  onLock,
  error,
}: MentorConversationProps) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [refining, setRefining] = useState<number | null>(null);
  const specDrawerId = useId();
  const drawerRef = useRef<HTMLElement | null>(null);
  const viewSpecButtonRef = useRef<HTMLButtonElement | null>(null);
  const { messages } = session;
  const { scrollerRef, contentRef, button, jump } = useFollow<HTMLDivElement>(session.mission.id + ':' + readOnlyStage);
  const progress = specProgress(session.spec);
  const last = messages.at(-1);
  const canSuggest = !blocked && !busy && !readOnlyStage && !draft.trim() && !error;
  function suggest(value: string) {
    if (!canSuggest) return;
    jump();
    input.current?.focus();
    onSend(value);
  }

  const readyToLock = isReadyToLock(session.spec);
  const draftLength = draft.trim().length;
  const overDraftLimit = draftLength > MISSION_MESSAGE_MAX_LENGTH;
  const canSend = !blocked && !busy && draftLength > 0 && !overDraftLimit;

  function submitMessage() {
    if (!canSend) return;
    jump();
    input.current?.focus();
    onSend();
  }

  function handleDraftKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submitMessage();
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ProgressRail
        spec={session.spec}
        persona={persona}
        working={pendingText !== null}
        specDrawerId={specDrawerId}
        viewSpecButtonRef={viewSpecButtonRef}
      />

      <div ref={scrollerRef} className="zone-scroll edge-fade min-h-0 flex-1 px-4">
        <div ref={contentRef} className="mx-auto w-full max-w-[740px] space-y-5 py-6">
          {readOnlyStage === 'spec' ? (
            <Markdown text={session.markdown} />
          ) : (
            messages.map(({ id, role, text, createdAt, quickReplies }) =>
              role === 'user' ? (
                <UserMessage key={id} text={text} />
              ) : (
                <Reply
                  key={id}
                  text={text}
                  quickReplies={quickReplies}
                  persona={persona}
                  animate={!readOnlyStage && !busy && id === last?.id}
                  createdAt={createdAt}
                  onReply={canSuggest && id === last?.id && !readyToLock ? suggest : undefined}
                  retry={
                    canSuggest && id === last?.id
                      ? () => suggest('Give me another answer to my previous message.')
                      : undefined
                  }
                >
                  {!readOnlyStage && !busy && id === last?.id && progress.completedCheckpoints.length > 0 && (
                    <Milestone
                      label="Plan progress"
                      detail={
                        progress.completedCheckpoints.length +
                        ' of ' +
                        progress.totalCheckpoints +
                        ' decisions settled. Open View Spec to review them.'
                      }
                    />
                  )}
                </Reply>
              ),
            )
          )}
          {pendingText !== null && (
            <>
              <UserMessage text={pendingText} />
              <Writing name={persona.customName} onStop={onCancel} />
            </>
          )}
        </div>
        {button}
      </div>

      {readOnlyStage === null && (
        <footer className="shrink-0 space-y-3 px-4 pt-2 pb-5">
          {(error || retry) && (
            <div className="mx-auto w-full max-w-[740px]">
              <ErrorNote message={error ?? 'Message was not sent'} onRetry={retry && (() => {
                input.current?.focus();
                retry();
              })} />
              {blocked && <div className="flex gap-2 text-dim">
                <span className="truncate">{failedText}</span>
                <button className="btn" onClick={dismiss}>Discard failed message</button>
              </div>}
            </div>
          )}

          {readyToLock && last?.id === refining && (
            <div className="mx-auto max-w-[740px]">
              <button className="chat-chip" type="button" onClick={() => setRefining(null)}>
                Review handoff
              </button>
            </div>
          )}
          {readyToLock && last?.id !== refining && (
            <div className="chat-decision mx-auto flex w-full max-w-[740px] flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3 shadow-specular">
              <p className="min-w-0 flex-1 text-sm text-dim">The blueprint is complete. Locking makes it read-only.</p>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => {
                  setRefining(last?.id ?? null);
                  document.getElementById('mentor-reply')?.focus();
                }}
              >
                Keep refining
              </button>
              <button type="button" disabled={busy || draftLength > 0} onClick={onLock} className="btn btn-primary">
                Lock Spec &amp; Hand off to Fuse Agent
              </button>
            </div>
          )}

          <form
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              submitMessage();
            }}
            className="dock mx-auto w-full max-w-[740px]"
          >
            <label htmlFor="mentor-reply" className="sr-only">
              Message {persona.customName}
            </label>
            <textarea
              ref={input}
              id="mentor-reply"
              rows={1}
              autoFocus
              value={draft}
              onKeyDown={handleDraftKeyDown}
              onChange={(event) => onChangeDraft(event.target.value)}
              placeholder={readyToLock ? 'Change something before the lock' : `Message ${persona.customName}`}
              className="block field-sizing-content max-h-48 min-h-14 w-full resize-none px-4 pt-3.5 pb-2 text-base placeholder:text-mute"
            />
            <div className="flex items-center gap-2 p-2">
              <span className="ml-auto flex shrink-0 items-center gap-3 text-xs text-dim">
                {draftLength > MISSION_MESSAGE_MAX_LENGTH * 0.8 ? (
                  <span role="status" className={`font-mono tabular-nums ${overDraftLimit ? 'text-ink' : ''}`}>
                    {draftLength.toLocaleString('en-US')} / {MISSION_MESSAGE_MAX_LENGTH.toLocaleString('en-US')}
                  </span>
                ) : (
                  <span>{persona.customName} answers. Nothing is built yet</span>
                )}
                {pendingText !== null ? (
                  <button type="button" className="btn chat-stop" onClick={onCancel}>
                    <Square size={12} fill="currentColor" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!canSend}
                    title="Enter to send, Shift+Enter for a new line"
                    className="btn btn-primary text-sm"
                  >
                    Send
                    <ArrowUp size={14} />
                  </button>
                )}
              </span>
            </div>
          </form>
        </footer>
      )}

      <SpecDrawer id={specDrawerId} drawerRef={drawerRef} triggerRef={viewSpecButtonRef} markdown={session.markdown} />
    </div>
  );
}
