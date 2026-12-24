import {
  type AgentNode,
  type AgentRun,
  type AgentStreamEvent,
  type ApiKeyEntry,
  type PoolProviderId,
  type AuthCallback,
  DEFAULT_PERSONAS,
  FUSE_PERSONA_IDS,
  type FileDiffSummary,
  type FuseAuthApi,
  type FuseIpcApi,
  type FuseManagedApi,
  type FusePersonaConfig,
  type FusePersonasApi,
  type HardwareProfile,
  type KeyHealthCheckResult,
  type KeyUpdate,
  LIFECYCLE_STAGES,
  type LocalBuildModel,
  type LocalEngineStatus,
  MISSION_MESSAGE_MAX_LENGTH,
  type MentorMessage,
  type MentorSession,
  type MissionEvent,
  type MissionExecution,
  type MissionSession,
  type MissionSpec,
  SPEC_CHECKPOINTS,
  type SpecCheckpointId,
  type TelemetrySnapshot,
  type VerifyResult,
  type Workspace,
  isReadyToLock,
  isStageSpecified,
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

const buildModel = (freeGiB: number, installed: boolean): LocalBuildModel => ({
  modelId: 'qwen3.5:4b',
  sizeBytes: Math.round(3.1 * GiB),
  contextTokens: 16384,
  requiredBytes: Math.round(6.6 * GiB),
  freeBytes: freeGiB * GiB,
  installed,
});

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
      buildModel: buildModel(18.4, false),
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
      buildModel: buildModel(2.3, false),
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
    buildModel: buildModel(7.2, true),
  };
}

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

/** What an engine sends during a build, in order. */
const SAMPLE_STEPS: Pick<AgentStreamEvent, 'type' | 'content' | 'filePath'>[] = [
  { type: 'status', content: 'Working with claude-opus-5-6' },
  { type: 'tool_use', content: 'Read', filePath: 'packages/agent-core/src/scan.ts' },
  { type: 'tool_use', content: 'Edit', filePath: 'packages/agent-core/src/scan.ts' },
  { type: 'diff', content: SAMPLE_PATCH, filePath: 'packages/agent-core/src/scan.ts' },
  { type: 'tool_use', content: 'node --test packages/agent-core/src/scan.test.ts' },
  { type: 'terminal', content: '✔ two callers share one scan (2.1 ms)\nℹ pass 1\nℹ fail 0' },
  { type: 'text', content: 'Callers now share one scan. The test covers two at once.' },
];

const mapCheckpoints = <T>(value: (id: SpecCheckpointId) => T) =>
  Object.fromEntries(SPEC_CHECKPOINTS.map(({ id }) => [id, value(id)])) as Record<SpecCheckpointId, T>;

function sampleSpec(missionId: string, title: string, idea: string): MissionSpec {
  return {
    missionId,
    title,
    idea,
    checkpoints: mapCheckpoints(() => ({ decisions: [], completedAt: null })),
    currentCheckpoint: 'problem',
    mustHaves: [],
    cutList: [],
    milestones: [],
    lockedAt: null,
  };
}

/** Completes the open checkpoint with the user's own words. */
function answerCheckpoint(spec: MissionSpec, text: string): MissionSpec {
  const id = spec.currentCheckpoint;
  if (id === 'review') return spec;
  const checkpoints = { ...spec.checkpoints, [id]: { decisions: [text], completedAt: Date.now() } };
  const next = SPEC_CHECKPOINTS.find((checkpoint) => checkpoints[checkpoint.id].completedAt === null);
  return { ...spec, checkpoints, currentCheckpoint: next?.id ?? 'review' };
}

const sampleMarkdown = (spec: MissionSpec) =>
  [
    `# ${spec.title}`,
    spec.idea,
    ...SPEC_CHECKPOINTS.flatMap(({ id, title }, index) => [
      `## ${index + 1}. ${title}`,
      spec.checkpoints[id].decisions.map((decision) => `- ${decision}`).join('\n') || 'Open',
    ]),
  ].join('\n\n');

const sampleQuestion = (id: SpecCheckpointId) => {
  const checkpoint = SPEC_CHECKPOINTS.find((known) => known.id === id);
  return `**${checkpoint?.title}**\n\nThis step needs: ${checkpoint?.goal.toLowerCase()}. What do you have in mind?`;
};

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

const SAMPLE_KEYS: [PoolProviderId, string, ApiKeyEntry['status'], number][] = [
  ['nvidia', 'nvapi-...a4f2', 'active', 18_240],
  ['nvidia', 'nvapi-...9c01', 'cooldown', 41_800],
  ['nvidia', 'nvapi-...77de', 'invalid', 0],
  ['groq', 'gsk_...Qm8x', 'active', 6_120],
  ['mistral', '...f0Zk', 'exhausted', 0],
];
const SAMPLE_ERRORS: Partial<Record<ApiKeyEntry['status'], number>> = { cooldown: 429, invalid: 401, exhausted: 402 };

