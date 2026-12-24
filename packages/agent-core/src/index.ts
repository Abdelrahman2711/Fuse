export { listAgents } from './agents.ts';
export { listProjectFiles, readGitBranch } from './git.ts';
export {
  type WorktreeRecord,
  createWorktree,
  describeWorktree,
  getDiff,
  hasUncommittedChanges,
  mergeWorktree,
  removeWorktree,
  snapshotWorktree,
  worktreeDirectory,
} from './git/worktree-manager.ts';
export { buildIntakePrompt, parseIntakeQuestions, STANDARD_INTAKE_QUESTIONS } from './intake.ts';
export { scanHardware } from './local-brain/hardware.ts';
export { getLocalEngineStatus } from './local-brain/status.ts';
export { buildPrompt } from './prompts.ts';
export { createClaudeRunner } from './runners/claude-runner.ts';
export { createOllamaRunner, startOllama, stopOllama } from './runners/ollama-runner.ts';
export type { AgentRunner, RunRequest, RunResult } from './runners/types.ts';
export { getTelemetrySnapshot } from './telemetry.ts';
export { findChecks, runChecks } from './verify.ts';
