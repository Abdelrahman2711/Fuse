import { type AgentStreamEventType, API_PROVIDER_NAMES } from '@fuse/shared';
import type { ManagedApiProvider } from '../providers/managed-api-provider.ts';
import { applyAnswer, describeProject } from './file-writer.ts';
import { createTextBuffer } from './text-buffer.ts';
import type { AgentRunner } from './types.ts';

/** About 80,000 tokens of code. With the answer it fits in 131,072, the smallest context in the routing. */
const PROMPT_MAX_CHARS = 240_000;
/** The most that every model in the builder's routing accepts. */
const BUILD_MAX_OUTPUT_TOKENS = 16_384;
/** A reasoning model spends part of this before its answer starts. */
const REPLY_MAX_OUTPUT_TOKENS = 8192;

/** The cloud models have no tools: they get the project's files with the prompt, and Fuse writes what they answer. */
export function createManagedRunner(provider: Pick<ManagedApiProvider, 'complete'>): AgentRunner {
  return {
    id: 'managed-api',
    preflight: async () => null,

    async run({ missionId, runId, prompt, cwd, access, signal, emit }) {
      const say = (type: AgentStreamEventType, content: string, filePath?: string) => {
        const event = { missionId, runId, runnerId: 'managed-api' as const, type, content, timestamp: Date.now() };
        emit(filePath === undefined ? event : { ...event, filePath });
      };
      const pieces = createTextBuffer((text) => say('text', text));
      const edits = access === 'edit';
      try {
        const content = edits
          ? `${prompt}\n\n${await describeProject(cwd, prompt, PROMPT_MAX_CHARS - prompt.length)}`
          : prompt;
        const { text, route } = await provider.complete({
          role: edits ? 'builder' : 'mentor',
          missionId: missionId || null,
          messages: [{ role: 'user', content }],
          maxOutputTokens: edits ? BUILD_MAX_OUTPUT_TOKENS : REPLY_MAX_OUTPUT_TOKENS,
          signal,
          onRoute(next) {
            pieces.flush();
            say('status', `Asking ${next.model} on ${API_PROVIDER_NAMES[next.provider]}`);
          },
          onText: pieces.add,
        });
        signal.throwIfAborted();
        pieces.flush();
        const problem = edits ? await applyAnswer(cwd, text, route.model, say) : null;
        if (problem !== null) throw new Error(problem);
        say('done', '');
        return { status: 'succeeded', text };
      } catch (error) {
        if (signal.aborted) {
          pieces.clear();
          say('done', 'Stopped');
          return { status: 'cancelled', text: '' };
        }
        pieces.flush();
        say('error', error instanceof Error ? error.message : String(error));
        return { status: 'failed', text: '' };
      }
    },
  };
}
