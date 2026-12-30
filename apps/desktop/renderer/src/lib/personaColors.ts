import type { FusePersonaId } from '@fuse/shared';

/** The color of each persona, on every page. It never changes with the numbers. */
export const PERSONA_COLORS: Record<FusePersonaId, string> = {
  mentor: 'var(--color-mentor)',
  agent: 'var(--color-agent)',
  bot: 'var(--color-bot)',
};
