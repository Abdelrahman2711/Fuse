import { type FusePersonaConfig, MISSION_MESSAGE_MAX_LENGTH, type MentorSession, isReadyToLock } from '@fuse/shared';
import { ArrowUp } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef } from 'react';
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
  onSend: () => void;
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
      <p className="max-w-[85%] rounded-xl border border-line bg-raised px-4 py-2.5 text-base whitespace-pre-wrap [overflow-wrap:anywhere] text-ink">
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
  onSend,
  pendingText,
  busy,
  onCancel,
  onLock,
  error,
}: MentorConversationProps) {
  const specDrawerId = useId();
  const drawerRef = useRef<HTMLElement | null>(null);
  const viewSpecButtonRef = useRef<HTMLButtonElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const atEndRef = useRef(true);

  const { messages } = session;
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
      <ProgressRail
        spec={session.spec}
        persona={persona}
        working={pendingText !== null}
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
          {readOnlyStage === 'spec' ? (
            <Markdown text={session.markdown} />
          ) : (
            messages.map(({ id, role, text }) =>
              role === 'user' ? <UserMessage key={id} text={text} /> : <Markdown key={id} text={text} />,
            )
          )}
          {pendingText !== null && (
            <>
              <UserMessage text={pendingText} />
              <Writing name={persona.customName} onStop={onCancel} />
            </>
          )}
        </div>
      </div>

      {readOnlyStage === null && (
        <footer className="shrink-0 space-y-3 px-4 pt-2 pb-5">
          {error && (
            <div className="mx-auto w-full max-w-[780px]">
              <ErrorNote message={error} onRetry={canSend ? submitMessage : undefined} />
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
                Lock Spec &amp; Continue to Build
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
              Message {persona.customName}
            </label>
            <textarea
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
                  <span
                    role="status"
                    className={`font-mono tabular-nums ${overDraftLimit ? 'text-ink' : ''}`}
                  >
                    {draftLength.toLocaleString('en-US')} /{' '}
                    {MISSION_MESSAGE_MAX_LENGTH.toLocaleString('en-US')}
                  </span>
                ) : (
                  <span>{persona.customName} answers. Nothing is built yet</span>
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
