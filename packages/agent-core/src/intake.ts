import type { IntakeOption, IntakeQuestion } from '@fuse/shared';

const MIN_QUESTIONS = 3;
const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 6;
const MAX_TITLE_CHARS = 200;
const MAX_SUBTITLE_CHARS = 300;
const MAX_OPTION_CHARS = 120;

/** `projectFiles` helps an agent that cannot open files, and saves the others a search. */
export function buildIntakePrompt(idea: string, projectFiles: string[]): string {
  return [
    `A developer wants to start a software mission in the current folder. Before anyone plans it, ask the ${MIN_QUESTIONS} or ${MAX_QUESTIONS} questions whose answers would change the plan the most.

Rules:
- Make every question specific to this idea and this project. Never ask what the idea already says, or what the project's files already show.
- If you can open files, read at most three small ones. Do not change anything, and do not start the work.
- Give each question 2 to ${MAX_OPTIONS} short options that are real, different choices. Do not add an "Other" option: the user can always type an answer.
- Use "multiple" only when several options can be true at once. Otherwise use "single".
- Write in the language of the idea, in plain words.

Answer with one JSON array and nothing else. No Markdown, no text before or after it. Its shape:
[{"id":"storage","title":"Where should the data live?","subtitle":"One short line of help, or null","selectionType":"single","options":[{"value":"sqlite","label":"SQLite file"},{"value":"memory","label":"In memory only"}],"allowCustomInput":true}]`,
    projectFiles.length > 0 && `<project_files>\n${projectFiles.join('\n')}\n</project_files>`,
    `<idea>\n${idea}\n</idea>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const readText = (value: unknown, maxLength: number): string =>
  typeof value === 'string' ? value.trim().slice(0, maxLength) : '';

function readOptions(value: unknown): IntakeOption[] {
  const options = new Map<string, IntakeOption>();
  for (const item of Array.isArray(value) ? value : []) {
    if (!isRecord(item)) continue;
    const label = readText(item.label, MAX_OPTION_CHARS);
    const id = readText(item.value, MAX_OPTION_CHARS) || label;
    if (label && !options.has(id)) options.set(id, { value: id, label });
  }
  return [...options.values()].slice(0, MAX_OPTIONS);
}

function readQuestions(value: unknown): IntakeQuestion[] {
  const items = isRecord(value) && !Array.isArray(value) ? value.questions : value;
  const questions = new Map<string, IntakeQuestion>();
  for (const item of Array.isArray(items) ? items : []) {
    if (!isRecord(item)) continue;
    const id = readText(item.id, MAX_OPTION_CHARS) || `question-${questions.size + 1}`;
    const title = readText(item.title, MAX_TITLE_CHARS);
    const options = readOptions(item.options);
    if (!title || options.length < 2 || questions.has(id)) continue;
    questions.set(id, {
      id,
      title,
      subtitle: readText(item.subtitle, MAX_SUBTITLE_CHARS) || null,
      selectionType: item.selectionType === 'multiple' ? 'multiple' : 'single',
      options,
      allowCustomInput: true,
    });
  }
  return [...questions.values()].slice(0, MAX_QUESTIONS);
}

/** The questions in an agent's answer, or null when it holds too few usable ones. */
export function parseIntakeQuestions(answer: string): IntakeQuestion[] | null {
  // Models add a code fence or a sentence around the JSON even when told not to.
  const between = (open: string, close: string) => answer.slice(answer.indexOf(open), answer.lastIndexOf(close) + 1);
  const candidates = [
    ...[...answer.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/gi)].map((match) => match[1] ?? ''),
    answer,
    between('[', ']'),
    between('{', '}'),
  ];
  for (const candidate of candidates) {
    try {
      const questions = readQuestions(JSON.parse(candidate));
      if (questions.length >= MIN_QUESTIONS) return questions;
    } catch {
      // Not JSON. Try the next piece.
    }
  }
  return null;
}

const question = (
  id: string,
  title: string,
  selectionType: IntakeQuestion['selectionType'],
  labels: string[],
): IntakeQuestion => ({
  id,
  title,
  subtitle: null,
  selectionType,
  options: labels.map((label) => ({ value: label, label })),
  allowCustomInput: true,
});

/** For when no agent can write better ones. They fit any software mission. */
export const STANDARD_INTAKE_QUESTIONS: IntakeQuestion[] = [
  question('kind', 'What kind of work is this?', 'single', [
    'New feature',
    'Bug fix',
    'Cleanup without new behavior',
    'A new project from scratch',
  ]),
  question('scope', 'How far should the first version go?', 'single', [
    'The smallest version that works',
    'Complete, with edge cases and errors handled',
    'A rough prototype to try the idea',
  ]),
  question('priorities', 'What matters most?', 'multiple', [
    'Simple code',
    'Fits the existing code',
    'Speed',
    'Look and feel',
    'Security',
  ]),
  question('proof', 'How will you know it works?', 'multiple', [
    'Automated tests',
    'Typecheck and build pass',
    'I try it myself',
  ]),
];
