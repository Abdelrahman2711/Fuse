import { Check, Copy, X } from 'lucide-react';
import { type RefObject, useEffect, useState } from 'react';
import { Markdown } from '../Markdown.tsx';

interface SpecDrawerProps {
  id: string;
  drawerRef: RefObject<HTMLElement | null>;
  triggerRef: RefObject<HTMLButtonElement | null>;
  markdown: string;
}

export function SpecDrawer({ id, drawerRef, triggerRef, markdown }: SpecDrawerProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    const drawer = drawerRef.current;
    if (!drawer) return;
    let wasOpen = drawer.matches(':popover-open');
    function handleToggle() {
      const isOpen = drawer?.matches(':popover-open') ?? false;
      if (wasOpen && !isOpen) {
        const active = document.activeElement;
        if (!active || active === document.body || drawer?.contains(active)) {
          triggerRef.current?.focus();
        }
      }
      wasOpen = isOpen;
    }
    drawer.addEventListener('toggle', handleToggle);
    return () => drawer.removeEventListener('toggle', handleToggle);
  }, [drawerRef, triggerRef]);

  function copyMarkdown() {
    if (!navigator.clipboard) return;
    void navigator.clipboard
      .writeText(markdown)
      .then(() => setCopied(true))
      .catch(() => {});
  }

  return (
    <aside
      ref={drawerRef}
      id={id}
      popover="auto"
      aria-label="MISSION_SPEC.md"
      className="drawer top-[65px]! right-[9px]! bottom-[9px]! left-auto! w-[480px]! max-w-[calc(100vw-18px)]!"
    >
      <div className="flex h-full flex-col">
        <div className="flex h-12 shrink-0 items-center justify-between gap-3 pr-3 pl-5">
          <h2 className="min-w-0 truncate font-mono text-sm font-medium text-ink">
            MISSION_SPEC.md
          </h2>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={copyMarkdown}
              className="btn h-7 gap-1.5 px-2.5 text-xs"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              popoverTarget={id}
              popoverTargetAction="hide"
              aria-label="Close"
              title="Close"
              className="icon-btn"
            >
              <X size={14} />
            </button>
          </div>
        </div>
        <div className="zone-scroll min-h-0 flex-1 px-5 pt-2 pb-6">
          {markdown.trim() ? (
            <Markdown text={markdown} />
          ) : (
            <p className="text-dim">No spec content yet</p>
          )}
        </div>
      </div>
    </aside>
  );
}
