import type { SpecCheckpointId, SpecMilestone } from '@fuse/shared';

/** Words that say nothing on their own. An answer made of them alone is vague. */
const FILLER = new Set(
  (
    'a an and any are as at be best better but can clean cool do does everybody everyone everything anyone anybody ' +
    'app apps application for good great have i idk in is it its just kind like look looks lot make me modern more my ' +
    'nice of ok okay on one or people please really should simple so some something sort stuff sure that the thing ' +
    'things this to use user users very want we well what which who will with yeah yep yes you'
  ).split(' '),
);
/** An answer where the question is what the product needs, and a mistake anywhere else. */
const NEGATIVE = new Set(['no', 'none', 'nothing', 'nobody', 'not']);
const NEGATIVE_IS_AN_ANSWER = new Set<SpecCheckpointId>(['integrations', 'security', 'constraints']);
/** Fewer words with meaning than this get one follow-up question. */
const MIN_WORDS: Partial<Record<SpecCheckpointId, number>> = { problem: 4, pitch: 5, journey: 4, brand: 2 };
/** Some languages put no spaces between words, so a long answer is never vague. */
const NEVER_VAGUE_CHARS = 40;

const SKIP = new Set([
  'skip', 'skip it', 'skip this', 'skip this one', 'pass', 'next', 'you decide', 'you choose', 'you pick', 'decide for me',
  'up to you', 'your call', 'your choice', 'surprise me', 'no preference',
]);
const NO_IDEA = /^(?:idk|dunno|no idea|not sure|unsure|i(?:'m| am) not sure|i (?:don'?t|do not) know|whatever|anything)(?: yet)?$/;
const AGREEMENT =
  /^(?:yes|yep|yeah|ok|okay|sure|agreed?|fine|good|perfect|correct|keep(?: it| that| this)?|(?:that |this |it )?(?:looks|sounds) (?:good|right|fine)|that works|go|go ahead|lock(?: it| the spec)?|done|i agree)(?: (?:please|thanks|thank you|to me|as it is|like that))?$/;

const simplify = (text: string): string =>
  text
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:please|just) /, '')
    .replace(/[\s.!?]+$/, '')
    .replace(/ please$/, '');

export const isSkip = (text: string): boolean => SKIP.has(simplify(text));
export const isAgreement = (text: string): boolean => AGREEMENT.test(simplify(text).replaceAll(',', ''));

const words = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

function meaningfulWords(text: string, id: SpecCheckpointId): number {
  if (NO_IDEA.test(simplify(text))) return 0;
  return words(text).filter(
    (word) => !FILLER.has(word) && (!NEGATIVE.has(word) || NEGATIVE_IS_AN_ANSWER.has(id)),
  ).length;
}

/** True for "idk", "everyone", or "something modern". */
export const saysNothing = (text: string, id: SpecCheckpointId): boolean => meaningfulWords(text, id) === 0;

export function isVague(text: string, id: SpecCheckpointId): boolean {
  return saysNothing(text, id) || (meaningfulWords(text, id) < (MIN_WORDS[id] ?? 1) && text.trim().length < NEVER_VAGUE_CHARS);
}

/** The start of the user's words, for a reaction to them. */
export function quote(text: string, maxLength = 100): string {
  const line = text.replace(/\s+/g, ' ').trim().replace(/[.,;:]+$/, '');
  if (line.length <= maxLength) return `“${line}”`;
  const cut = line.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(' ');
  return `“${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:]+$/, '')}…”`;
}

const BULLET = /^\s*(?:[-*+•]|\d{1,2}[.)])\s+/;
const lines = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter(Boolean);
const sentences = (text: string): string[] => text.split(/(?<=[.!?])\s+|;\s+/).map((part) => part.trim()).filter(Boolean);

/** "iPhone app" keeps its spelling. */
const capitalize = (text: string): string =>
  /^\p{Ll}+(?=[\s,-]|$)/u.test(text) ? text.charAt(0).toUpperCase() + text.slice(1) : text;

/** One short statement each: lines, then sentences. Nothing the user wrote is dropped. */
export const splitStatements = (text: string): string[] =>
  lines(text).flatMap((line) => sentences(line.replace(BULLET, ''))).map((part) => capitalize(part.replace(/[.;]$/, '')));

const HEAD_END = String.raw`\s*(?:is|are)?\s*:\s*`;
const MUST_HEAD = new RegExp(
  `^(?:the )?(?:must[- ]?haves?|musts?|needs?|needed|required|in|keep|core|v1|mvp|version one|first version)${HEAD_END}`,
  'i',
);
const CUT_HEAD = new RegExp(
  `^(?:the )?(?:cut(?: list)?|cuts|out(?: of scope)?|not now|not yet|later|leave out|left out|won['’]?t haves?|nice[- ]to[- ]haves?|skip|drop|no)${HEAD_END}`,
  'i',
);
const CUT_START =
  /^(?:(?:and|but|we|i|i'll|we'll|can|will|would|let's) )*(?:cut|leave out|(?:drop|skip|remove)(?= the )|without|exclude|postpone|no|not|(?:don't|do not|doesn't|does not|won't) (?:need|have|want))\s+/i;
const CUT_END = /[\s,(]*\b(?:(?:(?:is|are) )?(?:not now|not yet|later(?: on)?|for later|can wait|out for now)|(?:is|are) out)\)?$/i;
const MUST_START =
  /^(?:(?:and|also|we|i|it|the app|version one|people|users?|they) )*(?:must have|must|needs? to have|needs? to|needs?|has to|have to|should have|should|wants?(?: to have)?)\s+/i;
