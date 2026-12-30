import {
  type AgentRun,
  type AgentStreamEvent,
  attentionOf,
  type AuthCallback,
  DEFAULT_PERSONAS,
  FUSE_PERSONA_IDS,
  type FileDiffSummary,
  type FuseAuthApi,
  type FuseIpcApi,
  type FusePersonaConfig,
  type FusePersonasApi,
  type HardwareProfile,
  LIFECYCLE_STAGES,
  type MentorMessage,
  type MentorSession,
  type MissionEvent,
  type MissionExecution,
  type MissionSession,
  type MissionSpec,
  type RunStatus,
  SPEC_CHECKPOINTS,
  STAGE_PERSONAS,
  type SpecCheckpointId,
  type TelemetrySnapshot,
  type VerifyResult,
  type Workspace,
  isReadyToLock,
  isStageSpecified,
  recentDays,
  stageBlocker,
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
  { type: 'status', content: 'Reading the project' },
  { type: 'status', content: 'Writing the code' },
  { type: 'tool_use', content: 'Edit', filePath: 'packages/agent-core/src/scan.ts' },
  { type: 'diff', content: SAMPLE_PATCH, filePath: 'packages/agent-core/src/scan.ts' },
  { type: 'text', content: 'Callers now share one scan. The test covers two at once.' },
];

const mapCheckpoints = <T>(value: (id: SpecCheckpointId) => T) =>
  Object.fromEntries(SPEC_CHECKPOINTS.map(({ id }) => [id, value(id)])) as Record<SpecCheckpointId, T>;

