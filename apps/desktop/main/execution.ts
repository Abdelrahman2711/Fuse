import { existsSync } from 'node:fs';
import {
  type AgentRunner,
  buildIntakePrompt,
  buildPrompt,
  createWorktree,
  describeWorktree,
  findChecks,
  getDiff,
  hasUncommittedChanges,
  listProjectFiles,
  mergeWorktree,
  parseIntakeQuestions,
  removeWorktree,
  runChecks,
  snapshotWorktree,
  STANDARD_INTAKE_QUESTIONS,
  type WorktreeRecord,
  worktreeDirectory,
} from '@fuse/agent-core';
import {
  type AgentRunnerId,
  type AgentStreamEvent,
  type AskIntakeQuestionsInput,
  type FileDiffSummary,
  type IntakeQuestions,
  type LifecycleStage,
  MISSION_MESSAGE_MAX_LENGTH,
  type MissionExecution,
  type MissionSession,
  STAGE_LABELS,
  type StartRunResult,
  stageBlocker,
  type VerifyResult,
  type WorktreeInfo,
} from '@fuse/shared';
import type { Store } from './db/index.ts';

const PROJECT_FILES_MAX = 400;
/** Long enough for a local model that has to load first. */
const QUESTIONS_TIMEOUT_MS = 180_000;

interface ExecutionOptions {
  store: Store;
  /** Sends a run event to the page. */
  send(event: AgentStreamEvent): void;
  /** Rejects with a readable Error when the runner cannot run now. */
  createRunner(id: AgentRunnerId): Promise<AgentRunner>;
}

interface ActiveRun {
  missionId: string;
  runnerId: AgentRunnerId;
  controller: AbortController;
  /** Settles once the run is on record as ended. */
  ended: Promise<void>;
}

export function requireText(value: unknown, label: string, maxLength: number): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new Error(`${label} cannot be empty.`);
  if (text.length > maxLength) throw new Error(`${label} cannot be longer than ${maxLength} characters.`);
  return text;
}