const SPLIT_AND = /\s+(?:and|plus|&)\s+/i;
/** "And" is part of the name here. */
const KEEP_TOGETHER = /\b(drag|copy|search|sign in|black|terms|import)\s+and\s+(drop|paste|replace|out|white|conditions|export)\b/gi;

function tidy(item: string): string {
  const cleaned = item
    .replaceAll('\u0000', ' ')
    .replace(/^(?:and|plus|also|then) /i, '')
    .replace(/^(?:it|them|users?|people) to /i, '')
    .replace(/^(?:be able to|an?|the|any) /i, '')
    .replace(/[\s.,;:!]+$/, '')
    .trim();
  return capitalize(cleaned);
}

/** "a, b and c" is three items. */
function splitItems(text: string): string[] {
  const whole = text.replace(KEEP_TOGETHER, '$1\u0000and\u0000$2');
  const parts = whole.split(/,\s*/).filter((part) => part.trim());
  const last = parts.pop();
  return [...parts, ...(last?.replace(/^and\s+/i, '').split(SPLIT_AND) ?? [])];
}

export const uniqueItems = (items: string[]): string[] => [
  ...new Map(items.filter(Boolean).map((item) => [item.toLowerCase(), item])).values(),
];

export interface Scope {
  mustHaves: string[];
  cutList: string[];
}

/** Sorts an answer into what version one needs and what it leaves out. Everything unmarked is needed. */
export function readScope(text: string): Scope {
  const mustHaves: string[] = [];
  const cutList: string[] = [];
  const add = (part: string, cut: boolean) => {
    const item = part.trim().replaceAll('’', "'");
    const isCut = cut || CUT_START.test(item) || CUT_END.test(item);
    const name = tidy(item.replace(CUT_START, '').replace(CUT_END, '').replace(MUST_START, ''));
    if (name) (isCut ? cutList : mustHaves).push(name);
  };

  /** Set by a heading on its own line, for the lines below it. */
  let underCut = false;
  for (const line of lines(text)) {
    const isBullet = BULLET.test(line);
    for (const sentence of sentences(line.replace(BULLET, ''))) {
      const head = CUT_HEAD.exec(sentence) ?? MUST_HEAD.exec(sentence);
      const headCuts = CUT_HEAD.test(sentence);
      const rest = head ? sentence.slice(head[0].length) : sentence;
      if (head && !rest.trim()) {
        underCut = headCuts;
        continue;
      }
      const cut = head ? headCuts : underCut;
      if (isBullet && !head) {
        add(rest, cut);
        continue;
      }
      // "Cut the feed and the themes" cuts both.
      const startsCut = CUT_START.test(rest.replaceAll('’', "'"));
      for (const item of splitItems(rest)) add(item, cut || startsCut);
    }
  }
  const cut = uniqueItems(cutList);
  return { mustHaves: uniqueItems(mustHaves).filter((item) => !cut.some((other) => sameItem(item, other))), cutList: cut };
}

const sameItem = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const stem = (word: string): string => (word.length > 3 ? word.replace(/s$/, '') : word);

/** True when a text names an item: all of its words with meaning are in it. */
export function mentions(text: string, item: string): boolean {
  const said = new Set(words(text).map(stem));
  const needed = words(item).filter((word) => !FILLER.has(word));
  return needed.length > 0 && needed.every((word) => said.has(stem(word)));
}

/** The answer to "which of these can wait?". Items it does not name stay as they are. */
export function trimScope(scope: Scope, text: string): Scope {
  const named = scope.mustHaves.filter((item) => mentions(text, item));
  const keepsNamed = /\b(?:keep|only)\b/i.test(text);
  const cut = named.length === 0 ? [] : keepsNamed ? scope.mustHaves.filter((item) => !named.includes(item)) : named;
  return {
    mustHaves: scope.mustHaves.filter((item) => !cut.includes(item)),
    cutList: uniqueItems([...scope.cutList, ...cut]),
  };
}

const NUMBERED = /^(?:milestone\s+)?\d{1,2}\s*[.):-]\s+/i;

/** Milestones from numbered lines with bullets below them, from lines, or from "a, then b". Null when there are none. */
export function readMilestones(text: string): SpecMilestone[] | null {
  const rows = lines(text.replace(/\s+(?=(?:milestone\s+)?\d{1,2}[.):]\s)/gi, '\n'));
  const isNumbered = rows.some((row) => NUMBERED.test(row));
  const milestones: SpecMilestone[] = [];
  const addMilestone = (row: string) => {
    const [title = '', ...rest] = row.split(/:\s+/);
    const tasks = rest.length > 0 ? splitItems(rest.join(': ')).map(tidy).filter(Boolean) : [];
    if (tidy(title)) milestones.push({ title: tidy(title), tasks });
  };

  if (isNumbered) {
    for (const row of rows) {
      const last = milestones.at(-1);
      if (NUMBERED.test(row)) addMilestone(row.replace(NUMBERED, ''));
      else if (last) last.tasks.push(tidy(row.replace(BULLET, '')));
    }
  } else if (rows.length > 1) {
    for (const row of rows) addMilestone(row.replace(BULLET, ''));
  } else {
    const steps = text.split(/[,;.]?\s+(?:and\s+)?then\s+/i);
    for (const step of steps.length > 1 ? steps : splitItems(text)) addMilestone(step.replace(/^first,?\s+/i, ''));
  }
  return milestones.length > 1 ? milestones : null;
}
