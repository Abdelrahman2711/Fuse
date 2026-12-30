import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { WorktreeRecord } from '@fuse/agent-core';
import {
  type AgentRun,
  type AgentRunnerId,
  type AgentStreamEvent,
  type BuildEngine,
  type DecisionRecord,
  type DirectorDispatch,
  type EngineConfig,
  type EnginePermissionGrant,
  type EnginePermissions,
  type FusePersonaId,
  type HardwareProfile,
  type LifecycleStage,
  type MentorMessage,
  type MissionBrief,
  type MissionEvent,
  type MissionSession,
  type MissionSpec,
  recentDays,
  type RunRecord,
  SPEC_CHECKPOINTS,
  type TokenUsageRecord,
  type TokenUsageSummary,
  type UpdateMissionStageInput,
  type UsageRange,
  type UsageRecord,
  type VerifyResult,
  type Workspace,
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

/** The mentor's spec and conversation, and what the user allowed each engine to do. */
const SCHEMA_V3 = `
  CREATE TABLE mission_specs (
    mission_id TEXT PRIMARY KEY REFERENCES missions (id),
    spec TEXT NOT NULL,
    markdown TEXT NOT NULL,
    locked_at INTEGER
  ) STRICT;
  CREATE TABLE mentor_messages (
    id INTEGER PRIMARY KEY,
    mission_id TEXT NOT NULL REFERENCES missions (id),
    message TEXT NOT NULL
  ) STRICT;
  CREATE INDEX mentor_messages_by_mission ON mentor_messages (mission_id, id);
  CREATE TABLE engine_permissions (
    mission_id TEXT NOT NULL REFERENCES missions (id),
    purpose TEXT NOT NULL,
    engine TEXT NOT NULL,
    allow_workspace_rw INTEGER NOT NULL,
    allow_git_worktree INTEGER NOT NULL,
    allow_terminal INTEGER NOT NULL,
    granted_at INTEGER NOT NULL,
    PRIMARY KEY (mission_id, purpose)
  ) STRICT;
  CREATE TABLE engine_configs (
    mission_id TEXT NOT NULL REFERENCES missions (id),
    purpose TEXT NOT NULL,
    config TEXT NOT NULL,
    PRIMARY KEY (mission_id, purpose)
  ) STRICT;
  PRAGMA user_version = 3;
`;

/** The key pool of the managed API, and the tokens it used. A deleted mission leaves its tokens on record. */
const SCHEMA_V4 = `
  CREATE TABLE managed_api_keys (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    label TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    encrypted_key BLOB NOT NULL,
    masked_key TEXT NOT NULL,
    account_id TEXT,
    status TEXT NOT NULL,
    cooldown_until INTEGER,
    last_error_code INTEGER,
    requests_today INTEGER NOT NULL DEFAULT 0,
    tokens_used_today INTEGER NOT NULL DEFAULT 0,
    last_used_at INTEGER,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE token_usage_ledger (
    id INTEGER PRIMARY KEY,
    mission_id TEXT REFERENCES missions (id) ON DELETE SET NULL,
    role TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    input_tokens INTEGER NOT NULL,
    output_tokens INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX token_usage_by_time ON token_usage_ledger (created_at);
  CREATE INDEX token_usage_by_mission ON token_usage_ledger (mission_id);
  PRAGMA user_version = 4;
`;

/** The names the user gave the personas. Without a row, a persona has its default name. */
const SCHEMA_V5 = `
  CREATE TABLE fuse_personas (
    id TEXT PRIMARY KEY,
    custom_name TEXT NOT NULL,
    updated_at TEXT NOT NULL
  ) STRICT;
  PRAGMA user_version = 5;
`;

/**
 * The cloud proxy holds the keys now, so the vault goes. The ledger counts by persona. Only an approval of the
 * managed API still means something, and the proxy's rate limit needs a random id for this installation.
 */
const SCHEMA_V6 = `
  DROP TABLE managed_api_keys;
  ALTER TABLE token_usage_ledger RENAME COLUMN role TO persona;
  ALTER TABLE token_usage_ledger DROP COLUMN provider;
  ALTER TABLE token_usage_ledger DROP COLUMN model;
  UPDATE token_usage_ledger SET persona =
    CASE WHEN persona = 'mentor' THEN 'mentor' WHEN persona IN ('director', 'builder') THEN 'agent' ELSE 'bot' END;
  DELETE FROM engine_configs WHERE purpose <> 'build' OR config ->> 'engine' <> 'managed-api';
  DELETE FROM engine_permissions WHERE purpose <> 'build' OR engine <> 'managed-api';
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT;
  INSERT INTO settings VALUES ('client-id', lower(hex(randomblob(16))));
  PRAGMA user_version = 6;
`;

const RUN_COLUMNS = `id, mission_id AS missionId, runner_id AS runnerId, stage, status,
  started_at AS startedAt, ended_at AS endedAt`;

export interface Verification {
  verifiedAt: number;
  /** The worktree's content when the checks ended. Null outside a git repository. */
  tree: string | null;
  results: VerifyResult[];
}

/** The spec after a mentor turn, and what was said in it. */
export interface MentorTurn {
  spec: MissionSpec;
  markdown: string;
  messages: Omit<MentorMessage, 'id' | 'createdAt'>[];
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
  const openedAt = Date.now();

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
    if (typeof version !== 'number' || version > 6) {
      throw new Error('This Fuse database was created by a newer version of Fuse.');
    }
    if (version < 1) db.exec(SCHEMA_V1);
    if (version < 2) db.exec(SCHEMA_V2);
    if (version < 3) db.exec(SCHEMA_V3);
    if (version < 4) db.exec(SCHEMA_V4);
    if (version < 5) db.exec(SCHEMA_V5);
    if (version < 6) db.exec(SCHEMA_V6);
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

  /** The newest build since the last discard, or null. */
  function findBuild(missionId: string, onlySucceeded: boolean): AgentRun | null {
    const row = db
      .prepare(
        `SELECT ${RUN_COLUMNS} FROM runs
         WHERE mission_id = ? AND stage = 'build' ${onlySucceeded ? "AND status = 'succeeded'" : ''} AND started_at > coalesce(
           (SELECT max(created_at) FROM mission_events
            WHERE mission_id = runs.mission_id AND detail ->> 'kind' = 'discarded'), 0)
         ORDER BY started_at DESC LIMIT 1`,
      )
      .get(missionId);
    return (row as unknown as AgentRun | undefined) ?? null;
  }

  /** Runs inside a transaction. */
  function setStage(missionId: string, stage: LifecycleStage, now: number): void {
    const { stage: from } = getMission(missionId);
    db.prepare('UPDATE missions SET stage = ?, updated_at = ? WHERE id = ?').run(stage, now, missionId);
    if (from !== stage) addEvent(missionId, now, { kind: 'stage-changed', from, to: stage });
  }

  function getSpec(missionId: string): { spec: MissionSpec; markdown: string } | null {
    const row = db.prepare('SELECT spec, markdown FROM mission_specs WHERE mission_id = ?').get(missionId) as
      | { spec: string; markdown: string }
      | undefined;
    return row ? { spec: JSON.parse(row.spec) as MissionSpec, markdown: row.markdown } : null;
  }

  /** Runs inside a transaction. A locked spec stays as it is, whoever asks. */
  function saveSpec(missionId: string, spec: MissionSpec, markdown: string): void {
    if (getSpec(missionId)?.spec.lockedAt != null) throw new Error('The spec is locked.');
    db.prepare(
      `INSERT INTO mission_specs (mission_id, spec, markdown, locked_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (mission_id) DO UPDATE
       SET spec = excluded.spec, markdown = excluded.markdown, locked_at = excluded.locked_at`,
    ).run(missionId, JSON.stringify(spec), markdown, spec.lockedAt);
  }

  /** Runs inside a transaction. */
  function addMentorTurn(missionId: string, { spec, markdown, messages }: MentorTurn, now: number): void {
    saveSpec(missionId, spec, markdown);
    const insert = db.prepare('INSERT INTO mentor_messages (mission_id, message) VALUES (?, ?)');
    for (const message of messages) insert.run(missionId, JSON.stringify({ ...message, createdAt: now }));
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
    for (const table of [
      'runs',
      'verifications',
      'mission_events',
      'mission_specs',
      'mentor_messages',
      'engine_permissions',
      'engine_configs',
    ]) {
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

    /** `open` gets the new mission's id and answers with its first spec, which names the mission, and messages. */
    createMission(workspacePath: string, open: (missionId: string) => MentorTurn): MissionSession {
      return transaction(() => {
        const now = Date.now();
        const { changes } = db
          .prepare('UPDATE workspaces SET last_used_at = ? WHERE path = ?')
          .run(now, workspacePath);
        if (changes === 0) throw new Error('Add this folder as a workspace first.');
        const id = randomUUID();
        const turn = open(id);
        db.prepare(
          `INSERT INTO missions (id, title, workspace_path, stage, status, created_at, updated_at)
           VALUES (?, ?, ?, 'plan', 'active', ?, ?)`,
        ).run(id, turn.spec.title, workspacePath, now, now);
        addEvent(id, now, { kind: 'created' });
        addMentorTurn(id, turn, now);
        return getMission(id);
      });
    },

    getSpec,

    /** Saves the spec and the messages of a turn, the spec's title, and the stage that the spec is in now. */
    saveMentorTurn(missionId: string, turn: MentorTurn, stage: LifecycleStage): void {
      transaction(() => {
        const now = Date.now();
        addMentorTurn(missionId, turn, now);
        db.prepare('UPDATE missions SET title = ? WHERE id = ?').run(turn.spec.title, missionId);
        setStage(missionId, stage, now);
      });
    },

    /** Oldest first. */
    listMentorMessages(missionId: string): MentorMessage[] {
      const rows = db
        .prepare('SELECT id, message FROM mentor_messages WHERE mission_id = ? ORDER BY id')
        .all(missionId) as { id: number; message: string }[];
      return rows.map(({ id, message }) => ({ id, ...(JSON.parse(message) as Omit<MentorMessage, 'id'>) }));
    },

    /** Who wrote the last message of the mentor conversation, or null without one. */
    getLastSpeaker(missionId: string): MentorMessage['role'] | null {
      const row = db
        .prepare("SELECT message ->> 'role' AS role FROM mentor_messages WHERE mission_id = ? ORDER BY id DESC LIMIT 1")
        .get(missionId) as { role: MentorMessage['role'] } | undefined;
      return row?.role ?? null;
    },

    lockSpec(missionId: string, spec: MissionSpec, markdown: string): void {
      transaction(() => {
        const now = Date.now();
        saveSpec(missionId, spec, markdown);
        db.prepare('UPDATE missions SET updated_at = ? WHERE id = ?').run(now, missionId);
        addEvent(missionId, now, { kind: 'spec-locked' });
      });
    },

    /** The engine the user approved for this mission, or null. */
    getEngine(missionId: string): BuildEngine | null {
      const row = db
        .prepare(
          `SELECT engine, allow_workspace_rw AS rw, allow_git_worktree AS worktree, allow_terminal AS terminal,
             granted_at AS grantedAt, config
           FROM engine_permissions JOIN engine_configs USING (mission_id, purpose)
           WHERE mission_id = ?`,
        )
        .get(missionId) as
        | { engine: EngineConfig['engine']; rw: number; worktree: number; terminal: number; grantedAt: number; config: string }
        | undefined;
      return row
        ? {
            config: JSON.parse(row.config) as EngineConfig,
            grant: {
              missionId,
              engine: row.engine,
              allowWorkspaceRW: row.rw === 1,
              allowGitWorktree: row.worktree === 1,
              allowTerminal: row.terminal === 1,
              grantedAt: row.grantedAt,
            },
          }
        : null;
    },

    /**
     * Records the user's approval, which replaces the one before it, and opens `build`. The config is stored with
     * it, so an approval never covers an engine that the user did not see.
     */
    grantEngine(missionId: string, config: EngineConfig, permissions: EnginePermissions): void {
      transaction(() => {
        const now = Date.now();
        const { stage } = getMission(missionId);
        const { allowWorkspaceRW, allowGitWorktree, allowTerminal } = permissions;
        db.prepare("INSERT OR REPLACE INTO engine_permissions VALUES (?, 'build', ?, ?, ?, ?, ?)").run(
          missionId,
          config.engine,
          Number(allowWorkspaceRW),
          Number(allowGitWorktree),
          Number(allowTerminal),
          now,
        );
        db.prepare("INSERT OR REPLACE INTO engine_configs VALUES (?, 'build', ?)").run(missionId, JSON.stringify(config));
        const grant: EnginePermissionGrant = {
          missionId,
          engine: config.engine,
          allowWorkspaceRW,
          allowGitWorktree,
          allowTerminal,
          grantedAt: now,
        };
        addEvent(missionId, now, { kind: 'engine-granted', grant });
        setStage(missionId, stage === 'spec' ? 'build' : stage, now);
      });
    },

    /** True when the user approved a build engine for any mission of the workspace. */
    isWorkspaceApproved(path: string): boolean {
      const row = db
        .prepare(
          `SELECT 1 FROM engine_permissions JOIN missions ON missions.id = mission_id
           WHERE workspace_path = ? LIMIT 1`,
        )
        .get(path);
      return row !== undefined;
    },

    deleteMission(missionId: string): void {
      transaction(() => deleteMissionRows(getMission(missionId).id));
    },

    /** What a mission from before Fuse had specs started from. Null for every other mission. */
    getBrief(missionId: string): MissionBrief | null {
      const row = db
        .prepare(`SELECT detail -> 'brief' AS brief FROM mission_events WHERE mission_id = ? AND detail ->> 'kind' = 'brief'`)
        .get(missionId) as { brief: string } | undefined;
      return row ? (JSON.parse(row.brief) as MissionBrief) : null;
    },

    updateMissionStage({ missionId, stage }: UpdateMissionStageInput): MissionSession {
      return transaction(() => {
        setStage(missionId, stage, Date.now());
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

    /** Records what the user said to a persona, and the answer. */
    addExchange(missionId: string, text: string, persona: FusePersonaId, reply: string, quickReplies?: string[]): void {
      transaction(() => {
        const now = Date.now();
        db.prepare('UPDATE missions SET updated_at = ? WHERE id = ?').run(now, missionId);
        addEvent(missionId, now, { kind: 'message', text });
        addEvent(missionId, now, { kind: 'reply', persona, text: reply, ...(quickReplies && { quickReplies }) });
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
        // A mission from before Fuse had specs has nothing to build from yet.
        const stage = getSpec(missionId)?.spec.lockedAt != null ? 'build' : 'plan';
        db.prepare('UPDATE missions SET stage = ? WHERE id = ?').run(stage, missionId);
        return getMission(missionId);
      });
    },

    /** Records a build run and the order it carries out. */
    startRun(missionId: string, runnerId: AgentRunnerId, dispatch: DirectorDispatch): AgentRun {
      return transaction(() => {
        const id = randomUUID();
        const now = Date.now();
        addEvent(missionId, now, { kind: 'order', runId: id, dispatch });
        db.prepare(
          `INSERT INTO runs (id, mission_id, runner_id, stage, status, result_text, started_at)
           VALUES (?, ?, ?, 'build', 'running', '', ?)`,
        ).run(id, missionId, runnerId, now);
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

    /** Of all missions, newest first. */
    listAllRuns(): AgentRun[] {
      const rows = db.prepare(`SELECT ${RUN_COLUMNS} FROM runs ORDER BY started_at DESC`).all();
      return rows as unknown as AgentRun[];
    },

    /** The order and the output of one run. */
    getRunRecord(runId: string): RunRecord {
      const { missionId } = getRun(runId);
      const order = db
        .prepare(
          `SELECT detail FROM mission_events
           WHERE mission_id = ? AND detail ->> 'kind' = 'order' AND detail ->> 'runId' = ?`,
        )
        .get(missionId, runId) as { detail: string } | undefined;
      const events = db.prepare('SELECT event FROM run_events WHERE run_id = ? ORDER BY id').all(runId) as { event: string }[];
      return {
        dispatch: order ? (JSON.parse(order.detail) as { dispatch: DirectorDispatch }).dispatch : null,
        events: events.map(({ event }) => JSON.parse(event) as AgentStreamEvent),
      };
    },

    /** The newest finished build since the last discard, or null. */
    getBuild: (missionId: string): AgentRun | null => findBuild(missionId, true),

    /** The newest build since the last discard, however it ended, or null. */
    getLastBuild: (missionId: string): AgentRun | null => findBuild(missionId, false),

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

    /** Every settled point of every spec, newest first. The lock itself decides nothing, so it is left out. */
    listDecisions(): DecisionRecord[] {
      const rows = db.prepare('SELECT spec FROM mission_specs').all() as { spec: string }[];
      return rows
        .flatMap(({ spec }) => {
          const { missionId, checkpoints } = JSON.parse(spec) as MissionSpec;
          return SPEC_CHECKPOINTS.flatMap(({ id }) => {
            const { decisions, completedAt } = checkpoints[id];
            return completedAt === null || id === 'review' ? [] : [{ missionId, checkpointId: id, decisions, completedAt }];
          });
        })
        .sort((a, b) => b.completedAt - a.completedAt);
    },

    /** A random id of this installation, for the rate limit of the cloud proxy. */
    getClientId: (): string => String(db.prepare("SELECT value FROM settings WHERE key = 'client-id'").get()?.value),

    addTokenUsage({ missionId, persona, inputTokens, outputTokens }: TokenUsageRecord): void {
      // A mission can be deleted while its answer is on the way. The tokens were still used.
      db.prepare(
        `INSERT INTO token_usage_ledger (mission_id, persona, input_tokens, output_tokens, created_at)
         VALUES ((SELECT id FROM missions WHERE id = ?), ?, ?, ?, ?)`,
      ).run(missionId, persona, inputTokens, outputTokens, Date.now());
    },

    /** The session starts when this store opens. */
    getTokenUsage(): TokenUsageSummary {
      const session = db
        .prepare(
          `SELECT coalesce(sum(input_tokens), 0) AS input, coalesce(sum(output_tokens), 0) AS output
           FROM token_usage_ledger WHERE created_at >= ?`,
        )
        .get(openedAt) as { input: number; output: number };
      const today = db
        .prepare(
          `SELECT persona, sum(input_tokens + output_tokens) AS tokens
           FROM token_usage_ledger WHERE created_at >= ? GROUP BY persona`,
        )
        .all(new Date().setHours(0, 0, 0, 0)) as { persona: FusePersonaId; tokens: number }[];
      const byPersona = { mentor: 0, agent: 0, bot: 0 };
      for (const { persona, tokens } of today) byPersona[persona] = tokens;
      return {
        sessionInputTokens: session.input,
        sessionOutputTokens: session.output,
        dailyTotalTokens: byPersona.mentor + byPersona.agent + byPersona.bot,
        byPersona,
        remainingBalance: null,
      };
    },

    /** The last `days` calendar days, today included, oldest first. By day, persona, and mission. */
    getUsageHistory(days: UsageRange): UsageRecord[] {
      const starts = recentDays(days, Date.now());
      const answers = db
        .prepare(
          `SELECT created_at AS at, persona, mission_id AS missionId, input_tokens AS input, output_tokens AS output
           FROM token_usage_ledger WHERE created_at >= ? ORDER BY created_at`,
        )
        .iterate(starts[0] ?? 0);
      const records = new Map<string, UsageRecord>();
      let index = 0;
      for (const row of answers) {
        const { at, persona, missionId, input, output } = row as unknown as {
          at: number;
          persona: FusePersonaId;
          missionId: string | null;
          input: number;
          output: number;
        };
        // The last entry is tomorrow. A clock that was set back can leave answers after it, and they count for today.
        while (index < days - 1 && at >= (starts[index + 1] ?? Infinity)) index++;
        const day = starts[index] ?? 0;
        const key = `${day} ${persona} ${missionId}`;
        const record = records.get(key) ?? { day, persona, missionId, answers: 0, inputTokens: 0, outputTokens: 0 };
        record.answers += 1;
        record.inputTokens += input;
        record.outputTokens += output;
        records.set(key, record);
      }
      return [...records.values()];
    },

    /** By persona. Only those that the user renamed. */
    listPersonaNames(): Map<string, string> {
      const rows = db.prepare('SELECT id, custom_name AS name FROM fuse_personas').all() as { id: string; name: string }[];
      return new Map(rows.map(({ id, name }) => [id, name]));
    },

    renamePersona(id: FusePersonaId, customName: string): void {
      db.prepare('INSERT OR REPLACE INTO fuse_personas VALUES (?, ?, ?)').run(id, customName, new Date().toISOString());
    },

    resetPersonaNames(): void {
      db.exec('DELETE FROM fuse_personas');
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
