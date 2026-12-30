import {
  FUSE_PERSONA_IDS,
  FUSE_SKILLS,
  type FuseIpcApi,
  type FuseOverview,
  type FusePersonaConfig,
  type FusePersonaId,
  type FuseSkillId,
  type MissionSession,
  STAGE_LABELS,
  STAGE_PERSONAS,
} from '@fuse/shared';
import { ChevronRight, Pencil } from 'lucide-react';
import { useCallback, useState } from 'react';
import { formatNumber } from '../../lib/format.ts';
import { PERSONA_COLORS } from '../../lib/personaColors.ts';
import { usePageData } from '../../lib/usePageData.ts';
import { DotNumber } from '../DotNumber.tsx';
import { ErrorNote } from '../ErrorNote.tsx';
import { BotAvatar } from '../personas/BotAvatar.tsx';
import { SETTINGS_DRAWER_ID } from '../SettingsDrawer.tsx';
import { StatusDot } from '../StatusDot.tsx';
import { describeWork, type PersonaWork } from './HomePage.tsx';
import { LongList, PageFrame, PageWaiting, plural } from './parts.tsx';

const DAYS = 7;

/** The wheel is drawn in these units, and shown as large as the page allows. */
const WIDTH = 860;
const HEIGHT = 600;
const CENTER = { x: WIDTH / 2, y: HEIGHT / 2 };
const RIM = 246;
const HUB = 64;
/** The middle of each sector, in radians, clockwise from the right. The Mentor comes first, at the upper left. */
const SECTORS: Record<FusePersonaId, number> = { mentor: (-150 * Math.PI) / 180, agent: (-30 * Math.PI) / 180, bot: Math.PI / 2 };
const HALF_SECTOR = (57 * Math.PI) / 180;

const point = (angle: number, radius: number) => ({
  x: CENTER.x + Math.cos(angle) * radius,
  y: CENTER.y + Math.sin(angle) * radius,
});
const onPath = (angle: number, radius: number): string => {
  const { x, y } = point(angle, radius);
  return `${x.toFixed(1)} ${y.toFixed(1)}`;
};
const arc = (from: number, to: number, radius: number, sweep: 0 | 1 = 1): string =>
  `${onPath(from, radius)}A${radius} ${radius} 0 0 ${sweep} ${onPath(to, radius)}`;
const place = ({ x, y }: { x: number; y: number }) => ({ left: `${(x / WIDTH) * 100}%`, top: `${(y / HEIGHT) * 100}%` });

