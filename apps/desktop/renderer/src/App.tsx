import {
  type AgentNode,
  type CreateMissionInput,
  type HardwareProfile,
  type LifecycleStage,
  type LocalEngineStatus,
  type MissionSession,
  STAGE_LABELS,
  type TelemetrySnapshot,
  type WindowAction,
  type Workspace,
} from '@fuse/shared';
import { LucideProvider } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CanvasHeader } from './components/CanvasHeader.tsx';
import { CenterCanvas, COLUMN } from './components/CenterCanvas.tsx';
import { CommandDock } from './components/CommandDock.tsx';
import { ErrorNote } from './components/ErrorNote.tsx';
import { HardwareDrawer } from './components/HardwareDrawer.tsx';
import { Intake } from './components/Intake.tsx';
import { LeftRail, type SystemStatus } from './components/LeftRail.tsx';
import { SignIn } from './components/SignIn.tsx';
import { StageGate } from './components/execution/StageGate.tsx';
import { formatIpcError, missionLabel, stageState } from './lib/format.ts';
import {
  type FuseClient,
  type MockHardwarePreset,
  loadFuseClient,
} from './lib/fuseClient.ts';
import { listRunners, runnerBlocker } from './lib/runners.ts';
import { type Account, useAuth } from './lib/useAuth.ts';
import { useMission } from './lib/useMission.ts';

const loading = (
  <p role="status" className="app-drag-region flex h-full items-center justify-center text-dim">
    Loading
  </p>
);

/** Connects to the main process, and lets no one past sign-in without an account. */
export function App() {
  const [client, setClient] = useState<FuseClient | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const { state: auth, signIn, cancelSignIn, signOut } = useAuth(client?.api.auth ?? null);

  // Load real window.fuse or DEV-only dynamic mock.
  useEffect(() => {
    let active = true;
    loadFuseClient()
      .then((loaded) => {
        if (active) setClient(loaded);
      })
      .catch((reason: unknown) => {
        if (active) setBootError(formatIpcError(reason));
      });
    return () => {
      active = false;
    };
  }, []);

  function renderScreen() {
    if (bootError) {
      return (
        <div className="flex h-full items-center justify-center p-6">
          <div className="card w-full max-w-md p-4">
            <ErrorNote message={`Fuse could not start: ${bootError}`} />
          </div>
        </div>
      );
    }
    if (!client || auth.status === 'loading') return loading;
    const controlWindow = (action: WindowAction) => void client.api.controlWindow(action);
    if (auth.status === 'signed-out') {
      return (
        <SignIn
          state={auth}
          onSignIn={(provider) => void signIn(provider)}
          onCancel={cancelSignIn}
          onControlWindow={controlWindow}
        />
      );
    }
    return (
      <CommandCenter
        client={client}
        account={auth.account}
        startWithIntake={auth.isNew}
        onSignOut={() => void signOut()}
        onControlWindow={controlWindow}
      />
    );
  }

  return (
    <LucideProvider size={16} strokeWidth={1.5} className="shrink-0">
      {renderScreen()}
    </LucideProvider>
  );
}

interface CommandCenterProps {
  client: FuseClient;
  account: Account;
  /** True right after a sign-in. Later starts open the intake only when there is no mission. */
  startWithIntake: boolean;
  onSignOut: () => void;
  onControlWindow: (action: WindowAction) => void;
}

