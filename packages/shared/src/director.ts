import type { BuildEngineType } from './engine.ts';
import type { AgentRun, LowMemoryWarning } from './execution.ts';

/** What the Director made of an order in plain English. */
export interface DirectorDispatch {
  /** The user's own words. */
  order: string;
  /** For the user: what the engine is asked to do, in one to three plain sentences. */
  summary: string;
  /** For the engine: the complete prompt. */
  enginePrompt: string;
  engine: BuildEngineType;
}

export type DirectorDispatchResult =
  | { dispatched: true; dispatch: DirectorDispatch; run: AgentRun }
  | { dispatched: false; warning: LowMemoryWarning };

export interface SendDirectorOrderInput {
  missionId: string;
  /** 1 to `MISSION_MESSAGE_MAX_LENGTH` characters after trimming. */
  order: string;
}
