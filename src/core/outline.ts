import { moveOps, type Target } from './move';
import { rankBetween, rankSequence, sortSiblings } from './rank';
import { taskStatus, taskContainerChain } from './state';
import type { Item, Location, Op, State } from './types';

const location = (item: Item | undefined) => item?.fields.location?.value as Location | undefined;
const same = (a: Location | undefined, b: Location) => a?.kind === b.kind && (a.kind === 'inbox' || b.kind !== 'inbox' && a.id === b.id);
const siblings = (state: State, loc: Location) => sortSiblings(Object.values(state.entities.task).filter(i => !i.deleted && same(location(i), loc)));

/** Indent under the previous active/on-hold sibling; outdent lands right below the former parent, so indent then
 *  outdent puts a task back where it was (2026-11-13; it used to go to the end of the upper level). */
export function indentTarget(state: State, id: string, outdent = false): Target | null {
  const item = state.entities.task[id], loc = location(item);
  if (!item || item.deleted || !loc) return null;
  if (outdent) {
    if (loc.kind !== 'task') return null;
    const parent = state.entities.task[loc.id], up = location(parent);
    if (!parent || parent.deleted || !up) return null;
    return {entity: 'task', id: parent.id, edge: 'bottom'};
  }
  const group = siblings(state, loc).filter(i => ['active', 'onHold'].includes(taskStatus(i)));
  const index = group.findIndex(i => i.id === id);
  return index > 0 ? {entity: 'task', id: group[index - 1].id, edge: 'center'} : null;
}
export function indentAvailability(state: State, id: string) {
  return {indent: !!indentTarget(state, id), outdent: !!indentTarget(state, id, true)};
}
export function indentOps(state: State, id: string): Op[] | null {
  const target = indentTarget(state, id);
  return target ? moveOps(state, {entity: 'task', ids: [id]}, target) : null;
}
export function outdentOps(state: State, id: string): Op[] | null {
  const target = indentTarget(state, id, true);
  return target ? moveOps(state, {entity: 'task', ids: [id]}, target) : null;
}

/** Drop a task on the iPhone outline: beside a task (joining its level) or onto it (a subtask), as on the web.
 *  Nothing when it would stay where it is or land inside itself. */
export function taskDropOps(state: State, id: string, target: string, edge: Target['edge']): Op[] {
  const source = state.entities.task[id], destination = state.entities.task[target];
  const from = location(source), beside = location(destination);
  if (!source || source.deleted || !destination || destination.deleted || !from || !beside || id === target) return [];
  if (edge === 'center') { if (from.kind === 'task' && from.id === target) return []; }
  else if (same(from, beside)) {
    const order = siblings(state, from).map(i => i.id);
    if (order.indexOf(id) === order.indexOf(target) + (edge === 'top' ? -1 : 1)) return [];
  }
  return moveOps(state, {entity: 'task', ids: [id]}, {entity: 'task', id: target, edge}) ?? [];
}

export type TaskPlacement = {at: 'top'; location: Location} | {at: 'after' | 'child'; anchor: string};
/** Create and, only when needed for legacy/equal ranks, rebalance siblings atomically. */
export function outlineCreateOps(state: State, id: string, fields: Record<string, unknown>, placement: TaskPlacement): Op[] {
  if (state.entities.task[id]) throw new Error('Task already exists');
  let loc: Location, index: number;
  if (placement.at === 'top') { loc = placement.location; index = 0; }
  else {
    const anchor = state.entities.task[placement.anchor];
    if (!anchor || anchor.deleted || !location(anchor)) throw new Error('Missing anchor task');
    loc = placement.at === 'child' ? {kind: 'task', id: anchor.id} : location(anchor)!;
    index = placement.at === 'child' ? siblings(state, loc).length : siblings(state, loc).findIndex(i => i.id === anchor.id) + 1;
  }
  if (loc.kind !== 'inbox' && (!state.entities[loc.kind][loc.id] || state.entities[loc.kind][loc.id].deleted)) throw new Error('Missing destination');
  const group = siblings(state, loc), before = group[index - 1]?.fields.rank?.value, after = group[index]?.fields.rank?.value;
  let rank: string, updates: Op[] = [];
  if (placement.at === 'top') {
    const first = group.find(i => typeof i.fields.rank?.value === 'string');
    rank = rankBetween(null, (first?.fields.rank?.value as string | undefined) ?? null);
  } else if (group.every(i => typeof i.fields.rank?.value === 'string') && !(typeof before === 'string' && typeof after === 'string' && before >= after)) {
    rank = rankBetween((before as string | undefined) ?? null, (after as string | undefined) ?? null);
  } else {
    const ranks = rankSequence(group.length + 1);
    rank = ranks[index];
    updates = group.flatMap((i, n): Op[] => i.fields.rank?.value === ranks[n < index ? n : n + 1] ? [] : [{op: 'set', entity: 'task', id: i.id, field: 'rank', value: ranks[n < index ? n : n + 1]}]);
  }
  return [...updates, {op: 'create', entity: 'task', id, fields: {...fields, location: loc, rank}}];
}

/** Build menu availability in one sibling pass rather than rescanning the outline per row. */
export function outlineContexts(state: State) {
  const live = Object.values(state.entities.task).filter(i => !i.deleted);
  const groups = new Map<string, Item[]>(), previous = new Map<string, string>();
  for (const i of live) {
    const loc = location(i);
    if (!loc || !['active', 'onHold'].includes(taskStatus(i))) continue;
    const key = loc.kind === 'inbox' ? 'inbox' : `${loc.kind}:${loc.id}`;
    const group = groups.get(key) ?? []; group.push(i); groups.set(key, group);
  }
  for (const group of groups.values()) {
    const ordered = sortSiblings(group);
    ordered.forEach((i, n) => { if (n) previous.set(i.id, ordered[n - 1].id); });
  }
  const memo = new Map();
  return Object.fromEntries(live.map(item => {
    const loc = location(item), root = taskContainerChain(state, item.id, memo).root;
    const destination = loc?.kind === 'inbox' ? '' : loc ? String(state.entities[loc.kind][loc.id]?.fields.name?.value ?? '') : '';
    return [item.id, {indent: previous.has(item.id), outdent: !!indentTarget(state, item.id, true), destination, name: String(item.fields.name?.value ?? ''), projectID: root?.kind === 'project' ? root.id : ''}];
  }));
}
