import {
  type AgentNode,
  type AgentRun,
  type AgentStreamEvent,
  type AuthCallback,
  type FileDiffSummary,
  type FuseAuthApi,
  type FuseIpcApi,
  type HardwareProfile,
  type IntakeQuestion,
  LIFECYCLE_STAGES,
  type LocalEngineStatus,
  MISSION_MESSAGE_MAX_LENGTH,
  MISSION_TITLE_MAX_LENGTH,
  type MissionEvent,
  type MissionExecution,
  type MissionSession,
  type TelemetrySnapshot,
  type VerifyResult,
  type Workspace,
  stageBlocker,
} from '@fuse/shared';
import type { MockHardwarePreset } from '../lib/fuseClient.ts';

const GiB = 1024 ** 3;
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let activePreset: MockHardwarePreset = 'intel-iris-xe';
let ollamaRunning = true;

export function getMockHardwarePreset(): MockHardwarePreset {
  return activePreset;
}

export function setMockHardwarePreset(preset: MockHardwarePreset): void {
  activePreset = preset;
}

function buildHardwareProfile(preset: MockHardwarePreset): HardwareProfile {
  const scannedAt = Date.now();
  if (preset === 'nvidia-rtx') {
    return {
      cpu: {
        model: 'AMD Ryzen 9 7900X 12-Core Processor',
        physicalCores: 12,
        logicalCores: 24,
      },
      ram: {
        totalBytes: 32 * GiB,
        freeBytes: 18.4 * GiB,
      },
      gpus: [
        {
          name: 'NVIDIA GeForce RTX 4070',
          vendor: 'nvidia',
          driverVersion: '566.14',
          vramBytes: 12 * GiB,
          sharedMemoryBytes: 16 * GiB,
          vulkanSupported: true,
          shaderBufferInt64Atomics: true,
        },
        {
          name: 'AMD Radeon(TM) Graphics',
          vendor: 'amd',
          driverVersion: '32.0.11037',
          vramBytes: null,
          sharedMemoryBytes: 2 * GiB,
          vulkanSupported: true,
          shaderBufferInt64Atomics: null,
        },
      ],
      scannedAt,
    };
  }

  if (preset === 'cpu-only') {
    return {
      cpu: {
        model: 'Intel(R) Core(TM) i3-10110U CPU @ 2.10GHz',
        physicalCores: 2,
        logicalCores: 4,
      },
      ram: {
        totalBytes: 8 * GiB,
        freeBytes: 2.3 * GiB,
      },
      gpus: [],
      scannedAt,
    };
  }

  return {
    cpu: {
      model: '13th Gen Intel(R) Core(TM) i7-1365U',
      physicalCores: 10,
      logicalCores: 12,
    },
    ram: {
      totalBytes: 16 * GiB,
      freeBytes: 7.2 * GiB,
    },
    gpus: [
      {
        name: 'Intel(R) Iris(R) Xe Graphics',
        vendor: 'intel',
        driverVersion: '31.0.101.5592',
        vramBytes: null,
        sharedMemoryBytes: 7.8 * GiB,
        vulkanSupported: true,
        shaderBufferInt64Atomics: false,
      },
    ],
    scannedAt,
  };
}

function buildEngineStatus(preset: MockHardwarePreset): LocalEngineStatus {
  if (preset === 'nvidia-rtx') {
    return {
      engine: 'ollama',
      runtimes: {
        magnitude: { installed: false, version: null, running: false },
        ollama: { installed: true, version: '0.5.7', running: false },
      },
      availableModels: [],
      runningModelId: null,
      recommendation: {
        runtime: 'magnitude',
        reason: 'This GPU can run Magnitude',
        tier: 'large',
        modelId: 'magnitude-coder-moe-30b-q4',
        modelSizeBytes: Math.round(17.5 * GiB),
        contextCapTokens: 32768,
      },
    };
  }

  if (preset === 'cpu-only') {
    return {
      engine: 'none',
      runtimes: {
        magnitude: { installed: false, version: null, running: false },
        ollama: { installed: false, version: null, running: false },
      },
      availableModels: [],
      runningModelId: null,
      recommendation: {
        runtime: 'ollama',
        reason: 'Not enough free RAM for a local model. Close some apps, then rescan',
        tier: null,
        modelId: null,
        modelSizeBytes: null,
        contextCapTokens: null,
      },
    };
  }

  return {
    engine: 'ollama',
    runtimes: {
      magnitude: { installed: false, version: null, running: false },
      ollama: { installed: true, version: '0.5.11', running: ollamaRunning },
    },
    availableModels: [
      {
        id: 'qwen2.5-coder:7b',
        sizeBytes: Math.round(4.7 * GiB),
        maxContextTokens: 32768,
      },
      {
        id: 'qwen2.5-coder:3b',
        sizeBytes: Math.round(1.9 * GiB),
        maxContextTokens: 32768,
      },
    ],
    runningModelId: ollamaRunning ? 'qwen2.5-coder:7b' : null,
    recommendation: {
      runtime: 'ollama',
      reason: 'No int64 atomics, so Ollama runs on the CPU',
      tier: 'small',
      modelId: 'qwen2.5-coder:7b',
      modelSizeBytes: Math.round(4.7 * GiB),
      contextCapTokens: 8192,
    },
  };
}

