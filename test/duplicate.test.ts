import { describe, expect, it } from 'vitest';
import { applyInPlace, replay } from '../src/core/state';
import { duplicatePreview, duplicateTaskOps, nextRoundName, shiftMonths } from '../src/core/duplicate';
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
