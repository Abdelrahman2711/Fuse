import type { FusePersonaConfig } from '@fuse/shared';
import { ArrowDown, Check, ChevronDown, Copy, RotateCcw } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Markdown } from './Markdown.tsx';
import { PersonaBadge } from './personas/PersonaBadge.tsx';

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function useFollow<T extends HTMLElement>(scope: string) {
  const scrollerRef = useRef<T>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const following = useRef(true);
  function jump() {
    following.current = true;
    setPaused(false);
    const el = scrollerRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: reduced() ? 'instant' : 'smooth' });
  }
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    const content = contentRef.current;
    if (!el || !content) return;
    following.current = true;
    setPaused(false);
    el.scrollTop = el.scrollHeight;
    let last = el.scrollTop;
    const track = () => {
      const bottom = el.scrollHeight - el.clientHeight - el.scrollTop < 4;
      if (bottom || el.scrollTop < last) {
        following.current = bottom;
        setPaused(!bottom);
      }
      last = el.scrollTop;
    };
    const observer = new ResizeObserver(() => {
      if (following.current) el.scrollTo({ top: el.scrollHeight, behavior: reduced() ? 'instant' : 'smooth' });
      else if (el.scrollHeight <= el.clientHeight) track();
    });
    function settle() {
      if (el && following.current) el.scrollTop = el.scrollHeight;
    }
    el.addEventListener('scrollend', settle);
    el.addEventListener('scroll', track);
    observer.observe(el);
    observer.observe(content);
    return () => {
      observer.disconnect();
      el.removeEventListener('scrollend', settle);
      el.removeEventListener('scroll', track);
    };
  }, [scope]);
  const button = paused && (
    <div className="sticky bottom-8 z-10 flex h-0 justify-center">
      <button className="chat-chip -translate-y-full shadow-lg" onClick={jump}>
        <ArrowDown size={14} />
        Jump to latest
      </button>
    </div>
  );
  return { scrollerRef, contentRef, button, jump };
}

export function Milestone({ label, detail }: { label: string; detail: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="chat-enter text-sm text-dim">
      <button className="chat-chip" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Check size={14} className="text-accent" />
        {label}
        <ChevronDown size={14} className={open ? 'rotate-180' : ''} />
      </button>
      <div
        className="grid transition-[grid-template-rows] duration-200"
        aria-hidden={!open}
        style={{ gridTemplateRows: open ? '1fr' : '0fr' }}
      >
        <div className="overflow-hidden">
          <p className="px-3 pt-2">{detail}</p>
        </div>
      </div>
    </div>
  );
}

function choices(text: string) {
  const ending = text.split('\n').at(-1) ?? '';
  if (/\b(i suggest|i recommend|i'd (start|use|keep)|shall we|does that|sound right|how about)\b/i.test(ending))
    return ['Sounds right', "Let's adjust it", 'Show me an example'];
  return /[?？]/.test(ending) ? ['Suggest a default', 'Show me an example', 'What are my options?'] : [];
}

interface ReplyProps {
  quickReplies?: string[];
  text: string;
  persona: FusePersonaConfig;
  animate: boolean;
  createdAt: number;
  onReply?: (text: string) => void;
  retry?: () => void;
  children?: React.ReactNode;
}

export function Reply({ text, quickReplies, persona, animate, createdAt, onReply, retry, children }: ReplyProps) {
  const [length, setLength] = useState(() =>
    animate && Date.now() - createdAt < 5000 && !reduced() ? 0 : text.length,
  );
  const [copy, setCopy] = useState('Copy');
  const [sending, setSending] = useState(false);
  const done = !animate || length >= text.length;
  useEffect(() => {
    if (!onReply) setSending(false);
  }, [onReply]);
  useEffect(() => {
    if (done) {
      setLength(text.length);
      return;
    }
    const words = text.match(/\S+\s*|\s+/g) ?? [];
    const step = Math.max(2, Math.ceil(words.length / 55));
    let i = 0,
      end = 0;
    const timer = setInterval(() => {
      for (let j = 0; j < step && i < words.length; j++) end += words[i++]!.length;
      setLength(end);
      if (i >= words.length) clearInterval(timer);
    }, 55);
    return () => clearInterval(timer);
  }, [done, text]);
  useEffect(() => {
    if (copy === 'Copy') return;
    const timer = setTimeout(() => setCopy('Copy'), 1600);
    return () => clearTimeout(timer);
  }, [copy]);
  const prefix = text.slice(0, length);
  const tail = prefix.match(/\S+\s*$/)?.[0] ?? '';
  const options = done && onReply ? (quickReplies?.length ? quickReplies : choices(text)) : [];
  return (
    <article className="group space-y-2">
      <div className="flex items-center gap-2">
        <PersonaBadge persona={persona} working={!done} progress={null} />
        <div className="flex items-center gap-1 text-xs text-dim opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100">
          <button
            className="icon-btn"
            aria-label="Copy reply"
            title={copy}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text);
                setCopy('Copied');
              } catch {
                setCopy('Copy failed');
              }
            }}
          >
            {copy === 'Copied' ? <Check size={14} /> : <Copy size={14} />}
          </button>
          {copy !== 'Copy' && <span role="status">{copy}</span>}
          {retry && done && (
            <button
              className="icon-btn"
              title="Request another answer"
              aria-label="Request another answer"
              onClick={retry}
            >
              <RotateCcw size={14} />
            </button>
          )}
        </div>
      </div>
      {done ? (
        <Markdown text={text} />
      ) : (
        <div
          role="button"
          tabIndex={0}
          aria-label="Show full reply"
          className="chat-reveal whitespace-pre-wrap break-words text-base leading-7"
          onClick={() => setLength(text.length)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') setLength(text.length);
          }}
        >
          {prefix.slice(0, prefix.length - tail.length)}
          <span key={length}>{tail}</span>
        </div>
      )}
      {done && children}
      {options.length > 0 && (
        <div className={'flex flex-wrap gap-2 pt-1 transition-opacity ' + (sending ? 'opacity-0' : '')}>
          {options.map((label, i) => (
            <button
              key={label}
              disabled={sending}
              className="chat-chip"
              style={{ animationDelay: i * 50 + 'ms' }}
              onClick={() => {
                setSending(true);
                onReply?.(label);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </article>
  );
}
