import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { validatePayload } from '../src/core/payload';
import { checkDependency, dependencyCycle, dependents, findDependencyCycles, formatDependency, taskDependencyChecks, validDependsOn, type Dependency } from '../src/core/dependencies';
import type { Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const tx = (seq: number, ops: Op[], parents: string[] = seq === 1 ? [] : [`t${seq - 1}`]): StoredTransaction => ({seq, id: `t${seq}`, parents, hlc: `${seq}.0000.test`, deviceId: 'test', receivedAt: '', payload: {v: 1, ops}});
const task = (id: string, fields: Record<string, unknown> = {}): Op => ({op: 'create', entity: 'task', id, fields: {name: id, location: {kind: 'inbox'}, ...fields}});
const dep = (taskId: string, type: Dependency['type'] = 'FS', lagDays = 0): Dependency => ({taskId, type, lagDays});

describe('dependsOn field', () => {
  it('accepts the four PDM types with lag and lead, and rejects bad shapes', () => {
    expect(validDependsOn([dep('a'), dep('a', 'SS', 2), dep('b', 'FF', -3), dep('c', 'SF')])).toBe(true);
    expect(validDependsOn(null)).toBe(true);
    expect(validDependsOn([])).toBe(true);
    expect(validDependsOn([dep('a'), dep('a')])).toBe(false); // same predecessor and type twice
    expect(validDependsOn([{taskId: 'a', type: 'XX', lagDays: 0}])).toBe(false);
    expect(validDependsOn([{taskId: 'a', type: 'FS', lagDays: 1.5}])).toBe(false);
    expect(validDependsOn([{taskId: 'a', type: 'FS'}])).toBe(false);
    expect(validDependsOn([{taskId: 'a', type: 'FS', lagDays: 0, extra: 1}])).toBe(false);
    expect(validDependsOn([{taskId: '__proto__', type: 'FS', lagDays: 0}])).toBe(false);
    expect(validDependsOn(Array.from({length: 51}, (_, i) => dep(`t${i}`)))).toBe(false);
    expect(validatePayload({v: 1, ops: [{op: 'set', entity: 'task', id: 'b', field: 'dependsOn', value: [dep('a', 'FS', 1)]}]})).toBe(true);
    expect(validatePayload({v: 1, ops: [{op: 'set', entity: 'project', id: 'p', field: 'dependsOn', value: []}]})).toBe(false);
    // Planned end and milestone (docs/terms.md).
    expect(validatePayload({v: 1, ops: [{op: 'set', entity: 'task', id: 'b', field: 'plannedEndAt', value: '2026-11-08T17:00'}, {op: 'set', entity: 'task', id: 'b', field: 'milestone', value: true}]})).toBe(true);
    expect(validatePayload({v: 1, ops: [{op: 'set', entity: 'task', id: 'b', field: 'plannedEndAt', value: '2026-11-08'}]})).toBe(false);
    expect(validatePayload({v: 1, ops: [{op: 'set', entity: 'task', id: 'b', field: 'milestone', value: 'yes'}]})).toBe(false);
  });

  it('merges as one value: concurrent edits keep the later array whole', () => {
    const s = replay([tx(1, [task('a'), task('b'), task('c')]),
      tx(2, [{op: 'set', entity: 'task', id: 'c', field: 'dependsOn', value: [dep('a')]}], ['t1']),
      tx(3, [{op: 'set', entity: 'task', id: 'c', field: 'dependsOn', value: [dep('b', 'SS')]}], ['t1'])]);
    expect(s.entities.task.c.fields.dependsOn.value).toEqual([dep('b', 'SS')]);
  });
});

describe('dependency checks', () => {
  const base = [task('design', {deferAt: '2026-11-02T09:00', dueAt: '2026-11-05T17:00'}), task('build', {deferAt: '2026-11-05T09:00', dueAt: '2026-11-10T17:00'})];
  const check = (d: Dependency, build: Record<string, unknown> = {}) => {
    const s = replay([tx(1, [base[0], {...base[1], fields: {...(base[1] as {fields: Record<string, unknown>}).fields, ...build, dependsOn: [d]}} as Op])]);
    return checkDependency(s, s.entities.task.build, d);
  };
  it('FS: start on or after the predecessor finishes plus lag', () => {
    // Working days like the critical path: design ends Thu 11/5, so FS needs Fri 11/6 (no same-day start).
    expect(check(dep('design'))).toMatchObject({state: 'violated', required: '2026-11-06'});
    expect(check(dep('design'), {deferAt: '2026-11-06T09:00'})).toMatchObject({state: 'ok', required: '2026-11-06'});
    expect(check(dep('design', 'FS', 2))).toMatchObject({state: 'violated', required: '2026-11-10'}); // skips the weekend
    expect(check(dep('design', 'FS', -1))).toMatchObject({state: 'ok', required: '2026-11-05'});
    expect(check(dep('design'), {deferAt: '2026-11-04T09:00'}).state).toBe('violated');
  });
  it('SS, FF and SF compare the matching ends', () => {
    expect(check(dep('design', 'SS', 3))).toMatchObject({state: 'ok', required: '2026-11-05'});
    expect(check(dep('design', 'SS', 4)).state).toBe('violated');
    expect(check(dep('design', 'FF', 3))).toMatchObject({state: 'ok', required: '2026-11-10'});
    expect(check(dep('design', 'FF', 4)).state).toBe('violated');
    expect(check(dep('design', 'SF'), {dueAt: '2026-11-01T17:00', deferAt: null}).state).toBe('violated');
    expect(check(dep('design', 'SF', 6))).toMatchObject({state: 'ok', required: '2026-11-10'});
    expect(check(dep('design', 'SF', 7)).state).toBe('violated');
  });
  it('planned start wins over defer; planned end wins over due', () => {
    // build: defer 11/03 is before design's due 11/05, but the planned start 11/06 is after it.
    expect(check(dep('design'), {deferAt: '2026-11-03T09:00', plannedAt: '2026-11-06T09:00'}).state).toBe('ok');
    expect(check(dep('design'), {deferAt: '2026-11-06T09:00', plannedAt: '2026-11-04T09:00'}).state).toBe('violated');
    // design plans to finish Sun 11/08 (due 11/05), that is Fri 11/6: build may start Mon 11/9, 11/06 is too early.
    const s = replay([tx(1, [task('design', {deferAt: '2026-11-02T09:00', plannedEndAt: '2026-11-08T17:00', dueAt: '2026-11-05T17:00'}), task('build', {plannedAt: '2026-11-06T09:00', dependsOn: [dep('design')]})])]);
    expect(taskDependencyChecks(s, s.entities.task.build)[0]).toMatchObject({state: 'violated', required: '2026-11-09'});
  });
  it('a completed predecessor finishes on its completion day', () => {
    const s = replay([tx(1, [task('a', {deferAt: '2026-11-01T09:00', dueAt: '2026-11-03T17:00', status: 'completed', completedAt: '2026-11-08T10:00'}), task('b', {deferAt: '2026-11-06T09:00', dependsOn: [dep('a')]})])]);
    // Completed Sunday 11/8: the next working day is Monday 11/9.
    expect(taskDependencyChecks(s, s.entities.task.b)[0]).toMatchObject({state: 'violated', required: '2026-11-09'});
  });
  it('undated tasks cannot be checked; deleted, dropped or missing predecessors are inactive but kept', () => {
    const s = replay([tx(1, [task('a'), task('gone', {dueAt: '2026-11-01T09:00'}), task('dropped', {dueAt: '2026-11-01T09:00', status: 'dropped'}),
      task('b', {deferAt: '2026-11-01T09:00', dependsOn: [dep('a'), dep('gone'), dep('dropped'), dep('never')]})]),
      tx(2, [{op: 'delete', entity: 'task', id: 'gone'}])]);
    expect(taskDependencyChecks(s, s.entities.task.b).map(c => c.state)).toEqual(['undated', 'inactive', 'inactive', 'inactive']);
    expect((s.entities.task.b.fields.dependsOn.value as unknown[]).length).toBe(4);
    expect(dependents(s).get('a')?.map(x => x.taskId)).toEqual(['b']);
  });
});

describe('dependency cycles', () => {
  const s = replay([tx(1, [task('a'), task('b', {dependsOn: [dep('a')]}), task('c', {dependsOn: [dep('b', 'SS')]}), task('d')])]);
  it('names the tasks of the loop a new link would close', () => {
    expect(dependencyCycle(s, 'a', ['c'])).toEqual(['a', 'c', 'b', 'a']);
    expect(dependencyCycle(s, 'a', ['a'])).toEqual(['a', 'a']);
    expect(dependencyCycle(s, 'd', ['c'])).toBeNull();
    expect(dependencyCycle(s, 'c', ['a'])).toBeNull(); // a second path, not a loop
    expect(findDependencyCycles(s)).toEqual([]);
  });
  it('finds a loop two devices created concurrently, and long chains do not overflow', () => {
    const loop = replay([tx(1, [task('a'), task('b')]), tx(2, [{op: 'set', entity: 'task', id: 'a', field: 'dependsOn', value: [dep('b')]}], ['t1']), tx(3, [{op: 'set', entity: 'task', id: 'b', field: 'dependsOn', value: [dep('a')]}], ['t1'])]);
    expect(findDependencyCycles(loop).length).toBe(2);
    const chain = replay([tx(1, Array.from({length: 400}, (_, i) => task(`n${i}`, i ? {dependsOn: [dep(`n${i - 1}`)]} : {})))]);
    expect(dependencyCycle(chain, 'n0', ['n399'])?.length).toBe(401);
  });
  it('formats links as FS, SS+2d, FF-1d', () => {
    expect([dep('a'), dep('a', 'SS', 2), dep('a', 'FF', -1)].map(formatDependency)).toEqual(['FS', 'SS+2d', 'FF-1d']);
  });
});
