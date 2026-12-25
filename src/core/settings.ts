import { restoreOps } from './cascade';
import { repeatSummary, type SummaryLanguage } from './repeat-summary';
import { validRepeat, type Repeat } from './repeat';
import type { Entity, Item, Op, State, Version } from './types';
import { taskContainerChain, taskStatus } from './state';
import { toDays } from './created';
import { parseHlc } from './hlc';

// Preserve insertion order, matching the web's data views.
export const completedItems = (state: State) => Object.values(state.entities.task).filter(i => !i.deleted && ['completed', 'dropped'].includes(taskStatus(i)));
// Settings › Completed & Dropped is one log, newest first: tasks and projects
// together, each at the time it finished. completedAt / droppedAt when written; else (old data, a dropped project, which
// keeps no date) the status write's HLC, turned into local floating time by the caller (core has no clock or time zone).
export type FinishedEntry = {entity: 'task' | 'project'; item: Item; status: 'completed' | 'dropped'; at: string};
export function finishedEntries(state: State, hlcTime: (hlc: string) => string): FinishedEntry[] {
  const at = (item: Item, status: string) => {
    const own = item.fields[status === 'dropped' ? 'droppedAt' : 'completedAt']?.value ?? (status === 'dropped' ? undefined : item.fields.completedAt?.value);
    return typeof own === 'string' && own ? own : item.fields.status?.hlc ? hlcTime(item.fields.status.hlc) : '';
  };
  const rows: (FinishedEntry & {hlc: string})[] = [];
  for (const item of completedItems(state)) { const status = taskStatus(item) as 'completed' | 'dropped'; rows.push({entity: 'task', item, status, at: at(item, status), hlc: item.fields.status?.hlc ?? ''}); }
  for (const item of Object.values(state.entities.project)) {
    const status = String(item.fields.status?.value);
    if (!item.deleted && (status === 'completed' || status === 'dropped')) rows.push({entity: 'project', item, status, at: at(item, status), hlc: item.fields.status?.hlc ?? ''});
  }
  const desc = (x: string, y: string) => x < y ? 1 : x > y ? -1 : 0;
  return rows.sort((a, b) => desc(a.at, b.at) || desc(a.hlc, b.hlc)).map(({hlc: _, ...row}) => row);
}
// Section of the log: today, yesterday, earlier this week (weeks start on Monday), else the month 'YYYY-MM'; no date: 'unknown' (sorts last).
export function finishedGroup(at: string, today: string): 'today' | 'yesterday' | 'week' | 'unknown' | string {
  const day = at.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return 'unknown';
  const d = toDays(day), t = toDays(today.slice(0, 10)), monday = t - (t % 7);
  if (d >= t) return 'today';
  if (d === t - 1) return 'yesterday';
  if (d >= monday) return 'week';
  return day.slice(0, 7);
}
// Trash: the log keeps every tombstone forever, so "emptying" only hides items deleted more than
// TRASH_DAYS days ago. date(txId) returns the server time of the delete transaction (any string that
// starts with YYYY-MM-DD); pending deletes have none and stay. Without a clock nothing is hidden.
export const TRASH_DAYS = 30;
export type TrashClock = {today: string; date: (txId: string) => string | undefined};
export function trashExpired(item: Item, clock?: TrashClock): boolean {
  const txId = item.fields.deleted?.txId, day = /^\d{4}-\d{2}-\d{2}/.exec((txId && clock?.date(txId)) || '')?.[0];
  return !!day && !!clock && /^\d{4}-\d{2}-\d{2}$/.test(clock.today) && toDays(clock.today) - toDays(day) > TRASH_DAYS;
}
export const inTrash = (item: Item, clock?: TrashClock) => item.deleted && !trashExpired(item, clock);
export const deletedItems = (state: State, entity: Entity, clock?: TrashClock) => Object.values(state.entities[entity]).filter(i => inTrash(i, clock));
export const deletedEntityGroups = (state: State, clock?: TrashClock) => (['project', 'folder', 'tag'] as const).map(entity => ({entity, items: deletedItems(state, entity, clock)}));
export const completionGroups = (items: Item[]) => (['completed', 'dropped'] as const).map(status => ({status, items: items.filter(i => taskStatus(i) === status)}));
export function completionMetadata(state: State, item: Item) {
  const root = taskContainerChain(state, item.id, new Map()).root;
  return {projectName: root?.kind === 'project' ? String(state.entities.project[root.id]?.fields.name?.value ?? '') : '', date: String(item.fields[taskStatus(item) === 'dropped' ? 'droppedAt' : 'completedAt']?.value ?? '')};
}
export function conflictRecords(state: State) {
  return state.conflicts.map(c => ({...c, target: state.entities[c.entity][c.id], name: state.entities[c.entity][c.id] ? String(state.entities[c.entity][c.id].fields.name?.value ?? '') : c.id}));
}
export function conflictItems(state: State) {
  const version = (v?: Version) => ({value: JSON.stringify(v?.value ?? ''), deviceID: v ? state.transactions[v.txId]?.deviceId ?? '' : '', knownTransaction: !!v && !!state.transactions[v.txId], present: !!v});
  return conflictRecords(state).map((c, index) => ({id: String(index), name: c.name, field: c.field, winner: version(c.winner), loser: version(c.loser)}));
}

