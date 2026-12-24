import type { BuildEngineType } from './engine.ts';
import type { AgentRun } from './execution.ts';

/** What the Director made of an order in plain English. */
export interface DirectorDispatch {
  /** The user's own words. */
  order: string;
  /** For the user: what is going to be built, in one to three plain sentences. */
  summary: string;
  /** For the engine: the complete prompt. */
  enginePrompt: string;
  engine: BuildEngineType;
}

export type DirectorDispatchResult =
  | { dispatched: true; dispatch: DirectorDispatch; run: AgentRun }
  /** The message asked for no work. The reply is on record as a `reply` event. */
  | { dispatched: false; reply: string };

export interface SendDirectorOrderInput {
  missionId: string;
  /** 1 to `MISSION_MESSAGE_MAX_LENGTH` characters after trimming. */
  order: string;
  /** True for a button that starts a build. False for a message, where Fuse Agent decides whether it asks for work. */
  startsBuild: boolean;
}
