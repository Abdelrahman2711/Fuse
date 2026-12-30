import {
  type AgentRun,
  type DecisionRecord,
  FUSE_PERSONA_IDS,
  FUSE_SKILLS,
  type FusePersonaId,
  type MissionSession,
  SPEC_CHECKPOINTS,
  STAGE_PERSONAS,
  type Workspace,
} from '@fuse/shared';

export const BRAIN_KINDS = ['persona', 'skill', 'mission', 'decision', 'run', 'workspace'] as const;
export type BrainKind = (typeof BRAIN_KINDS)[number];
export type BrainRegionId = FusePersonaId | 'workspaces';

export interface BrainNode {
  /** Unique on the map. */
  id: string;
  kind: BrainKind;
  label: string;
  regionId: BrainRegionId;
  /** The mission it opens, or null. */
  missionId: string | null;
}

export interface BrainGraph {
  nodes: BrainNode[];
  /** From the owner to what belongs to it. */
  links: (readonly [string, string])[];
  /** Records that are older than the ones on the map. */
  hidden: number;
}

/** The newest of each kind that the map shows. More of them would cover the brain. */
const LIMIT = 60;

const CHECKPOINT_TITLES = new Map<string, string>(SPEC_CHECKPOINTS.map(({ id, title }) => [id, title]));

export function buildBrainGraph({
  missions,
  workspaces,
  runs,
  decisions,
  personaName,
}: {
  missions: MissionSession[];
  workspaces: Workspace[];
  /** Newest first. */
  runs: AgentRun[];
  /** Newest first. */
  decisions: DecisionRecord[];
  personaName: (id: FusePersonaId) => string;
}): BrainGraph {
  const nodes: BrainNode[] = [];
  const links: [string, string][] = [];
  const shownMissions = [...missions].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, LIMIT);
  const byId = new Map(shownMissions.map((mission) => [mission.id, mission]));
  const ownRuns = runs.filter(({ missionId }) => byId.has(missionId)).slice(0, LIMIT);
  const ownDecisions = decisions.filter(({ missionId }) => byId.has(missionId)).slice(0, LIMIT);

  for (const id of FUSE_PERSONA_IDS) {
    nodes.push({ id: `persona:${id}`, kind: 'persona', label: personaName(id), regionId: id, missionId: null });
  }
  for (const { id, name, persona } of FUSE_SKILLS) {
    nodes.push({ id: `skill:${id}`, kind: 'skill', label: name, regionId: persona, missionId: null });
    links.push([`persona:${persona}`, `skill:${id}`]);
  }
  for (const { id: missionId, title, stage, workspacePath } of shownMissions) {
    // The records of a mission stay next to it, with the persona that holds it now.
    const regionId = STAGE_PERSONAS[stage];
    const mission = `mission:${missionId}`;
    nodes.push({ id: mission, kind: 'mission', label: title, regionId, missionId });
    links.push([`persona:${regionId}`, mission], [`workspace:${workspacePath}`, mission]);
    for (const { checkpointId } of ownDecisions.filter((decision) => decision.missionId === missionId)) {
      const id = `decision:${missionId}:${checkpointId}`;
      nodes.push({ id, kind: 'decision', label: CHECKPOINT_TITLES.get(checkpointId) ?? checkpointId, regionId, missionId });
      links.push([mission, id]);
    }
    for (const run of ownRuns.filter((run) => run.missionId === missionId)) {
      nodes.push({ id: `run:${run.id}`, kind: 'run', label: `Run in ${title}`, regionId, missionId });
      links.push([mission, `run:${run.id}`]);
    }
  }
  for (const { path, name } of workspaces) {
    nodes.push({ id: `workspace:${path}`, kind: 'workspace', label: name, regionId: 'workspaces', missionId: null });
  }
  return {
    nodes,
    links,
    hidden: missions.length - shownMissions.length + (runs.length - ownRuns.length) + (decisions.length - ownDecisions.length),
  };
}

/** An item, everything that belongs to it, and everything it belongs to. */
export function relatedTo(id: string, links: BrainGraph['links']): Set<string> {
  const related = new Set([id]);
  const follow = (from: string, side: 0 | 1) => {
    for (const link of links) {
      const next = link[side === 0 ? 1 : 0];
      if (link[side] !== from || related.has(next)) continue;
      related.add(next);
      follow(next, side);
    }
  };
  follow(id, 0);
  follow(id, 1);
  return related;
}
