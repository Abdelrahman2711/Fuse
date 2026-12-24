import {
  type ApiProviderId,
  type ImportKeysInput,
  type ImportKeysResult,
  type KeyHealthCheckResult,
  API_PROVIDER_IDS,
  API_PROVIDER_NAMES,
  type ApiKeyEntry,
  type ApiKeyStatus,
} from '@fuse/shared';
import { RefreshCw, X } from 'lucide-react';
import { type ReactElement, useEffect, useRef, useState } from 'react';
import { formatClockTime, formatDuration, formatNumber } from '../../lib/format.ts';
import { ErrorNote } from '../ErrorNote.tsx';
import { StatusDot, type DotState } from '../StatusDot.tsx';

export interface KeyPoolManagerProps {
  /** Every key in the vault, oldest first. */
  keys: ApiKeyEntry[];
  /** The check that runs now, or null. */
  check: { provider: ApiProviderId; done: number; total: number } | null;
  /** The latest check result of each key, by key id. */
  results: ReadonlyMap<string, KeyHealthCheckResult>;
  /** All four reject with a readable Error. */
  onImport(input: ImportKeysInput): Promise<ImportKeysResult>;
  onVerify(provider: ApiProviderId): Promise<void>;
  onToggle(keyId: string, enabled: boolean): Promise<void>;
  onRemove(keyId: string): Promise<void>;
}

