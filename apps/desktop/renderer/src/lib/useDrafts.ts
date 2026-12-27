import { useCallback, useRef, useState } from 'react';
import type { Composer } from './useOutbox.ts';

export type Drafts = ReturnType<typeof useDrafts>;

/** Home, Mentor and the command dock share the same draft and retry state per mission. */
export function useDrafts() {
  const [boxes, setBoxes] = useState<Record<string, Composer>>({});
  const sending = useRef(new Set<string>());
  const append = useCallback((id: string, text: string) => {
    setBoxes(prev => {
      const current = prev[id];
      const draft = [current?.draft, text].filter(Boolean).join('\n\n');
      return { ...prev, [id]: current?.outgoing?.restored ? { draft } : { ...current, draft } };
    });
  }, []);
  return { boxes, setBoxes, sending, append };
}
