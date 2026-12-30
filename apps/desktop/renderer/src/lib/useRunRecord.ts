import type { AgentRun, AgentStreamEvent, FuseIpcApi, RunRecord } from '@fuse/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatIpcError } from './format.ts';

const NO_EVENTS: AgentStreamEvent[] = [];

/** What a run was told and did. `live` holds its steps since the page opened, or is undefined once it has ended. */
export function useRunRecord(
  api: FuseIpcApi,
  { id, status }: Pick<AgentRun, 'id' | 'status'>,
  live: AgentStreamEvent[] | undefined,
) {
  const [record, setRecord] = useState<RunRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    let current = true;
    api.getRunRecord(id).then(
      (next) => {
        if (!current) return;
        setRecord(next);
        setError(null);
      },
      (reason: unknown) => {
        if (current) setError(formatIpcError(reason));
      },
    );
    return () => {
      current = false;
    };
  }, [api, id]);

  const isLive = live !== undefined;
  useEffect(load, [load, status, isLive]);

  /** After a reload of the page, the start of a run is only on record. */
  const events = useMemo(() => {
    const recorded = record?.events ?? NO_EVENTS;
    const first = live?.[0];
    return live && first ? [...recorded.filter(({ timestamp }) => timestamp < first.timestamp), ...live] : recorded;
  }, [record, live]);

  return { record, events, error, reload: load };
}
