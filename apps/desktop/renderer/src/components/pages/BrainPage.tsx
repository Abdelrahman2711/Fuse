import {
  type DecisionRecord,
  FUSE_SKILLS,
  type FuseIpcApi,
  type FuseOverview,
  type FusePersonaConfig,
  type FuseSkillId,
  type MissionSession,
  STAGE_LABELS,
  type Workspace,
} from '@fuse/shared';
import { ChevronRight, X } from 'lucide-react';
import { type CSSProperties, useMemo, useState } from 'react';
import { BRAIN_KINDS, type BrainKind, type BrainNode, type BrainRegionId, buildBrainGraph, relatedTo } from '../../lib/brainGraph.ts';
import { attentionLabel, formatEventTimestamp, formatNumber, RUN_STATUS_LABELS } from '../../lib/format.ts';
import { PERSONA_COLORS } from '../../lib/personaColors.ts';
import { usePageData } from '../../lib/usePageData.ts';
import { BrainMap, type BrainRegionInfo } from '../brain/BrainMap.tsx';
import { KIND_LABELS, KIND_PLURALS, KindMark } from '../brain/KindMark.tsx';
import { ErrorNote } from '../ErrorNote.tsx';
import { PageWaiting, plural } from './parts.tsx';

const WORKSPACE_COLOR = '#aab2c2';
/** What a list next to the brain shows at once. */
const LIST_LIMIT = 40;

/** What the user looks for. Only one of them at a time, next to the search. */
type Lens = { by: 'kind'; kind: BrainKind } | { by: 'region'; region: BrainRegionId } | { by: 'gap'; gap: string } | null;

const sameLens = (a: Lens, b: Lens): boolean => JSON.stringify(a) === JSON.stringify(b);

interface BrainPageProps {
  api: FuseIpcApi;
  missions: MissionSession[];
  missionsLoading: boolean;
  workspaces: Workspace[];
  overview: FuseOverview | null;
  overviewError: string | null;
  onRetryOverview: () => void;
  personas: FusePersonaConfig[];
  onOpenMission: (missionId: string) => void;
  onOpenWorkspace: (path: string) => void;
  onOpenSkill: (id: FuseSkillId) => void;
  onOpenAgents: () => void;
}

