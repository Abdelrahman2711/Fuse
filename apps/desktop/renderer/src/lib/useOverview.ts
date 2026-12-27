import type { FuseIpcApi, FuseOverview, MissionSession } from '@fuse/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatIpcError } from './format.ts';

/**
 * What the pages show about all missions. It is read again whenever `missions` is a new list, which also
 * happens after every run that ends. A failed read keeps what is shown.
 */
export function useOverview(api: FuseIpcApi, missions: MissionSession[]) {
  const [overview, setOverview] = useState<FuseOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const newest = useRef(0);

  const reload = useCallback(() => {
    newest.current += 1;
    const request = newest.current;
    api.getOverview().then(
      (next) => {
        if (request !== newest.current) return;
        setOverview(next);
        setError(null);
      },
      (reason: unknown) => {
        if (request === newest.current) setError(formatIpcError(reason));
      },
    );
  }, [api]);

  useEffect(reload, [reload, missions]);

  return { overview, error, reload };
}
