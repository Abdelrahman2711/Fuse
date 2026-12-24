import {
  AGENT_ROLE_NAMES,
  POOL_PROVIDER_IDS,
  API_PROVIDER_NAMES,
  FUSE_AGENT_ROLES,
  type TokenUsageSummary,
} from '@fuse/shared';
import { formatNumber } from '../../lib/format.ts';

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

function Figure({ label, tokens, detail }: { label: string; tokens: number; detail: string | null }) {
  return (
    <div>
      <dt className="text-xs text-dim">{label}</dt>
      <dd className="mt-0.5 text-title font-bold">{formatNumber(tokens)}</dd>
      {detail && <dd className="mt-0.5 font-mono text-xs text-dim">{detail}</dd>}
    </div>
  );
}

function Shares({ label, total, rows }: { label: string; total: number; rows: { name: string; tokens: number }[] }) {
  return (
    <section aria-label={label}>
      <h4 className="mb-1 text-xs font-medium text-dim">{label}</h4>
      <ul>
        {rows.map(({ name, tokens }) => (
          <li key={name} className="grid h-7 grid-cols-[72px_minmax(0,1fr)_64px] items-center gap-3 text-xs">
            <span className="truncate">{name}</span>
            <span aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-well">
              <span className="block h-full rounded-full bg-dim" style={{ width: `${(tokens / total) * 100}%` }} />
            </span>
            <span className="text-right font-mono text-dim">{formatNumber(tokens)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function TokenUsagePanel({ usage }: { usage: TokenUsageSummary }) {
  const { sessionInputTokens, sessionOutputTokens, dailyTotalTokens, byProvider, byRole, remainingBalance } = usage;
  return (
    <section aria-label="Token usage" className="card px-4 pt-3 pb-4 shadow-specular">
      <h3 className="flex h-7 items-center font-medium">Token usage</h3>
      <dl className="mt-3 grid grid-cols-2 gap-x-8 gap-y-4">
        <Figure label="Today" tokens={dailyTotalTokens} detail={null} />
        <Figure
          label="This session"
          tokens={sessionInputTokens + sessionOutputTokens}
          detail={`${formatNumber(sessionInputTokens)} in · ${formatNumber(sessionOutputTokens)} out`}
        />
        {remainingBalance !== null && <Figure label="Balance left" tokens={remainingBalance} detail={null} />}
      </dl>
      {dailyTotalTokens > 0 && (
        <div className="mt-5 grid grid-cols-2 gap-8">
          <Shares
            label="Today by provider"
            total={dailyTotalTokens}
            rows={POOL_PROVIDER_IDS.map((id) => ({ name: API_PROVIDER_NAMES[id], tokens: byProvider[id] }))}
          />
          <Shares
            label="Today by role"
            total={dailyTotalTokens}
            rows={FUSE_AGENT_ROLES.map((role) => ({ name: AGENT_ROLE_NAMES[role], tokens: byRole[role] }))}
          />
        </div>
      )}
    </section>
  );
}

export function TokenUsagePill({ usage, onOpen }: { usage: TokenUsageSummary; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${formatNumber(usage.dailyTotalTokens)} tokens today. Open Settings`}
      title={`${formatNumber(usage.dailyTotalTokens)} tokens today`}
      className="pill h-8 shrink-0 px-3 font-mono whitespace-nowrap"
    >
      {compact.format(usage.dailyTotalTokens)} tokens
    </button>
  );
}
