import { describe, expect, it } from 'vitest';
import { applyInPlace, replay } from '../src/core/state';
import { convertShift, duplicatePreview, duplicateProjectOps, duplicateTaskOps, nextRoundName, projectPreview, shiftDate, shiftMonths } from '../src/core/duplicate';
import { taskDependencies } from '../src/core/dependencies';
import type { Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const tx = (ops: Op[], seq = 1): StoredTransaction => ({seq, id: `t${seq}`, parents: seq > 1 ? [`t${seq - 1}`] : [], hlc: `${seq}.0000.test`, deviceId: 'test', receivedAt: '', payload: {v: 1, ops}});
const task = (id: string, location: {kind: string; id?: string}, fields: Record<string, unknown> = {}): Op => ({op: 'create', entity: 'task', id, fields: {name: id, location, ...fields}});

describe('nextRoundName', () => {
  it('counts the round up and moves every year/month in the name', () => {
    expect(nextRoundName('第九次設備巡檢 2026/11-2027/01', 3)).toBe('第十次設備巡檢 2027/02-2027/04');
    expect(nextRoundName('第十九季 2026-11', 1)).toBe('第二十季 2026-12');
    expect(nextRoundName('第3次 2026/1/31', 1)).toBe('第4次 2026/2/28');
    expect(nextRoundName('第九十九次', 3)).toBe('第一百次');
    expect(nextRoundName('Weekly report', 3)).toBe('Weekly report');
    expect(nextRoundName('id 1794278846160-11 2026/11', 3)).toBe('id 1794278846160-11 2027/02');
  });
  it('moves dates by months and clamps the day', () => {
    expect(shiftMonths('2027-01-31T17:00', 1)).toBe('2027-02-28T17:00');
    expect(shiftMonths('2026-11-09T08:00', 3)).toBe('2027-02-09T08:00');
  });
});

describe('duplicateTaskOps', () => {
  const state = () => replay([tx([
    {op: 'create', entity: 'project', id: 'p', fields: {name: 'p', kind: 'parallel'}},
    {op: 'create', entity: 'tag', id: 'w', fields: {name: 'Waiting', status: 'active'}},
    task('r9', {kind: 'project', id: 'p'}, {name: '第九次 2026/11-2027/01', rank: 'B', plannedAt: '2026-11-09T08:00', dueAt: '2027-01-09T17:00'}),
    task('r10', {kind: 'project', id: 'p'}, {rank: 'C'}),
    task('plan', {kind: 'task', id: 'r9'}, {rank: 'A', dueAt: '2026-10-27T17:00', status: 'completed', completedAt: '2026-10-26T10:00', note: 'n'}),
    task('send', {kind: 'task', id: 'r9'}, {rank: 'B', plannedAt: '2027-02-09T08:00', plannedEndAt: '2027-02-10T17:00', milestone: true,
      dependsOn: [{taskId: 'plan', type: 'FS', lagDays: 1}, {taskId: 'r10', type: 'SS', lagDays: 0}]}),
    {op: 'tagAdd', taskId: 'plan', tagId: 'w'},
  ])]);
  it('copies the subtree after the original with dates moved, links remapped, all active', () => {
    const s = state(), ids = ['n1', 'n2', 'n3'];
    const result = duplicateTaskOps(s, 'r9', 3, '第十次 2027/02-2027/04', () => ids.shift()!)!;
    applyInPlace(s, tx(result.ops, 2));
    const [root, plan, send] = ['n1', 'n2', 'n3'].map(id => s.entities.task[id]);
    const f = (i: typeof root, k: string) => i.fields[k]?.value;
    expect(f(root, 'name')).toBe('第十次 2027/02-2027/04');
    expect([f(root, 'plannedAt'), f(root, 'dueAt')]).toEqual(['2027-02-09T08:00', '2027-04-09T17:00']);
    const rank = String(f(root, 'rank'));
    expect(rank > 'B' && rank < 'C').toBe(true);
    expect(f(plan, 'location')).toEqual({kind: 'task', id: 'n1'});
    expect([f(plan, 'status'), f(plan, 'completedAt'), f(plan, 'dueAt'), f(plan, 'note')]).toEqual(['active', undefined, '2027-01-27T17:00', 'n']);
    expect(plan.tags).toEqual(['w']);
    expect([f(send, 'plannedEndAt'), f(send, 'milestone')]).toEqual(['2027-05-10T17:00', true]);
    expect(taskDependencies(send)).toEqual([{taskId: 'n2', type: 'FS', lagDays: 1}, {taskId: 'r10', type: 'SS', lagDays: 0}]);
    expect(f(s.entities.task.r9, 'name')).toBe('第九次 2026/11-2027/01');
  });
  it('previews each task with its first date before and after', () => {
    expect(duplicatePreview(state(), 'r9', 3).map(r => [r.name, r.depth, r.from.slice(0, 10), r.to.slice(0, 10)])).toEqual([
      ['第九次 2026/11-2027/01', 0, '2026-11-09', '2027-02-09'], ['plan', 1, '2026-10-27', '2027-01-27'], ['send', 1, '2027-02-09', '2027-05-09']]);
  });
});

describe('moving by whole weeks', () => {
  const weeks = (count: number) => ({unit: 'weeks' as const, count});
  it('keeps the weekday and the time', () => {
    expect(shiftDate('2026-12-28T08:00', weeks(13))).toBe('2027-03-29T08:00');
    expect(shiftDate('2028-02-28T08:00', weeks(1))).toBe('2028-03-06T08:00');
    expect(new Date('2026-12-28').getUTCDay()).toBe(new Date('2027-03-29').getUTCDay());
  });
  it('moves year/month in the name by the nearest month and full dates by the exact days', () => {
    expect(nextRoundName('第九次 2026/11-2027/01', weeks(13))).toBe('第十次 2027/02-2027/04');
    expect(nextRoundName('Round 2026/12/28', weeks(13))).toBe('Round 2027/03/29');
    expect(nextRoundName('Round 2026-12-28', weeks(1))).toBe('Round 2027-01-04');
    expect(nextRoundName('Bad 2026/2/31', weeks(1))).toBe('Bad 2026/2/31');
  });
  it('converts between months and weeks', () => {
    expect([convertShift(3, 'weeks'), convertShift(13, 'months'), convertShift(0, 'weeks')]).toEqual([13, 3, 0]);
  });
});

describe('duplicateProjectOps', () => {
  const state = (extra: Op[] = []) => replay([tx([
    {op: 'create', entity: 'folder', id: 'f', fields: {name: 'f'}},
    {op: 'create', entity: 'project', id: 'p', fields: {name: '第九次', kind: 'sequential', folderId: 'f', rank: 'B', status: 'completed', completedAt: '2027-01-09T10:00', dueAt: '2027-01-09T17:00', note: 'n',
      reviewRule: {freq: 'monthly', interval: 1, monthDays: [11]}, lastReviewedAt: '2026-12-11', nextReviewAt: '2027-01-11'}},
    {op: 'create', entity: 'project', id: 'q', fields: {name: 'q', kind: 'parallel', folderId: 'f', rank: 'C'}},
    {op: 'create', entity: 'tag', id: 'w', fields: {name: 'Waiting', status: 'active'}},
    task('b', {kind: 'project', id: 'p'}, {rank: 'B', plannedAt: '2027-02-15T08:00', dependsOn: [{taskId: 'a1', type: 'FS', lagDays: 0}, {taskId: 'x', type: 'FS', lagDays: 0}]}),
    task('a', {kind: 'project', id: 'p'}, {rank: 'A', status: 'completed', completedAt: '2026-10-30T10:00', dueAt: '2026-10-30T17:00'}),
    task('a1', {kind: 'task', id: 'a'}, {rank: 'A', status: 'dropped', droppedAt: '2026-10-30T10:00'}),
    task('gone', {kind: 'project', id: 'p'}, {rank: 'D'}),
    {op: 'delete', entity: 'task', id: 'gone'},
    task('x', {kind: 'project', id: 'q'}, {rank: 'A'}),
    {op: 'tagAdd', taskId: 'a1', tagId: 'w'}, ...extra,
  ])]);
  const by = {unit: 'weeks' as const, count: 13};
  it('copies the project after the original with every live task active, dates moved and links remapped', () => {
    const s = state(); let n = 0;
    const made = duplicateProjectOps(s, 'p', by, '第十次', () => `n${n++}`)!;
    expect(made.projectId).toBe('n0');
    applyInPlace(s, tx(made.ops, 2));
    const f = (entity: 'task' | 'project', id: string, k: string) => s.entities[entity][id].fields[k]?.value;
    expect(['name', 'status', 'kind', 'folderId', 'dueAt', 'note', 'completedAt', 'nextReviewAt', 'lastReviewedAt'].map(k => f('project', 'n0', k)))
      .toEqual(['第十次', 'active', 'sequential', 'f', '2027-04-10T17:00', 'n', undefined, undefined, undefined]);
    expect(f('project', 'n0', 'reviewRule')).toEqual({freq: 'monthly', interval: 1, monthDays: [11]});
    const rank = String(f('project', 'n0', 'rank'));
    expect(rank > 'B' && rank < 'C').toBe(true);
    // Outline order: a, a1, b; the deleted task is left out.
    expect(Object.keys(s.entities.task).filter(id => id.startsWith('n'))).toEqual(['n1', 'n2', 'n3']);
    expect(['n1', 'n2', 'n3'].map(id => [f('task', id, 'name'), f('task', id, 'status'), f('task', id, 'location')])).toEqual([
      ['a', 'active', {kind: 'project', id: 'n0'}], ['a1', 'active', {kind: 'task', id: 'n1'}], ['b', 'active', {kind: 'project', id: 'n0'}]]);
    expect([f('task', 'n1', 'dueAt'), f('task', 'n1', 'completedAt'), f('task', 'n2', 'droppedAt'), f('task', 'n3', 'plannedAt')]).toEqual(['2027-01-29T17:00', undefined, undefined, '2027-05-17T08:00']);
    expect(s.entities.task.n2.tags).toEqual(['w']);
    expect(taskDependencies(s.entities.task.n3).map(d => d.taskId)).toEqual(['n2', 'x']);
    expect([f('project', 'p', 'name'), f('project', 'p', 'status')]).toEqual(['第九次', 'completed']);
  });
  it('previews the project and its tasks in outline order', () => {
    expect(projectPreview(state(), 'p', by).map(r => [r.name, r.depth, r.to.slice(0, 10)])).toEqual([
      ['第九次', 0, '2027-04-10'], ['a', 1, '2027-01-29'], ['a1', 2, ''], ['b', 1, '2027-05-17']]);
  });
  it('refuses a missing project and one that does not fit in one write', () => {
    expect(duplicateProjectOps(state(), 'nope', by, 'x', () => 'id')).toBeNull();
    let n = 0; const many = Array.from({length: 500}, (_, i) => task(`m${i}`, {kind: 'project', id: 'p'}, {rank: `E${i}`}));
    expect(duplicateProjectOps(state(many), 'p', by, 'x', () => `n${n++}`)).toBeNull();
  });
});
