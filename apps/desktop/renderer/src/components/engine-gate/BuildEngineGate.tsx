import {
  POOL_PROVIDER_IDS,
  API_PROVIDER_NAMES,
  type ApiKeyEntry,
  type BuildEngineType,
  type EngineConfig,
  type EnginePermissions,
  type HardwareProfile,
  type LocalRuntime,
  type OpenCodeStatus,
} from '@fuse/shared';
import { Check, ChevronDown, FileText, RefreshCw } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import type { LocalBrainFit } from '../../lib/engines.ts';
import {
  formatBytes,
  formatContextTokens,
  shortCpuName,
  shortGpuName,
} from '../../lib/format.ts';
import { ErrorNote } from '../ErrorNote.tsx';
import { SETTINGS_DRAWER_ID } from '../SettingsDrawer.tsx';
import { StatusDot } from '../StatusDot.tsx';
import { CommandWell } from './CommandWell.tsx';
import { PermissionChecks } from './PermissionChecks.tsx';

export interface BuildEngineGateProps {
  /** The mission's title */
  title: string;
  /** Prefills the command, for example "claude" when Claude Code is on PATH, or "" */
  suggestedCommand: string;
  /** Null until it was checked */
  openCode: OpenCodeStatus | null;
  checkingOpenCode: boolean;
  onCheckOpenCode: () => void;
  /** Null while the PC is scanned */
  hardware: HardwareProfile | null;
  /** Null while it is scanned */
  ollama: LocalRuntime | null;
  /** Null when no model fits this PC, or while it is scanned */
  localBrain: LocalBrainFit | null;
  /** The key pool, or null until it was read */
  apiKeys: ApiKeyEntry[] | null;
  /** Goes back to read the locked spec */
  onViewSpec: () => void;
  onGrant: (config: EngineConfig, permissions: EnginePermissions) => void;
  /** The engine that is being approved now, or null */
  granting: BuildEngineType | null;
  error: string | null;
}

const EMPTY_PERMISSIONS: EnginePermissions = {
  allowWorkspaceRW: false,
  allowGitWorktree: false,
  allowTerminal: false,
};

/** For the two engines that ask for all three in one sentence. */
const ALL_PERMISSIONS: EnginePermissions = {
  allowWorkspaceRW: true,
  allowGitWorktree: true,
  allowTerminal: true,
};

const listNames = new Intl.ListFormat('en-US');

function allGranted(permissions: EnginePermissions): boolean {
  return permissions.allowWorkspaceRW && permissions.allowGitWorktree && permissions.allowTerminal;
}

function hardwareSummary(hardware: HardwareProfile): string {
  const parts: string[] = [];
  const cpu = shortCpuName(hardware.cpu.model);
  if (cpu) parts.push(cpu);
  if (hardware.ram.totalBytes > 0) {
    parts.push(`${Math.round(hardware.ram.totalBytes / 1024 ** 3)} GB RAM`);
  }
  for (const gpu of hardware.gpus) {
    const name = shortGpuName(gpu.name);
    if (name) parts.push(name);
  }
  return parts.join(' · ');
}

