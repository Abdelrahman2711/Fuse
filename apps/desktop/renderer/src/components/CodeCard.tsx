import { Check, Copy } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { type TokenKind, highlight } from '../lib/code.ts';

const TOKEN_CLASSES: Record<TokenKind, string> = {
  plain: '',
  comment: 'text-mute',
  string: 'text-dim',
  number: 'text-cobalt-soft',
  keyword: 'text-cobalt-soft',
};

interface CodeCardProps {
  /** What the card shows, for example "Code", or an agent and what it did. */
  action: string;
  path: string | null;
  language: string | null;
  code: string;
}

export function CodeCard({ action, path, language, code }: CodeCardProps) {
  const [copied, setCopied] = useState(false);
  const tokens = useMemo(() => highlight(code, language), [code, language]);
  const lines = code.split('\n').length;

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <figure className="card overflow-hidden">
      <figcaption className="flex h-10 items-center justify-between gap-4 px-4 text-xs">
        <span className="shrink-0 text-dim">{action}</span>
        {path && (
          <span className="truncate font-mono text-dim" title={path}>
            {path}
          </span>
        )}
      </figcaption>
      {/* tabIndex lets the keyboard scroll long lines. */}
      <pre
        tabIndex={0}
        aria-label={path ?? 'Code'}
        className="mx-1.5 overflow-x-auto rounded-md bg-well px-3.5 py-3 font-mono text-xs leading-5"
      >
        <code>
          {tokens.map((token, index) => (
            <span key={index} className={TOKEN_CLASSES[token.kind]}>
              {token.text}
            </span>
          ))}
        </code>
      </pre>
      <div className="flex h-10 items-center justify-between pr-1.5 pl-4 text-xs text-dim">
        <span className="font-mono">
          {lines} {lines === 1 ? 'line' : 'lines'}
          {language && ` · ${language}`}
        </span>
        <button
          type="button"
          onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true))}
          className="row h-7 w-auto text-xs"
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </figure>
  );
}
