import {
  POOL_PROVIDER_IDS,
  API_PROVIDER_NAMES,
  type ApiKeyEntry,
  type ApiKeyStatus,
  type PoolProviderId,
  type ImportKeysInput,
  type ImportKeysResult,
  type KeyHealthCheckResult,
} from '@fuse/shared';
import { RefreshCw, Trash2 } from 'lucide-react';
import { type KeyboardEvent, useId, useState } from 'react';
import { formatClockTime, formatDuration, formatIpcError, formatNumber } from '../../lib/format.ts';
import { ErrorNote } from '../ErrorNote.tsx';
import { type DotState, StatusDot } from '../StatusDot.tsx';

export interface KeyPoolManagerProps {
  /** Every key in the vault, oldest first. */
  keys: ApiKeyEntry[];
  /** The check that runs now, or null. */
  check: { provider: PoolProviderId; done: number; total: number } | null;
  /** The latest check result of each key, by key id. */
  results: ReadonlyMap<string, KeyHealthCheckResult>;
  /** All four reject with a readable Error. */
  onImport(input: ImportKeysInput): Promise<ImportKeysResult>;
  onVerify(provider: PoolProviderId): Promise<void>;
  onToggle(keyId: string, enabled: boolean): Promise<void>;
  onRemove(keyId: string): Promise<void>;
}

const STATUS_LABELS: Record<ApiKeyStatus, string> = {
  active: 'Active',
  cooldown: 'Cooldown',
  exhausted: 'Quota / 402',
  invalid: 'Invalid',
  disabled: 'Disabled',
};

function describeImport({ added, duplicates, rejected }: ImportKeysResult): string {
  const parts = [
    added > 0 && `${formatNumber(added)} added`,
    duplicates > 0 && `${formatNumber(duplicates)} already in the vault`,
    rejected > 0 && `${formatNumber(rejected)} not a key of this provider`,
  ];
  return parts.filter(Boolean).join(', ') || 'No keys added';
}

function describeCheck(result: KeyHealthCheckResult): string {
  if (result.ok) return formatDuration(result.latencyMs);
  return result.httpStatus === null ? 'No answer' : `HTTP ${result.httpStatus}`;
}

function KeyRow({
  entry,
  result,
  waiting,
  onToggle,
  onRemove,
}: {
  entry: ApiKeyEntry;
  result: KeyHealthCheckResult | undefined;
  /** True while a check runs that has not reached this key. */
  waiting: boolean;
  onToggle: (enabled: boolean) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const enabled = entry.status !== 'disabled';
  const dot: DotState = waiting && enabled ? 'active' : entry.status === 'active' ? 'on' : 'off';

  async function act(work: () => Promise<void>) {
    setBusy(true);
    await work();
    setBusy(false);
  }

  if (asking) {
    return (
      <tr className="h-9">
        <td colSpan={6}>
          <div
            role="group"
            aria-label={`Delete ${entry.label}?`}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              // Escape answers the question here. It must not close the drawer too.
              event.preventDefault();
              setAsking(false);
            }}
            className="flex items-center gap-2"
          >
            <span role="status" className="mr-auto text-ink">
              {busy ? 'Deleting' : `Delete ${entry.label}?`}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void act(onRemove).then(() => setAsking(false))}
              className="btn h-6 rounded-md px-2 text-xs"
            >
              Confirm
            </button>
            <button
              type="button"
              autoFocus
              disabled={busy}
              onClick={() => setAsking(false)}
              className="btn h-6 rounded-md px-2 text-xs"
            >
              Cancel
            </button>
          </div>
        </td>
      </tr>
    );
  }

  return (
    <tr className="h-9">
      <td className="truncate pr-3" title={`${entry.label}, ${entry.maskedKey}`}>
        <span className="text-ink">{entry.label}</span> <span className="font-mono">{entry.maskedKey}</span>
      </td>
      <td className="truncate pr-3">
        <span className="flex items-center gap-1">
          <StatusDot state={dot} />
          {STATUS_LABELS[entry.status]}
          {entry.status === 'cooldown' && entry.cooldownUntil !== null && (
            <span>until {formatClockTime(entry.cooldownUntil)}</span>
          )}
        </span>
      </td>
      <td className="pr-3 text-right font-mono">{formatNumber(entry.tokensUsedToday)}</td>
      <td className="truncate pr-3 text-right font-mono" title={result?.error ?? undefined}>
        {result && describeCheck(result)}
      </td>
      <td>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={`Use ${entry.label}`}
          title={enabled ? 'Switch off' : 'Switch on'}
          disabled={busy}
          onClick={() => void act(() => onToggle(!enabled))}
          className="flex h-7 items-center rounded-lg px-1 disabled:opacity-45"
        >
          <span
            className={`flex h-4 w-7 items-center rounded-full border px-0.5 transition-colors ${
              enabled ? 'border-dim bg-dim' : 'border-line-strong bg-well hover:border-dim'
            }`}
          >
            <span
              className={`size-2.5 rounded-full transition-transform ${enabled ? 'translate-x-3 bg-shell' : 'bg-dim'}`}
            />
          </span>
        </button>
      </td>
      <td>
        <button
          type="button"
          disabled={busy}
          onClick={() => setAsking(true)}
          aria-label={`Delete ${entry.label}`}
          title="Delete from the vault"
          className="icon-btn"
        >
          <Trash2 size={14} />
        </button>
      </td>
    </tr>
  );
}

