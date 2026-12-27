import {
  type FusePersonaConfig,
  type FusePersonaId,
  type MissionSession,
  type MissionStatus,
  STAGE_LABELS,
  type Workspace,
} from '@fuse/shared';
import {
  CircleCheck,
  CirclePause,
  Folder,
  type LucideIcon,
  Pencil,
  Plus,
  Settings,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { MISSION_STATUS_LABELS, formatIpcError, formatRelativeTime } from '../lib/format.ts';
import { PAGES, type Page, type PageEntry } from '../lib/pages.ts';
import { IS_MAC } from '../lib/platform.ts';
import type { Account } from '../lib/useAuth.ts';
import { ErrorNote } from './ErrorNote.tsx';
import { FuseLogo } from './FuseLogo.tsx';
import { SETTINGS_DRAWER_ID } from './SettingsDrawer.tsx';
import { StatusDot } from './StatusDot.tsx';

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

/** A row with a delete button on hover. The question replaces the row, so one click never deletes. */
function DeletableRow({
  name,
  deleteLabel,
  consequence,
  onDelete,
  children,
}: {
  name: string;
  deleteLabel: string;
  /** What goes and what stays, on hover. */
  consequence: string;
  onDelete: () => Promise<void>;
  children: ReactNode;
}) {
  const [step, setStep] = useState<'idle' | 'confirming' | 'deleting'>('idle');
  const [error, setError] = useState<string | null>(null);
  /** The keyboard returns to the delete button after a question, and only then. */
  const wasAsked = useRef(false);

  async function confirm() {
    setStep('deleting');
    setError(null);
    try {
      await onDelete();
    } catch (reason: unknown) {
      setError(formatIpcError(reason));
      setStep('idle');
    }
  }

  if (step !== 'idle') {
    return (
      <li>
        <div
          role="group"
          aria-label={`Delete ${name}?`}
          title={consequence}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && step === 'confirming') setStep('idle');
          }}
          className="row bg-raised pr-1"
        >
          <span role="status" className="mr-auto pl-6 text-ink">
            {step === 'deleting' ? 'Deleting' : 'Delete?'}
          </span>
          {step === 'confirming' && (
            <>
              <button type="button" onClick={() => void confirm()} className="btn h-6 rounded-md px-2 text-xs">
                Confirm
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => setStep('idle')}
                className="btn h-6 rounded-md px-2 text-xs"
              >
                Cancel
              </button>
            </>
          )}
        </div>
      </li>
    );
  }

  return (
    <li>
      <div className="group/row relative">
        {children}
        <button
          type="button"
          autoFocus={wasAsked.current}
          onClick={() => {
            wasAsked.current = true;
            setStep('confirming');
          }}
          aria-label={`${deleteLabel}: ${name}`}
          title={`${deleteLabel}. ${consequence}`}
          className="icon-btn absolute top-0.5 right-0.5 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
        >
          <Trash2 size={14} />
        </button>
      </div>
      {error && <ErrorNote message={error} className="px-2 py-1.5" />}
    </li>
  );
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
        <span className="shrink-0 font-mono text-micro text-mute group-hover/row:opacity-0 group-has-[.icon-btn:focus-visible]/row:opacity-0">
          {formatRelativeTime(mission.updatedAt)}
        </span>
      </span>
    </button>
  );
}

function PersonaRow({ persona, working }: { persona: FusePersonaConfig; working: boolean }) {
  return (
    <li className="row" title={persona.description}>
      <StatusDot state={working ? 'active' : 'on'} />
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="truncate text-ink">{persona.customName}</span>
        <span className="ml-auto shrink-0 text-xs">{working ? 'Active' : persona.roleLabel}</span>
      </span>
    </li>
  );
}

function AccountRow({ account: { name, email, avatarUrl }, onSignOut }: { account: Account; onSignOut: () => void }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return (
    <div className="mt-1 flex h-11 items-center gap-2 px-2">
      {avatarUrl && avatarUrl !== failedUrl ? (
        <img
          src={avatarUrl}
          alt=""
          // Google refuses a picture request that names the page it comes from.
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(avatarUrl)}
          className="size-7 shrink-0 rounded-md bg-raised object-cover"
        />
      ) : (
        <span
          aria-hidden="true"
          className="flex size-7 shrink-0 items-center justify-center rounded-md bg-raised text-xs font-medium uppercase"
        >
          {[...name][0]}
        </span>
      )}
      <span className="min-w-0 flex-1" title={email ?? name}>
        <span className="block truncate text-sm leading-4.5">{name}</span>
        {email !== null && email !== name && <span className="block truncate text-micro text-dim">{email}</span>}
      </span>
      <button type="button" onClick={onSignOut} className="btn h-7 px-2 text-xs">
        Sign out
      </button>
    </div>
  );
}

