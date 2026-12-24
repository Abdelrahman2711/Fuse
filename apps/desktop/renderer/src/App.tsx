import {
  type AgentNode,
  type BuildEngineType,
  type HardwareProfile,
  type LifecycleStage,
  type LocalEngineStatus,
  type MissionSession,
  type OpenCodeStatus,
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
import { LeftRail, type SystemStatus } from './components/LeftRail.tsx';
import { SettingsDrawer } from './components/SettingsDrawer.tsx';
import { SignIn } from './components/SignIn.tsx';
import { BuildEngineGate } from './components/engine-gate/BuildEngineGate.tsx';
import { StageGate } from './components/execution/StageGate.tsx';
import { IdeaScreen } from './components/mentor/IdeaScreen.tsx';
import { MentorConversation } from './components/mentor/MentorConversation.tsx';
import { engineName, listMentorEngines, localBrainFit } from './lib/engines.ts';
import { formatIpcError, missionLabel, missionTitle, stageState } from './lib/format.ts';
import {
  type FuseClient,
  type MockHardwarePreset,
  loadFuseClient,
} from './lib/fuseClient.ts';
import { type Account, useAuth } from './lib/useAuth.ts';
import { useManagedApi } from './lib/useManagedApi.ts';
import { useMentor } from './lib/useMentor.ts';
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
        startWithIdea={auth.isNew}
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
  /** True right after a sign-in. Later starts ask for an idea only when there is no mission. */
  startWithIdea: boolean;
  onSignOut: () => void;
  onControlWindow: (action: WindowAction) => void;
}

