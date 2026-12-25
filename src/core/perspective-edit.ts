import { rankBetween, sortSiblings } from './rank';
import { perspectiveTasks } from './perspective';
import { validDisplay, validRules, type Display, type Rules } from './perspective-rules';
import { tagKind } from './tags';
import type { Item, Op, State } from './types';

// Editing a saved view (perspective) from the iPhone (docs/perspectives.md). The web builds the same ops in main.ts;
// both write the fields name, icon, color, rules and display, and a new view goes to the end of the list.
export type ViewDraft = {id: string; isNew: boolean; name: string; icon: string; color: string; rules: Rules; display: Display};
export type ViewChoice = {id: string; path: string; kind?: string};

const value = (item: Item | undefined, key: string) => item?.fields[key]?.value;
const live = (state: State, entity: 'project' | 'folder' | 'tag' | 'perspective') => Object.values(state.entities[entity]).filter(i => !i.deleted);
const name = (item: Item) => String(value(item, 'name') ?? item.id);

export function viewEditData(state: State, id: string): Omit<ViewDraft, 'isNew'> | null {
  const item = state.entities.perspective[id];
  if (!item || item.deleted) return null;
  const rules = value(item, 'rules'), display = value(item, 'display') ?? {};
  return {id, name: name(item), icon: String(value(item, 'icon') ?? 'list'), color: String(value(item, 'color') ?? ''), rules: validRules(rules) ? rules as Rules : {match: 'all', conditions: []}, display: validDisplay(display) ? display as Display : {}};
}

// Projects, folders and tags in outline order with their full path, for the condition pickers.
export function viewChoices(state: State): {project: ViewChoice[]; folder: ViewChoice[]; tag: ViewChoice[]} {
  const folders = live(state, 'folder'), projects = live(state, 'project'), tags = live(state, 'tag');
  const out = {project: [] as ViewChoice[], folder: [] as ViewChoice[], tag: [] as ViewChoice[]};
  const seen = new Set<string>();
  const walk = (parent: string | null, path: string[]) => {
    for (const item of sortSiblings([...folders.filter(f => (value(f, 'parentId') ?? null) === parent), ...projects.filter(p => (value(p, 'folderId') ?? null) === parent)])) {
      if (seen.has(item.id)) continue; seen.add(item.id);
      const here = [...path, name(item)];
      if (state.entities.folder[item.id] === item) { out.folder.push({id: item.id, path: here.join(' / ')}); walk(item.id, here); }
      else if (!['completed', 'dropped'].includes(String(value(item, 'status')))) out.project.push({id: item.id, path: here.join(' / ')});
    }
  };
  walk(null, []);
  const walkTags = (parent: string | null, path: string[]) => {
    for (const tag of sortSiblings(tags.filter(t => (value(t, 'parentId') ?? null) === parent))) {
      if (seen.has(tag.id)) continue; seen.add(tag.id);
      const here = [...path, name(tag)];
      out.tag.push({id: tag.id, path: here.join(' / '), kind: tagKind(state, tag.id)});
      walkTags(tag.id, here);
    }
  };
  walkTags(null, []);
  return out;
}

export function viewCheck(state: State, rules: unknown, display: unknown, now: string): {valid: boolean; count: number} {
  if (!validRules(rules) || !validDisplay(display)) return {valid: false, count: 0};
  return {valid: true, count: perspectiveTasks(state, rules as Rules, now).length};
}

// Only changed fields are written when editing; nothing is written for an invalid draft.
export function viewSaveOps(state: State, draft: ViewDraft): Op[] {
  const title = draft.name.trim();
  if (!title || title.length > 200 || !validRules(draft.rules) || !validDisplay(draft.display) || !/^#[0-9a-fA-F]{6}$/.test(draft.color) || !draft.icon || draft.icon.length > 32) return [];
  const fields = {name: title, icon: draft.icon, color: draft.color, rules: draft.rules, display: draft.display};
  if (draft.isNew) {
    if (state.entities.perspective[draft.id]) return [];
    const last = sortSiblings(live(state, 'perspective')).at(-1);
    return [{op: 'create', entity: 'perspective', id: draft.id, fields: {...fields, rank: rankBetween(String(value(last, 'rank') ?? '') || null, null)}}];
  }
  const item = state.entities.perspective[draft.id];
  if (!item || item.deleted) return [];
  return Object.entries(fields).filter(([key, next]) => JSON.stringify(next) !== JSON.stringify(value(item, key))).map(([key, next]) => ({op: 'set', entity: 'perspective', id: draft.id, field: key, value: next}) as Op);
}
