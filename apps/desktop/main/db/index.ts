import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  CreateMissionInput,
  HardwareProfile,
  MissionEvent,
  MissionSession,
  PostMissionMessageInput,
  UpdateMissionStageInput,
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
    if (version === 0) db.exec(SCHEMA_V1);
    else if (version !== 1) throw new Error('This Fuse database was created by a newer version of Fuse.');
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

  return {
    close: () => db.close(),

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

    listMissions(): MissionSession[] {
      const rows = db.prepare(`SELECT ${MISSION_COLUMNS} FROM missions ORDER BY updated_at DESC`).all();
      return rows as unknown as MissionSession[];
    },

    createMission({ title, workspacePath }: CreateMissionInput): MissionSession {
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
        return getMission(id);
      });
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
