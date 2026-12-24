import { MISSION_MESSAGE_MAX_LENGTH, type MissionSession } from '@fuse/shared';
import { ArrowUp, GitBranch, Square } from 'lucide-react';
import { type KeyboardEvent, useState } from 'react';
import { COLUMN } from './CenterCanvas.tsx';
import { StatusDot } from './StatusDot.tsx';

interface CommandDockProps {
  mission: MissionSession | null;
  /** The approved engine when Send gives the Director an order. Null when Send does something else. */
  engine: string | null;
  /** Opens the engine gate again. */
  onChangeEngine: () => void;
  /** The branch the mission works on, or null when there is none to show. */
  branch: string | null;
  /** What Send does now, for example "Saves a note". */
  hint: string;
  /** The idea typed before a mission exists. The idea screen continues with it. */
  startDraft: string;
  onChangeStartDraft: (text: string) => void;
  onStartMission: () => void;
  /** Resolves to true once the message is on its way, so the text can go. */
  onSend: (text: string) => Promise<boolean>;
  /** True while an action on this mission is not finished. */
  busy: boolean;
  /** True while the engine works on this mission. Send becomes Stop. */
  running: boolean;
  stopping: boolean;
  onStop: () => void;
}

export function CommandDock({
  mission,
  engine,
  onChangeEngine,
  branch,
  hint,
  startDraft,
  onChangeStartDraft,
  onStartMission,
  onSend,
  busy,
  running,
  stopping,
  onStop,
}: CommandDockProps) {
  const [draftsByMission, setDraftsByMission] = useState<Record<string, string>>({});
  const [sendingMissionId, setSendingMissionId] = useState<string | null>(null);

  const draft = mission ? (draftsByMission[mission.id] ?? '') : startDraft;
  const sending = mission !== null && sendingMissionId === mission.id;
  const draftLength = draft.trim().length;
  const canSend = !busy && !running && draftLength > 0 && draftLength <= MISSION_MESSAGE_MAX_LENGTH;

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
    setSendingMissionId(id);
    const sent = await onSend(text);
    setSendingMissionId((current) => (current === id ? null : current));
    if (sent) setDraftsByMission((prev) => (prev[id]?.trim() === text ? { ...prev, [id]: '' } : prev));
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
          {mission ? 'Message for this mission' : 'Idea for a new mission'}
        </label>
        <textarea
          id="command-dock"
          rows={1}
          value={draft}
          readOnly={sending}
          onKeyDown={handleKeyDown}
          onChange={(event) => changeDraft(event.target.value)}
          placeholder={
            engine ? 'Tell the Director what to build or change' : mission ? 'Add a note' : 'Describe a mission'
          }
          className="block field-sizing-content max-h-48 min-h-14 w-full resize-none px-4 pt-3.5 pb-2 text-base placeholder:text-mute"
        />
        <div className="flex items-center gap-2 p-2">
          {engine && (
            <button
              type="button"
              disabled={busy || running}
              onClick={onChangeEngine}
              title="Change the build engine"
              className="pill h-7.5 min-w-0 gap-1 pr-3 pl-1.5 transition-colors hover:border-line-strong hover:text-ink disabled:pointer-events-none"
            >
              <StatusDot state={running ? 'active' : 'on'} />
              <span className="truncate">{engine}</span>
            </button>
          )}
          {branch !== null && (
            <span className="pill h-7.5 min-w-0 gap-1.5 px-2.5 font-mono" title={`Branch: ${branch}`}>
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
            {running ? (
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
                {sending ? 'Sending' : 'Send'}
                <ArrowUp />
              </button>
            )}
          </span>
        </div>
      </form>
    </footer>
  );
}
