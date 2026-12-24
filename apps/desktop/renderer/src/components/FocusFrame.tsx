import type { WindowAction } from '@fuse/shared';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { IS_MAC } from '../lib/platform.ts';
import { WindowButtons } from './WindowButtons.tsx';

/** The whole window for one question: sign-in and the start of a mission. */
export function FocusFrame({
  label,
  onLeave,
  onControlWindow,
  children,
}: {
  label: string;
  /** Goes to the workspace. Null when there is nowhere to go. */
  onLeave: (() => void) | null;
  onControlWindow: (action: WindowAction) => void;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col">
      <header className={`app-drag-region flex h-14 shrink-0 items-center pr-3 ${IS_MAC ? 'pl-22' : 'pl-3'}`}>
        {onLeave && (
          <button type="button" onClick={onLeave} className="row w-auto pr-3">
            <ArrowLeft />
            Back to workspace
          </button>
        )}
        {!IS_MAC && (
          <div className="ml-auto">
            <WindowButtons onControl={onControlWindow} />
          </div>
        )}
      </header>
      <main aria-label={label} className="zone-scroll flex min-h-0 flex-1 px-6">
        {/* Auto margins center it and still let a short window scroll. The bottom space matches the header. */}
        <div className="m-auto w-full pt-2 pb-14">{children}</div>
      </main>
    </div>
  );
}
