import { FUSE_PERSONA_IDS, type FusePersonaId, type TokenUsageSummary } from '@fuse/shared';
import { formatNumber } from '../lib/format.ts';
import { PERSONA_COLORS } from '../lib/personaColors.ts';

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

function Figure({ label, tokens, detail }: { label: string; tokens: number; detail: string | null }) {
  return (
    <div>
      <dt className="text-xs text-dim">{label}</dt>
      <dd className="mt-0.5 text-title font-light">{formatNumber(tokens)}</dd>
      {detail && <dd className="mt-0.5 font-mono text-xs text-dim">{detail}</dd>}
    </div>
  );
}

export function TokenUsagePanel({
  usage: { sessionInputTokens, sessionOutputTokens, dailyTotalTokens, byPersona, remainingBalance },
  personaName,
}: {
  usage: TokenUsageSummary;
  personaName: (id: FusePersonaId) => string;
}) {
  return (
    <section aria-label="Token usage" className="card px-4 pt-3 pb-4 shadow-specular">
      <h3 className="flex h-8 items-center font-medium">Token usage</h3>
      <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-4">
        <Figure label="Today" tokens={dailyTotalTokens} detail={null} />
        <Figure
          label="This session"
          tokens={sessionInputTokens + sessionOutputTokens}
          detail={`${formatNumber(sessionInputTokens)} in · ${formatNumber(sessionOutputTokens)} out`}
        />
        {remainingBalance !== null && <Figure label="Balance left" tokens={remainingBalance} detail={null} />}
      </dl>
      {dailyTotalTokens > 0 && (
        <ul aria-label="Today by agent" className="mt-4">
          {FUSE_PERSONA_IDS.map((id) => (
            <li key={id} className="grid h-7 grid-cols-[96px_minmax(0,1fr)_64px] items-center gap-3 text-xs">
              <span className="truncate" title={personaName(id)}>
                {personaName(id)}
              </span>
              <span aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-well">
                <span
                  className="block h-full rounded-full"
                  style={{ width: `${(byPersona[id] / dailyTotalTokens) * 100}%`, background: PERSONA_COLORS[id] }}
                />
              </span>
              <span className="text-right font-mono text-dim">{formatNumber(byPersona[id])}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function TokenUsagePill({ usage, onOpen }: { usage: TokenUsageSummary; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${formatNumber(usage.dailyTotalTokens)} tokens today. Open Usage`}
      title={`${formatNumber(usage.dailyTotalTokens)} tokens today`}
      className="pill h-8 shrink-0 px-3 font-mono whitespace-nowrap"
    >
      {compact.format(usage.dailyTotalTokens)} tokens
    </button>
  );
}
