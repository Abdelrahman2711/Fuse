import type { BuildEngineType } from '@fuse/shared';
import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { StatusDot } from '../StatusDot.tsx';
import type { MentorEngineOption } from './MentorConversation.tsx';

interface EngineMenuProps {
  currentEngine: BuildEngineType | null;
  options: MentorEngineOption[];
  disabled: boolean;
  /** When the lock bar shows the single cobalt CTA, keep Allow neutral. */
  primaryLocked: boolean;
  onChooseEngine: (engine: BuildEngineType | null) => void;
}

export function EngineMenu({
  currentEngine,
  options,
  disabled,
  primaryLocked,
  onChooseEngine,
}: EngineMenuProps) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<MentorEngineOption | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();

  const currentOption = currentEngine
    ? (options.find((option) => option.engine === currentEngine) ?? null)
    : null;
  const triggerLabel = currentOption ? currentOption.name : 'Guided questions';

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      const target = event.target;
      if (target instanceof Node && !containerRef.current?.contains(target)) {
        setOpen(false);
        setConfirming(null);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (confirming) {
        setConfirming(null);
      } else {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, confirming]);

  useEffect(() => {
    if (confirming) {
      cancelRef.current?.focus();
    }
  }, [confirming]);

  function closeMenu() {
    setOpen(false);
    setConfirming(null);
  }

  return (
    <div ref={containerRef} className="relative min-w-0">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => {
          if (open) {
            closeMenu();
          } else {
            setConfirming(null);
            setOpen(true);
          }
        }}
        className="pill h-7.5 max-w-60 gap-1.5 px-2.5 disabled:opacity-45"
      >
        <StatusDot state={currentEngine ? 'on' : 'off'} />
        <span className="truncate">{triggerLabel}</span>
        <ChevronDown size={12} className="shrink-0" />
      </button>

      {open && (
        <div
          id={menuId}
          role="dialog"
          aria-label="Choose mentor writer"
          className="absolute bottom-full left-0 z-30 mb-2 w-80 max-w-[calc(100vw-48px)] rounded-xl border border-line-strong bg-card p-1.5 shadow-float"
        >
          {confirming ? (
            <div className="space-y-3 p-2.5">
              <div className="space-y-1">
                <p className="text-sm font-medium text-ink">Link {confirming.name}?</p>
                <p className="text-xs break-words text-dim">{confirming.consent}</p>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  ref={cancelRef}
                  type="button"
                  onClick={() => setConfirming(null)}
                  className="btn h-7 px-2.5 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const chosen = confirming.engine;
                    closeMenu();
                    onChooseEngine(chosen);
                    triggerRef.current?.focus();
                  }}
                  className={`btn h-7 px-2.5 text-xs ${
                    primaryLocked ? 'border-line-strong bg-raised' : 'btn-primary'
                  }`}
                >
                  Allow
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  closeMenu();
                  onChooseEngine(null);
                  triggerRef.current?.focus();
                }}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-sm text-ink transition-colors hover:bg-hover"
              >
                <span className="min-w-0 truncate">Guided questions</span>
                {currentEngine === null && <Check size={14} className="shrink-0 text-dim" />}
              </button>

              {options.map((option) => {
                const blocked = option.blocker !== null;
                const active = currentEngine === option.engine;
                return (
                  <button
                    key={option.engine}
                    type="button"
                    disabled={blocked}
                    onClick={() => {
                      if (active) {
                        closeMenu();
                        return;
                      }
                      setConfirming(option);
                    }}
                    className="flex w-full items-start justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-hover disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-ink">{option.name}</p>
                      {blocked && (
                        <p className="mt-0.5 break-words text-xs text-dim">{option.blocker}</p>
                      )}
                    </div>
                    {active && <Check size={14} className="mt-0.5 shrink-0 text-dim" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
