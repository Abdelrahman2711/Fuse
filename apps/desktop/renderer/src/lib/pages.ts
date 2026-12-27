import { House, type LucideIcon } from 'lucide-react';

/** What fills the canvas: a mission, or a page about all of them. */
export type Page = 'mission' | 'home' | 'board' | 'team' | 'memory' | 'runs' | 'usage';

export interface PageEntry {
  id: Exclude<Page, 'mission'>;
  label: string;
  icon: LucideIcon;
}

/** The pages in the rail, in this order: Home, Board, Team, Memory, Runs, Usage. Add one when it is built. */
export const PAGES: readonly PageEntry[] = [{ id: 'home', label: 'Home', icon: House }];
