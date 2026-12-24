import type { EnginePermissions } from '@fuse/shared';
import { Check } from 'lucide-react';

interface PermissionItem {
  key: keyof EnginePermissions;
  label: string;
  description: string;
}

const PERMISSION_ITEMS: readonly PermissionItem[] = [
  {
    key: 'allowWorkspaceRW',
    label: 'Read and write files in this project',
    description: 'Fuse reads, creates, and edits files inside the project folder only',
  },
  {
    key: 'allowGitWorktree',
    label: 'Create an isolated git worktree and branch',
    description: 'Changes stay on their own branch until you merge. Without git, Fuse works in the folder itself',
  },
  {
    key: 'allowTerminal',
    label: "Run the project's own commands",
    description: 'Installs its packages and runs its typecheck, build, and test scripts, with your user rights',
  },
];

interface PermissionChecksProps {
  permissions: EnginePermissions;
  disabled: boolean;
  onChange: (next: EnginePermissions) => void;
}

export function PermissionChecks({ permissions, disabled, onChange }: PermissionChecksProps) {
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="mb-2 text-xs font-medium text-dim">Permissions. A build needs all three</legend>
      {PERMISSION_ITEMS.map(({ key, label, description }) => {
        const checked = permissions[key];
        return (
          <label
            key={key}
            className={`option items-start ${disabled ? 'cursor-default opacity-45 hover:border-line hover:text-dim' : ''}`}
          >
            <input
              type="checkbox"
              checked={checked}
              disabled={disabled}
              onChange={(event) => onChange({ ...permissions, [key]: event.target.checked })}
              className="sr-only"
            />
            <span aria-hidden="true" className="option-mark mt-0.5 rounded">
              {checked && <Check size={12} strokeWidth={2.5} />}
            </span>
            <span className="min-w-0 flex-1 space-y-0.5">
              <span className="block text-sm text-ink">{label}</span>
              <span className="block text-xs text-dim">{description}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
