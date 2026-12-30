import type { MissionSession } from '@fuse/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatIpcError } from './format.ts';

/**
 * Something a page shows about all missions. It is read again whenever `missions` is a new list, which also
 * happens after every run that ends, and when the user comes back to Fuse. A failed read keeps what is shown.
 */
export function usePageData<T>(read: () => Promise<T>, missions: MissionSession[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const newest = useRef(0);

  const reload = useCallback(() => {
    newest.current += 1;
    const request = newest.current;
    read().then(
      (next) => {
        if (request !== newest.current) return;
        setData(next);
        setError(null);
      },
      (reason: unknown) => {
        if (request === newest.current) setError(formatIpcError(reason));
      },
    );
  }, [read]);

  useEffect(reload, [reload, missions]);
  useEffect(() => {
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [reload]);

  return { data, error, reload };
}