// Settling a conflict is an ordinary edit (undoable, synced): 'keep' writes the value in use again, 'other' writes the
// losing side. Either descends from both sides, so replay drops the conflict on every device (state.ts settle).
// A deleted target only offers 'keep' (知道了); a missing target cannot be written, so it has no action (null).
// When each side was written (epoch ms from its HLC, 0 when unknown); the host formats it in local time.
export const conflictMs = (v?: Version) => (v ? parseHlc(v.hlc)?.ms ?? 0 : 0);
export type ConflictChoice = 'keep' | 'other';
export function conflictAction(state: State, c: {entity: Entity; id: string; field: string; loser?: Version}): 'choose' | 'ack' | null {
  const item = state.entities[c.entity]?.[c.id];
  if (!item || c.field === 'payload') return null;
  if (item.deleted && c.field !== 'deleted') return 'ack';
  return c.loser ? 'choose' : 'ack';
}
export function conflictOps(state: State, index: number, choice: ConflictChoice): Op[] {
  const c = state.conflicts[index];
  if (!c) return [];
  const action = conflictAction(state, c);
  if (!action || (choice === 'other' && action !== 'choose')) return [];
  const item = state.entities[c.entity][c.id];
  if (c.field.startsWith('tag:')) {
    const tagId = c.field.slice(4), has = item.tags.includes(tagId), want = choice === 'keep' ? has : !has;
    return [{op: want ? 'tagAdd' : 'tagRemove', taskId: c.id, tagId}];
  }
  const value = choice === 'keep' ? item.fields[c.field]?.value : c.loser?.value;
  if (c.field === 'deleted') return [{op: value ? 'delete' : 'restore', entity: c.entity, id: c.id}];
  return [{op: 'set', entity: c.entity, id: c.id, field: c.field, value: value ?? null}];
}
export const conflictKeepAllOps = (state: State): Op[] => state.conflicts.flatMap((_, index) => conflictOps(state, index, 'keep'));

// iOS display projection. Keep the web's raw conflict markup unchanged.
const conflictFields = new Set(['payload','name','note','url','dueAt','deferAt','plannedAt','completedAt','droppedAt','flagged','estimateMinutes','location','status','repeat','kind','folderId','parentId','rank','reviewIntervalDays','lastReviewedAt','nextReviewAt','reviewOff','reviewRule','place','timerUrl','icon','color','rules','display','deleted','tags','originCreatedAt','attachments']);
export function conflictFieldKey(field: string): string | null {
  const key = ({title:'name',due:'dueAt',defer:'deferAt',planned:'plannedAt'} as Record<string,string>)[field] ?? field;
  return conflictFields.has(key) ? key : null;
}
export function settingsDate(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/.exec(value);
  return match ? match[1] + (match[2] ? ' ' + match[2] : '') : '';
}

export function conflictValue(field: string, value: unknown, language: SummaryLanguage): string {
  if (value === undefined || value === null) return '';
  if (field === 'repeat' && typeof value === 'object') {
    return validRepeat(value) && value !== null ? repeatSummary(value as Repeat, language) : language === 'en' ? '(Repeat rule)' : '（重複規則）';
  }
  if (typeof value === 'string') return /^(dueAt|deferAt|plannedAt|completedAt|droppedAt|originCreatedAt)$/.test(conflictFieldKey(field) ?? '') ? settingsDate(value) || value : value;
  if (typeof value === 'object') return language === 'en' ? '(Structured value)' : '（結構化內容）';
  return String(value);
}
export function settingsConflictItems(state: State, language: SummaryLanguage) {
  const version = (field: string, v?: Version) => ({value:conflictValue(field,v?.value,language), deviceID:v ? state.transactions[v.txId]?.deviceId ?? '' : '', knownTransaction:!!v && !!state.transactions[v.txId], present:!!v});
  // missing: the item is gone (or never reached this device); name is then empty so the host shows a label, not the raw id.
  return conflictRecords(state).map((c,index)=>({id:String(index),name:c.target?c.name:'',missing:!c.target,field:c.field,fieldKey:conflictFieldKey(c.field),winner:version(c.field,c.winner),loser:version(c.field,c.loser),action:conflictAction(state,c),deleted:!!c.target?.deleted,winnerMs:conflictMs(c.winner),loserMs:conflictMs(c.loser)}));
}
// Dates are supplied as local wall time by the host, which owns the time zone.
export function deletedMetadata(state: State, entity: Entity, item: Item, deletionDates: Record<string,string> = {}) {
  const txID = item.fields.deleted?.txId;
  return {deletedAt:txID ? settingsDate(deletionDates[txID] ?? '') : '',childCount:Math.max(0,restoreOps(state,entity,item.id).length-1)};
}
