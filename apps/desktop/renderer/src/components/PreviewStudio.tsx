import { website, type SiteKind } from '../../../website.ts';
import { usePreviewSave } from '../lib/previewStorage.ts';
import { Monitor, Smartphone, Undo2, Redo2, Pencil } from 'lucide-react';
import { useState, type ReactNode } from 'react';

const accents = { Cobalt: '#2563eb', Teal: '#0f766e', Rose: '#be123c' };
type Design = { heading: string; accent: keyof typeof accents };

export function PreviewStudio({ kind, storage, initial, children }: { kind: SiteKind; storage: string; initial: string; children: (heading: string) => ReactNode }) {
  const [phone, setPhone] = useState(false);
  const original: Design = { heading: initial, accent: 'Cobalt' };
  const [design, store, saved] = usePreviewSave(storage + ':design', original,
    d => !!d && typeof d.heading === 'string' && !!d.heading.trim() && Object.hasOwn(accents, d.accent));
  const [history, setHistory] = useState<Design[]>([design]);
  const [index, setIndex] = useState(0);
  const [editing, setEditing] = useState(false);
  const current = history[index]!;
  function save(next: Design) {
    setEditing(false);
    if (current.heading === next.heading && current.accent === next.accent) return;
    const updated = [...history.slice(0, index + 1), next].slice(-51);
    store(next);
    setHistory(updated);
    setIndex(updated.length - 1);
  }

  return (
    <section aria-label="Preview studio" className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Preview width" className="flex gap-1">
          {([false, true] as const).map(small => (
            <button key={String(small)} type="button" aria-pressed={small === phone}
              className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-dim aria-pressed:bg-blue-600 aria-pressed:text-white"
              onClick={() => setPhone(small)}>
              {small ? <Smartphone /> : <Monitor />}{small ? 'Phone' : 'Desktop'}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Preview accent" className="flex items-center gap-1">
          {(Object.keys(accents) as Design['accent'][]).map(accent => (
            <button key={accent} type="button" aria-label={accent + ' accent'} title={accent}
              disabled={editing} aria-pressed={current.accent === accent}
              className="rounded-full border-2 border-transparent p-1 aria-pressed:border-current disabled:opacity-50"
              onClick={() => save({ ...current, accent })}>
              <span className="block size-5 rounded-full" style={{ background: accents[accent] }} />
            </button>
          ))}
        </div>
        <button type="button" className="btn ml-auto h-9" disabled={editing}
          onClick={() => setEditing(true)}><Pencil />Edit heading</button>
        <button type="button" className="btn h-9" disabled={editing || index === 0}
          aria-label="Undo design change" title="Undo design change" onClick={() => { store(history[index - 1]!); setIndex(index - 1); }}><Undo2 /></button>
        <button type="button" className="btn h-9" disabled={editing || index === history.length - 1}
          aria-label="Redo design change" title="Redo design change" onClick={() => { store(history[index + 1]!); setIndex(index + 1); }}><Redo2 /></button>
      </div>
      <button type="button" className="btn h-8 text-sm" onClick={() => save(original)}
        disabled={editing || (current.heading === initial && current.accent === original.accent)}>Reset design</button>
      {editing && (
        <form className="flex flex-wrap gap-2" onSubmit={event => {
          event.preventDefault();
          const heading = String(new FormData(event.currentTarget).get('heading')).trim();
          if (heading) save({ ...current, heading });
        }}>
          <input autoFocus required name="heading" aria-label="Preview heading" maxLength={64} pattern=".*\S.*"
            className="min-w-0 flex-1 rounded-lg border border-line px-3" defaultValue={current.heading}
            onFocus={event => event.target.select()} onKeyDown={event => {
              if (event.key === 'Escape') setEditing(false);
            }} />
          <button className="btn btn-primary h-9">Save heading</button>
          <button type="button" className="btn h-9" onClick={() => setEditing(false)}>Cancel</button>
        </form>
      )}
      <div className="mx-auto w-full" style={{ maxWidth: phone ? 375 : '100%', accentColor: accents[current.accent],
        ...{ '--preview-color': accents[current.accent] } }}>
        {children(current.heading)}
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line p-3">
        <button type="button" className="btn btn-primary h-10" disabled={editing} onClick={() => {
          const html = website(kind, current.heading, accents[current.accent]);
          const link = document.createElement('a');
          link.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
          link.download = kind === 'egypt' ? 'egypt-history.html' : kind === 'tasks' ? 'tasks.html' : 'dubai-weather.html';
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        }}>Download website</button>
        <p className="min-w-0 flex-1 basis-48 text-sm text-dim">
          Open the HTML file in your browser. {kind === 'tasks'
            ? 'Starts empty. Your preview tasks stay private.'
            : kind === 'egypt' ? 'Includes an illustrated timeline.' : 'Uses sample weather data.'}
        </p>
      </div>
      <p className="text-center text-xs text-dim" role="status">
        {phone ? 'Phone · up to 375 px' : 'Desktop · full width'} · {current.accent} · {saved ? 'Design saved on this device' : 'Unable to save design'}
      </p>
    </section>
  );
}