/** Every agent in its own sector, with its skills on the rim. */
function Wheel({
  personas,
  workingPersonas,
  answers,
  selected,
  onSelect,
  onOpenSkill,
}: {
  personas: FusePersonaConfig[];
  workingPersonas: ReadonlySet<FusePersonaId>;
  /** In the last seven days. Null until they were read. */
  answers: Record<FusePersonaId, number> | null;
  selected: FusePersonaId;
  onSelect: (id: FusePersonaId) => void;
  onOpenSkill: (id: FuseSkillId) => void;
}) {
  const total = answers && FUSE_PERSONA_IDS.reduce((sum, id) => sum + answers[id], 0);
  return (
    <div className="@container relative mx-auto aspect-[860/600] w-full max-w-[900px]">
      <svg aria-hidden="true" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="absolute inset-0 size-full" fill="none">
        {personas.map(({ id }) => {
          const middle = SECTORS[id];
          const [from, to] = [middle - HALF_SECTOR, middle + HALF_SECTOR];
          const working = workingPersonas.has(id);
          return (
            <g key={id} style={{ color: PERSONA_COLORS[id] }}>
              <path
                d={`M${arc(from, to, RIM)}L${arc(to, from, HUB + 14, 0)}Z`}
                fill="currentColor"
                opacity={id === selected ? 0.13 : 0.05}
                className="transition-opacity"
              />
              <path d={`M${arc(from, to, RIM)}`} stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
              <path d={`M${arc(from, to, HUB + 7)}`} stroke="currentColor" strokeWidth={4} />
              <path
                d={`M${onPath(middle, HUB + 14)}L${onPath(middle, RIM * 0.47)}`}
                className={working ? 'wheel-live' : 'stroke-line-strong'}
                strokeWidth={working ? 3 : 1.5}
              />
              {skillsOf(id).map(({ skill, angle }) => (
                <path
                  key={skill.id}
                  d={`M${onPath(middle, RIM * 0.72)}Q${onPath(middle + (angle - middle) * 0.35, RIM * 0.85)} ${onPath(angle, RIM * 0.93)}`}
                  className="stroke-line-strong"
                />
              ))}
            </g>
          );
        })}
      </svg>

      <div className="absolute grid -translate-1/2 justify-items-center gap-1.5 text-center" style={place(CENTER)}>
        {total !== null && (
          <>
            <DotNumber value={total} pitch={total > 999 ? 2.5 : 3.5} />
            <span className="text-micro text-dim">
              {total === 1 ? 'answer' : 'answers'}
              <br />
              in {DAYS} days
            </span>
          </>
        )}
      </div>

      {personas.map(({ id, customName }) => {
        const working = workingPersonas.has(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={id === selected}
            onClick={() => onSelect(id)}
            className="group/bot absolute flex -translate-1/2 flex-col items-center gap-1 rounded-[14px]"
            style={place(point(SECTORS[id], RIM * (id === 'bot' ? 0.6 : 0.64)))}
          >
            <BotAvatar persona={id} size="clamp(48px, 9.5cqw, 82px)" lit={working || id === selected} />
            <span className="flex max-w-40 items-center gap-1 rounded-lg bg-card/90 px-2 py-0.5 text-xs font-semibold">
              <StatusDot state={working ? 'active' : 'off'} />
              <span className="truncate group-hover/bot:text-accent">{customName}</span>
            </span>
            <span className="text-micro text-dim">{working ? 'Working' : 'Ready'}</span>
          </button>
        );
      })}

      {personas.flatMap(({ id }) =>
        skillsOf(id).map(({ skill, angle }) => {
          const side = Math.cos(angle);
          // The name stands outside the rim: next to it at the sides, and above or below it near the poles.
          const shift = side > 0.35 ? 'translate-x-0 text-left' : side < -0.35 ? '-translate-x-full text-right' : '-translate-x-1/2';
          return [
            <span
              key={`${skill.id} dot`}
              aria-hidden="true"
              className="absolute size-3.5 -translate-1/2 rounded-full border-2 bg-shell"
              style={{ ...place(point(angle, RIM * 0.95)), borderColor: PERSONA_COLORS[id] }}
            />,
            <button
              key={skill.id}
              type="button"
              title={skill.summary}
              onClick={() => onOpenSkill(skill.id)}
              className={`absolute -translate-y-1/2 rounded-md px-1.5 py-0.5 text-xs whitespace-nowrap transition-colors hover:text-accent ${shift} ${
                id === selected ? 'text-ink' : 'text-dim'
              }`}
              style={place(point(angle, RIM + (Math.abs(side) > 0.35 ? 10 : 18)))}
            >
              {skill.name}
            </button>,
          ];
        }),
      )}
    </div>
  );
}

/** The skills of an agent, spread over its part of the rim. In the lower half they run from left to right too. */
function skillsOf(persona: FusePersonaId) {
  const own = FUSE_SKILLS.filter((skill) => skill.persona === persona);
  const step = Math.min(0.5, (HALF_SECTOR * 1.6) / Math.max(1, own.length - 1));
  const turn = Math.sin(SECTORS[persona]) > 0.5 ? -1 : 1;
  return own.map((skill, index) => ({ skill, angle: SECTORS[persona] + turn * (index - (own.length - 1) / 2) * step }));
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-micro text-dim">{label}</dt>
      <dd className="text-lg/6 font-light">{value}</dd>
    </div>
  );
}

interface AgentsPageProps {
  api: FuseIpcApi;
  missions: MissionSession[];
  overview: FuseOverview | null;
  overviewError: string | null;
  onRetryOverview: () => void;
  personas: FusePersonaConfig[];
  workingPersonas: ReadonlySet<FusePersonaId>;
  work: PersonaWork[];
  onOpenSkill: (id: FuseSkillId) => void;
  onOpenMission: (missionId: string) => void;
}

