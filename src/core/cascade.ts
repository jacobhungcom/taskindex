import type { Entity, Item, Op, State } from './types';

const value = (item: Item, field: string) => item.fields[field]?.value;
const entities: Entity[] = ['folder', 'project', 'tag', 'task', 'perspective'];

export function deleteOps(state: State, entity: Entity, id: string): Op[] {
  if (!state.entities[entity][id]) return [];
  const ids: Record<Entity, Set<string>> = {folder: new Set(), project: new Set(), tag: new Set(), task: new Set(), perspective: new Set()};
  ids[entity].add(id);
  let changed = true;
  while (changed) {
    changed = false;
    for (const kind of entities) for (const item of Object.values(state.entities[kind])) {
      if (ids[kind].has(item.id)) continue;
      const parent = kind === 'folder' || kind === 'tag' ? {kind, id: value(item, 'parentId')} : kind === 'project' ? {kind: 'folder', id: value(item, 'folderId')} : (() => { const loc = value(item, 'location') as {kind?: string; id?: string} | undefined; return {kind: loc?.kind, id: loc?.id}; })();
      if (parent.id && ids[parent.kind as Entity]?.has(String(parent.id))) {ids[kind].add(item.id); changed = true;}
    }
  }
  return entities.flatMap(kind => [...ids[kind]].filter(itemId => !state.entities[kind][itemId].deleted).map(itemId => ({op: 'delete' as const, entity: kind, id: itemId})));
}

export function restoreOps(state: State, entity: Entity, id: string): Op[] {
  const root = state.entities[entity][id];
  if (!root?.deleted) return [];
  const txId = root.fields.deleted?.txId;
  const ids: Record<Entity, Set<string>> = {folder: new Set(), project: new Set(), tag: new Set(), task: new Set(), perspective: new Set()};
  for (const kind of entities) for (const item of Object.values(state.entities[kind]))
    if (item.deleted && item.fields.deleted?.txId === txId) ids[kind].add(item.id);
  ids[entity].add(id);
  let changed = true;
  while (changed) {
    changed = false;
    for (const kind of entities) for (const itemId of [...ids[kind]]) {
      const item = state.entities[kind][itemId];
      const parent = kind === 'folder' || kind === 'tag' ? {kind, id: value(item, 'parentId')} : kind === 'project' ? {kind: 'folder', id: value(item, 'folderId')} : (() => { const loc = value(item, 'location') as {kind?: string; id?: string} | undefined; return {kind: loc?.kind, id: loc?.id}; })();
      if (!parent.id || !ids[parent.kind as Entity]) continue;
      const parentKind = parent.kind as Entity, parentId = String(parent.id);
      if (state.entities[parentKind][parentId]?.deleted && !ids[parentKind].has(parentId)) {ids[parentKind].add(parentId); changed = true;}
    }
  }
  return entities.flatMap(kind => [...ids[kind]].map(itemId => ({op: 'restore' as const, entity: kind, id: itemId})));
}

export function opCounts(ops: Op[]): Record<Entity, number> {
  const counts = {folder: 0, project: 0, tag: 0, task: 0, perspective: 0};
  for (const op of ops) if (op.op === 'delete' || op.op === 'restore') counts[op.entity]++;
  return counts;
}
