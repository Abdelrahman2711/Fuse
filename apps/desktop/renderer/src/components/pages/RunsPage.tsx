import {
  type AgentRun,
  type AgentStreamEvent,
  type FuseIpcApi,
  type FuseOverview,
  type FusePersonaId,
  type MissionSession,
  recentDays,
  type RunStatus,
  type Workspace,
} from '@fuse/shared';
import { ChevronDown, ChevronRight, Folder } from 'lucide-react';
import { useId, useState } from 'react';
import {
  formatDuration,
  formatEventTimestamp,
  formatNumber,
  RUN_STATUS_LABELS,
  runnerLabel,
} from '../../lib/format.ts';
import { useRunRecord } from '../../lib/useRunRecord.ts';
import { DotNumber } from '../DotNumber.tsx';
import { ErrorNote } from '../ErrorNote.tsx';
import { PromptText } from '../execution/DirectorPanel.tsx';
import { StreamOutputCard } from '../execution/StreamOutputCard.tsx';
import { PillSelect } from '../PillSelect.tsx';
import { CardHead, DayColumns, PageFrame, PageWaiting, plural, RunBadge, runColumns, Segments } from './parts.tsx';

const DAYS = 7;
const PAGE = 20;

const RESULT_COLORS: Record<RunStatus, string> = {
  succeeded: 'var(--color-ok)',
  failed: 'var(--color-bad)',
  cancelled: 'var(--color-mute)',
  running: 'var(--color-accent)',
};
const RESULTS = ['succeeded', 'failed', 'cancelled', 'running'] as const;

