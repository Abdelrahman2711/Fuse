import type { MissionBrief, VerifyResult } from '@fuse/shared';

export interface PromptInput {
  stage: 'plan' | 'spec' | 'build';
  title: string;
  /** Null for a mission from before Fuse asked questions. */
  brief: MissionBrief | null;
  request: string;
  /** The newest plan or spec, or null before the first one. */
  plan: string | null;
  failedChecks: VerifyResult[];
  /** The project's file names, for an agent that cannot open files itself. Null for one that can. */
  projectFiles: string[] | null;
}

const CHECK_OUTPUT_MAX_CHARS = 6000;

const TASKS: Record<PromptInput['stage'], string> = {
  plan: `Write the implementation plan for this mission. Read the code you need first. Do not change anything.
Answer with the plan only, in Markdown, so that another engineer could follow it: the goal in one sentence, the files to change and what changes in each, the risks, and how to check the result. Keep it short. If the request is unclear, choose the most sensible reading and say which one you chose.`,
  spec: `Turn the plan into an exact specification for this mission. Read the code you need first. Do not change anything.
Answer with the specification only, in Markdown: behavior including edge cases and errors, the interfaces and types with their names, the files to create or change, and the checks that prove it works. If there is no plan yet, work from the request.`,
  build: `Implement this mission in the current folder. Follow the approved plan where there is one, and the project's own conventions. Make the smallest change that fully does the job, and update the tests it affects.
Do not commit, push, or change branches: Fuse does that. You cannot run most shell commands, because Fuse runs the project's checks after you. Finish with a short summary of what changed and anything that is left open.`,
};

const describeAnswers = ({ answers }: MissionBrief): string =>
  answers
    .map(({ question, selected, custom }) => `Q: ${question}\nA: ${[...selected, custom].filter(Boolean).join('; ')}`)
    .join('\n\n');

/** Each run starts fresh, so the prompt carries everything the agent needs to know. */
export function buildPrompt({ stage, title, brief, request, plan, failedChecks, projectFiles }: PromptInput): string {
  const planTag = stage === 'build' ? 'approved_plan' : 'current_plan';
  return [
    TASKS[stage],
    projectFiles &&
      `You cannot open files. Work from the file names below, and say which files you would need to read to be sure.\n<project_files>\n${projectFiles.join('\n')}\n</project_files>`,
    `<mission>\n${title}\n</mission>`,
    brief && `<idea>\n${brief.idea}\n</idea>`,
    brief && brief.answers.length > 0 && `<answers_from_the_user>\n${describeAnswers(brief)}\n</answers_from_the_user>`,
    plan && `<${planTag}>\n${plan}\n</${planTag}>`,
    ...failedChecks.map(
      ({ command, output }) =>
        `<failed_check command="${command}">\n${output.slice(-CHECK_OUTPUT_MAX_CHARS)}\n</failed_check>`,
    ),
    `<request>\n${request}\n</request>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
