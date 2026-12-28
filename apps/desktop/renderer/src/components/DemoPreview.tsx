import { eras } from '../../../website.ts';
import { previewPrefix, usePreviewSave } from '../lib/previewStorage.ts';
import { PreviewStudio } from './PreviewStudio.tsx';
import { useRef, useState } from 'react';
import { demoKind } from '../../../demoKind.ts';
import { DubaiPreview } from './DubaiPreview.tsx';

export function DemoPreview({ title, missionId, runId }: { title: string; missionId: string; runId: string }) {
  const storage = previewPrefix(missionId) + runId;
  const kind = demoKind(title);
  const weather = kind === 'weather' && /\bdubai\b/i.test(title);
  if (/egypt/i.test(title) && /histor|ancient|pharaoh/i.test(title)) {
    return (
      <PreviewStudio kind="egypt" key={storage} storage={storage} initial="The history of Egypt">
        {heading => (
          <section className="card mt-3 space-y-3 p-5">
            <h3 className="text-2xl font-semibold break-words">{heading}</h3>
            <p>Six moments along the Nile · Select a date to explore</p>
            {eras.map(([date, name, story]) => (
              <details key={date} className="border-t border-line pt-2">
                <summary className="cursor-pointer">{date} · {name}</summary>
                <p className="mt-2 text-dim">{story}</p>
              </details>
            ))}
          </section>
        )}
      </PreviewStudio>
    );
  }
  if (!weather && kind !== 'tasks') return null;
  return (
    <PreviewStudio kind={weather ? 'weather' : 'tasks'} key={storage} storage={storage} initial={weather ? 'Dubai · Sample forecast' : 'My tasks'}>
      {heading => weather ? <DubaiPreview heading={heading} /> : <TaskPreview storage={storage} heading={heading} />}
    </PreviewStudio>
  );
}

type Task = { id: number; name: string; due: string; done: boolean };

function TaskPreview({ heading, storage }: { heading: string; storage: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const [due, setDue] = useState('');
  const [filter, setFilter] = useState<'All' | 'Open' | 'Done'>('All');
  const [tasks, setTasks, saved] = usePreviewSave<Task[]>(storage + ':tasks', [], value =>
    Array.isArray(value) && value.every(t => t && Number.isSafeInteger(t.id) && typeof t.name === 'string' &&
      typeof t.due === 'string' && typeof t.done === 'boolean'));
  const nextId = useRef(tasks.reduce((n, task) => Math.max(n, task.id + 1), 1));
  const [editing, setEditing] = useState<number | null>(null);
  const [removed, setRemoved] = useState<{ task: Task; index: number } | null>(null);
  const count = tasks.filter(task => task.done).length;
  const visible = tasks.filter(task => filter === 'All' || task.done === (filter === 'Done'));
  return (
    <section aria-label="Task list preview" className="card mt-3 space-y-3 bg-gradient-to-br from-[var(--preview-color)]/15 to-transparent p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 break-words font-semibold">{heading}</h3>
        <span role="status" className="text-sm">{count} of {tasks.length} done</span>
      </div>
      <form className="flex flex-wrap items-center gap-2" onSubmit={event => {
        event.preventDefault();
        const name = draft.trim();
        if (!name) return;
        if (editing !== null) {
          setTasks(tasks.map(t => t.id === editing ? { ...t, name, due } : t));
          setEditing(null);
        } else setTasks([...tasks, { id: nextId.current++, name, due, done: false }]);
        setDue('');
        if (editing === null && filter === 'Done') setFilter('Open');
        setDraft('');
        input.current?.focus();
      }}>
        <input ref={input} aria-label="New task" placeholder="What do you need to do?" maxLength={160}
          className="h-9 min-w-0 flex-1 basis-44 rounded-lg border border-current/20 px-3 text-sm"
          value={draft} onChange={event => setDraft(event.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          Due (optional)
          <input type="date" value={due} onChange={event => setDue(event.target.value)}
            className="h-9 rounded-lg border border-current/20 px-2 [color-scheme:dark]" />
        </label>
        <button className="btn h-9" disabled={!draft.trim()}>{editing === null ? 'Add task' : 'Save task'}</button>
        {editing !== null && <button type="button" className="btn h-9" onClick={() => {
          setEditing(null); setDraft(''); setDue('');
        }}>Cancel</button>}
      </form>
      <div role="group" aria-label="Filter tasks" className="flex gap-1">
        {(['All', 'Open', 'Done'] as const).map(value => (
          <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}
            className="rounded-lg px-3 py-1.5 text-sm hover:bg-blue-500/20 aria-pressed:bg-[var(--preview-color)] aria-pressed:text-white">
            {value}
          </button>
        ))}
      </div>
      {!visible.length && <p className="text-sm text-dim">
        {filter === 'All' ? 'Add your first task above.' : filter === 'Open' ? 'No open tasks.' : 'No completed tasks yet.'}
      </p>}
      <ul className="divide-y divide-current/10">
        {visible.map(task => (
          <li key={task.id} className="flex flex-wrap items-center gap-3 py-2">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
              <input type="checkbox" checked={task.done} onChange={() =>
                setTasks(tasks.map(item => item.id === task.id ? { ...item, done: !item.done } : item))} />
              <span className={task.done ? 'break-all text-dim line-through' : 'break-all'}>{task.name}</span>
            </label>
            {task.due && (
              <time dateTime={task.due} className="text-sm text-dim">
                Due {new Date(task.due + 'T12:00:00').toLocaleDateString(undefined, { dateStyle: 'medium' })}
              </time>
            )}
            <button type="button" className="text-sm hover:underline disabled:opacity-50"
              disabled={editing !== null || !!draft || !!due} aria-label={'Edit ' + task.name}
              onClick={() => {
                setEditing(task.id); setDraft(task.name); setDue(task.due); input.current?.focus();
              }}>Edit</button>
            <button type="button" disabled={editing === task.id} aria-label={'Remove ' + task.name} className="text-sm text-dim hover:underline"
              onClick={() => {
                setRemoved({ task, index: tasks.indexOf(task) });
                setTasks(tasks.filter(item => item.id !== task.id));
              }}>Remove</button>
          </li>
        ))}
      </ul>
      {removed && <div className="flex items-center justify-between gap-2" role="status">
        <span className="truncate">Removed “{removed.task.name}”</span>
        <button type="button" className="btn h-9" onClick={() => {
          const restored = tasks.slice();
          restored.splice(removed.index, 0, removed.task);
          setTasks(restored); setFilter('All'); setRemoved(null);
        }}>Undo removal</button>
      </div>}
      <p className="text-sm text-dim">{saved ? 'Tasks saved on this device' : 'Unable to save tasks on this device'}</p>
    </section>
  );
}
