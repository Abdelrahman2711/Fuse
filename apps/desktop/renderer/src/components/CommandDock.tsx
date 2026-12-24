import {
  type AgentNode,
  MISSION_MESSAGE_MAX_LENGTH,
  MISSION_TITLE_MAX_LENGTH,
  type MissionSession,
} from '@fuse/shared';
import { ArrowUp, ChevronDown, GitBranch } from 'lucide-react';
import { type KeyboardEvent, useState } from 'react';
import { agentLabel, formatIpcError } from '../lib/format.ts';
import { COLUMN } from './CenterCanvas.tsx';
import { ErrorNote } from './ErrorNote.tsx';
import { StatusDot } from './StatusDot.tsx';

function AgentSelect({
  agents,
  agent,
  onChange,
}: {
  agents: AgentNode[];
  agent: AgentNode;
  onChange: (agentId: string) => void;
}) {
  return (
    <span className="pill relative shrink-0 transition-colors hover:border-line-strong hover:text-ink">
      <span className="pointer-events-none absolute left-1.5 flex">
        <StatusDot state={agent.status === 'running' ? 'active' : 'on'} />
      </span>
      <select
        aria-label="Agent"
        value={agent.id}
        onChange={(event) => onChange(event.target.value)}
        className="select h-7 max-w-52 truncate rounded-full pr-7 pl-6 leading-7"
      >
        {agents.map((option) => (
          <option key={option.id} value={option.id} disabled={option.status === 'offline'}>
            {agentLabel(option)}
          </option>
        ))}
      </select>
      <ChevronDown size={12} className="pointer-events-none absolute right-2.5" />
    </span>
  );
}

interface CommandDockProps {
  mission: MissionSession | null;
  agents: AgentNode[];
  /** The git branch of the open workspace, or null when there is none to show. */
  branch: string | null;
  /** Text typed before a mission exists. */
  startDraft: string;
  onChangeStartDraft: (text: string) => void;
  onStartMission: (title: string) => void;
  onSendMessage: (missionId: string, text: string) => Promise<void>;
}

export function CommandDock({
  mission,
  agents,
  branch,
  startDraft,
  onChangeStartDraft,
  onStartMission,
  onSendMessage,
}: CommandDockProps) {
  const [draftsByMission, setDraftsByMission] = useState<Record<string, string>>({});
  const [sendingByMission, setSendingByMission] = useState<Record<string, boolean>>({});
  const [sendErrorByMission, setSendErrorByMission] = useState<Record<string, string | null>>({});
  // shortcut: no agent can take a message yet, so the choice only names the agent here. Send it once one can.
  const [chosenAgentId, setChosenAgentId] = useState<string | null>(null);

  const draft = mission ? (draftsByMission[mission.id] ?? '') : startDraft;
  const sending = mission ? Boolean(sendingByMission[mission.id]) : false;
  const sendError = mission ? (sendErrorByMission[mission.id] ?? null) : null;
  const maxLength = mission ? MISSION_MESSAGE_MAX_LENGTH : MISSION_TITLE_MAX_LENGTH;
  const draftLength = draft.trim().length;
  const canSend = !sending && draftLength > 0 && draftLength <= maxLength;

  const available = agents.filter((agent) => agent.status !== 'offline');
  const agent =
    available.find(({ id }) => id === chosenAgentId) ??
    available.find(({ missionId }) => mission !== null && missionId === mission.id) ??
    available[0];

  function changeDraft(text: string) {
    if (!mission) {
      onChangeStartDraft(text);
      return;
    }
    const missionId = mission.id;
    setDraftsByMission((prev) => ({ ...prev, [missionId]: text }));
    if (sendErrorByMission[missionId]) {
      setSendErrorByMission((prev) => ({ ...prev, [missionId]: null }));
    }
  }

  async function submit() {
    if (!canSend) return;
    const trimmed = draft.trim();
    if (!mission) {
      onStartMission(trimmed);
      return;
    }

    const targetMissionId = mission.id;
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
      setSendErrorByMission((prev) => ({ ...prev, [targetMissionId]: formatIpcError(reason) }));
    } finally {
      setSendingByMission((prev) => ({ ...prev, [targetMissionId]: false }));
    }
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
          {mission ? 'Note for this mission' : 'Title of a new mission'}
        </label>
        <textarea
          id="command-dock"
          rows={1}
          value={draft}
          readOnly={sending}
          onKeyDown={handleKeyDown}
          onChange={(event) => changeDraft(event.target.value)}
          placeholder={`Describe a mission${agent ? ` or ask ${agent.name}` : ''}...`}
          className="block field-sizing-content max-h-48 min-h-14 w-full resize-none px-4 pt-3.5 pb-2 text-base placeholder:text-mute"
        />
        {sendError && <ErrorNote message={sendError} className="px-4 pb-2" />}
        <div className="flex items-center gap-2 p-2">
          {agent && <AgentSelect agents={agents} agent={agent} onChange={setChosenAgentId} />}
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
              <span>{mission ? 'Saves a note' : 'Opens a new mission'}</span>
            )}
            <button
              type="submit"
              disabled={!canSend}
              title="Enter to send, Shift+Enter for a new line"
              className="btn btn-primary text-sm"
            >
              {sending ? 'Sending' : 'Send'}
              <ArrowUp />
            </button>
          </span>
        </div>
      </form>
    </footer>
  );
}
