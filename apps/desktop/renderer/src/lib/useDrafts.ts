import { useCallback, useState } from 'react';

export type Drafts = ReturnType<typeof useDrafts>;

/** The message in progress of each mission. The Mentor's box and the command dock share it: only one of them shows. */
export function useDrafts() {
  const [drafts, setDrafts] = useState<Record<string, string | undefined>>({});

  const change = useCallback((id: string, text: string) => {
    setDrafts((prev) => ({ ...prev, [id]: text }));
  }, []);

  /** Returns a message that got no reply, before anything typed since. */
  const putBack = useCallback((id: string, text: string) => {
    setDrafts((prev) => ({ ...prev, [id]: [text, prev[id]].filter(Boolean).join('\n\n') }));
  }, []);

  /** Adds text after what the user has already written. */
  const append = useCallback((id: string, text: string) => {
    setDrafts((prev) => ({ ...prev, [id]: [prev[id], text].filter(Boolean).join('\n\n') }));
  }, []);

  return { of: (id: string | null): string => (id && drafts[id]) || '', change, putBack, append };
}
