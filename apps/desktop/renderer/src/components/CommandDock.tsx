import { type FusePersonaConfig, MISSION_MESSAGE_MAX_LENGTH } from '@fuse/shared';
import { ArrowUp, GitBranch, Square } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useId, useRef } from 'react';
import { PersonaBadge } from './personas/PersonaBadge.tsx';

interface CommandDockProps {
  /** Who answers in this stage. Null before a mission is open. */
  persona: FusePersonaConfig | null;
  /** Chooses where the text goes, in the place of the persona. Null when there is no choice. */
  picker: ReactNode;
  /** The branch the mission works on, or null when there is none to show. */
  branch: string | null;
  /** What Send does now, for example "Opens a new mission". */
  hint: string;
  inputId?: string;
  submitLabel: 'Send' | 'Open';
  draft: string;
  onChangeDraft: (text: string) => void;
  /** Gets the draft without the space around it. */
  onSubmit: (text: string) => void;
  /** True while an action on this mission is not finished. */
  busy: boolean;
  /** True while the persona writes or builds. Send becomes Stop. */
  working: boolean;
  stopping: boolean;
  onStop: () => void;
}

export function CommandDock({
  persona,
  picker,
  branch,
  hint,
  inputId,
  submitLabel,
  draft,
  onChangeDraft,
  onSubmit,
  busy,
  working,
  stopping,
  onStop,
}: CommandDockProps) {
  const fallbackId = useId();
  const textId = inputId ?? fallbackId;
  const input = useRef<HTMLTextAreaElement>(null);
  const draftLength = draft.trim().length;
  const canSend = !busy && !working && draftLength > 0 && draftLength <= MISSION_MESSAGE_MAX_LENGTH;

  function submit() {
    if (!canSend) return;
    input.current?.focus();
    onSubmit(draft.trim());
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="dock"
    >
      <label htmlFor={textId} className="sr-only">
        {persona ? `Message ${persona.customName}` : 'First message of a new mission'}
      </label>
      <textarea
        ref={input}
        id={textId}
        rows={1}
        value={draft}
        onKeyDown={handleKeyDown}
        onChange={(event) => onChangeDraft(event.target.value)}
        placeholder={persona ? `Message ${persona.customName}` : 'Describe what you want to build'}
        className="block field-sizing-content max-h-48 min-h-14 w-full resize-none px-4 pt-3.5 pb-2 text-base placeholder:text-mute"
      />
      <div className="flex items-center gap-2 p-2">
        {picker ?? (persona && <PersonaBadge persona={persona} working={working} progress={null} />)}
        {branch !== null && (
          <span className="pill h-7 min-w-0 gap-1.5 px-2.5 font-mono" title={`Branch: ${branch}`}>
            <GitBranch size={12} />
            <span className="truncate">{branch}</span>
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-3 text-xs text-dim">
          {draftLength > MISSION_MESSAGE_MAX_LENGTH * 0.8 ? (
            <span role="status" className={`font-mono ${draftLength > MISSION_MESSAGE_MAX_LENGTH ? 'text-ink' : ''}`}>
              {draftLength.toLocaleString('en-US')} / {MISSION_MESSAGE_MAX_LENGTH.toLocaleString('en-US')}
            </span>
          ) : (
            <span>{hint}</span>
          )}
          {working ? (
            <button type="button" disabled={stopping} onClick={onStop} className="btn text-sm">
              <Square size={12} className="fill-current" />
              {stopping ? 'Stopping' : 'Stop'}
            </button>
          ) : (
            <button
              type="submit"
              disabled={!canSend}
              title={`Enter to ${submitLabel.toLowerCase()}, Shift+Enter for a new line`}
              className="btn btn-primary size-8 px-0"
            >
              <span className="sr-only">{submitLabel}</span>
              <ArrowUp />
            </button>
          )}
        </span>
      </div>
    </form>
  );
}
