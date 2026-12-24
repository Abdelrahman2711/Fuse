import type { EngineConfig, FuseIpcApi, MentorSession, MissionSession } from '@fuse/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatIpcError } from './format.ts';

interface Talk {
  session: MentorSession | null;
  /** The message in progress. */
  draft: string;
  /** The message that waits for the mentor's reply, or null. */
  pending: string | null;
  busy: boolean;
  loadError: string | null;
  error: string | null;
}

const NO_TALK: Talk = { session: null, draft: '', pending: null, busy: false, loadError: null, error: null };

/** The open mission's mentor conversation. Kept per mission, so a late reply lands where it belongs. */
export function useMentor(
  api: FuseIpcApi,
  missionId: string | null,
  /** Called with the mission after every step, because the conversation moves it between stages. */
  onMission: (mission: MissionSession) => void,
) {
  const [talks, setTalks] = useState<Record<string, Talk | undefined>>({});
  const cancelled = useRef(new Set<string>());

  const update = useCallback((id: string, change: (talk: Talk) => Partial<Talk>) => {
    setTalks((prev) => {
      const talk = prev[id] ?? NO_TALK;
      return { ...prev, [id]: { ...talk, ...change(talk) } };
    });
  }, []);

  const load = useCallback(
    async (id: string) => {
      try {
        const session = await api.getMentorSession(id);
        update(id, () => ({ session, loadError: null }));
        onMission(session.mission);
      } catch (reason: unknown) {
        update(id, () => ({ loadError: formatIpcError(reason) }));
      }
    },
    [api, onMission, update],
  );

  useEffect(() => {
    if (missionId) void load(missionId);
  }, [load, missionId]);

  const talk = (missionId && talks[missionId]) || NO_TALK;

  /** One step at a time per mission. A message that got no reply goes back into the draft. */
  async function act(work: (id: string) => Promise<MentorSession>, pending: string | null = null): Promise<void> {
    if (!missionId || talk.busy) return;
    const id = missionId;
    cancelled.current.delete(id);
    update(id, ({ draft }) => ({ busy: true, error: null, pending, draft: pending === null ? draft : '' }));
    try {
      const session = await work(id);
      update(id, () => ({ session, busy: false, pending: null }));
      onMission(session.mission);
    } catch (reason: unknown) {
      update(id, ({ draft }) => ({
        busy: false,
        pending: null,
        draft: [pending, draft].filter(Boolean).join('\n\n'),
        error: cancelled.current.has(id) ? null : formatIpcError(reason),
      }));
    }
  }

  return {
    ...talk,
    reload: () => {
      if (missionId) void load(missionId);
    },
    changeDraft: (draft: string) => {
      if (missionId) update(missionId, () => ({ draft }));
    },
    send: () => {
      const text = talk.draft.trim();
      if (text) void act((id) => api.sendMentorMessage({ missionId: id, text }), text);
    },
    cancel: () => {
      if (!missionId) return;
      cancelled.current.add(missionId);
      void api.cancelMentorTurn(missionId);
    },
    /** The user has just allowed `config`, or has gone back to guided questions with null. */
    chooseEngine: (config: EngineConfig | null) => void act((id) => api.setMentorEngine({ missionId: id, config })),
    lock: () => void act((id) => api.lockSpec(id)),
  };
}
