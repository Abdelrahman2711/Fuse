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
    label: 'Read and write files in this workspace',
    description: 'Lets the agent inspect, create, and edit files inside this project folder',
  },
  {
    key: 'allowGitWorktree',
    label: 'Create an isolated git worktree and branch',
    description: 'Keeps changes on a separate branch so your checkout stays untouched',
  },
  {
    key: 'allowTerminal',
    label: 'Run terminal commands',
    description: 'Lets the agent run builds, tests, and shell commands inside the worktree',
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
      <legend className="mb-2 text-xs font-medium text-dim">Permissions</legend>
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
