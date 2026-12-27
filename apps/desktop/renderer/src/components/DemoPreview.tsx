import { useRef, useState } from 'react';
import { demoKind } from '../../../demoKind.ts';
import { DubaiPreview } from './DubaiPreview.tsx';

export function DemoPreview({ title }: { title: string }) {
  const kind = demoKind(title);
  if (kind === 'weather' && /\bdubai\b/i.test(title)) return <DubaiPreview />;
  if (kind === 'tasks') return <TaskPreview />;
  return null;
}

function TaskPreview() {
  const nextId = useRef(1);
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const [due, setDue] = useState('');
  const [filter, setFilter] = useState<'All' | 'Open' | 'Done'>('All');
  const [tasks, setTasks] = useState<{ id: number; name: string; due: string; done: boolean }[]>([]);
  const count = tasks.filter(task => task.done).length;
  const visible = tasks.filter(task => filter === 'All' || task.done === (filter === 'Done'));
  return (
    <section aria-label="Task list preview" className="card mt-3 space-y-3 bg-gradient-to-br from-blue-500/15 to-transparent p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">My tasks</h3>
        <span role="status" className="text-sm">{count} of {tasks.length} done</span>
      </div>
      <form className="flex flex-wrap items-center gap-2" onSubmit={event => {
        event.preventDefault();
        const name = draft.trim();
        if (!name) return;
        setTasks([...tasks, { id: nextId.current++, name, due, done: false }]);
        setDue('');
        if (filter === 'Done') setFilter('Open');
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
        <button className="btn h-9" disabled={!draft.trim()}>Add task</button>
      </form>
      <div role="group" aria-label="Filter tasks" className="flex gap-1">
        {(['All', 'Open', 'Done'] as const).map(value => (
          <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}
            className="rounded-lg px-3 py-1.5 text-sm hover:bg-blue-500/20 aria-pressed:bg-blue-600 aria-pressed:text-white">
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
            <button type="button" aria-label={'Remove ' + task.name} className="text-sm text-dim hover:underline"
              onClick={() => setTasks(tasks.filter(item => item.id !== task.id))}>Remove</button>
          </li>
        ))}
      </ul>
      <p className="text-sm text-dim">Offline demo · Tasks reset when you leave this preview.</p>
    </section>
  );
}
