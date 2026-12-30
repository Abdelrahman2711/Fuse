import { forgetPreviews } from './lib/previewStorage.ts';
import {
  type FusePersonaId,
  type FuseSkillId,
  type HardwareProfile,
  type LifecycleStage,
  type MissionSession,
  STAGE_LABELS,
  STAGE_PERSONAS,
  type TelemetrySnapshot,
  type TokenUsageSummary,
  type WindowAction,
  type Workspace,
} from '@fuse/shared';
import { LucideProvider } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useOutbox } from './lib/useOutbox.ts';
import { CanvasHeader } from './components/CanvasHeader.tsx';
import { CenterCanvas, COLUMN } from './components/CenterCanvas.tsx';
import { CommandDock } from './components/CommandDock.tsx';
import { ErrorNote } from './components/ErrorNote.tsx';
import { HardwareDrawer } from './components/HardwareDrawer.tsx';
import { LeftRail, type SystemStatus } from './components/LeftRail.tsx';
import { SettingsDrawer } from './components/SettingsDrawer.tsx';
import { SignIn } from './components/SignIn.tsx';
import { BuildGate } from './components/engine-gate/BuildGate.tsx';
import { StageGate } from './components/execution/StageGate.tsx';
import { IdeaScreen } from './components/mentor/IdeaScreen.tsx';
import { MentorConversation } from './components/mentor/MentorConversation.tsx';
import { AgentsPage } from './components/pages/AgentsPage.tsx';
import { BrainPage } from './components/pages/BrainPage.tsx';
import { HomePage, type PersonaWork } from './components/pages/HomePage.tsx';
import { RunsPage } from './components/pages/RunsPage.tsx';
import { SkillsPage } from './components/pages/SkillsPage.tsx';
import { UsagePage } from './components/pages/UsagePage.tsx';
import { formatIpcError, missionLabel, stageState } from './lib/format.ts';
import {
  type FuseClient,
  type MockHardwarePreset,
  loadFuseClient,
} from './lib/fuseClient.ts';
import { PAGES, type Page } from './lib/pages.ts';
import { type Account, useAuth } from './lib/useAuth.ts';
import { useDrafts } from './lib/useDrafts.ts';
import { useMentor } from './lib/useMentor.ts';
import { useMission } from './lib/useMission.ts';
import { usePageData } from './lib/usePageData.ts';
import { usePersonas } from './lib/usePersonas.ts';

const loading = (
  <p role="status" className="app-drag-region flex h-full items-center justify-center text-dim">
    Loading
  </p>
);

/** Connects to the main process, and lets no one past sign-in without an account. */
export function App() {
  const [client, setClient] = useState<FuseClient | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const { state: auth, signIn, signInLocally, cancelSignIn, signOut } = useAuth(client?.api.auth ?? null);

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
          onLocalSignIn={signInLocally}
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
        demo={Boolean(signInLocally)}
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
  demo: boolean;
  client: FuseClient;
  account: Account;
  /** True right after a sign-in. Later starts ask for an idea only when there is no mission. */
  startWithIdea: boolean;
  onSignOut: () => void;
  onControlWindow: (action: WindowAction) => void;
}

