import type { FusePersonaConfig, FusePersonaId, TokenUsageSummary } from '@fuse/shared';
import { X } from 'lucide-react';
import type { RefObject } from 'react';
import { TokenUsagePanel } from './TokenUsage.tsx';
import { PersonaSettingsPanel } from './personas/PersonaSettingsPanel.tsx';

/** For `popoverTarget` on the buttons that open it. */
export const SETTINGS_DRAWER_ID = 'settings-drawer';

interface SettingsDrawerProps {
  drawerRef: RefObject<HTMLElement | null>;
  personas: FusePersonaConfig[];
  personaName: (id: FusePersonaId) => string;
  onRename: (id: FusePersonaId, customName: string) => Promise<void>;
  onResetNames: () => Promise<void>;
  /** Null until it was read. */
  usage: TokenUsageSummary | null;
  onRefreshUsage: () => void;
}

/** A native popover, like the hardware drawer. */
export function SettingsDrawer({
  drawerRef,
  personas,
  personaName,
  onRename,
  onResetNames,
  usage,
  onRefreshUsage,
}: SettingsDrawerProps) {
  return (
    <aside
      ref={drawerRef}
      id={SETTINGS_DRAWER_ID}
      popover="auto"
      aria-label="Settings"
      onToggle={(event) => {
        // Today's numbers start again at midnight.
        if (event.newState === 'open') onRefreshUsage();
      }}
      className="drawer"
    >
      <div className="flex h-full flex-col">
        <div className="flex h-12 shrink-0 items-center justify-between pr-3 pl-5">
          <h2 className="font-medium">Settings</h2>
          <button
            type="button"
            popoverTarget={SETTINGS_DRAWER_ID}
            popoverTargetAction="hide"
            aria-label="Close"
            title="Close"
            className="icon-btn"
          >
            <X />
          </button>
        </div>
        <div className="zone-scroll min-h-0 flex-1 space-y-3 px-1 pb-3">
          <PersonaSettingsPanel personas={personas} onRename={onRename} onReset={onResetNames} />
          {usage && <TokenUsagePanel usage={usage} personaName={personaName} />}
        </div>
      </div>
    </aside>
  );
}
