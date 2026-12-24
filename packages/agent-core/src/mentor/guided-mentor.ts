import type { MissionSpec, SpecCheckpointId, SpecMilestone } from '@fuse/shared';
import {
  isAgreement,
  isSkip,
  isVague,
  mentions,
  quote,
  readMilestones,
  readScope,
  saysNothing,
  splitStatements,
  trimScope,
  uniqueItems,
} from './answers.ts';
import { applyChange, keepSpec, type SpecChange } from './spec-state.ts';

const MAX_MUST_HAVES = 5;

type Asked = Exclude<SpecCheckpointId, 'review'>;

interface Guide {
  /** The trade-off, then one question. */
  question: string;
  /** For an answer that says too little. One question that is easier to answer. */
  followUp: string;
  /** What Fuse picks when the user leaves it open. */
  pick: (spec: MissionSpec) => string;
  /** Goes in front of the user's own words. */
  heard: string;
}

const GUIDES: Record<Asked, Guide> = {
  problem: {
    question:
      'A product for one specific group is easier to build, and to judge, than one for everybody. Who has this problem, and what do they do about it today?',
    followUp: 'Think of one person who would use this next week. Who are they, and what do they do today instead?',
    pick: () => 'The first user is you, and after that people in the same situation',
    heard: 'The first user is on record',
  },
  pitch: {
    question:
      'One sentence decides what gets built and what does not. How would you describe it to a stranger, and why would they pick it over what they use now?',
    followUp: 'Can you finish this sentence: “It is a … for …, and unlike … it …”?',
    pick: ({ title }) => `The pitch is the idea as you typed it: ${title}`,
    heard: 'I will hold every feature against this line',
  },
  scope: {
    question:
      'Every must-have moves the day someone can try it further away, so three beat seven. What does version one have to do, and what do you leave out on purpose?',
    followUp: 'If it had to be ready on Friday, which two or three things would have to work?',
    pick: () => 'Version one is the core of the idea and nothing else',
    heard: '',
  },
  journey: {
    question:
      'The first minute decides whether people come back. What happens between opening it and the first useful result?',
    followUp: 'Someone opens it for the first time. What do they do first, and what do they have a minute later?',
    pick: () => 'Open it, do the main thing once without any setup, and see the result',
    heard: 'I will judge version one by this flow',
  },
  brand: {
    question:
      'A clear character settles a hundred small design arguments before they start. How should it look and feel, and which product comes close?',
    followUp: 'Which one product would you borrow the look of, and what do you like about it?',
    pick: () => 'Quiet and exact: neutral colors, one accent, readable type, and no decoration',
    heard: 'The look to aim for',
  },
  stack: {
    question:
      'A stack you know ships sooner, and a new one costs time to learn. Where should it run, and what do you want it built with?',
    followUp: 'Where should it open first: a browser, a phone, a desktop window, or a terminal?',
    pick: () => 'The stack the folder already uses. In an empty folder: TypeScript, React, and SQLite',
    heard: 'It gets built on this',
  },
  integrations: {
    question:
      'Each outside service adds a cost and one more thing that can fail. Which AI models or services does version one need, if any?',
    followUp: 'Does anything have to happen outside your own code, such as a language model, email, or payments?',
    pick: () => 'No AI and no outside services in version one',
    heard: 'On outside services',
  },
  security: {
    question:
      'Accounts let people sync, and make you responsible for their data. Who signs in, what is stored, and what must stay private?',
    followUp: 'Which data would hurt someone if it leaked?',
    pick: () => 'No accounts. The data stays on the user’s device, and nothing is sent anywhere',
    heard: 'On accounts and data',
  },
  constraints: {
    question:
      'A limit is cheaper to plan for now than to hit later. What limits you in time, money, or hardware, and what must still work when something fails?',
    followUp: 'Which limit is the tightest: time, money, or the PC it runs on?',
    pick: () => 'One developer, no paid services, and no data lost when something fails',
    heard: 'I will plan around this',
  },
  milestones: {
    question:
      'Small steps that you can try beat one big release at the end. In which order do you want to build it?',
    followUp: 'What is the first thing you want to be able to try?',
    pick: () => 'Build in the order of the must-haves',
    heard: 'On the build order',
  },
};

