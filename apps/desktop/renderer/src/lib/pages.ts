import { Blocks, Brain, Gauge, House, type LucideIcon, Play, Users } from 'lucide-react';

/** What fills the canvas: a mission, or a page about all of them. */
export type Page = 'mission' | 'home' | 'agents' | 'runs' | 'brain' | 'skills' | 'usage';

export interface PageEntry {
  id: Exclude<Page, 'mission'>;
  label: string;
  icon: LucideIcon;
}

/** The pages in the rail, by group. The first group has no name. Add a page when it is built. */
export const PAGE_GROUPS: readonly { title: string | null; pages: readonly PageEntry[] }[] = [
  {
    title: null,
    pages: [
      { id: 'home', label: 'Home', icon: House },
      { id: 'agents', label: 'Agents', icon: Users },
      { id: 'runs', label: 'Runs', icon: Play },
    ],
  },
  {
    title: 'Knowledge',
    pages: [
      { id: 'brain', label: 'Brain', icon: Brain },
      { id: 'skills', label: 'Skills', icon: Blocks },
    ],
  },
  { title: 'System', pages: [{ id: 'usage', label: 'Usage', icon: Gauge }] },
];

export const PAGES: readonly PageEntry[] = PAGE_GROUPS.flatMap(({ pages }) => pages);
