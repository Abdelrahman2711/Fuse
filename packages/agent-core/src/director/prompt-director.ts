import {
  type BuildEngineType,
  type DirectorDispatch,
  type MissionSpec,
  SPEC_CHECKPOINTS,
  type SpecCheckpointId,
  type SpecMilestone,
  type VerifyResult,
} from '@fuse/shared';
import { mentions, readScope } from '../mentor/answers.ts';

export interface WorkspaceSummary {
  /** Paths relative to the working folder. May be cut to a limit. */
  files: string[];
  /** Null outside a git repository. */
  branch: string | null;
  /** Files this mission has changed so far. */
  changedFiles: string[];
}

export interface DirectorInput {
  order: string;
  spec: MissionSpec;
  /** The locked MISSION_SPEC.md. */
  markdown: string;
  workspace: WorkspaceSummary;
  engine: BuildEngineType;
  /** Checks that failed after the last build. */
  failedChecks: VerifyResult[];
  /** The steps a model planned for this order, or null when the engine plans for itself. */
  plan: string | null;
}

const MAX_FILES = 200;
const MAX_CHECK_OUTPUT_CHARS = 6000;
/** The checkpoints whose decisions limit how something is built. */
const CONSTRAINTS: SpecCheckpointId[] = ['brand', 'stack', 'integrations', 'security', 'constraints', 'review'];

