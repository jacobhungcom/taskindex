import { describe, expect, it } from 'vitest';
import { replay, applyInPlace } from '../src/core/state';
import { taskToProjectOps, conversionFolder } from '../src/core/convert';
import type { Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

let seq = 0;
const tx = (ops: Op[]): StoredTransaction => ({seq: ++seq, id: `t${seq}`, parents: seq > 1 ? [`t${seq - 1}`] : [], hlc: `${1000 + seq}.0000.test`, deviceId: 'test', receivedAt: '', payload: {v: 1, ops}});
const field = (item: {fields: Record<string, {value: unknown}>}, key: string) => item.fields[key]?.value;
const base = (): Op[] => [
  {op: 'create', entity: 'folder', id: 'f', fields: {name: 'ACME'}},
  {op: 'create', entity: 'project', id: 'p', fields: {name: 'env', kind: 'parallel', folderId: 'f', rank: 'M'}},
  {op: 'create', entity: 'tag', id: 'g', fields: {name: 'office', status: 'active'}},
  {op: 'create', entity: 'task', id: 'r', fields: {name: 'round 9', location: {kind: 'project', id: 'p'}, rank: 'A', note: 'n', flagged: true, dueAt: '2026-12-01T17:00', plannedAt: '2026-11-01T08:00'}},
  {op: 'create', entity: 'task', id: 'a', fields: {name: 'a', location: {kind: 'task', id: 'r'}, rank: 'A'}},
  {op: 'create', entity: 'task', id: 'b', fields: {name: 'b', location: {kind: 'task', id: 'r'}, rank: 'B'}},
  {op: 'create', entity: 'task', id: 'c', fields: {name: 'c', location: {kind: 'task', id: 'b'}, rank: 'A'}},
  {op: 'create', entity: 'task', id: 'x', fields: {name: 'x', location: {kind: 'project', id: 'p'}, rank: 'C', dependsOn: [{taskId: 'r', type: 'FS', lagDays: 0}]}},
  {op: 'tagAdd', taskId: 'r', tagId: 'g'}];

describe('taskToProjectOps', () => {
  it('direct subtasks move to the new project, deeper ones stay put, the action is deleted', () => {
    seq = 0;const state = replay([tx(base())]);
    const plan = taskToProjectOps(state, 'r', 'np', conversionFolder(state, 'r'))!;
    expect(plan.children).toBe(2);expect(plan.dependents).toBe(1);expect(plan.lost).toEqual(['plannedAt', 'tags']);
    applyInPlace(state, tx(plan.ops));
    const project = state.entities.project.np;
    expect([field(project, 'name'), field(project, 'folderId'), field(project, 'note'), field(project, 'flagged'), field(project, 'dueAt'), field(project, 'kind')]).toEqual(['round 9', 'f', 'n', true, '2026-12-01T17:00', 'parallel']);
    expect(String(field(project, 'rank')) > 'M').toBe(true);
    expect(field(state.entities.task.a, 'location')).toEqual({kind: 'project', id: 'np'});
    expect(field(state.entities.task.b, 'location')).toEqual({kind: 'project', id: 'np'});
    expect(field(state.entities.task.c, 'location')).toEqual({kind: 'task', id: 'b'});
    expect(state.entities.task.r.deleted).toBe(true);
    applyInPlace(state, tx(plan.undo));
    expect(state.entities.task.r.deleted).toBe(false);expect(state.entities.project.np.deleted).toBe(true);
    expect(field(state.entities.task.a, 'location')).toEqual({kind: 'task', id: 'r'});
  });
  it('an inbox action goes to the top level; a missing folder or deleted action is refused', () => {
    seq = 0;const state = replay([tx([...base(), {op: 'create', entity: 'task', id: 'i', fields: {name: 'inbox one', location: {kind: 'inbox'}, rank: 'A'}}])]);
    expect(conversionFolder(state, 'i')).toBeNull();
    expect(taskToProjectOps(state, 'i', 'np', null)!.ops[0]).toMatchObject({op: 'create', entity: 'project', fields: {name: 'inbox one', status: 'active'}});
    expect(taskToProjectOps(state, 'r', 'np', 'nope')).toBeNull();
    expect(taskToProjectOps(state, 'gone', 'np', null)).toBeNull();
  });
});
