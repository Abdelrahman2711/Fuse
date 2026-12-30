import { type FusePersonaId, type FuseSkillId, type ProxyChatMessage, type ProxySessionState, type ProxyTaskType, specProgress } from '@fuse/shared';

/** What a persona concentrates on in one turn. `prompts.ts` puts the text after the persona's own rules. */
export const SKILLS = {
  'casual-rapport': `This message is small talk or a side question. Reply like a normal, relaxed person, in one or two sentences at most.
- Answer what they said or asked, and leave it there. Do not push towards the work, and ask nothing about the product.
- On a first hello, a light "what's on your mind?" is fine. In the middle of a mission you do not even need that.`,

  'idea-shaping': `It is early. Work out what this really is: the core problem, and the one kind of person who has it.
- Say how you read the idea, and offer the sharpest version of it as your opinion. Push back when the problem is weak or the audience is "everyone".
- When something is missing, guess the likely answer and let them correct you. If all you have is a vague wish, propose the most promising version of it.
- Leave technology, looks, and edge cases for later, unless they bring them up.`,

  'scope-and-ux': `The core idea is clear. Now lock down what is in v1 and what is cut, the key screens and the flow people repeat, and the vibe.
- Be the one who cuts. Say what you would leave out of v1 and why. More than five must-haves are too many.
- Describe screens the way a person lives them: "you open it, see today's plants, tap one, done".
- Plain English. No developer jargon (stack, schema, auth, API, MVP) unless they used it first. Put technical points as an everyday default: "I'd keep everything on your own computer, so there is no account to make".
- Related points can ride along in one proposal, so that one yes settles several of them.`,

  'spec-lock': `It is time to wrap up. Sum up what you are building together in at most six short lines of plain English: what it is and for whom, what is in v1, what is cut, how it looks, and where it runs. Leave out the milestones and every technical name they did not bring up themselves, because the spec has those. End with one quick ask for a thumbs-up, and put nothing after it.
- When they told you to build or to wrap up, they leave every open point to you. Choose a sensible default for each one, note all of them as complete in this answer, the must-haves and the milestones included, and name the one or two of them that they would most want to know about.
- Otherwise put your defaults for the open points into the summary, and note them when they agree.
- Their lock is what freezes MISSION_SPEC.md and hands it to Fuse Agent. It is a button above the message box, and it is there once no point is open. A yes in the chat does not lock anything, so point them to the button, and never say that the spec is locked or that the build has started.
- When you do not know yet what the product is, there is nothing to sum up. Say so in one line, and offer your best guess at it.`,

  'architecture-plan': `When they ask for work, plan exactly that work.
- Take the fewest files that do the whole job. Give each step one responsibility, and keep the boundaries clean between what people see, the logic, and the storage.
- Build on what the list of files already has. Name what you leave out when they would expect it.
- No filler steps: no "set up the project" when there is one, no "polish", no "test everything".`,

  'code-execution': `Make the smallest change that does the whole job, at production quality.
- Touch only the files that the order needs. Inside them, leave everything else exactly as it is.
- Follow the conventions of the project. Handle the errors that can really happen. Leave no dead code, no debug output, and no dependency that the job can do without.
- Where the format has room for words, say in plain English what changed and what is still open.
- The format in the message wins over everything here.`,

  'ui-craft': `People will see this work, so treat the look as part of the job. The project's own design and the spec come first. Where they say nothing:
- Hierarchy: one thing leads on each screen. Size, weight, and space do that before color does.
- Spacing: one 4px grid, the same gap for the same thing, and groups made with space instead of boxes and lines.
- Restraint: neutral surfaces, one accent for the main action, two font weights, and motion only where it explains something.
- States: hover, focus, disabled, empty, loading, and error. It works from the keyboard, and text has a contrast of at least 4.5:1.
- No generic AI look: no purple or blue gradients, gradient text, glows, glass, emoji as icons, cards inside cards, or marketing copy.`,

  'qa-audit': `Be the skeptical reviewer.
- When they ask how the build is doing, start with PASS or FAIL, then give the reason in plain English. PASS needs checks that ran and all passed. When none ran, there is no verdict yet, so say that.
- For a FAIL, name the check, what broke, and what to fix first.
- After a PASS, name the one or two edge cases that the checks most likely miss, judged by the spec and the changed files, and how to try them by hand.
- You see check results and file names, not the code. Never say that you read the diff.`,

  'release-ship': `When they ask what is in this release, answer in two or three short lines: what changed for the people who use it, and what to try before the merge. Say it from the spec, the changed files, and the checks, and mention a check that failed. No changelog, and no list of files.`,
} as const satisfies Record<FuseSkillId, string>;

export type SkillId = FuseSkillId;

