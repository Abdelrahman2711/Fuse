import type { AgentStatus, LifecycleStage, LocalRuntimeId, MissionStatus } from '@fuse/shared';

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

export function formatBytes(bytes: number): string {
  if (bytes >= GiB) return `${(bytes / GiB).toFixed(bytes >= 10 * GiB ? 1 : 2)} GB`;
  if (bytes >= MiB) return `${Math.round(bytes / MiB)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export function formatBytesOrDash(bytes: number | null): string {
  return bytes === null ? '—' : formatBytes(bytes);
}

export function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${Math.round(value)}%`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

export function formatContextTokens(tokens: number | null): string {
  if (tokens === null) return '—';
  if (tokens >= 1024 && tokens % 1024 === 0) {
    return `${tokens / 1024}K (${formatNumber(tokens)})`;
  }
  return `${formatNumber(tokens)} tok`;
}

export function formatClockTime(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatEventTimestamp(epochMs: number): string {
  const date = new Date(epochMs);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const time = formatClockTime(epochMs);
  if (sameDay) return time;
  const day = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${day} · ${time}`;
}

export function formatShortTimestamp(epochMs: number): string {
  const date = new Date(epochMs);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function formatRelativeTime(epochMs: number): string {
  const diffSec = Math.max(0, Math.round((Date.now() - epochMs) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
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
        : 'Unexpected error occurred.';

  let cleaned = raw.trim();
  const invokePrefix = /^Error invoking remote method '[^']+':\s*/i;
  cleaned = cleaned.replace(invokePrefix, '');
  cleaned = cleaned.replace(/^Error:\s*/i, '');
  return cleaned || 'Unexpected error occurred.';
}

export const STAGE_LABELS: Record<LifecycleStage, string> = {
  plan: 'Plan',
  spec: 'Spec',
  build: 'Build',
  verify: 'Verify',
  ship: 'Ship',
};

export const STAGE_DESCRIPTIONS: Record<LifecycleStage, string> = {
  plan: 'Frame the goal, constraints, and approach',
  spec: 'Define contracts, interfaces, and acceptance checks',
  build: 'Implement the changes in the workspace',
  verify: 'Run tests, typechecks, and visual reviews',
  ship: 'Finalize, commit, and deliver',
};

export const RUNTIME_LABELS: Record<LocalRuntimeId, string> = {
  magnitude: 'Magnitude',
  ollama: 'Ollama',
};

export const MISSION_STATUS_LABELS: Record<MissionStatus, string> = {
  active: 'Active',
  paused: 'Paused',
  completed: 'Completed',
  failed: 'Failed',
};

export const AGENT_STATUS_LABELS: Record<AgentStatus, string> = {
  offline: 'Offline',
  idle: 'Ready',
  running: 'Running',
  blocked: 'Blocked',
  error: 'Error',
};

export function workspaceNameFromPath(workspacePath: string): string {
  const parts = workspacePath.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? workspacePath;
}
