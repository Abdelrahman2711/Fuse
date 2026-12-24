import { MISSION_TITLE_MAX_LENGTH, type Workspace } from '@fuse/shared';
import { ChevronDown, X } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { formatIpcError } from '../lib/format.ts';
import { ErrorNote } from './ErrorNote.tsx';
import { PathText } from './PathText.tsx';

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
      className="m-auto w-full max-w-md rounded-2xl border border-line bg-card p-0 text-ink shadow-float"
    >
      <form onSubmit={handleSubmit} className="space-y-5 p-5">
        <div className="flex items-center justify-between">
          <h2 id="new-mission-title" className="text-base font-medium">
            New mission
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
            title="Close"
            className="icon-btn -mr-1.5"
          >
            <X />
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <label htmlFor="mission-title-input" className="text-dim">
              Title
            </label>
            {title.length > MISSION_TITLE_MAX_LENGTH * 0.8 && (
              <span className="font-mono text-xs text-dim">
                {title.length} / {MISSION_TITLE_MAX_LENGTH}
              </span>
            )}
          </div>
          <input
            ref={titleInputRef}
            id="mission-title-input"
            type="text"
            value={title}
            maxLength={MISSION_TITLE_MAX_LENGTH + 10}
            placeholder="Add retry backoff to the local model client"
            onChange={(event) => {
              setTitle(event.target.value);
              if (error) setError(null);
            }}
            className="field"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="mission-workspace-select" className="block text-dim">
            Workspace
          </label>
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <select
                id="mission-workspace-select"
                value={workspacePath}
                disabled={workspaces.length === 0}
                onChange={(event) => setWorkspacePath(event.target.value)}
                className="select field truncate pr-8 disabled:text-mute"
              >
                {workspaces.length === 0 && <option value="">No workspaces yet</option>}
                {workspaces.map((workspace) => (
                  <option key={workspace.path} value={workspace.path}>
                    {workspace.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute top-2.5 right-2.5 text-dim" />
            </div>
            <button
              type="button"
              onClick={handleAddWorkspace}
              disabled={addingWorkspace || submitting}
              className="btn h-9"
            >
              Add workspace
            </button>
          </div>
          {/* Two workspaces can share a folder name. */}
          {workspacePath && (
            <p className="font-mono text-xs text-dim">
              <PathText path={workspacePath} />
            </p>
          )}
        </div>

        {error && <ErrorNote message={error} />}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={submitting} className="btn">
            Cancel
          </button>
          <button type="submit" disabled={!canSubmit} className="btn btn-primary">
            {submitting ? 'Creating' : 'Create mission'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
