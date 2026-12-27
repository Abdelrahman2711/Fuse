import { existsSync } from 'node:fs';
import {
  type AgentRunner,
  type AskPersona,
  createWorktree,
  describeWorktree,
  directOrder,
  findChecks,
  getDiff,
  hasUncommittedChanges,
  listProjectFiles,
  mergeWorktree,
  removeWorktree,
  runChecks,
  snapshotWorktree,
  type WorktreeRecord,
  worktreeDirectory,
} from '@fuse/agent-core';
import {
  type AgentStreamEvent,
  type DirectorDispatchResult,
  type FileDiffSummary,
  type GrantEnginePermissionInput,
  type LifecycleStage,
  MISSION_MESSAGE_MAX_LENGTH,
  type MissionExecution,
  type MissionSession,
  type ProxyChatMessage,
  type ProxySessionState,
  type SendDirectorOrderInput,
  type SendMissionMessageInput,
  STAGE_LABELS,
  stageBlocker,
  type VerifyResult,
  type WorktreeInfo,
} from '@fuse/shared';
import type { Store } from './db/index.ts';
import { requireBuildEngine } from './engines.ts';
import { requireText } from './text.ts';

const PROJECT_FILES_MAX = 400;
const CANCELLED = 'The message was cancelled.';
/** Goes into "Wait until ..." while a persona writes. */
const REPLYING = 'the reply is here';

interface ExecutionOptions {
  store: Store;
  /** Sends a run event to the page. */
  send(event: AgentStreamEvent): void;
  /** Writes the code of a build. */
  runner: AgentRunner;
  ask: AskPersona;
}

interface ActiveRun {
  missionId: string;
  controller: AbortController;
  /** Settles once the run is on record as ended. */
  ended: Promise<void>;
}

/**
 * Runs agents, checks, and git for missions, and keeps the stage gates. Knows nothing about Electron.
 * Nothing here starts a program or reads a project before the user has allowed the mission to build.
 */
