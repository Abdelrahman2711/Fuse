import type { FusePersonaId } from './fuse-network.ts';
import type { LifecycleStage } from './mission.ts';

interface FuseSkill {
  id: string;
  name: string;
  persona: FusePersonaId;
  /** Null for a skill that belongs to no stage. */
  stage: LifecycleStage | null;
  /** What the persona concentrates on with it. */
  summary: string;
  /** When the proxy picks it. Keep this in step with `selectSkillsForTurn`. */
  usedWhen: string;
}

/**
 * What the personas can do, for the pages. The cloud proxy holds the text of each skill and picks one or two per
 * message. The ids are the proxy's too, so a skill without an entry here does not compile there.
 */
export const FUSE_SKILLS = [
  {
    id: 'casual-rapport',
    name: 'Small talk',
    persona: 'mentor',
    stage: null,
    summary: 'Answers a greeting or a side question in a sentence or two, and leaves it there',
    usedWhen: 'Your message is a greeting, a thank you, or a question about Fuse itself',
  },
  {
    id: 'idea-shaping',
    name: 'Idea shaping',
    persona: 'mentor',
    stage: 'plan',
    summary: 'Finds the real problem and the one kind of person who has it, and offers the sharpest version of the idea',
    usedWhen: 'Fewer than 4 points of the spec are settled',
  },
  {
    id: 'scope-and-ux',
    name: 'Scope and screens',
    persona: 'mentor',
    stage: 'spec',
    summary: 'Cuts the first version down, and settles the key screens and the flow people repeat',
    usedWhen: '4 to 8 points of the spec are settled',
  },
  {
    id: 'spec-lock',
    name: 'Spec wrap-up',
    persona: 'mentor',
    stage: 'spec',
    summary: 'Sums the product up in a few lines and fills the open points with sensible defaults, ready for your lock',
    usedWhen: '9 or more points are settled, or you say that it is time to build',
  },
  {
    id: 'architecture-plan',
    name: 'Build planning',
    persona: 'agent',
    stage: 'build',
    summary: 'Plans the fewest files that do the whole job, on top of what the project already has',
    usedWhen: 'You ask for work in the build stage',
  },
  {
    id: 'code-execution',
    name: 'Code writing',
    persona: 'agent',
    stage: 'build',
    summary: "Makes the smallest change that does the job, in the project's own conventions",
    usedWhen: 'A build runs',
  },
  {
    id: 'ui-craft',
    name: 'Interface craft',
    persona: 'agent',
    stage: 'build',
    summary: 'Takes care of hierarchy, spacing, states, and keyboard use, without a generic look',
    usedWhen: 'The work touches a screen, a layout, or a style. It joins the main skill',
  },
  {
    id: 'qa-audit',
    name: 'Check review',
    persona: 'bot',
    stage: 'verify',
    summary: 'Says pass or fail with the reason, what to fix first, and which edge cases the checks can miss',
    usedWhen: 'You ask about the checks in the verify stage',
  },
  {
    id: 'release-ship',
    name: 'Release notes',
    persona: 'bot',
    stage: 'ship',
    summary: 'Says what changed for the people who use it, and what to try before the merge',
    usedWhen: 'You ask about the release in the ship stage',
  },
] as const satisfies readonly FuseSkill[];

export type FuseSkillId = (typeof FUSE_SKILLS)[number]['id'];