/** Keeps a masked sample of each key, and nothing after a reload. */
function createMockManagedApi(): FuseManagedApi {
  let keys: ApiKeyEntry[] = SAMPLE_KEYS.map(([provider, maskedKey, status, tokens], index) => ({
    id: `key-${index + 1}`,
    provider,
    label: `Key ${index + 1}`,
    maskedKey,
    accountId: null,
    status,
    cooldownUntil: status === 'cooldown' ? Date.now() + 60_000 : null,
    lastErrorCode: SAMPLE_ERRORS[status] ?? null,
    requestsToday: Math.ceil(tokens / 2400),
    tokensUsedToday: tokens,
    lastUsedAt: tokens > 0 ? Date.now() - 240_000 : null,
  }));
  let nextKey = keys.length + 1;
  const listeners = new Set<(update: KeyUpdate) => void>();
  const copy = () => keys.map((key) => ({ ...key }));

  function change(keyId: string, changes: Partial<ApiKeyEntry>, check: KeyHealthCheckResult | null): ApiKeyEntry {
    const key = keys.find(({ id }) => id === keyId);
    if (!key) throw new Error('That key does not exist.');
    Object.assign(key, changes);
    for (const listener of listeners) listener({ key: { ...key }, check });
    return { ...key };
  }

  return {
    async importKeys({ provider, rawKeys, accountId }) {
      await delay(400);
      const known = new Set(keys.map(({ maskedKey }) => maskedKey));
      const lines = rawKeys.map((line) => line.trim()).filter(Boolean);
      const valid = lines.filter((line) => /^\S{8,}$/.test(line));
      const fresh = [...new Set(valid.map((line) => `...${line.slice(-4)}`))].filter((masked) => !known.has(masked));
      keys = [
        ...keys,
        ...fresh.map((maskedKey): ApiKeyEntry => {
          const number = nextKey++;
          return {
            id: `key-${number}`,
            provider,
            label: `Key ${number}`,
            maskedKey,
            accountId,
            status: 'active',
            cooldownUntil: null,
            lastErrorCode: null,
            requestsToday: 0,
            tokensUsedToday: 0,
            lastUsedAt: null,
          };
        }),
      ];
      return { added: fresh.length, duplicates: valid.length - fresh.length, rejected: lines.length - valid.length, keys: copy() };
    },
    listKeys: async () => copy(),
    async removeKey(keyId) {
      keys = keys.filter(({ id }) => id !== keyId);
      return copy();
    },
    toggleKey: async (keyId, enabled) =>
      change(keyId, { status: enabled ? 'active' : 'disabled', cooldownUntil: null, lastErrorCode: null }, null),
    async verifyPool(provider) {
      const results: KeyHealthCheckResult[] = [];
      for (const { id, provider: owner, status } of copy()) {
        if (status === 'disabled' || (provider && owner !== provider)) continue;
        await delay(350);
        const httpStatus = SAMPLE_ERRORS[status] ?? 200;
        const check = {
          keyId: id,
          provider: owner,
          ok: httpStatus === 200,
          httpStatus,
          latencyMs: 180 + Math.round(Math.random() * 400),
          error: httpStatus === 200 ? null : `The provider answered with HTTP ${httpStatus}`,
        };
        change(id, {}, check);
        results.push(check);
      }
      return results;
    },
    async getUsageSummary() {
      const total = (provider: PoolProviderId) =>
        keys.filter((key) => key.provider === provider).reduce((sum, key) => sum + key.tokensUsedToday, 0);
      const byProvider = { nvidia: total('nvidia'), groq: total('groq'), mistral: total('mistral'), cloudflare: total('cloudflare') };
      const daily = Object.values(byProvider).reduce((sum, tokens) => sum + tokens, 0);
      const builder = Math.round(daily * 0.7);
      return {
        sessionInputTokens: Math.round(daily * 0.4),
        sessionOutputTokens: Math.round(daily * 0.1),
        dailyTotalTokens: daily,
        byProvider,
        byRole: { mentor: daily - builder, director: 0, builder, verifier: 0, ship: 0 },
        remainingBalance: null,
      };
    },
    onKeyUpdate(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Keeps the names until a reload. */
function createMockPersonas(): FusePersonasApi {
  let personas: FusePersonaConfig[] = FUSE_PERSONA_IDS.map((id) => ({ ...DEFAULT_PERSONAS[id] }));
  return {
    list: async () => personas,
    async rename({ id, customName }) {
      await delay(200);
      const name = customName.trim();
      if (!name) throw new Error('The name cannot be empty.');
      personas = personas.map((persona) => (persona.id === id ? { ...persona, customName: name } : persona));
      return personas;
    },
    async resetNames() {
      personas = personas.map((persona) => ({ ...persona, customName: persona.defaultName }));
      return personas;
    },
  };
}

type NewEvent<E = MissionEvent> = E extends MissionEvent ? Omit<E, 'id' | 'missionId'> : never;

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
      stage: 'plan',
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

  const worktreeOf = (missionId: string) => ({
    missionId,
    branchName: 'fuse/share-one-hardware-scan',
    worktreePath: `C:/dev/fuse/.fuse-worktrees/mission-${missionId}`,
    baseBranch: 'main',
    dirtyFilesCount: SAMPLE_FILES.length,
  });
  const executions = new Map<string, MissionExecution>();
  const talks = new Map<string, Omit<MentorSession, 'mission' | 'spec' | 'markdown'>>();
  /** The mentor's reply that is on its way, by mission. */
  const cancelledTurns = new Set<string>();

  function say(missionId: string, message: Omit<MentorMessage, 'id' | 'createdAt'>): void {
    talks.get(missionId)?.messages.push({ ...message, id: nextEventId++, createdAt: Date.now() });
  }

  function openTalk({ id, title }: MissionSession, idea: string): void {
    const spec = sampleSpec(id, title, idea);
    executions.set(id, {
      missionId: id,
      spec,
      buildEngine: null,
      runs: [],
      events: [],
      worktree: null,
      built: false,
      verifyResults: null,
      verified: false,
    });
    talks.set(id, { messages: [], engine: null });
    say(id, { role: 'user', text: idea, checkpointId: 'problem', source: null, fallbackReason: null });
    say(id, { role: 'mentor', text: sampleQuestion('problem'), checkpointId: 'problem', source: 'guided', fallbackReason: null });
  }

  for (const mission of missions) {
    openTalk(mission, mission.title);
    if (mission.stage === 'plan') continue;
    const { execution } = requireMission(mission.id);
    let spec = execution.spec ?? sampleSpec(mission.id, mission.title, mission.title);
    for (const { goal } of SPEC_CHECKPOINTS) spec = answerCheckpoint(spec, goal);
    execution.spec = { ...spec, lockedAt: now - 1000 * 60 * 20 };
    execution.buildEngine = {
      config: { engine: 'mcp', command: 'claude' },
      grant: {
        missionId: mission.id,
        engine: 'mcp',
        allowWorkspaceRW: true,
        allowGitWorktree: true,
        allowTerminal: true,
        grantedAt: now - 1000 * 60 * 18,
      },
    };
    execution.built = mission.stage === 'verify';
    if (execution.built) execution.worktree = worktreeOf(mission.id);
  }

  function sessionOf(missionId: string): MentorSession {
    const { mission, execution } = requireMission(missionId);
    const talk = talks.get(missionId);
    if (!execution.spec || !talk) throw new Error('This mission has no spec.');
    return structuredClone({ mission, spec: execution.spec, markdown: sampleMarkdown(execution.spec), ...talk });
  }

  const runListeners = new Set<(event: AgentStreamEvent) => void>();
  const stopped = new Set<string>();

  function requireMission(id: string): { mission: MissionSession; execution: MissionExecution } {
    const mission = missions.find((m) => m.id === id);
    if (!mission) throw new Error('Mission not found.');
    const execution = executions.get(id);
    if (!execution) throw new Error('Mission not found.');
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
    for (const step of SAMPLE_STEPS) {
      await delay(step.type === 'text' ? 60 : 500);
      if (stopped.has(run.id)) break;
      emit(step);
    }
    const cancelled = stopped.has(run.id);
    run.status = cancelled ? 'cancelled' : 'succeeded';
    run.endedAt = Date.now();
    if (!cancelled) Object.assign(execution, { built: true, verified: false });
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
    talks.delete(id);
  }

  return {
    auth: createMockAuth(),
    managedApi: createMockManagedApi(),
    personas: createMockPersonas(),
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

    async startMentor({ title, idea, workspacePath }) {
      await delay(140);
      const timestamp = Date.now();
      const mission: MissionSession = {
        id: `m-${timestamp}`,
        title,
        workspacePath,
        worktreePath: null,
        stage: 'plan',
        status: 'active',
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      missions = [mission, ...missions];
      addEvent(mission.id, { kind: 'created', createdAt: timestamp });
      openTalk(mission, idea);
      return sessionOf(mission.id);
    },
    async getMentorSession(missionId) {
      await delay(80);
      return sessionOf(missionId);
    },
    async sendMentorMessage({ missionId, text }) {
      const { spec, engine } = sessionOf(missionId);
      cancelledTurns.delete(missionId);
      await delay(engine ? 2500 : 80);
      if (cancelledTurns.has(missionId)) throw new Error('The message was cancelled.');
      const { mission, execution } = requireMission(missionId);
      const next = answerCheckpoint(spec, text);
      execution.spec = next;
      say(missionId, { role: 'user', text, checkpointId: spec.currentCheckpoint, source: null, fallbackReason: null });
      // A message with "offline" in it shows what happens when the linked engine fails.
      const failed = engine !== null && text.includes('offline');
      say(missionId, {
        role: 'mentor',
        text:
          next.currentCheckpoint === 'review'
            ? 'Every checkpoint is done. Read the whole spec, then lock it, or tell me what to correct.'
            : sampleQuestion(next.currentCheckpoint),
        checkpointId: next.currentCheckpoint,
        source: engine && !failed ? engine : 'guided',
        fallbackReason: failed ? 'Claude is not signed in. Run "claude" in a terminal and sign in.' : null,
      });
      const stage = isStageSpecified(next, 'plan') ? 'spec' : 'plan';
      if (stage !== mission.stage) {
        addEvent(missionId, { kind: 'stage-changed', from: mission.stage, to: stage, createdAt: Date.now() });
        updateMission(missionId, { stage });
      }
      return sessionOf(missionId);
    },
    async cancelMentorTurn(missionId) {
      cancelledTurns.add(missionId);
    },
    async setMentorEngine({ missionId, config }) {
      await delay(200);
      const talk = talks.get(missionId);
      if (talk) talk.engine = config?.engine ?? null;
      return sessionOf(missionId);
    },
    async lockSpec(missionId) {
      await delay(200);
      const { spec } = sessionOf(missionId);
      if (!isReadyToLock(spec)) throw new Error('Finish every checkpoint first.');
      requireMission(missionId).execution.spec = { ...spec, lockedAt: Date.now() };
      addEvent(missionId, { kind: 'spec-locked', createdAt: Date.now() });
      return sessionOf(missionId);
    },
    async grantEnginePermission({ missionId, config, permissions }) {
      await delay(400);
      const { mission, execution } = requireMission(missionId);
      if (config.engine === 'mcp' && config.command.startsWith('missing')) throw new Error(`"${config.command}" is not on PATH.`);
      const grant = { ...permissions, missionId, engine: config.engine, grantedAt: Date.now() };
      execution.buildEngine = { config, grant };
      addEvent(missionId, { kind: 'engine-granted', grant, createdAt: Date.now() });
      if (mission.stage !== 'spec') return mission;
      addEvent(missionId, { kind: 'stage-changed', from: 'spec', to: 'build', createdAt: Date.now() });
      return updateMission(missionId, { stage: 'build' });
    },
    async checkOpenCode() {
      await delay(300);
      const installed = activePreset !== 'cpu-only';
      return { installed, path: installed ? 'C:/Users/mira/AppData/Roaming/npm/opencode.cmd' : null };
    },
    async sendDirectorOrder({ missionId, order }) {
      await delay(400);
      const { execution } = requireMission(missionId);
      const engine = execution.buildEngine?.config.engine;
      if (!engine) throw new Error('Choose a build engine first.');
      const startedAt = Date.now();
      const run: AgentRun = {
        id: `run-${startedAt}`,
        missionId,
        runnerId: engine === 'mcp' ? 'claude' : engine,
        stage: 'build',
        status: 'running',
        startedAt,
        endedAt: null,
      };
      const dispatch = {
        order,
        summary: 'Asks the engine to share one hardware scan between callers, and to cover it with a test.',
        enginePrompt: `You are the builder for this mission.\n\n## Order\n${order}\n\n## Locked spec\n${execution.spec ? sampleMarkdown(execution.spec) : ''}`,
        engine,
      };
      addEvent(missionId, { kind: 'order', runId: run.id, dispatch, createdAt: startedAt });
      execution.runs.push(run);
      execution.worktree ??= worktreeOf(missionId);
      updateMission(missionId, { worktreePath: execution.worktree.worktreePath });
      void play(run, execution);
      return { dispatched: true, dispatch, run: { ...run } };
    },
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
          id: 'opencode',
          name: 'OpenCode',
          provider: 'opencode',
          model: null,
          status: activePreset === 'cpu-only' ? 'offline' : 'idle',
          missionId: null,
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
      const { worktree, built, events } = requireMission(missionId).execution;
      return worktree && (built || events.some(({ type }) => type === 'diff')) ? SAMPLE_FILES : [];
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
      return updateMission(missionId, { stage: 'build', worktreePath: null });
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
