import {
  type AgentRun,
  FUSE_PERSONA_IDS,
  type FuseOverview,
  type FusePersonaConfig,
  type FusePersonaId,
  LIFECYCLE_STAGES,
  type MissionSession,
  recentDays,
  STAGE_LABELS,
  STAGE_PERSONAS,
  type TokenUsageSummary,
  type Workspace,
} from '@fuse/shared';
import { Folder, MessageSquare, Plus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import {
  attentionLabel,
  formatEventTimestamp,
  formatNumber,
  formatRelativeTime,
  MISSION_STATUS_LABELS,
} from '../../lib/format.ts';
import { CommandDock } from '../CommandDock.tsx';
import { DotNumber } from '../DotNumber.tsx';
import { ErrorNote } from '../ErrorNote.tsx';
import { PillSelect } from '../PillSelect.tsx';
import { StatusDot } from '../StatusDot.tsx';

/** What a persona is doing now, and where. */
export interface PersonaWork {
  persona: FusePersonaId;
  mission: MissionSession;
  /** False while it writes a reply. */
  building: boolean;
}

const RUN_DAYS = 7;

/** The shade of each persona in a chart. It never changes with the numbers. */
const PERSONA_FILLS: Record<FusePersonaId, string> = { mentor: 'bg-ink', agent: 'bg-dim', bot: 'bg-mute' };

function Heading({ title, count, action }: { title: string; count?: number; action?: ReactNode }) {
  return (
    <div className="mb-2 flex h-7 items-center gap-2">
      <h2 className="font-medium">{title}</h2>
      {count !== undefined && count > 0 && <span className="font-mono text-xs text-dim">{formatNumber(count)}</span>}
      {action && <div className="ml-auto flex min-w-0">{action}</div>}
    </div>
  );
}

/** The first `limit` items, and a button for the rest. */
function LongList<T>({
  items,
  limit,
  className,
  children,
}: {
  items: T[];
  limit: number;
  className: string;
  children: (item: T) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ul className={className}>{(open ? items : items.slice(0, limit)).map(children)}</ul>
      {items.length > limit && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="btn mt-2">
          {open ? 'Show fewer' : `Show all ${formatNumber(items.length)}`}
        </button>
      )}
    </>
  );
}