/** Everything after sign-in: the idea of a new mission, and the two-pane workspace. */
function CommandCenter({ demo, client, account, startWithIdea, onSignOut, onControlWindow }: CommandCenterProps) {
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

  const [hardware, setHardware] = useState<HardwareProfile | null>(null);
  const [hardwareScanning, setHardwareScanning] = useState(false);
  const [hardwareError, setHardwareError] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);
  const [usage, setUsage] = useState<TokenUsageSummary | null>(null);
  const [usageError, setUsageError] = useState<string | null>(null);

  const [page, setPage] = useState<Page>('home');
  /** The skill that the Skills page shows. Other pages open it there. */
  const [skillId, setSkillId] = useState<FuseSkillId>('idea-shaping');

  /** Null until the first look at the missions, which decides whether Fuse opens with the idea screen. */
  const [ideaOpen, setIdeaOpen] = useState<boolean | null>(startWithIdea || null);
  /** The idea in progress. The command dock and the idea screen share it. */
  const [startDraft, setStartDraft] = useState('');
  /** A finished stage that is open for reading. */
  const [inspected, setInspected] = useState<{ missionId: string; stage: LifecycleStage } | null>(null);

  const canvasRef = useRef<HTMLDivElement | null>(null);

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

  const runHardwareScan = useCallback(async (activeClient: FuseClient) => {
    setHardwareScanning(true);
    setHardwareError(null);
    try {
      setHardware(await activeClient.api.scanHardware());
    } catch (reason: unknown) {
      setHardwareError(formatIpcError(reason));
    } finally {
      setHardwareScanning(false);
    }
  }, []);

  const refreshUsage = useCallback(() => {
    client.api.getTokenUsage().then(
      (next) => {
        setUsage(next);
        setUsageError(null);
      },
      // The last numbers stay. The next reply tries again.
      (reason: unknown) => setUsageError(formatIpcError(reason)),
    );
  }, [client]);

  /** The list and the token count follow the mission that is open. A failed refresh keeps what is shown. */
  const handleMissionChange = useCallback(
    (updated: MissionSession | null) => {
      refreshUsage();
      if (updated) setMissions((prev) => prev.map((known) => (known.id === updated.id ? updated : known)));
      else client.api.listMissions().then(setMissions, () => {});
    },
    [client, refreshUsage],
  );
  const { view, loadError, reload, activity, actionError, pendingText, answeringIn, live, actions } = useMission(
    client.api,
    selectedMissionId,
    handleMissionChange,
  );
  const drafts = useDrafts();
  const mentor = useMentor(client.api, selectedMissionId, drafts, handleMissionChange);
  const { data: overview, error: overviewError, reload: reloadOverview } = usePageData(client.api.getOverview, missions);
  const { personas, personaOf, rename, resetNames } = usePersonas(client.api.personas);
  const personaName = useCallback((id: FusePersonaId) => personaOf(id).customName, [personaOf]);

  // Initial data hydration + telemetry subscription with guaranteed cleanup.
  useEffect(() => {
    const unsubscribe = client.api.onTelemetry((snapshot) => {
      setTelemetry(snapshot);
    });

    void loadWorkspaces(client);
    void loadMissions(client);
    void runHardwareScan(client);
    refreshUsage();

    return () => {
      unsubscribe();
    };
  }, [client, loadMissions, loadWorkspaces, refreshUsage, runHardwareScan]);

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

  // The branch changes in a terminal or an editor, and "today" ends at midnight, so read both again when the user comes back.
  useEffect(() => {
    const refresh = () => {
      refreshBranches();
      refreshUsage();
    };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refreshBranches, refreshUsage]);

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
    setPage('mission');
  }, []);

  const handleOpenMission = useCallback((id: string) => {
    setSelectedMissionId(id);
    setPage('mission');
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

  async function handleStart(text: string, workspacePath: string): Promise<void> {
    const { mission } = await client.api.startMentor({ text, workspacePath });
    refreshUsage();
    setMissions((prev) => [mission, ...prev]);
    handleOpenMission(mission.id);
    setStartDraft('');
    setIdeaOpen(false);
  }

  const handleRescanHardware = useCallback(() => {
    if (hardwareScanning) return;
    void runHardwareScan(client);
  }, [client, hardwareScanning, runHardwareScan]);

  const handleChangeMockPreset = useCallback(
    (preset: MockHardwarePreset) => {
      client.setMockPreset?.(preset);
      setMockPreset(preset);
      void runHardwareScan(client);
    },
    [client, runHardwareScan],
  );

  const selectedMission = missions.find((m) => m.id === selectedMissionId) ?? null;
  const screen = chooseScreen();

  /** What the canvas shows for the open mission. The main process enforces the same order. */
  function chooseScreen(): 'start' | 'talk' | 'gate' | 'work' {
    if (!selectedMission) return 'start';
    // A mission that was finished before Fuse had specs has only its record.
    if (selectedMission.status === 'completed') return 'work';
    if (mentor.session === null || mentor.session.spec.lockedAt === null) return 'talk';
    if (view === null) return 'work';
    return view.execution.buildEngine === null ? 'gate' : 'work';
  }

  /** `prefix` starts the idea, unless the user has already written one. */
  function handleOpenIdea(prefix = ''): void {
    if (prefix) setStartDraft((draft) => (draft.trim() === '' || draft.endsWith(': ') ? prefix : draft));
    setIdeaOpen(true);
  }

  const stage = selectedMission?.stage ?? 'plan';
  const dock = useOutbox(drafts, selectedMission?.id ?? null, stage === 'build' ? actions.tellAgent : actions.tellBot);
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
    if (demo) forgetPreviews(id);
    if (id === selectedMissionId) {
      // With no mission left here, the start screen of the same workspace follows.
      if (activeWorkspace) setSelectedWorkspacePath(activeWorkspace.path);
      setSelectedMissionId(next?.id ?? null);
    }
  }

  async function handleDeleteWorkspace(path: string): Promise<void> {
    const index = workspaces.findIndex((workspace) => workspace.path === path);
    const next = workspaces[index + 1] ?? workspaces[index - 1] ?? null;
    setWorkspaces(await client.api.deleteWorkspace(path));
    setMissions((prev) => prev.filter(({ workspacePath }) => workspacePath !== path));
    if (path !== activeWorkspace?.path) return;
    setSelectedWorkspacePath(next?.path ?? '');
    setSelectedMissionId(null);
  }

  /** From a page. The keyboard follows into the canvas, because what had the focus is gone. */
  function handleOpenFromPage(missionId: string, text = ''): void {
    if (text) drafts.append(missionId, text);
    handleOpenMission(missionId);
    canvasRef.current?.focus();
  }

  function handleOpenSkill(id: FuseSkillId): void {
    setSkillId(id);
    setPage('skills');
  }

  const spec = mentor.session?.spec ?? null;
  // Before the build is allowed, the locked spec can be read too.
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
  const stagePersona = personaOf(STAGE_PERSONAS[stage]);
  const answering = pendingText !== null || activity === 'starting';

  /** Runs go on in missions that are not open, so look at every run that is not over. */
  const isBuilding =
    activeRun !== null ||
    Object.values(live).some((events) => !['done', 'error', undefined].includes(events.at(-1)?.type));
  const buildingIn = new Set(
    overview?.runs
      .filter(({ id, status }) => status === 'running' && !['done', 'error'].includes(live[id]?.at(-1)?.type ?? ''))
      .map(({ missionId }) => missionId),
  );
  const work: PersonaWork[] = missions.flatMap((mission): PersonaWork[] => {
    if (buildingIn.has(mission.id)) return [{ persona: 'agent', mission, building: true }];
    if (mentor.answeringIn.includes(mission.id)) return [{ persona: 'mentor', mission, building: false }];
    if (answeringIn.includes(mission.id)) return [{ persona: STAGE_PERSONAS[mission.stage], mission, building: false }];
    return [];
  });
  const workingPersonas = new Set<FusePersonaId>([
    ...work.map(({ persona }) => persona),
    ...(isBuilding ? (['agent'] as const) : []),
  ]);

  function describeSend(): string {
    if (selectedMission === null) return 'Opens a new mission';
    if (activeRun) return `${stagePersona.customName} is building`;
    return stage === 'build' ? 'Answers, or builds what you ask for' : 'Answers. Nothing runs';
  }

  const hasPanelError = Boolean(workspacesError || missionsError || hardwareError);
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
          mentorName={personaName('mentor')}
          onStart={handleStart}
          onCancel={() => void client.api.cancelReply(null)}
          onLeave={() => setIdeaOpen(false)}
          onControlWindow={onControlWindow}
        />
      )}
      {/* Hidden and not removed, so drafts and running work stay as they are behind the idea screen. */}
      <div hidden={ideaOpen} className="grid h-full grid-cols-[232px_minmax(0,1fr)]">
        <LeftRail
          systemStatus={systemStatus}
          page={page}
          onOpenPage={setPage}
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
          selectedMissionId={page === 'mission' ? selectedMissionId : null}
          onSelectMission={handleOpenMission}
          onDeleteMission={handleDeleteMission}
          onOpenNewMission={() => handleOpenIdea()}
          onRetryMissions={() => void loadMissions(client)}
          workingPersonas={workingPersonas}
          account={account}
          onSignOut={onSignOut}
        />

        <div
          ref={canvasRef}
          tabIndex={-1}
          className="flex min-h-0 min-w-0 flex-col overflow-hidden border-l border-line outline-none"
        >
          <CanvasHeader
            pageName={PAGES.find(({ id }) => id === page)?.label ?? null}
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
            hardwareFailed={hardwareError !== null}
            usage={usage?.dailyTotalTokens ? usage : null}
            onOpenUsage={() => setPage('usage')}
            onControlWindow={onControlWindow}
          />

          {page === 'home' ? (
            <HomePage
              missions={missions}
              missionsLoading={missionsLoading}
              missionsError={missionsError}
              onRetryMissions={() => void loadMissions(client)}
              workspaces={workspaces}
              workspacesKnown={!workspacesLoading && (workspacesError === null || workspaces.length > 0)}
              overview={overview}
              overviewError={overviewError}
              onRetryOverview={reloadOverview}
              usage={usage}
              usageError={usageError}
              onRetryUsage={refreshUsage}
              personas={personas}
              workingPersonas={workingPersonas}
              work={work}
              draft={startDraft}
              onChangeDraft={setStartDraft}
              onStartMission={() => handleOpenIdea()}
              onOpenMission={handleOpenFromPage}
              onOpenAgents={() => setPage('agents')}
            />
          ) : page === 'runs' ? (
            <RunsPage
              api={client.api}
              overview={overview}
              overviewError={overviewError}
              onRetryOverview={reloadOverview}
              missions={missions}
              workspaces={workspaces}
              live={live}
              personaName={personaName}
              onOpenMission={handleOpenFromPage}
            />
          ) : page === 'agents' ? (
            <AgentsPage
              api={client.api}
              missions={missions}
              overview={overview}
              overviewError={overviewError}
              onRetryOverview={reloadOverview}
              personas={personas}
              workingPersonas={workingPersonas}
              work={work}
              onOpenSkill={handleOpenSkill}
              onOpenMission={handleOpenFromPage}
            />
          ) : page === 'skills' ? (
            <SkillsPage
              personas={personas}
              selectedId={skillId}
              onSelect={setSkillId}
              onOpenAgents={() => setPage('agents')}
            />
          ) : page === 'brain' ? (
            <BrainPage
              api={client.api}
              missions={missions}
              missionsLoading={missionsLoading}
              workspaces={workspaces}
              overview={overview}
              overviewError={overviewError}
              onRetryOverview={reloadOverview}
              personas={personas}
              onOpenMission={handleOpenFromPage}
              onOpenWorkspace={handleOpenWorkspace}
              onOpenSkill={handleOpenSkill}
              onOpenAgents={() => setPage('agents')}
            />
          ) : page === 'usage' ? (
            <UsagePage api={client.api} missions={missions} personas={personas} onOpenMission={handleOpenFromPage} />
          ) : selectedMission && spec && mentor.session && (screen === 'talk' || readsTalk) ? (
            <div className="min-h-0 flex-1">
              <MentorConversation
                demo={demo}
                session={mentor.session}
                persona={personaOf('mentor')}
                readOnlyStage={inspectedStage === 'plan' || inspectedStage === 'spec' ? inspectedStage : null}
                draft={mentor.draft}
                onChangeDraft={mentor.changeDraft}
                onSend={mentor.send}
                retry={mentor.retry}
                blocked={mentor.blocked}
                dismiss={mentor.dismiss}
                failedText={mentor.outgoing?.text}
                pendingText={mentor.pending}
                busy={mentor.busy}
                onCancel={mentor.cancel}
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
              <BuildGate
                key={selectedMission.id}
                title={selectedMission.title}
                agentName={personaName('agent')}
                onViewSpec={() => inspectStage('spec')}
                onGrant={(permissions) => {
                  void actions.grant(permissions).then((granted) => {
                    if (granted) refreshBranches();
                  });
                }}
                granting={activity === 'granting'}
                error={actionError}
              />
            </div>
          ) : (
            <CenterCanvas
              cancelSite={client.api.cancelSite}
              generateSite={client.api.generateSite}
              demo={demo}
              personaOf={personaOf}
              onReply={!activity && !activeRun && !dock.draft && !dock.retry && selectedMission?.status !== 'completed'
                ? (text) => {
                    document.getElementById('command-dock')?.focus();
                    void dock.send(text);
                  } : undefined}
              mission={selectedMission}
              inspectedStage={inspectedStage}
              branch={branch}
              personaName={personaName}
              view={view}
              loadError={loadError}
              onRetry={reload}
              live={live}
              activity={activity}
              pendingText={pendingText}
              writerName={stagePersona.customName}
              onStopReply={actions.cancelReply}
              addingWorkspace={addingWorkspace}
              onAddWorkspace={handleAddWorkspaceQuiet}
              onStartMission={handleOpenIdea}
            />
          )}

          {page === 'mission' && selectedMission && inspectedStage && (
            <div className="shrink-0 px-6 pt-2 pb-6">
              <section aria-label="Finished stage" className={`card flex items-center gap-2 p-2 pl-4 ${COLUMN}`}>
                <p role="status" className="mr-auto text-dim">
                  {STAGE_LABELS[inspectedStage]} is done. You can read it here, not change it
                </p>
                <button type="button" onClick={() => setInspected(null)} className="btn">
                  {screen === 'gate' ? 'Back to the permission' : `Back to ${STAGE_LABELS[stage]}`}
                </button>
              </section>
            </div>
          )}
          {/* Hidden and not removed, so a commit message or a draft is still there afterwards. */}
          <div
            hidden={page !== 'mission' || inspectedStage !== null || screen === 'talk' || screen === 'gate'}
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
                agentName={personaName('agent')}
              />
            )}

            {selectedMission?.status !== 'completed' && (
              <footer className="shrink-0 px-6 pb-6">
                <div className={COLUMN}>
                  {dock.retry && (
                    <div role="alert" className="flex items-center gap-2 pb-2 text-sm">
                      <span className="truncate">Message not sent · {dock.outgoing?.text}</span>
                      <button className="btn" disabled={!!activity || !!activeRun || answering} onClick={() => {
                        document.getElementById('command-dock')?.focus();
                        void dock.retry?.();
                      }}>Retry</button>
                      {dock.blocked && <button className="btn" onClick={dock.dismiss}>Discard failed message</button>}
                    </div>
                  )}
                  <CommandDock
                    inputId="command-dock"
                    persona={selectedMission && stagePersona}
                    picker={null}
                    branch={branch}
                    hint={describeSend()}
                    submitLabel="Send"
                    draft={selectedMission ? dock.draft : startDraft}
                    onChangeDraft={(text) => {
                      if (selectedMission) dock.changeDraft(text);
                      else setStartDraft(text);
                    }}
                    onSubmit={() => {
                      if (selectedMission) void dock.send();
                      else handleOpenIdea();
                    }}
                    busy={activity !== null || dock.blocked}
                    working={activeRun !== null || answering}
                    stopping={activity === 'stopping'}
                    onStop={() => {
                      if (activeRun) void actions.stop(activeRun.id);
                      else actions.cancelReply();
                    }}
                  />
                </div>
              </footer>
            )}
          </div>
        </div>

        <SettingsDrawer
          personas={personas}
          personaName={personaName}
          onRename={rename}
          onResetNames={resetNames}
          usage={usage}
          onRefreshUsage={refreshUsage}
        />
        <HardwareDrawer
          hardware={hardware}
          hardwareScanning={hardwareScanning}
          hardwareError={hardwareError}
          onRescanHardware={handleRescanHardware}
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
