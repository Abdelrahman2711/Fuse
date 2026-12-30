import {
  FUSE_PERSONA_IDS,
  type FuseIpcApi,
  type FusePersonaConfig,
  type FusePersonaId,
  type MissionSession,
  recentDays,
  USAGE_RANGES,
  type UsageRange,
  type UsageRecord,
} from '@fuse/shared';
import { useCallback, useState } from 'react';
import { formatNumber } from '../../lib/format.ts';
import { PERSONA_COLORS } from '../../lib/personaColors.ts';
import { usePageData } from '../../lib/usePageData.ts';
import { DotNumber } from '../DotNumber.tsx';
import { ErrorNote } from '../ErrorNote.tsx';
import { BotAvatar } from '../personas/BotAvatar.tsx';
import { CardHead, DayColumns, longDate, PageFrame, PageWaiting, PersonaLegend, plural, Segments } from './parts.tsx';

const tokensOf = ({ inputTokens, outputTokens }: UsageRecord): number => inputTokens + outputTokens;
const total = (records: UsageRecord[], of: (record: UsageRecord) => number): number =>
  records.reduce((sum, record) => sum + of(record), 0);

interface UsagePageProps {
  api: FuseIpcApi;
  missions: MissionSession[];
  personas: FusePersonaConfig[];
  onOpenMission: (missionId: string) => void;
}

/** Tokens by day, by agent, and by mission. Never a cost, because Fuse does not know one. */
export function UsagePage({ api, missions, personas, onOpenMission }: UsagePageProps) {
  const [range, setRange] = useState<UsageRange>(7);
  // The records keep their range, so the days on the page never belong to another one while it loads.
  const read = useCallback(async () => ({ range, records: await api.getUsageHistory(range) }), [api, range]);
  const { data, error, reload } = usePageData(read, missions);
  if (data === null) return <PageWaiting name="Usage" error={error} onRetry={reload} />;

  const { records } = data;
  const nameOf = (id: FusePersonaId) => personas.find((persona) => persona.id === id)?.customName ?? '';
  const all = total(records, tokensOf);
  const byMission = [...Map.groupBy(records, ({ missionId }) => missionId)]
    .map(([missionId, own]) => ({
      missionId,
      title: missions.find(({ id }) => id === missionId)?.title ?? null,
      answers: total(own, ({ answers }) => answers),
      tokens: total(own, tokensOf),
    }))
    .sort((a, b) => b.tokens - a.tokens);
  const most = Math.max(1, ...byMission.map(({ tokens }) => tokens));
  const columns = recentDays(data.range, Date.now())
    .slice(0, -1)
    .map((day) => {
      const parts = FUSE_PERSONA_IDS.map((id) => ({
        key: id,
        value: total(records.filter((record) => record.day === day && record.persona === id), tokensOf),
        color: PERSONA_COLORS[id],
      }));
      const used = parts.filter(({ value }) => value > 0);
      return {
        day,
        parts,
        detail: [
          longDate(day),
          ...(used.length === 0 ? ['No tokens'] : used.map(({ key, value }) => `${nameOf(key)}: ${formatNumber(value)}`)),
        ].join('\n'),
      };
    });

  return (
    <PageFrame
      title="Usage"
      note="Tokens your agents read and wrote. Some counts are estimates, from the length of the text"
      action={
        <Segments
          label="Range"
          value={range}
          onChange={setRange}
          options={USAGE_RANGES.map((value) => ({ value, label: `${value} days` }))}
        />
      }
    >
      {error !== null && <ErrorNote message={`Could not refresh Usage: ${error}`} onRetry={reload} className="mb-4" />}
      {records.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="font-medium">No tokens in the last {data.range} days</p>
          <p className="mt-1 text-dim">Send a message in a mission, and what it used is counted here</p>
        </div>
      ) : (
        <div className="space-y-4">
          <section aria-label="Tokens by day" className="card grid gap-6 p-4.5 @3xl:grid-cols-[260px_minmax(0,1fr)]">
            <div>
              <CardHead title={`Tokens, ${data.range} days`} />
              <DotNumber value={all} pitch={all > 999_999 ? 4 : 5} />
              <dl className="mt-5 space-y-1 text-xs">
                {[
                  ['Read', total(records, ({ inputTokens }) => inputTokens)],
                  ['Written', total(records, ({ outputTokens }) => outputTokens)],
                  ['Answers', total(records, ({ answers }) => answers)],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between">
                    <dt className="text-dim">{label}</dt>
                    <dd>{formatNumber(Number(value))}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="min-w-0">
              <div className="mb-3 flex justify-end">
                <PersonaLegend names={nameOf} />
              </div>
              <DayColumns label="Tokens by day" columns={columns} height={150} />
            </div>
          </section>

          <div className="grid items-start gap-4 @3xl:grid-cols-2">
            <section aria-label="By agent" className="card p-4.5">
              <CardHead title="By agent" />
              <ul className="space-y-3">
                {personas.map(({ id, customName }) => {
                  const own = records.filter(({ persona }) => persona === id);
                  const tokens = total(own, tokensOf);
                  return (
                    <li key={id} className="flex items-center gap-3">
                      <BotAvatar persona={id} size={34} />
                      <span className="min-w-0 flex-1">
                        <span className="flex justify-between gap-3">
                          <span className="truncate">{customName}</span>
                          <span>{formatNumber(tokens)}</span>
                        </span>
                        <span aria-hidden="true" className="mt-1 block h-1.5 overflow-hidden rounded-full bg-well">
                          <span
                            className="block h-full rounded-full"
                            style={{ width: `${(tokens / Math.max(1, all)) * 100}%`, background: PERSONA_COLORS[id] }}
                          />
                        </span>
                        <span className="mt-1 block text-xs text-dim">
                          {plural(total(own, ({ answers }) => answers), 'answer')}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section aria-label="By mission" className="card p-4.5">
              <CardHead title="By mission" />
              <ul className="-mx-2 max-h-96 overflow-y-auto">
                {byMission.map(({ missionId, title, answers, tokens }) => {
                  const line = (
                    <>
                      <span className="flex justify-between gap-3">
                        <span className={`truncate ${title === null ? 'text-dim' : ''}`}>{title ?? 'Deleted missions'}</span>
                        <span>{formatNumber(tokens)}</span>
                      </span>
                      <span aria-hidden="true" className="mt-1 block h-1.5 overflow-hidden rounded-full bg-well">
                        <span className="block h-full rounded-full bg-accent-deep" style={{ width: `${(tokens / most) * 100}%` }} />
                      </span>
                      <span className="mt-1 block text-xs text-dim">{plural(answers, 'answer')}</span>
                    </>
                  );
                  return (
                    <li key={missionId}>
                      {title === null || missionId === null ? (
                        <div className="px-2 py-1.5">{line}</div>
                      ) : (
                        <button
                          type="button"
                          title={title}
                          onClick={() => onOpenMission(missionId)}
                          className="block w-full rounded-[10px] px-2 py-1.5 text-left transition-colors hover:bg-hover"
                        >
                          {line}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        </div>
      )}
    </PageFrame>
  );
}