/** One provider's import box and keys. Mounted per provider, so pasted secrets are gone after a tab change. */
function ProviderKeys({
  provider,
  keys,
  check,
  results,
  onImport,
  onVerify,
  onToggle,
  onRemove,
}: KeyPoolManagerProps & { provider: PoolProviderId }) {
  const [text, setText] = useState('');
  const [accountId, setAccountId] = useState('');
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<ImportKeysResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const keysId = useId();
  const accountFieldId = useId();

  const needsAccount = provider === 'cloudflare';
  const canImport = !importing && text.trim() !== '' && (!needsAccount || accountId.trim() !== '');
  const checking = check?.provider === provider ? check : null;

  async function importKeys() {
    if (!canImport) return;
    setImporting(true);
    setImportError(null);
    setImported(null);
    try {
      setImported(
        await onImport({ provider, rawKeys: text.split('\n'), accountId: needsAccount ? accountId.trim() : null }),
      );
      setText('');
    } catch (reason: unknown) {
      setImportError(formatIpcError(reason));
    } finally {
      setImporting(false);
    }
  }

  async function act(work: Promise<void>) {
    setError(null);
    try {
      await work;
    } catch (reason: unknown) {
      setError(formatIpcError(reason));
    }
  }

  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void importKeys();
        }}
        className="space-y-3"
      >
        <div className="space-y-1.5">
          <label htmlFor={keysId} className="block text-xs font-medium text-dim">
            {API_PROVIDER_NAMES[provider]} keys, one per line
          </label>
          <textarea
            id={keysId}
            value={text}
            rows={4}
            readOnly={importing}
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setText(event.target.value)}
            className="field block h-24 resize-none py-2 font-mono text-xs"
          />
        </div>
        {needsAccount && (
          <div className="space-y-1.5">
            <label htmlFor={accountFieldId} className="block text-xs font-medium text-dim">
              Account ID that these keys belong to
            </label>
            <input
              id={accountFieldId}
              value={accountId}
              readOnly={importing}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) => setAccountId(event.target.value)}
              className="field font-mono text-xs"
            />
          </div>
        )}
        {importError && <ErrorNote message={importError} />}
        <div className="flex items-center justify-between gap-3">
          <p role="status" className="min-w-0 text-xs text-dim">
            {imported && describeImport(imported)}
          </p>
          <button type="submit" disabled={!canImport} className="btn btn-primary">
            {importing ? 'Adding' : 'Add to Encrypted Vault'}
          </button>
        </div>
      </form>

      {keys.length === 0 ? (
        <p className="text-xs text-dim">No {API_PROVIDER_NAMES[provider]} keys yet</p>
      ) : (
        <div>
          <div className="flex h-8 items-center justify-between gap-3">
            <p aria-live="polite" className="text-xs text-dim">
              {checking
                ? `${formatNumber(checking.done)} of ${formatNumber(checking.total)} checked`
                : 'A check sends one tiny request with each key'}
            </p>
            <button
              type="button"
              disabled={check !== null || keys.every(({ status }) => status === 'disabled')}
              onClick={() => void act(onVerify(provider))}
              className="btn"
            >
              <RefreshCw size={14} />
              Verify Pool
            </button>
          </div>
          {error && <ErrorNote message={error} className="mt-3" />}
          <table className="mt-3 w-full table-fixed text-left text-xs text-dim">
            <thead>
              <tr className="h-7">
                <th className="font-medium">Key</th>
                <th className="w-44 font-medium">Status</th>
                <th className="w-24 pr-3 text-right font-medium">Tokens today</th>
                <th className="w-20 pr-3 text-right font-medium">Last check</th>
                <th className="w-9">
                  <span className="sr-only">In use</span>
                </th>
                <th className="w-7">
                  <span className="sr-only">Delete</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {keys.map((entry) => (
                <KeyRow
                  key={entry.id}
                  entry={entry}
                  result={results.get(entry.id)}
                  waiting={checking !== null && !results.has(entry.id)}
                  onToggle={(enabled) => act(onToggle(entry.id, enabled))}
                  onRemove={() => act(onRemove(entry.id))}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function KeyPoolManager(props: KeyPoolManagerProps) {
  const [provider, setProvider] = useState<PoolProviderId>('nvidia');
  const panelId = useId();

  function handleTabKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = POOL_PROVIDER_IDS.at((POOL_PROVIDER_IDS.indexOf(provider) + step) % POOL_PROVIDER_IDS.length);
    if (!next) return;
    setProvider(next);
    document.getElementById(`${panelId}-${next}`)?.focus();
  }

  return (
    <section aria-label="API keys" className="card space-y-4 px-4 pt-3 pb-4 shadow-specular">
      <h3 className="flex h-7 items-center font-medium">API keys</h3>
      <div role="tablist" aria-label="Provider" onKeyDown={handleTabKey} className="flex gap-1">
        {POOL_PROVIDER_IDS.map((id) => {
          const selected = id === provider;
          const active = props.keys.filter((key) => key.provider === id && key.status === 'active').length;
          return (
            <button
              key={id}
              id={`${panelId}-${id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={panelId}
              tabIndex={selected ? 0 : -1}
              title={`${formatNumber(active)} active`}
              onClick={() => setProvider(id)}
              className={`flex h-8 items-center gap-2 rounded-lg border px-3 transition-colors ${
                selected ? 'border-line-strong bg-raised text-ink' : 'border-transparent text-dim hover:bg-hover hover:text-ink'
              }`}
            >
              {API_PROVIDER_NAMES[id]}
              <span className="pill px-1.5 text-micro leading-4">{formatNumber(active)}</span>
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={panelId} aria-labelledby={`${panelId}-${provider}`} className="space-y-4">
        <ProviderKeys
          key={provider}
          {...props}
          provider={provider}
          keys={props.keys.filter((key) => key.provider === provider)}
        />
      </div>
    </section>
  );
}
