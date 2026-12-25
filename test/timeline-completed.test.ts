import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { timelineRows, timelineSegment, taskDates } from '../src/core/timeline';
import type { Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const tx = (ops: Op[]): StoredTransaction => ({seq: 1, id: 't1', parents: [], hlc: '1.0000.test', deviceId: 'test', receivedAt: '', payload: {v: 1, ops}});
const task = (id: string, fields: Record<string, unknown>): Op => ({op: 'create', entity: 'task', id, fields: {name: id, ...fields}});
const now = '2026-11-09T12:00';
const s = replay([tx([{op: 'create', entity: 'project', id: 'p', fields: {name: 'p', kind: 'parallel'}},
  task('parent', {location: {kind: 'project', id: 'p'}, deferAt: '2026-11-02T09:00', dueAt: '2026-11-20T17:00'}),
  task('paper', {location: {kind: 'task', id: 'parent'}, rank: 'B', dueAt: '2026-11-05T17:00', status: 'completed', completedAt: '2026-11-05T10:00'}),
  task('undated', {location: {kind: 'task', id: 'parent'}, rank: 'C', status: 'completed', completedAt: '2026-11-06T15:00'}),
  task('open', {location: {kind: 'task', id: 'parent'}, rank: 'D', dueAt: '2026-11-12T17:00'}),
  task('dropped', {location: {kind: 'task', id: 'parent'}, rank: 'E', dueAt: '2026-11-12T17:00', status: 'dropped'}),
  task('gone', {location: {kind: 'task', id: 'parent'}, rank: 'F', dueAt: '2026-11-12T17:00', status: 'completed', completedAt: '2026-11-07T10:00'})]),
  {...tx([{op: 'delete', entity: 'task', id: 'gone'}]), seq: 2, id: 't2', parents: ['t1']}]);

describe('timeline with completed and dropped actions', () => {
  it('keeps the default open-only (iPhone) and adds completed ones in outline order when asked', () => {
    expect(timelineRows(s, now).map(r => r.item.id)).toEqual(['parent', 'open']);
    expect(timelineRows(s, now, null, true).map(r => r.item.id)).toEqual(['parent', 'paper', 'undated', 'open', 'dropped']);
  });
  it('places a completed action without dates on its completion day, never as overdue or unscheduled', () => {
    expect(taskDates(s.entities.task.undated, now)).toMatchObject({kind: 'due', end: '2026-11-06', overdue: false});
    const seg = timelineSegment(s, now, '2026-11-02', '2026-11-08', null, true);
    expect(seg.groups[0].tasks.map(i => i.id)).toEqual(['parent', 'paper', 'undated']);
    expect(seg.unscheduled.flatMap(g => g.tasks.map(i => i.id))).toEqual([]);
  });
});
