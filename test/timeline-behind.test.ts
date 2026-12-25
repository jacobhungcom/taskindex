import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { taskDates } from '../src/core/timeline';
import type { Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

// Past its own planned end, still open, not overdue → `behind` (grey dashes to today, docs/timeline.md).
const tx = (ops: Op[]): StoredTransaction => ({seq: 1, id: 't1', parents: [], hlc: '1.0000.test', deviceId: 'test', receivedAt: '', payload: {v: 1, ops}});
const task = (id: string, fields: Record<string, unknown>): Op => ({op: 'create', entity: 'task', id, fields: {name: id, ...fields}});
const now = '2026-11-12T09:00';
const s = replay([tx([
  task('late', {plannedAt: '2026-11-02T09:00', plannedEndAt: '2026-11-07T17:00', dueAt: '2026-11-13T17:00'}),
  task('noDue', {plannedAt: '2026-11-02T09:00', plannedEndAt: '2026-11-07T17:00'}),
  task('overdue', {plannedAt: '2026-11-02T09:00', plannedEndAt: '2026-11-07T17:00', dueAt: '2026-11-10T17:00'}),
  task('onTime', {plannedAt: '2026-11-02T09:00', plannedEndAt: '2026-11-14T17:00'}),
  task('dueOnly', {plannedAt: '2026-11-02T09:00', dueAt: '2026-11-11T17:00'}),
  task('done', {plannedAt: '2026-11-02T09:00', plannedEndAt: '2026-11-07T17:00', status: 'completed', completedAt: '2026-11-08T10:00'}),
  task('today', {plannedAt: '2026-11-02T09:00', plannedEndAt: '2026-11-12T17:00'})])]);
const behind = (id: string) => taskDates(s.entities.task[id], now).behind;

describe('behind the planned end', () => {
  it('only an open bar past its own planned end that is not overdue', () => {
    expect([behind('late'), behind('noDue')]).toEqual([true, true]);
    expect(behind('overdue')).toBe(false); // red overdue says it already
    expect([behind('onTime'), behind('today')]).toEqual([false, false]);
    expect(behind('dueOnly')).toBe(false); // no planned end: the bar ends on the due day
    expect(behind('done')).toBe(false);
  });
});