function sampleSpec(missionId: string): MissionSpec {
  return {
    missionId,
    title: 'New mission',
    idea: '',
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

/** A greeting gets a greeting back, and settles nothing. */
const isSmallTalk = (text: string) => /^(hi|hey|hello|yo|thanks|thank you|how are you)\b.{0,24}$/i.test(text.trim());

function sampleReply(spec: MissionSpec, text: string): string {
  if (isSmallTalk(text)) return 'Hey, good to have you here. How is your day going? Whenever you feel like it, tell me what you have in mind.';
  const open = SPEC_CHECKPOINTS.find(({ id }) => id === spec.currentCheckpoint);
  if (!open || open.id === 'review') {
    return 'That settles it. You can lock the spec with the button above the message box, or still change something.';
  }
  return `That makes sense, I have it down. What are your thoughts on the next part: ${open.goal.toLowerCase()}?`;
}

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
    isMock: async () => false,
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
    {
      id: 'm-4',
      title: 'Print a readable error for a missing config file',
      workspacePath: 'C:/dev/orbital-cli',
      worktreePath: null,
      stage: 'ship',
      status: 'completed',
      createdAt: now - 1000 * 60 * 60 * 24 * 6,
      updatedAt: now - 1000 * 60 * 30,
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
    [
      'm-4',
      [{ id: 301, missionId: 'm-4', kind: 'created', createdAt: now - 1000 * 60 * 60 * 24 * 6 }],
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
  const talks = new Map<string, MentorMessage[]>();
  /** Missions whose reply the user has stopped. Null is the conversation without a mission. */
  const cancelledReplies = new Set<string | null>();
  const tokens = { mentor: 6200, agent: 18_640, bot: 1240 };

  /** Waits as long as a reply takes, and rejects when the user stops it. */
  async function writeReply(missionId: string | null, persona: keyof typeof tokens): Promise<void> {
    cancelledReplies.delete(missionId);
    await delay(1500);
    if (cancelledReplies.has(missionId)) throw new Error('The message was cancelled.');
    tokens[persona] += 1240;
  }

  function say(missionId: string, role: MentorMessage['role'], text: string): void {
    talks.get(missionId)?.push({ role, text, id: nextEventId++, createdAt: Date.now() });
  }

  /** The user's message and the mentor's reply, and what they settle. */
  function exchange(missionId: string, text: string): MissionSpec {
    const { execution } = requireMission(missionId);
    const before = execution.spec ?? sampleSpec(missionId);
    const spec = isSmallTalk(text) ? before : answerCheckpoint({ ...before, idea: before.idea || text }, text);
    execution.spec = spec;
    say(missionId, 'user', text);
    say(missionId, 'mentor', sampleReply(spec, text));
    return spec;
  }

  function openTalk({ id }: MissionSession, text: string): void {
    executions.set(id, {
      missionId: id,
      spec: null,
      buildEngine: null,
      runs: [],
      events: [],
      worktree: null,
      built: false,
      verifyResults: null,
      verified: false,
    });
    talks.set(id, []);
    exchange(id, text);
  }

  for (const mission of missions) {
    openTalk(mission, mission.title);
    if (mission.stage === 'plan') continue;
    const { execution } = requireMission(mission.id);
    let spec = execution.spec ?? sampleSpec(mission.id);
    for (const { goal } of SPEC_CHECKPOINTS) spec = answerCheckpoint(spec, goal);
    execution.spec = { ...spec, title: mission.title, lockedAt: now - 1000 * 60 * 20 };
    execution.buildEngine = {
      config: { engine: 'managed-api' },
      grant: {
        missionId: mission.id,
        engine: 'managed-api',
        allowWorkspaceRW: true,
        allowGitWorktree: true,
        allowTerminal: true,
        grantedAt: now - 1000 * 60 * 18,
      },
    };
    execution.built = mission.stage === 'verify';
    if (execution.built) execution.worktree = worktreeOf(mission.id);
  }

  /** Builds from before the page was opened: the mission, how many minutes ago, and the result. */
  const PAST_RUNS: [string, number, RunStatus][] = [
    ['m-4', 60 * 24 * 5, 'failed'],
    ['m-4', 60 * 24 * 5 - 30, 'succeeded'],
    ['m-4', 60 * 24 * 3, 'cancelled'],
    ['m-4', 60 * 24 * 3 - 10, 'succeeded'],
    ['m-4', 60 * 24, 'succeeded'],
    ['m-3', 150, 'succeeded'],
    ['m-1', 12, 'failed'],
  ];
  for (const [missionId, minutesAgo, status] of PAST_RUNS) {
    const startedAt = now - 1000 * 60 * minutesAgo;
    requireMission(missionId).execution.runs.push({
      id: `run-${startedAt}`,
      missionId,
      runnerId: 'managed-api',
      stage: 'build',
      status,
      startedAt,
      endedAt: startedAt + 1000 * 140,
    });
  }

  function sessionOf(missionId: string): MentorSession {
    const { mission, execution } = requireMission(missionId);
    const messages = talks.get(missionId);
    if (!execution.spec || !messages) throw new Error('This mission has no spec.');
    return structuredClone({ mission, spec: execution.spec, markdown: sampleMarkdown(execution.spec), messages });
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

    return {
      timestamp: Date.now(),
      cpuLoadPercent: Math.round(18 + (isIris ? 14 : 9) + wave * 7),
      ramTotalBytes: ramTotal,
      ramFreeBytes: ramFree,
      gpuLoadPercent: isNvidia ? Math.round(6 + Math.abs(wave) * 11) : null,
      vramUsedBytes: isNvidia ? Math.round((1.8 + Math.abs(wave) * 0.4) * GiB) : null,
      inputTokens: 0,
      outputTokens: 0,
      tokensPerSecond: null,
      latencyMs: null,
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

    async getTokenUsage() {
      const total = tokens.mentor + tokens.agent + tokens.bot;
      return {
        sessionInputTokens: Math.round(total * 0.8),
        sessionOutputTokens: Math.round(total * 0.2),
        dailyTotalTokens: total,
        byPersona: { ...tokens },
        remainingBalance: null,
      };
    },

    async cancelSite() {},
    async generateSite() { throw new Error('Open the desktop app to generate a website.'); },
    async getOverview() {
      await delay(80);
      return structuredClone({
        missions: missions.map(({ id, stage, status }) => {
          const { spec, buildEngine, runs, built, verifyResults } = requireMission(id).execution;
          const attention = attentionOf({
            stage,
            status,
            specLocked: spec !== null && spec.lockedAt !== null,
            readyToLock: spec !== null && isReadyToLock(spec),
            lastSpeaker: talks.get(id)?.at(-1)?.role ?? null,
            buildAllowed: buildEngine !== null,
            lastRun: runs.at(-1)?.status ?? null,
            built,
            checks: verifyResults === null ? 'none' : verifyResults.every(({ passed }) => passed) ? 'passed' : 'failed',
          });
          return { missionId: id, attention };
        }),
        runs: [...executions.values()].flatMap(({ runs }) => runs).sort((a, b) => b.startedAt - a.startedAt),
      });
    },

    async getRunRecord(runId) {
      await delay(80);
      const execution = [...executions.values()].find(({ runs }) => runs.some(({ id }) => id === runId));
      if (!execution) throw new Error('That run does not exist.');
      const order = eventsByMission
        .get(execution.missionId)
        ?.find((event) => event.kind === 'order' && event.runId === runId);
      return structuredClone({
        dispatch: order?.kind === 'order' ? order.dispatch : null,
        events: execution.events.filter((event) => event.runId === runId),
      });
    },

    async listDecisions() {
      await delay(80);
      return missions
        .flatMap(({ id }) => {
          const { spec } = requireMission(id).execution;
          if (spec === null) return [];
          return SPEC_CHECKPOINTS.flatMap(({ id: checkpointId }) => {
            const { decisions, completedAt } = spec.checkpoints[checkpointId];
            if (completedAt === null || checkpointId === 'review') return [];
            return [{ missionId: id, checkpointId, decisions: [...decisions], completedAt }];
          });
        })
        .sort((a, b) => b.completedAt - a.completedAt);
    },

    /** Today is what `getTokenUsage` says. The days before it follow a fixed pattern. */
    async getUsageHistory(range) {
      await delay(80);
      return recentDays(range, Date.now())
        .slice(0, -1)
        .flatMap((day, index) =>
          FUSE_PERSONA_IDS.flatMap((persona, place) => {
            const share = index === range - 1 ? 1 : ((index * 7 + place * 5) % 9) / 8;
            const total = Math.round(tokens[persona] * share);
            if (total === 0) return [];
            const missionId = missions[(index + place) % (missions.length + 1)]?.id ?? null;
            const outputTokens = Math.round(total * 0.2);
            return [{ day, persona, missionId, answers: 1 + ((index + place) % 6), inputTokens: total - outputTokens, outputTokens }];
          }),
        );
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

    async startMentor({ text, workspacePath }) {
      await writeReply(null, 'mentor');
      const timestamp = Date.now();
      const mission: MissionSession = {
        id: `m-${timestamp}`,
        title: 'New mission',
        workspacePath,
        worktreePath: null,
        stage: 'plan',
        status: 'active',
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      missions = [mission, ...missions];
      addEvent(mission.id, { kind: 'created', createdAt: timestamp });
      openTalk(mission, text);
      return sessionOf(mission.id);
    },
    async getMentorSession(missionId) {
      await delay(80);
      return sessionOf(missionId);
    },
    async sendMentorMessage({ missionId, text }) {
      await writeReply(missionId, 'mentor');
      const { mission } = requireMission(missionId);
      const stage = isStageSpecified(exchange(missionId, text), 'plan') ? 'spec' : 'plan';
      if (stage !== mission.stage) {
        addEvent(missionId, { kind: 'stage-changed', from: mission.stage, to: stage, createdAt: Date.now() });
        updateMission(missionId, { stage });
      }
      return sessionOf(missionId);
    },
    async cancelReply(missionId) {
      cancelledReplies.add(missionId);
    },
    async lockSpec(missionId) {
      await delay(200);
      const { spec } = sessionOf(missionId);
      if (!isReadyToLock(spec)) throw new Error('Finish every checkpoint first.');
      requireMission(missionId).execution.spec = { ...spec, lockedAt: Date.now() };
      addEvent(missionId, { kind: 'spec-locked', createdAt: Date.now() });
      return sessionOf(missionId);
    },
    async grantEnginePermission({ missionId, permissions }) {
      await delay(400);
      const { mission, execution } = requireMission(missionId);
      const grant = { ...permissions, missionId, engine: 'managed-api' as const, grantedAt: Date.now() };
      execution.buildEngine = { config: { engine: 'managed-api' }, grant };
      addEvent(missionId, { kind: 'engine-granted', grant, createdAt: Date.now() });
      if (mission.stage !== 'spec') return mission;
      addEvent(missionId, { kind: 'stage-changed', from: 'spec', to: 'build', createdAt: Date.now() });
      return updateMission(missionId, { stage: 'build' });
    },
    async sendDirectorOrder({ missionId, order, startsBuild }) {
      const { execution } = requireMission(missionId);
      if (!execution.buildEngine) throw new Error('Allow the build first.');
      await writeReply(missionId, 'agent');
      if (!startsBuild && (isSmallTalk(order) || order.trim().endsWith('?'))) {
        const reply = 'Sure. The spec is locked, so I know what to build. Tell me to start, or tell me what matters most to you.';
        addEvent(missionId, { kind: 'message', text: order, createdAt: Date.now() });
        addEvent(missionId, { kind: 'reply', persona: 'agent', text: reply, createdAt: Date.now() });
        return { dispatched: false, reply };
      }
      const startedAt = Date.now();
      const run: AgentRun = {
        id: `run-${startedAt}`,
        missionId,
        runnerId: 'managed-api',
        stage: 'build',
        status: 'running',
        startedAt,
        endedAt: null,
      };
      const dispatch = {
        order,
        summary: 'I am going to share one hardware scan between callers, and cover it with a test.',
        enginePrompt: `You are the builder for this mission.\n\n## Order\n${order}\n\n## Locked spec\n${execution.spec ? sampleMarkdown(execution.spec) : ''}`,
        engine: 'managed-api' as const,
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

    async sendMissionMessage({ missionId, text }) {
      await writeReply(missionId, 'bot');
      const persona = STAGE_PERSONAS[requireMission(missionId).mission.stage];
      const reply = 'Happy to help. The checks install the packages, then run the typecheck and the tests.';
      addEvent(missionId, { kind: 'message', text, createdAt: Date.now() });
      addEvent(missionId, { kind: 'reply', persona, text: reply, createdAt: Date.now() });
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
