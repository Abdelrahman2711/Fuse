import {
  type LifecycleStage,
  MISSION_MESSAGE_MAX_LENGTH,
  MISSION_TITLE_MAX_LENGTH,
  type MissionSession,
} from '@fuse/shared';
import { ArrowUp, ChevronDown, GitBranch, Square } from 'lucide-react';
import { type KeyboardEvent, useState } from 'react';
import { agentLabel } from '../lib/format.ts';
import { type Runner, runnerBlocker } from '../lib/runners.ts';
import { COLUMN } from './CenterCanvas.tsx';
import { StatusDot } from './StatusDot.tsx';

function AgentSelect({
  runners,
  runner,
  stage,
  onChange,
}: {
  runners: Runner[];
  runner: Runner;
  stage: LifecycleStage;
  onChange: (runnerId: string) => void;
}) {
  return (
    <span className="pill relative shrink-0 transition-colors hover:border-line-strong hover:text-ink">
      <span className="pointer-events-none absolute left-1.5 flex">
        <StatusDot state={runner.status === 'running' ? 'active' : 'on'} />
      </span>
      <select
        aria-label="Agent"
        value={runner.id}
        onChange={(event) => onChange(event.target.value)}
        className="select h-7 max-w-72 truncate rounded-full pr-7 pl-6 leading-7"
      >
        {runners.map((option) => {
          const blocker = runnerBlocker(option, stage);
          return (
            <option key={option.id} value={option.id} disabled={blocker !== null}>
              {agentLabel(option)}
              {blocker && ` · ${blocker}`}
            </option>
          );
        })}
      </select>
      <ChevronDown size={12} className="pointer-events-none absolute right-2.5" />
    </span>
  );
}

interface CommandDockProps {
  mission: MissionSession | null;
  runners: Runner[];
  /** The agent that takes the message, or null when none can. */
  runner: Runner | null;
  onChooseRunner: (runnerId: string) => void;
  /** The branch the mission works on, or null when there is none to show. */
  branch: string | null;
  /** What Send does now, for example "Saves a note". */
  hint: string;
  /** Text typed before a mission exists. */
  startDraft: string;
  onChangeStartDraft: (text: string) => void;
  onStartMission: (title: string) => void;
  /** Resolves to true once the message is on its way, so the text can go. */
  onSend: (text: string) => Promise<boolean>;
  /** True while an action on this mission is not finished. */
  busy: boolean;
  /** True while an agent works on this mission. Send becomes Stop. */
  running: boolean;
  stopping: boolean;
  onStop: () => void;
}

export function CommandDock({
  mission,
  runners,
  runner,
  onChooseRunner,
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
  const maxLength = mission ? MISSION_MESSAGE_MAX_LENGTH : MISSION_TITLE_MAX_LENGTH;
  const draftLength = draft.trim().length;
  const canSend = !busy && !running && draftLength > 0 && draftLength <= maxLength;

  function changeDraft(text: string) {
    if (mission) setDraftsByMission((prev) => ({ ...prev, [mission.id]: text }));
    else onChangeStartDraft(text);
  }

  async function submit() {
    if (!canSend) return;
    const text = draft.trim();
    if (!mission) {
      onStartMission(text);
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
          {mission ? 'Message for this mission' : 'Title of a new mission'}
        </label>
        <textarea
          id="command-dock"
          rows={1}
          value={draft}
          readOnly={sending}
          onKeyDown={handleKeyDown}
          onChange={(event) => changeDraft(event.target.value)}
          placeholder={
            runner ? `Describe a mission or ask ${runner.name}...` : mission ? 'Add a note...' : 'Describe a mission...'
          }
          className="block field-sizing-content max-h-48 min-h-14 w-full resize-none px-4 pt-3.5 pb-2 text-base placeholder:text-mute"
        />
        <div className="flex items-center gap-2 p-2">
          {runner && (
            <AgentSelect
              runners={runners}
              runner={runner}
              stage={mission?.stage ?? 'plan'}
              onChange={onChooseRunner}
            />
          )}
          {branch !== null && (
            <span className="pill h-7.5 min-w-0 gap-1.5 px-2.5 font-mono" title={`Branch: ${branch}`}>
              <GitBranch size={12} />
              <span className="truncate">{branch}</span>
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-3 text-xs text-dim">
            {draftLength > maxLength * 0.8 ? (
              <span role="status" className={`font-mono ${draftLength > maxLength ? 'text-ink' : ''}`}>
                {draftLength.toLocaleString('en-US')} / {maxLength.toLocaleString('en-US')}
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
