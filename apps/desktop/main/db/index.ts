import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { WorktreeRecord } from '@fuse/agent-core';
import type {
  AgentRun,
  AgentRunnerId,
  AgentStreamEvent,
  CreateMissionInput,
  HardwareProfile,
  LifecycleStage,
  MissionBrief,
  MissionEvent,
  MissionSession,
  PostMissionMessageInput,
  UpdateMissionStageInput,
  VerifyResult,
  Workspace,
} from '@fuse/shared';

/** The branch changes outside Fuse, so it is read when asked for and never stored. */
export type StoredWorkspace = Omit<Workspace, 'branch'>;

const SCHEMA_V1 = `
  CREATE TABLE workspaces (
    path TEXT PRIMARY KEY,
    last_used_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE missions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    workspace_path TEXT NOT NULL REFERENCES workspaces (path),
    worktree_path TEXT,
    stage TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE mission_events (
    id INTEGER PRIMARY KEY,
    mission_id TEXT NOT NULL REFERENCES missions (id),
    created_at INTEGER NOT NULL,
    detail TEXT NOT NULL
  ) STRICT;
  CREATE INDEX mission_events_by_mission ON mission_events (mission_id, id);
  CREATE TABLE hardware_scans (
    id INTEGER PRIMARY KEY,
    scanned_at INTEGER NOT NULL,
    profile TEXT NOT NULL
  ) STRICT;
  PRAGMA user_version = 1;
`;

/** Milestone 2: agent runs, the branch of each worktree, and the last checks. */
const SCHEMA_V2 = `
  ALTER TABLE missions ADD COLUMN branch_name TEXT;
  ALTER TABLE missions ADD COLUMN base_branch TEXT;
  CREATE TABLE runs (
    id TEXT PRIMARY KEY,
    mission_id TEXT NOT NULL REFERENCES missions (id),
    runner_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    status TEXT NOT NULL,
    result_text TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at INTEGER
  ) STRICT;
  CREATE INDEX runs_by_mission ON runs (mission_id, started_at);
  CREATE TABLE run_events (
    id INTEGER PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs (id),
    event TEXT NOT NULL
  ) STRICT;
  CREATE INDEX run_events_by_run ON run_events (run_id, id);
  CREATE TABLE verifications (
    mission_id TEXT PRIMARY KEY REFERENCES missions (id),
    verified_at INTEGER NOT NULL,
    tree TEXT,
    results TEXT NOT NULL
  ) STRICT;
  PRAGMA user_version = 2;
`;

const RUN_COLUMNS = `id, mission_id AS missionId, runner_id AS runnerId, stage, status,
  started_at AS startedAt, ended_at AS endedAt`;

export interface Verification {
  verifiedAt: number;
  /** The worktree's content when the checks ended. Null outside a git repository. */
  tree: string | null;
  results: VerifyResult[];
}

const MISSION_COLUMNS = `id, title, workspace_path AS workspacePath, worktree_path AS worktreePath,
  stage, status, created_at AS createdAt, updated_at AS updatedAt`;

type EventDetail = MissionEvent extends infer E
  ? E extends MissionEvent
    ? Omit<E, 'id' | 'missionId' | 'createdAt'>
    : never
  : never;

export type Store = ReturnType<typeof openStore>;

