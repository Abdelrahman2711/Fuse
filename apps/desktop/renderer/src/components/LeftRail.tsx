import type {
  AgentNode,
  LocalEngineStatus,
  MissionSession,
  MissionStatus,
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
import { AlertIcon, FolderIcon, FolderPlusIcon, PlusIcon, RefreshIcon } from './Icons.tsx';
import { type LedTone, StatusLed } from './StatusLed.tsx';

function missionStatusTone(status: MissionStatus): LedTone {
  switch (status) {
    case 'active':
      return 'live';
    case 'paused':
      return 'warn';
    case 'completed':
      return 'ready';
    case 'failed':
      return 'error';
  }
}

function agentStatusTone(status: AgentNode['status']): LedTone {
  switch (status) {
    case 'idle':
      return 'ready';
    case 'running':
      return 'live';
    case 'blocked':
      return 'warn';
    case 'error':
      return 'error';
    case 'offline':
      return 'offline';
  }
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
    <div className="mb-2 flex items-center justify-between gap-2">
      <div className="flex items-center gap-1.5">
        <h2 className="text-[11px] font-semibold tracking-[0.09em] text-slate-400 uppercase">
          {title}
        </h2>
        {count !== undefined && (
          <span className="rounded border border-edge bg-chassis px-1.5 py-0.5 font-mono text-[10px] leading-none text-slate-300 tabular-nums">
            {count}
          </span>
        )}
      </div>
      {action}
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

  const engineBadge = (() => {
    if (engineLoading && !engine) {
      return { tone: 'offline' as LedTone, label: 'Checking…', title: 'Checking local engine' };
    }
    if (engineError && !engine) {
      return { tone: 'error' as LedTone, label: 'Unavailable', title: engineError };
    }
    if (!engine) {
      return { tone: 'offline' as LedTone, label: 'Unknown', title: 'No status loaded' };
    }
    if (engine.engine === 'none') {
      return {
        tone: 'warn' as LedTone,
        label: 'No engine',
        title: `Recommended: ${RUNTIME_LABELS[engine.recommendation.runtime]}`,
      };
    }
    const runtime = engine.runtimes[engine.engine];
    return {
      tone: runtime.running ? ('ready' as LedTone) : ('warn' as LedTone),
      label: runtime.running ? 'Running' : 'Stopped',
      title: `${RUNTIME_LABELS[engine.engine]}${engine.runningModelId ? ` · ${engine.runningModelId}` : ''}`,
    };
  })();

  return (
    <aside
      aria-label="Mission and fleet"
      className="flex min-h-0 flex-col border-edge bg-surface/40 min-[960px]:border-r max-[959px]:border-b"
    >
      <div className="zone-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
        {/* Workspaces */}
        <section aria-label="Workspaces" className="panel-tactile rounded-md p-3">
          <SectionHeader
            title="Workspaces"
            count={workspacesLoading ? undefined : workspaces.length}
            action={
              <button
                type="button"
                onClick={onAddWorkspace}
                disabled={addingWorkspace}
                aria-label="Add workspace"
                title="Add workspace"
                className="btn-tactile inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded px-2 py-1 text-[11px] font-medium text-slate-200"
              >
                <FolderPlusIcon width={12} height={12} className="shrink-0 text-glow" />
                <span>{addingWorkspace ? 'Adding…' : 'Add'}</span>
              </button>
            }
          />

          {workspacesLoading ? (
            <div className="space-y-1.5 py-1" role="status" aria-live="polite">
              <div className="h-8 animate-pulse rounded bg-chassis" />
              <span className="sr-only">Loading workspaces…</span>
            </div>
          ) : workspacesError ? (
            <div role="alert" className="space-y-2 rounded border border-rose-500/35 bg-rose-950/30 p-2.5 text-xs text-rose-200">
              <p className="flex items-start gap-1.5">
                <AlertIcon width={13} height={13} className="mt-0.5 shrink-0 text-rose-300" />
                <span>{workspacesError}</span>
              </p>
              <button
                type="button"
                onClick={onRetryWorkspaces}
                className="btn-tactile inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] text-slate-100"
              >
                <RefreshIcon width={11} height={11} />
                Retry
              </button>
            </div>
          ) : workspaces.length === 0 ? (
            <div className="panel-recessed rounded p-2.5 text-xs text-slate-300">
              <p className="mb-2 leading-relaxed text-slate-400">
                No workspaces added yet. Pick a local project folder to begin.
              </p>
              <button
                type="button"
                onClick={onAddWorkspace}
                disabled={addingWorkspace}
                className="btn-tactile-primary inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold"
              >
                <FolderPlusIcon width={13} height={13} />
                {addingWorkspace ? 'Opening picker…' : 'Add workspace'}
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor="workspace-filter-select" className="sr-only">
                Filter missions by workspace
              </label>
              <div className="relative">
                <FolderIcon
                  width={13}
                  height={13}
                  className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-glow"
                />
                <select
                  id="workspace-filter-select"
                  value={selectedWorkspacePath}
                  onChange={(event) => onSelectWorkspace(event.target.value)}
                  className="panel-recessed w-full cursor-pointer rounded py-1.5 pr-2 pl-7 text-xs font-medium text-slate-100"
                >
                  <option value="">All workspaces ({workspaces.length})</option>
                  {workspaces.map((ws) => (
                    <option key={ws.path} value={ws.path}>
                      {ws.name}
                    </option>
                  ))}
                </select>
              </div>
              {selectedWorkspacePath && (
                <p
                  className="truncate font-mono text-[10px] text-slate-400"
                  title={selectedWorkspacePath}
                >
                  {selectedWorkspacePath}
                </p>
              )}
            </div>
          )}
        </section>

        {/* Active Missions */}
        <section aria-label="Missions" className="panel-tactile flex flex-col rounded-md p-3">
          <SectionHeader
            title="Missions"
            count={missionsLoading ? undefined : visibleMissions.length}
            action={
              <button
                type="button"
                onClick={onOpenNewMission}
                className="btn-tactile-primary inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold"
              >
                <PlusIcon width={12} height={12} />
                <span>New Mission</span>
              </button>
            }
          />

          {missionsLoading ? (
            <div className="space-y-2 py-1" role="status" aria-live="polite">
              <div className="h-14 animate-pulse rounded bg-chassis" />
              <div className="h-14 animate-pulse rounded bg-chassis" />
              <span className="sr-only">Loading missions…</span>
            </div>
          ) : missionsError ? (
            <div role="alert" className="space-y-2 rounded border border-rose-500/35 bg-rose-950/30 p-2.5 text-xs text-rose-200">
              <p className="flex items-start gap-1.5">
                <AlertIcon width={13} height={13} className="mt-0.5 shrink-0 text-rose-300" />
                <span>{missionsError}</span>
              </p>
              <button
                type="button"
                onClick={onRetryMissions}
                className="btn-tactile inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] text-slate-100"
              >
                <RefreshIcon width={11} height={11} />
                Retry
              </button>
            </div>
          ) : visibleMissions.length === 0 ? (
            <div className="panel-recessed rounded p-3 text-xs leading-relaxed text-slate-400">
              {workspaces.length === 0
                ? 'Add a workspace first, then launch your first mission.'
                : selectedWorkspacePath
                  ? 'No missions in this workspace yet.'
                  : 'No missions yet. Start one with + New Mission.'}
            </div>
          ) : (
            <ul className="space-y-1.5">
              {visibleMissions.map((mission) => {
                const isSelected = mission.id === selectedMissionId;
                return (
                  <li key={mission.id}>
                    <button
                      type="button"
                      onClick={() => onSelectMission(mission.id)}
                      aria-pressed={isSelected}
                      className={`group relative flex w-full cursor-pointer flex-col gap-1 rounded border p-2 text-left transition-colors ${
                        isSelected
                          ? 'border-electric bg-chassis shadow-[inset_3px_0_0_0_var(--color-electric)]'
                          : 'border-edge bg-chassis/60 hover:border-slate-500 hover:bg-chassis'
                      }`}
                    >
                      <span
                        className={`line-clamp-2 text-xs font-semibold leading-snug ${
                          isSelected ? 'text-white' : 'text-slate-200 group-hover:text-white'
                        }`}
                      >
                        {mission.title}
                      </span>
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate font-mono text-slate-400">
                          {workspaceNameFromPath(mission.workspacePath)}
                        </span>
                        <span className="shrink-0 rounded border border-edge bg-surface px-1.5 py-0.5 font-mono text-[10px] leading-none text-glow">
                          {STAGE_LABELS[mission.stage]}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <StatusLed
                          tone={missionStatusTone(mission.status)}
                          label={MISSION_STATUS_LABELS[mission.status]}
                          pulse={mission.status === 'active'}
                        />
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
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

        {/* Agent Squad Roster */}
        <section aria-label="Agent squad" className="panel-tactile rounded-md p-3">
          <SectionHeader
            title="Agent squad"
            count={agentsLoading ? undefined : agents.length}
            action={
              <button
                type="button"
                onClick={onRetryAgents}
                disabled={agentsLoading}
                aria-label="Refresh agent squad status"
                title="Refresh agent status"
                className="btn-tactile flex h-6 w-6 cursor-pointer items-center justify-center rounded text-slate-300"
              >
                <RefreshIcon width={11} height={11} />
              </button>
            }
          />

          {agentsLoading && agents.length === 0 ? (
            <div className="space-y-1.5 py-1" role="status" aria-live="polite">
              <div className="h-10 animate-pulse rounded bg-chassis" />
              <div className="h-10 animate-pulse rounded bg-chassis" />
              <div className="h-10 animate-pulse rounded bg-chassis" />
              <span className="sr-only">Checking agents…</span>
            </div>
          ) : agentsError && agents.length === 0 ? (
            <div role="alert" className="space-y-2 rounded border border-rose-500/35 bg-rose-950/30 p-2.5 text-xs text-rose-200">
              <p className="flex items-start gap-1.5">
                <AlertIcon width={13} height={13} className="mt-0.5 shrink-0 text-rose-300" />
                <span>{agentsError}</span>
              </p>
              <button
                type="button"
                onClick={onRetryAgents}
                className="btn-tactile inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] text-slate-100"
              >
                <RefreshIcon width={11} height={11} />
                Retry
              </button>
            </div>
          ) : agents.length === 0 ? (
            <p className="panel-recessed rounded p-2.5 text-xs text-slate-400">
              No agents detected.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {agents.map((agent) => (
                <li
                  key={agent.id}
                  className="panel-recessed flex items-center justify-between gap-2 rounded px-2.5 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-100">
                      {agent.name}
                    </p>
                    {agent.model !== null && (
                      <p className="truncate font-mono text-[10px] text-slate-400">
                        {agent.model}
                      </p>
                    )}
                  </div>
                  <StatusLed
                    tone={agentStatusTone(agent.status)}
                    label={AGENT_STATUS_LABELS[agent.status]}
                    pulse={agent.status === 'running'}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Compact Local Brain Status Badge */}
      <div className="shrink-0 border-t border-edge bg-chassis/80 p-2.5">
        <button
          type="button"
          onClick={onInspectEngine}
          className="btn-tactile flex w-full cursor-pointer items-center justify-between gap-2 rounded px-2.5 py-2 text-left"
          aria-label="Jump to Local Brain engine inspector"
        >
          <div className="min-w-0">
            <span className="block text-[10px] font-semibold tracking-[0.08em] text-slate-400 uppercase">
              Local Brain
            </span>
            <span className="block truncate font-mono text-xs text-slate-100">
              {engineBadge.title}
            </span>
          </div>
          <StatusLed tone={engineBadge.tone} label={engineBadge.label} mono />
        </button>
      </div>
    </aside>
  );
}
