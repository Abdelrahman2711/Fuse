import type { FusePersonaId } from './fuse-network.ts';

/** One answer from the cloud proxy, as it goes into the usage ledger. */
export interface TokenUsageRecord {
  /** Null for the first message of a conversation, which is older than its mission. */
  missionId: string | null;
  persona: FusePersonaId;
  inputTokens: number;
  outputTokens: number;
}

export interface TokenUsageSummary {
  /** Since Fuse started. */
  sessionInputTokens: number;
  sessionOutputTokens: number;
  /** Input and output, since midnight, local time. */
  dailyTotalTokens: number;
  /** Shares of `dailyTotalTokens`. */
  byPersona: Record<FusePersonaId, number>;
  /** Tokens left on the user's Fuse plan. Null while there is no plan: leave it out of the UI. */
  remainingBalance: number | null;
}
