import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { dueReminderRows } from '../src/core/due-reminders';
import type { StoredTransaction } from '../src/protocol';

const tx = (ops: unknown[]): StoredTransaction => ({ seq: 1, id: 'seed', parents: [], hlc: '1760780000000.0000.dev', deviceId: 'dev', receivedAt: '', payload: { v: 1, ops } });

describe('dueReminderRows', () => {
 const state = replay([tx([
  { op: 'create', entity: 'project', id: 'p', fields: { name: '搬家' } },
  { op: 'create', entity: 'project', id: 'done', fields: { name: 'Old', status: 'completed' } },
  { op: 'create', entity: 'task', id: 'later', fields: { name: 'Later', dueAt: '2026-11-08T15:00', location: { kind: 'project', id: 'p' } } },
  { op: 'create', entity: 'task', id: 'soon', fields: { name: 'Soon', dueAt: '2026-11-08T09:00' } },
  { op: 'create', entity: 'task', id: 'past', fields: { name: 'Past', dueAt: '2026-11-07T08:00' } },
  { op: 'create', entity: 'task', id: 'far', fields: { name: 'Far', dueAt: '2026-11-20T08:00' } },
  { op: 'create', entity: 'task', id: 'finished', fields: { name: 'Finished', dueAt: '2026-11-08T10:00', status: 'completed' } },
  { op: 'create', entity: 'task', id: 'closed', fields: { name: 'In a completed project', dueAt: '2026-11-08T10:00', location: { kind: 'project', id: 'done' } } },
 ])]);
 it('lists active tasks due in the window, soonest first, with their project', () => {
  expect(dueReminderRows(state, '2026-11-07T21:00', '2026-11-14T21:00')).toEqual([
   { id: 'soon', name: 'Soon', dueAt: '2026-11-08T09:00', projectName: '' },
   { id: 'later', name: 'Later', dueAt: '2026-11-08T15:00', projectName: '搬家' },
  ]);
 });
 it('stops at the limit', () => {
  expect(dueReminderRows(state, '2026-11-07T21:00', '2026-11-14T21:00', 1).map(r => r.id)).toEqual(['soon']);
 });
});
