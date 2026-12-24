import type {
  AgentRunnerId,
  AgentStreamEvent,
  FileDiffSummary,
  FuseIpcApi,
  LifecycleStage,
  MissionEvent,
  MissionExecution,
  MissionSession,
} from '@fuse/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatIpcError } from './format.ts';

/** What the page asked for and is still waiting on. */
export type MissionActivity = 'sending' | 'starting' | 'stopping' | 'moving' | 'checking' | 'merging' | 'discarding';

export interface MissionView {
  events: MissionEvent[];
  execution: MissionExecution;
  files: FileDiffSummary[];
  /** Why the changes could not be read, or null. */
  filesError: string | null;
}

export type MissionActions = ReturnType<typeof useMission>['actions'];

type ByMission<T> = Record<string, T | undefined>;

/**
 * The open mission's timeline, agent work, and actions. Everything is kept per mission, so an answer
 * that arrives after the user opened another mission lands where it belongs.
 */
export function useMission(
  api: FuseIpcApi | null,
  missionId: string | null,
  /** Called with the new mission when it changed, and with null when only agents or times may have. */
  onChange: (updated: MissionSession | null) => void,
) {
  const [views, setViews] = useState<ByMission<MissionView>>({});
  const [loadErrors, setLoadErrors] = useState<ByMission<string>>({});
  const [activities, setActivities] = useState<ByMission<MissionActivity>>({});
  const [actionErrors, setActionErrors] = useState<ByMission<string>>({});
  /** Events of running runs, by run. An ended run is read from the main process. */
  const [live, setLive] = useState<Record<string, AgentStreamEvent[]>>({});
  const viewsRef = useRef(views);
  viewsRef.current = views;
  const busy = useRef(new Set<string>());
  const requests = useRef(new Map<string, number>());

  const load = useCallback(
    async (id: string) => {
      if (!api) return;
      const request = (requests.current.get(id) ?? 0) + 1;
      requests.current.set(id, request);
      try {
        const [events, execution, changes] = await Promise.all([
          api.listMissionEvents(id),
          api.getMissionExecution(id),
          api.getDiff(id).then(
            (files) => ({ files, filesError: null }),
            (reason: unknown) => ({ files: [], filesError: formatIpcError(reason) }),
          ),
        ]);
        // A newer request is on its way with newer data.
        if (requests.current.get(id) !== request) return;
        setViews((prev) => ({ ...prev, [id]: { events, execution, ...changes } }));
        setLoadErrors((prev) => ({ ...prev, [id]: undefined }));
        const ended = new Set(execution.runs.filter(({ status }) => status !== 'running').map((run) => run.id));
        setLive((prev) => Object.fromEntries(Object.entries(prev).filter(([runId]) => !ended.has(runId))));
      } catch (reason: unknown) {
        if (requests.current.get(id) !== request) return;
        setLoadErrors((prev) => ({ ...prev, [id]: formatIpcError(reason) }));
      }
    },
    [api],
  );

  useEffect(() => {
    if (missionId) void load(missionId);
  }, [load, missionId]);

  useEffect(() => {
    if (!api) return;
    const known = new Set<string>();
    let waiting: AgentStreamEvent[] = [];
    let frame = 0;
    // An agent sends many small pieces of text. The page draws them once per frame.
    const flush = () => {
      frame = 0;
      const batch = waiting;
      waiting = [];
      setLive((prev) => {
        const next = { ...prev };
        for (const event of batch) {
          const events = next[event.runId] ?? [];
          const last = events.at(-1);
          next[event.runId] =
            event.type === 'text' && last?.type === 'text'
              ? [...events.slice(0, -1), { ...last, content: last.content + event.content }]
              : [...events, event];
        }
        return next;
      });
    };
    const unsubscribe = api.onRunEvent((event) => {
      if (!known.has(event.runId)) {
        known.add(event.runId);
        // After a page reload, the start of a run is only on record in the main process.
        const recorded = viewsRef.current[event.missionId]?.execution.events ?? [];
        waiting.push(...recorded.filter(({ runId }) => runId === event.runId));
      }
      waiting.push(event);
      frame ||= requestAnimationFrame(flush);
      if (event.type === 'done' || event.type === 'error') {
        void load(event.missionId);
        onChange(null);
      }
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, [api, load, onChange]);

  /** Does one thing at a time per mission. Resolves to false when it failed, with the reason on the page. */
  async function act(activity: MissionActivity, work: (id: string, api: FuseIpcApi) => Promise<unknown>) {
    if (!api || !missionId || busy.current.has(missionId)) return false;
    const id = missionId;
    busy.current.add(id);
    setActivities((prev) => ({ ...prev, [id]: activity }));
    setActionErrors((prev) => ({ ...prev, [id]: undefined }));
    let succeeded = true;
    try {
      await work(id, api);
    } catch (reason: unknown) {
      succeeded = false;
      setActionErrors((prev) => ({ ...prev, [id]: formatIpcError(reason) }));
    }
    await load(id);
    onChange(null);
    busy.current.delete(id);
    setActivities((prev) => ({ ...prev, [id]: undefined }));
    return succeeded;
  }

  const actions = {
    /** Saves a note. No agent reads it now. */
    note: (text: string) => act('sending', (id, fuse) => fuse.postMissionMessage({ missionId: id, text })),
    /** Starts an agent, after moving the mission to `stage` when one is given. */
    run: (runnerId: AgentRunnerId, prompt: string, stage?: LifecycleStage) =>
      act('starting', async (id, fuse) => {
        if (stage) onChange(await fuse.updateMissionStage({ missionId: id, stage }));
        const result = await fuse.startRun(id, runnerId, prompt);
        if (!result.started) throw new Error(result.warning.message);
      }),
    stop: (runId: string) => act('stopping', (_id, fuse) => fuse.cancelRun(runId)),
    move: (stage: LifecycleStage) =>
      act('moving', async (id, fuse) => onChange(await fuse.updateMissionStage({ missionId: id, stage }))),
    check: () =>
      act('checking', async (id, fuse) => {
        onChange(await fuse.updateMissionStage({ missionId: id, stage: 'verify' }));
        await fuse.runVerify(id);
      }),
    merge: (message: string) =>
      act('merging', async (id, fuse) => onChange(await fuse.commitAndMerge(id, message))),
    discard: () => act('discarding', async (id, fuse) => onChange(await fuse.discardWorktree(id))),
  };

  const view = missionId ? (views[missionId] ?? null) : null;
  return {
    view,
    loadError: missionId ? (loadErrors[missionId] ?? null) : null,
    reload: () => {
      if (missionId) void load(missionId);
    },
    activity: missionId ? (activities[missionId] ?? null) : null,
    actionError: missionId ? (actionErrors[missionId] ?? null) : null,
    live,
    actions,
  };
}
