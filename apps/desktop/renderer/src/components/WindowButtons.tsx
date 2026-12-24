import type { WindowAction } from '@fuse/shared';
import { Copy, Minus, Square, X } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';

/** A maximized window covers the whole work area, plus its hidden borders on Windows. */
const isMaximized = () =>
  window.outerWidth >= window.screen.availWidth && window.outerHeight >= window.screen.availHeight;

/** Minimize, maximize, and close for Windows and Linux, where the page draws the title bar. */
export function WindowButtons({ onControl }: { onControl: (action: WindowAction) => void }) {
  const [maximized, setMaximized] = useState(isMaximized);

  useEffect(() => {
    const update = () => setMaximized(isMaximized());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const buttons: { action: WindowAction; label: string; icon: ReactNode }[] = [
    { action: 'minimize', label: 'Minimize', icon: <Minus size={14} /> },
    maximized
      ? { action: 'toggle-maximize', label: 'Restore', icon: <Copy size={12} className="-scale-x-100" /> }
      : { action: 'toggle-maximize', label: 'Maximize', icon: <Square size={12} /> },
    { action: 'close', label: 'Close', icon: <X size={14} /> },
  ];

  return (
    <div role="group" aria-label="Window" className="flex shrink-0 gap-0.5">
      {buttons.map(({ action, label, icon }) => (
        <button
          key={action}
          type="button"
          aria-label={label}
          title={label}
          onClick={() => onControl(action)}
          className="icon-btn size-8"
        >
          {icon}
        </button>
      ))}
    </div>
  );
}
