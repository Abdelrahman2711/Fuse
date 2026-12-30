import { settings, labels, why } from '../../../../demoQuestions.ts';
import { Reply, Milestone, useFollow } from '../Chat.tsx';
import {
  type FusePersonaConfig,
  MISSION_MESSAGE_MAX_LENGTH,
  type MentorSession,
  isReadyToLock,
  specProgress,
  SPEC_CHECKPOINTS,
  checkpointNumber,
} from '@fuse/shared';
import { ArrowUp, Check, Square } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useState, useId, useRef } from 'react';
import { ErrorNote } from '../ErrorNote.tsx';
import { Markdown } from '../Markdown.tsx';
import { Writing } from '../personas/Writing.tsx';
import { ProgressRail } from './ProgressRail.tsx';
import { SpecDrawer } from './SpecDrawer.tsx';

interface MentorConversationProps {
  demo: boolean;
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
  demo,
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
  const [editing, setEditing] = useState<string | null>(null);
  const topic = session.spec.currentCheckpoint;
  const specDrawerId = useId();
  const drawerRef = useRef<HTMLElement | null>(null);
  const viewSpecButtonRef = useRef<HTMLButtonElement | null>(null);
  const { messages } = session;
  const { scrollerRef, contentRef, button, jump } = useFollow<HTMLDivElement>(session.mission.id + ':' + readOnlyStage);
  const progress = specProgress(session.spec);
  const last = messages.at(-1);
  const canSuggest = !editing && !blocked && !busy && !readOnlyStage && !draft.trim() && !error;
  function suggest(value: string) {
    if (!canSuggest) return;
    jump();
    input.current?.focus();
    onSend(value);
  }

  const readyToLock = isReadyToLock(session.spec);
  const draftLength = draft.trim().length;
  const overDraftLimit = draftLength > MISSION_MESSAGE_MAX_LENGTH;
  const canSend = !editing && !blocked && !busy && draftLength > 0 && !overDraftLimit;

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
                        ' decisions settled. Select View plan to review them.'
                      }
                    />
                  )}
                </Reply>
              ),
            )
          )}
          {!readOnlyStage && !busy && (
            <section aria-label="Planning decisions" className="card space-y-2 p-4">
              <h3 className="font-medium">Checkpoint {checkpointNumber(session.spec.currentCheckpoint)} of {SPEC_CHECKPOINTS.length}
                {' · '}{readyToLock ? 'Review your plan' : labels[topic]}
              </h3>
              {topic !== 'review' && (
                <details key={topic} className="text-sm">
                  <summary className="cursor-pointer text-dim">Why does this matter?</summary>
                  <p className="py-2">{why[topic]}</p>
                  {demo && <div className="space-y-2">
                    <p>Pick an example to edit before you send it.</p>
                    <div className="flex flex-wrap gap-2">
                      {settings(topic, session.spec.idea).slice(1).map(option => (
                        <button key={option} type="button" className="chat-chip" disabled={!canSuggest || !!draft}
                          onClick={() => { onChangeDraft(option); input.current?.focus(); }}>Try {option}</button>
                      ))}
                    </div>
                  </div>}
                </details>
              )}
              {progress.completedCheckpoints.length > 0 && (
                <details key={String(readyToLock)} open={readyToLock} onToggle={event => { if (!event.currentTarget.open) setEditing(null); }}>
                  <summary className="cursor-pointer text-sm text-dim">Your decisions ({progress.completedCheckpoints.length})</summary>
                  {SPEC_CHECKPOINTS.map(({ id }, i) => {
                    const state = session.spec.checkpoints[id];
                    if (state.completedAt === null) return null;
                    return (
                      <div key={id} className="mt-3 border-t border-line pt-2">
                        <p className="text-sm text-dim"><Check size={14} className="inline text-accent" /> {i + 1}. {labels[id]}</p>
                        {state.decisions.map((value, j) => (
                          editing === id + j ? (
                            <form key={j} className="flex flex-wrap gap-2 py-2" onSubmit={event => {
                              event.preventDefault();
                              const next = String(new FormData(event.currentTarget).get('answer')).trim();
                              if (!next || draft || busy) return;
                              setEditing(null);
                              if (next !== value) onSend('Update decision ' + (i + 1) + '.' + (j + 1) + ': ' + next);
                            }}>
                              <input autoFocus name="answer" aria-label="Change answer" required maxLength={500}
                                defaultValue={value} onFocus={e => e.target.select()}
                                className="min-w-0 flex-1 rounded-lg border border-line px-3" />
                              <button className="btn h-9" disabled={!!draft}>Save change</button>
                              <button type="button" className="btn h-9" onClick={() => setEditing(null)}>Cancel</button>
                            </form>
                          ) : (
                            <div key={j} className="flex items-center justify-between gap-3">
                              <span className="min-w-0 break-words">{value}</span>
                              <button className="btn h-8" type="button" aria-label={'Edit decision ' + (i + 1) + '.' + (j + 1)}
                                disabled={!!draft || !!retry || blocked || !!editing}
                                onClick={() => setEditing(id + j)}>Change</button>
                            </div>
                          )
                        ))}
                      </div>
                    );
                  })}
                </details>
              )}
              {readyToLock && <p className="text-sm text-dim">11. Check your answers, then approve the plan below.</p>}
            </section>
          )}
          {pendingText !== null && (
            <>
              <UserMessage text={pendingText.replace(/^Update decision \d+\.\d+: /, 'My new answer is ')} />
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
                Review plan
              </button>
            </div>
          )}
          {readyToLock && last?.id !== refining && (
            <div className="chat-decision mx-auto flex w-full max-w-[740px] flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3 shadow-specular">
              <p className="min-w-0 flex-1 text-sm text-dim">After you approve, you can read this plan but can’t edit it.</p>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => {
                  setRefining(last?.id ?? null);
                  document.getElementById('mentor-reply')?.focus();
                }}
              >
                Keep chatting
              </button>
              <button type="button" disabled={busy || !!editing || draftLength > 0} onClick={onLock} className="btn btn-primary">
                Approve plan and continue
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
              readOnly={!!editing}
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
                    className="btn btn-primary size-8 px-0"
                  >
                    <span className="sr-only">Send</span>
                    <ArrowUp />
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
