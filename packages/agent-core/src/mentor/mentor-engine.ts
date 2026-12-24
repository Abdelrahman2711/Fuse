import type { BuildEngineType, MentorMessage, MentorTurnResult, MissionSpec } from '@fuse/shared';
import { isSkip } from './answers.ts';
import { buildMentorPrompt, changeFromAnswer, parseMentorAnswer } from './engine-turn.ts';
import { openingMessage, takeGuidedTurn } from './guided-mentor.ts';
import { renderMissionSpec } from './spec-markdown.ts';
import { applyChange } from './spec-state.ts';

export { renderMissionSpec } from './spec-markdown.ts';
export { createMissionSpec, lockMissionSpec } from './spec-state.ts';

export interface MentorProvider {
  readonly engine: BuildEngineType;
  /** Resolves with the model's complete answer. Rejects with a readable Error. */
  complete(prompt: string, signal: AbortSignal): Promise<string>;
}

export interface MentorTurnInput {
  spec: MissionSpec;
  /** Everything said so far, oldest first, without `userText`. The first one is the idea. */
  messages: MentorMessage[];
  userText: string;
  signal: AbortSignal;
}

export interface MentorEngine {
  /** The opening message: a reaction to the idea and the first question. Uses no provider. */
  open(spec: MissionSpec): string;
  /** Never changes its input. Rejects only when `signal` is aborted. */
  takeTurn(input: MentorTurnInput): Promise<MentorTurnResult>;
}

/** Without a provider, the mentor asks its own guided questions and runs nothing. */
export function createMentorEngine(provider: MentorProvider | null): MentorEngine {
  return {
    open: openingMessage,

    async takeTurn({ spec, messages, userText, signal }) {
      signal.throwIfAborted();
      const current = spec.currentCheckpoint;
      const hasPushedBack = messages.slice(1).some(({ role, checkpointId }) => role === 'user' && checkpointId === current);
      const finish = (
        next: MissionSpec,
        reply: string,
        source: MentorTurnResult['source'],
        fallbackReason: string | null,
      ): MentorTurnResult => ({
        spec: next,
        markdown: renderMissionSpec(next),
        reply,
        completed: next.checkpoints[current].completedAt === null ? [] : [current],
        source,
        fallbackReason,
      });

      let fallbackReason: string | null = null;
      if (provider) {
        try {
          const text = await provider.complete(buildMentorPrompt(spec, messages, userText, hasPushedBack), signal);
          signal.throwIfAborted();
          const answer = parseMentorAnswer(text);
          if (!answer) throw new Error('The engine did not answer in the form Fuse needs.');
          if (isSkip(userText) && current !== 'review' && !answer.checkpointComplete) {
            throw new Error('The engine did not move on.');
          }
          const next = applyChange(spec, changeFromAnswer(spec, answer, userText), Date.now());
          return finish(next, answer.reply, provider.engine, null);
        } catch (error) {
          signal.throwIfAborted();
          fallbackReason = error instanceof Error && error.message ? error.message : 'The engine gave no answer.';
        }
      }
      const guided = takeGuidedTurn(spec, userText, hasPushedBack, Date.now());
      return finish(guided.spec, guided.reply, 'guided', fallbackReason);
    },
  };
}