/** The order, the prompt, and the output of one run. Read when it is opened. */
function RunDetails({
  api,
  run,
  live,
  personaName,
  onOpenMission,
}: {
  api: FuseIpcApi;
  run: AgentRun;
  live: AgentStreamEvent[] | undefined;
  personaName: (id: FusePersonaId) => string;
  onOpenMission: () => void;
}) {
  const { record, events, error, reload } = useRunRecord(api, run, live);
  const [promptOpen, setPromptOpen] = useState(false);
  if (record === null) {
    return error !== null ? (
      <ErrorNote message={`Could not read the run: ${error}`} onRetry={() => void reload()} />
    ) : (
      <p role="status" className="text-dim">
        Loading
      </p>
    );
  }
  return (
    <div className="space-y-4">
      {record.dispatch && (
        <>
          <div>
            <h4 className="text-xs text-dim">You asked</h4>
            <p className="mt-0.5 break-words whitespace-pre-line">{record.dispatch.order}</p>
          </div>
          <div>
            <h4 className="text-xs text-dim">The plan</h4>
            <p className="mt-0.5 break-words">{record.dispatch.summary}</p>
          </div>
        </>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={onOpenMission} className="btn">
          Open the mission
        </button>
        {record.dispatch && (
          <button type="button" aria-expanded={promptOpen} onClick={() => setPromptOpen(!promptOpen)} className="btn">
            {promptOpen ? 'Hide the prompt' : 'Show the prompt'}
          </button>
        )}
      </div>
      {promptOpen && record.dispatch && <PromptText text={record.dispatch.enginePrompt} />}
      <StreamOutputCard runnerLabel={runnerLabel(run, personaName)} run={run} events={events} />
    </div>
  );
}

interface RunsPageProps {
  api: FuseIpcApi;
  overview: FuseOverview | null;
  overviewError: string | null;
  onRetryOverview: () => void;
  missions: MissionSession[];
  workspaces: Workspace[];
  /** The steps of the runs since the window opened, by run. */
  live: Readonly<Record<string, AgentStreamEvent[]>>;
  personaName: (id: FusePersonaId) => string;
  onOpenMission: (missionId: string) => void;
}

/** Every build, with its order, its prompt, and its output. */
export function RunsPage({
  api,
  overview,
  overviewError,
  onRetryOverview,
  missions,
  workspaces,
  live,
  personaName,
  onOpenMission,
}: RunsPageProps) {
  const [result, setResult] = useState<RunStatus | 'all'>('all');
  const [workspacePath, setWorkspacePath] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const detailsId = useId();
  if (overview === null) return <PageWaiting name="Runs" error={overviewError} onRetry={onRetryOverview} />;

  const { runs } = overview;
  const days = recentDays(DAYS, Date.now());
  const recent = runs.filter(({ startedAt }) => startedAt >= (days[0] ?? 0));
  const missionOf = new Map(missions.map((mission) => [mission.id, mission]));
  const workspaceName = (path: string) => workspaces.find((workspace) => workspace.path === path)?.name ?? path;
  const counts = RESULTS.map((status) => ({ status, count: runs.filter((run) => run.status === status).length })).filter(
    ({ count }) => count > 0,
  );
  const filterName = workspaces.find(({ path }) => path === workspacePath)?.name;
  const shown = runs.filter(
    ({ status, missionId }) =>
      (result === 'all' || status === result) &&
      (filterName === undefined || missionOf.get(missionId)?.workspacePath === workspacePath),
  );

  return (
    <PageFrame
      title="Runs"
      note={runs.length === 0 ? 'A run is one build by an agent' : `${plural(runs.length, 'run')} in ${plural(new Set(runs.map(({ missionId }) => missionId)).size, 'mission')}`}
    >
      {overviewError !== null && (
        <ErrorNote message={`Could not refresh Runs: ${overviewError}`} onRetry={onRetryOverview} className="mb-4" />
      )}
      {runs.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="font-medium">No runs yet</p>
          <p className="mt-1 text-dim">Lock the spec of a mission and allow the build. Its runs are listed here then</p>
        </div>
      ) : (
        <>
          <div className="grid gap-4 @3xl:grid-cols-2">
            <section aria-label="Results" className="card p-4.5">
              <CardHead title="All runs" />
              <DotNumber value={runs.length} />
              <div aria-hidden="true" className="mt-6 flex h-2 gap-0.5 overflow-hidden rounded-full">
                {counts.map(({ status, count }) => (
                  <span key={status} className="min-w-1" style={{ flex: `${count} 0 0`, background: RESULT_COLORS[status] }} />
                ))}
              </div>
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs">
                {counts.map(({ status, count }) => (
                  <li key={status} className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="size-2 rounded-xs" style={{ background: RESULT_COLORS[status] }} />
                    <span className="text-dim">{RUN_STATUS_LABELS[status]}</span>
                    {formatNumber(count)}
                  </li>
                ))}
              </ul>
            </section>
            <section aria-label={`Runs, ${DAYS} days`} className="card p-4.5">
              <CardHead title={`Last ${DAYS} days`} note={plural(recent.length, 'run')} />
              <DayColumns label="Runs by day" columns={runColumns(days, recent)} height={84} />
            </section>
          </div>

          <section aria-label="List of runs" className="mt-4">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Segments
                label="Result"
                value={result}
                onChange={(next) => {
                  setResult(next);
                  setLimit(PAGE);
                }}
                options={[{ value: 'all', label: 'All' }, ...counts.map(({ status }) => ({ value: status, label: RUN_STATUS_LABELS[status] }))]}
              />
              {workspaces.length > 1 && (
                <PillSelect
                  label="Workspace"
                  icon={<Folder size={12} className="mx-0.5" />}
                  text={filterName ?? 'All workspaces'}
                  value={filterName === undefined ? '' : workspacePath}
                  onChange={setWorkspacePath}
                >
                  <option value="">All workspaces</option>
                  {workspaces.map(({ path, name }) => (
                    <option key={path} value={path} title={path}>
                      {name}
                    </option>
                  ))}
                </PillSelect>
              )}
            </div>
            {shown.length === 0 ? (
              <p className="card p-6 text-center text-dim">No runs like that</p>
            ) : (
              <ul className="card p-1.5">
                {shown.slice(0, limit).map((run) => {
                  const mission = missionOf.get(run.missionId);
                  const open = run.id === openId;
                  return (
                    <li key={run.id}>
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-controls={open ? detailsId : undefined}
                        onClick={() => setOpenId(open ? null : run.id)}
                        className="grid h-11 w-full grid-cols-[16px_minmax(0,1fr)_128px_92px_110px_72px] items-center gap-3 rounded-[14px] px-3 text-left transition-colors hover:bg-hover"
                      >
                        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        <span className="truncate" title={mission?.title}>
                          {mission?.title}
                        </span>
                        <span className="truncate text-xs text-dim">{mission && workspaceName(mission.workspacePath)}</span>
                        <span>
                          <RunBadge status={run.status} />
                        </span>
                        <span className="text-xs text-dim">{formatEventTimestamp(run.startedAt)}</span>
                        <span className="text-right text-xs text-dim">
                          {run.endedAt !== null && formatDuration(run.endedAt - run.startedAt)}
                        </span>
                      </button>
                      {open && (
                        <div id={detailsId} className="px-10 pt-2 pb-5">
                          <RunDetails
                            api={api}
                            run={run}
                            live={live[run.id]}
                            personaName={personaName}
                            onOpenMission={() => onOpenMission(run.missionId)}
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {shown.length > limit && (
              <button type="button" onClick={() => setLimit(limit + PAGE)} className="btn mt-3">
                Show {formatNumber(Math.min(PAGE, shown.length - limit))} more
              </button>
            )}
          </section>
        </>
      )}
    </PageFrame>
  );
}