function EngineCardHeader({
  name,
  description,
  status,
  dotState,
  expanded,
  panelId,
  disabled,
  onToggle,
}: {
  name: string;
  description: string;
  status: string;
  dotState?: 'on' | 'off';
  expanded: boolean;
  panelId: string;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-expanded={expanded}
      aria-controls={panelId}
      onClick={onToggle}
      className="flex w-full items-center justify-between gap-4 rounded-xl px-4 py-3.5 text-left transition-colors hover:bg-hover disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent"
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-sm font-medium break-words text-ink">{name}</p>
        <p className="text-xs break-words text-dim">{description}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2 text-xs text-dim">
        <span className="flex items-center gap-1 whitespace-nowrap">
          {dotState && <StatusDot state={dotState} />}
          {status}
        </span>
        <ChevronDown
          size={14}
          className={`shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
        />
      </div>
    </button>
  );
}

/** One sentence that stands for all three permissions. */
function ConfirmCheck({
  checked,
  disabled,
  onChange,
  children,
}: {
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label
      className={`option items-start ${disabled ? 'cursor-default opacity-45 hover:border-line hover:text-dim' : ''}`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="sr-only"
      />
      <span aria-hidden="true" className="option-mark mt-0.5 rounded">
        {checked && <Check size={12} strokeWidth={2.5} />}
      </span>
      <span className="min-w-0 flex-1 text-sm text-ink">{children}</span>
    </label>
  );
}

export function BuildEngineGate({
  title,
  suggestedCommand,
  openCode,
  checkingOpenCode,
  onCheckOpenCode,
  hardware,
  ollama,
  localBrain,
  apiKeys,
  onViewSpec,
  onGrant,
  granting,
  error,
}: BuildEngineGateProps): ReactNode {
  const [openEngine, setOpenEngine] = useState<BuildEngineType | null>(null);
  const [command, setCommand] = useState(suggestedCommand);
  const [commandTouched, setCommandTouched] = useState(false);
  const [mcpPermissions, setMcpPermissions] = useState<EnginePermissions>(EMPTY_PERMISSIONS);
  const [openCodePermissions, setOpenCodePermissions] =
    useState<EnginePermissions>(EMPTY_PERMISSIONS);
  const [localBrainConfirmed, setLocalBrainConfirmed] = useState(false);
  const [managedConfirmed, setManagedConfirmed] = useState(false);

  const mcpPanelId = useId();
  const mcpCommandId = useId();
  const openCodePanelId = useId();
  const localBrainPanelId = useId();
  const managedPanelId = useId();

  const isGranting = granting !== null;
  const effectiveCommand = commandTouched ? command : suggestedCommand;
  const trimmedCommand = effectiveCommand.trim();

  function toggleCard(engine: BuildEngineType) {
    if (isGranting) return;
    setOpenEngine((current) => (current === engine ? null : engine));
  }

  const mcpStatus = suggestedCommand.trim() ? 'Detected' : 'Manual setup';

  const openCodeStatus = checkingOpenCode
    ? 'Checking'
    : openCode === null
      ? 'Not checked'
      : openCode.installed
        ? 'Installed'
        : 'Not installed';
  const openCodeDot: 'on' | 'off' | undefined =
    openCode === null || checkingOpenCode ? undefined : openCode.installed ? 'on' : 'off';

  const scanningLocal = hardware === null || ollama === null;
  const localBrainStatus = scanningLocal
    ? 'Scanning'
    : !ollama.installed
      ? 'Ollama not installed'
      : localBrain === null
        ? 'No model fits'
        : !localBrain.fits
          ? 'Not enough RAM'
          : !localBrain.modelReady
            ? 'Model missing'
            : 'Ready';
  const localBrainDot: 'on' | 'off' | undefined = scanningLocal
    ? undefined
    : ollama.installed && localBrain !== null && localBrain.fits && localBrain.modelReady
      ? 'on'
      : 'off';

  const canGrantMcp = !isGranting && trimmedCommand !== '' && allGranted(mcpPermissions);
  const canGrantOpenCode =
    !isGranting && openCode?.installed === true && allGranted(openCodePermissions);
  const canGrantLocalBrain =
    !isGranting &&
    ollama?.installed === true &&
    localBrain !== null &&
    localBrain.fits &&
    localBrain.modelReady &&
    localBrainConfirmed;

  const activeKeys = (apiKeys ?? []).filter(({ status }) => status === 'active');
  const managedReady = activeKeys.length > 0;
  const managedStatus =
    apiKeys === null
      ? 'Checking'
      : managedReady
        ? `${activeKeys.length} active ${activeKeys.length === 1 ? 'key' : 'keys'}`
        : 'No active key';
  const managedProviders = listNames.format(
    POOL_PROVIDER_IDS.filter((id) => activeKeys.some(({ provider }) => provider === id)).map(
      (id) => API_PROVIDER_NAMES[id],
    ),
  );

  const localHardwareLine = hardware !== null ? hardwareSummary(hardware) : '';
  const modelDetails = localBrain
    ? [
        localBrain.modelId,
        localBrain.modelSizeBytes !== null ? formatBytes(localBrain.modelSizeBytes) : null,
        localBrain.contextTokens !== null ? formatContextTokens(localBrain.contextTokens) : null,
      ].filter((part): part is string => part !== null)
    : [];

  return (
    <div className="zone-scroll h-full min-h-0 px-4">
      <div className="mx-auto w-full max-w-[780px] py-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            {title.trim() !== '' && (
              <p className="truncate text-xs text-dim" title={title}>
                {title}
              </p>
            )}
            <h1 className="text-title font-bold text-ink">Choose who builds it</h1>
            <p className="text-sm text-dim">Nothing runs until you allow it</p>
          </div>
          <button
            type="button"
            disabled={isGranting}
            onClick={onViewSpec}
            className="btn h-8 shrink-0 gap-1.5 text-xs"
          >
            <FileText size={14} />
            View Spec
          </button>
        </div>

        {error && openEngine === null && <ErrorNote message={error} className="mt-5" />}

        <div className="mt-6 space-y-3">
          {/* Card 1: MCP / Local Agent */}
          <section className="card shadow-specular">
            <EngineCardHeader
              name="Connect Your MCP / Local Agent"
              description="Use your own command-line coding agent"
              status={mcpStatus}
              expanded={openEngine === 'mcp'}
              panelId={mcpPanelId}
              disabled={isGranting}
              onToggle={() => toggleCard('mcp')}
            />
            {openEngine === 'mcp' && (
              <div id={mcpPanelId} className="space-y-4 px-4 pt-1 pb-4">
                <div className="space-y-1.5">
                  <label htmlFor={mcpCommandId} className="block text-xs font-medium text-dim">
                    Agent command
                  </label>
                  <input
                    id={mcpCommandId}
                    type="text"
                    value={effectiveCommand}
                    disabled={isGranting}
                    onChange={(event) => {
                      setCommandTouched(true);
                      setCommand(event.target.value);
                    }}
                    placeholder="claude"
                    className="field font-mono text-xs"
                  />
                  <p className="text-xs text-dim">
                    A command-line agent that reads its instructions from standard input, such as{' '}
                    <code className="rounded-sm bg-well px-1 py-0.5 font-mono text-xs text-ink">
                      claude
                    </code>
                  </p>
                </div>

                <PermissionChecks
                  permissions={mcpPermissions}
                  disabled={isGranting}
                  onChange={setMcpPermissions}
                />

                {error && <ErrorNote message={error} />}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!canGrantMcp}
                    onClick={() =>
                      onGrant({ engine: 'mcp', command: trimmedCommand }, mcpPermissions)
                    }
                    className="btn btn-primary"
                  >
                    {granting === 'mcp' ? 'Connecting' : 'Grant Permission & Connect'}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Card 2: Guided OpenCode Setup */}
          <section className="card shadow-specular">
            <EngineCardHeader
              name="Guided OpenCode Setup"
              description="Run the OpenCode CLI in this workspace"
              status={openCodeStatus}
              dotState={openCodeDot}
              expanded={openEngine === 'opencode'}
              panelId={openCodePanelId}
              disabled={isGranting}
              onToggle={() => toggleCard('opencode')}
            />
            {openEngine === 'opencode' && (
              <div id={openCodePanelId} className="space-y-4 px-4 pt-1 pb-4">
                {openCode === null ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-dim">
                      {checkingOpenCode
                        ? 'Checking PATH for OpenCode'
                        : 'Check whether OpenCode is installed on this PC'}
                    </p>
                    <button
                      type="button"
                      disabled={checkingOpenCode || isGranting}
                      onClick={onCheckOpenCode}
                      className="btn h-8 gap-1.5 text-xs"
                    >
                      <RefreshCw size={14} />
                      {checkingOpenCode ? 'Checking' : 'Check OpenCode'}
                    </button>
                  </div>
                ) : !openCode.installed ? (
                  <div className="space-y-3">
                    <p className="text-xs text-dim">
                      OpenCode was not found on PATH. Complete these steps, then re-check
                    </p>
                    <ol className="space-y-3">
                      <li className="space-y-1.5">
                        <p className="text-xs font-medium text-ink">1. Install OpenCode 2</p>
                        <CommandWell command="npm install -g @opencode/cli" disabled={isGranting} />
                      </li>
                      <li className="space-y-1.5">
                        <p className="text-xs font-medium text-ink">2. Sign in to a provider</p>
                        <CommandWell command="opencode auth login" disabled={isGranting} />
                      </li>
                      <li className="space-y-1.5">
                        <p className="text-xs font-medium text-ink">3. Re-check installation</p>
                        <button
                          type="button"
                          disabled={checkingOpenCode || isGranting}
                          onClick={onCheckOpenCode}
                          className="btn h-8 gap-1.5 text-xs"
                        >
                          <RefreshCw size={14} />
                          {checkingOpenCode ? 'Checking' : 'Re-check'}
                        </button>
                      </li>
                    </ol>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-xs text-dim">Detected executable. Fuse needs OpenCode 2</p>
                        {openCode.path !== null && (
                          <p
                            className="overflow-x-auto rounded-lg border border-line bg-well px-3 py-2 font-mono text-xs break-all text-ink"
                            title={openCode.path}
                          >
                            {openCode.path}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={checkingOpenCode || isGranting}
                        onClick={onCheckOpenCode}
                        className="btn h-8 shrink-0 gap-1.5 self-end text-xs"
                      >
                        <RefreshCw size={14} />
                        {checkingOpenCode ? 'Checking' : 'Re-check'}
                      </button>
                    </div>

                    <PermissionChecks
                      permissions={openCodePermissions}
                      disabled={isGranting}
                      onChange={setOpenCodePermissions}
                    />

                    {error && <ErrorNote message={error} />}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={!canGrantOpenCode}
                        onClick={() => onGrant({ engine: 'opencode' }, openCodePermissions)}
                        className="btn btn-primary"
                      >
                        {granting === 'opencode' ? 'Connecting' : 'Grant Permission & Connect'}
                      </button>
                    </div>
                  </>
                )}
                {error && openCode?.installed !== true && <ErrorNote message={error} />}
              </div>
            )}
          </section>

          {/* Card 3: Local Brain */}
          <section className="card shadow-specular">
            <EngineCardHeader
              name="Local Open-Source Model (Local Brain)"
              description="Run a local model on this PC with Ollama"
              status={localBrainStatus}
              dotState={localBrainDot}
              expanded={openEngine === 'local-brain'}
              panelId={localBrainPanelId}
              disabled={isGranting}
              onToggle={() => toggleCard('local-brain')}
            />
            {openEngine === 'local-brain' && (
              <div id={localBrainPanelId} className="space-y-4 px-4 pt-1 pb-4">
                {localHardwareLine !== '' && (
                  <p className="font-mono text-xs break-words text-dim">
                    {localHardwareLine}
                  </p>
                )}

                {scanningLocal ? (
                  <p role="status" className="text-xs text-dim">
                    Scanning hardware and Ollama
                  </p>
                ) : localBrain === null ? (
                  <p className="text-xs text-dim">
                    No local model fits safely within this PC&apos;s available memory
                  </p>
                ) : (
                  <>
                    <div className="space-y-2 rounded-lg border border-line bg-well p-3">
                      <p className="font-mono text-xs break-words text-ink">
                        {modelDetails.join(' · ')}
                      </p>
                      <p className="text-xs break-words text-dim">{localBrain.reason}</p>
                      <dl className="space-y-1 pt-1 text-xs">
                        <div className="flex items-baseline justify-between gap-4">
                          <dt className="text-dim">Free RAM</dt>
                          <dd className="font-mono text-ink tabular-nums">
                            {formatBytes(localBrain.freeBytes)}
                          </dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-4">
                          <dt className="text-dim">Needed (includes 3 GB safety buffer)</dt>
                          <dd className="font-mono text-ink tabular-nums">
                            {formatBytes(localBrain.requiredBytes)}
                          </dd>
                        </div>
                      </dl>
                      {!localBrain.fits && (
                        <p className="pt-1 text-xs text-ink">
                          Not enough free RAM.{' '}
                          <span className="font-mono tabular-nums">
                            {formatBytes(Math.max(0, localBrain.requiredBytes - localBrain.freeBytes))}
                          </span>{' '}
                          more needed
                        </p>
                      )}
                    </div>

                    {(!ollama.installed || !localBrain.modelReady) && (
                      <div className="space-y-1.5">
                        <p className="text-xs text-dim">
                          {!ollama.installed
                            ? 'Ollama is not installed on this PC. Install Ollama, then pull the model'
                            : 'This model is not downloaded in Ollama yet'}
                        </p>
                        <CommandWell
                          command={`ollama pull ${localBrain.modelId}`}
                          disabled={isGranting}
                        />
                      </div>
                    )}

                    <ConfirmCheck
                      checked={localBrainConfirmed}
                      disabled={isGranting}
                      onChange={setLocalBrainConfirmed}
                    >
                      Allow Ollama to run this model and write files in this workspace, in its own
                      git worktree, and run the project&apos;s checks
                    </ConfirmCheck>

                    {error && <ErrorNote message={error} />}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={!canGrantLocalBrain}
                        onClick={() =>
                          onGrant({ engine: 'local-brain', modelId: localBrain.modelId }, ALL_PERMISSIONS)
                        }
                        className="btn btn-primary"
                      >
                        {granting === 'local-brain' ? 'Connecting' : 'Use Local Brain'}
                      </button>
                    </div>
                  </>
                )}
                {error && (scanningLocal || localBrain === null) && <ErrorNote message={error} />}
              </div>
            )}
          </section>

          {/* Card 4: Fuse Managed API */}
          <section className="card shadow-specular">
            <EngineCardHeader
              name="Fuse Managed API (Tokens)"
              description="Build through your own pool of API keys, with the tokens counted per mission"
              status={managedStatus}
              dotState={apiKeys === null ? undefined : managedReady ? 'on' : 'off'}
              expanded={openEngine === 'managed-api'}
              panelId={managedPanelId}
              disabled={isGranting}
              onToggle={() => toggleCard('managed-api')}
            />
            {openEngine === 'managed-api' && (
              <div id={managedPanelId} className="space-y-4 px-4 pt-1 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="min-w-0 flex-1 text-xs text-dim">
                    {managedReady
                      ? 'When a key reaches its limit, Fuse goes on with the next key, then with the next provider'
                      : 'Add a key of NVIDIA NIM, Groq, Mistral, or Cloudflare to use this engine'}
                  </p>
                  <button type="button" popoverTarget={SETTINGS_DRAWER_ID} className="btn h-8 text-xs">
                    {managedReady ? 'Manage keys' : 'Add a key'}
                  </button>
                </div>
                {managedReady && (
                  <ConfirmCheck checked={managedConfirmed} disabled={isGranting} onChange={setManagedConfirmed}>
                    Allow Fuse to send the spec, your orders, and this project&apos;s files to {managedProviders}, write
                    the files they answer with in a git worktree of its own, and run the project&apos;s checks
                    <span className="mt-0.5 block text-xs text-dim">
                      Files that hold secrets, such as .env, are never sent. A provider you add a key for later gets the
                      same files
                    </span>
                  </ConfirmCheck>
                )}
                {error && <ErrorNote message={error} />}
                {managedReady && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={isGranting || !managedConfirmed}
                      onClick={() => onGrant({ engine: 'managed-api' }, ALL_PERMISSIONS)}
                      className="btn btn-primary"
                    >
                      {granting === 'managed-api' ? 'Connecting' : 'Use Fuse Managed API'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
