import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { timelineFit } from '../src/core/timeline';
import type { Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const tx = (ops: Op[]): StoredTransaction => ({seq: 1, id: 't1', parents: [], hlc: '1.0000.test', deviceId: 'test', receivedAt: '', payload: {v: 1, ops}});
const now = '2026-11-10T09:00', scope = {kind: 'project' as const, id: 'p'};
const state = (tasks: Record<string, unknown>[]) => replay([tx([{op: 'create', entity: 'project', id: 'p', fields: {name: 'p', kind: 'parallel'}},
  ...tasks.map((fields, i): Op => ({op: 'create', entity: 'task', id: `t${i}`, fields: {name: `t${i}`, location: {kind: 'project', id: 'p'}, rank: String.fromCharCode(65 + i), ...fields}}))])]);

describe('timelineFit', () => {
  it('work inside this week stays on week', () => {
    expect(timelineFit(state([{plannedAt: '2026-11-09T08:00', dueAt: '2026-11-13T17:00'}]), now, scope)).toEqual({zoom: 'week', day: '2026-11-10'});
  });
  it('work inside this month uses month', () => {
    expect(timelineFit(state([{plannedAt: '2026-11-02T08:00'}, {dueAt: '2026-11-27T17:00'}]), now, scope)).toEqual({zoom: 'month', day: '2026-11-10'});
  });
  it('a quarterly round uses quarter; longer work also uses quarter, around today', () => {
    expect(timelineFit(state([{plannedAt: '2026-10-12T08:00', dueAt: '2026-12-20T17:00'}]), now, scope)).toEqual({zoom: 'quarter', day: '2026-11-10'});
    expect(timelineFit(state([{plannedAt: '2026-08-10T08:00', dueAt: '2027-02-06T17:00'}]), now, scope)).toEqual({zoom: 'quarter', day: '2026-11-10'});
  });
  it('work that has not started yet shows from its first day; completed tasks do not count', () => {
    expect(timelineFit(state([{plannedAt: '2026-08-01T08:00', dueAt: '2026-08-05T17:00', status: 'completed', completedAt: '2026-08-05T10:00'},
      {plannedAt: '2026-12-01T08:00', plannedEndAt: '2026-12-04T17:00'}]), now, scope)).toEqual({zoom: 'week', day: '2026-12-01'});
  });
  it('nothing dated: no opinion', () => {
    expect(timelineFit(state([{}]), now, scope)).toBeNull();
  });
});

import { timelineSpan } from '../src/core/timeline';
describe('timelineSpan', () => {
  it('open work with 3 days either side; completed tasks do not count', () => {
    expect(timelineSpan(state([{plannedAt: '2026-09-01T08:00', dueAt: '2027-02-28T17:00'}, {dueAt: '2026-01-01T17:00', status: 'completed', completedAt: '2026-01-01T10:00'}]), now, scope))
      .toEqual({from: '2026-08-29', to: '2027-03-03'});
  });
  it('longer than a year: a year from 60 days before today', () => {
    expect(timelineSpan(state([{plannedAt: '2025-01-01T08:00', dueAt: '2028-01-01T17:00'}]), now, scope)).toEqual({from: '2026-09-11', to: '2027-09-11'});
  });
  it('longer than a year but ending soon: the last year of it', () => {
    expect(timelineSpan(state([{plannedAt: '2024-01-01T08:00', dueAt: '2026-11-30T17:00'}]), now, scope)).toEqual({from: '2025-12-03', to: '2026-12-03'});
  });
  it('nothing dated: null', () => {
    expect(timelineSpan(state([{}]), now, scope)).toBeNull();
  });
});

import { subtaskSpans, hasOwnDates } from '../src/core/timeline';
describe('subtaskSpans', () => {
  const tree = (extra: Record<string, unknown>[] = []) => replay([tx([{op: 'create', entity: 'project', id: 'p', fields: {name: 'p', kind: 'parallel'}},
    {op: 'create', entity: 'task', id: 'r', fields: {name: 'round', location: {kind: 'project', id: 'p'}, rank: 'A'}},
    {op: 'create', entity: 'task', id: 'a', fields: {name: 'a', location: {kind: 'task', id: 'r'}, rank: 'A', plannedAt: '2026-11-01T08:00', plannedEndAt: '2026-11-05T17:00'}},
    {op: 'create', entity: 'task', id: 'b', fields: {name: 'b', location: {kind: 'task', id: 'r'}, rank: 'B'}},
    {op: 'create', entity: 'task', id: 'c', fields: {name: 'c', location: {kind: 'task', id: 'b'}, rank: 'A', dueAt: '2026-12-05T17:00'}},
    ...extra.map((fields, i): Op => ({op: 'create', entity: 'task', id: `x${i}`, fields: {name: `x${i}`, location: {kind: 'task', id: 'r'}, rank: `C${i}`, ...fields}}))])]);
  it('first to last day of the subtasks at every level', () => {
    const spans = subtaskSpans(tree(), now);
    expect(spans.get('r')).toEqual({from: '2026-11-01', to: '2026-12-05'});
    expect(spans.get('b')).toEqual({from: '2026-12-05', to: '2026-12-05'});
    expect(spans.has('a')).toBe(false);
  });
  it('dropped subtasks are left out, completed ones count', () => {
    const spans = subtaskSpans(tree([{dueAt: '2027-03-01T17:00', status: 'dropped', droppedAt: '2026-11-02T10:00'}, {plannedAt: '2026-10-20T08:00', status: 'completed', completedAt: '2026-10-21T10:00'}]), now);
    expect(spans.get('r')).toEqual({from: '2026-10-20', to: '2026-12-05'});
  });
  it('hasOwnDates looks at defer, planned start and end, due only', () => {
    const s = tree();
    expect(hasOwnDates(s.entities.task.r)).toBe(false);
    expect(hasOwnDates(s.entities.task.a)).toBe(true);
  });
});

import { timelineRows } from '../src/core/timeline';
describe('timelineRows with closed actions', () => {
  const s = (projectStatus = 'active') => replay([tx([{op: 'create', entity: 'project', id: 'p', fields: {name: 'p', kind: 'parallel', status: projectStatus}},
    {op: 'create', entity: 'task', id: 'done', fields: {name: 'done', location: {kind: 'project', id: 'p'}, rank: 'A', dueAt: '2026-11-05T17:00', status: 'completed', completedAt: '2026-11-05T10:00'}},
    {op: 'create', entity: 'task', id: 'late', fields: {name: 'late', location: {kind: 'task', id: 'done'}, rank: 'A', dueAt: '2026-11-20T17:00'}}])]);
  it('keeps an open action moved under a completed parent', () => {
    expect(timelineRows(s(), now, scope, true).map(r => [r.item.id, r.depth])).toEqual([['done', 0], ['late', 1]]);
  });
  it('not when the project is on hold', () => {
    expect(timelineRows(s('onHold'), now, scope, true).map(r => r.item.id)).not.toContain('late');
  });
});

describe('review fixes', () => {
  it('subtaskSpans walks a long undated chain once', () => {
    const ops: Op[] = [{op: 'create', entity: 'project', id: 'p', fields: {name: 'p', kind: 'parallel'}}, {op: 'create', entity: 'task', id: 'c0', fields: {name: 'c0', location: {kind: 'project', id: 'p'}, rank: 'A'}}];
    for (let i = 1; i < 800; i++) ops.push({op: 'create', entity: 'task', id: `c${i}`, fields: {name: `c${i}`, location: {kind: 'task', id: `c${i - 1}`}, rank: 'A'}});
    const s = replay([tx(ops)]);
    const started = performance.now(); const spans = subtaskSpans(s, now);
    expect(spans.size).toBe(0); expect(performance.now() - started).toBeLessThan(200);
  });
  it('the whole span counts open work under a completed parent', () => {
    const s = replay([tx([{op: 'create', entity: 'project', id: 'p', fields: {name: 'p', kind: 'parallel'}},
      {op: 'create', entity: 'task', id: 'done', fields: {name: 'done', location: {kind: 'project', id: 'p'}, rank: 'A', status: 'completed', completedAt: '2026-11-01T10:00'}},
      {op: 'create', entity: 'task', id: 'late', fields: {name: 'late', location: {kind: 'task', id: 'done'}, rank: 'A', plannedAt: '2026-11-20T08:00', plannedEndAt: '2026-11-22T17:00'}}])]);
    expect(timelineSpan(s, now, scope)).toEqual({from: '2026-11-17', to: '2026-11-25'});
  });
  it('a parent action scope covers only that action and what is under it', () => {
    const s = replay([tx([{op: 'create', entity: 'project', id: 'p', fields: {name: 'p', kind: 'parallel'}},
      {op: 'create', entity: 'task', id: 'a', fields: {name: 'a', location: {kind: 'project', id: 'p'}, rank: 'A'}},
      {op: 'create', entity: 'task', id: 'a1', fields: {name: 'a1', location: {kind: 'task', id: 'a'}, rank: 'A', plannedAt: '2026-11-11T08:00', plannedEndAt: '2026-11-12T17:00'}},
      {op: 'create', entity: 'task', id: 'a11', fields: {name: 'a11', location: {kind: 'task', id: 'a1'}, rank: 'A', dueAt: '2026-11-13T17:00'}},
      {op: 'create', entity: 'task', id: 'b', fields: {name: 'b', location: {kind: 'project', id: 'p'}, rank: 'B', plannedAt: '2027-02-01T08:00'}}])]);
    const narrow = {...scope, task: 'a'};
    expect(timelineFit(s, now, narrow)).toEqual({zoom: 'week', day: '2026-11-11'});
    expect(timelineSpan(s, now, narrow)).toEqual({from: '2026-11-08', to: '2026-11-16'});
    expect(timelineRows(s, now, narrow, true).map(r => [r.item.id, r.depth])).toEqual([['a', 0], ['a1', 1], ['a11', 2]]);
    expect(timelineFit(s, now, scope)?.zoom).not.toBe('week');
  });
});
