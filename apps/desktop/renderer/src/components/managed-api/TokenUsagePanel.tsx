import {
  API_PROVIDER_IDS,
  API_PROVIDER_NAMES,
  AGENT_ROLE_NAMES,
  FUSE_AGENT_ROLES,
  type TokenUsageSummary,
} from '@fuse/shared';
import { type ReactElement, type ReactNode } from 'react';
import { formatNumber } from '../../lib/format.ts';

export interface TokenUsagePanelProps {
  usage: TokenUsageSummary;
}

export interface TokenUsagePillProps {
  usage: TokenUsageSummary;
  onOpen(): void;
}

type UsageRow = {
  name: string;
  value: number;
  percent: number;
};

export function TokenUsagePanel({ usage }: TokenUsagePanelProps): ReactElement {
  return (
    <section className="card shadow-specular p-4">
      <div className="flex flex-wrap gap-6 items-baseline">
        <UsageFigure label="This session" value={usage.sessionInputTokens + usage.sessionOutputTokens}>
          <div className="mt-0.5 flex gap-4 text-xs text-dim tabular-nums">
            <span>in {formatNumber(usage.sessionInputTokens)}</span>
            <span>out {formatNumber(usage.sessionOutputTokens)}</span>
          </div>
        </UsageFigure>
        <UsageFigure label="Today" value={usage.dailyTotalTokens} />
        {usage.remainingBalance !== null && <UsageFigure label="Balance left" value={usage.remainingBalance} />}
      </div>
      <div className="mt-6 space-y-4">
        <UsageList label="By provider" rows={providerUsageRows(usage)} />
        <UsageList label="By role" rows={roleUsageRows(usage)} />
      </div>
    </section>
  );
}

export function TokenUsagePill({ usage, onOpen }: TokenUsagePillProps): ReactElement {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${formatNumber(usage.dailyTotalTokens)} tokens`}
      className="pill h-7 shrink-0 px-2.5 font-mono text-xs tabular-nums text-ink whitespace-nowrap"
    >
      {shortTokenLabel(usage.dailyTotalTokens)}
    </button>
  );
}

function UsageFigure({
  label,
  value,
  children,
}: {
  label: string;
  value: number;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="space-y-0.5">
      <p className="text-xs text-dim">{label}</p>
      <p className="font-mono text-base font-medium text-ink tabular-nums">{formatNumber(value)}</p>
      {children !== undefined && (
        <div className="mt-0.5 flex gap-4 text-xs text-dim tabular-nums">{children}</div>
      )}
    </div>
  );
}

function UsageList({ label, rows }: { label: string; rows: UsageRow[] }): ReactElement | null {
  if (rows.length === 0) return null;
  return (
    <section className="space-y-2">
      <p className="text-xs text-dim">{label}</p>
      {rows.map((row) => (
        <div key={row.name} className="flex min-w-0 items-baseline justify-between gap-3">
          <span className="text-xs text-ink">{row.name}</span>
          <div className="min-w-0 flex-1 h-1 overflow-hidden rounded-full bg-well">
            <div className="h-full bg-dim" style={{ width: `${Math.round(row.percent)}%` }} />
          </div>
          <span className="shrink-0 font-mono text-xs text-ink tabular-nums text-right">
            {formatNumber(row.value)}
          </span>
        </div>
      ))}
    </section>
  );
}

function providerUsageRows(usage: TokenUsageSummary): UsageRow[] {
  const total = usage.dailyTotalTokens;
  const rows: UsageRow[] = [];
  for (const provider of API_PROVIDER_IDS) {
    const value = usage.byProvider[provider];
    if (value <= 0) continue;
    rows.push({
      name: API_PROVIDER_NAMES[provider],
      value,
      percent: total > 0 ? (value / total) * 100 : 0,
    });
  }
  return rows;
}

function roleUsageRows(usage: TokenUsageSummary): UsageRow[] {
  const total = usage.dailyTotalTokens;
  const rows: UsageRow[] = [];
  for (const role of FUSE_AGENT_ROLES) {
    const value = usage.byRole[role];
    if (value <= 0) continue;
    rows.push({
      name: AGENT_ROLE_NAMES[role],
      value,
      percent: total > 0 ? (value / total) * 100 : 0,
    });
  }
  return rows;
}

function shortTokenLabel(value: number): string {
  if (value >= 1000) return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}K tokens`;
  return `${formatNumber(value)} tokens`;
}
