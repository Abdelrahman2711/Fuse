import type { AgentStreamEvent } from '@fuse/shared';

export type StreamItem =
  | { kind: 'text' | 'terminal' | 'error'; content: string }
  /** Short lines about what the agent does, such as a file it read. */
  | { kind: 'steps'; steps: { content: string; filePath: string | null }[] }
  | { kind: 'diff'; action: string; filePath: string | null; content: string };

/** Turns a run's events into what the page shows: joined text, grouped steps, and edits with their diff. */
export function groupEvents(events: AgentStreamEvent[]): StreamItem[] {
  const items: StreamItem[] = [];
  for (const { type, content, filePath = null } of events) {
    const previous = items.at(-1);
    switch (type) {
      case 'text':
        if (previous?.kind === 'text') previous.content += content;
        else items.push({ kind: 'text', content });
        break;
      case 'status':
      case 'tool_use':
        if (previous?.kind === 'steps') previous.steps.push({ content, filePath });
        else items.push({ kind: 'steps', steps: [{ content, filePath }] });
        break;
      case 'diff': {
        // The diff takes the place of the step that announced it.
        const steps = previous?.kind === 'steps' ? previous.steps : [];
        const announced = steps.findLastIndex((step) => step.filePath !== null && step.filePath === filePath);
        const [step] = announced === -1 ? [] : steps.splice(announced, 1);
        if (previous?.kind === 'steps' && steps.length === 0) items.pop();
        items.push({ kind: 'diff', action: step?.content ?? 'Edit', filePath, content });
        break;
      }
      case 'terminal':
      case 'error':
        items.push({ kind: type, content });
        break;
      case 'done':
        // The run's status already says that it ended.
        break;
    }
  }
  return items;
}
