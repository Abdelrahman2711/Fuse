import { useState } from 'react';
import { validSite, type Site } from '../../../customSite.ts';

const blank = () => ({ label: '', title: '', body: '' });
const section = (layout: Site['sections'][number]['layout']) => ({ title: '', layout, items: [blank()] });

export function SiteEditor({ initial, title, save, cancel }: {
  initial: Site | null; title: string; save: (next: Site) => void; cancel: () => void;
}) {
  const [draft, set] = useState<Site>(() => initial ?? {
    brand:'', title:title.slice(0,120), intro:'', action:'Explore', palette:'ink', art:'orbit',
    sections:[section('cards'),section('faq')],
  });
  function update(change: (copy: Site) => void) {
    const copy = structuredClone(draft);
    change(copy);
    set(copy);
  }
  const css = 'block w-full min-w-0 rounded-lg border border-line bg-card p-2 text-sm';
  function field(name: string, value: string, limit: number, change: (d: Site, text: string) => void) {
    const props = { className: css, required:true, maxLength:limit, value,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        update(d => change(d,e.target.value)) };
    return <label className="block text-sm text-dim">{name}
      {limit >= 500 ? <textarea {...props} /> : <input {...props} />}
    </label>;
  }
  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (validSite(draft)) save(draft); }}>
      <p>Build your page locally. Fill in each field, then save to preview.</p>
      {field('Site name',draft.brand,60,(d,t) => d.brand=t)}
      {field('Headline',draft.title,120,(d,t) => d.title=t)}
      {field('Introduction',draft.intro,500,(d,t) => d.intro=t)}
      {field('Button text',draft.action,50,(d,t) => d.action=t)}
      <div className="grid grid-cols-2 gap-2">
        <label>Colors<select className={css} value={draft.palette} onChange={e => set({...draft,palette:e.target.value as Site['palette']})}>
          <option value="ink">Navy and cyan</option><option value="clay">Cream and orange</option>
          <option value="garden">Sage and lime</option><option value="dusk">Indigo and coral</option>
        </select></label>
        <label>Artwork<select className={css} value={draft.art} onChange={e => set({...draft,art:e.target.value as Site['art']})}>
          <option value="orbit">Orbit</option><option value="peaks">Mountains</option><option value="arches">Arches</option>
        </select></label>
      </div>
      {draft.sections.map((group,i) => (
        <fieldset className="min-w-0 space-y-2 rounded-xl border border-line p-3" key={i}>
          <legend>Section {i+1}</legend>
          {field('Section name',group.title,60,(d,t) => d.sections[i]!.title=t)}
          <label>Layout<select className={css} value={group.layout}
            onChange={e => update(d => d.sections[i]!.layout=e.target.value as typeof group.layout)}>
            <option value="cards">Cards</option><option value="timeline">Timeline</option>
            <option value="list">List</option><option value="faq">Questions and answers</option>
          </select></label>
          {group.items.map((item,j) => (
            <div className="space-y-2 border-t border-line pt-2" key={j}>
              {field('Short label or date',item.label,50,(d,t) => d.sections[i]!.items[j]!.label=t)}
              {field(group.layout==='faq'?'Question':'Heading',item.title,140,(d,t) => d.sections[i]!.items[j]!.title=t)}
              {field(group.layout==='faq'?'Answer':'Description',item.body,900,(d,t) => d.sections[i]!.items[j]!.body=t)}
              {group.items.length>1 && <button type="button" className="btn h-8" onClick={() => update(d => d.sections[i]!.items.splice(j,1))}>Remove item</button>}
            </div>
          ))}
          {group.items.length<8 && <button type="button" className="btn h-8" onClick={() => update(d => d.sections[i]!.items.push(blank()))}>Add item</button>}
          {draft.sections.length>2 && <button type="button" className="btn h-8" onClick={() => update(d => d.sections.splice(i,1))}>Remove section</button>}
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-2">
        {draft.sections.length<6 && <button type="button" className="btn h-9" onClick={() => update(d => d.sections.push(section('list')))}>Add section</button>}
        <button type="submit" disabled={!validSite(draft)} className="btn btn-primary h-9">Save and preview</button>
        <button type="button" className="btn h-9" onClick={cancel}>Cancel</button>
      </div>
    </form>
  );
}