/** Who works in Fuse, what each one can do, and what it holds now. */
export function AgentsPage({
  api,
  missions,
  overview,
  overviewError,
  onRetryOverview,
  personas,
  workingPersonas,
  work,
  onOpenSkill,
  onOpenMission,
}: AgentsPageProps) {
  const [selected, setSelected] = useState<FusePersonaId>('mentor');
  const { data: usage, error: usageError, reload } = usePageData(
    useCallback(() => api.getUsageHistory(DAYS), [api]),
    missions,
  );
  const persona = personas.find(({ id }) => id === selected);
  if (overview === null || !persona) return <PageWaiting name="Agents" error={overviewError} onRetry={onRetryOverview} />;

  const sum = (id: FusePersonaId, of: 'answers' | 'tokens') =>
    (usage ?? [])
      .filter((record) => record.persona === id)
      .reduce((total, record) => total + (of === 'answers' ? record.answers : record.inputTokens + record.outputTokens), 0);
  const answers = usage && { mentor: sum('mentor', 'answers'), agent: sum('agent', 'answers'), bot: sum('bot', 'answers') };
  const holds = missions.filter(({ stage, status }) => status !== 'completed' && STAGE_PERSONAS[stage] === selected);
  const ended = overview.runs.filter(({ status }) => status !== 'running');
  const working = workingPersonas.has(selected);
  const skills = FUSE_SKILLS.filter((skill) => skill.persona === selected);

  return (
    <PageFrame
      title="Agents"
      note={workingPersonas.size === 0 ? `${plural(personas.length, 'agent')}, all ready` : `${plural(personas.length, 'agent')}, ${formatNumber(workingPersonas.size)} working`}
    >
      <div className="grid items-start gap-4 @3xl:grid-cols-[minmax(0,1fr)_288px]">
        <section aria-label="Agents and their skills" className="min-w-0">
          <Wheel
            personas={personas}
            workingPersonas={workingPersonas}
            answers={answers}
            selected={selected}
            onSelect={setSelected}
            onOpenSkill={onOpenSkill}
          />
        </section>

        <section aria-label={persona.customName} className="card p-4.5">
          <div className="flex items-center gap-3">
            <BotAvatar persona={selected} size={64} lit={working} />
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-[15px]/5 font-medium">{persona.customName}</h3>
              <p className="text-xs text-dim">{persona.roleLabel}</p>
            </div>
            <button
              type="button"
              popoverTarget={SETTINGS_DRAWER_ID}
              aria-label="Rename the agents"
              title="Rename the agents"
              className="icon-btn self-start"
            >
              <Pencil size={14} />
            </button>
          </div>
          <p className="mt-3 text-dim">{persona.description}</p>
          <p className="mt-3 flex items-center gap-1.5 text-xs">
            <StatusDot state={working ? 'active' : 'off'} />
            <span className="min-w-0 truncate">{describeWork(work.filter((item) => item.persona === selected), working)}</span>
          </p>

          {usageError !== null && usage === null ? (
            <ErrorNote message={`Could not read the usage: ${usageError}`} onRetry={reload} className="mt-3" />
          ) : (
            <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3">
              {answers && <Fact label={`Answers, ${DAYS} days`} value={formatNumber(answers[selected])} />}
              {usage && <Fact label={`Tokens, ${DAYS} days`} value={formatNumber(sum(selected, 'tokens'))} />}
              <Fact label="Open missions" value={formatNumber(holds.length)} />
              {selected === 'agent' && ended.length > 0 && (
                <Fact
                  label="Runs that succeeded"
                  value={`${formatNumber(ended.filter(({ status }) => status === 'succeeded').length)} of ${formatNumber(ended.length)}`}
                />
              )}
            </dl>
          )}

          <h4 className="mt-5 mb-1 text-xs text-dim">Skills</h4>
          <ul className="-mx-2">
            {skills.map(({ id, name, stage }) => (
              <li key={id}>
                <button type="button" onClick={() => onOpenSkill(id)} className="row">
                  <span aria-hidden="true" className="size-2 rounded-full" style={{ background: PERSONA_COLORS[selected] }} />
                  <span className="truncate text-ink">{name}</span>
                  <span className="ml-auto text-xs">{stage === null ? 'Any time' : STAGE_LABELS[stage]}</span>
                  <ChevronRight size={14} />
                </button>
              </li>
            ))}
          </ul>

          <h4 className="mt-4 mb-1 text-xs text-dim">Missions it has now</h4>
          {holds.length === 0 ? (
            <p className="text-dim">None</p>
          ) : (
            <LongList items={holds} limit={5} className="-mx-2">
              {({ id, title, stage }) => (
                <li key={id}>
                  <button type="button" onClick={() => onOpenMission(id)} title={title} className="row">
                    <span className="truncate text-ink">{title}</span>
                    <span className="ml-auto text-xs">{STAGE_LABELS[stage]}</span>
                    <ChevronRight size={14} />
                  </button>
                </li>
              )}
            </LongList>
          )}
        </section>
      </div>
    </PageFrame>
  );
}
