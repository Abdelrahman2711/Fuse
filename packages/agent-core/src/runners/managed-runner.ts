import type { AgentStreamEventType } from '@fuse/shared';
import type { AskPersona } from '../providers/fuse-proxy-client.ts';
import { applyAnswer, describeProject, withoutFiles } from './file-writer.ts';
import type { AgentRunner } from './types.ts';

/** About 80,000 tokens of code. With the answer it fits in 131,072, the smallest context behind the proxy. */
const PROMPT_MAX_CHARS = 240_000;

/** Fuse Agent has no tools: it gets the project's files with the prompt, and Fuse writes what it answers. */
export function createManagedRunner(ask: AskPersona): AgentRunner {
  return {
    id: 'managed-api',
    preflight: async () => null,

    async run({ missionId, runId, prompt, cwd, access, signal, emit }) {
      const say = (type: AgentStreamEventType, content: string, filePath?: string) => {
        const event = { missionId, runId, runnerId: 'managed-api' as const, type, content, timestamp: Date.now() };
        emit(filePath === undefined ? event : { ...event, filePath });
      };
      try {
        if (access !== 'edit') throw new Error('Fuse Agent only builds.');
        say('status', 'Reading the project');
        const project = await describeProject(cwd, prompt, PROMPT_MAX_CHARS - prompt.length);
        say('status', 'Writing the code');
        const { reply } = await ask({
          missionId,
          persona: 'agent',
          taskType: 'build',
          messages: [{ role: 'user', content: `${prompt}\n\n${project}` }],
          sessionState: null,
          signal,
        });
        signal.throwIfAborted();
        const problem = await applyAnswer(cwd, reply, 'Fuse', say);
        if (problem !== null) throw new Error(problem);
        const summary = withoutFiles(reply);
        if (summary) say('text', summary);
        say('done', '');
        return { status: 'succeeded', text: summary };
      } catch (error) {
        if (signal.aborted) {
          say('done', 'Stopped');
          return { status: 'cancelled', text: '' };
        }
        say('error', error instanceof Error ? error.message : String(error));
        return { status: 'failed', text: '' };
      }
    },
  };
}