/** Everything after sign-in: the idea of a new mission, and the two-pane workspace. */
function CommandCenter({ client, account, startWithIdea, onSignOut, onControlWindow }: CommandCenterProps) {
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
  const [openCode, setOpenCode] = useState<OpenCodeStatus | null>(null);
  const [checkingOpenCode, setCheckingOpenCode] = useState(false);

  /** Null until the first look at the missions, which decides whether Fuse opens with the idea screen. */
  const [ideaOpen, setIdeaOpen] = useState<boolean | null>(startWithIdea || null);
  /** The idea in progress. The command dock and the idea screen share it. */
  const [startDraft, setStartDraft] = useState('');
  /** The mission whose approved engine the user wants to replace. */
  const [changingEngineOf, setChangingEngineOf] = useState<string | null>(null);
  const [granting, setGranting] = useState<BuildEngineType | null>(null);
  /** A finished stage that is open for reading. */
  const [inspected, setInspected] = useState<{ missionId: string; stage: LifecycleStage } | null>(null);

  const drawerRef = useRef<HTMLElement | null>(null);
  const settingsRef = useRef<HTMLElement | null>(null);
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
      setIdeaOpen((open) => open ?? list.length === 0);
    } catch (reason: unknown) {
      setMissionsError(formatIpcError(reason));
      setIdeaOpen((open) => open ?? false);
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
  const mentor = useMentor(client.api, selectedMissionId, handleMissionChange);
  const managedApi = useManagedApi(client.api.managedApi);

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

  const refreshBranches = useCallback(() => {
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
  }, [client]);

  // The branch changes in a terminal or an editor, so read it again when the user comes back.
  useEffect(() => {
    window.addEventListener('focus', refreshBranches);
    return () => window.removeEventListener('focus', refreshBranches);
  }, [refreshBranches]);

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

  async function handleStart(idea: string, workspacePath: string): Promise<void> {
    const { mission } = await client.api.startMentor({ title: missionTitle(idea), idea, workspacePath });
    setMissions((prev) => [mission, ...prev]);
    setSelectedMissionId(mission.id);
    setStartDraft('');
    setIdeaOpen(false);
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

  const selectedMission = missions.find((m) => m.id === selectedMissionId) ?? null;
  const buildEngine = view?.execution.buildEngine ?? null;
  const screen = chooseScreen();

  /** What the canvas shows for the open mission. The main process enforces the same order. */
  function chooseScreen(): 'start' | 'talk' | 'gate' | 'work' {
    if (!selectedMission) return 'start';
    // A mission that was finished before Fuse had specs has only its record.
    if (selectedMission.status === 'completed') return 'work';
    if (mentor.session === null || mentor.session.spec.lockedAt === null) return 'talk';
    if (view === null) return 'work';
    return buildEngine === null || changingEngineOf === selectedMission.id ? 'gate' : 'work';
  }

  const checkOpenCode = useCallback(async () => {
    setCheckingOpenCode(true);
    try {
      setOpenCode(await client.api.checkOpenCode());
    } catch {
      setOpenCode(null);
    } finally {
      setCheckingOpenCode(false);
    }
  }, [client]);

  // The gate shows what is on this PC now. This looks at PATH and at Ollama's address, and starts nothing.
  useEffect(() => {
    if (screen !== 'gate') return;
    void checkOpenCode();
    void loadEngineStatus(client);
  }, [screen, checkOpenCode, client, loadEngineStatus]);

  /** `prefix` starts the idea, unless the user has already written one. */
  function handleOpenIdea(prefix = ''): void {
    if (prefix) setStartDraft((draft) => (draft.trim() === '' || draft.endsWith(': ') ? prefix : draft));
    setIdeaOpen(true);
  }

  if (ideaOpen === null) return loading;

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
  const spec = mentor.session?.spec ?? null;
  // At the engine gate, the locked spec can be read too.
  const canInspect = (wanted: LifecycleStage, mission: MissionSession) =>
    stageState(wanted, mission) === 'done' || (wanted === 'spec' && screen === 'gate');
  const inspectedStage =
    selectedMission && inspected?.missionId === selectedMission.id && canInspect(inspected.stage, selectedMission)
      ? inspected.stage
      : null;
  const inspectStage = (next: LifecycleStage | null) =>
    setInspected(selectedMission && next && { missionId: selectedMission.id, stage: next });
  const readsTalk = spec !== null && (inspectedStage === 'plan' || inspectedStage === 'spec');
  const activeRun = view?.execution.runs.find((run) => run.status === 'running') ?? null;
  const branch = view?.execution.worktree?.branchName ?? activeWorkspace?.branch ?? null;
  const engineLabel = screen === 'work' && stage === 'build' && buildEngine ? engineName(buildEngine.config) : null;
  const mentorEngines = listMentorEngines(agents, engine, managedApi.keys);

  function describeSend(): string {
    if (selectedMission === null) return 'Opens a new mission';
    if (activeRun) return `${engineLabel ?? 'The engine'} is working`;
    if (activity === 'starting' && buildEngine?.config.engine === 'managed-api') return 'The Director is planning';
    return engineLabel ? `Runs ${engineLabel}` : 'Saves a note';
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
      {ideaOpen && (
        <IdeaScreen
          idea={startDraft}
          onChangeIdea={setStartDraft}
          workspaces={workspaces}
          initialWorkspacePath={activeWorkspace?.path ?? null}
          onAddWorkspace={handleAddWorkspace}
          onStart={handleStart}
          onLeave={() => setIdeaOpen(false)}
          onControlWindow={onControlWindow}
        />
      )}
      {/* Hidden and not removed, so drafts and running engines stay as they are behind the idea screen. */}
      <div hidden={ideaOpen} className="grid h-full grid-cols-[248px_minmax(0,1fr)]">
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
          onOpenNewMission={() => handleOpenIdea()}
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
            inspectedStage={inspectedStage}
            onInspectStage={inspectStage}
            telemetry={telemetry}
            hardware={hardware}
            engine={engine}
            hardwareFailed={Boolean(hardwareError || engineError)}
            usage={managedApi.keys?.length || managedApi.usage?.dailyTotalTokens ? managedApi.usage : null}
            onOpenUsage={() => settingsRef.current?.showPopover()}
            onControlWindow={onControlWindow}
          />

          {selectedMission && spec && mentor.session && (screen === 'talk' || readsTalk) ? (
            <div className="min-h-0 flex-1">
              <MentorConversation
                session={mentor.session}
                readOnlyStage={inspectedStage === 'plan' || inspectedStage === 'spec' ? inspectedStage : null}
                draft={mentor.draft}
                onChangeDraft={mentor.changeDraft}
                onSend={mentor.send}
                pendingText={mentor.pending}
                busy={mentor.busy}
                onCancel={mentor.cancel}
                engineOptions={mentorEngines}
                onChooseEngine={(chosen) =>
                  mentor.chooseEngine(mentorEngines.find((option) => option.engine === chosen)?.config ?? null)
                }
                onLock={mentor.lock}
                error={mentor.error}
              />
            </div>
          ) : screen === 'talk' ? (
            <div className={`flex-1 px-4 pt-8 ${COLUMN}`}>
              {mentor.loadError ? (
                <ErrorNote message={`Could not open the conversation: ${mentor.loadError}`} onRetry={mentor.reload} />
              ) : (
                <p role="status" className="text-dim">
                  Loading
                </p>
              )}
            </div>
          ) : selectedMission && screen === 'gate' ? (
            <div className="min-h-0 flex-1">
              <BuildEngineGate
                key={selectedMission.id}
                title={selectedMission.title}
                suggestedCommand={agents.some(({ id, status }) => id === 'claude' && status !== 'offline') ? 'claude' : ''}
                openCode={openCode}
                checkingOpenCode={checkingOpenCode}
                onCheckOpenCode={() => void checkOpenCode()}
                hardware={hardware}
                ollama={engine?.runtimes.ollama ?? null}
                localBrain={engine && localBrainFit(engine)}
                apiKeys={managedApi.keys}
                onViewSpec={() => inspectStage('spec')}
                onGrant={(config, permissions) => {
                  setGranting(config.engine);
                  void actions.grant(config, permissions).then((granted) => {
                    setGranting(null);
                    if (!granted) return;
                    setChangingEngineOf(null);
                    refreshBranches();
                  });
                }}
                granting={activity === 'granting' ? granting : null}
                error={actionError}
              />
            </div>
          ) : (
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
              onStartMission={handleOpenIdea}
            />
          )}

          {selectedMission && (inspectedStage || (screen === 'gate' && buildEngine)) && (
            <div className="shrink-0 px-6 pt-2 pb-6">
              <section aria-label="Finished stage" className={`card flex items-center gap-2 p-2 pl-4 ${COLUMN}`}>
                <p role="status" className="mr-auto text-dim">
                  {inspectedStage
                    ? `${STAGE_LABELS[inspectedStage]} is done. You can read it here, not change it`
                    : buildEngine && `${engineName(buildEngine.config)} stays the engine until you approve another one`}
                </p>
                <button
                  type="button"
                  onClick={() => (inspectedStage ? setInspected(null) : setChangingEngineOf(null))}
                  className="btn"
                >
                  {inspectedStage && screen === 'gate' ? 'Back to the build engines' : `Back to ${STAGE_LABELS[stage]}`}
                </button>
              </section>
            </div>
          )}
          {/* Hidden and not removed, so a commit message or a note in progress is still there afterwards. */}
          <div
            hidden={inspectedStage !== null || screen === 'talk' || screen === 'gate'}
            className="contents"
          >
            {selectedMission && view && (
              <StageGate
                key={selectedMission.id}
                mission={selectedMission}
                view={view}
                activity={activity}
                error={actionError}
                actions={actions}
              />
            )}

            <CommandDock
              mission={selectedMission}
              engine={engineLabel}
              onChangeEngine={() => setChangingEngineOf(selectedMissionId)}
              branch={branch}
              hint={describeSend()}
              startDraft={startDraft}
              onChangeStartDraft={setStartDraft}
              onStartMission={() => handleOpenIdea()}
              onSend={(text) => (engineLabel ? actions.order(text) : actions.note(text))}
              busy={activity !== null}
              running={activeRun !== null}
              stopping={activity === 'stopping'}
              onStop={() => {
                if (activeRun) void actions.stop(activeRun.id);
              }}
            />
          </div>
        </div>

        <SettingsDrawer drawerRef={settingsRef} managedApi={managedApi} />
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
