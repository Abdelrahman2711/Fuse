import {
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
import { useState } from 'react';
import {
  attentionLabel,
  formatEventTimestamp,
  formatNumber,
  formatRelativeTime,
  MISSION_STATUS_LABELS,
} from '../../lib/format.ts';
import { PERSONA_COLORS } from '../../lib/personaColors.ts';
import { CommandDock } from '../CommandDock.tsx';
import { DotNumber } from '../DotNumber.tsx';
import { ErrorNote } from '../ErrorNote.tsx';
import { BotAvatar } from '../personas/BotAvatar.tsx';
import { PillSelect } from '../PillSelect.tsx';
import { StatusDot } from '../StatusDot.tsx';
import { CardHead, DayColumns, LongList, PageFrame, PageWaiting, plural, runColumns } from './parts.tsx';

/** What a persona is doing now, and where. */
export interface PersonaWork {
  persona: FusePersonaId;
  mission: MissionSession;
  /** False while it writes a reply. */
  building: boolean;
}

const RUN_DAYS = 7;

export function describeWork(work: PersonaWork[], working: boolean): string {
  const [first, ...others] = work;
  if (!first) return working ? 'Working' : 'Ready';
  const more = others.length > 0 ? `, and ${formatNumber(others.length)} more` : '';
  return `${first.building ? 'Building' : 'Writing a reply in'} ${first.mission.title}${more}`;
}

function TokensByPersona({ usage, personas }: { usage: TokenUsageSummary; personas: FusePersonaConfig[] }) {
  return (
    <>
      <div aria-hidden="true" className="mt-5 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-well">
        {personas
          .filter(({ id }) => usage.byPersona[id] > 0)
          .map(({ id }) => (
            <span
              key={id}
              className="min-w-1"
              style={{ flex: `${usage.byPersona[id]} 0 0`, background: PERSONA_COLORS[id] }}
            />
          ))}
      </div>
      <ul aria-label="Tokens today by agent" className="mt-3 space-y-0.5 text-left text-xs">
        {personas.map(({ id, customName }) => (
          <li key={id} className="flex h-5 items-center gap-2">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-xs" style={{ background: PERSONA_COLORS[id] }} />
            <span className="min-w-0 truncate text-dim">{customName}</span>
            <span className="ml-auto">{formatNumber(usage.byPersona[id])}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse justify-end">
      <dt className="mt-1.5 text-xs text-dim">{label}</dt>
      <dd>
        <DotNumber value={value} pitch={4} />
      </dd>
    </div>
  );
}

/** A line in a list that opens its mission. */
function MissionLine({
  title,
  note,
  time,
  onOpen,
}: {
  title: string;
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
        className="flex w-full items-center gap-3 rounded-[10px] px-2 py-2 text-left transition-colors hover:bg-hover"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{title}</span>
          <span className="block truncate text-xs text-dim">{note}</span>
        </span>
        <span className="shrink-0 text-xs text-dim">{time}</span>
      </button>
    </li>
  );
}

function MissionProgress({
  mission,
  workspace,
  onOpen,
}: {
  mission: MissionSession;
  workspace: string;
  onOpen: () => void;
}) {
  const { title, stage, status } = mission;
  const total = LIFECYCLE_STAGES.length;
  const done = status === 'completed' ? total : LIFECYCLE_STAGES.indexOf(stage);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        title={title}
        className="block w-full rounded-[10px] p-2 text-left transition-colors hover:bg-hover"
      >
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
          <span className="shrink-0 text-xs text-dim">
            {status === 'active' ? STAGE_LABELS[stage] : MISSION_STATUS_LABELS[status]}
          </span>
        </span>
        <span className="mt-0.5 block truncate text-xs text-dim">{workspace}</span>
        <span className="sr-only">
          {done} of {total} stages done
        </span>
        <span aria-hidden="true" className="mt-2 flex gap-0.5">
          {LIFECYCLE_STAGES.map((id, index) => (
            <span
              key={id}
              className={`h-1 flex-1 rounded-full ${index < done ? 'bg-accent' : index === done ? 'bg-accent-deep' : 'bg-line'}`}
            />
          ))}
        </span>
      </button>
    </li>
  );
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
  onOpenAgents: () => void;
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
  onOpenAgents,
}: HomePageProps) {
  const [targetId, setTargetId] = useState('');
  const [workspaceFilter, setWorkspaceFilter] = useState('');

  if (missionsError !== null || overview === null || missionsLoading) {
    return (
      <PageWaiting
        name="Home"
        error={missionsLoading ? null : (missionsError ?? overviewError)}
        onRetry={missionsError === null ? onRetryOverview : onRetryMissions}
      />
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
    <div className="relative flex min-h-0 flex-1 flex-col">
      <PageFrame
        title="Home"
        note={
          <span className="flex flex-wrap gap-2">
            <span className={`badge ${waiting.length > 0 ? 'badge-warn' : ''}`}>
              {waiting.length === 0 ? 'Nothing waits for you' : `${plural(waiting.length, 'mission')} ${waiting.length === 1 ? 'needs' : 'need'} you`}
            </span>
            <span className={`badge ${workingPersonas.size > 0 ? 'badge-ok' : ''}`}>
              {workingPersonas.size === 0 ? 'Agents ready' : `${plural(workingPersonas.size, 'agent')} working`}
            </span>
          </span>
        }
      >
        {overviewError !== null && (
          <ErrorNote message={`Could not refresh Home: ${overviewError}`} onRetry={onRetryOverview} className="mb-4" />
        )}
        {/* The space at the end lets the last card scroll out from under the message box. */}
        <div className="grid grid-cols-2 items-start gap-3.5 pb-32 @5xl:grid-cols-[276px_minmax(0,1fr)_276px]">
          <div className="grid min-w-0 grid-cols-1 gap-3.5">
            <section aria-label="Agents" className="card p-4.5">
              <CardHead title="Agents" note={workingPersonas.size === 0 ? 'All ready' : `${formatNumber(workingPersonas.size)} working`} />
              <ul className="-mx-2">
                {personas.map(({ id, customName }) => {
                  const working = workingPersonas.has(id);
                  const text = describeWork(
                    work.filter(({ persona }) => persona === id),
                    working,
                  );
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        onClick={onOpenAgents}
                        className="flex w-full items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left transition-colors hover:bg-hover"
                      >
                        <BotAvatar persona={id} size={40} lit={working} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{customName}</span>
                          <span title={text} className="flex items-center gap-1 text-xs text-dim">
                            <StatusDot state={working ? 'active' : 'off'} />
                            <span className="truncate">{text}</span>
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
            <section aria-label="Done today" className="card p-4.5">
              <CardHead title="Done today" />
              {doneToday.length === 0 ? (
                <p className="text-dim">Nothing finished today</p>
              ) : (
                <LongList items={doneToday} limit={3} className="-mx-2">
                  {({ key, missionId, title, note, at }) => (
                    <MissionLine
                      key={key}
                      title={title}
                      note={note}
                      time={formatEventTimestamp(at)}
                      onOpen={() => onOpenMission(missionId)}
                    />
                  )}
                </LongList>
              )}
            </section>
          </div>

          <div className="order-first col-span-2 grid min-w-0 grid-cols-1 gap-3.5 @5xl:order-none @5xl:col-span-1">
            <div className="grid grid-cols-2 gap-3.5">
              <section aria-label="Tokens today" className="card card-hero p-4.5">
                <CardHead title="Tokens today" />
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
              <section aria-label={`Runs, ${RUN_DAYS} days`} className="card card-hero p-4.5">
                <CardHead title={`Runs, ${RUN_DAYS} days`} />
                <DotNumber value={recentRuns.length} />
                <div className="mt-3">
                  <DayColumns label="Runs by day" columns={runColumns(days, recentRuns)} height={56} />
                </div>
              </section>
            </div>
            <dl className="grid grid-cols-4 gap-4 px-2 py-2">
              <Figure label="open missions" value={open.length} />
              <Figure label="finished" value={finished.length} />
              <Figure label="runs in total" value={runs.length} />
              {workspacesKnown && <Figure label="workspaces" value={workspaces.length} />}
            </dl>
            <section aria-label="Needs you" className="card p-4.5">
              <CardHead title="Needs you" note={waiting.length === 0 ? undefined : 'Longest wait first'} />
              {waiting.length === 0 ? (
                <p className="text-dim">Nothing waits for you</p>
              ) : (
                <LongList items={waiting} limit={5} className="-mx-2">
                  {({ mission, reason }) => (
                    <li key={mission.id} className="flex items-center gap-3 px-2 py-2">
                      <span className="min-w-0 flex-1">
                        <span title={mission.title} className="block truncate font-medium">
                          {mission.title}
                        </span>
                        <span className="block truncate text-xs text-dim">
                          {attentionLabel(reason, personaName)} · {workspaceName(mission.workspacePath)}, {formatRelativeTime(mission.updatedAt)}
                        </span>
                      </span>
                      <button
                        type="button"
                        aria-label={`Open ${mission.title}`}
                        onClick={() => onOpenMission(mission.id)}
                        className="btn"
                      >
                        Open
                      </button>
                    </li>
                  )}
                </LongList>
              )}
            </section>
          </div>

          <section aria-label="Missions" className="card min-w-0 p-4.5">
            <CardHead title="Missions" note={formatNumber(shown.length)} />
            {workspaces.length > 1 && (
              <div className="mb-2 flex">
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
              </div>
            )}
            {shown.length === 0 ? (
              <p className="text-dim">
                {missions.length === 0 ? 'No missions yet. Describe your first idea below' : 'No missions in this workspace'}
              </p>
            ) : (
              <LongList items={shown} limit={6} className="-mx-2">
                {(mission) => (
                  <MissionProgress
                    key={mission.id}
                    mission={mission}
                    workspace={workspaceName(mission.workspacePath)}
                    onOpen={() => onOpenMission(mission.id)}
                  />
                )}
              </LongList>
            )}
          </section>
        </div>
      </PageFrame>

      <div className="absolute bottom-4 left-1/2 z-10 w-[min(640px,calc(100%-40px))] -translate-x-1/2">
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
      </div>
    </div>
  );
}
