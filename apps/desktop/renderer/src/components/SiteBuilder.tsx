import { SiteEditor } from './SiteEditor.tsx';
import { useEffect, useRef, useState } from 'react';
import { renderSite, validSite, type SiteTurn, type Site } from '../../../customSite.ts';
import { previewPrefix, usePreviewSave } from '../lib/previewStorage.ts';

interface Props {
  title: string;
  id: string;
  run: string;
  cancel: (id: string) => Promise<void>;
  generate: (id: string, direction: string, context?: string) => Promise<string>;
}

export function SiteBuilder({ title, id, run, generate, cancel }: Props) {
  const [site, save, saved] = usePreviewSave<Site | null>(previewPrefix(id) + run + ':site', null,
    value => value !== null && validSite(value));
  const key = previewPrefix(id) + run;
  const [turns, record, chatSaved] = usePreviewSave<SiteTurn[]>(key + ':chat', [], list =>
    Array.isArray(list) && list.every(t => t && typeof t.request === 'string' && typeof t.answer === 'string' && typeof t.outcome === 'string'));
  const [message, write] = useState('');
  const [proposal, propose] = useState<Site | null>(null);
  const [original, compare] = useState(false);
  const [undo, remember] = useState<Site | null>(null);
  const [talking, talk] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [turns, talking]);
  const [direction, setDirection] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, edit] = useState(false);
  const [phone, setPhone] = useState(false);
  const active = useRef(false);
  useEffect(() => () => {
    if (active.current) void cancel(id).catch(() => {});
  }, [id, cancel]);
  const preview = proposal && !original ? proposal : site;
  const html = preview ? renderSite(preview) : '';

  function finish(outcome: string) {
    record(turns.map((t,i) => i === turns.length - 1 ? {...t,outcome} : t));
    compare(false);
    propose(null);
  }

  async function send() {
    const request = message.trim();
    if (!site || !request || active.current || proposal) return;
    active.current = true;
    setBusy(true); talk(true); setError('');
    try {
      const context = JSON.stringify({site, history: turns.slice(-6)});
      const reply = JSON.parse(await generate(id, request, context));
      if (typeof reply.answer !== 'string' || (reply.proposal && !validSite(reply.proposal)))
        throw new Error('Please quit Fuse and reopen it to load website chat.');
      record([...turns, { request, answer: reply.answer, outcome: reply.proposal ? 'Suggestion' : 'Advice' }].slice(-30));
      propose(reply.proposal);
      compare(false);
      write('');
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method .*?: Error: /, '') : 'Please try again.');
    } finally { active.current = false; setBusy(false); talk(false); }
  }

  async function build() {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError('');
    try {
      const next = JSON.parse(await generate(id, direction)) as Site;
      if (!validSite(next)) throw new Error('Incomplete draft');
      remember(site); save(next); record([]);
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method .*?: Error: /, '') : 'No website returned. Try again.');
    } finally { active.current = false; setBusy(false); }
  }
  if (editing) return (
    <section className="card my-4 p-5">
      <SiteEditor initial={site} title={title} save={next => {
        remember(site); save(next); record([]); setError(''); edit(false);
      }} cancel={() => edit(false)} />
    </section>
  );
  return (
    <section aria-label="AI website builder" className="card my-4 space-y-3 p-5">
      {site && <div className="space-y-3">
        <h3 className="font-semibold">Chat about your website</h3>
        <p className="text-sm text-dim">Ask for advice or a change. Sending shares this page and up to six recent exchanges with Fuse’s cloud service.</p>
        <div ref={log} role="log" className="max-h-60 space-y-3 overflow-y-auto break-words">
          {turns.map((t,i) => <div key={i} className="space-y-2">
            <p className="ml-auto w-fit max-w-[90%] rounded-xl bg-blue-600/20 px-3 py-2">{t.request}</p>
            <p className="whitespace-pre-wrap">{t.answer}</p>
            <small className="text-dim">{t.outcome}</small>
          </div>)}
          {talking && <p>Working on your request…</p>}
        </div>
        {!chatSaved && <p role="alert">Chat history could not be saved.</p>}
        {!proposal && <>
          {!message && !busy && <div className="flex flex-wrap gap-2">
            {['What could look better?', 'Use warmer colors', 'Add an FAQ'].map(text =>
              <button type="button" key={text} className="chat-chip" onClick={() => write(text)}>{text}</button>)}
          </div>}
          <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); void send(); }}>
            <textarea aria-label="Website chat" className="min-w-0 flex-1 basis-56 rounded-lg border border-line p-3"
              placeholder="Try “Shorten the headline and keep the rest as it is”" rows={2}
              value={message} disabled={busy} maxLength={1000} onChange={e => write(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault(); void send();
                }
              }} />
            <button className="btn btn-primary h-10" disabled={busy || !message.trim()}>Send request</button>
          </form>
        </>}
        {proposal && <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">{original ? 'Current website' : 'Suggested changes'}</span>
          <button className="btn h-9" onClick={() => compare(!original)}>{original ? 'Show suggestion' : 'Show original'}</button>
          <button className="btn btn-primary h-9" onClick={() => {
            remember(site); save(proposal); finish('Applied');
          }}>Apply changes</button>
          <button className="btn h-9" onClick={() => finish('Discarded')}>Discard</button>
        </div>}
        {undo && !proposal && !busy && <button className="btn h-9" onClick={() => {
          save(undo); remember(null);
          if (turns.at(-1)?.outcome === 'Applied') finish('Undone');
        }}>Undo last change</button>}
        {talking && <button className="btn h-9" onClick={() => void cancel(id)}>Stop request</button>}
      </div>}
      <details open={!site || (busy && !talking)} hidden={!!proposal || talking}>
      <summary className="cursor-pointer text-sm text-dim">{site ? 'Start over with a new design' : 'Create a custom website'}</summary>
      <p className="text-sm text-dim">Build offline by filling in a page, or generate one with AI. Only AI generation sends your idea, planning answers and instructions below to Fuse’s cloud service. No workspace files are sent.</p>
      <textarea className="w-full rounded-lg border border-line p-3" aria-label="Website instructions"
        placeholder="Optional — describe the look, sections and audience you want" maxLength={1000}
        value={direction} onChange={e => setDirection(e.target.value)} disabled={busy} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary h-10" disabled={busy} onClick={build}>
          {busy ? 'Creating website…' : site ? 'Generate replacement' : 'Generate AI website'}
        </button>
        {busy && <button type="button" className="btn h-10" onClick={() =>
          void cancel(id).catch(() => setError('Could not stop generation.'))}>Stop generation</button>}
      </div>
      </details>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn h-10" disabled={busy || !!proposal} onClick={() => edit(true)}>
          {site ? 'Edit website' : 'Build offline'}
        </button>
        {site && <>
          <button type="button" className="btn h-10" onClick={() => setPhone(!phone)}>{phone ? 'Full width' : 'Phone width'}</button>
          <button type="button" className="btn h-10" disabled={!!proposal} onClick={() => {
            const link = document.createElement('a');
            link.download = 'index.html';
            link.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 30000);
          }}>Download custom website</button>
        </>}
      </div>
      {error && <p role="alert">{error}</p>}
      {site && <>
        <p className="text-sm text-dim">{saved ? 'Saved on this device.' : 'Save failed. Download to keep this page.'} {proposal ? 'Apply changes to save this suggestion.' : 'Check facts before sharing.'}</p>
        <iframe sandbox="" title="Custom website preview" srcDoc={html}
          className="mx-auto block h-[560px] w-full rounded-xl border border-line" style={{maxWidth:phone ? 375 : '100%'}} />
      </>}
    </section>
  );
}
