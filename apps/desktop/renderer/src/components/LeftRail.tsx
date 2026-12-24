import type {
  AgentNode,
  LocalEngineStatus,
  MissionSession,
  MissionStatus,
  Workspace,
} from '@fuse/shared';
import {
  CircleCheck,
  CirclePause,
  Folder,
  type LucideIcon,
  Plus,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import type { ReactNode } from 'react';
import {
  AGENT_STATUS_LABELS,
  MISSION_STATUS_LABELS,
  STAGE_LABELS,
  describeEngine,
  formatRelativeTime,
} from '../lib/format.ts';
import { IS_MAC } from '../lib/platform.ts';
import { ErrorNote } from './ErrorNote.tsx';
import { FuseLogo } from './FuseLogo.tsx';
import { type DotState, StatusDot } from './StatusDot.tsx';

export type SystemStatus = 'ready' | 'scanning' | 'degraded';

const SYSTEM_STATUS_LABELS: Record<SystemStatus, string> = {
  ready: 'Ready',
  scanning: 'Scanning',
  degraded: 'Degraded',
};

/** An active mission has a dot instead. */
const MISSION_ICONS: Record<Exclude<MissionStatus, 'active'>, LucideIcon> = {
  paused: CirclePause,
  completed: CircleCheck,
  failed: TriangleAlert,
};

const AGENT_DOTS: Partial<Record<AgentNode['status'], DotState>> = { running: 'active', idle: 'on' };

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title}>
      <div className="mb-1 flex h-7 items-center justify-between pl-2">
        <h2 className="text-micro font-medium tracking-wider text-mute uppercase">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="px-2 py-1.5 text-dim">{children}</p>;
}

function MissionRow({
  mission,
  current,
  onSelect,
}: {
  mission: MissionSession;
  current: boolean;
  onSelect: () => void;
}) {
  const Icon = mission.status === 'active' ? null : MISSION_ICONS[mission.status];
  return (
    <button
      type="button"
      aria-current={current ? 'page' : undefined}
      title={`${mission.title}\n${MISSION_STATUS_LABELS[mission.status]}, ${STAGE_LABELS[mission.stage]} stage`}
      onClick={onSelect}
      className="row"
    >
      {Icon ? (
        <Icon size={14} className="mx-px" />
      ) : (
        <StatusDot state={current ? 'active' : 'off'} />
      )}
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate">{mission.title}</span>
        <span className="shrink-0 font-mono text-micro text-mute">
          {formatRelativeTime(mission.updatedAt)}
        </span>
      </span>
    </button>
  );
}

function AgentRow({ agent, engineName }: { agent: AgentNode; engineName: string | null }) {
  const isLocal = agent.provider === 'local-brain';
  const needsAttention = agent.status === 'error' || agent.status === 'blocked';
  // The engine is installed and only has to be started.
  const isStandby = isLocal && agent.status === 'offline' && engineName !== null;
  return (
    <li className="row">
      {needsAttention ? (
        <TriangleAlert size={14} className="mx-px text-ink" />
      ) : (
        <StatusDot state={AGENT_DOTS[agent.status] ?? 'off'} />
      )}
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="shrink-0 text-ink">{agent.name}</span>
        <span
          title={agent.model ?? undefined}
          className="truncate rounded-md bg-raised px-1.5 text-micro leading-5"
        >
          {isLocal ? (engineName ?? 'Local') : (agent.model ?? 'Cloud')}
        </span>
        <span className={`ml-auto shrink-0 text-xs ${needsAttention ? 'text-ink' : ''}`}>
          {isStandby ? 'Standby' : AGENT_STATUS_LABELS[agent.status]}
        </span>
      </span>
    </li>
  );
}

interface LeftRailProps {
  systemStatus: SystemStatus;

  workspaces: Workspace[];
  workspacesLoading: boolean;
  workspacesError: string | null;
  activeWorkspacePath: string | null;
  addingWorkspace: boolean;
  onOpenWorkspace: (path: string) => void;
  onAddWorkspace: () => void;
  onRetryWorkspaces: () => void;

  /** Missions of the active workspace. */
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
  engineError: string | null;
  onShowEngine: () => void;
}

