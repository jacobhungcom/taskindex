import { canonical } from './canonical';
import { deleteOps } from './cascade';
import { moveOps } from './move';
import { validField } from './payload';
import { tagKind, TAG_KINDS, type TagKind } from './tags';
import { placeOf } from './places';
import { sortSiblings } from './rank';
import { normalizeTimerUrl } from './url';
import { tagTimerUrl } from './timer';
import type { Op, State } from './types';

// Tag info edits shared by the iPhone (docs/places.md); the web writes the same fields with setField.
const EDITABLE = ['name', 'status', 'kind', 'note', 'place', 'timerUrl'];
export function tagEditOps(state: State, id: string, key: string, value: unknown): Op[] {
  const tag = state.entities.tag[id];
  if (!tag || tag.deleted || !EDITABLE.includes(key)) return [];
  let next = value;
  if (key === 'name') { next = String(value ?? '').trim(); if (!next) return []; }
  if (key === 'note') next = String(value ?? '');
  if (key === 'place' && next && typeof next === 'object' && !Object.keys(next).length) next = null;
  if (key === 'timerUrl') next = normalizeTimerUrl(String(value ?? ''));
  if (!validField('tag', key, next)) return [];
  if (canonical(tag.fields[key]?.value ?? null) === canonical(next ?? null)) return [];
  return [{op: 'set', entity: 'tag', id, field: key, value: next}];
}
export function tagInfo(state: State, id: string) {
  const tag = state.entities.tag[id];
  if (!tag || tag.deleted) return null;
  const explicit = tag.fields.kind?.value;
  const {kind: placeKind, query, point, address} = placeOf(state, id);
  return {
    id, name: String(tag.fields.name?.value ?? ''), status: String(tag.fields.status?.value ?? 'active'), note: String(tag.fields.note?.value ?? ''),
    kind: TAG_KINDS.includes(explicit as TagKind) ? String(explicit) : null, effectiveKind: tagKind(state, id),
    hasParent: typeof tag.fields.parentId?.value === 'string', place: tag.fields.place?.value ?? null,
    timerUrl: String(tag.fields.timerUrl?.value ?? ''), parentTimer: tagTimerUrl(state, String(tag.fields.parentId?.value ?? '')) !== null, placeKind, query, point: point ?? null, address: address ?? '',
  };
}

/** The info sheet of a tag that does not exist yet; under a parent it inherits the kind. */
export function blankTagInfo(state: State, id: string, parentId: string | null) {
  const parent = parentId && state.entities.tag[parentId] && !state.entities.tag[parentId].deleted ? parentId : null;
  return {
    id, name: '', status: 'active', note: '', kind: parent ? null : 'general', effectiveKind: parent ? tagKind(state, parent) : 'general', hasParent: !!parent, place: null,
    timerUrl: '', parentTimer: !!parent && tagTimerUrl(state, parent) !== null, placeKind: 'single', query: '', point: null, address: '',
  };
}
/**
 * Move a tag on the iPhone tree: next to a tag (top/bottom, which also joins its level), into it (center), or to the top
 * level (no target). Same rules as dragging on the web; nothing when it would not change or would land inside itself.
 */
export function tagMoveOps(state: State, id: string, target: string | null, edge: 'top' | 'bottom' | 'center'): Op[] {
  const live = (key: string) => state.entities.tag[key] && !state.entities.tag[key].deleted;
  if (!live(id) || (target !== null && (target === id || !live(target)))) return [];
  const parent = state.entities.tag[id].fields.parentId?.value ?? null;
  if (target === null) {
    if (parent === null) return [];
    const last = sortSiblings(Object.values(state.entities.tag).filter(tag => !tag.deleted && (tag.fields.parentId?.value ?? null) === null)).at(-1);
    return last ? moveOps(state, {entity: 'tag', ids: [id]}, {entity: 'tag', id: last.id, edge: 'bottom'}) ?? [] : [{op: 'set', entity: 'tag', id, field: 'parentId', value: null}];
  }
  if (edge === 'center' && parent === target) return [];
  return moveOps(state, {entity: 'tag', ids: [id]}, {entity: 'tag', id: target, edge}) ?? [];
}
/** How many tags deleting this one removes, itself included. */
export const tagDeleteCount = (state: State, id: string): number => deleteOps(state, 'tag', id).length;
