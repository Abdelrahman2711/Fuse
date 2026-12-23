import type {
  AgentNode,
  LocalEngineStatus,
  MissionSession,
  Workspace,
} from '@fuse/shared';
import {
  AGENT_STATUS_LABELS,
  MISSION_STATUS_LABELS,
  RUNTIME_LABELS,
  STAGE_LABELS,
  formatRelativeTime,
  workspaceNameFromPath,
} from '../lib/format.ts';
import { AlertIcon, RefreshIcon } from './Icons.tsx';
import { type LedState, StatusLed } from './StatusLed.tsx';

function agentLedState(status: AgentNode['status']): LedState {
  if (status === 'running') return 'running';
  if (status === 'idle') return 'on';
  return 'off';
}

function SectionHeader({
  title,
  count,
  action,
}: {
  title: string;
  count?: number;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-edge px-3">
      <div className="flex min-w-0 items-baseline gap-2">
        <h2 className="text-[11px] font-semibold tracking-[0.06em] text-slate-400 uppercase">
          {title}
        </h2>
        {count !== undefined && (
          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
            {count}
          </span>
        )}
      </div>
      {action}
    </div>
  );
}

function PaneError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="space-y-2 border-b border-edge px-3 py-2.5 text-xs text-slate-100">
      <p className="flex items-start gap-1.5 leading-snug">
        <AlertIcon width={13} height={13} className="mt-0.5 shrink-0" />
        <span className="break-words">{message}</span>
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="control inline-flex h-6 cursor-pointer items-center rounded px-2 text-[11px] font-medium text-slate-100"
      >
        Retry
      </button>
    </div>
  );
}

interface LeftRailProps {
  workspaces: Workspace[];
  workspacesLoading: boolean;
  workspacesError: string | null;
  selectedWorkspacePath: string;
  addingWorkspace: boolean;
  onSelectWorkspace: (path: string) => void;
  onAddWorkspace: () => void;
  onRetryWorkspaces: () => void;

  missions: MissionSession[];
  missionsLoading: boolean;
  missionsError: string | null;
  selectedMissionId: string | null;
  onSelectMission: (missionId: string) => void;
  onOpenNewMission: () => void;
  onRetryMissions: () => void;

  agents: AgentNode[];
  agentsLoading: boolean;
  agentsError: string | null;
  onRetryAgents: () => void;

  engine: LocalEngineStatus | null;
  engineLoading: boolean;
  engineError: string | null;
  onInspectEngine: () => void;
}

