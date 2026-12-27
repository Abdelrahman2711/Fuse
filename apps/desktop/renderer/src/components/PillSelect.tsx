import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';

/** A choice shown as a small capsule. `icon` takes the 16px column on the left. */
export function PillSelect({
  label,
  icon,
  text,
  value,
  onChange,
  children,
}: {
  label: string;
  icon: ReactNode;
  /** The chosen option. */
  text: string;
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
        className="select h-7 max-w-72 overflow-clip rounded-full pr-7 pl-6.5 leading-7 text-transparent"
      >
        {children}
      </select>
      {/* The text inside a customizable select cannot end in an ellipsis, so it only sets the width. */}
      <span aria-hidden="true" className="pointer-events-none absolute right-7 left-6.5 truncate">
        {text}
      </span>
      <ChevronDown size={12} className="pointer-events-none absolute right-2.5" />
    </span>
  );
}
