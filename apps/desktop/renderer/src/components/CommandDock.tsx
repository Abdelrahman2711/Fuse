import { type FusePersonaConfig, MISSION_MESSAGE_MAX_LENGTH, type MissionSession } from '@fuse/shared';
import { ArrowUp, GitBranch, Square } from 'lucide-react';
import { type KeyboardEvent, useState } from 'react';
import { COLUMN } from './CenterCanvas.tsx';
import { PersonaBadge } from './personas/PersonaBadge.tsx';

interface CommandDockProps {
  mission: MissionSession | null;
  /** Who answers in this stage. Null before a mission is open. */
  persona: FusePersonaConfig | null;
  /** The branch the mission works on, or null when there is none to show. */
  branch: string | null;
  /** What Send does now, for example "Opens a new mission". */
  hint: string;
  /** The idea typed before a mission exists. The idea screen continues with it. */
  startDraft: string;
  onChangeStartDraft: (text: string) => void;
  onStartMission: () => void;
  /** Resolves to false when no reply came. The text then returns to the box. */
  onSend: (text: string) => Promise<boolean>;
  /** True while an action on this mission is not finished. */
  busy: boolean;
  /** True while the persona writes or builds. Send becomes Stop. */
  working: boolean;
  stopping: boolean;
  onStop: () => void;
}

export function CommandDock({
  mission,
  persona,
  branch,
  hint,
  startDraft,
  onChangeStartDraft,
  onStartMission,
  onSend,
  busy,
  working,
  stopping,
  onStop,
}: CommandDockProps) {
  const [draftsByMission, setDraftsByMission] = useState<Record<string, string>>({});

  const draft = mission ? (draftsByMission[mission.id] ?? '') : startDraft;
  const draftLength = draft.trim().length;
  const canSend = !busy && !working && draftLength > 0 && draftLength <= MISSION_MESSAGE_MAX_LENGTH;

  function changeDraft(text: string) {
    if (mission) setDraftsByMission((prev) => ({ ...prev, [mission.id]: text }));
    else onChangeStartDraft(text);
  }

  async function submit() {
    if (!canSend) return;
    const text = draft.trim();
    if (!mission) {
      onStartMission();
      return;
    }
    const { id } = mission;
    setDraftsByMission((prev) => ({ ...prev, [id]: '' }));
    if (await onSend(text)) return;
    setDraftsByMission((prev) => ({ ...prev, [id]: [text, prev[id]].filter(Boolean).join('\n\n') }));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <footer className="shrink-0 px-6 pb-6">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className={`dock ${COLUMN}`}
      >
        <label htmlFor="command-dock" className="sr-only">
          {persona ? `Message ${persona.customName}` : 'First message of a new mission'}
        </label>
        <textarea
          id="command-dock"
          rows={1}
          value={draft}
          onKeyDown={handleKeyDown}
          onChange={(event) => changeDraft(event.target.value)}
          placeholder={persona ? `Message ${persona.customName}` : 'Describe what you want to build'}
          className="block field-sizing-content max-h-48 min-h-14 w-full resize-none px-4 pt-3.5 pb-2 text-base placeholder:text-mute"
        />
        <div className="flex items-center gap-2 p-2">
          {persona && <PersonaBadge persona={persona} working={working} progress={null} />}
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
                title="Enter to send, Shift+Enter for a new line"
                className="btn btn-primary text-sm"
              >
                Send
                <ArrowUp />
              </button>
            )}
          </span>
        </div>
      </form>
    </footer>
  );
}
