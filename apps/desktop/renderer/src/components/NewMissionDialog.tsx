import { MISSION_TITLE_MAX_LENGTH, type Workspace } from '@fuse/shared';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { formatIpcError } from '../lib/format.ts';
import { AlertIcon, FolderPlusIcon, PlusIcon, XIcon } from './Icons.tsx';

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
      className="panel-tactile m-auto w-full max-w-md rounded-lg p-0 text-slate-200 shadow-2xl"
    >
      <form onSubmit={handleSubmit} className="flex flex-col">
        <div className="flex items-center justify-between border-b border-edge px-4 py-3">
          <div className="flex items-center gap-2">
            <PlusIcon width={15} height={15} className="text-glow" />
            <h2 id="new-mission-title" className="text-sm font-semibold text-slate-100">
              New mission
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close dialog"
            className="btn-tactile flex h-7 w-7 cursor-pointer items-center justify-center rounded text-slate-300 hover:text-slate-100"
          >
            <XIcon width={14} height={14} />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <p className="text-xs leading-relaxed text-slate-400">
            New missions start in the <span className="font-mono text-slate-200">Plan</span> stage.
          </p>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="mission-title-input" className="text-xs font-medium text-slate-200">
                Title
              </label>
              <span
                className={`font-mono text-[11px] tabular-nums ${
                  trimmedLength > MISSION_TITLE_MAX_LENGTH ? 'text-rose-300' : 'text-slate-400'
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
              placeholder="e.g. Add local model retry backoff"
              onChange={(event) => {
                setTitle(event.target.value);
                if (error) setError(null);
              }}
              className="panel-recessed w-full rounded px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400/70"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="mission-workspace-select" className="text-xs font-medium text-slate-200">
                Workspace
              </label>
              {workspaces.length > 0 && (
                <button
                  type="button"
                  onClick={handleAddWorkspace}
                  disabled={addingWorkspace || submitting}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-glow hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FolderPlusIcon width={12} height={12} />
                  {addingWorkspace ? 'Opening picker…' : 'Add another'}
                </button>
              )}
            </div>

            {workspaces.length === 0 ? (
              <div className="panel-recessed flex flex-col gap-2.5 rounded p-3">
                <p className="text-xs leading-relaxed text-slate-300">
                  Add a project workspace before creating a mission.
                </p>
                <button
                  type="button"
                  onClick={handleAddWorkspace}
                  disabled={addingWorkspace || submitting}
                  className="btn-tactile inline-flex w-fit cursor-pointer items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium text-slate-100"
                >
                  <FolderPlusIcon width={14} height={14} className="text-glow" />
                  {addingWorkspace ? 'Opening folder picker…' : 'Add workspace'}
                </button>
              </div>
            ) : (
              <select
                id="mission-workspace-select"
                value={workspacePath}
                onChange={(event) => setWorkspacePath(event.target.value)}
                className="panel-recessed w-full rounded px-3 py-2 text-sm text-slate-100"
              >
                {workspaces.map((ws) => (
                  <option key={ws.path} value={ws.path}>
                    {ws.name} — {ws.path}
                  </option>
                ))}
              </select>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
            >
              <AlertIcon width={14} height={14} className="mt-0.5 shrink-0 text-rose-300" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-edge bg-chassis/60 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="btn-tactile cursor-pointer rounded px-3 py-1.5 text-xs font-medium text-slate-200"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="btn-tactile-primary cursor-pointer rounded px-3.5 py-1.5 text-xs font-semibold"
          >
            {submitting ? 'Creating…' : 'Create mission'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
