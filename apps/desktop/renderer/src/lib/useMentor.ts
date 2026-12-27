import type { FuseIpcApi, MentorSession, MissionSession } from '@fuse/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatIpcError } from './format.ts';
import type { Drafts } from './useDrafts.ts';

interface Talk {
  session: MentorSession | null;
  /** The message that waits for the mentor's reply, or null. */
  pending: string | null;
  busy: boolean;
  loadError: string | null;
  error: string | null;
}

const NO_TALK: Talk = { session: null, pending: null, busy: false, loadError: null, error: null };

/** The open mission's mentor conversation. Kept per mission, so a late reply lands where it belongs. */
export function useMentor(
  api: FuseIpcApi,
  missionId: string | null,
  drafts: Drafts,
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
  const draft = drafts.of(missionId);

  /** One step at a time per mission. A message that got no reply goes back into the draft. */
  async function act(work: (id: string) => Promise<MentorSession>, pending: string | null = null): Promise<void> {
    if (!missionId || talk.busy) return;
    const id = missionId;
    cancelled.current.delete(id);
    update(id, () => ({ busy: true, error: null, pending }));
    if (pending !== null) drafts.change(id, '');
    try {
      const session = await work(id);
      update(id, () => ({ session, busy: false, pending: null }));
      onMission(session.mission);
    } catch (reason: unknown) {
      update(id, () => ({
        busy: false,
        pending: null,
        error: cancelled.current.has(id) ? null : formatIpcError(reason),
      }));
      if (pending !== null) drafts.putBack(id, pending);
    }
  }

  return {
    ...talk,
    draft,
    /** The missions in which the mentor is writing, open or not. */
    answeringIn: Object.keys(talks).filter((id) => talks[id] && talks[id].pending !== null),
    reload: () => {
      if (missionId) void load(missionId);
    },
    changeDraft: (draft: string) => {
      if (missionId) drafts.change(missionId, draft);
    },
    send: () => {
      const text = draft.trim();
      if (text) void act((id) => api.sendMentorMessage({ missionId: id, text }), text);
    },
    cancel: () => {
      if (!missionId) return;
      cancelled.current.add(missionId);
      void api.cancelReply(missionId);
    },
    lock: () => void act((id) => api.lockSpec(id)),
  };
}
