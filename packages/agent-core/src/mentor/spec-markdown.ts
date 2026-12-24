import { checkpointNumber, type MissionSpec, SPEC_CHECKPOINTS, type SpecCheckpointId, specProgress } from '@fuse/shared';

/**
 * User text on one line. It cannot start a heading, a list, or a code fence, and it cannot open or
 * close a tag, so it never changes the structure around it.
 */
const inline = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replaceAll('<', '\\<')
    .replace(/^[#>+*~`|-]/, '\\$&');

const bullets = (items: string[]): string => items.map((item) => `- ${inline(item)}`).join('\n');

function renderCheckpoint(spec: MissionSpec, id: SpecCheckpointId): string {
  const { decisions, completedAt } = spec.checkpoints[id];
  const parts = [completedAt === null && 'Open', decisions.length > 0 && bullets(decisions)];
  if (id === 'scope') {
    parts.push(
      spec.mustHaves.length > 0 && `**Must-haves**\n\n${bullets(spec.mustHaves)}`,
      spec.cutList.length > 0 && `**Cut from version one**\n\n${bullets(spec.cutList)}`,
    );
  }
  if (id === 'milestones' && spec.milestones.length > 0) {
    parts.push(
      spec.milestones
        .map(({ title, tasks }, index) =>
          [`${index + 1}. ${inline(title)}`, ...tasks.map((task) => `   - ${inline(task)}`)].join('\n'),
        )
        .join('\n'),
    );
  }
  if (id === 'review' && (decisions.length > 0 || completedAt !== null)) {
    parts.splice(1, 0, decisions.length > 0 ? 'These corrections override the sections above.' : 'No corrections');
  }
  return parts.filter(Boolean).join('\n\n');
}

/** The spec as `MISSION_SPEC.md`. */
export function renderMissionSpec(spec: MissionSpec): string {
  const status =
    spec.lockedAt === null
      ? `Draft. ${specProgress(spec).completedCheckpoints.length} of ${SPEC_CHECKPOINTS.length} points settled`
      : `Locked ${new Date(spec.lockedAt).toISOString()}`;
  const idea = spec.idea
    .split(/\n\s*\n/)
    .map(inline)
    .filter(Boolean)
    .join('\n\n');
  const sections = SPEC_CHECKPOINTS.map(({ id, title }) =>
    `## ${checkpointNumber(id)}. ${title}\n\n${renderCheckpoint(spec, id)}`.trimEnd(),
  );
  return `${[`# ${inline(spec.title)}`, status, `## Idea\n\n${idea || 'Open'}`, ...sections].join('\n\n')}\n`;
}
