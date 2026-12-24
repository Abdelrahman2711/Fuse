import { X } from 'lucide-react';
import type { RefObject } from 'react';
import type { ManagedApiPool } from '../lib/useManagedApi.ts';
import { ErrorNote } from './ErrorNote.tsx';
import { KeyPoolManager } from './managed-api/KeyPoolManager.tsx';
import { TokenUsagePanel } from './managed-api/TokenUsagePanel.tsx';

/** For `popoverTarget` on the buttons that open it. */
export const SETTINGS_DRAWER_ID = 'settings-drawer';

/** A native popover, like the hardware drawer. */
export function SettingsDrawer({
  drawerRef,
  managedApi: { keys, usage, loadError, reload, ...pool },
}: {
  drawerRef: RefObject<HTMLElement | null>;
  managedApi: ManagedApiPool;
}) {
  return (
    <aside
      ref={drawerRef}
      id={SETTINGS_DRAWER_ID}
      popover="auto"
      aria-label="Settings"
      onToggle={(event) => {
        // Today's numbers start again at midnight.
        if (event.newState === 'open') void reload();
      }}
      className="drawer drawer-wide"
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
          {loadError && (
            <div className="card p-4">
              <ErrorNote message={`Could not read the key pool: ${loadError}`} onRetry={() => void reload()} />
            </div>
          )}
          {keys && <KeyPoolManager keys={keys} {...pool} />}
          {usage && <TokenUsagePanel usage={usage} />}
        </div>
      </div>
    </aside>
  );
}
