import {
  type AgentRunner,
  createClaudeRunner,
  createOllamaRunner,
  getLocalEngineStatus,
  listAgents,
  readGitBranch,
  scanHardware,
  startOllama,
  stopOllama,
} from '@fuse/agent-core';
import {
  type AgentRunnerId,
  type FuseAuthInvokeApi,
  type FuseInvokeApi,
  type HardwareProfile,
  type IntakeAnswer,
  IPC_AUTH_CHANNELS,
  IPC_INVOKE_CHANNELS,
  IPC_RUN_EVENT_CHANNEL,
  LIFECYCLE_STAGES,
  type LocalEngineStatus,
  MISSION_MESSAGE_MAX_LENGTH,
  MISSION_TITLE_MAX_LENGTH,
  type MissionBrief,
} from '@fuse/shared';
import { BrowserWindow, dialog, ipcMain, type OpenDialogOptions } from 'electron';
import type { Store, StoredWorkspace } from './db/index.ts';
import { createExecution, type Execution, requireText } from './execution.ts';
import { createAuthHandlers } from './sign-in.ts';

const DEFAULT_CONTEXT_TOKENS = 8192;

/** Keeps the known fields only, because the brief is stored and sent to agents as it is. */
function readBrief({ idea, answers }: MissionBrief): MissionBrief {
  return {
    idea: requireText(idea, 'The idea', MISSION_MESSAGE_MAX_LENGTH),
    answers: answers.map(({ questionId, question, selected, custom }): IntakeAnswer => ({
      questionId: requireText(questionId, 'The question', MISSION_MESSAGE_MAX_LENGTH),
      question: requireText(question, 'The question', MISSION_MESSAGE_MAX_LENGTH),
      selected: selected.map((label) => requireText(label, 'The answer', MISSION_MESSAGE_MAX_LENGTH)),
      custom: custom === null ? null : requireText(custom, 'The answer', MISSION_MESSAGE_MAX_LENGTH),
    })),
  };
}

const notReady = async (): Promise<never> => {
  throw new Error('This part of Fuse is not ready yet.');
};

async function withBranch(workspace: StoredWorkspace) {
  return { ...workspace, branch: await readGitBranch(workspace.path) };
}

/** Local Brain runs on Ollama only, whatever engine suits the machine best. */
function localRunner(status: LocalEngineStatus): AgentRunner {
  const { engine, runtimes, availableModels, recommendation } = status;
  if (!runtimes.ollama.installed) throw new Error('Ollama is not installed. Get it from https://ollama.com.');
  if (!runtimes.ollama.running) throw new Error('Ollama is not running. Start it in the hardware drawer.');
  const models = engine === 'ollama' ? availableModels : [];
  const model = models.find(({ id }) => id === recommendation.modelId) ?? models[0];
  if (!model) {
    const suggestion = recommendation.runtime === 'ollama' ? recommendation.modelId : null;
    throw new Error(`Ollama has no model yet. Run "ollama pull ${suggestion ?? 'qwen3.5:4b'}" in a terminal.`);
  }
  return createOllamaRunner({
    modelId: model.id,
    modelSizeBytes: model.sizeBytes,
    contextTokens: recommendation.contextCapTokens ?? DEFAULT_CONTEXT_TOKENS,
  });
}

/** Registers one handler per method. The two maps have the same keys, which the compiler checks. */
function handleAll<Api extends object>(channels: Record<keyof Api, string>, handlers: Api): void {
  for (const method of Object.keys(channels) as (keyof Api)[]) {
    const handler = handlers[method] as (...args: unknown[]) => Promise<unknown>;
    ipcMain.handle(channels[method], (_event, ...args: unknown[]) => handler(...args));
  }
}