export function LeftRail({
  systemStatus,
  workspaces,
  workspacesLoading,
  workspacesError,
  activeWorkspacePath,
  addingWorkspace,
  onOpenWorkspace,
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
  engineError,
  onShowEngine,
}: LeftRailProps) {
  const engineState = engine ? describeEngine(engine) : null;
  const engineName = engine && engine.engine !== 'none' && engineState ? engineState.name : null;

  return (
    <aside aria-label="Workspaces, missions, and agents" className="flex min-h-0 flex-col">
      {/* 72px puts the brand on the same center line as the canvas header. */}
      <header
        className={`app-drag-region flex h-18 shrink-0 items-center gap-2 pr-3.5 ${IS_MAC ? 'pl-22' : 'pl-3.5'}`}
      >
        <FuseLogo size={26} />
        <span className="text-base font-semibold tracking-[-0.02em]">Fuse</span>
        <span role="status" className="ml-auto flex items-center gap-1 text-xs text-dim">
          {systemStatus !== 'ready' && SYSTEM_STATUS_LABELS[systemStatus]}
          <StatusDot
            state={systemStatus === 'ready' ? 'active' : 'off'}
            srLabel={systemStatus === 'ready' ? 'Ready' : undefined}
          />
        </span>
      </header>

      <div className="zone-scroll min-h-0 flex-1 space-y-6 pb-3">
        <Section
          title="Workspaces"
          action={
            <button
              type="button"
              onClick={onAddWorkspace}
              disabled={addingWorkspace}
              aria-label="Add workspace"
              title="Add workspace"
              className="icon-btn"
            >
              <Plus size={14} />
            </button>
          }
        >
          {workspacesLoading ? (
            <Hint>Loading</Hint>
          ) : workspacesError ? (
            <ErrorNote message={workspacesError} onRetry={onRetryWorkspaces} className="px-2 py-1.5" />
          ) : workspaces.length === 0 ? (
            <Hint>No workspaces yet</Hint>
          ) : (
            <ul className="space-y-0.5">
              {workspaces.map((workspace) => {
                const isActive = workspace.path === activeWorkspacePath;
                return (
                  <li key={workspace.path}>
                    <button
                      type="button"
                      aria-current={isActive ? 'true' : undefined}
                      title={workspace.path}
                      onClick={() => onOpenWorkspace(workspace.path)}
                      className={`row ${isActive ? 'bg-raised' : ''}`}
                    >
                      <Folder />
                      <span className="truncate">{workspace.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        <Section
          title="Missions"
          action={
            <button
              type="button"
              onClick={onOpenNewMission}
              aria-label="New mission"
              title="New mission"
              className="icon-btn"
            >
              <Plus size={14} />
            </button>
          }
        >
          {missionsLoading ? (
            <Hint>Loading</Hint>
          ) : missionsError ? (
            <ErrorNote message={missionsError} onRetry={onRetryMissions} className="px-2 py-1.5" />
          ) : missions.length === 0 ? (
            <Hint>No missions yet</Hint>
          ) : (
            <ul className="space-y-0.5">
              {missions.map((mission) => (
                <li key={mission.id}>
                  <MissionRow
                    mission={mission}
                    current={mission.id === selectedMissionId}
                    onSelect={() => onSelectMission(mission.id)}
                  />
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          title="Agent squad"
          action={
            <button
              type="button"
              onClick={onRetryAgents}
              disabled={agentsLoading}
              aria-label="Refresh agents"
              title="Refresh agents"
              className="icon-btn"
            >
              <RefreshCw size={12} />
            </button>
          }
        >
          {agentsError ? (
            <ErrorNote message={agentsError} onRetry={onRetryAgents} className="px-2 py-1.5" />
          ) : agents.length === 0 ? (
            <Hint>{agentsLoading ? 'Loading' : 'No agents found'}</Hint>
          ) : (
            <ul className="space-y-0.5">
              {agents.map((agent) => (
                <AgentRow key={agent.id} agent={agent} engineName={engineName} />
              ))}
            </ul>
          )}
        </Section>
      </div>

      <footer className="px-2 pt-1 pb-3">
        <button
          type="button"
          onClick={onShowEngine}
          title="Show Local Brain"
          className="row h-9"
        >
          {engineError ? (
            <TriangleAlert size={14} className="mx-px text-ink" />
          ) : (
            <StatusDot state={engineState?.running ? 'on' : 'off'} />
          )}
          <span className="truncate">
            {engineError
              ? 'Local Brain unavailable'
              : engineState
                ? `${engineState.name} · ${engineState.status}`
                : 'Checking Local Brain'}
          </span>
        </button>
      </footer>
    </aside>
  );
}