const SAMPLE_PLAN = `## Goal
Keep the hardware scan under one second, and share one scan between callers.

## Changes
1. \`packages/agent-core/src/scan.ts\`: hold the running scan, and return it to every caller
2. \`packages/agent-core/src/scan.test.ts\`: cover two callers at once
   - one probe runs
   - both callers get the same profile

## Risks
**Stale data.** The scan is dropped as soon as it settles, so the next caller measures again.`;

const SAMPLE_PATCH = `diff --git a/packages/agent-core/src/scan.ts b/packages/agent-core/src/scan.ts
index 1f0c3aa..9d1e2b4 100644
--- a/packages/agent-core/src/scan.ts
+++ b/packages/agent-core/src/scan.ts
@@ -12,7 +12,13 @@ export interface ScanOptions {
   timeoutMs: number;
 }
 
-export const rescan = () => scanHardware({ timeoutMs: 5000 });
+// Callers that arrive during a scan share it.
+let scan: Promise<HardwareProfile> | null = null;
+
+export function rescan(): Promise<HardwareProfile> {
+  scan ??= scanHardware({ timeoutMs: 5000 }).finally(() => { scan = null; });
+  return scan;
+}
 
 export const lastScan = () => cached;
`;

const SAMPLE_FILES: FileDiffSummary[] = [
  { path: 'packages/agent-core/src/scan.ts', status: 'modified', additions: 7, deletions: 1, patch: SAMPLE_PATCH },
  {
    path: 'packages/agent-core/src/scan.test.ts',
    status: 'added',
    additions: 2,
    deletions: 0,
    patch: "@@ -0,0 +1,2 @@\n+import { rescan } from './scan.ts';\n+test('two callers share one scan', async () => assert.equal(rescan(), rescan()));\n",
  },
];

/** What an agent sends, in order, for a plan and for a build. */
const SAMPLE_STEPS: Record<'read' | 'edit', Pick<AgentStreamEvent, 'type' | 'content' | 'filePath'>[]> = {
  read: [
    { type: 'status', content: 'Working with claude-opus-5-6' },
    { type: 'tool_use', content: 'Read', filePath: 'packages/agent-core/src/scan.ts' },
    { type: 'tool_use', content: 'Grep rescan' },
    ...(SAMPLE_PLAN.match(/[\s\S]{1,24}/g) ?? []).map((content) => ({ type: 'text' as const, content })),
  ],
  edit: [
    { type: 'status', content: 'Working with claude-opus-5-6' },
    { type: 'tool_use', content: 'Read', filePath: 'packages/agent-core/src/scan.ts' },
    { type: 'tool_use', content: 'Edit', filePath: 'packages/agent-core/src/scan.ts' },
    { type: 'diff', content: SAMPLE_PATCH, filePath: 'packages/agent-core/src/scan.ts' },
    { type: 'tool_use', content: 'node --test packages/agent-core/src/scan.test.ts' },
    { type: 'terminal', content: '✔ two callers share one scan (2.1 ms)\nℹ pass 1\nℹ fail 0' },
    { type: 'text', content: 'Callers now share one scan. The test covers two at once.' },
  ],
};

