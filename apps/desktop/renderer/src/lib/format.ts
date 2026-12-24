import {
  type AgentNode,
  type AgentRun,
  type AgentStatus,
  LIFECYCLE_STAGES,
  type LifecycleStage,
  type LocalEngineStatus,
  type LocalRuntimeId,
  type MissionEvent,
  type MissionSession,
  type MissionStatus,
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

export function formatContextTokens(tokens: number): string {
  if (tokens >= 1024 && tokens % 1024 === 0) {
    return `${tokens / 1024}K`;
  }
  return `${formatNumber(tokens)} tok`;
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
  plan: 'Frame goal, constraints, and approach',
  spec: 'Define contracts, interfaces, and checks',
  build: 'Implement changes in the workspace',
  verify: 'Run tests, typechecks, and reviews',
  ship: 'Finalize, commit, and deliver',
};

/** `done` stages can be looked at again. Only the current one takes work. */
export type StageState = 'current' | 'done' | 'skipped' | 'locked';

export function stageState(stage: LifecycleStage, mission: MissionSession, runs: AgentRun[]): StageState {
  const distance = LIFECYCLE_STAGES.indexOf(stage) - LIFECYCLE_STAGES.indexOf(mission.stage);
  if (distance === 0) return 'current';
  if (distance > 0) return 'locked';
  // An approved plan can go straight to a build.
  return stage === 'spec' && !runs.some((run) => run.stage === 'spec') ? 'skipped' : 'done';
}

export const RUNTIME_LABELS: Record<LocalRuntimeId, string> = {
  magnitude: 'Magnitude',
  ollama: 'Ollama',
};

/** The engine Fuse uses now, or the one it recommends when none is installed. */
export function describeEngine({ engine, runtimes, recommendation }: LocalEngineStatus) {
  if (engine === 'none') {
    return {
      name: RUNTIME_LABELS[recommendation.runtime],
      version: null,
      status: 'Not installed',
      running: false,
    };
  }
  const { running, version } = runtimes[engine];
  return { name: RUNTIME_LABELS[engine], version, status: running ? 'Ready' : 'Stopped', running };
}

export const MISSION_STATUS_LABELS: Record<MissionStatus, string> = {
  active: 'Active',
  paused: 'Paused',
  completed: 'Completed',
  failed: 'Failed',
};

export const AGENT_STATUS_LABELS: Record<AgentStatus, string> = {
  offline: 'Offline',
  idle: 'Ready',
  running: 'Active',
  blocked: 'Blocked',
  error: 'Error',
};

/** "Claude (Opus 5.6)", or the bare name when no model is known. */
export function agentLabel({ name, model }: AgentNode): string {
  return model ? `${name} (${model})` : name;
}

const TITLE_MAX_CHARS = 80;

/** A mission's title from the first line of its idea, cut between words. */
export function missionTitle(idea: string): string {
  const line = idea.trim().split('\n', 1)[0]?.replace(/\s+/g, ' ').trim() ?? '';
  if (line.length <= TITLE_MAX_CHARS) return line;
  const cut = line.slice(0, TITLE_MAX_CHARS);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}

/** "Mission 03": the mission's place in its workspace, oldest first. */
export function missionLabel(mission: MissionSession, missions: MissionSession[]): string {
  const earlier = missions.filter(
    (other) =>
      other.workspacePath === mission.workspacePath && other.createdAt < mission.createdAt,
  );
  return `Mission ${String(earlier.length + 1).padStart(2, '0')}`;
}

export function eventLabel(event: MissionEvent): string {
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
    case 'spec-locked':
      return 'Spec locked';
    case 'engine-granted':
      return 'Build engine approved';
    case 'merged':
      return `Merged ${event.branchName} into ${event.baseBranch}`;
    case 'discarded':
      return `Discarded ${event.branchName}`;
  }
}
