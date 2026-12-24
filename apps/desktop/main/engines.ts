import {
  type AgentRunner,
  createClaudeRunner,
  createCommandRunner,
  createManagedRunner,
  createOllamaRunner,
  createOpenCodeRunner,
  findExecutable,
  isClaudeCommand,
  locateCommand,
  type ManagedApiProvider,
  startOllama,
} from '@fuse/agent-core';
import type { BuildEngine, EngineConfig, EnginePermissions, LocalEngineStatus } from '@fuse/shared';
import type { Store } from './db/index.ts';
import { requireText } from './text.ts';

const COMMAND_MAX_LENGTH = 500;
const MODEL_ID_MAX_LENGTH = 200;

/** With all three off, an engine may only talk. */
export const TALK_ONLY: EnginePermissions = { allowWorkspaceRW: false, allowGitWorktree: false, allowTerminal: false };

/** Keeps the known fields only, because the config is stored and later started as it is. */
export function readEngineConfig(config: EngineConfig): EngineConfig {
  switch (config?.engine) {
    case 'mcp':
      return { engine: 'mcp', command: requireText(config.command, 'The command', COMMAND_MAX_LENGTH) };
    case 'opencode':
      return { engine: 'opencode' };
    case 'local-brain':
      return { engine: 'local-brain', modelId: requireText(config.modelId, 'The model', MODEL_ID_MAX_LENGTH) };
    case 'managed-api':
      return { engine: 'managed-api' };
    default:
      throw new Error('That engine does not exist.');
  }
}

/** Looks for the engine on PATH, or for a key, and starts nothing. Rejects with a readable Error without one. */
export async function requireInstalled(config: EngineConfig, store: Pick<Store, 'hasActiveKey'>): Promise<void> {
  if (config.engine === 'managed-api' && !store.hasActiveKey()) {
    throw new Error('Fuse Managed API has no active key. Add one in Settings.');
  }
  if (config.engine === 'mcp') await locateCommand(config.command);
  if (config.engine === 'opencode' && !(await findExecutable('opencode'))) {
    throw new Error('OpenCode is not on PATH. Install it, then check again.');
  }
  if (config.engine === 'local-brain' && !(await findExecutable('ollama'))) {
    throw new Error('Ollama is not installed. Get it from https://ollama.com.');
  }
}

/** The one place that decides whether an engine may work on files. Every build, check, and git command asks here. */
export function requireBuildEngine(engine: BuildEngine | null): BuildEngine {
  if (!engine) throw new Error('Choose a build engine and allow it first.');
  const { allowWorkspaceRW, allowGitWorktree, allowTerminal } = engine.grant;
  if (!allowWorkspaceRW || !allowGitWorktree || !allowTerminal) {
    throw new Error('A build needs all three permissions.');
  }
  return engine;
}

/** Turns an approved engine into a runner. Only call it with a config from an approval on record. */
export async function createEngineRunner(
  config: EngineConfig,
  localStatus: () => Promise<LocalEngineStatus>,
  managedApi: Pick<ManagedApiProvider, 'complete'>,
): Promise<AgentRunner> {
  switch (config.engine) {
    case 'mcp':
      return isClaudeCommand(config.command) ? createClaudeRunner() : createCommandRunner(config.command);
    case 'opencode':
      return createOpenCodeRunner();
    case 'local-brain':
      return createLocalRunner(config.modelId, localStatus);
    case 'managed-api':
      return createManagedRunner(managedApi);
  }
}

const DEFAULT_CONTEXT_TOKENS = 8192;

/** The user approved Ollama with this model, so Fuse starts Ollama when it is not running. */
async function createLocalRunner(modelId: string, localStatus: () => Promise<LocalEngineStatus>): Promise<AgentRunner> {
  await startOllama();
  const { engine, availableModels, buildModel } = await localStatus();
  const downloaded = engine === 'ollama' ? availableModels.find(({ id }) => id === modelId) : undefined;
  // Free memory changes between the approval and the run, so another model may suit the PC best by now.
  const suits = buildModel.modelId === modelId;
  return createOllamaRunner({
    modelId,
    modelSizeBytes: downloaded?.sizeBytes ?? (suits ? buildModel.sizeBytes : null),
    contextTokens: suits ? buildModel.contextTokens : DEFAULT_CONTEXT_TOKENS,
  });
}