export function KeyPoolManager({
  keys,
  check,
  results,
  onImport,
  onVerify,
  onToggle,
  onRemove,
}: KeyPoolManagerProps): ReactElement {
  const [activeProvider, setActiveProvider] = useState<ApiProviderId>(API_PROVIDER_IDS[0]);
  const [importText, setImportText] = useState('');
  const [accountId, setAccountId] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportKeysResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [toggling, setToggling] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState<string | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);

  const tabRefs = {
    nvidia: useRef<HTMLButtonElement>(null),
    groq: useRef<HTMLButtonElement>(null),
    mistral: useRef<HTMLButtonElement>(null),
    cloudflare: useRef<HTMLButtonElement>(null),
  };

  useEffect(() => {
    setImportText('');
    setAccountId('');
    setImportResult(null);
    setImportError(null);
  }, [activeProvider]);

  const providerKeys = keys.filter((key) => key.provider === activeProvider);
  const lines = importText.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
  const accountMissing = activeProvider === 'cloudflare' && accountId.trim() === '';
  const isVerifying = check !== null && check.provider === activeProvider;
  const checkableKeys = providerKeys.filter((key) => key.status !== 'disabled').length;
  const canVerify = checkableKeys > 0 && !isVerifying;

  function activeCount(provider: ApiProviderId): number {
    return keys.filter((key) => key.provider === provider && key.status === 'active').length;
  }

  function adjacentProvider(provider: ApiProviderId, direction: number): ApiProviderId | undefined {
    const index = API_PROVIDER_IDS.indexOf(provider);
    const next = (index + direction + API_PROVIDER_IDS.length) % API_PROVIDER_IDS.length;
    return API_PROVIDER_IDS.find((_, position) => position === next);
  }

  function selectProvider(next: ApiProviderId): void {
    tabRefs[next].current?.focus({ preventScroll: true });
    setActiveProvider(next);
  }

  function keyStatusText(status: ApiKeyStatus): string {
    switch (status) {
      case 'active':
        return 'Active';
      case 'cooldown':
        return 'Cooldown';
      case 'exhausted':
        return 'Quota / 402';
      case 'invalid':
        return 'Invalid';
      case 'disabled':
        return 'Disabled';
    }
  }

  function keyDotState(key: ApiKeyEntry): DotState {
    if (isVerifying && !results.has(key.id)) return 'active';
    return key.status === 'active' ? 'on' : 'off';
  }

  function tabClasses(active: boolean): string {
    return active
      ? 'flex items-center gap-2 rounded-lg border border-line-strong bg-raised px-3 py-1 text-xs text-ink transition-colors'
      : 'flex items-center gap-2 rounded-lg border border-transparent px-3 py-1 text-xs text-dim transition-colors hover:bg-hover hover:border-line-strong hover:text-ink';
  }

  function Tab({ provider, count }: { provider: ApiProviderId; count: number }): ReactElement {
    const active = activeProvider === provider;
    return (
      <button
        role="tab"
        aria-selected={active}
        aria-controls={`key-pool-tabpanel-${provider}`}
        id={`key-pool-tab-${provider}`}
        tabIndex={active ? 0 : -1}
        ref={tabRefs[provider]}
        onClick={() => selectProvider(provider)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          const next = adjacentProvider(provider, event.key === 'ArrowLeft' ? -1 : 1);
          if (next === undefined) return;
          selectProvider(next);
        }}
        className={tabClasses(active)}
      >
        {API_PROVIDER_NAMES[provider]}
        <span className="pill shrink-0 px-2">{formatNumber(count)}</span>
      </button>
    );
  }

  function importSummary(result: ImportKeysResult): string {
    const parts: string[] = [];
    if (result.added > 0) parts.push(`${formatNumber(result.added)} added`);
    if (result.duplicates > 0) parts.push(`${formatNumber(result.duplicates)} already in the vault`);
    if (result.rejected > 0) parts.push(`${formatNumber(result.rejected)} not a key`);
    return parts.join(', ') || 'No keys added';
  }

  async function handleImport(): Promise<void> {
    if (lines.length === 0 || accountMissing) return;
    setImporting(true);
    setImportError(null);
    try {
      const result = await onImport({
        provider: activeProvider,
        rawKeys: lines,
        accountId: activeProvider === 'cloudflare' ? accountId.trim() : null,
      });
      setImportText('');
      setAccountId('');
      setImportResult(result);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'Unexpected error.');
    } finally {
      setImporting(false);
    }
  }

  async function handleVerify(): Promise<void> {
    setOperationError(null);
    try {
      await onVerify(activeProvider);
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : 'Unexpected error.');
    }
  }

  async function handleToggle(key: ApiKeyEntry): Promise<void> {
    setToggling((previous) => new Set([...previous, key.id]));
    try {
      await onToggle(key.id, key.status === 'disabled');
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : 'Unexpected error.');
    } finally {
      setToggling((previous) => {
        const next = new Set(previous);
        next.delete(key.id);
        return next;
      });
    }
  }

  async function handleRemove(keyId: string): Promise<void> {
    setDeleting(null);
    try {
      await onRemove(keyId);
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : 'Unexpected error.');
    }
  }

  function importSection(): ReactElement {
    return (
      <div className="space-y-3">
        <div className="space-y-1">
          <label htmlFor="key-pool-import" className="block text-xs font-medium text-dim">
            API keys
          </label>
          <textarea
            id="key-pool-import"
            value={importText}
            onChange={(event) => setImportText(event.target.value)}
            spellCheck={false}
            autoComplete="off"
            rows={4}
            disabled={importing}
            placeholder="One key per line"
            className="w-full rounded-lg border border-line bg-well px-3 py-2 font-mono text-xs text-ink placeholder:text-dim transition-colors hover:border-line-strong"
          />
          {activeProvider === 'cloudflare' && (
            <div className="space-y-1">
              <label htmlFor="key-pool-account" className="block text-xs font-medium text-dim">
                Account ID
              </label>
              <input
                id="key-pool-account"
                type="text"
                value={accountId}
                onChange={(event) => setAccountId(event.target.value)}
                disabled={importing}
                className="field"
              />
            </div>
          )}
        </div>
        <button
          type="button"
          disabled={lines.length === 0 || accountMissing || importing}
          onClick={handleImport}
          className="btn btn-primary"
        >
          Add to Encrypted Vault
        </button>
        {importResult !== null && <p className="text-xs text-dim">{importSummary(importResult)}</p>}
        {importError !== null && <ErrorNote message={importError} onRetry={handleImport} />}
      </div>
    );
  }

  function verifyRow(): ReactElement {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          disabled={!canVerify}
          onClick={handleVerify}
          className="btn"
        >
          <RefreshCw size={14} strokeWidth={1.5} />
          Verify Pool
        </button>
        {isVerifying && (
          <span aria-live="polite" className="text-xs text-dim tabular-nums">
            {formatNumber(check.done)} of {formatNumber(check.total)} checked
          </span>
        )}
      </div>
    );
  }

  function keyRow(key: ApiKeyEntry): ReactElement {
    const enabled = key.status !== 'disabled';
    const keyResult = results.has(key.id) ? results.get(key.id) : undefined;
    const latencyText =
      keyResult !== undefined
        ? keyResult.ok
          ? formatDuration(keyResult.latencyMs)
          : keyResult.error ?? ''
        : '';

    if (deleting === key.id) {
      return (
        <div className="flex min-w-0 items-baseline justify-between gap-2 py-1">
          <span className="text-xs text-dim">Delete?</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDeleting(null)}
              autoFocus
              className="rounded-lg border border-line px-2.5 py-1 text-xs text-dim transition-colors hover:bg-hover hover:text-ink"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleRemove(key.id)}
              className="rounded-lg border border-line px-2.5 py-1 text-xs text-dim transition-colors hover:bg-hover hover:text-ink"
            >
              Confirm
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="flex min-w-0 items-baseline gap-2 py-1">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-ink truncate" title={key.label}>
            {key.label}
          </div>
        </div>
        <span
          className="shrink-0 min-w-0 w-[140px] font-mono text-xs text-ink tabular-nums truncate"
          title={key.maskedKey}
        >
          {key.maskedKey}
        </span>
        <div className="shrink-0 flex items-center gap-1.5 text-xs">
          <StatusDot state={keyDotState(key)} />
          <span className="text-ink">{keyStatusText(key.status)}</span>
          {key.status === 'cooldown' && key.cooldownUntil !== null && (
            <span className="text-dim">ends {formatClockTime(key.cooldownUntil)}</span>
          )}
        </div>
        <span className="shrink-0 w-[56px] text-right font-mono text-xs text-dim tabular-nums">
          {formatNumber(key.tokensUsedToday)}
        </span>
        <span
          className="shrink-0 min-w-0 w-[80px] font-mono text-xs text-dim tabular-nums truncate"
          title={latencyText ?? undefined}
        >
          {latencyText}
        </span>
        <div className="shrink-0 w-[48px] flex items-center justify-center">
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label={key.label}
            disabled={toggling.has(key.id)}
            onClick={() => handleToggle(key)}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-line px-2 text-xs transition-colors hover:bg-hover disabled:opacity-45 disabled:cursor-default"
          >
            {enabled ? 'On' : 'Off'}
          </button>
        </div>
        <div className="shrink-0 w-[32px] flex items-center justify-center">
          <button
            type="button"
            onClick={() => setDeleting(key.id)}
            className="icon-btn"
          >
            <X size={14} strokeWidth={1.5} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <section className="card shadow-specular w-full max-w-[780px] p-4">
      <div role="tablist" aria-label="Key provider" className="flex gap-2 overflow-x-auto">
        {API_PROVIDER_IDS.map((provider) => (
          <Tab key={provider} provider={provider} count={activeCount(provider)} />
        ))}
      </div>
      {API_PROVIDER_IDS.map((provider) => {
        if (activeProvider !== provider) return null;
        return (
          <div
            key={provider}
            role="tabpanel"
            aria-labelledby={`key-pool-tab-${provider}`}
            id={`key-pool-tabpanel-${provider}`}
            tabIndex={0}
            className="mt-4 space-y-4"
          >
            {importSection()}
            {providerKeys.length > 0 && verifyRow()}
            {operationError !== null && <ErrorNote message={operationError} />}
            {providerKeys.length === 0 ? (
              <p className="text-xs text-dim">
                No {API_PROVIDER_NAMES[provider]} keys yet
              </p>
            ) : (
              <div className="space-y-2">
                {providerKeys.map((key) => (
                  <div key={key.id}>{keyRow(key)}</div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