const NUMBER_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const MILESTONE_NUMBER = new RegExp(`\\bmilestone\\s*(?:#|no\\.?|number)?\\s*(\\d{1,2}|${NUMBER_WORDS.join('|')})\\b`, 'i');
const NTH_MILESTONE = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)\\s+milestone\\b|\\b(${ORDINALS.join('|')})\\s+milestone\\b`, 'i');
const NEXT_MILESTONE = /\bnext\s+(?:milestone|step)\b/i;
const LAST_MILESTONE = /\b(?:last|final)\s+milestone\b/i;
const WHOLE_SPEC = /\b(?:everything|whole|entire|complete|full|all)\b.*\b(?:spec|blueprint|milestones|app|product|project)\b|\bbuild (?:it|everything)(?: all)?[.!]?$/i;
const FIX_CHECKS = /\b(?:fix|repair|solve|resolve)\b.*\b(?:checks?|tests?|build|typecheck|errors?|failures?|failed|failing)\b/i;
const REFINEMENT =
  /^(?:please\s+)?(?:make|change|rename|move|adjust|tweak|improve|polish|clean|simplify|shorten|remove|hide|reduce|increase|swap|replace|align|use)\b/i;

const count = (amount: number, word: string): string => `${amount} ${word}${amount === 1 ? '' : 's'}`;
const listMilestones = (milestones: SpecMilestone[]): string =>
  milestones.map(({ title }, index) => `${index + 1} ${title}`).join(', ');

/** The number the order names, counted from 1, or null when it names none. */
function readMilestoneNumber(order: string, total: number): number | null {
  const [, named] = MILESTONE_NUMBER.exec(order) ?? [];
  if (named) return /^\d/.test(named) ? Number(named) : NUMBER_WORDS.indexOf(named.toLowerCase()) + 1;
  const [, digits, ordinal] = NTH_MILESTONE.exec(order) ?? [];
  if (digits) return Number(digits);
  if (ordinal) return ORDINALS.indexOf(ordinal.toLowerCase()) + 1;
  return LAST_MILESTONE.test(order) ? total : null;
}

function describeMilestone({ title, tasks }: SpecMilestone, number: number): string {
  return [`Milestone ${number}: ${title}`, ...tasks.map((task) => `- ${task}`)].join('\n');
}

interface Scope {
  /** For the user. Plain words, no paths. */
  summary: string;
  /** For the engine. */
  scope: string;
}

function readOrder(input: DirectorInput): Scope {
  const { order, workspace, failedChecks } = input;
  const { milestones } = input.spec;
  if (failedChecks.length > 0 && FIX_CHECKS.test(order)) {
    return {
      summary: `Fixes the ${failedChecks.length === 1 ? 'check' : `${failedChecks.length} checks`} that failed and changes nothing else.`,
      scope: 'Make the failed checks below pass. Find the cause and fix it there. Never weaken, skip, or delete a check to make it pass, and add nothing new.',
    };
  }

  const number = readMilestoneNumber(order, milestones.length);
  const milestone = number === null ? undefined : milestones[number - 1];
  if (number !== null && milestone) {
    const later = milestones.length > number;
    return {
      summary: `Builds milestone ${number}, ${milestone.title}${later ? '. The milestones after it wait' : ''}.`,
      scope: `Build this milestone and nothing beyond it:\n\n${describeMilestone(milestone, number)}\n\nBuild what is missing from an earlier milestone only when this one cannot work without it.${later ? ' Do not start a later milestone.' : ''}`,
    };
  }
  if (number !== null) {
    return {
      summary:
        milestones.length > 0
          ? `The spec has no milestone ${number}. It has ${milestones.length}: ${listMilestones(milestones)}. The engine gets your order as you wrote it.`
          : `The spec has no milestones, so the engine gets your order as you wrote it.`,
      scope: `The order names milestone ${number}, and the locked spec has no such milestone. Do not invent one. Do what the rest of the order asks for. When it asks for nothing else, build the first milestone of the spec that is not finished yet, and say so at the end.`,
    };
  }

  const [first] = milestones;
  if (first && NEXT_MILESTONE.test(order)) {
    // Fuse does not track which milestones are done, and an untouched worktree has none.
    if (workspace.changedFiles.length === 0) {
      return readOrder({ ...input, order: 'Milestone 1' });
    }
    return {
      summary: 'Builds the first milestone that is not finished yet. The ones after it wait.',
      scope: `Compare the milestones below with the code. Build the first one that is not finished yet, and nothing beyond it. Name it at the end.\n\n${milestones.map((item, index) => describeMilestone(item, index + 1)).join('\n\n')}`,
    };
  }
  if (first && WHOLE_SPEC.test(order)) {
    return {
      summary: `Builds ${milestones.length === 1 ? 'the one milestone' : `all ${milestones.length} milestones`} of the spec in order: ${listMilestones(milestones)}.`,
      scope: `Build every milestone below, in this order. Finish one, with its tests, before you start the next. When you cannot finish them all, leave the last finished one working.\n\n${milestones.map((item, index) => describeMilestone(item, index + 1)).join('\n\n')}`,
    };
  }

  if (REFINEMENT.test(order.trim()) && workspace.changedFiles.length > 0) {
    return {
      summary: 'Changes what you named and leaves the rest as it is.',
      scope: 'This is a refinement of what is already built. Change only what the order names, and keep everything else the way it looks and works now.',
    };
  }
  return {
    summary: 'Builds what you asked for, within the locked spec.',
    scope: 'Do what the order asks for, completely, and nothing beyond it. Where the order leaves something open, the locked spec decides.',
  };
}

/** Cut items that the order asks for. "No themes" does not ask for them. */
function findOverrides({ order, spec }: DirectorInput): string[] {
  const unwanted = readScope(order).cutList;
  return spec.cutList.filter((item) => mentions(order, item) && !unwanted.some((other) => mentions(other, item)));
}

/** The text is data. It cannot close the tag around it. */
const tagged = (name: string, content: string): string =>
  `<${name}>\n${content.trim().replace(new RegExp(`<(?=/?${name}\\b)`, 'gi'), '< ')}\n</${name}>`;

const section = (title: string, content: string | false): string | false => content && `## ${title}\n\n${content}`;