/** Everything after sign-in: the intake of a new mission, and the two-pane workspace. */
function CommandCenter({ client, account, startWithIntake, onSignOut, onControlWindow }: CommandCenterProps) {
  const [mockPreset, setMockPreset] = useState<MockHardwarePreset>(client.getMockPreset?.() ?? 'intel-iris-xe');

  // Independent panel states so one failed call never blanks the command center.
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspacesLoading, setWorkspacesLoading] = useState(true);
  const [workspacesError, setWorkspacesError] = useState<string | null>(null);
  const [selectedWorkspacePath, setSelectedWorkspacePath] = useState('');
  const [addingWorkspace, setAddingWorkspace] = useState(false);

  const [missions, setMissions] = useState<MissionSession[]>([]);
  const [missionsLoading, setMissionsLoading] = useState(true);
  const [missionsError, setMissionsError] = useState<string | null>(null);
  const [selectedMissionId, setSelectedMissionId] = useState<string | null>(null);

  const [agents, setAgents] = useState<AgentNode[]>([]);
  const [agentsLoading, setAgentsLoading] = useState(true);
  const [agentsError, setAgentsError] = useState<string | null>(null);

  const [hardware, setHardware] = useState<HardwareProfile | null>(null);
  const [hardwareScanning, setHardwareScanning] = useState(false);
  const [hardwareError, setHardwareError] = useState<string | null>(null);

  const [engine, setEngine] = useState<LocalEngineStatus | null>(null);
  const [engineLoading, setEngineLoading] = useState(true);
  const [engineError, setEngineError] = useState<string | null>(null);

  const [engineSwitching, setEngineSwitching] = useState(false);
  const [engineSwitchError, setEngineSwitchError] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);
  const [chosenRunnerId, setChosenRunnerId] = useState<string | null>(null);

  /** Null until the first look at the missions, which decides whether Fuse opens with the intake. */
  const [intakeOpen, setIntakeOpen] = useState<boolean | null>(startWithIntake || null);
  /** The idea in progress. The command dock and the intake share it. */
  const [startDraft, setStartDraft] = useState('');
  /** A finished stage that is open for reading. */
  const [inspected, setInspected] = useState<{ missionId: string; stage: LifecycleStage } | null>(null);

  const drawerRef = useRef<HTMLElement | null>(null);
  const engineSectionRef = useRef<HTMLElement | null>(null);

  const loadWorkspaces = useCallback(async (activeClient: FuseClient) => {
    setWorkspacesLoading(true);
    setWorkspacesError(null);
    try {
      const list = await activeClient.api.listWorkspaces();
      setWorkspaces(list);
    } catch (reason: unknown) {
      setWorkspacesError(formatIpcError(reason));
    } finally {
      setWorkspacesLoading(false);
    }
  }, []);

  const loadMissions = useCallback(async (activeClient: FuseClient) => {
    setMissionsLoading(true);
    setMissionsError(null);
    try {
      const list = await activeClient.api.listMissions();
      setMissions(list);
      setIntakeOpen((open) => open ?? list.length === 0);
    } catch (reason: unknown) {
      setMissionsError(formatIpcError(reason));
      setIntakeOpen((open) => open ?? false);
    } finally {
      setMissionsLoading(false);
    }
  }, []);

  const loadAgents = useCallback(async (activeClient: FuseClient) => {
    setAgentsLoading(true);
    setAgentsError(null);
    try {
      const list = await activeClient.api.listAgents();
      setAgents(list);
    } catch (reason: unknown) {
      setAgentsError(formatIpcError(reason));
    } finally {
      setAgentsLoading(false);
    }
  }, []);

  const loadEngineStatus = useCallback(async (activeClient: FuseClient) => {
    setEngineLoading(true);
    setEngineError(null);
    try {
      const status = await activeClient.api.getLocalEngineStatus();
      setEngine(status);
    } catch (reason: unknown) {
      setEngineError(formatIpcError(reason));
    } finally {
      setEngineLoading(false);
    }
  }, []);

  const runHardwareScan = useCallback(
    async (activeClient: FuseClient, refreshDependents: boolean) => {
      setHardwareScanning(true);
      setHardwareError(null);
      try {
        const profile = await activeClient.api.scanHardware();
        setHardware(profile);
        if (refreshDependents) {
          await Promise.all([loadEngineStatus(activeClient), loadAgents(activeClient)]);
        }
      } catch (reason: unknown) {
        setHardwareError(formatIpcError(reason));
      } finally {
        setHardwareScanning(false);
      }
    },
    [loadAgents, loadEngineStatus],
  );

  /** The list and the squad follow the mission that is open. A failed refresh keeps what is shown. */
  const handleMissionChange = useCallback(
    (updated: MissionSession | null) => {
      if (updated) {
        setMissions((prev) => prev.map((known) => (known.id === updated.id ? updated : known)));
        return;
      }
      client.api.listMissions().then(setMissions, () => {});
      client.api.listAgents().then(setAgents, () => {});
    },
    [client],
  );
  const { view, loadError, reload, activity, actionError, live, actions } = useMission(
    client.api,
    selectedMissionId,
    handleMissionChange,
  );

  // Initial data hydration + telemetry subscription with guaranteed cleanup.
  useEffect(() => {
    const unsubscribe = client.api.onTelemetry((snapshot) => {
      setTelemetry(snapshot);
    });

    void loadWorkspaces(client);
    void loadMissions(client);
    void runHardwareScan(client, false);
    void loadEngineStatus(client);
    void loadAgents(client);

    return () => {
      unsubscribe();
    };
  }, [client, loadAgents, loadEngineStatus, loadMissions, loadWorkspaces, runHardwareScan]);

  // The branch changes in a terminal or an editor, so read it again when the user comes back.
  useEffect(() => {
    const refreshBranches = () => {
      client.api.listWorkspaces().then(
        (list) =>
          setWorkspaces((prev) =>
            prev.map((known) => ({
              ...known,
              branch: list.find(({ path }) => path === known.path)?.branch ?? null,
            })),
          ),
        () => {
          // The last known branch stays. The next focus tries again.
        },
      );
    };
    window.addEventListener('focus', refreshBranches);
    return () => window.removeEventListener('focus', refreshBranches);
  }, [client]);

  const handleAddWorkspace = useCallback(async (): Promise<Workspace | null> => {
    setAddingWorkspace(true);
    setWorkspacesError(null);
    try {
      const added = await client.api.addWorkspace();
      if (!added) return null;
      setWorkspaces((prev) => [added, ...prev.filter((w) => w.path !== added.path)]);
      setSelectedWorkspacePath(added.path);
      return added;
    } catch (reason: unknown) {
      const message = formatIpcError(reason);
      setWorkspacesError(message);
      throw new Error(message);
    } finally {
      setAddingWorkspace(false);
    }
  }, [client]);

  /** Shows the workspace's start screen. */
  const handleOpenWorkspace = useCallback((path: string) => {
    setSelectedWorkspacePath(path);
    setSelectedMissionId(null);
  }, []);

  const handleAddWorkspaceQuiet = useCallback(() => {
    handleAddWorkspace().then(
      (added) => {
        if (added) handleOpenWorkspace(added.path);
      },
      () => {
        // Error is already stored in workspacesError for inline display.
      },
    );
  }, [handleAddWorkspace, handleOpenWorkspace]);

  async function handleLaunch(input: CreateMissionInput): Promise<void> {
    const created = await client.api.createMission(input);
    setMissions((prev) => [created, ...prev]);
    setSelectedMissionId(created.id);
    setStartDraft('');
    setIntakeOpen(false);
  }

  const handleRescanHardware = useCallback(() => {
    if (hardwareScanning) return;
    void runHardwareScan(client, true);
  }, [client, hardwareScanning, runHardwareScan]);

  const handleChangeMockPreset = useCallback(
    (preset: MockHardwarePreset) => {
      client.setMockPreset?.(preset);
      setMockPreset(preset);
      void runHardwareScan(client, true);
    },
    [client, runHardwareScan],
  );

  const handleRefreshEngine = useCallback(() => {
    void loadEngineStatus(client);
    void loadAgents(client);
  }, [client, loadAgents, loadEngineStatus]);

  const handleSwitchEngine = useCallback(
    async (on: boolean) => {
      setEngineSwitching(true);
      setEngineSwitchError(null);
      try {
        setEngine(await (on ? client.api.startLocalBrain() : client.api.stopLocalBrain()));
        void loadAgents(client);
      } catch (reason: unknown) {
        setEngineSwitchError(formatIpcError(reason));
      } finally {
        setEngineSwitching(false);
      }
    },
    [client, loadAgents],
  );

  const handleShowEngine = useCallback(() => {
    const drawer = drawerRef.current;
    if (!drawer) return;
    if (!drawer.matches(':popover-open')) drawer.showPopover();
    engineSectionRef.current?.scrollIntoView({ behavior: 'auto', block: 'nearest' });
    engineSectionRef.current?.focus({ preventScroll: true });
  }, []);

  /** `prefix` starts the idea, unless the user has already written one. */
  function handleOpenIntake(prefix = ''): void {
    if (prefix) setStartDraft((draft) => (draft.trim() === '' || draft.endsWith(': ') ? prefix : draft));
    setIntakeOpen(true);
  }

  if (intakeOpen === null) return loading;

  const selectedMission = missions.find((m) => m.id === selectedMissionId) ?? null;
  // An open mission decides the workspace. Otherwise it is the one picked, or the last one used.
  const activeWorkspacePath = selectedMission?.workspacePath ?? selectedWorkspacePath;
  const activeWorkspace =
    workspaces.find((w) => w.path === activeWorkspacePath) ?? workspaces[0] ?? null;
  const visibleMissions = activeWorkspace
    ? missions.filter((m) => m.workspacePath === activeWorkspace.path)
    : missions;

  async function handleDeleteMission(id: string): Promise<void> {
    const index = visibleMissions.findIndex((mission) => mission.id === id);
    const next = visibleMissions[index + 1] ?? visibleMissions[index - 1] ?? null;
    setMissions(await client.api.deleteMission(id));
    if (id === selectedMissionId) {
      // With no mission left here, the start screen of the same workspace follows.
      if (activeWorkspace) setSelectedWorkspacePath(activeWorkspace.path);
      setSelectedMissionId(next?.id ?? null);
    }
    void loadAgents(client);
  }

  async function handleDeleteWorkspace(path: string): Promise<void> {
    const index = workspaces.findIndex((workspace) => workspace.path === path);
    const next = workspaces[index + 1] ?? workspaces[index - 1] ?? null;
    setWorkspaces(await client.api.deleteWorkspace(path));
    setMissions((prev) => prev.filter(({ workspacePath }) => workspacePath !== path));
    if (path === activeWorkspace?.path) handleOpenWorkspace(next?.path ?? '');
    void loadAgents(client);
  }

  const stage = selectedMission?.stage ?? 'plan';
  const runs = view?.execution.runs ?? null;
  const inspectedStage =
    selectedMission &&
    inspected?.missionId === selectedMission.id &&
    stageState(inspected.stage, selectedMission, runs ?? []) === 'done'
      ? inspected.stage
      : null;
  const runners = listRunners(agents);
  const readyRunners = runners.filter((runner) => runnerBlocker(runner, stage) === null);
  const runner = readyRunners.find(({ id }) => id === chosenRunnerId) ?? readyRunners[0] ?? null;
  const planners = runners.filter((candidate) => runnerBlocker(candidate, 'plan') === null);
  const planner = planners.find(({ id }) => id === chosenRunnerId) ?? planners[0] ?? null;
  // The first look at the agents takes a few seconds. Until then, do not say that none is ready.
  const findingAgents = agentsLoading && agents.length === 0;
  const activeRun = view?.execution.runs.find((run) => run.status === 'running') ?? null;
  const takesRuns =
    selectedMission !== null &&
    selectedMission.status !== 'completed' &&
    (stage === 'plan' || stage === 'spec' || stage === 'build');

  // Every run starts in a worktree when the workspace is a git repository. A discard deletes it until the next run.
  const lastDiscard = view?.events.findLast(({ kind }) => kind === 'discarded')?.createdAt ?? 0;
  const worksInFolder =
    view !== null &&
    view.execution.worktree === null &&
    view.execution.runs.some(({ startedAt }) => startedAt > lastDiscard);
  const branch = view?.execution.worktree?.branchName ?? activeWorkspace?.branch ?? null;

  function describeSend(): string {
    if (selectedMission === null) return 'Opens a new mission';
    if (activeRun) return `${agents.find(({ id }) => id === activeRun.runnerId)?.name ?? 'The agent'} is working`;
    if (!takesRuns) return 'Saves a note';
    if (runner === null) return `${findingAgents ? 'Looking for agents' : 'No agent is ready'}. Saves a note`;
    if (stage === 'build') return worksInFolder ? 'Edits this folder' : 'Edits the worktree';
    return `Asks for a ${STAGE_LABELS[stage].toLowerCase()}`;
  }

  const hasPanelError = Boolean(
    workspacesError || missionsError || agentsError || hardwareError || engineError,
  );
  const systemStatus: SystemStatus = hasPanelError
    ? 'degraded'
    : hardwareScanning
      ? 'scanning'
      : 'ready';

  return (
    <>
      {intakeOpen && (
        <Intake
          api={client.api}
          idea={startDraft}
          onChangeIdea={setStartDraft}
          workspaces={workspaces}
          initialWorkspacePath={activeWorkspace?.path ?? null}
          onAddWorkspace={handleAddWorkspace}
          runners={runners}
          runner={planner}
          findingAgents={findingAgents}
          onChooseRunner={setChosenRunnerId}
          onLeave={() => setIntakeOpen(false)}
          onLaunch={handleLaunch}
          onControlWindow={onControlWindow}
        />
      )}
      {/* Hidden and not removed, so drafts and running agents stay as they are behind the intake. */}
      <div hidden={intakeOpen} className="grid h-full grid-cols-[248px_minmax(0,1fr)]">
        <LeftRail
          systemStatus={systemStatus}
          workspaces={workspaces}
          workspacesLoading={workspacesLoading}
          workspacesError={workspacesError}
          activeWorkspacePath={activeWorkspace?.path ?? null}
          addingWorkspace={addingWorkspace}
          onOpenWorkspace={handleOpenWorkspace}
          onAddWorkspace={handleAddWorkspaceQuiet}
          onDeleteWorkspace={handleDeleteWorkspace}
          onRetryWorkspaces={() => void loadWorkspaces(client)}
          missions={visibleMissions}
          missionsLoading={missionsLoading}
          missionsError={missionsError}
          selectedMissionId={selectedMissionId}
          onSelectMission={setSelectedMissionId}
          onDeleteMission={handleDeleteMission}
          onOpenNewMission={() => handleOpenIntake()}
          onRetryMissions={() => void loadMissions(client)}
          agents={agents}
          agentsLoading={agentsLoading}
          agentsError={agentsError}
          onRetryAgents={() => void loadAgents(client)}
          engine={engine}
          engineError={engineError}
          onShowEngine={handleShowEngine}
          account={account}
          onSignOut={onSignOut}
        />

        <div className="my-2 mr-2 flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-canvas shadow-specular">
          <CanvasHeader
            workspace={activeWorkspace}
            mission={selectedMission}
            missionLabel={selectedMission && missionLabel(selectedMission, missions)}
            onOpenWorkspace={() => {
              if (activeWorkspace) handleOpenWorkspace(activeWorkspace.path);
            }}
            runs={runs}
            inspectedStage={inspectedStage}
            onInspectStage={(next) =>
              setInspected(selectedMission && next && { missionId: selectedMission.id, stage: next })
            }
            telemetry={telemetry}
            hardware={hardware}
            engine={engine}
            hardwareFailed={Boolean(hardwareError || engineError)}
            onControlWindow={onControlWindow}
          />

          <CenterCanvas
            mission={selectedMission}
            inspectedStage={inspectedStage}
            branch={branch}
            agents={agents}
            view={view}
            loadError={loadError}
            onRetry={reload}
            live={live}
            activity={activity}
            addingWorkspace={addingWorkspace}
            onAddWorkspace={handleAddWorkspaceQuiet}
            onStartMission={handleOpenIntake}
          />

          {selectedMission && inspectedStage && (
            <div className="shrink-0 px-6 pb-6">
              <section aria-label="Finished stage" className={`card flex items-center gap-2 p-2 pl-4 ${COLUMN}`}>
                <p role="status" className="mr-auto text-dim">
                  {STAGE_LABELS[inspectedStage]} is done. You can read it here, not change it
                </p>
                <button type="button" onClick={() => setInspected(null)} className="btn">
                  Back to {STAGE_LABELS[stage]}
                </button>
              </section>
            </div>
          )}
          {/* Hidden and not removed, so a commit message or a note in progress is still there afterwards. */}
          <div hidden={inspectedStage !== null} className="contents">
            {selectedMission && view && !findingAgents && (
              <StageGate
                key={selectedMission.id}
                mission={selectedMission}
                view={view}
                activity={activity}
                error={actionError}
                worksInFolder={worksInFolder}
                planner={planner}
                builder={runners.find((candidate) => runnerBlocker(candidate, 'build') === null) ?? null}
                actions={actions}
              />
            )}

            <CommandDock
              mission={selectedMission}
              runners={runners}
              runner={selectedMission === null || takesRuns ? runner : null}
              onChooseRunner={setChosenRunnerId}
              branch={branch}
              hint={describeSend()}
              startDraft={startDraft}
              onChangeStartDraft={setStartDraft}
              onStartMission={() => handleOpenIntake()}
              onSend={(text) => (takesRuns && runner ? actions.run(runner.id, text) : actions.note(text))}
              busy={activity !== null}
              running={activeRun !== null}
              stopping={activity === 'stopping'}
              onStop={() => {
                if (activeRun) void actions.stop(activeRun.id);
              }}
            />
          </div>
        </div>

        <HardwareDrawer
          drawerRef={drawerRef}
          hardware={hardware}
          hardwareScanning={hardwareScanning}
          hardwareError={hardwareError}
          onRescanHardware={handleRescanHardware}
          engine={engine}
          engineLoading={engineLoading}
          engineError={engineError}
          onRefreshEngine={handleRefreshEngine}
          engineSwitching={engineSwitching}
          engineSwitchError={engineSwitchError}
          onSwitchEngine={(on) => void handleSwitchEngine(on)}
          engineSectionRef={engineSectionRef}
          telemetry={telemetry}
          mockControls={
            import.meta.env.DEV && client.isMock ? (
              <select
                aria-label="Mock hardware"
                value={mockPreset}
                onChange={(event) => handleChangeMockPreset(event.target.value as MockHardwarePreset)}
                className="field"
              >
                <option value="intel-iris-xe">Mock: Iris Xe</option>
                <option value="nvidia-rtx">Mock: RTX 4070</option>
                <option value="cpu-only">Mock: CPU only</option>
              </select>
            ) : null
          }
        />
      </div>
    </>
  );
}
