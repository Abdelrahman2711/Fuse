import type { Drafts } from './useDrafts.ts';

export interface Composer {
  draft: string;
  outgoing?: { status: 'pending' | 'failed'; text: string; restored: boolean };
}

/** One unacknowledged message per mission. A later draft never becomes part of a retry. */
export function useOutbox({ boxes, setBoxes, sending }: Drafts, id: string | null, deliver: (text: string) => Promise<boolean>) {
  const box = (id && boxes[id]) || { draft: '' };
  const failed = box.outgoing?.status === 'failed' ? box.outgoing : undefined;

  function update(change: (current: Composer) => Composer) {
    if (!id) return;
    setBoxes(prev => ({ ...prev, [id]: change(prev[id] ?? { draft: '' }) }));
  }

  async function send(suggestion?: string) {
    const original = suggestion ?? box.draft;
    if (!id || !original.trim() || sending.current.has(id)) return;
    if (failed && !failed.restored && suggestion !== failed.text) return;
    sending.current.add(id);
    update(current => ({
      draft: suggestion === undefined || failed?.restored ? '' : current.draft,
      outgoing: { status: 'pending', text: original, restored: false },
    }));
    let sent = false;
    try {
      sent = await deliver(original.trim());
    } catch {
      // A rejected bridge call must release the slot just like a negative acknowledgement.
      sent = false;
    } finally {
      sending.current.delete(id);
      update(({ draft }) => sent ? { draft } : {
        draft: draft || original,
        outgoing: { status: 'failed', text: original, restored: !draft },
      });
    }
  }

  return {
    ...box,
    blocked: !!failed && !failed.restored,
    changeDraft: (draft: string) => update(current =>
      current.outgoing?.restored ? { draft } : { ...current, draft }),
    send,
    retry: failed ? () => send(failed.text) : undefined,
    dismiss: () => update(({ draft }) => ({ draft })),
  };
}
