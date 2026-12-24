import type { AgentNode, ApiKeyEntry, BuildEngineType, EngineConfig, LocalEngineStatus } from '@fuse/shared';

export interface LocalBrainFit {
  /** For example "qwen3.5:4b" */
  modelId: string;
  modelSizeBytes: number | null;
  contextTokens: number | null;
  /** Model, context, and the 3 GB safety buffer together */
  requiredBytes: number;
  freeBytes: number;
  /** One line that says why this model suits the PC */
  reason: string;
  fits: boolean;
  /** True when the model is already downloaded in Ollama */
  modelReady: boolean;
}

export interface MentorEngineOption {
  engine: BuildEngineType;
  /** For example "Claude Code" */
  name: string;
  /** Why it cannot be linked now, for example "Not installed", or null when it can */
  blocker: string | null;
  /** What linking does, one line, shown before the user allows it */
  consent: string;
}

export const ENGINE_NAMES: Record<BuildEngineType, string> = {
  mcp: 'Command-line agent',
  opencode: 'OpenCode',
  'local-brain': 'Local Brain',
  'managed-api': 'Fuse Managed API',
};

/** The program behind a config: "Claude Code", "codex", or "OpenCode". */
export function engineName(config: EngineConfig): string {
  if (config.engine !== 'mcp') return ENGINE_NAMES[config.engine];
  const [, quoted, plain] = /^\s*(?:"([^"]+)"|(\S+))/.exec(config.command) ?? [];
  const program = (quoted ?? plain ?? '').split(/[\\/]/).at(-1)?.replace(/\.(exe|cmd|bat)$/i, '');
  if (!program) return ENGINE_NAMES.mcp;
  return program.toLowerCase() === 'claude' ? 'Claude Code' : program;
}

/** The local model for a build, for the engine gate. */
export function localBrainFit(status: LocalEngineStatus): LocalBrainFit {
  const { modelId, sizeBytes, contextTokens, requiredBytes, freeBytes, installed } = status.buildModel;
  const fits = requiredBytes <= freeBytes;
  return {
    modelId,
    modelSizeBytes: sizeBytes,
    contextTokens,
    requiredBytes,
    freeBytes,
    reason: fits ? 'The largest model that fits in the RAM that is free now' : 'The smallest model Fuse can build with',
    fits,
    modelReady: installed,
  };
}

function localBrainBlocker(status: LocalEngineStatus): string | null {
  if (!status.runtimes.ollama.installed) return 'Ollama is not installed';
  const { fits, modelId, modelReady } = localBrainFit(status);
  if (!modelReady) return `${modelId} is not downloaded`;
  return fits ? null : 'Not enough free RAM';
}

function managedApiBlocker(keys: ApiKeyEntry[] | null): string | null {
  if (keys === null) return 'Not checked yet';
  return keys.some(({ status }) => status === 'active') ? null : 'No active key. Add one in Settings';
}

/** What can write the mentor's side. Each one starts only after the user allows it. */
export function listMentorEngines(
  agents: AgentNode[],
  status: LocalEngineStatus | null,
  keys: ApiKeyEntry[] | null,
): (MentorEngineOption & { config: EngineConfig })[] {
  const cliBlocker = (id: string) => {
    const agent = agents.find((known) => known.id === id);
    if (!agent) return 'Not checked yet';
    return agent.status === 'offline' ? 'Not installed' : null;
  };
  const modelId = status?.buildModel.modelId ?? '';
  return [
    {
      engine: 'mcp',
      config: { engine: 'mcp', command: 'claude' },
      name: 'Claude Code',
      blocker: cliBlocker('claude'),
      consent: 'Runs Claude Code for each reply and sends it this conversation. It gets no project files and no tools',
    },
    {
      engine: 'opencode',
      config: { engine: 'opencode' },
      name: 'OpenCode',
      blocker: cliBlocker('opencode'),
      consent: 'Runs OpenCode for each reply and sends it this conversation. It gets no project files and no tools',
    },
    {
      engine: 'local-brain',
      config: { engine: 'local-brain', modelId },
      name: 'Local Brain',
      blocker: status ? localBrainBlocker(status) : 'Not checked yet',
      consent: `Starts Ollama and runs ${modelId} for each reply. The conversation stays on this PC`,
    },
    {
      engine: 'managed-api',
      config: { engine: 'managed-api' },
      name: ENGINE_NAMES['managed-api'],
      blocker: managedApiBlocker(keys),
      consent:
        'Sends this conversation to the providers in your key pool for each reply. They get no project files and no tools',
    },
  ];
}