export function registerIpcHandlers(store: Store, showWindow: () => void): Execution {
  let scan: Promise<HardwareProfile> | null = null;
  let scanning = false;

  /** Requests that arrive during a scan share it. */
  function rescan(): Promise<HardwareProfile> {
    if (scan && scanning) return scan;
    scanning = true;
    scan = scanHardware()
      .then((profile) => {
        store.saveHardwareScan(profile);
        return profile;
      })
      .catch((error: unknown) => {
        scan = null;
        throw error;
      })
      .finally(() => {
        scanning = false;
      });
    return scan;
  }

  const engineStatus = async () => getLocalEngineStatus(await (scan ?? rescan()));

  const execution = createExecution({
    store,
    send(event) {
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send(IPC_RUN_EVENT_CHANNEL, event);
    },
    async createRunner(id: AgentRunnerId) {
      if (id === 'claude') return createClaudeRunner();
      if (id === 'local-brain') return localRunner(await engineStatus());
      throw new Error('Only Claude and Local Brain can run missions for now.');
    },
  });

  const listWorkspaces = () => Promise.all(store.listWorkspaces().map(withBranch));

  const handlers: FuseInvokeApi = {
    scanHardware: rescan,
    getLocalEngineStatus: engineStatus,
    startLocalBrain: async () => {
      await startOllama();
      return engineStatus();
    },
    stopLocalBrain: async () => {
      if (execution.missionOf('local-brain')) throw new Error('Stop the Local Brain run first.');
      await stopOllama();
      return engineStatus();
    },
    listWorkspaces,
    addWorkspace: async () => {
      const options: OpenDialogOptions = { title: 'Add workspace', properties: ['openDirectory'] };
      const window = BrowserWindow.getAllWindows()[0];
      const { filePaths } = await (window
        ? dialog.showOpenDialog(window, options)
        : dialog.showOpenDialog(options));
      return filePaths[0] ? withBranch(store.addWorkspace(filePaths[0])) : null;
    },
    deleteWorkspace: async (workspaceId) => {
      await execution.deleteWorkspace(workspaceId);
      return listWorkspaces();
    },
    listMissions: async () => store.listMissions(),
    askIntakeQuestions: execution.askQuestions,
    cancelIntakeQuestions: execution.cancelQuestions,
    createMission: async ({ title, workspacePath, brief }) =>
      store.createMission({
        title: requireText(title, 'The mission title', MISSION_TITLE_MAX_LENGTH),
        workspacePath,
        brief: readBrief(brief),
      }),
    startMentor: notReady,
    getMentorSession: notReady,
    sendMentorMessage: notReady,
    cancelMentorTurn: notReady,
    setMentorEngine: notReady,
    lockSpec: notReady,
    grantEnginePermission: notReady,
    checkOpenCode: notReady,
    sendDirectorOrder: notReady,
    deleteMission: execution.deleteMission,
    updateMissionStage: async ({ missionId, stage }) => {
      if (!LIFECYCLE_STAGES.includes(stage)) throw new Error('That lifecycle stage does not exist.');
      return execution.updateStage(missionId, stage);
    },
    listMissionEvents: async (missionId) => store.listMissionEvents(missionId),
    postMissionMessage: async ({ missionId, text }) =>
      store.postMissionMessage({
        missionId,
        text: requireText(text, 'The message', MISSION_MESSAGE_MAX_LENGTH),
      }),
    getMissionExecution: execution.getExecution,
    startRun: execution.startRun,
    cancelRun: execution.cancelRun,
    createWorktree: execution.createWorktree,
    getDiff: execution.getDiff,
    commitAndMerge: execution.commitAndMerge,
    discardWorktree: execution.discardWorktree,
    runVerify: execution.runVerify,
    listAgents: async () =>
      (await listAgents(await engineStatus())).map((agent) => {
        const missionId = execution.missionOf(agent.provider);
        return missionId ? { ...agent, status: 'running', missionId } : agent;
      }),
    controlWindow: async (action) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (action === 'minimize') window?.minimize();
      else if (action === 'close') window?.close();
      else if (action !== 'toggle-maximize') throw new Error('That window action does not exist.');
      else if (window?.isMaximized()) window.unmaximize();
      else window?.maximize();
    },
  };

  handleAll<FuseInvokeApi>(IPC_INVOKE_CHANNELS, handlers);
  handleAll<FuseAuthInvokeApi>(IPC_AUTH_CHANNELS, createAuthHandlers(showWindow));
  return execution;
}
