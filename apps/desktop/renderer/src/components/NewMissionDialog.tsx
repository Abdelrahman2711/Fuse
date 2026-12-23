import { MISSION_TITLE_MAX_LENGTH, type Workspace } from '@fuse/shared';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { formatIpcError } from '../lib/format.ts';
import { AlertIcon, XIcon } from './Icons.tsx';

interface NewMissionDialogProps {
  open: boolean;
  initialTitle: string;
  initialWorkspacePath: string;
  workspaces: Workspace[];
  addingWorkspace: boolean;
  onClose: () => void;
  onAddWorkspace: () => Promise<Workspace | null>;
  onCreate: (input: { title: string; workspacePath: string }) => Promise<void>;
}

export function NewMissionDialog({
  open,
  initialTitle,
  initialWorkspacePath,
  workspaces,
  addingWorkspace,
  onClose,
  onAddWorkspace,
  onCreate,
}: NewMissionDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState(initialTitle);
  const [workspacePath, setWorkspacePath] = useState(initialWorkspacePath);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !wasOpenRef.current) {
      setTitle(initialTitle);
      setWorkspacePath(initialWorkspacePath || workspaces[0]?.path || '');
      setError(null);
      if (!dialog.open) dialog.showModal();
      // Move focus to the title field so keyboard users can type right away.
      titleInputRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
    wasOpenRef.current = open;
  }, [open, initialTitle, initialWorkspacePath, workspaces]);

  // If a workspace is added while the dialog is open and none was selected, pick it.
  useEffect(() => {
    if (!open) return;
    if (!workspacePath && workspaces[0]) {
      setWorkspacePath(workspaces[0].path);
    }
  }, [open, workspacePath, workspaces]);

  async function handleAddWorkspace() {
    setError(null);
    try {
      const added = await onAddWorkspace();
      if (added) {
        setWorkspacePath(added.path);
      }
    } catch (reason: unknown) {
      setError(formatIpcError(reason));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Enter a mission title.');
      titleInputRef.current?.focus();
      return;
    }
    if (trimmed.length > MISSION_TITLE_MAX_LENGTH) {
      setError(`Title must be ${MISSION_TITLE_MAX_LENGTH} characters or fewer.`);
      return;
    }
    if (!workspacePath) {
      setError('Add and select a workspace first.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onCreate({ title: trimmed, workspacePath });
      onClose();
    } catch (reason: unknown) {
      setError(formatIpcError(reason));
    } finally {
      setSubmitting(false);
    }
  }

  const trimmedLength = title.trim().length;
  const canSubmit = !submitting && !addingWorkspace && workspaces.length > 0 && trimmedLength > 0;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="new-mission-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!submitting) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current && !submitting) onClose();
      }}
      className="dialog-surface m-auto w-full max-w-md rounded-lg p-0 text-slate-100"
    >
      <form onSubmit={handleSubmit} className="flex flex-col">
        <div className="flex h-10 items-center justify-between border-b border-edge px-4">
          <h2 id="new-mission-title" className="text-sm font-semibold text-slate-100">
            New mission
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close dialog"
            className="control flex h-6 w-6 cursor-pointer items-center justify-center rounded text-slate-300 hover:text-slate-100"
          >
            <XIcon width={12} height={12} />
          </button>
        </div>

        <div className="space-y-3 p-4">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="mission-title-input" className="text-xs font-medium text-slate-300">
                Title
              </label>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  trimmedLength > MISSION_TITLE_MAX_LENGTH ? 'text-slate-100' : 'text-slate-400'
                }`}
              >
                {title.length}/{MISSION_TITLE_MAX_LENGTH}
              </span>
            </div>
            <input
              ref={titleInputRef}
              id="mission-title-input"
              type="text"
              value={title}
              maxLength={MISSION_TITLE_MAX_LENGTH + 10}
              placeholder="Add local model retry backoff"
              onChange={(event) => {
                setTitle(event.target.value);
                if (error) setError(null);
              }}
              className="well h-8 w-full rounded px-2.5 text-sm text-slate-100 placeholder:text-slate-400"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="mission-workspace-select" className="text-xs font-medium text-slate-300">
                Workspace
              </label>
              {workspaces.length > 0 && (
                <button
                  type="button"
                  onClick={handleAddWorkspace}
                  disabled={addingWorkspace || submitting}
                  className="cursor-pointer rounded text-[11px] font-medium text-slate-300 hover:text-slate-100 hover:underline disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {addingWorkspace ? 'Opening picker' : 'Add workspace'}
                </button>
              )}
            </div>

            {workspaces.length === 0 ? (
              <div className="well flex items-center justify-between gap-3 rounded px-2.5 py-2">
                <span className="text-xs text-slate-400">No workspaces registered.</span>
                <button
                  type="button"
                  onClick={handleAddWorkspace}
                  disabled={addingWorkspace || submitting}
                  className="control inline-flex h-6 shrink-0 cursor-pointer items-center rounded px-2 text-[11px] font-medium text-slate-100"
                >
                  {addingWorkspace ? 'Opening' : 'Add workspace'}
                </button>
              </div>
            ) : (
              <select
                id="mission-workspace-select"
                value={workspacePath}
                onChange={(event) => setWorkspacePath(event.target.value)}
                className="well h-8 w-full cursor-pointer rounded px-2 text-xs text-slate-100"
              >
                {workspaces.map((ws) => (
                  <option key={ws.path} value={ws.path}>
                    {ws.name} — {ws.path}
                  </option>
                ))}
              </select>
            )}
          </div>

          <p className="font-mono text-[11px] text-slate-400">Initial stage: Plan</p>

          {error && (
            <div role="alert" className="flex items-start gap-1.5 text-xs text-slate-100">
              <AlertIcon width={13} height={13} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-edge bg-chassis px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="control inline-flex h-7 cursor-pointer items-center rounded px-3 text-xs font-medium text-slate-100"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="control-primary inline-flex h-7 cursor-pointer items-center rounded px-3 text-xs font-medium"
          >
            {submitting ? 'Creating' : 'Create mission'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
