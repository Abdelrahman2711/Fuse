import type { AgentNode, LifecycleStage } from '@fuse/shared';
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { agentLabel } from '../lib/format.ts';
import { type Runner, runnerBlocker } from '../lib/runners.ts';
import { StatusDot } from './StatusDot.tsx';

/** A choice shown as a small capsule. `icon` takes the 16px column on the left. */
export function PillSelect({
  label,
  icon,
  value,
  onChange,
  children,
}: {
  label: string;
  icon: ReactNode;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <span className="pill relative min-w-0 transition-colors hover:border-line-strong hover:text-ink">
      <span className="pointer-events-none absolute left-1.5 flex">{icon}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="select h-7 max-w-72 truncate rounded-full pr-7 pl-6.5 leading-7"
      >
        {children}
      </select>
      <ChevronDown size={12} className="pointer-events-none absolute right-2.5" />
    </span>
  );
}

const isWorking = ({ status }: AgentNode) => status === 'running';

export function AgentSelect({
  runners,
  runner,
  stage,
  onChange,
}: {
  runners: Runner[];
  runner: Runner;
  stage: LifecycleStage;
  onChange: (runnerId: string) => void;
}) {
  return (
    <PillSelect
      label="Agent"
      icon={<StatusDot state={isWorking(runner) ? 'active' : 'on'} />}
      value={runner.id}
      onChange={onChange}
    >
      {runners.map((option) => {
        const blocker = runnerBlocker(option, stage);
        return (
          <option key={option.id} value={option.id} disabled={blocker !== null}>
            {agentLabel(option)}
            {blocker && ` · ${blocker}`}
          </option>
        );
      })}
    </PillSelect>
  );
}
