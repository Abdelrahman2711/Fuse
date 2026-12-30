import {
  type AgentRun,
  type AttentionReason,
  type FusePersonaId,
  LIFECYCLE_STAGES,
  type LifecycleStage,
  type MissionEvent,
  type MissionSession,
  type MissionStatus,
  type RunStatus,
  STAGE_LABELS,
} from '@fuse/shared';

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

export function formatBytes(bytes: number): string {
  if (bytes >= GiB) return `${(bytes / GiB).toFixed(1)} GB`;
  if (bytes >= MiB) return `${Math.round(bytes / MiB)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

/** "850 ms", "4.2 s", or "3m 05s". */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 59_950) return `${(ms / 1000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

export function formatClockTime(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/** Time only for today, date and time for anything older. */
export function formatEventTimestamp(epochMs: number): string {
  const date = new Date(epochMs);
  const isToday = date.toDateString() === new Date().toDateString();
  return date.toLocaleString('en-US', {
    ...(isToday ? {} : { month: 'short', day: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

/** "13th Gen Intel(R) Core(TM) i7-1355U" becomes "i7-1355U". */
export function shortCpuName(model: string): string {
  const short = model
    .replace(/\((R|TM|C)\)/gi, '')
    .replace(/@.*$|\bw\/.*$|\bwith\b.*$/i, '')
    .replace(/\b\d+(st|nd|rd|th) Gen\b/i, '')
    .replace(/\b\d+-Cores?\b/i, '')
    .replace(/\b(CPU|Processor|Intel|AMD)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^Core (?=i\d)/, '');
  return short || model;
}

/** "Intel(R) Iris(R) Xe Graphics" becomes "Intel Iris Xe". */
export function shortGpuName(name: string): string {
  const short = name
    .replace(/\((R|TM|C)\)/gi, '')
    .replace(/^NVIDIA\b/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^GeForce (?=[RG]TX|MX)/i, '')
    .replace(/ (Graphics|GPU)$/i, '');
  return short || name;
}

export function formatRelativeTime(epochMs: number): string {
  const diffSec = Math.max(0, Math.round((Date.now() - epochMs) / 1000));
  if (diffSec < 60) return 'now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d`;
}

/**
 * Strips Electron's IPC wrapper prefix so users see the actual error message.
 * Example: "Error invoking remote method 'missions:create': Error: Title cannot be empty."
 */
export function formatIpcError(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Unexpected error.';

  let cleaned = raw.trim();
  const invokePrefix = /^Error invoking remote method '[^']+':\s*/i;
  cleaned = cleaned.replace(invokePrefix, '');
  cleaned = cleaned.replace(/^Error:\s*/i, '');
  return cleaned || 'Unexpected error.';
}

export const STAGE_DESCRIPTIONS: Record<LifecycleStage, string> = {
  plan: 'The problem, the scope, and the look',
  spec: 'The stack, the limits, and the build order',
  build: 'Write the code from the locked spec',
  verify: "Run the project's own checks",
  ship: 'Commit and merge the changes',
};

/** `done` stages can be looked at again. Only the current one takes work. */
export type StageState = 'current' | 'done' | 'locked';

export function stageState(stage: LifecycleStage, mission: MissionSession): StageState {
  const distance = LIFECYCLE_STAGES.indexOf(stage) - LIFECYCLE_STAGES.indexOf(mission.stage);
  if (distance === 0) return 'current';
  return distance > 0 ? 'locked' : 'done';
}

export const MISSION_STATUS_LABELS: Record<MissionStatus, string> = {
  active: 'Active',
  paused: 'Paused',
  completed: 'Completed',
  failed: 'Failed',
};

export const RUN_STATUS_LABELS: Record<RunStatus, string> = {
  running: 'Running',
  succeeded: 'Succeeded',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/** Who did the work. Engines from before the personas are not named. */
export function runnerLabel({ runnerId }: AgentRun, personaName: (id: FusePersonaId) => string): string {
  return runnerId === 'managed-api' ? personaName('agent') : 'Earlier engine';
}

/** What a mission needs from the user. */
export function attentionLabel(reason: AttentionReason, personaName: (id: FusePersonaId) => string): string {
  switch (reason) {
    case 'answer-mentor':
      return `Answer ${personaName('mentor')}`;
    case 'lock-spec':
      return 'Lock the spec';
    case 'allow-build':
      return 'Allow the build';
    case 'start-build':
      return 'Start the build';
    case 'build-failed':
      return 'The build failed';
    case 'run-checks':
      return 'Run the checks';
    case 'checks-failed':
      return 'The checks failed';
    case 'ship':
      // Files can have changed since the checks, so this never promises that the mission can ship.
      return 'Checks passed';
  }
}

/** "Mission 03": the mission's place in its workspace, oldest first. */
export function missionLabel(mission: MissionSession, missions: MissionSession[]): string {
  const earlier = missions.filter(
    (other) =>
      other.workspacePath === mission.workspacePath && other.createdAt < mission.createdAt,
  );
  return `Mission ${String(earlier.length + 1).padStart(2, '0')}`;
}

export function eventLabel(event: MissionEvent, personaName: (id: FusePersonaId) => string): string {
  switch (event.kind) {
    case 'created':
      return 'Mission created';
    case 'brief':
      return 'Your idea';
    case 'stage-changed':
      return `Moved from ${STAGE_LABELS[event.from]} to ${STAGE_LABELS[event.to]}`;
    case 'message':
    case 'order':
      return 'You';
    case 'reply':
      return personaName(event.persona);
    case 'spec-locked':
      return 'Spec locked';
    case 'engine-granted':
      return 'Build allowed';
    case 'merged':
      return `Merged ${event.branchName} into ${event.baseBranch}`;
    case 'discarded':
      return `Discarded ${event.branchName}`;
  }
}