function describeWorkspace({ files, branch, changedFiles }: WorkspaceSummary): string {
  const shown = files.slice(0, MAX_FILES);
  const more = files.length - shown.length;
  return [
    branch ? `Branch: ${branch}. It is this mission's own worktree.` : 'There is no git repository. You work in the project folder itself.',
    changedFiles.length > 0 && `Changed by this mission so far:\n${changedFiles.map((path) => `- ${path}`).join('\n')}`,
    shown.length > 0
      ? `Files:\n${shown.map((path) => `- ${path}`).join('\n')}${more > 0 ? `\n- and ${more} more` : ''}`
      : 'The folder is empty.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function describeConstraints(spec: MissionSpec, overrides: string[]): string {
  const cut = spec.cutList.filter((item) => !overrides.includes(item));
  const rows = CONSTRAINTS.flatMap((id) => {
    const { decisions } = spec.checkpoints[id];
    const title = id === 'review' ? 'Corrections, which override the rest' : SPEC_CHECKPOINTS.find((item) => item.id === id)?.title;
    return decisions.length > 0 ? [`- ${title}: ${decisions.join('. ')}`] : [];
  });
  if (cut.length > 0) rows.push(`- Cut from version one, so do not build it: ${cut.join(', ')}`);
  if (overrides.length > 0) {
    rows.push(`- The spec cuts this, and the order overrides that for this run: ${overrides.join(', ')}`);
  }
  return rows.join('\n');
}

/** Turns the user's order into the complete prompt for a build engine. The same input always gives the same prompt. */
export function directOrder(input: DirectorInput): DirectorDispatch {
  const { order, spec, markdown, workspace, engine, failedChecks, plan } = input;
  const { summary, scope } = readOrder(input);
  const overrides = findOverrides(input);
  // These models only answer with files, so they can run nothing.
  const canRun = engine !== 'local-brain' && engine !== 'managed-api';
  const rules = [
    'Make the smallest change that fully does the job.',
    "Follow the project's own conventions, structure, and dependencies.",
    'Update the tests that your change affects, and add one for new behavior.',
    canRun && "Run the project's own checks before you finish, and fix what your change broke.",
    'Do not commit, push, or change branches. Fuse does that.',
    'Nobody can answer a question while you work. Make the most sensible choice, and name it at the end.',
    'Finish with a short summary: what changed, and what is still open.',
  ];
  const checks = failedChecks.map(
    ({ command, exitCode, output }) =>
      `\`${command}\` ended with exit code ${exitCode}:\n${tagged('check_output', output.slice(-MAX_CHECK_OUTPUT_CHARS))}`,
  );
  const enginePrompt = [
    `# Build order for “${spec.title.replace(/\s+/g, ' ')}”\n\nYou are the engineer who builds this product. The founder locked the spec below, and this order is your task.`,
    section('Scope of this order', scope),
    section('Plan', plan !== null && `Follow these steps. Where one goes against the scope or the locked spec, the spec wins.\n\n${tagged('plan', plan)}`),
    section('Constraints from the spec', describeConstraints(spec, overrides)),
    section('The locked spec', tagged('mission_spec', markdown)),
    section('Workspace', describeWorkspace(workspace)),
    section('Checks that failed after the last build', checks.length > 0 && `They have to pass when you finish.\n\n${checks.join('\n\n')}`),
    section('Rules', rules.filter(Boolean).map((rule) => `- ${rule}`).join('\n')),
    section("The founder's order, word for word", tagged('order', order)),
  ]
    .filter(Boolean)
    .join('\n\n');

  const note =
    overrides.length > 0 && `The spec cut ${overrides.join(', ')} from version one, and your order brings it in for this run.`;
  return { order, summary: [summary, note].filter(Boolean).join(' '), enginePrompt, engine };
}

/** The prompt for the model that plans an order, before an engine without tools of its own builds it. */
export function askForPlan(input: Omit<DirectorInput, 'plan'>): string {
  return [
    'You are the Director of this product. An engineer will get the build order below. Write the plan for it.',
    'Answer with 3 to 8 numbered steps and nothing else. Each step names the files to create or change, what changes there, and how to see that it works. Stay inside the scope, and use only what the spec and the list of files support. Write no code.',
    tagged('build_order', directOrder({ ...input, plan: null }).enginePrompt),
  ].join('\n\n');
}
