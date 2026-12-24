import { type FusePersonaConfig, type FusePersonaId, PERSONA_NAME_MAX_LENGTH } from '@fuse/shared';
import { Pencil } from 'lucide-react';
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import { formatIpcError } from '../../lib/format.ts';
import { ErrorNote } from '../ErrorNote.tsx';

export interface PersonaSettingsPanelProps {
  /** Fuse Mentor, Fuse Agent, and Fuse Bot, in this order. */
  personas: FusePersonaConfig[];
  /** Resolves once the name is saved. Rejects with a readable Error. */
  onRename: (id: FusePersonaId, customName: string) => Promise<void>;
  onReset: () => Promise<void>;
}

function PersonaRow({
  persona,
  resetting,
  resetVersion,
  onSavingChange,
  onRename,
}: {
  persona: FusePersonaConfig;
  resetting: boolean;
  resetVersion: number;
  onSavingChange: (id: FusePersonaId, saving: boolean) => void;
  onRename: (id: FusePersonaId, customName: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(persona.customName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef(false);
  const lastResetRef = useRef(resetVersion);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      editButtonRef.current?.focus();
    }
  }, [editing]);

  useEffect(() => {
    if (resetVersion === lastResetRef.current) return;
    lastResetRef.current = resetVersion;
    setEditing(false);
    setError(null);
  }, [resetVersion]);

  const isRenamed = persona.customName !== persona.defaultName;
  const trimmed = draft.trim();
  const rowDisabled = saving || resetting;
  const canSave =
    !rowDisabled &&
    trimmed.length > 0 &&
    trimmed.length <= PERSONA_NAME_MAX_LENGTH &&
    trimmed !== persona.customName;

  function startEdit() {
    setDraft(persona.customName);
    setError(null);
    setEditing(true);
  }

  function cancelEdit() {
    if (rowDisabled) return;
    setDraft(persona.customName);
    setError(null);
    restoreFocusRef.current = true;
    setEditing(false);
  }

  function handleFormKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== 'Escape') return;
    // Escape cancels the edit here. It must not close the Settings drawer.
    event.preventDefault();
    event.stopPropagation();
    cancelEdit();
  }

  async function handleSave() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    onSavingChange(persona.id, true);
    try {
      await onRename(persona.id, trimmed);
      restoreFocusRef.current = true;
      setEditing(false);
    } catch (reason: unknown) {
      setError(formatIpcError(reason));
    } finally {
      onSavingChange(persona.id, false);
      setSaving(false);
    }
  }

  const meta = (
    <div className="flex flex-wrap items-center gap-x-2 text-xs text-dim">
      <span>{persona.roleLabel}</span>
      {isRenamed && (
        <>
          <span aria-hidden="true" className="text-mute">
            ·
          </span>
          <span>Default: {persona.defaultName}</span>
        </>
      )}
    </div>
  );

  return (
    <li className="space-y-1">
      {editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleSave();
          }}
          onKeyDown={handleFormKeyDown}
          className="space-y-2"
        >
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="text"
              value={draft}
              maxLength={PERSONA_NAME_MAX_LENGTH}
              disabled={rowDisabled}
              autoComplete="off"
              spellCheck={false}
              aria-label={`Name of ${persona.defaultName}`}
              onChange={(event) => setDraft(event.target.value)}
              className="field h-8 min-w-0 flex-1"
            />
            <button type="submit" disabled={!canSave} className="btn btn-primary">
              {saving ? 'Saving' : 'Save'}
            </button>
            <button type="button" disabled={rowDisabled} onClick={cancelEdit} className="btn">
              Cancel
            </button>
          </div>
          {meta}
          <p className="text-xs text-dim">{persona.description}</p>
          {error && <ErrorNote message={error} />}
        </form>
      ) : (
        <>
          <div className="flex min-h-7 items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <span className="max-w-full min-w-0 truncate font-medium text-ink">
                {persona.customName}
              </span>
              {meta}
            </div>
            <button
              ref={editButtonRef}
              type="button"
              disabled={resetting}
              onClick={startEdit}
              aria-label={`Edit name of ${persona.defaultName}`}
              title="Edit name"
              className="icon-btn"
            >
              <Pencil size={14} strokeWidth={1.5} />
            </button>
          </div>
          <p className="text-xs text-dim">{persona.description}</p>
        </>
      )}
    </li>
  );
}

export function PersonaSettingsPanel({
  personas,
  onRename,
  onReset,
}: PersonaSettingsPanelProps) {
  const [savingIds, setSavingIds] = useState<ReadonlySet<FusePersonaId>>(() => new Set());
  const [resetting, setResetting] = useState(false);
  const [resetVersion, setResetVersion] = useState(0);
  const [resetError, setResetError] = useState<string | null>(null);

  const handleSavingChange = useCallback((id: FusePersonaId, saving: boolean) => {
    setSavingIds((previous) => {
      if (saving === previous.has(id)) return previous;
      const next = new Set(previous);
      if (saving) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const allDefault = personas.every((persona) => persona.customName === persona.defaultName);
  const busy = resetting || savingIds.size > 0;

  async function handleReset() {
    if (allDefault || busy) return;
    setResetting(true);
    setResetError(null);
    try {
      await onReset();
      setResetVersion((version) => version + 1);
    } catch (reason: unknown) {
      setResetError(formatIpcError(reason));
    } finally {
      setResetting(false);
    }
  }

  return (
    <section aria-label="Personas" className="card space-y-4 px-4 pt-3 pb-4 shadow-specular">
      <div className="flex h-8 items-center justify-between gap-3">
        <h3 className="font-medium">Personas</h3>
        <button
          type="button"
          disabled={allDefault || busy}
          onClick={() => void handleReset()}
          className="btn"
        >
          {resetting ? 'Resetting' : 'Reset to defaults'}
        </button>
      </div>
      {resetError && <ErrorNote message={resetError} />}
      <ul className="space-y-4">
        {personas.map((persona) => (
          <PersonaRow
            key={persona.id}
            persona={persona}
            resetting={resetting}
            resetVersion={resetVersion}
            onSavingChange={handleSavingChange}
            onRename={onRename}
          />
        ))}
      </ul>
    </section>
  );
}