const list = (items: string[]): string => items.join(', ');
const numbered = (milestones: SpecMilestone[]): string =>
  milestones.map(({ title }, index) => `${index + 1}. ${title}`).join('\n');

/** Two to four steps from the must-haves, for a user who did not name any. */
export function deriveMilestones(spec: MissionSpec): SpecMilestone[] {
  const items = spec.mustHaves.length > 0 ? spec.mustHaves : [spec.title];
  const finish: SpecMilestone = {
    title: 'Errors, empty states, and a last check',
    tasks: ['Handle every error and empty state', 'Go through the main flow from start to end'],
  };
  if (items.length < 4) return [...items.map((item) => ({ title: item, tasks: [] })), finish];
  const size = Math.ceil(items.length / 4);
  const steps: SpecMilestone[] = [];
  for (let start = 0; start < items.length; start += size) {
    const group = items.slice(start, start + size);
    steps.push({ title: list(group), tasks: group.length > 1 ? group : [] });
  }
  return steps;
}

export function openingMessage(spec: MissionSpec): string {
  return `You want to build ${quote(spec.idea, 160)}. Before anyone writes code, we settle what it is and what it is not.

${GUIDES.problem.question}

You can say “skip” at any point, and I decide.`;
}

function summarize(spec: MissionSpec): string {
  const first = (id: SpecCheckpointId) => spec.checkpoints[id].decisions[0];
  const rows: [string, string | undefined][] = [
    ['For', first('problem')],
    ['Pitch', first('pitch')],
    ['Version one', list(spec.mustHaves)],
    ['Left out', list(spec.cutList)],
    ['Built with', first('stack')],
    ['First milestone', spec.milestones[0]?.title],
  ];
  const summary = rows.flatMap(([label, value]) => (value ? [`- **${label}:** ${value.replace(/\s+/g, ' ')}`] : []));
  return `Every checkpoint is done. This is the blueprint:

${summary.join('\n')}

Read the whole spec before you lock it, because nothing changes it after that. What is wrong or missing?`;
}

/** The question for the checkpoint that is open now. */
function nextQuestion(spec: MissionSpec): string {
  const id = spec.currentCheckpoint;
  if (id === 'review') return summarize(spec);
  if (id !== 'milestones') return GUIDES[id].question;
  return `Small steps that you can try beat one big release at the end. From what version one has to do, I would build in this order:

${numbered(deriveMilestones(spec))}

Do you keep this order, or what would you change?`;
}

function describeScope({ mustHaves, cutList }: Pick<MissionSpec, 'mustHaves' | 'cutList'>): string {
  const kept = `Version one is ${mustHaves.length === 1 ? 'one thing' : `${mustHaves.length} things`}: ${list(mustHaves)}.`;
  return cutList.length > 0
    ? `${kept} Left out: ${list(cutList)}.`
    : `${kept} Nothing is cut yet, so say so when something can wait.`;
}

interface Turn {
  spec: MissionSpec;
  reply: string;
}