interface LeftRailProps {
  systemStatus: SystemStatus;

  page: Page;
  onOpenPage: (page: PageEntry['id']) => void;

  workspaces: Workspace[];
  workspacesLoading: boolean;
  workspacesError: string | null;
  activeWorkspacePath: string | null;
  addingWorkspace: boolean;
  onOpenWorkspace: (path: string) => void;
  onAddWorkspace: () => void;
  onDeleteWorkspace: (path: string) => Promise<void>;
  onRetryWorkspaces: () => void;

  /** Missions of the active workspace. */
  missions: MissionSession[];
  missionsLoading: boolean;
  missionsError: string | null;
  /** The mission on the canvas, or null. */
  selectedMissionId: string | null;
  onSelectMission: (missionId: string) => void;
  onDeleteMission: (missionId: string) => Promise<void>;
  onOpenNewMission: () => void;
  onRetryMissions: () => void;

  personas: FusePersonaConfig[];
  /** The personas that are writing or building now. */
  workingPersonas: ReadonlySet<FusePersonaId>;

  account: Account;
  onSignOut: () => void;
}

export function LeftRail({
  systemStatus,
  page,
  onOpenPage,
  workspaces,
  workspacesLoading,
  workspacesError,
  activeWorkspacePath,
  addingWorkspace,
  onOpenWorkspace,
  onAddWorkspace,
  onDeleteWorkspace,
  onRetryWorkspaces,
  missions,
  missionsLoading,
  missionsError,
  selectedMissionId,
  onSelectMission,
  onDeleteMission,
  onOpenNewMission,
  onRetryMissions,
  personas,
  workingPersonas,
  account,
  onSignOut,
}: LeftRailProps) {
  return (
    <aside aria-label="Pages, workspaces, missions, and personas" className="flex min-h-0 flex-col">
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
        <nav aria-label="Pages">
          <ul className="space-y-0.5">
            {PAGES.map(({ id, label, icon: Icon }) => (
              <li key={id}>
                <button
                  type="button"
                  aria-current={id === page ? 'page' : undefined}
                  onClick={() => onOpenPage(id)}
                  className={`row ${id === page ? 'bg-raised' : ''}`}
                >
                  <Icon />
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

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
                  <DeletableRow
                    key={workspace.path}
                    name={workspace.name}
                    deleteLabel="Delete workspace"
                    consequence="Removes it and its missions from Fuse. The folder stays on disk"
                    onDelete={() => onDeleteWorkspace(workspace.path)}
                  >
                    <button
                      type="button"
                      aria-current={isActive ? 'true' : undefined}
                      title={workspace.path}
                      onClick={() => onOpenWorkspace(workspace.path)}
                      className={`row pr-9 ${isActive ? 'bg-raised' : ''}`}
                    >
                      <Folder />
                      <span className="truncate">{workspace.name}</span>
                    </button>
                  </DeletableRow>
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
                <DeletableRow
                  key={mission.id}
                  name={mission.title}
                  deleteLabel="Delete mission"
                  consequence="Stops its build and deletes its history, worktree, and branch"
                  onDelete={() => onDeleteMission(mission.id)}
                >
                  <MissionRow
                    mission={mission}
                    current={mission.id === selectedMissionId}
                    onSelect={() => onSelectMission(mission.id)}
                  />
                </DeletableRow>
              ))}
            </ul>
          )}
        </Section>

        <Section
          title="Personas"
          action={
            <button
              type="button"
              popoverTarget={SETTINGS_DRAWER_ID}
              aria-label="Rename the personas"
              title="Rename the personas"
              className="icon-btn"
            >
              <Pencil size={12} />
            </button>
          }
        >
          <ul className="space-y-0.5">
            {personas.map((persona) => (
              <PersonaRow key={persona.id} persona={persona} working={workingPersonas.has(persona.id)} />
            ))}
          </ul>
        </Section>
      </div>

      <footer className="px-2 pt-1 pb-3">
        <button type="button" popoverTarget={SETTINGS_DRAWER_ID} title="Persona names and token usage" className="row h-9">
          <Settings size={14} className="mx-px" />
          Settings
        </button>
        <AccountRow account={account} onSignOut={onSignOut} />
      </footer>
    </aside>
  );
}