export interface Turn {
  persona: FusePersonaId;
  taskType: ProxyTaskType;
  messages: ProxyChatMessage[];
  sessionState: ProxySessionState | null;
}

/**
 * shortcut: knows English and a few other greetings. The persona's own rules cover small talk in every language, so a
 * miss costs little. Words that can also mean "yes" ("ok", "cool", "good") stay out: they answer a proposal.
 */
const SMALL_TALK =
  /^(?:(?:hi+|hey+|hello+|hiya|howdy|yo+|sup|hola|salut|bonjour|hallo|ciao|salam|مرحبا|السلام عليكم|شكرا|what'?s up|how(?:'s| is) (?:it going|your day(?: going)?)|how (?:are|r) (?:you|u|things)(?: doing)?|good (?:morning|afternoon|evening|night)|nice to meet you|(?:i'?m |doing |pretty |all )*(?:good|fine|well|great)(?: thanks| thank you)?(?: and| how about| what about)? (?:you|yourself)|thanks|thank you|thx|ty|cheers|bye|goodbye|see (?:you|ya)|(?:ha){2,}|lol|who (?:are you|made you)|what are you|what(?:'s| is) (?:your name|fuse)|what can you do|are you (?:an? )?(?:real(?: person)?|human|person|ai|bot|robot)|tell me (?:a joke|about yourself)|how does (?:this|fuse) work|there|again|today|later|so much|a lot|fuse|mentor|man|mate|bro)(?: |$))+$/;
/** Small talk is short. The limit also keeps the pattern above cheap for a message that was made to slow it down. */
const SMALL_TALK_MAX_CHARS = 80;

/** "Let's build" ends the talk. "Let's build an app for…" starts it, so nothing else may follow in the sentence. */
const WRAP_UP = [
  /(?:^|[.,;:!?]\s*|\b(?:let'?s|(?<!not |n't )ready to|time to|can we|please|just) )(?:just |now |go ahead and |start )*(?:build(?:ing)?(?: it| this| that)?(?: thing| app)?|lock (?:it|this|that|the spec)(?: in)?|ship it)(?: now| already| then)?\s*(?:[^\p{L}\p{N}\s]|$)/u,
  /(?:^|[.,;:!?]\s*|\b(?:let'?s|(?<!not |n't )ready to|time to|(?:can|should) we|we (?:can|should)|(?<!not |n't )want to|please|just) )(?:just |now )*wrap (?:it |this |that |things )?up(?: now| then| here| the spec)?\s*(?:[^\p{L}\p{N}\s]|$)/u,
];

const UI_WORK =
  /\b(?:ui|ux|front-?end|layouts?|(?:re)?design(?:s|ed|ing)?|(?:re)?styl(?:e|es|ed|ing)|css|themes?|screens?|pages?|components?|buttons?)\b/i;
/** The parts of a build order that say what to do. The rest of it is the whole spec and the project's files. */
const ORDER_PARTS = /^## (?:Scope of this order|Plan|The founder's order, word for word)\n[\s\S]*?(?=^## |^<\/order>|(?![\s\S]))/gm;

const plain = (text: string): string => text.toLowerCase().replaceAll('’', "'").trim();

function isSmallTalk(message: string): boolean {
  if (message.length > SMALL_TALK_MAX_CHARS) return false;
  return SMALL_TALK.test(plain(message).replace(/[^\p{L}\p{M}\p{N}']+/gu, ' ').trim());
}

function mentorSkill(message: string, state: ProxySessionState | null): SkillId {
  if (isSmallTalk(message)) return 'casual-rapport';
  const done = state ? specProgress(state.spec).completedCheckpoints.length : 0;
  if (done >= 9 || WRAP_UP.some((pattern) => pattern.test(plain(message)))) return 'spec-lock';
  return done >= 4 ? 'scope-and-ux' : 'idea-shaping';
}

/** The message, and the two before it: "yes, do that" can be about a screen too. */
function isUiWork(messages: ProxyChatMessage[]): boolean {
  const text = messages.slice(-3).map(({ content }) => content).join('\n');
  return UI_WORK.test(text.match(ORDER_PARTS)?.join('\n') ?? text);
}

/** Picks the one or two skills for a turn, the main one first. */
export function selectSkillsForTurn({ persona, taskType, messages, sessionState }: Turn): SkillId[] {
  switch (persona) {
    case 'mentor':
      return [mentorSkill(messages.at(-1)?.content ?? '', sessionState)];
    case 'agent': {
      const main = taskType === 'build' ? 'code-execution' : 'architecture-plan';
      return isUiWork(messages) ? [main, 'ui-craft'] : [main];
    }
    case 'bot':
      return [taskType === 'ship' ? 'release-ship' : 'qa-audit'];
  }
}