export function createExecution({ store, send, runner, ask }: ExecutionOptions) {
  const activeRuns = new Map<string, ActiveRun>();
  /** What each mission is busy with. Two things at once could edit or delete the same files. */
  const busy = new Map<string, string>();
  /** Running checks and replies, by mission. */
  const checks = new Map<string, AbortController>();
  /** Checks, replies, and git work in progress, by mission. They must end before Fuse quits. */
  const pending = new Map<string, Promise<unknown>>();

  store.failInterruptedRuns();

  function claim(missionId: string, activity: string): () => void {
    const current = busy.get(missionId);
    if (current) throw new Error(`Wait until ${current}.`);
    busy.set(missionId, activity);
    return () => busy.delete(missionId);
  }

  async function exclusively<T>(missionId: string, activity: string, work: () => Promise<T>): Promise<T> {
    const release = claim(missionId, activity);
    return track(missionId, work().finally(release));
  }

  /** Lets `stopWork` and `shutdown` wait for the work. */
  async function track<T>(missionId: string, working: Promise<T>): Promise<T> {
    pending.set(missionId, working);
    try {
      return await working;
    } finally {
      pending.delete(missionId);
    }
  }

  /** Stops the mission's run, checks, and reply, and waits for them and for git to end. */
  async function stopWork(missionId: string): Promise<void> {
    const listWork = () => {
      const runs = [...activeRuns.values()].filter((run) => run.missionId === missionId);
      for (const { controller } of runs) controller.abort();
      checks.get(missionId)?.abort();
      const work = pending.get(missionId);
      return [...runs.map(({ ended }) => ended), ...(work ? [work] : [])];
    };
    // An order that has its reply can still start a run, which then has to end too.
    for (let work = listWork(); work.length > 0; work = listWork()) await Promise.allSettled(work);
    const current = busy.get(missionId);
    if (current) throw new Error(`Wait until ${current}.`);
  }

  function requireOpen(missionId: string): MissionSession {
    const mission = store.getMission(missionId);
    if (mission.status === 'completed') throw new Error('This mission is finished.');
    return mission;
  }

  /** What the user allowed for the mission. Rejects without a permission to build. */
  const requireEngine = (missionId: string) => requireBuildEngine(store.getEngine(missionId));

  /** The mission's worktree, created when there is none yet. */
  async function ensureWorktree(mission: MissionSession): Promise<{ record: WorktreeRecord | null; created: boolean }> {
    const existing = store.getWorktree(mission.id);
    if (existing) return { record: existing, created: false };
    const record = await createWorktree(mission.workspacePath, mission);
    if (record) store.saveWorktree(record);
    return { record, created: record !== null };
  }

  const workingDirectory = async (mission: MissionSession, record: WorktreeRecord | null) =>
    record ? worktreeDirectory(mission.workspacePath, record) : mission.workspacePath;

  async function isVerified(missionId: string): Promise<boolean> {
    const verification = store.getVerification(missionId);
    if (!verification || verification.results.some(({ passed }) => !passed)) return false;
    const record = store.getWorktree(missionId);
    if (record) return verification.tree === (await snapshotWorktree(record));
    // Without git there is no fingerprint, so go by time.
    return verification.verifiedAt >= (store.getBuild(missionId)?.endedAt ?? 0);
  }

  async function getExecution(missionId: string): Promise<MissionExecution> {
    store.getMission(missionId);
    const record = store.getWorktree(missionId);
    const buildEngine = store.getEngine(missionId);
    const unread = record && { ...record, dirtyFilesCount: 0 };
    const [worktree, verified] = await Promise.all([
      // A worktree that was deleted outside Fuse must not keep the mission from opening.
      record && buildEngine ? describeWorktree(record).catch(() => unread) : unread,
      buildEngine !== null && isVerified(missionId).catch(() => false),
    ]);
    return {
      missionId,
      spec: store.getSpec(missionId)?.spec ?? null,
      buildEngine,
      runs: store.listRuns(missionId),
      events: store.listRunEvents(missionId),
      worktree,
      built: store.getBuild(missionId) !== null,
      verifyResults: store.getVerification(missionId)?.results ?? null,
      verified,
    };
  }

  /** Records a run's events. Joins text pieces into one row, and holds the last event back for the caller. */
  function createRecorder() {
    let text: AgentStreamEvent | null = null;
    let last: AgentStreamEvent | null = null;
    const flush = () => {
      if (text) store.addRunEvent(text);
      text = null;
    };
    return {
      add(event: AgentStreamEvent): void {
        if (event.type === 'text') {
          text = text ? { ...text, content: text.content + event.content } : event;
        } else {
          flush();
          if (event.type === 'done' || event.type === 'error') {
            last = event;
            return;
          }
          store.addRunEvent(event);
        }
        send(event);
      },
      finish(): AgentStreamEvent | null {
        flush();
        if (last) store.addRunEvent(last);
        return last;
      },
    };
  }

  /** What the personas see of the project: names and check results, and nothing without the permission to build. */
  async function readSession(mission: MissionSession): Promise<ProxySessionState> {
    const saved = store.getSpec(mission.id);
    if (!saved) throw new Error('This mission has no spec.');
    const state = { stage: mission.stage, spec: saved.spec, files: [], changedFiles: [], checks: [] };
    if (!store.getEngine(mission.id)) return state;
    const record = store.getWorktree(mission.id);
    const [files, changes] = await Promise.all([
      listProjectFiles(await workingDirectory(mission, record), PROJECT_FILES_MAX),
      record ? getDiff(record) : [],
    ]);
    const checks = store.getVerification(mission.id)?.results ?? [];
    return { ...state, files, changedFiles: changes.map(({ path }) => path), checks };
  }

  /** What was said since the lock, for the personas. */
  const readTalk = (missionId: string): ProxyChatMessage[] =>
    store.listMissionEvents(missionId).flatMap((event): ProxyChatMessage[] => {
      if (event.kind === 'message') return [{ role: 'user', content: event.text }];
      if (event.kind === 'reply') return [{ role: 'assistant', content: event.text }];
      if (event.kind !== 'order') return [];
      const { order, summary } = event.dispatch;
      return [{ role: 'user', content: order }, { role: 'assistant', content: summary }];
    });

  /** Asks a persona for one reply. */
  async function askAbout(mission: MissionSession, taskType: 'direct' | 'verify' | 'ship', text: string) {
    const controller = new AbortController();
    const asking = readSession(mission).then((sessionState) =>
      ask({
        missionId: mission.id,
        persona: taskType === 'direct' ? 'agent' : 'bot',
        taskType,
        messages: [...readTalk(mission.id), { role: 'user', content: text }],
        sessionState,
        signal: controller.signal,
      }),
    );
    checks.set(mission.id, controller);
    try {
      const answer = await asking;
      if (controller.signal.aborted) throw new Error(CANCELLED);
      return answer;
    } catch (error) {
      if (controller.signal.aborted) throw new Error(CANCELLED, { cause: error });
      throw error;
    } finally {
      checks.delete(mission.id);
    }
  }

  /** Talks to Fuse Agent, and starts the build when the message asks for one. */
  async function sendOrder(input: SendDirectorOrderInput): Promise<DirectorDispatchResult> {
    const release = claim(input.missionId, REPLYING);
    return track(input.missionId, handleOrder(input, release));
  }

  /** Calls `release` when no run starts, and otherwise when the run ends. */
  async function handleOrder(
    { missionId, order, startsBuild }: SendDirectorOrderInput,
    release: () => void,
  ): Promise<DirectorDispatchResult> {
    let started = false;
    try {
      const text = requireText(order, 'The message', MISSION_MESSAGE_MAX_LENGTH);
      const mission = requireOpen(missionId);
      if (mission.stage === 'verify' || mission.stage === 'ship') {
        throw new Error(`Go back to ${STAGE_LABELS.build} to change the code.`);
      }
      const saved = store.getSpec(missionId);
      if (!saved || saved.spec.lockedAt === null) throw new Error('Lock the spec first.');
      const { config } = requireEngine(missionId);
      const answer = await askAbout(mission, 'direct', text).catch((error: unknown) => {
        // The button builds in any case. Without a plan, the order alone has to do.
        if (startsBuild && !(error instanceof Error && error.message === CANCELLED)) return null;
        throw error;
      });
      if (answer && answer.buildPlan === null && !startsBuild) {
        store.addExchange(missionId, text, 'agent', answer.reply, answer.quickReplies);
        return { dispatched: false, reply: answer.reply };
      }
      busy.set(missionId, 'the run ends');
      const warning = await runner.preflight();
      if (warning) throw new Error(warning.message);

      const { record, created } = await ensureWorktree(mission);
      const cwd = await workingDirectory(mission, record);
      const leftBehind = created && (await hasUncommittedChanges(mission.workspacePath));
      const [files, changes] = await Promise.all([
        listProjectFiles(cwd, PROJECT_FILES_MAX),
        record ? getDiff(record) : [],
      ]);
      const directed = directOrder({
        order: text,
        ...saved,
        workspace: { files, branch: record?.branchName ?? null, changedFiles: changes.map(({ path }) => path) },
        engine: config.engine,
        failedChecks: (store.getVerification(missionId)?.results ?? []).filter(({ passed }) => !passed),
        plan: answer?.buildPlan ?? null,
      });
      // In a conversation, the user reads the persona's own words.
      const dispatch = answer && !startsBuild ? { ...directed, summary: answer.reply } : directed;

      const run = store.startRun(missionId, runner.id, dispatch);
      const controller = new AbortController();
      const recorder = createRecorder();
      if (leftBehind) {
        recorder.add({
          missionId,
          runId: run.id,
          runnerId: runner.id,
          type: 'status',
          content: 'Uncommitted changes in the workspace are not part of this mission',
          timestamp: Date.now(),
        });
      }
      const ended = runner
        .run({
          missionId,
          runId: run.id,
          prompt: dispatch.enginePrompt,
          cwd,
          access: 'edit',
          signal: controller.signal,
          emit: recorder.add,
        })
        .then(({ status, text: answer }) => {
          store.finishRun(run.id, status, answer);
          activeRuns.delete(run.id);
          release();
          // Sent last, so that the page finds the ended run when it asks.
          const last = recorder.finish();
          if (last) send(last);
        });
      activeRuns.set(run.id, { missionId, controller, ended });
      started = true;
      return { dispatched: true, dispatch, run };
    } finally {
      if (!started) release();
    }
  }

  return {
    getExecution,
    sendOrder,

    /** Talks to Fuse Bot about the checks and the way to ship. Nothing runs. */
    async sendMessage({ missionId, text }: SendMissionMessageInput): Promise<void> {
      const message = requireText(text, 'The message', MISSION_MESSAGE_MAX_LENGTH);
      const mission = requireOpen(missionId);
      const { stage } = mission;
      if (stage !== 'verify' && stage !== 'ship') throw new Error(`Move the mission to ${STAGE_LABELS.verify} first.`);
      return exclusively(missionId, REPLYING, async () => {
        const { reply, quickReplies } = await askAbout(mission, stage, message);
        store.addExchange(missionId, message, 'bot', reply, quickReplies);
      });
    },

    /** Does nothing when no persona is writing in the mission. */
    async cancelReply(missionId: string): Promise<void> {
      if (busy.get(missionId) !== REPLYING) return;
      checks.get(missionId)?.abort();
      await pending.get(missionId)?.catch(() => {});
    },

    /** Records the user's permission to build. The page offers it, and only the user can give it. */
    async grantEngine({ missionId, permissions }: GrantEnginePermissionInput): Promise<MissionSession> {
      requireOpen(missionId);
      if (store.getSpec(missionId)?.spec.lockedAt == null) throw new Error('Lock the spec first.');
      const allowed = {
        allowWorkspaceRW: permissions?.allowWorkspaceRW === true,
        allowGitWorktree: permissions?.allowGitWorktree === true,
        allowTerminal: permissions?.allowTerminal === true,
      };
      if (!allowed.allowWorkspaceRW || !allowed.allowGitWorktree || !allowed.allowTerminal) {
        throw new Error('A build needs all three permissions.');
      }
      claim(missionId, 'the permission is saved')();
      store.grantEngine(missionId, { engine: 'managed-api' }, allowed);
      return store.getMission(missionId);
    },

    async cancelRun(runId: string): Promise<void> {
      const active = activeRuns.get(runId);
      active?.controller.abort();
      await active?.ended;
    },

    async updateStage(missionId: string, stage: LifecycleStage): Promise<MissionSession> {
      const mission = requireOpen(missionId);
      if (mission.stage === stage) return mission;
      const blocker = stageBlocker(stage, mission, await getExecution(missionId));
      if (blocker) throw new Error(`${blocker}.`);
      return exclusively(missionId, 'the stage changes', async () => store.updateMissionStage({ missionId, stage }));
    },

    async createWorktree(missionId: string): Promise<WorktreeInfo | null> {
      const mission = requireOpen(missionId);
      requireEngine(missionId);
      return exclusively(missionId, 'the worktree is ready', async () => {
        const { record } = await ensureWorktree(mission);
        return record && describeWorktree(record);
      });
    },

    async getDiff(missionId: string): Promise<FileDiffSummary[]> {
      store.getMission(missionId);
      const record = store.getWorktree(missionId);
      return record && store.getEngine(missionId) ? getDiff(record) : [];
    },

    async runVerify(missionId: string): Promise<VerifyResult[]> {
      const mission = requireOpen(missionId);
      requireEngine(missionId);
      if (!store.getBuild(missionId)) throw new Error('Needs a finished build first.');
      return exclusively(missionId, 'the checks end', async () => {
        const record = store.getWorktree(missionId);
        const cwd = await workingDirectory(mission, record);
        const controller = new AbortController();
        checks.set(missionId, controller);
        try {
          const commands = await findChecks(cwd, {
            install: record !== null,
            root: record?.worktreePath ?? mission.workspacePath,
          });
          const results = await runChecks(commands, cwd, controller.signal);
          if (!controller.signal.aborted) {
            store.saveVerification(missionId, {
              verifiedAt: Date.now(),
              // Taken after the checks, so files that a build writes count as checked.
              tree: record && (await snapshotWorktree(record)),
              results,
            });
          }
          return results;
        } finally {
          checks.delete(missionId);
        }
      });
    },

    async commitAndMerge(missionId: string, message: string): Promise<MissionSession> {
      const text = requireText(message, 'The commit message', MISSION_MESSAGE_MAX_LENGTH);
      const mission = requireOpen(missionId);
      return exclusively(missionId, 'the merge ends', async () => {
        requireEngine(missionId);
        if (mission.stage !== 'ship') throw new Error(`Move the mission to ${STAGE_LABELS.ship} first.`);
        if (!(await isVerified(missionId))) throw new Error('Files changed after the checks passed. Run the checks again.');
        const record = store.getWorktree(missionId);
        if (!record) return store.completeMission(missionId, null);
        await mergeWorktree(mission.workspacePath, record, text, store.getVerification(missionId)?.tree ?? '');
        const completed = store.completeMission(missionId, record);
        // The work is merged. A folder that Windows still holds open is only left over.
        await removeWorktree(mission.workspacePath, record).catch((error: unknown) => {
          console.warn(`Could not remove ${record.worktreePath}:`, error);
        });
        return completed;
      });
    },

    async discardWorktree(missionId: string): Promise<MissionSession> {
      const mission = requireOpen(missionId);
      return exclusively(missionId, 'the worktree is deleted', async () => {
        const record = store.getWorktree(missionId);
        if (!record) throw new Error('This mission has no worktree to discard.');
        await removeWorktree(mission.workspacePath, record);
        return store.discardWorktree(missionId, record.branchName);
      });
    },

    async deleteMission(missionId: string): Promise<MissionSession[]> {
      const { workspacePath } = store.getMission(missionId);
      await stopWork(missionId);
      await exclusively(missionId, 'the mission is deleted', async () => {
        const record = store.getWorktree(missionId);
        if (record) {
          await removeWorktree(workspacePath, record).catch((error: unknown) => {
            // A project that was moved or deleted has no git to clean up, and must not keep its missions forever.
            if (existsSync(record.worktreePath)) throw error;
            console.warn(`Could not clean up after ${record.branchName}:`, error);
          });
        }
        store.deleteMission(missionId);
      });
      return store.listMissions();
    },

    /** Removes the workspace from Fuse only. Nothing in its folder is touched, worktrees included. */
    async deleteWorkspace(path: string): Promise<void> {
      const missions = store.listMissions().filter(({ workspacePath }) => workspacePath === path);
      await Promise.all(missions.map(({ id }) => stopWork(id)));
      store.deleteWorkspace(path);
    },

    /** Ends every run and check, and lets git finish what it started. Call it before Fuse quits. */
    async shutdown(): Promise<void> {
      for (const controller of checks.values()) controller.abort();
      const runs = [...activeRuns.values()];
      for (const { controller } of runs) controller.abort();
      await Promise.allSettled([...runs.map(({ ended }) => ended), ...pending.values()]);
    },
  };
}