/** Everything Fuse has on record, on a brain of dots. */
export function BrainPage({
  api,
  missions,
  missionsLoading,
  workspaces,
  overview,
  overviewError,
  onRetryOverview,
  personas,
  onOpenMission,
  onOpenWorkspace,
  onOpenSkill,
  onOpenAgents,
}: BrainPageProps) {
  const { data: decisions, error: decisionsError, reload } = usePageData<DecisionRecord[]>(api.listDecisions, missions);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lens, setLens] = useState<Lens>(null);
  const [search, setSearch] = useState('');
  const [drawable, setDrawable] = useState(true);

  const graph = useMemo(
    () =>
      overview &&
      decisions &&
      buildBrainGraph({
        missions,
        workspaces,
        runs: overview.runs,
        decisions,
        personaName: (id) => personas.find((persona) => persona.id === id)?.customName ?? '',
      }),
    [missions, workspaces, overview, decisions, personas],
  );
  const regions = useMemo(
    (): BrainRegionInfo[] => [
      { id: 'mentor', label: nameOf(personas, 'mentor'), color: PERSONA_COLORS.mentor, dots: [0.93, 0.7, 0.3] },
      { id: 'agent', label: nameOf(personas, 'agent'), color: PERSONA_COLORS.agent, dots: [0.3, 0.78, 0.6] },
      { id: 'bot', label: nameOf(personas, 'bot'), color: PERSONA_COLORS.bot, dots: [0.42, 0.66, 0.97] },
      { id: 'workspaces', label: 'Workspaces', color: WORKSPACE_COLOR, dots: [0.6, 0.64, 0.73] },
    ],
    [personas],
  );

  if (!graph || !overview || !decisions || missionsLoading) {
    const retry = () => {
      onRetryOverview();
      reload();
    };
    return <PageWaiting name="Brain" error={overviewError ?? decisionsError} onRetry={retry} />;
  }

  const waiting = overview.missions.filter(({ attention }) => attention !== null).map(({ missionId }) => `mission:${missionId}`);
  const settled = new Set(decisions.map(({ missionId }) => missionId));
  const gaps = [
    { id: 'waiting', label: 'Missions that wait for you', items: waiting },
    {
      id: 'unsettled',
      label: 'Missions with nothing settled',
      items: missions.filter(({ id, status }) => status !== 'completed' && !settled.has(id)).map(({ id }) => `mission:${id}`),
    },
    { id: 'failed', label: 'Runs that failed', items: overview.runs.filter(({ status }) => status === 'failed').map(({ id }) => `run:${id}`) },
  ].map((gap) => ({ ...gap, items: gap.items.filter((id) => graph.nodes.some((node) => node.id === id)) }));

  const selected = graph.nodes.find(({ id }) => id === selectedId) ?? null;
  const words = search.trim().toLowerCase();
  const matches = (node: BrainNode): boolean => {
    if (words && !`${node.label} ${detailOf(node)}`.toLowerCase().includes(words)) return false;
    switch (lens?.by) {
      case 'kind':
        return node.kind === lens.kind;
      case 'region':
        return node.regionId === lens.region;
      case 'gap':
        return gaps.find(({ id }) => id === lens.gap)?.items.includes(node.id) ?? false;
      default:
        return true;
    }
  };
  const filtered = words || lens ? graph.nodes.filter(matches) : null;
  const lit = selected ? relatedTo(selected.id, graph.links) : filtered && new Set(filtered.map(({ id }) => id));
  const listed = selected ? graph.nodes.filter(({ id }) => id !== selected.id && lit?.has(id)) : filtered;

  /** The text behind an item: what was decided, or what became of it. */
  function detailOf({ id, kind, missionId }: BrainNode): string {
    switch (kind) {
      case 'decision':
        return decisions?.find((item) => id === `decision:${item.missionId}:${item.checkpointId}`)?.decisions.join('\n') ?? '';
      case 'mission': {
        const mission = missions.find((item) => item.id === missionId);
        const reason = overview?.missions.find((item) => item.missionId === missionId)?.attention;
        const next = reason ? attentionLabel(reason, (persona) => nameOf(personas, persona)) : null;
        return mission ? [`${STAGE_LABELS[mission.stage]} stage`, next].filter(Boolean).join('\n') : '';
      }
      case 'run': {
        const run = overview?.runs.find((item) => id === `run:${item.id}`);
        return run ? `${RUN_STATUS_LABELS[run.status]}, ${formatEventTimestamp(run.startedAt)}` : '';
      }
      case 'skill':
        return FUSE_SKILLS.find((skill) => id === `skill:${skill.id}`)?.summary ?? '';
      case 'persona':
        return personas.find((persona) => id === `persona:${persona.id}`)?.description ?? '';
      case 'workspace':
        return id.slice('workspace:'.length);
    }
  }

  function open(node: BrainNode) {
    if (node.missionId !== null) return onOpenMission(node.missionId);
    if (node.kind === 'workspace') return onOpenWorkspace(node.id.slice('workspace:'.length));
    if (node.kind === 'persona') return onOpenAgents();
    const skill = FUSE_SKILLS.find(({ id }) => node.id === `skill:${id}`);
    if (skill) onOpenSkill(skill.id);
  }

  const pick = (next: Lens) => {
    setSelectedId(null);
    setLens(sameLens(lens, next) ? null : next);
  };
  const colorOf = (node: BrainNode) =>
    ({ '--item': regions.find(({ id }) => id === node.regionId)?.color }) as CSSProperties;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_304px]">
      <div className="relative min-h-0 min-w-0">
        {drawable ? (
          <BrainMap
            graph={graph}
            regions={regions}
            lit={lit}
            selectedId={selected?.id ?? null}
            onSelect={setSelectedId}
            onPickRegion={(region) => pick({ by: 'region', region })}
            onUnavailable={() => setDrawable(false)}
          />
        ) : (
          <p className="grid h-full place-items-center px-8 text-center text-dim">
            This computer cannot draw the brain. Everything on it is in the list on the right
          </p>
        )}
      </div>

      <aside aria-label="On the brain" className="min-h-0 overflow-y-auto py-4 pr-3">
        <div className="card p-4.5">
          <h2 className="text-[15px]/5 font-medium">Brain</h2>
          <p className="mt-0.5 text-xs text-dim">Everything Fuse has on record, by who works with it</p>
          {(overviewError ?? decisionsError) !== null && (
            <ErrorNote message={`Could not refresh: ${overviewError ?? decisionsError}`} onRetry={reload} className="mt-3" />
          )}
          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setSelectedId(null);
            }}
            aria-label="Find on the brain"
            placeholder="Find on the brain"
            className="field mt-3"
          />

          {selected ? (
            <section aria-label="Selected item" aria-live="polite" className="mt-4">
              <div className="flex items-start gap-2.5" style={colorOf(selected)}>
                <span className="mt-1 grid size-4 place-items-center">
                  <KindMark kind={selected.kind} />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-medium break-words">{selected.label}</h3>
                  <p className="text-xs text-dim">{KIND_LABELS[selected.kind]}</p>
                </div>
                <button type="button" aria-label="Close" title="Close" onClick={() => setSelectedId(null)} className="icon-btn">
                  <X size={14} />
                </button>
              </div>
              <p className="mt-2 max-h-48 overflow-y-auto break-words whitespace-pre-line text-dim">{detailOf(selected)}</p>
              <button type="button" onClick={() => open(selected)} className="btn mt-3">
                {selected.missionId === null ? 'Open' : 'Open the mission'}
                <ChevronRight size={14} />
              </button>
            </section>
          ) : (
            <>
              <h3 className="mt-4 mb-1.5 text-xs text-dim">Show only</h3>
              <div className="grid grid-cols-2 gap-1.5">
                {BRAIN_KINDS.map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={lens?.by === 'kind' && lens.kind === kind}
                    onClick={() => pick({ by: 'kind', kind })}
                    className="flex h-9 min-w-0 items-center gap-1 rounded-[10px] border border-line px-1.5 text-xs transition-colors hover:border-line-strong aria-pressed:border-accent-deep aria-pressed:bg-raised"
                  >
                    <span className="grid size-4 shrink-0 place-items-center">
                      <KindMark kind={kind} />
                    </span>
                    <span className="truncate">{KIND_PLURALS[kind]}</span>
                    <span className="ml-auto font-medium">{formatNumber(graph.nodes.filter((node) => node.kind === kind).length)}</span>
                  </button>
                ))}
              </div>
              <h3 className="mt-4 mb-1 text-xs text-dim">Worth a look</h3>
              <ul className="-mx-2">
                {gaps.map(({ id, label, items }) => (
                  <li key={id}>
                    <button
                      type="button"
                      disabled={items.length === 0}
                      aria-pressed={lens?.by === 'gap' && lens.gap === id}
                      onClick={() => pick({ by: 'gap', gap: id })}
                      className="row disabled:cursor-default aria-pressed:border-accent-deep aria-pressed:bg-raised"
                    >
                      <span className={items.length > 0 ? 'text-ink' : ''}>{label}</span>
                      <span className="ml-auto">{formatNumber(items.length)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {listed && (
            <section aria-label={selected ? 'Belongs together' : 'Found'} className="mt-4 border-t border-line pt-3">
              <h3 className="mb-1 text-xs text-dim">
                {selected ? 'Belongs together' : listed.length === 0 ? 'Nothing found' : plural(listed.length, 'item')}
              </h3>
              <ul className="-mx-2">
                {listed.slice(0, LIST_LIMIT).map((node) => (
                  <li key={node.id}>
                    <button type="button" onClick={() => setSelectedId(node.id)} title={node.label} className="row" style={colorOf(node)}>
                      <span className="grid size-4 shrink-0 place-items-center">
                        <KindMark kind={node.kind} />
                      </span>
                      <span className="truncate text-ink">{node.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {listed.length > LIST_LIMIT && (
                <p className="mt-1 text-xs text-dim">And {formatNumber(listed.length - LIST_LIMIT)} more. Search to find one</p>
              )}
            </section>
          )}
          {!listed && (
            <p className="mt-4 text-xs text-dim">
              Each large dot is an item, and the small dots around it belong to it. Workspaces sit at the lower back
              {graph.hidden > 0 && `. ${plural(graph.hidden, 'older record')} not shown`}
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}

const nameOf = (personas: FusePersonaConfig[], id: FusePersonaConfig['id']): string =>
  personas.find((persona) => persona.id === id)?.customName ?? '';
