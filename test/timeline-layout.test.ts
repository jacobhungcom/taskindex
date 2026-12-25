import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { timelineLayout } from '../src/core/timeline-layout';
import type { Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const tx = (ops: Op[]): StoredTransaction => ({seq: 1, id: 't1', parents: [], hlc: '1.0000.test', deviceId: 'test', receivedAt: '', payload: {v: 1, ops}});
const now = '2026-11-10T09:00', from = '2026-11-09', to = '2026-11-15';
const task = (id: string, location: Record<string, unknown>, rank: string, fields: Record<string, unknown> = {}): Op => ({op: 'create', entity: 'task', id, fields: {name: id, location, rank, ...fields}});
const P = (id: string) => ({kind: 'project', id}), T = (id: string) => ({kind: 'task', id});
const state = () => replay([tx([
  {op: 'create', entity: 'project', id: 'seq', fields: {name: 'seq', kind: 'sequential'}},
  task('s1', P('seq'), 'A', {plannedAt: '2026-11-09T08:00', plannedEndAt: '2026-11-10T17:00'}),
  task('s2', P('seq'), 'B', {plannedAt: '2026-11-11T08:00', plannedEndAt: '2026-11-12T17:00'}),
  {op: 'create', entity: 'project', id: 'par', fields: {name: 'par', kind: 'parallel'}},
  task('round', P('par'), 'A'),
  task('kid', T('round'), 'A', {plannedAt: '2026-11-11T08:00', plannedEndAt: '2026-11-13T17:00'}),
  task('done', P('par'), 'B', {dueAt: '2026-11-10T17:00', status: 'completed', completedAt: '2026-11-12T10:00'}),
  task('waits', P('par'), 'C', {plannedAt: '2026-11-10T08:00', plannedEndAt: '2026-11-11T17:00', dependsOn: [{taskId: 'kid', type: 'FS', lagDays: 0}]}),
])]);

describe('timelineLayout', () => {
  it('sequential arrows, next action and faded later steps', () => {
    const seq = timelineLayout(state(), now, from, to, null).groups.find(g => g.id === 'seq')!;
    expect(seq.sequential).toBe(true);
    const [s1, s2] = seq.rows;
    expect([s1.next, s2.blocked]).toEqual([true, true]);
    expect(s1.pieces).toEqual([{kind: 'out', x: 1.8, seq: true}]);
    expect(s2.pieces).toEqual([{kind: 'in', x: 1.8, to: 2.07, seq: true}]);
    expect([seq.summary, seq.done, seq.total]).toEqual([{left: 0, right: 4}, 0, 2]);
  });
  it('an undated parent is a span with a bracket; a completed one finished late; a broken link crosses rows', () => {
    const par = timelineLayout(state(), now, from, to, null).groups.find(g => g.id === 'par')!;
    const rows = Object.fromEntries(par.rows.map(r => [r.id, r]));
    expect(par.rows.map(r => r.id)).toEqual(['round', 'kid', 'done', 'waits']);
    expect([rows.round.kind, rows.round.undated, rows.round.parent, rows.round.bracket]).toEqual(['span', true, true, {left: 2, right: 5}]);
    expect([rows.done.status, rows.done.done, rows.done.late, rows.done.size]).toEqual(['completed', 3, true, 3]);
    // The successor starts before kid's end: an S-shaped hook from kid's finish edge (day 5) into its start (day 1).
    // over: the bar of the row in between (done) and its row (1 below kid), so the drawing keeps the vertical line off it.
    const over = [[rows.done.left, rows.done.left + rows.done.size, 1]];
    expect(rows.kid.pieces).toEqual([{kind: 'out', x: 5, to: 1, up: false, broken: true, hook: 'right', from: 2, over}]);
    expect(rows.done.pieces).toEqual([{kind: 'through', x: 5, to: 1, broken: true, hook: 'right', from: 2, over}]);
    expect(rows.waits.pieces).toEqual([{kind: 'in', x: 5, to: 1, up: false, broken: true, hook: 'right', from: 2, over}]);
    expect(rows.waits.conflict).toBe(true);
    // The same link once, start row to end row, for drawing it as one path (iPhone, 2026-11-12).
    const links = timelineLayout(state(), now, from, to, null).links;
    expect(links).toContainEqual({start: 'kid', end: 'waits', x: 5, to: 1, up: false, broken: true, hook: 'right', from: 2, over});
    expect(links).toContainEqual({start: 's1', end: 's2', x: 1.8, to: 2.07, seq: true});
  });
  it('folding hides subtasks and counts the broken links inside', () => {
    const layout = timelineLayout(state(), now, from, to, null, ['task:round', 'project:seq']);
    const par = layout.groups.find(g => g.id === 'par')!, seq = layout.groups.find(g => g.id === 'seq')!;
    expect(par.rows.map(r => r.id)).toEqual(['round', 'done', 'waits']);
    expect([par.rows[0].collapsed, par.rows[0].hiddenConflicts]).toEqual([true, 1]);
    expect([seq.collapsed, seq.rows.length]).toEqual([true, 0]);
  });
});
