import {
  type AgentNode,
  type FuseIpcApi,
  type HardwareProfile,
  LIFECYCLE_STAGES,
  type LocalEngineStatus,
  MISSION_MESSAGE_MAX_LENGTH,
  MISSION_TITLE_MAX_LENGTH,
  type MissionEvent,
  type MissionSession,
  type TelemetrySnapshot,
  type Workspace,
} from '@fuse/shared';
import type { MockHardwarePreset } from '../lib/fuseClient.ts';

const GiB = 1024 ** 3;
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let activePreset: MockHardwarePreset = 'intel-iris-xe';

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
      ollama: { installed: true, version: '0.5.11', running: true },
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
    runningModelId: 'qwen2.5-coder:7b',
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
      title: 'Milestone 1 desktop command center UI',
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

  return {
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
      const ev: MissionEvent = {
        id: nextEventId++,
        missionId: mission.id,
        kind: 'created',
        createdAt: timestamp,
      };
      eventsByMission.set(mission.id, [ev]);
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
      const localRunning =
        engine.engine !== 'none' && engine.runtimes[engine.engine].running;
      return [
        {
          id: 'claude',
          name: 'Claude',
          provider: 'claude',
          model: 'Opus 5.6',
          status: 'running',
          missionId: 'm-1',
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
      throw new Error('This is not available in the sample data yet.');
    },
    async stopLocalBrain() {
      throw new Error('This is not available in the sample data yet.');
    },
    async getMissionExecution() {
      throw new Error('This is not available in the sample data yet.');
    },
    async startRun() {
      throw new Error('This is not available in the sample data yet.');
    },
    async cancelRun() {
      throw new Error('This is not available in the sample data yet.');
    },
    async createWorktree() {
      throw new Error('This is not available in the sample data yet.');
    },
    async getDiff() {
      throw new Error('This is not available in the sample data yet.');
    },
    async commitAndMerge() {
      throw new Error('This is not available in the sample data yet.');
    },
    async discardWorktree() {
      throw new Error('This is not available in the sample data yet.');
    },
    async runVerify() {
      throw new Error('This is not available in the sample data yet.');
    },
    onRunEvent() {
      return () => {};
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