function TokensByPersona({ usage, personas }: { usage: TokenUsageSummary; personas: FusePersonaConfig[] }) {
  return (
    <>
      <div aria-hidden="true" className="mt-5 flex h-2 gap-0.5 overflow-hidden rounded-full bg-well">
        {FUSE_PERSONA_IDS.filter((id) => usage.byPersona[id] > 0).map((id) => (
          <span key={id} className={`min-w-0.5 ${PERSONA_FILLS[id]}`} style={{ flex: `${usage.byPersona[id]} 0 0` }} />
        ))}
      </div>
      <ul aria-label="Tokens today by persona" className="mt-3 space-y-1 text-xs">
        {personas.map(({ id, customName }) => (
          <li key={id} className="flex h-5 items-center gap-2">
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-xs ${PERSONA_FILLS[id]}`} />
            <span className="min-w-0 truncate text-dim">{customName}</span>
            <span className="ml-auto font-mono">{formatNumber(usage.byPersona[id])}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** One bar per day. The number stands above its bar, so nothing here depends on a pointer. */
function RunsByDay({ days, runs }: { days: number[]; runs: AgentRun[] }) {
  const bars = days.slice(0, -1).map((start, index) => {
    const end = days[index + 1] ?? Infinity;
    const count = runs.filter(({ startedAt }) => startedAt >= start && startedAt < end).length;
    const isToday = index === days.length - 2;
    return { start, count, label: isToday ? 'Today' : new Date(start).toLocaleDateString('en-US', { weekday: 'short' }) };
  });
  const most = Math.max(1, ...bars.map(({ count }) => count));
  return (
    <ol aria-label="Runs by day" className="mt-4 grid grid-cols-7 gap-2 text-center text-micro">
      {bars.map(({ start, count, label }) => (
        <li key={start} className="flex flex-col">
          <span className={`order-1 font-mono ${count > 0 ? '' : 'text-dim'}`}>{formatNumber(count)}</span>
          <span aria-hidden="true" className="order-2 mt-0.5 flex h-14 items-end justify-center border-b border-line-strong">
            <span className="w-full max-w-6 rounded-t-sm bg-dim" style={{ height: `${(count / most) * 100}%` }} />
          </span>
          <span className="order-3 mt-1 text-dim">{label}</span>
        </li>
      ))}
    </ol>
  );
}

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse justify-end">
      <dt className="mt-0.5 text-xs text-dim">{label}</dt>
      <dd className="text-title font-bold">{formatNumber(value)}</dd>
    </div>
  );
}

/** A line in a list that opens its mission. */
function MissionLine({
  title,
  workspace,
  note,
  time,
  onOpen,
}: {
  title: string;
  /** Null where there is no room for it. */
  workspace: string | null;
  note: string;
  time: string;
  onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        title={title}
        className="flex h-10 w-full items-center gap-4 rounded-lg px-3 text-left transition-colors hover:bg-hover"
      >
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {workspace !== null && <span className="w-36 shrink-0 truncate text-xs text-dim">{workspace}</span>}
        <span className={`shrink-0 truncate text-xs ${workspace === null ? 'text-dim' : 'w-44'}`}>{note}</span>
        <span className="w-10 shrink-0 text-right font-mono text-xs text-dim">{time}</span>
      </button>
    </li>
  );
}

function MissionCard({
  mission,
  workspace,
  personaName,
  onOpen,
}: {
  mission: MissionSession;
  workspace: string;
  personaName: (id: FusePersonaId) => string;
  onOpen: () => void;
}) {
  const { title, stage, status } = mission;
  const reached = LIFECYCLE_STAGES.indexOf(stage);
  const total = LIFECYCLE_STAGES.length;
  const done = status === 'completed' ? total : reached;
  const involved = [...new Set(LIFECYCLE_STAGES.slice(0, reached + 1).map((id) => STAGE_PERSONAS[id]))];
  return (
    <li className="flex min-w-0">
      <button
        type="button"
        onClick={onOpen}
        className="card flex w-full min-w-0 flex-col p-4 text-left transition-colors hover:border-line-strong"
      >
        <span title={title} className="line-clamp-2 font-medium break-words">
          {title}
        </span>
        <span className="mt-1 w-full truncate text-xs text-dim">{workspace}</span>
        <span className="mt-3 mb-4 w-full truncate text-xs text-dim">{involved.map(personaName).join(', ')}</span>
        <span aria-hidden="true" className="mt-auto flex w-full gap-0.5">
          {LIFECYCLE_STAGES.map((id, index) => (
            <span key={id} className={`h-1 flex-1 rounded-full ${index < done ? 'bg-dim' : 'bg-well'}`} />
          ))}
        </span>
        <span className="mt-2 flex w-full items-center justify-between gap-2 text-xs">
          <span>{status === 'active' ? STAGE_LABELS[stage] : MISSION_STATUS_LABELS[status]}</span>
          <span className="text-dim">
            <span className="font-mono">
              {done}/{total}
            </span>{' '}
            stages
          </span>
        </span>
      </button>
    </li>
  );
}

function describeWork(work: PersonaWork[], working: boolean): string {
  const [first, ...others] = work;
  if (!first) return working ? 'Working' : 'Ready';
  const more = others.length > 0 ? `, and ${formatNumber(others.length)} more` : '';
  return `${first.building ? 'Building' : 'Writing a reply in'} ${first.mission.title}${more}`;
}

interface HomePageProps {
  missions: MissionSession[];
  missionsLoading: boolean;
  missionsError: string | null;
  onRetryMissions: () => void;
  workspaces: Workspace[];
  /** False while nobody knows how many there are. The figure is then left out. */
  workspacesKnown: boolean;
  overview: FuseOverview | null;
  overviewError: string | null;
  onRetryOverview: () => void;
  usage: TokenUsageSummary | null;
  usageError: string | null;
  onRetryUsage: () => void;
  personas: FusePersonaConfig[];
  workingPersonas: ReadonlySet<FusePersonaId>;
  work: PersonaWork[];
  /** The idea in progress. The idea screen shares it. */
  draft: string;
  onChangeDraft: (text: string) => void;
  onStartMission: () => void;
  /** `text` goes into the mission's box and is not sent. */
  onOpenMission: (missionId: string, text?: string) => void;
}

/** What Fuse has done, what it is doing, and what waits for the user, across all workspaces. */
export function HomePage({
  missions,
  missionsLoading,
  missionsError,
  onRetryMissions,
  workspaces,
  workspacesKnown,
  overview,
  overviewError,
  onRetryOverview,
  usage,
  usageError,
  onRetryUsage,
  personas,
  workingPersonas,
  work,
  draft,
  onChangeDraft,
  onStartMission,
  onOpenMission,
}: HomePageProps) {
  const [targetId, setTargetId] = useState('');
  const [workspaceFilter, setWorkspaceFilter] = useState('');

  if (missionsError !== null || overview === null || missionsLoading) {
    const error = missionsError ?? overviewError;
    return (
      <div className="flex-1 px-6 pt-8">
        <div className="mx-auto w-full max-w-[1040px]">
          {error !== null && !missionsLoading ? (
            <ErrorNote
              message={`Could not open Home: ${error}`}
              onRetry={missionsError === null ? onRetryOverview : onRetryMissions}
            />
          ) : (
            <p role="status" className="text-dim">
              Loading
            </p>
          )}
        </div>
      </div>
    );
  }

  const personaOf = (id: FusePersonaId) => personas.find((persona) => persona.id === id) ?? null;
  const personaName = (id: FusePersonaId) => personaOf(id)?.customName ?? '';
  const workspaceName = (path: string) => workspaces.find((workspace) => workspace.path === path)?.name ?? path;

  const { runs } = overview;
  const days = recentDays(RUN_DAYS, Date.now());
  const weekStart = days[0] ?? 0;
  const todayStart = days[RUN_DAYS - 1] ?? 0;
  const recentRuns = runs.filter(({ startedAt }) => startedAt >= weekStart);

  const byNewest = [...missions].sort((a, b) => b.updatedAt - a.updatedAt);
  const open = byNewest.filter(({ status }) => status !== 'completed');
  const finished = byNewest.filter(({ status }) => status === 'completed');
  const target = open.find(({ id }) => id === targetId) ?? null;

  const attention = new Map(overview.missions.map(({ missionId, attention: reason }) => [missionId, reason]));
  const waiting = missions
    .flatMap((mission) => {
      const reason = attention.get(mission.id);
      return reason ? [{ mission, reason }] : [];
    })
    .sort((a, b) => a.mission.updatedAt - b.mission.updatedAt);

  const doneToday = [
    ...finished
      .filter(({ updatedAt }) => updatedAt >= todayStart)
      .map(({ id, title, updatedAt }) => ({ key: id, missionId: id, title, note: 'Mission finished', at: updatedAt })),
    ...runs.flatMap(({ id, missionId, status, endedAt }) => {
      const mission = missions.find((candidate) => candidate.id === missionId);
      if (!mission || status !== 'succeeded' || endedAt === null || endedAt < todayStart) return [];
      return [{ key: id, missionId, title: mission.title, note: 'Run succeeded', at: endedAt }];
    }),
  ].sort((a, b) => b.at - a.at);

  const filter = workspaces.find(({ path }) => path === workspaceFilter) ?? null;
  const shown = [...open, ...finished].filter(
    ({ workspacePath }) => filter === null || workspacePath === filter.path,
  );

  return (
    <div className="zone-scroll edge-fade min-h-0 flex-1 px-4">
      <div className="mx-auto w-full max-w-[1040px] space-y-6 pt-6 pb-8">
        {overviewError !== null && (
          <ErrorNote message={`Could not refresh Home: ${overviewError}`} onRetry={onRetryOverview} />
        )}

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <section aria-label="Tokens today" className="card p-4 shadow-specular">
              <h2 className="mb-3 text-dim">Tokens today</h2>
              {usage ? (
                <>
                  <DotNumber value={usage.dailyTotalTokens} />
                  <TokensByPersona usage={usage} personas={personas} />
                </>
              ) : usageError !== null ? (
                <ErrorNote message={`Could not read the tokens: ${usageError}`} onRetry={onRetryUsage} />
              ) : (
                <p role="status" className="text-dim">
                  Loading
                </p>
              )}
            </section>
            <section aria-label={`Runs, ${RUN_DAYS} days`} className="card p-4 shadow-specular">
              <h2 className="mb-3 text-dim">Runs, {RUN_DAYS} days</h2>
              <DotNumber value={recentRuns.length} />
              <RunsByDay days={days} runs={recentRuns} />
            </section>
          </div>
          <dl className="card grid grid-cols-4 gap-4 px-4 py-3">
            <Figure label="Open missions" value={open.length} />
            <Figure label="Finished missions" value={finished.length} />
            <Figure label="All runs" value={runs.length} />
            {workspacesKnown && <Figure label="Workspaces" value={workspaces.length} />}
          </dl>
        </div>

        <CommandDock
          persona={target && personaOf(STAGE_PERSONAS[target.stage])}
          picker={
            <PillSelect
              label="Where the text goes"
              icon={target ? <MessageSquare size={12} className="mx-0.5" /> : <Plus size={12} className="mx-0.5" />}
              text={target?.title ?? 'New mission'}
              value={target?.id ?? ''}
              onChange={setTargetId}
            >
              <option value="">New mission</option>
              {open.map(({ id, title, workspacePath }) => (
                <option key={id} value={id} title={workspaceName(workspacePath)}>
                  {title}
                </option>
              ))}
            </PillSelect>
          }
          branch={null}
          hint={target ? 'Opens the mission. Nothing is sent' : 'Opens a new mission'}
          submitLabel={target ? 'Open' : 'Send'}
          draft={draft}
          onChangeDraft={onChangeDraft}
          onSubmit={(text) => {
            if (!target) return onStartMission();
            onChangeDraft('');
            onOpenMission(target.id, text);
          }}
          busy={false}
          working={false}
          stopping={false}
          onStop={() => {}}
        />

        <section aria-label="Needs you">
          <Heading title="Needs you" count={waiting.length} />
          {waiting.length === 0 ? (
            <p className="text-dim">Nothing waits for you</p>
          ) : (
            <LongList items={waiting} limit={5} className="card p-1">
              {({ mission, reason }) => (
                <MissionLine
                  key={mission.id}
                  title={mission.title}
                  workspace={workspaceName(mission.workspacePath)}
                  note={attentionLabel(reason, personaName)}
                  time={formatRelativeTime(mission.updatedAt)}
                  onOpen={() => onOpenMission(mission.id)}
                />
              )}
            </LongList>
          )}
        </section>

        <div className="grid grid-cols-2 gap-6">
          <section aria-label="Done today" className="min-w-0">
            <Heading title="Done today" count={doneToday.length} />
            {doneToday.length === 0 ? (
              <p className="text-dim">Nothing finished today</p>
            ) : (
              <LongList items={doneToday} limit={3} className="card p-1">
                {({ key, missionId, title, note, at }) => (
                  <MissionLine
                    key={key}
                    title={title}
                    workspace={null}
                    note={note}
                    time={formatEventTimestamp(at)}
                    onOpen={() => onOpenMission(missionId)}
                  />
                )}
              </LongList>
            )}
          </section>
          <section aria-label="Working now" className="min-w-0">
            <Heading title="Working now" />
            <ul className="card p-1">
              {personas.map(({ id, customName }) => {
                const working = workingPersonas.has(id);
                const text = describeWork(
                  work.filter(({ persona }) => persona === id),
                  working,
                );
                return (
                  <li key={id} className="flex h-10 items-center gap-2 px-3">
                    <StatusDot state={working ? 'active' : 'off'} />
                    <span className="max-w-40 shrink-0 truncate">{customName}</span>
                    <span title={text} className={`ml-auto min-w-0 truncate pl-2 text-xs ${working ? '' : 'text-dim'}`}>
                      {text}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <section aria-label="Missions">
          <Heading
            title="Missions"
            count={shown.length}
            action={
              workspaces.length > 1 && (
                <PillSelect
                  label="Workspace"
                  icon={<Folder size={12} className="mx-0.5" />}
                  text={filter?.name ?? 'All workspaces'}
                  value={filter?.path ?? ''}
                  onChange={setWorkspaceFilter}
                >
                  <option value="">All workspaces</option>
                  {workspaces.map(({ path, name }) => (
                    <option key={path} value={path} title={path}>
                      {name}
                    </option>
                  ))}
                </PillSelect>
              )
            }
          />
          {shown.length === 0 ? (
            <p className="text-dim">
              {missions.length === 0 ? 'No missions yet. Describe your first idea above' : 'No missions in this workspace'}
            </p>
          ) : (
            <LongList items={shown} limit={9} className="grid grid-cols-3 gap-3">
              {(mission) => (
                <MissionCard
                  key={mission.id}
                  mission={mission}
                  workspace={workspaceName(mission.workspacePath)}
                  personaName={personaName}
                  onOpen={() => onOpenMission(mission.id)}
                />
              )}
            </LongList>
          )}
        </section>
      </div>
    </div>
  );
}
