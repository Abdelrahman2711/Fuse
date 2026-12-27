import type {
  AgentStreamEvent,
  EnginePermissions,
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
export type MissionActivity =
  /** A persona is writing a reply. */
  | 'replying'
  | 'granting'
  | 'starting'
  | 'stopping'
  | 'moving'
  | 'checking'
  | 'merging'
  | 'discarding';

/** How often the changes are read again while an engine works. */
const LIVE_DIFF_MS = 1500;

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
  /** Called with the new mission when it changed, and with null when only its time or the token usage may have. */
  onChange: (updated: MissionSession | null) => void,
) {
  const [views, setViews] = useState<ByMission<MissionView>>({});
  const [loadErrors, setLoadErrors] = useState<ByMission<string>>({});
  const [activities, setActivities] = useState<ByMission<MissionActivity>>({});
  const [actionErrors, setActionErrors] = useState<ByMission<string>>({});
  /** The message that waits for a persona's reply. */
  const [pendingTexts, setPendingTexts] = useState<ByMission<string>>({});
  /** Events of running runs, by run. An ended run is read from the main process. */
  const [live, setLive] = useState<Record<string, AgentStreamEvent[]>>({});
  const viewsRef = useRef(views);
  viewsRef.current = views;
  const busy = useRef(new Set<string>());
  const cancelled = useRef(new Set<string>());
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
    const diffTimers = new Map<string, number>();
    const refreshFiles = (id: string) => {
      diffTimers.delete(id);
      const request = requests.current.get(id);
      api.getDiff(id).then(
        (files) => {
          // A full load has started since, and has newer changes.
          if (requests.current.get(id) !== request) return;
          setViews((prev) => (prev[id] ? { ...prev, [id]: { ...prev[id], files, filesError: null } } : prev));
        },
        () => {
          // The next step of the run tries again.
        },
      );
    };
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
      } else if (event.type !== 'text' && viewsRef.current[event.missionId] && !diffTimers.has(event.missionId)) {
        diffTimers.set(event.missionId, window.setTimeout(refreshFiles, LIVE_DIFF_MS, event.missionId));
      }
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
      for (const timer of diffTimers.values()) clearTimeout(timer);
    };
  }, [api, load, onChange]);

  /** Does one thing at a time per mission. Resolves to false when it failed, with the reason on the page. */
  async function act(activity: MissionActivity, work: (id: string, api: FuseIpcApi) => Promise<unknown>) {
    if (!api || !missionId || busy.current.has(missionId)) return false;
    const id = missionId;
    busy.current.add(id);
    cancelled.current.delete(id);
    setActivities((prev) => ({ ...prev, [id]: activity }));
    setActionErrors((prev) => ({ ...prev, [id]: undefined }));
    let succeeded = true;
    try {
      await work(id, api);
    } catch (reason: unknown) {
      succeeded = false;
      if (!cancelled.current.has(id)) setActionErrors((prev) => ({ ...prev, [id]: formatIpcError(reason) }));
    }
    await load(id);
    onChange(null);
    busy.current.delete(id);
    setActivities((prev) => ({ ...prev, [id]: undefined }));
    return succeeded;
  }

  /** Sends a message to the persona of the stage, and shows it while the reply is written. */
  async function talk(text: string, work: (id: string, api: FuseIpcApi) => Promise<unknown>) {
    if (!missionId || busy.current.has(missionId)) return false;
    const id = missionId;
    setPendingTexts((prev) => ({ ...prev, [id]: text }));
    const succeeded = await act('replying', work);
    setPendingTexts((prev) => ({ ...prev, [id]: undefined }));
    return succeeded;
  }

  const actions = {
    /** Talks to Fuse Agent, which starts a build when the message asks for one. */
    tellAgent: (text: string) =>
      talk(text, (id, fuse) => fuse.sendDirectorOrder({ missionId: id, order: text, startsBuild: false })),
    /** Talks to Fuse Bot. Nothing runs. */
    tellBot: (text: string) => talk(text, (id, fuse) => fuse.sendMissionMessage({ missionId: id, text })),
    /** Stops the reply that is being written, or the planning of a build. */
    cancelReply: () => {
      if (!api || !missionId) return;
      cancelled.current.add(missionId);
      void api.cancelReply(missionId);
    },
    /** The user has just allowed this mission to build. */
    grant: (permissions: EnginePermissions) =>
      act('granting', async (id, fuse) => onChange(await fuse.grantEnginePermission({ missionId: id, permissions }))),
    /** Starts a build from a button, after moving the mission to `stage` when one is given. */
    build: (order: string, stage?: LifecycleStage) =>
      act('starting', async (id, fuse) => {
        if (stage) onChange(await fuse.updateMissionStage({ missionId: id, stage }));
        await fuse.sendDirectorOrder({ missionId: id, order, startsBuild: true });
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
    pendingText: missionId ? (pendingTexts[missionId] ?? null) : null,
    /** The missions in which a persona is writing or planning a build, open or not. */
    answeringIn: Object.keys(activities).filter(
      (id) => activities[id] === 'replying' || activities[id] === 'starting',
    ),
    live,
    actions,
  };
}