const SAMPLE_QUESTIONS: IntakeQuestion[] = [
  {
    id: 'callers',
    title: 'Which callers should share the scan?',
    subtitle: 'The drawer and the engine picker both start one today',
    selectionType: 'multiple',
    options: [
      { value: 'drawer', label: 'The hardware drawer' },
      { value: 'engine', label: 'The engine picker' },
      { value: 'cli', label: 'The fuse inspect command' },
    ],
    allowCustomInput: true,
  },
  {
    id: 'stale',
    title: 'How old may a scan be before Fuse measures again?',
    subtitle: null,
    selectionType: 'single',
    options: [
      { value: 'never', label: 'Never reuse one, only share a running scan' },
      { value: 'minute', label: 'One minute' },
      { value: 'session', label: 'Until Fuse restarts' },
    ],
    allowCustomInput: true,
  },
  {
    id: 'failure',
    title: 'What should callers get when the shared scan fails?',
    subtitle: null,
    selectionType: 'single',
    options: [
      { value: 'error', label: 'The same error for every caller' },
      { value: 'last', label: 'The last good scan' },
    ],
    allowCustomInput: true,
  },
];

const SAMPLE_USER = {
  id: 'sample-user',
  aud: 'authenticated',
  email: 'mira.okafor@example.com',
  app_metadata: {},
  user_metadata: { full_name: 'Mira Okafor' },
  created_at: '2026-01-01T00:00:00Z',
};

