const FLUSH_MS = 80;

/** Joins the pieces of a streamed answer, so that the page does not redraw for every token. */
export function createTextBuffer(send: (text: string) => void) {
  let pending = '';
  let timer: ReturnType<typeof setTimeout> | null = null;

  function clear(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    pending = '';
  }

  function flush(): void {
    const text = pending;
    clear();
    if (text) send(text);
  }

  return {
    add(piece: string): void {
      pending += piece;
      if (pending) timer ??= setTimeout(flush, FLUSH_MS);
    },
    flush,
    clear,
  };
}
