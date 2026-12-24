/** Words that say nothing about what an item is. */
const FILLER = new Set(
  (
    'a an and any are as at be best better but can clean cool do does everybody everyone everything anyone anybody ' +
    'app apps application for good great have i idk in is it its just kind like look looks lot make me modern more my ' +
    'nice of ok okay on one or people please really should simple so some something sort stuff sure that the thing ' +
    'things this to use user users very want we well what which who will with yeah yep yes you'
  ).split(' '),
);
const words = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

const BULLET = /^\s*(?:[-*+•]|\d{1,2}[.)])\s+/;
const lines = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter(Boolean);
const sentences = (text: string): string[] => text.split(/(?<=[.!?])\s+|;\s+/).map((part) => part.trim()).filter(Boolean);

/** "iPhone app" keeps its spelling. */
const capitalize = (text: string): string =>
  /^\p{Ll}+(?=[\s,-]|$)/u.test(text) ? text.charAt(0).toUpperCase() + text.slice(1) : text;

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

const uniqueItems = (items: string[]): string[] => [
  ...new Map(items.filter(Boolean).map((item) => [item.toLowerCase(), item])).values(),
];

interface Scope {
  mustHaves: string[];
  cutList: string[];
}

/** Sorts a text into what it asks for and what it leaves out. Everything unmarked is asked for. */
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
