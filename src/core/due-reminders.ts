import { query, taskContainerChain } from './state';
import type { State } from './types';

export interface DueReminderRow { id: string; name: string; dueAt: string; projectName: string }

/**
 * Active tasks due in [from, until) (floating local "YYYY-MM-DDTHH:mm"), soonest first: the iPhone schedules a local
 * notification for each before it is due. Tasks in completed, dropped or deleted projects or parents are left out.
 */
export function dueReminderRows(state: State, from: string, until: string, limit = 50): DueReminderRow[] {
 return query(state)
  .filter(t => t.status === 'active' && !t.deleted && typeof t.dueAt === 'string' && t.dueAt >= from && t.dueAt < until)
  .sort((a, b) => (a.dueAt! < b.dueAt! ? -1 : a.dueAt! > b.dueAt! ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  .slice(0, limit)
  .map(t => {
   const root = taskContainerChain(state, t.id, new Map()).root;
   const projectName = root?.kind === 'project' ? String(state.entities.project[root.id]?.fields.name?.value ?? '') : '';
   return { id: t.id, name: t.name, dueAt: t.dueAt!, projectName };
  });
}
