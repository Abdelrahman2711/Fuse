import {
  type AgentNode,
  type HardwareProfile,
  LIFECYCLE_STAGES,
  type LocalEngineStatus,
  type MissionSession,
  type TelemetrySnapshot,
} from '@fuse/shared';
import { type ReactNode, useEffect, useState } from 'react';

interface FuseState {
  hardware: HardwareProfile;
  engine: LocalEngineStatus;
  missions: MissionSession[];
  agents: AgentNode[];
}

async function loadState(): Promise<FuseState> {
  const [hardware, engine, missions, agents] = await Promise.all([
    window.fuse.scanHardware(),
    window.fuse.getLocalEngineStatus(),
    window.fuse.listMissions(),
    window.fuse.listAgents(),
  ]);
  return { hardware, engine, missions, agents };
}

const gigabytes = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded border border-edge bg-surface p-3">
      <h2 className="mb-2 text-xs font-semibold text-slate-400">{title}</h2>
      {children}
    </section>
  );
}

export function App() {
  const [state, setState] = useState<FuseState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);

  useEffect(() => {
    loadState().then(setState, (reason: unknown) => setError(String(reason)));
    return window.fuse.onTelemetry(setTelemetry);
  }, []);

  if (error) return <p role="alert" className="p-4">Fuse could not start: {error}</p>;
  if (!state) return <p className="p-4 text-slate-400">Scanning hardware…</p>;

  const { hardware, engine, missions, agents } = state;
  const ram = telemetry
    ? { totalBytes: telemetry.ramTotalBytes, freeBytes: telemetry.ramFreeBytes }
    : hardware.ram;

  return (
    <div className="grid h-screen grid-cols-[16rem_1fr_20rem] gap-3 p-3 text-sm">
      <aside aria-label="Mission and fleet" className="flex flex-col gap-3 overflow-y-auto">
        <Panel title="Lifecycle">
          <ol className="space-y-1 font-mono capitalize">
            {LIFECYCLE_STAGES.map((stage) => (
              <li key={stage}>{stage}</li>
            ))}
          </ol>
        </Panel>
        <Panel title="Agents">
          {agents.length === 0 ? 'No agents connected' : agents.map((agent) => <p key={agent.id}>{agent.name}</p>)}
        </Panel>
      </aside>

      <main aria-label="Command and execution" className="overflow-y-auto">
        <Panel title="Missions">
          {missions.length === 0 ? 'No missions yet' : missions.map((mission) => <p key={mission.id}>{mission.title}</p>)}
        </Panel>
      </main>

      <aside aria-label="Telemetry and hardware" className="flex flex-col gap-3 overflow-y-auto">
        <Panel title="Hardware">
          <dl className="space-y-2 font-mono">
            <dt className="text-slate-400">CPU</dt>
            <dd>{hardware.cpu.model} ({hardware.cpu.logicalCores} threads)</dd>
            <dt className="text-slate-400">RAM free</dt>
            <dd className="text-glow">{gigabytes(ram.freeBytes)} / {gigabytes(ram.totalBytes)}</dd>
            <dt className="text-slate-400">GPU</dt>
            <dd>{hardware.gpus.map((gpu) => gpu.name).join(', ') || 'Not detected'}</dd>
          </dl>
        </Panel>
        <Panel title="Local Brain">
          <p className="font-mono">{engine.engine === 'none' ? 'No local engine' : engine.engine}</p>
        </Panel>
      </aside>
    </div>
  );
}
