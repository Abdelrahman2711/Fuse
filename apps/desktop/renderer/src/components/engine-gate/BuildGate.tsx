import type { EnginePermissions } from '@fuse/shared';
import { FileText } from 'lucide-react';
import { useState } from 'react';
import { ErrorNote } from '../ErrorNote.tsx';
import { PermissionChecks } from './PermissionChecks.tsx';

interface BuildGateProps {
  /** The mission's title. */
  title: string;
  agentName: string;
  /** Goes back to read the locked spec. */
  onViewSpec: () => void;
  onGrant: (permissions: EnginePermissions) => void;
  granting: boolean;
  error: string | null;
}

/** Nothing is built, and no project file is read or sent, before the user allows it here. */
export function BuildGate({ title, agentName, onViewSpec, onGrant, granting, error }: BuildGateProps) {
  const [permissions, setPermissions] = useState<EnginePermissions>({
    allowWorkspaceRW: false,
    allowGitWorktree: false,
    allowTerminal: false,
  });
  const allAllowed = Object.values(permissions).every(Boolean);

  return (
    <main aria-label="Permission to build" className="zone-scroll h-full px-4">
      <div className="mx-auto w-full max-w-[780px] py-8">
        <p className="truncate text-dim" title={title}>
          {title}
        </p>
        <h1 className="mt-1 text-title font-light">Allow {agentName} to build</h1>
        <p className="mt-1.5 text-dim">The spec is locked. Before the first line of code, decide what Fuse may do here</p>

        <section aria-label="Permissions" className="card mt-6 space-y-4 p-4 shadow-specular">
          <PermissionChecks permissions={permissions} disabled={granting} onChange={setPermissions} />
          <p className="text-xs text-dim">
            To write the code, Fuse sends the spec, your messages, and files of this project to its cloud service and the
            AI services behind it. Files that hold secrets, such as .env and private keys, are never sent.
          </p>
          {error && <ErrorNote message={error} />}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onViewSpec} className="btn">
              <FileText size={14} />
              View Spec
            </button>
            <button
              type="button"
              disabled={!allAllowed || granting}
              onClick={() => onGrant(permissions)}
              className="btn btn-primary"
            >
              {granting ? 'Saving' : 'Allow and continue'}
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
