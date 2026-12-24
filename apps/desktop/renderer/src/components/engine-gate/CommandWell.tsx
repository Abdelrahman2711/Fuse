import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';

interface CommandWellProps {
  command: string;
  disabled?: boolean;
}

export function CommandWell({ command, disabled = false }: CommandWellProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  function copy() {
    if (!navigator.clipboard) return;
    void navigator.clipboard
      .writeText(command)
      .then(() => setCopied(true))
      .catch(() => {});
  }

  return (
    <div className="flex items-center gap-2 rounded-lg border border-line bg-well py-1.5 pr-1.5 pl-3">
      <code className="min-w-0 flex-1 overflow-x-auto font-mono text-xs leading-5 whitespace-pre text-ink select-all">
        {command}
      </code>
      <button
        type="button"
        disabled={disabled}
        onClick={copy}
        className="btn h-7 shrink-0 gap-1.5 px-2.5 text-xs"
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}
