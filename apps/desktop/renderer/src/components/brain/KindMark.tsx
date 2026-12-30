import type { BrainKind } from '../../lib/brainGraph.ts';

export const KIND_LABELS: Record<BrainKind, string> = {
  persona: 'Agent',
  skill: 'Skill',
  mission: 'Mission',
  decision: 'Decision',
  run: 'Run',
  workspace: 'Workspace',
};

/** In the list, where one of them stands for many. */
export const KIND_PLURALS: Record<BrainKind, string> = {
  persona: 'Agents',
  skill: 'Skills',
  mission: 'Missions',
  decision: 'Decisions',
  run: 'Runs',
  workspace: 'Workspaces',
};

/** The shape says the kind, so nobody has to tell the colors apart. */
const SHAPES: Record<BrainKind, string> = {
  persona: 'size-3.5 rounded-full',
  skill: 'size-2.5 rounded-full brain-mark-open',
  mission: 'size-3 rounded-[3px]',
  decision: 'size-2.5 rounded-[2px] rotate-45',
  run: 'size-2.5 rounded-full',
  workspace: 'size-3 rounded-[3px] brain-mark-open',
};

/** Takes the color from `--item`. On the map it has a white edge, so it stands out from the small dots. */
export function KindMark({ kind, onMap = false }: { kind: BrainKind; onMap?: boolean }) {
  return <i aria-hidden="true" className={`brain-mark ${onMap ? 'brain-mark-map' : ''} ${SHAPES[kind]}`} />;
}