/** Opens the Fuse database, creating it on first run. Pass ':memory:' in tests. */
export function openStore(path: string) {
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.exec('PRAGMA journal_mode = WAL');

  function transaction<T>(work: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  transaction(() => {
    const version = db.prepare('PRAGMA user_version').get()?.user_version;
    if (typeof version !== 'number' || version > 2) {
      throw new Error('This Fuse database was created by a newer version of Fuse.');
    }
    if (version < 1) db.exec(SCHEMA_V1);
    if (version < 2) db.exec(SCHEMA_V2);
  });

  function getMission(id: string): MissionSession {
    const row = db.prepare(`SELECT ${MISSION_COLUMNS} FROM missions WHERE id = ?`).get(id);
    if (!row) throw new Error('That mission does not exist.');
    return row as unknown as MissionSession;
  }

  function addEvent(missionId: string, createdAt: number, detail: EventDetail): MissionEvent {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO mission_events (mission_id, created_at, detail) VALUES (?, ?, ?)')
      .run(missionId, createdAt, JSON.stringify(detail));
    return { id: Number(lastInsertRowid), missionId, createdAt, ...detail };
  }

  function getRun(id: string): AgentRun {
    const row = db.prepare(`SELECT ${RUN_COLUMNS} FROM runs WHERE id = ?`).get(id);
    if (!row) throw new Error('That run does not exist.');
    return row as unknown as AgentRun;
  }

  /** Ends the mission's worktree on record. The caller has deleted it, or is about to. */
  function forgetWorktree(missionId: string, now: number): void {
    db.prepare(
      'UPDATE missions SET worktree_path = NULL, branch_name = NULL, base_branch = NULL, updated_at = ? WHERE id = ?',
    ).run(now, missionId);
    db.prepare('DELETE FROM verifications WHERE mission_id = ?').run(missionId);
  }

  /** Deletes a mission and all it left behind, children first. Runs inside a transaction. */
  function deleteMissionRows(missionId: string): void {
    db.prepare('DELETE FROM run_events WHERE run_id IN (SELECT id FROM runs WHERE mission_id = ?)').run(missionId);
    for (const table of ['runs', 'verifications', 'mission_events']) {
      db.prepare(`DELETE FROM ${table} WHERE mission_id = ?`).run(missionId);
    }
    db.prepare('DELETE FROM missions WHERE id = ?').run(missionId);
  }

  return {
    close: () => db.close(),
    getMission,

    listWorkspaces(): StoredWorkspace[] {
      const rows = db.prepare('SELECT path FROM workspaces ORDER BY last_used_at DESC').all();
      return (rows as { path: string }[]).map(({ path }) => ({ path, name: basename(path) || path }));
    },

    addWorkspace(path: string): StoredWorkspace {
      db.prepare(
        `INSERT INTO workspaces (path, last_used_at) VALUES (?, ?)
         ON CONFLICT (path) DO UPDATE SET last_used_at = excluded.last_used_at`,
      ).run(path, Date.now());
      return { path, name: basename(path) || path };
    },

    /** Forgets the workspace and its missions. The folder is not Fuse's to delete. */
    deleteWorkspace(path: string): void {
      transaction(() => {
        const missions = db.prepare('SELECT id FROM missions WHERE workspace_path = ?').all(path) as { id: string }[];
        for (const { id } of missions) deleteMissionRows(id);
        const { changes } = db.prepare('DELETE FROM workspaces WHERE path = ?').run(path);
        if (changes === 0) throw new Error('That workspace does not exist.');
      });
    },

    listMissions(): MissionSession[] {
      const rows = db.prepare(`SELECT ${MISSION_COLUMNS} FROM missions ORDER BY updated_at DESC`).all();
      return rows as unknown as MissionSession[];
    },

    createMission({ title, workspacePath, brief }: CreateMissionInput): MissionSession {
      return transaction(() => {
        const now = Date.now();
        const { changes } = db
          .prepare('UPDATE workspaces SET last_used_at = ? WHERE path = ?')
          .run(now, workspacePath);
        if (changes === 0) throw new Error('Add this folder as a workspace first.');
        const id = randomUUID();
        db.prepare(
          `INSERT INTO missions (id, title, workspace_path, stage, status, created_at, updated_at)
           VALUES (?, ?, ?, 'plan', 'active', ?, ?)`,
        ).run(id, title, workspacePath, now, now);
        addEvent(id, now, { kind: 'created' });
        addEvent(id, now, { kind: 'brief', brief });
        return getMission(id);
      });
    },

    deleteMission(missionId: string): void {
      transaction(() => deleteMissionRows(getMission(missionId).id));
    },

    /** Null for a mission from before Fuse asked questions. */
    getBrief(missionId: string): MissionBrief | null {
      const row = db
        .prepare(`SELECT detail -> 'brief' AS brief FROM mission_events WHERE mission_id = ? AND detail ->> 'kind' = 'brief'`)
        .get(missionId) as { brief: string } | undefined;
      return row ? (JSON.parse(row.brief) as MissionBrief) : null;
    },

    updateMissionStage({ missionId, stage }: UpdateMissionStageInput): MissionSession {
      return transaction(() => {
        const mission = getMission(missionId);
        if (mission.stage === stage) return mission;
        const now = Date.now();
        db.prepare('UPDATE missions SET stage = ?, updated_at = ? WHERE id = ?').run(stage, now, missionId);
        addEvent(missionId, now, { kind: 'stage-changed', from: mission.stage, to: stage });
        return getMission(missionId);
      });
    },

    listMissionEvents(missionId: string): MissionEvent[] {
      const rows = db
        .prepare('SELECT id, created_at AS createdAt, detail FROM mission_events WHERE mission_id = ? ORDER BY id')
        .all(missionId) as { id: number; createdAt: number; detail: string }[];
      return rows.map(({ id, createdAt, detail }) => ({
        id,
        missionId,
        createdAt,
        ...(JSON.parse(detail) as EventDetail),
      }));
    },

    postMissionMessage({ missionId, text }: PostMissionMessageInput): MissionEvent {
      return transaction(() => {
        getMission(missionId);
        const now = Date.now();
        db.prepare('UPDATE missions SET updated_at = ? WHERE id = ?').run(now, missionId);
        return addEvent(missionId, now, { kind: 'message', text });
      });
    },

    getWorktree(missionId: string): WorktreeRecord | null {
      const row = db
        .prepare(
          `SELECT id AS missionId, worktree_path AS worktreePath, branch_name AS branchName, base_branch AS baseBranch
           FROM missions WHERE id = ? AND worktree_path IS NOT NULL`,
        )
        .get(missionId);
      return (row as unknown as WorktreeRecord | undefined) ?? null;
    },

    saveWorktree({ missionId, worktreePath, branchName, baseBranch }: WorktreeRecord): void {
      db.prepare(
        'UPDATE missions SET worktree_path = ?, branch_name = ?, base_branch = ?, updated_at = ? WHERE id = ?',
      ).run(worktreePath, branchName, baseBranch, Date.now(), missionId);
    },

    /** `worktree` is null for a mission that worked in the folder itself. */
    completeMission(missionId: string, worktree: WorktreeRecord | null): MissionSession {
      return transaction(() => {
        const now = Date.now();
        if (worktree) {
          const { branchName, baseBranch } = worktree;
          addEvent(missionId, now, { kind: 'merged', branchName, baseBranch });
          forgetWorktree(missionId, now);
        }
        db.prepare("UPDATE missions SET status = 'completed', updated_at = ? WHERE id = ?").run(now, missionId);
        return getMission(missionId);
      });
    },

    discardWorktree(missionId: string, branchName: string): MissionSession {
      return transaction(() => {
        const now = Date.now();
        addEvent(missionId, now, { kind: 'discarded', branchName });
        forgetWorktree(missionId, now);
        db.prepare("UPDATE missions SET stage = 'plan' WHERE id = ?").run(missionId);
        return getMission(missionId);
      });
    },

    startRun(missionId: string, runnerId: AgentRunnerId, stage: LifecycleStage, prompt: string): AgentRun {
      return transaction(() => {
        const id = randomUUID();
        const now = Date.now();
        addEvent(missionId, now, { kind: 'message', text: prompt });
        db.prepare(
          `INSERT INTO runs (id, mission_id, runner_id, stage, status, result_text, started_at)
           VALUES (?, ?, ?, ?, 'running', '', ?)`,
        ).run(id, missionId, runnerId, stage, now);
        db.prepare('UPDATE missions SET updated_at = ? WHERE id = ?').run(now, missionId);
        return getRun(id);
      });
    },

    addRunEvent(event: AgentStreamEvent): void {
      db.prepare('INSERT INTO run_events (run_id, event) VALUES (?, ?)').run(event.runId, JSON.stringify(event));
    },

    finishRun(id: string, status: AgentRun['status'], resultText: string): void {
      const now = Date.now();
      db.prepare('UPDATE runs SET status = ?, result_text = ?, ended_at = ? WHERE id = ?').run(
        status,
        resultText,
        now,
        id,
      );
      db.prepare('UPDATE missions SET updated_at = ? WHERE id = ?').run(now, getRun(id).missionId);
    },

    /** Oldest first. */
    listRuns(missionId: string): AgentRun[] {
      const rows = db.prepare(`SELECT ${RUN_COLUMNS} FROM runs WHERE mission_id = ? ORDER BY started_at`).all(missionId);
      return rows as unknown as AgentRun[];
    },

    /** Oldest first, across all runs. */
    listRunEvents(missionId: string): AgentStreamEvent[] {
      const rows = db
        .prepare(
          `SELECT event FROM run_events JOIN runs ON runs.id = run_events.run_id
           WHERE runs.mission_id = ? ORDER BY run_events.id`,
        )
        .all(missionId) as { event: string }[];
      return rows.map(({ event }) => JSON.parse(event) as AgentStreamEvent);
    },

    /** The newest finished plan or spec. */
    getPlan(missionId: string): string | null {
      const row = db
        .prepare(
          `SELECT result_text AS plan FROM runs
           WHERE mission_id = ? AND stage IN ('plan', 'spec') AND status = 'succeeded' AND result_text <> ''
           ORDER BY started_at DESC LIMIT 1`,
        )
        .get(missionId) as { plan: string } | undefined;
      return row?.plan ?? null;
    },

    /** The newest finished build since the last discard, or null. */
    getBuild(missionId: string): AgentRun | null {
      const row = db
        .prepare(
          `SELECT ${RUN_COLUMNS} FROM runs
           WHERE mission_id = ? AND stage = 'build' AND status = 'succeeded' AND started_at > coalesce(
             (SELECT max(created_at) FROM mission_events
              WHERE mission_id = runs.mission_id AND detail ->> 'kind' = 'discarded'), 0)
           ORDER BY started_at DESC LIMIT 1`,
        )
        .get(missionId);
      return (row as unknown as AgentRun | undefined) ?? null;
    },

    /** Runs that were active when Fuse last closed ended with it. */
    failInterruptedRuns(): void {
      transaction(() => {
        const rows = db.prepare(`SELECT ${RUN_COLUMNS} FROM runs WHERE status = 'running'`).all();
        for (const { id, missionId, runnerId } of rows as unknown as AgentRun[]) {
          this.finishRun(id, 'failed', '');
          this.addRunEvent({
            missionId,
            runId: id,
            runnerId,
            type: 'error',
            content: 'Fuse closed during this run. Start it again to continue.',
            timestamp: Date.now(),
          });
        }
      });
    },

    getVerification(missionId: string): Verification | null {
      const row = db
        .prepare('SELECT verified_at AS verifiedAt, tree, results FROM verifications WHERE mission_id = ?')
        .get(missionId) as { verifiedAt: number; tree: string | null; results: string } | undefined;
      return row ? { ...row, results: JSON.parse(row.results) as VerifyResult[] } : null;
    },

    saveVerification(missionId: string, { verifiedAt, tree, results }: Verification): void {
      db.prepare(
        `INSERT INTO verifications (mission_id, verified_at, tree, results) VALUES (?, ?, ?, ?)
         ON CONFLICT (mission_id) DO UPDATE
         SET verified_at = excluded.verified_at, tree = excluded.tree, results = excluded.results`,
      ).run(missionId, verifiedAt, tree, JSON.stringify(results));
    },

    saveHardwareScan(profile: HardwareProfile): void {
      db.prepare('INSERT INTO hardware_scans (scanned_at, profile) VALUES (?, ?)').run(
        profile.scannedAt,
        JSON.stringify(profile),
      );
    },

    /** Newest first. */
    listHardwareScans(limit: number): HardwareProfile[] {
      const rows = db.prepare('SELECT profile FROM hardware_scans ORDER BY id DESC LIMIT ?').all(limit);
      return (rows as { profile: string }[]).map(({ profile }) => JSON.parse(profile) as HardwareProfile);
    },
  };
}
