import type {
  AgentNode,
  HardwareProfile,
  LifecycleStage,
  LocalEngineStatus,
  MissionEvent,
  MissionSession,
  TelemetrySnapshot,
  Workspace,
} from '@fuse/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CenterCanvas } from './components/CenterCanvas.tsx';
import { AlertIcon, FuseMarkIcon } from './components/Icons.tsx';
import { LeftRail } from './components/LeftRail.tsx';
import { NewMissionDialog } from './components/NewMissionDialog.tsx';
import { RightInspector } from './components/RightInspector.tsx';
import type { LedTone } from './components/StatusLed.tsx';
import { TopMissionBar } from './components/TopMissionBar.tsx';
import { formatIpcError } from './lib/format.ts';
import {
  type FuseClient,
  type MockHardwarePreset,
  loadFuseClient,
} from './lib/fuseClient.ts';

export function App() {
  const [client, setClient] = useState<FuseClient | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [mockPreset, setMockPreset] = useState<MockHardwarePreset>('intel-iris-xe');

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

  const [events, setEvents] = useState<MissionEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const eventsRequestRef = useRef(0);
  const selectedMissionIdRef = useRef<string | null>(selectedMissionId);
  selectedMissionIdRef.current = selectedMissionId;

  const [updatingStage, setUpdatingStage] = useState(false);
  const [stageError, setStageError] = useState<string | null>(null);

  const [agents, setAgents] = useState<AgentNode[]>([]);
  const [agentsLoading, setAgentsLoading] = useState(true);
  const [agentsError, setAgentsError] = useState<string | null>(null);

  const [hardware, setHardware] = useState<HardwareProfile | null>(null);
  const [hardwareLoading, setHardwareLoading] = useState(true);
  const [hardwareScanning, setHardwareScanning] = useState(false);
  const [hardwareError, setHardwareError] = useState<string | null>(null);

  const [engine, setEngine] = useState<LocalEngineStatus | null>(null);
  const [engineLoading, setEngineLoading] = useState(true);
  const [engineError, setEngineError] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);

  // New Mission dialog state.
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogInitialTitle, setDialogInitialTitle] = useState('');
  const engineSectionRef = useRef<HTMLElement | null>(null);

  // Load real window.fuse or DEV-only dynamic mock.
  useEffect(() => {
    let active = true;
    loadFuseClient()
      .then((loaded) => {
        if (!active) return;
        setClient(loaded);
        if (loaded.getMockPreset) {
          setMockPreset(loaded.getMockPreset());
        }
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setBootError(formatIpcError(reason));
      });
    return () => {
      active = false;
    };
  }, []);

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
    } catch (reason: unknown) {
      setMissionsError(formatIpcError(reason));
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
        setHardwareLoading(false);
        setHardwareScanning(false);
      }
    },
    [loadAgents, loadEngineStatus],
  );

  const loadMissionEvents = useCallback(
    async (activeClient: FuseClient, missionId: string, showLoading = true) => {
      const requestId = ++eventsRequestRef.current;
      if (showLoading) {
        setEvents([]);
        setEventsLoading(true);
        setEventsError(null);
      }
      try {
        const list = await activeClient.api.listMissionEvents(missionId);
        if (
          eventsRequestRef.current === requestId &&
          selectedMissionIdRef.current === missionId
        ) {
          setEvents(list);
          setEventsError(null);
        }
      } catch (reason: unknown) {
        if (
          eventsRequestRef.current === requestId &&
          selectedMissionIdRef.current === missionId
        ) {
          setEventsError(formatIpcError(reason));
        }
      } finally {
        if (
          showLoading &&
          eventsRequestRef.current === requestId &&
          selectedMissionIdRef.current === missionId
        ) {
          setEventsLoading(false);
        }
      }
    },
    [],
  );

  // Initial data hydration + telemetry subscription with guaranteed cleanup.
  useEffect(() => {
    if (!client) return;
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

  // Load events whenever the selected mission changes.
  useEffect(() => {
    if (!client) return;
    setStageError(null);
    if (!selectedMissionId) {
      eventsRequestRef.current += 1;
      setEvents([]);
      setEventsLoading(false);
      setEventsError(null);
      return;
    }
    void loadMissionEvents(client, selectedMissionId);
  }, [client, selectedMissionId, loadMissionEvents]);

  const handleAddWorkspace = useCallback(async (): Promise<Workspace | null> => {
    if (!client) return null;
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

  const handleAddWorkspaceQuiet = useCallback(() => {
    void handleAddWorkspace().catch(() => {
      // Error is already stored in workspacesError for inline display.
    });
  }, [handleAddWorkspace]);

  const handleCreateMission = useCallback(
    async (input: { title: string; workspacePath: string }) => {
      if (!client) return;
      const created = await client.api.createMission(input);
      setMissions((prev) => [created, ...prev]);
      setSelectedMissionId(created.id);
    },
    [client],
  );

  const handleChangeStage = useCallback(
    async (stage: LifecycleStage) => {
      if (!client || !selectedMissionId || updatingStage) return;
      const targetMissionId = selectedMissionId;
      const current = missions.find((m) => m.id === targetMissionId);
      if (!current || current.stage === stage) return;

      setUpdatingStage(true);
      setStageError(null);
      try {
        const updated = await client.api.updateMissionStage({
          missionId: targetMissionId,
          stage,
        });
        setMissions((prev) =>
          prev
            .map((m) => (m.id === updated.id ? updated : m))
            .sort((a, b) => b.updatedAt - a.updatedAt),
        );
        if (selectedMissionIdRef.current === updated.id) {
          await loadMissionEvents(client, updated.id, false);
        }
      } catch (reason: unknown) {
        if (selectedMissionIdRef.current === targetMissionId) {
          setStageError(formatIpcError(reason));
        }
      } finally {
        setUpdatingStage(false);
      }
    },
    [client, loadMissionEvents, missions, selectedMissionId, updatingStage],
  );

  const handleSendMessage = useCallback(
    async (missionId: string, text: string) => {
      if (!client) return;
      const createdEvent = await client.api.postMissionMessage({ missionId, text });
      if (selectedMissionIdRef.current === missionId) {
        setEvents((prev) =>
          prev.some((ev) => ev.id === createdEvent.id) ? prev : [...prev, createdEvent],
        );
      }
      setMissions((prev) =>
        prev
          .map((m) =>
            m.id === missionId ? { ...m, updatedAt: createdEvent.createdAt } : m,
          )
          .sort((a, b) => b.updatedAt - a.updatedAt),
      );
    },
    [client],
  );

  const handleRescanHardware = useCallback(() => {
    if (!client || hardwareScanning) return;
    void runHardwareScan(client, true);
  }, [client, hardwareScanning, runHardwareScan]);

  const handleChangeMockPreset = useCallback(
    (preset: MockHardwarePreset) => {
      if (!client?.setMockPreset) return;
      client.setMockPreset(preset);
      setMockPreset(preset);
      void runHardwareScan(client, true);
    },
    [client, runHardwareScan],
  );

  const handleInspectEngine = useCallback(() => {
    const el = engineSectionRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: 'auto', block: 'start' });
    el.focus({ preventScroll: true });
  }, []);

  const handleOpenNewMission = useCallback((prefillTitle = '') => {
    setDialogInitialTitle(prefillTitle);
    setDialogOpen(true);
  }, []);

  if (bootError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-chassis p-6">
        <div
          role="alert"
          className="panel-tactile w-full max-w-md space-y-3 rounded-lg border-rose-500/40 p-6"
        >
          <div className="flex items-center gap-2 text-rose-300">
            <AlertIcon width={18} height={18} />
            <h1 className="text-base font-semibold text-slate-100">Fuse could not start</h1>
          </div>
          <p className="text-sm leading-relaxed text-slate-300">{bootError}</p>
        </div>
      </div>
    );
  }

  if (!client) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-chassis p-6">
        <div className="flex items-center gap-3 text-slate-300" role="status" aria-live="polite">
          <FuseMarkIcon className="animate-pulse text-glow" />
          <span className="font-mono text-xs tracking-wider uppercase">
            Initializing Fuse command center…
          </span>
        </div>
      </div>
    );
  }

  const selectedMission =
    selectedMissionId !== null
      ? (missions.find((m) => m.id === selectedMissionId) ?? null)
      : null;
  const recentMission = missions[0] ?? null;

  const hasPanelError = Boolean(
    workspacesError || missionsError || agentsError || hardwareError || engineError,
  );
  const systemTone: LedTone = hardwareScanning
    ? 'live'
    : hasPanelError
      ? 'warn'
      : 'ready';
  const systemLabel = hardwareScanning
    ? 'Scanning'
    : hasPanelError
      ? 'Degraded'
      : 'Ready';

  return (
    <div className="flex min-h-screen flex-col bg-chassis text-slate-200 min-[960px]:h-screen min-[960px]:overflow-hidden">
      <TopMissionBar
        systemTone={systemTone}
        systemLabel={systemLabel}
        systemPulse={hardwareScanning}
        selectedMission={selectedMission}
        updatingStage={updatingStage}
        stageError={stageError}
        onChangeStage={handleChangeStage}
        isMock={client.isMock}
        mockPreset={mockPreset}
        onChangeMockPreset={client.isMock ? handleChangeMockPreset : undefined}
      />

      <div className="grid min-h-0 flex-1 grid-cols-1 min-[960px]:grid-cols-[16.5rem_minmax(0,1fr)_22rem] min-[1500px]:grid-cols-[18rem_minmax(0,1fr)_24rem] min-[2000px]:grid-cols-[20rem_minmax(0,1fr)_26rem]">
        <LeftRail
          workspaces={workspaces}
          workspacesLoading={workspacesLoading}
          workspacesError={workspacesError}
          selectedWorkspacePath={selectedWorkspacePath}
          addingWorkspace={addingWorkspace}
          onSelectWorkspace={setSelectedWorkspacePath}
          onAddWorkspace={handleAddWorkspaceQuiet}
          onRetryWorkspaces={() => void loadWorkspaces(client)}
          missions={missions}
          missionsLoading={missionsLoading}
          missionsError={missionsError}
          selectedMissionId={selectedMissionId}
          onSelectMission={setSelectedMissionId}
          onOpenNewMission={() => handleOpenNewMission('')}
          onRetryMissions={() => void loadMissions(client)}
          agents={agents}
          agentsLoading={agentsLoading}
          agentsError={agentsError}
          onRetryAgents={() => void loadAgents(client)}
          engine={engine}
          engineLoading={engineLoading}
          engineError={engineError}
          onInspectEngine={handleInspectEngine}
        />

        <CenterCanvas
          mission={selectedMission}
          recentMission={recentMission}
          workspaces={workspaces}
          events={events}
          eventsLoading={eventsLoading}
          eventsError={eventsError}
          addingWorkspace={addingWorkspace}
          onRetryEvents={() => {
            if (selectedMissionId) void loadMissionEvents(client, selectedMissionId);
          }}
          onSendMessage={handleSendMessage}
          onAddWorkspace={handleAddWorkspaceQuiet}
          onQuickLaunchMission={(prefill) => handleOpenNewMission(prefill)}
          onSelectMission={setSelectedMissionId}
        />

        <RightInspector
          hardware={hardware}
          hardwareLoading={hardwareLoading}
          hardwareScanning={hardwareScanning}
          hardwareError={hardwareError}
          onRescanHardware={handleRescanHardware}
          engine={engine}
          engineLoading={engineLoading}
          engineError={engineError}
          onRetryEngine={() => void loadEngineStatus(client)}
          engineSectionRef={engineSectionRef}
          telemetry={telemetry}
        />
      </div>

      <NewMissionDialog
        open={dialogOpen}
        initialTitle={dialogInitialTitle}
        initialWorkspacePath={selectedWorkspacePath}
        workspaces={workspaces}
        addingWorkspace={addingWorkspace}
        onClose={() => setDialogOpen(false)}
        onAddWorkspace={handleAddWorkspace}
        onCreate={handleCreateMission}
      />
    </div>
  );
}
