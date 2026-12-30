import {
  FUSE_PERSONA_IDS,
  FUSE_SKILLS,
  type FusePersonaConfig,
  type FusePersonaId,
  type FuseSkillId,
  STAGE_LABELS,
} from '@fuse/shared';
import { PERSONA_COLORS } from '../../lib/personaColors.ts';
import { BotAvatar } from '../personas/BotAvatar.tsx';
import { PageFrame, plural } from './parts.tsx';

const ROW = 46;
const GROUP_GAP = 26;
/** Where each column starts, in percent of the width. */
const COLUMNS = { root: 1, persona: 15, stage: 43, skill: 63 };

type Skill = (typeof FUSE_SKILLS)[number];

const stageName = (stage: Skill['stage']): string => (stage === null ? 'Any time' : STAGE_LABELS[stage]);
const middle = (values: number[]): number => ((values[0] ?? 0) + (values.at(-1) ?? 0)) / 2;

/** The tree from left to right. A parent stands in the middle of its children. */
const TREE = (() => {
  let y = 0;
  const personas = FUSE_PERSONA_IDS.map((persona, index) => {
    if (index > 0) y += GROUP_GAP;
    const stages = Map.groupBy(
      FUSE_SKILLS.filter((skill) => skill.persona === persona),
      ({ stage }) => stage,
    );
    const branches = [...stages].map(([stage, skills]) => {
      const leaves = skills.map((skill) => {
        y += ROW;
        return { skill, y: y - ROW / 2 };
      });
      return { stage, leaves, y: middle(leaves.map((leaf) => leaf.y)) };
    });
    return { persona, branches, y: middle(branches.map((branch) => branch.y)) };
  });
  return { personas, height: y, y: middle(personas.map((persona) => persona.y)) };
})();

function Curve({ from, to, persona, on }: { from: [number, number]; to: [number, number]; persona: FusePersonaId; on: boolean }) {
  const half = (from[0] + to[0]) / 2;
  return (
    <path
      d={`M${from[0]} ${from[1]}C${half} ${from[1]} ${half} ${to[1]} ${to[0]} ${to[1]}`}
      stroke={PERSONA_COLORS[persona]}
      strokeWidth={on ? 2 : 1.4}
      opacity={on ? 1 : 0.4}
      vectorEffect="non-scaling-stroke"
      className="transition-opacity"
    />
  );
}

interface SkillsPageProps {
  personas: FusePersonaConfig[];
  selectedId: FuseSkillId;
  onSelect: (id: FuseSkillId) => void;
  onOpenAgents: () => void;
}

/** What the agents can do, and when Fuse uses which skill. */
export function SkillsPage({ personas, selectedId, onSelect, onOpenAgents }: SkillsPageProps) {
  const nameOf = (id: FusePersonaId) => personas.find((persona) => persona.id === id)?.customName ?? '';
  const selected = FUSE_SKILLS.find(({ id }) => id === selectedId) ?? FUSE_SKILLS[0];
  const pill = 'absolute flex h-8 -translate-y-1/2 items-center gap-2 rounded-full border bg-card px-3 whitespace-nowrap';

  return (
    <PageFrame
      title="Skills"
      note={`${plural(FUSE_SKILLS.length, 'skill')} of ${plural(personas.length, 'agent')}. Fuse picks one or two for every message`}
    >
      <div className="grid items-start gap-4 @3xl:grid-cols-[minmax(0,1fr)_288px]">
        <section aria-label="Skills by agent" className="card min-w-0 p-4.5">
          <div className="relative" style={{ height: TREE.height }}>
            <svg
              aria-hidden="true"
              viewBox={`0 0 100 ${TREE.height}`}
              preserveAspectRatio="none"
              fill="none"
              className="absolute inset-0 size-full"
            >
              {TREE.personas.map(({ persona, branches, y }) => (
                <g key={persona}>
                  <Curve
                    from={[COLUMNS.root + 4, TREE.y]}
                    to={[COLUMNS.persona, y]}
                    persona={persona}
                    on={persona === selected.persona}
                  />
                  {branches.map((branch) => (
                    <g key={branch.stage}>
                      <Curve
                        from={[COLUMNS.persona + 8, y]}
                        to={[COLUMNS.stage, branch.y]}
                        persona={persona}
                        on={branch.leaves.some(({ skill }) => skill.id === selected.id)}
                      />
                      {branch.leaves.map((leaf) => (
                        <Curve
                          key={leaf.skill.id}
                          from={[COLUMNS.stage + 4, branch.y]}
                          to={[COLUMNS.skill, leaf.y]}
                          persona={persona}
                          on={leaf.skill.id === selected.id}
                        />
                      ))}
                    </g>
                  ))}
                </g>
              ))}
            </svg>
            <span className={`${pill} border-accent-deep`} style={{ left: `${COLUMNS.root}%`, top: TREE.y }}>
              Fuse
            </span>
            <ul>
              {TREE.personas.map(({ persona, branches, y }) => (
                <li key={persona}>
                  <span
                    className={`${pill} max-w-[25%] border-line-strong pl-1 font-medium`}
                    style={{ left: `${COLUMNS.persona}%`, top: y }}
                  >
                    <BotAvatar persona={persona} size={26} />
                    <span className="truncate">{nameOf(persona)}</span>
                  </span>
                  <ul>
                    {branches.map((branch) => (
                      <li key={branch.stage}>
                        <span
                          className={`${pill} h-6 border-line px-2.5 text-xs text-dim`}
                          style={{ left: `${COLUMNS.stage}%`, top: branch.y }}
                        >
                          {stageName(branch.stage)}
                        </span>
                        <ul>
                          {branch.leaves.map(({ skill, y: top }) => (
                            <li key={skill.id}>
                              <button
                                type="button"
                                aria-pressed={skill.id === selected.id}
                                onClick={() => onSelect(skill.id)}
                                className={`${pill} max-w-[37%] transition-colors hover:border-line-strong hover:bg-raised ${
                                  skill.id === selected.id ? 'border-accent-deep bg-raised' : 'border-line text-dim'
                                }`}
                                style={{ left: `${COLUMNS.skill}%`, top }}
                              >
                                <span
                                  aria-hidden="true"
                                  className="size-2 shrink-0 rounded-full"
                                  style={{ background: PERSONA_COLORS[persona] }}
                                />
                                <span className="truncate">{skill.name}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-label={selected.name} aria-live="polite" className="card p-4.5">
          <h3 className="text-[15px]/5 font-medium">{selected.name}</h3>
          <p className="mt-0.5 text-xs text-dim">{stageName(selected.stage)}</p>
          <h4 className="mt-4 text-xs text-dim">What it does</h4>
          <p className="mt-1">{selected.summary}</p>
          <h4 className="mt-4 text-xs text-dim">When Fuse uses it</h4>
          <p className="mt-1">{selected.usedWhen}</p>
          <h4 className="mt-4 mb-1 text-xs text-dim">Who has it</h4>
          <button type="button" onClick={onOpenAgents} className="row -mx-2 h-11 w-[calc(100%+16px)]">
            <BotAvatar persona={selected.persona} size={34} />
            <span className="truncate text-ink">{nameOf(selected.persona)}</span>
          </button>
        </section>
      </div>
    </PageFrame>
  );
}