/** Runs agents, checks, and git for missions, and keeps the stage gates. Knows nothing about Electron. */
export function createExecution({ store, send, createRunner }: ExecutionOptions) {
  const activeRuns = new Map<string, ActiveRun>();
  /** What each mission is busy with. Two things at once could edit or delete the same files. */
  const busy = new Map<string, string>();
  /** Running checks, by mission. */
  const checks = new Map<string, AbortController>();
  /** Checks and git work in progress, by mission. They must end before Fuse quits. */
  const pending = new Map<string, Promise<unknown>>();
  /** The agent that writes intake questions now. The page shows one intake at a time. */
  let asking: { controller: AbortController; ended: Promise<unknown> } | null = null;

  store.failInterruptedRuns();

  function claim(missionId: string, activity: string): () => void {
    const current = busy.get(missionId);
    if (current) throw new Error(`Wait until ${current}.`);
    busy.set(missionId, activity);
    return () => busy.delete(missionId);
  }

  async function exclusively<T>(missionId: string, activity: string, work: () => Promise<T>): Promise<T> {
    const release = claim(missionId, activity);
    const working = work().finally(() => {
      pending.delete(missionId);
      release();
    });
    pending.set(missionId, working);
    return working;
  }

  /** Stops the mission's run and checks, and waits for them and for git to end. */
  async function stopWork(missionId: string): Promise<void> {
    checks.get(missionId)?.abort();
    const runs = [...activeRuns.values()].filter((run) => run.missionId === missionId);
    for (const { controller } of runs) controller.abort();
    await Promise.allSettled([...runs.map(({ ended }) => ended), pending.get(missionId)]);
    const current = busy.get(missionId);
    if (current) throw new Error(`Wait until ${current}.`);
  }

  function requireOpen(missionId: string): MissionSession {
    const mission = store.getMission(missionId);
    if (mission.status === 'completed') throw new Error('This mission is finished.');
    return mission;
  }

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
    const [worktree, verified] = await Promise.all([
      // A worktree that was deleted outside Fuse must not keep the mission from opening.
      record && describeWorktree(record).catch(() => ({ ...record, dirtyFilesCount: 0 })),
      isVerified(missionId).catch(() => false),
    ]);
    return {
      missionId,
      spec: null,
      buildEngine: null,
      runs: store.listRuns(missionId),
      events: store.listRunEvents(missionId),
      plan: store.getPlan(missionId),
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

  async function startRun(missionId: string, runnerId: AgentRunnerId, request: string): Promise<StartRunResult> {
    const prompt = requireText(request, 'The message', MISSION_MESSAGE_MAX_LENGTH);
    const mission = requireOpen(missionId);
    const { stage } = mission;
    if (stage === 'verify' || stage === 'ship') {
      throw new Error(`Go back to ${STAGE_LABELS.build} to change the code.`);
    };
    if (stage === 'build' && runnerId === 'local-brain') {
      throw new Error('Local Brain can plan but not edit files yet. Pick Claude to build.');
    }
    const release = claim(missionId, 'the run ends');
    let started = false;
    try {
      const runner = await createRunner(runnerId);
      const warning = await runner.preflight();
      if (warning) return { started: false, warning };

      const { record, created } = await ensureWorktree(mission);
      const cwd = await workingDirectory(mission, record);
      const leftBehind = created && (await hasUncommittedChanges(mission.workspacePath));
      const fullPrompt = buildPrompt({
        stage,
        title: mission.title,
        brief: store.getBrief(missionId),
        request: prompt,
        plan: store.getPlan(missionId),
        failedChecks:
          stage === 'build' ? (store.getVerification(missionId)?.results ?? []).filter(({ passed }) => !passed) : [],
        projectFiles: runnerId === 'local-brain' ? await listProjectFiles(cwd, PROJECT_FILES_MAX) : null,
      });

      const run = store.startRun(missionId, runnerId, stage, prompt);
      const controller = new AbortController();
      const recorder = createRecorder();
      if (leftBehind) {
        recorder.add({
          missionId,
          runId: run.id,
          runnerId,
          type: 'status',
          content: 'Uncommitted changes in the workspace are not part of this mission',
          timestamp: Date.now(),
        });
      }
      const ended = runner
        .run({
          missionId,
          runId: run.id,
          prompt: fullPrompt,
          cwd,
          access: stage === 'build' ? 'edit' : 'read',
          signal: controller.signal,
          emit: recorder.add,
        })
        .then(({ status, text }) => {
          store.finishRun(run.id, status, text);
          activeRuns.delete(run.id);
          release();
          // Sent last, so that the page finds the ended run when it asks.
          const last = recorder.finish();
          if (last) send(last);
        });
      activeRuns.set(run.id, { missionId, runnerId, controller, ended });
      started = true;
      return { started: true, run };
    } finally {
      if (!started) release();
    }
  }

  /** Never rejects: whatever goes wrong becomes the reason for the standard questions. */
  async function askAgent(
    runnerId: AgentRunnerId,
    idea: string,
    cwd: string,
    cancelled: AbortSignal,
  ): Promise<IntakeQuestions> {
    const useStandard = (fallbackReason: string) => ({ questions: STANDARD_INTAKE_QUESTIONS, fallbackReason });
    try {
      const runner = await createRunner(runnerId);
      const warning = await runner.preflight();
      if (warning) return useStandard(warning.message);
      const prompt = buildIntakePrompt(idea, await listProjectFiles(cwd, PROJECT_FILES_MAX));
      const timeout = AbortSignal.timeout(QUESTIONS_TIMEOUT_MS);
      let failure = '';
      const { status, text } = await runner.run({
        missionId: '',
        runId: '',
        prompt,
        cwd,
        access: 'read',
        signal: AbortSignal.any([cancelled, timeout]),
        // No mission exists yet, so nothing is recorded or shown.
        emit(event) {
          if (event.type === 'error') failure = event.content;
        },
      });
      if (timeout.aborted) return useStandard('The agent took too long to answer.');
      if (status !== 'succeeded') return useStandard(failure);
      const questions = parseIntakeQuestions(text);
      return questions
        ? { questions, fallbackReason: null }
        : useStandard('The agent answered in a form that Fuse cannot read.');
    } catch (error) {
      return useStandard(error instanceof Error ? error.message : String(error));
    }
  }

  return {
    getExecution,
    startRun,

    async cancelRun(runId: string): Promise<void> {
      const active = activeRuns.get(runId);
      active?.controller.abort();
      await active?.ended;
    },

    /** The mission a runner works on now, or null. */
    missionOf(runnerId: AgentRunnerId | string): string | null {
      return [...activeRuns.values()].find((run) => run.runnerId === runnerId)?.missionId ?? null;
    },

    async askQuestions({ idea, workspacePath, runnerId }: AskIntakeQuestionsInput): Promise<IntakeQuestions> {
      const text = requireText(idea, 'The idea', MISSION_MESSAGE_MAX_LENGTH);
      if (!store.listWorkspaces().some(({ path }) => path === workspacePath)) {
        throw new Error('Add this folder as a workspace first.');
      }
      asking?.controller.abort();
      const controller = new AbortController();
      const answering = askAgent(runnerId, text, workspacePath, controller.signal);
      asking = { controller, ended: answering };
      const result = await answering;
      if (controller.signal.aborted) throw new Error('The questions were cancelled.');
      return result;
    },

    async cancelQuestions(): Promise<void> {
      asking?.controller.abort();
      await asking?.ended;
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
      return exclusively(missionId, 'the worktree is ready', async () => {
        const { record } = await ensureWorktree(mission);
        return record && describeWorktree(record);
      });
    },

    async getDiff(missionId: string): Promise<FileDiffSummary[]> {
      store.getMission(missionId);
      const record = store.getWorktree(missionId);
      return record ? getDiff(record) : [];
    },

    async runVerify(missionId: string): Promise<VerifyResult[]> {
      const mission = requireOpen(missionId);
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
      asking?.controller.abort();
      const runs = [...activeRuns.values()];
      for (const { controller } of runs) controller.abort();
      await Promise.allSettled([...runs.map(({ ended }) => ended), ...pending.values(), asking?.ended]);
    },
  };
}

export type Execution = ReturnType<typeof createExecution>;