/** Deterministic, and runs nothing. `hasPushedBack` is true when the open checkpoint already got an answer. */
export function takeGuidedTurn(spec: MissionSpec, text: string, hasPushedBack: boolean, now: number): Turn {
  const id = spec.currentCheckpoint;
  const change = (part: Partial<SpecChange>) => applyChange(spec, { ...keepSpec(spec), ...part }, now);
  if (id === 'review') return takeReviewTurn(spec, text, change);

  const guide = GUIDES[id];
  const known = spec.checkpoints[id].decisions;
  const nothingSaid = saysNothing(text, id);
  const askAgain = (reason: string, part: Partial<SpecChange> = {}): Turn => ({ spec: change(part), reply: reason });
  const moveOn = (reaction: string, part: Partial<SpecChange>): Turn => {
    const next = change({ ...part, completesCheckpoint: true });
    const cut = id === 'scope' ? [] : spec.cutList.filter((item) => mentions(text, item));
    const reminder = cut.length > 0 && `${list(cut)}: that is on the cut list, so version one leaves it out.`;
    return { spec: next, reply: [reaction, reminder, nextQuestion(next)].filter(Boolean).join('\n\n') };
  };
  const pick = (part: Partial<SpecChange> = {}): Turn => {
    const picked = guide.pick(spec);
    return moveOn(`You leave this to me, so I decide: ${picked}.`, { decisions: [...known, picked], ...part });
  };
  const vagueReply = `${quote(text, 60)} leaves too much open to build on. ${guide.followUp}`;

  if (id === 'milestones') {
    const derived = deriveMilestones(spec);
    if (isSkip(text) || isAgreement(text) || (nothingSaid && hasPushedBack)) {
      return moveOn('We build in that order.', { milestones: derived });
    }
    if (nothingSaid) return askAgain(vagueReply);
    const read = readMilestones(text);
    return read
      ? moveOn(`This is the build order:\n\n${numbered(read)}`, { milestones: read })
      : moveOn(`${guide.heard}: ${quote(text)}. The order of the must-haves stays, and your note goes with it.`, {
          milestones: derived,
          decisions: [...known, ...splitStatements(text)],
        });
  }

  if (id === 'scope') {
    const fallback = { mustHaves: spec.mustHaves.length > 0 ? spec.mustHaves : [spec.title] };
    if (isSkip(text)) return pick(fallback);
    const draft = { mustHaves: spec.mustHaves, cutList: spec.cutList };
    // The question before this one was which of these can wait.
    if (hasPushedBack && draft.mustHaves.length > 0) {
      const scope = trimScope(draft, text);
      return moveOn(describeScope(scope), scope);
    }
    const read: typeof draft = nothingSaid ? { mustHaves: [], cutList: [] } : readScope(text);
    const scope = { mustHaves: read.mustHaves, cutList: uniqueItems([...draft.cutList, ...read.cutList]) };
    if (scope.mustHaves.length === 0) {
      return hasPushedBack ? pick({ ...fallback, cutList: scope.cutList }) : askAgain(vagueReply, scope);
    }
    if (scope.mustHaves.length > MAX_MUST_HAVES && !hasPushedBack) {
      return askAgain(
        `That is ${scope.mustHaves.length} must-haves: ${list(scope.mustHaves)}. Each one delays the day someone can try it. Which of them can wait until after version one?`,
        scope,
      );
    }
    return moveOn(describeScope(scope), scope);
  }

  if (isSkip(text) || (nothingSaid && hasPushedBack && known.length === 0)) return pick();
  if (nothingSaid && hasPushedBack) return moveOn(`We go with what you said: ${quote(list(known))}.`, {});
  const decisions = nothingSaid ? known : [...known, ...splitStatements(text)];
  if (!hasPushedBack && isVague(text, id)) return askAgain(vagueReply, { decisions });
  return moveOn(`${guide.heard}: ${quote(text)}.`, { decisions });
}

function takeReviewTurn(spec: MissionSpec, text: string, change: (part: Partial<SpecChange>) => MissionSpec): Turn {
  if (isAgreement(text) || isSkip(text) || saysNothing(text, 'review')) {
    return {
      spec: change({}),
      reply: 'Nothing is left to settle. Lock the spec to choose who builds it, or tell me what to correct.',
    };
  }
  // Only a must-have can be cut here: "by email, not push" is a correction, not a cut.
  const wishes = readScope(text).cutList;
  const cutNow = spec.mustHaves.filter((item) => wishes.some((wish) => mentions(wish, item)));
  const next = change({
    decisions: [...spec.checkpoints.review.decisions, ...splitStatements(text)],
    mustHaves: spec.mustHaves.filter((item) => !cutNow.includes(item)),
    cutList: uniqueItems([...spec.cutList, ...cutNow]),
  });
  const cut = cutNow.length > 0 ? ` Cut from version one: ${list(cutNow)}.` : '';
  return {
    spec: next,
    reply: `The correction is in the spec, and it overrides what was said before: ${quote(text)}.${cut}\n\nIs anything else wrong, or do you lock it?`,
  };
}