export function LeftRail({
  workspaces,
  workspacesLoading,
  workspacesError,
  selectedWorkspacePath,
  addingWorkspace,
  onSelectWorkspace,
  onAddWorkspace,
  onRetryWorkspaces,
  missions,
  missionsLoading,
  missionsError,
  selectedMissionId,
  onSelectMission,
  onOpenNewMission,
  onRetryMissions,
  agents,
  agentsLoading,
  agentsError,
  onRetryAgents,
  engine,
  engineLoading,
  engineError,
  onInspectEngine,
}: LeftRailProps) {
  const visibleMissions = selectedWorkspacePath
    ? missions.filter((m) => m.workspacePath === selectedWorkspacePath)
    : missions;

  const needsFirstWorkspace =
    !workspacesLoading && !workspacesError && workspaces.length === 0;

  const engineFooter = (() => {
    if (engineLoading && !engine) {
      return { isError: false, state: 'off' as LedState, label: 'Loading', summary: 'Checking' };
    }
    if (engineError && !engine) {
      return { isError: true, state: 'off' as LedState, label: 'Error', summary: 'Unavailable' };
    }
    if (!engine) {
      return { isError: false, state: 'off' as LedState, label: 'Unknown', summary: '—' };
    }
    if (engine.engine === 'none') {
      return {
        isError: false,
        state: 'off' as LedState,
        label: 'No engine',
        summary: `Rec: ${RUNTIME_LABELS[engine.recommendation.runtime]}`,
      };
    }
    const runtime = engine.runtimes[engine.engine];
    return {
      isError: false,
      state: runtime.running ? ('on' as LedState) : ('off' as LedState),
      label: runtime.running ? 'Running' : 'Stopped',
      summary: RUNTIME_LABELS[engine.engine],
    };
  })();

  return (
    <aside
      aria-label="Mission and fleet"
      className="flex min-h-0 flex-col border-edge bg-surface max-[959px]:border-b min-[960px]:border-r"
    >
      <div className="zone-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
        {/* Workspaces */}
        <section aria-label="Workspaces" className="shrink-0">
          <SectionHeader
            title="Workspaces"
            count={workspacesLoading || workspacesError ? undefined : workspaces.length}
            action={
              <button
                type="button"
                onClick={onAddWorkspace}
                disabled={addingWorkspace}
                aria-label="Add workspace"
                className={`${
                  needsFirstWorkspace ? 'control-primary' : 'control text-slate-100'
                } inline-flex h-6 shrink-0 cursor-pointer items-center rounded px-2 text-[11px] font-medium whitespace-nowrap`}
              >
                {addingWorkspace ? 'Adding' : 'Add'}
              </button>
            }
          />

          {workspacesLoading ? (
            <div
              role="status"
              aria-live="polite"
              className="flex h-11 items-center border-b border-edge px-3 text-xs text-slate-400"
            >
              Loading
            </div>
          ) : workspacesError ? (
            <PaneError message={workspacesError} onRetry={onRetryWorkspaces} />
          ) : workspaces.length === 0 ? (
            <div className="border-b border-edge px-3 py-2 text-xs text-slate-400">
              No workspaces added.
            </div>
          ) : (
            <div className="space-y-1 border-b border-edge px-3 py-2">
              <label htmlFor="workspace-filter-select" className="sr-only">
                Filter missions by workspace
              </label>
              <select
                id="workspace-filter-select"
                value={selectedWorkspacePath}
                onChange={(event) => onSelectWorkspace(event.target.value)}
                className="well h-7 w-full cursor-pointer rounded px-2 text-xs text-slate-100"
              >
                <option value="">All workspaces ({workspaces.length})</option>
                {workspaces.map((ws) => (
                  <option key={ws.path} value={ws.path}>
                    {ws.name}
                  </option>
                ))}
              </select>
              {selectedWorkspacePath && (
                <p
                  className="truncate font-mono text-[11px] text-slate-400"
                  title={selectedWorkspacePath}
                >
                  {selectedWorkspacePath}
                </p>
              )}
            </div>
          )}
        </section>

        {/* Missions */}
        <section aria-label="Missions" className="flex shrink-0 flex-col">
          <SectionHeader
            title="Missions"
            count={missionsLoading || missionsError ? undefined : visibleMissions.length}
            action={
              <button
                type="button"
                onClick={onOpenNewMission}
                className={`${
                  needsFirstWorkspace ? 'control text-slate-100' : 'control-primary'
                } inline-flex h-6 shrink-0 cursor-pointer items-center rounded px-2 text-[11px] font-medium whitespace-nowrap`}
              >
                New Mission
              </button>
            }
          />

          {missionsLoading ? (
            <div
              role="status"
              aria-live="polite"
              className="flex min-h-[104px] items-start border-b border-edge px-3 py-3 text-xs text-slate-400"
            >
              Loading
            </div>
          ) : missionsError ? (
            <PaneError message={missionsError} onRetry={onRetryMissions} />
          ) : visibleMissions.length === 0 ? (
            <div className="border-b border-edge px-3 py-3 text-xs text-slate-400">
              {workspaces.length === 0
                ? 'Add a workspace first.'
                : selectedWorkspacePath
                  ? 'No missions in this workspace.'
                  : 'No missions.'}
            </div>
          ) : (
            <ul className="border-b border-edge">
              {visibleMissions.map((mission, index) => {
                const isSelected = mission.id === selectedMissionId;
                return (
                  <li
                    key={mission.id}
                    className={index > 0 ? 'border-t border-edge' : undefined}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectMission(mission.id)}
                      aria-pressed={isSelected}
                      className={`flex h-[52px] w-full cursor-pointer flex-col justify-center gap-1 border-l-2 py-1.5 pr-3 pl-[10px] text-left transition-colors duration-100 active:translate-y-px ${
                        isSelected
                          ? 'border-l-electric bg-chassis text-slate-100'
                          : 'border-l-transparent bg-surface text-slate-300 hover:bg-chassis/60 hover:text-slate-100'
                      }`}
                    >
                      <div className="flex w-full min-w-0 items-baseline justify-between gap-2">
                        <span className="truncate text-xs font-medium text-slate-100" title={mission.title}>
                          {mission.title}
                        </span>
                        {mission.status === 'failed' ? (
                          <span className="inline-flex shrink-0 items-baseline gap-1 font-mono text-[11px] leading-none font-medium tracking-[0.04em] text-slate-100 uppercase">
                            <AlertIcon width={11} height={11} className="relative top-[1.5px] shrink-0" />
                            {MISSION_STATUS_LABELS[mission.status]}
                          </span>
                        ) : (
                          mission.status !== 'active' && (
                            <span className="shrink-0 font-mono text-[11px] leading-none tracking-[0.04em] text-slate-400 uppercase">
                              {MISSION_STATUS_LABELS[mission.status]}
                            </span>
                          )
                        )}
                      </div>
                      <div className="grid w-full grid-cols-[minmax(0,1fr)_3.25rem_2.25rem] items-baseline gap-2 font-mono text-[11px] text-slate-400 tabular-nums">
                        <span className="truncate">
                          {workspaceNameFromPath(mission.workspacePath)}
                        </span>
                        <span className="truncate text-slate-300">
                          {STAGE_LABELS[mission.stage]}
                        </span>
                        <span className="text-right">
                          {formatRelativeTime(mission.updatedAt)}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Agent squad */}
        <section aria-label="Agent squad" className="shrink-0">
          <SectionHeader
            title="Agent squad"
            count={agentsLoading || agentsError ? undefined : agents.length}
            action={
              <button
                type="button"
                onClick={onRetryAgents}
                disabled={agentsLoading}
                aria-label="Refresh agent squad status"
                title="Refresh agents"
                className="control flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-slate-300 hover:text-slate-100"
              >
                <RefreshIcon width={12} height={12} />
              </button>
            }
          />

          {agentsLoading && agents.length === 0 ? (
            <div
              role="status"
              aria-live="polite"
              className="flex h-24 items-start border-b border-edge px-3 py-2 text-xs text-slate-400"
            >
              Loading
            </div>
          ) : agentsError && agents.length === 0 ? (
            <PaneError message={agentsError} onRetry={onRetryAgents} />
          ) : agents.length === 0 ? (
            <p className="border-b border-edge px-3 py-2.5 text-xs text-slate-400">
              No agents detected.
            </p>
          ) : (
            <ul className="border-b border-edge">
              {agents.map((agent, index) => {
                const needsAttention = agent.status === 'error' || agent.status === 'blocked';
                return (
                  <li
                    key={agent.id}
                    className={`grid h-8 grid-cols-[auto_minmax(0,1fr)_auto] items-baseline content-center gap-2 px-3 ${
                      index > 0 ? 'border-t border-edge' : ''
                    }`}
                  >
                    <span className="whitespace-nowrap text-xs font-medium text-slate-100">
                      {agent.name}
                    </span>
                    <span
                      className="min-w-0 truncate text-right font-mono text-[11px] text-slate-400"
                      title={agent.model ?? undefined}
                    >
                      {agent.model ?? ''}
                    </span>
                    {needsAttention ? (
                      <span className="inline-flex items-baseline gap-1 justify-self-end whitespace-nowrap font-mono text-[11px] font-medium text-slate-100">
                        <AlertIcon
                          width={11}
                          height={11}
                          className="relative top-[1px] shrink-0"
                        />
                        {AGENT_STATUS_LABELS[agent.status]}
                      </span>
                    ) : (
                      <StatusLed
                        state={agentLedState(agent.status)}
                        label={AGENT_STATUS_LABELS[agent.status]}
                        mono
                        className="justify-self-end"
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Pinned Local Brain footer row (right padding matches 6px scrollbar gutter above) */}
      <footer className="shrink-0 border-t border-edge bg-surface">
        <button
          type="button"
          onClick={onInspectEngine}
          aria-label="Jump to Local Brain engine inspector"
          className="grid h-9 w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-baseline content-center gap-2 pl-3 pr-[18px] text-left transition-colors duration-100 hover:bg-chassis active:translate-y-px"
        >
          <span className="text-[11px] font-semibold tracking-[0.06em] text-slate-400 uppercase">
            Local Brain
          </span>
          <span className="truncate font-mono text-[11px] text-slate-300">
            {engineFooter.summary}
          </span>
          {engineFooter.isError ? (
            <span className="inline-flex items-baseline gap-1 whitespace-nowrap font-mono text-[11px] font-medium text-slate-100">
              <AlertIcon width={11} height={11} className="relative top-[1px] shrink-0" />
              {engineFooter.label}
            </span>
          ) : (
            <StatusLed state={engineFooter.state} label={engineFooter.label} mono />
          )}
        </button>
      </footer>
    </aside>
  );
}
