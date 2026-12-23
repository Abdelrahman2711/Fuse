import type { HardwareProfile } from './hardware.ts';
import type { LocalEngineStatus } from './local-engine.ts';
import type { AgentNode, MissionSession } from './mission.ts';
import type { TelemetrySnapshot } from './telemetry.ts';

/** The only surface between the renderer and the main process, exposed as `window.fuse`. */
export interface FuseIpcApi {
  scanHardware(): Promise<HardwareProfile>;
  getLocalEngineStatus(): Promise<LocalEngineStatus>;
  listMissions(): Promise<MissionSession[]>;
  listAgents(): Promise<AgentNode[]>;
  /** Returns the unsubscribe function. */
  onTelemetry(listener: (snapshot: TelemetrySnapshot) => void): () => void;
}

/** The request/response half of the contract. The main process must implement every one. */
export type FuseInvokeApi = Omit<FuseIpcApi, 'onTelemetry'>;

export const IPC_INVOKE_CHANNELS = {
  scanHardware: 'fuse:scan-hardware',
  getLocalEngineStatus: 'fuse:get-local-engine-status',
  listMissions: 'fuse:list-missions',
  listAgents: 'fuse:list-agents',
} as const satisfies Record<keyof FuseInvokeApi, string>;

export const IPC_TELEMETRY_CHANNEL = 'fuse:telemetry';

declare global {
  interface Window {
    fuse: FuseIpcApi;
  }
}