/** Signed in from the start. Add `?signin` to the address to see the sign-in screen. */
function createMockAuth(): FuseAuthApi {
  const items = new Map<string, string>();
  if (!location.search.includes('signin')) {
    const session = {
      access_token: 'sample',
      refresh_token: 'sample',
      token_type: 'bearer',
      expires_in: 86_400,
      expires_at: Math.round(Date.now() / 1000) + 86_400,
      user: SAMPLE_USER,
    };
    items.set('fuse-auth', JSON.stringify(session));
  }
  const listeners = new Set<(callback: AuthCallback) => void>();
  return {
    async startOAuth() {
      await delay(2500);
      const error = 'Sample data has no accounts. Open Fuse as an app to sign in.';
      for (const listener of listeners) listener({ error });
    },
    onCallback(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getItem: async (key) => items.get(key) ?? null,
    async setItem(key, value) {
      items.set(key, value);
    },
    async removeItem(key) {
      items.delete(key);
    },
  };
}

type NewEvent<E = MissionEvent> = E extends MissionEvent ? Omit<E, 'id' | 'missionId'> : never;

const notReady = async (): Promise<never> => {
  throw new Error('This part of Fuse is not ready yet.');
};

export function createMockFuseApi(): FuseIpcApi {
  const now = Date.now();
  let workspaces: Workspace[] = [
    { path: 'C:/dev/fuse', name: 'fuse', branch: 'feat/local-scanner' },
    { path: 'C:/dev/orbital-cli', name: 'orbital-cli', branch: 'main' },
  ];

  let nextEventId = 6;
  let nextWorkspaceNum = 1;
  let missions: MissionSession[] = [
    {
      id: 'm-1',
      title: 'Share one hardware scan between callers',
      workspacePath: 'C:/dev/fuse',
      worktreePath: 'C:/dev/.worktrees/fuse-ui',
      stage: 'build',
      status: 'active',
      createdAt: now - 1000 * 60 * 95,
      updatedAt: now - 1000 * 60 * 4,
    },
    {
      id: 'm-2',
      title: 'Calibrate Intel Iris Xe context caps',
      workspacePath: 'C:/dev/fuse',
      worktreePath: null,
      stage: 'spec',
      status: 'paused',
      createdAt: now - 1000 * 60 * 240,
      updatedAt: now - 1000 * 60 * 52,
    },
    {
      id: 'm-3',
      title: 'Add JSON output flag to inspect command',
      workspacePath: 'C:/dev/orbital-cli',
      worktreePath: null,
      stage: 'verify',
      status: 'active',
      createdAt: now - 1000 * 60 * 60 * 14,
      updatedAt: now - 1000 * 60 * 120,
    },
  ];

  const eventsByMission = new Map<string, MissionEvent[]>([
    [
      'm-1',
      [
        { id: 1, missionId: 'm-1', kind: 'created', createdAt: now - 1000 * 60 * 95 },
        {
          id: 2,
          missionId: 'm-1',
          kind: 'stage-changed',
          from: 'plan',
          to: 'spec',
          createdAt: now - 1000 * 60 * 70,
        },
        {
          id: 3,
          missionId: 'm-1',
          kind: 'message',
          text: 'Keep the scan under one second on battery.',
          createdAt: now - 1000 * 60 * 40,
        },
        {
          id: 4,
          missionId: 'm-1',
          kind: 'stage-changed',
          from: 'spec',
          to: 'build',
          createdAt: now - 1000 * 60 * 18,
        },
        {
          id: 5,
          missionId: 'm-1',
          kind: 'message',
          text: 'Share one scan between callers:\n\n```ts packages/agent-core/src/scan.ts\n// Requests that arrive during a scan share it.\nlet scan: Promise<HardwareProfile> | null = null;\n\nexport function rescan(timeoutMs = 5000) {\n  scan ??= scanHardware({ timeoutMs, probe: "vulkaninfo" });\n  return scan;\n}\n```',
          createdAt: now - 1000 * 60 * 4,
        },
      ],
    ],
    [
      'm-2',
      [{ id: 101, missionId: 'm-2', kind: 'created', createdAt: now - 1000 * 60 * 240 }],
    ],
    [
      'm-3',
      [{ id: 201, missionId: 'm-3', kind: 'created', createdAt: now - 1000 * 60 * 60 * 14 }],
    ],
  ]);

  const makeExecution = (missionId: string, minutesAgo: number | null, built: boolean): MissionExecution => {
    const runs: AgentRun[] = [];
    const events: AgentStreamEvent[] = [];
    if (minutesAgo !== null) {
      const startedAt = now - 1000 * 60 * minutesAgo;
      runs.push({
        id: `${missionId}-plan`,
        missionId,
        runnerId: 'claude',
        stage: 'plan',
        status: 'succeeded',
        startedAt,
        endedAt: startedAt + 84_000,
      });
      for (const step of SAMPLE_STEPS.read) {
        events.push({ ...step, missionId, runId: `${missionId}-plan`, runnerId: 'claude', timestamp: startedAt });
      }
    }
    return {
      missionId,
      spec: null,
      buildEngine: null,
      runs,
      events,
      plan: minutesAgo === null ? null : SAMPLE_PLAN,
      worktree:
        minutesAgo === null
          ? null
          : {
              missionId,
              branchName: 'fuse/share-one-hardware-scan',
              worktreePath: `C:/dev/fuse/.fuse-worktrees/mission-${missionId}`,
              baseBranch: 'main',
              dirtyFilesCount: built ? SAMPLE_FILES.length : 0,
            },
      built,
      verifyResults: null,
      verified: false,
    };
  };
  const executions = new Map([
    ['m-1', makeExecution('m-1', 60, false)],
    ['m-2', makeExecution('m-2', null, false)],
    ['m-3', makeExecution('m-3', 90, true)],
  ]);
  const runListeners = new Set<(event: AgentStreamEvent) => void>();
  const stopped = new Set<string>();

  function requireMission(id: string): { mission: MissionSession; execution: MissionExecution } {
    const mission = missions.find((m) => m.id === id);
    if (!mission) throw new Error('Mission not found.');
    let execution = executions.get(id);
    if (!execution) executions.set(id, (execution = makeExecution(id, null, false)));
    return { mission, execution };
  }

  function addEvent(missionId: string, event: NewEvent): void {
    const added: MissionEvent = { ...event, id: nextEventId++, missionId };
    eventsByMission.set(missionId, [...(eventsByMission.get(missionId) ?? []), added]);
  }

  function updateMission(id: string, change: Partial<MissionSession>): MissionSession {
    const updated: MissionSession = { ...requireMission(id).mission, ...change, updatedAt: Date.now() };
    missions = missions.map((m) => (m.id === id ? updated : m));
    return updated;
  }

  async function play(run: AgentRun, execution: MissionExecution): Promise<void> {
    const emit = (step: Pick<AgentStreamEvent, 'type' | 'content' | 'filePath'>) => {
      const event = { ...step, missionId: run.missionId, runId: run.id, runnerId: run.runnerId, timestamp: Date.now() };
      execution.events.push(event);
      for (const listener of runListeners) listener(event);
    };
    for (const step of SAMPLE_STEPS[run.stage === 'build' ? 'edit' : 'read']) {
      await delay(step.type === 'text' ? 60 : 500);
      if (stopped.has(run.id)) break;
      emit(step);
    }
    const cancelled = stopped.has(run.id);
    run.status = cancelled ? 'cancelled' : 'succeeded';
    run.endedAt = Date.now();
    if (!cancelled && run.stage === 'build') Object.assign(execution, { built: true, verified: false });
    else if (!cancelled) execution.plan = SAMPLE_PLAN;
    emit({ type: 'done', content: cancelled ? 'Stopped' : '' });
  }

  let currentScan = buildHardwareProfile(activePreset);
  let scanPromise: Promise<HardwareProfile> | null = null;
  let sampleCount = 0;

  function makeTelemetry(): TelemetrySnapshot {
    sampleCount += 1;
    const isNvidia = activePreset === 'nvidia-rtx';
    const isIris = activePreset === 'intel-iris-xe';
    const ramTotal = currentScan.ram.totalBytes;
    const wave = Math.sin(sampleCount * 0.7);
    const ramFree = Math.max(
      0.5 * GiB,
      Math.min(ramTotal - 1.5 * GiB, currentScan.ram.freeBytes + wave * 0.35 * GiB),
    );
    const engine = buildEngineStatus(activePreset);
    const running = engine.engine !== 'none' && engine.runtimes[engine.engine].running;

    return {
      timestamp: Date.now(),
      cpuLoadPercent: Math.round(18 + (isIris ? 14 : 9) + wave * 7),
      ramTotalBytes: ramTotal,
      ramFreeBytes: ramFree,
      gpuLoadPercent: isNvidia ? Math.round(6 + Math.abs(wave) * 11) : null,
      vramUsedBytes: isNvidia ? Math.round((1.8 + Math.abs(wave) * 0.4) * GiB) : null,
      inputTokens: running ? 1420 + sampleCount * 32 : 0,
      outputTokens: running ? 486 + sampleCount * 14 : 0,
      tokensPerSecond: running ? Number((21.4 + wave * 3.1).toFixed(1)) : null,
      latencyMs: running ? Math.round(440 + wave * 55) : null,
    };
  }

  function deleteMissionRecords(id: string): void {
    for (const run of executions.get(id)?.runs ?? []) stopped.add(run.id);
    missions = missions.filter((mission) => mission.id !== id);
    eventsByMission.delete(id);
    executions.delete(id);
  }

  let askCount = 0;

  return {
    auth: createMockAuth(),
    async scanHardware() {
      if (scanPromise) return scanPromise;
      scanPromise = (async () => {
        await delay(900);
        currentScan = buildHardwareProfile(activePreset);
        return currentScan;
      })().finally(() => {
        scanPromise = null;
      });
      return scanPromise;
    },

    async getLocalEngineStatus() {
      await delay(120);
      return buildEngineStatus(activePreset);
    },

    async listWorkspaces() {
      await delay(80);
      return [...workspaces];
    },

    async addWorkspace() {
      await delay(180);
      const name = `sandbox-repo-${nextWorkspaceNum}`;
      nextWorkspaceNum += 1;
      const ws: Workspace = { path: `C:/dev/${name}`, name, branch: null };
      workspaces = [ws, ...workspaces];
      return ws;
    },

    async deleteWorkspace(workspaceId) {
      await delay(300);
      for (const mission of missions) {
        if (mission.workspacePath === workspaceId) deleteMissionRecords(mission.id);
      }
      workspaces = workspaces.filter(({ path }) => path !== workspaceId);
      return [...workspaces];
    },

    async askIntakeQuestions({ idea }) {
      const count = ++askCount;
      await delay(2500);
      if (count !== askCount) throw new Error('The questions were cancelled.');
      // An idea with "offline" in it shows what happens without an agent.
      return idea.includes('offline')
        ? { questions: SAMPLE_QUESTIONS, fallbackReason: 'Claude is not signed in. Run "claude" in a terminal, sign in, then try again.' }
        : { questions: SAMPLE_QUESTIONS, fallbackReason: null };
    },
    async cancelIntakeQuestions() {
      askCount += 1;
    },
    startMentor: notReady,
    getMentorSession: notReady,
    sendMentorMessage: notReady,
    cancelMentorTurn: notReady,
    setMentorEngine: notReady,
    lockSpec: notReady,
    grantEnginePermission: notReady,
    checkOpenCode: notReady,
    sendDirectorOrder: notReady,
    async deleteMission(missionId) {
      await delay(400);
      requireMission(missionId);
      deleteMissionRecords(missionId);
      return [...missions].sort((a, b) => b.updatedAt - a.updatedAt);
    },

    async listMissions() {
      await delay(100);
      return [...missions].sort((a, b) => b.updatedAt - a.updatedAt);
    },

    async createMission(input) {
      await delay(140);
      const title = input.title.trim();
      if (!title) throw new Error('Mission title cannot be empty.');
      if (title.length > MISSION_TITLE_MAX_LENGTH) {
        throw new Error(
          `Mission title exceeds ${MISSION_TITLE_MAX_LENGTH} characters.`,
        );
      }
      const ws = workspaces.find((item) => item.path === input.workspacePath);
      if (!ws) throw new Error('Select a valid workspace.');

      const timestamp = Date.now();
      const mission: MissionSession = {
        id: `m-${timestamp}`,
        title,
        workspacePath: ws.path,
        worktreePath: null,
        stage: 'plan',
        status: 'active',
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      missions = [mission, ...missions];
      addEvent(mission.id, { kind: 'created', createdAt: timestamp });
      addEvent(mission.id, { kind: 'brief', brief: input.brief, createdAt: timestamp });
      return mission;
    },

    async updateMissionStage(input) {
      await delay(120);
      if (!LIFECYCLE_STAGES.includes(input.stage)) {
        throw new Error('That lifecycle stage does not exist.');
      }
      const target = missions.find((m) => m.id === input.missionId);
      if (!target) throw new Error('Mission not found.');
      if (target.stage === input.stage) return target;
      const blocker = stageBlocker(input.stage, target, requireMission(target.id).execution);
      if (blocker) throw new Error(`${blocker}.`);

      const timestamp = Date.now();
      const previous = target.stage;
      const updated: MissionSession = { ...target, stage: input.stage, updatedAt: timestamp };
      missions = missions.map((m) => (m.id === updated.id ? updated : m));

      const currentEvents = eventsByMission.get(updated.id) ?? [];
      eventsByMission.set(updated.id, [
        ...currentEvents,
        {
          id: nextEventId++,
          missionId: updated.id,
          kind: 'stage-changed',
          from: previous,
          to: input.stage,
          createdAt: timestamp,
        },
      ]);
      return updated;
    },

    async listMissionEvents(missionId) {
      await delay(80);
      return [...(eventsByMission.get(missionId) ?? [])];
    },

    async postMissionMessage(input) {
      await delay(120);
      const text = input.text.trim();
      if (!text) throw new Error('Message cannot be empty.');
      if (text.length > MISSION_MESSAGE_MAX_LENGTH) {
        throw new Error(
          `Message exceeds ${MISSION_MESSAGE_MAX_LENGTH} characters.`,
        );
      }
      const target = missions.find((m) => m.id === input.missionId);
      if (!target) throw new Error('Mission not found.');

      const timestamp = Date.now();
      const updated: MissionSession = { ...target, updatedAt: timestamp };
      missions = missions.map((m) => (m.id === updated.id ? updated : m));

      const ev: MissionEvent = {
        id: nextEventId++,
        missionId: input.missionId,
        kind: 'message',
        text,
        createdAt: timestamp,
      };
      const currentEvents = eventsByMission.get(input.missionId) ?? [];
      eventsByMission.set(input.missionId, [...currentEvents, ev]);
      return ev;
    },

    async listAgents(): Promise<AgentNode[]> {
      await delay(90);
      const engine = buildEngineStatus(activePreset);
      const working = [...executions.values()]
        .flatMap(({ runs }) => runs)
        .find(({ status, runnerId }) => status === 'running' && runnerId === 'claude');
      const localRunning =
        engine.engine !== 'none' && engine.runtimes[engine.engine].running;
      return [
        {
          id: 'claude',
          name: 'Claude',
          provider: 'claude',
          model: 'Opus 5.6',
          status: working ? 'running' : 'idle',
          missionId: working?.missionId ?? null,
          parentId: null,
        },
        {
          id: 'antigravity',
          name: 'Antigravity',
          provider: 'antigravity',
          model: null,
          status: 'idle',
          missionId: null,
          parentId: null,
        },
        {
          id: 'local-brain',
          name: 'Local Brain',
          provider: 'local-brain',
          model: engine.runningModelId,
          status: localRunning ? 'idle' : 'offline',
          missionId: null,
          parentId: null,
        },
      ];
    },

    async startLocalBrain() {
      await delay(900);
      ollamaRunning = true;
      return buildEngineStatus(activePreset);
    },
    async stopLocalBrain() {
      await delay(600);
      ollamaRunning = false;
      return buildEngineStatus(activePreset);
    },
    async getMissionExecution(missionId) {
      await delay(80);
      return structuredClone(requireMission(missionId).execution);
    },
    async startRun(missionId, runnerId, prompt) {
      await delay(400);
      const { mission, execution } = requireMission(missionId);
      if (runnerId === 'local-brain' && activePreset === 'cpu-only') {
        const message = 'qwen3.5:4b needs 5.1 GB of free RAM and this PC has 2.3 GB. Close some apps and try again';
        return {
          started: false,
          warning: { modelId: 'qwen3.5:4b', requiredBytes: 5.1 * GiB, availableBytes: 2.3 * GiB, message },
        };
      }
      const startedAt = Date.now();
      const run: AgentRun = {
        id: `run-${startedAt}`,
        missionId,
        runnerId,
        stage: mission.stage,
        status: 'running',
        startedAt,
        endedAt: null,
      };
      addEvent(missionId, { kind: 'message', text: prompt, createdAt: startedAt });
      execution.runs.push(run);
      execution.worktree ??= makeExecution(missionId, 0, false).worktree;
      updateMission(missionId, { worktreePath: execution.worktree?.worktreePath ?? null });
      void play(run, execution);
      return { started: true, run: { ...run } };
    },
    async cancelRun(runId) {
      stopped.add(runId);
      await delay(700);
    },
    async createWorktree(missionId) {
      await delay(200);
      return requireMission(missionId).execution.worktree;
    },
    async getDiff(missionId) {
      await delay(80);
      const { worktree, built } = requireMission(missionId).execution;
      return worktree && built ? SAMPLE_FILES : [];
    },
    async commitAndMerge(missionId) {
      await delay(700);
      const { execution } = requireMission(missionId);
      const branchName = execution.worktree?.branchName ?? '';
      execution.worktree = null;
      addEvent(missionId, { kind: 'merged', branchName, baseBranch: 'main', createdAt: Date.now() });
      return updateMission(missionId, { status: 'completed', worktreePath: null });
    },
    async discardWorktree(missionId) {
      await delay(500);
      const { execution } = requireMission(missionId);
      const branchName = execution.worktree?.branchName ?? '';
      Object.assign(execution, { worktree: null, built: false, verified: false, verifyResults: null });
      addEvent(missionId, { kind: 'discarded', branchName, createdAt: Date.now() });
      return updateMission(missionId, { stage: 'plan', worktreePath: null });
    },
    async runVerify(missionId) {
      await delay(1500);
      const { execution } = requireMission(missionId);
      // The first round fails, so both outcomes can be seen.
      const passed = execution.verifyResults !== null;
      const results: VerifyResult[] = [
        { command: 'npm install', passed: true, exitCode: 0, output: 'up to date in 2s', durationMs: 2140 },
        { command: 'npm run typecheck', passed: true, exitCode: 0, output: '', durationMs: 6320 },
        {
          command: 'npm run test',
          passed,
          exitCode: passed ? 0 : 1,
          output: passed ? 'ℹ pass 41\nℹ fail 0' : '✖ two callers share one scan\n  AssertionError: 2 !== 1\nℹ pass 40\nℹ fail 1',
          durationMs: 74_100,
        },
      ];
      Object.assign(execution, { verifyResults: results, verified: passed });
      return results;
    },
    onRunEvent(listener) {
      runListeners.add(listener);
      return () => runListeners.delete(listener);
    },
    async controlWindow() {
      // A browser tab has no window buttons to forward to.
    },

    onTelemetry(listener) {
      const initialTimer = setTimeout(() => listener(makeTelemetry()), 250);
      const timer = setInterval(() => listener(makeTelemetry()), 2000);
      return () => {
        clearTimeout(initialTimer);
        clearInterval(timer);
      };
    },
  };
}
