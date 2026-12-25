import { describe, expect, it } from 'vitest';
import { compactProjects, compactTasks, query, replay } from '../src/core/state';
import type { Item, State, Version } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

type Create = { entity: 'task' | 'project' | 'folder' | 'tag'; id: string; fields: Record<string, unknown> };
const stateWith = (creates: Create[], changes: unknown[] = []): State => {
  const tx: StoredTransaction = {
    seq: 1, id: 'seed', deviceId: 'dev', receivedAt: '', hlc: '1', parents: [],
    payload: { v: 1, ops: [...creates.map(({ entity, id, fields }) => ({ op: 'create', entity, id, fields })), ...changes] }
  };
  return replay([tx]);
};
const task = (id: string, location: unknown, fields: Record<string, unknown> = {}): Create => ({ entity: 'task', id, fields: { name: id, location, ...fields } });
const project = (id: string, fields: Record<string, unknown> = {}): Create => ({ entity: 'project', id, fields: { name: id, ...fields } });
const folder = (id: string, fields: Record<string, unknown> = {}): Create => ({ entity: 'folder', id, fields: { name: id, ...fields } });
const ids = (state: State, filter: Parameters<typeof query>[1] = {}) => query(state, filter).map(item => item.id);

describe('MCP task queries', () => {
  it('keeps full dates and resolves compact task names without empty fields', () => {
    const state = stateWith([
      folder('root'), project('p', { folderId: 'root' }),
      task('parent', { kind: 'project', id: 'p' }, { note: 'note', deferAt: '2026-10-20T09:00', plannedAt: '2026-10-21T09:00' }),
      task('child', { kind: 'task', id: 'parent' }, { flagged: true }),
      { entity: 'tag', id: 'z', fields: { name: 'Zebra' } },
      { entity: 'tag', id: 'a', fields: { name: 'Alpha' } },
      { entity: 'tag', id: 'gone', fields: { name: 'Deleted' } }
    ], [
      { op: 'tagAdd', taskId: 'child', tagId: 'z' }, { op: 'tagAdd', taskId: 'child', tagId: 'a' },
      { op: 'tagAdd', taskId: 'child', tagId: 'gone' }, { op: 'delete', entity: 'tag', id: 'gone' }
    ]);
    const full = query(state);
    expect(full.find(item => item.id === 'parent')).toMatchObject({ deferAt: '2026-10-20T09:00', plannedAt: '2026-10-21T09:00' });
    const compact = compactTasks(state, full);
    expect(compact.find(item => item.id === 'parent')).toMatchObject({ projectId: 'p', projectName: 'p', hasNote: true });
    expect(compact.find(item => item.id === 'child')).toEqual({
      id: 'child', name: 'child', status: 'active', flagged: true,
      projectId: 'p', projectName: 'p', parentId: 'parent', parentName: 'parent',
      tagIds: ['a', 'z'], tagNames: ['Alpha', 'Zebra']
    });
    expect(compact.find(item => item.id === 'child')).not.toHaveProperty('note');
    expect(compact.find(item => item.id === 'child')).not.toHaveProperty('rank');
    expect(compact.find(item => item.id === 'child')).not.toHaveProperty('dueAt');
    expect(compact.find(item => item.id === 'child')).not.toHaveProperty('hasNote');
  });

  it('returns compact projects with a stable folder path and no note or rank', () => {
    const state = stateWith([
      folder('root', { name: 'ACME' }), folder('child', { name: '子區', parentId: 'root' }),
      project('p', { name: '計畫', folderId: 'child', note: 'private', rank: 'U', status: 'onHold', kind: 'sequential', flagged: true })
    ]);
    expect(compactProjects(state)).toEqual([{
      id: 'p', name: '計畫', status: 'onHold', kind: 'sequential', folderId: 'child',
      folderPath: 'ACME/子區', flagged: true
    }]);
  });

  it('includes every task level in a project unless descendants are disabled', () => {
    const state = stateWith([
      project('p'), task('a', { kind: 'project', id: 'p' }), task('b', { kind: 'task', id: 'a' }),
      task('c', { kind: 'task', id: 'b' }), task('d', { kind: 'task', id: 'c' }),
      task('other', { kind: 'project', id: 'elsewhere' })
    ]);
    expect(ids(state, { projectId: 'p' })).toEqual(['a', 'b', 'c', 'd']);
    expect(ids(state, { projectId: 'p', includeDescendants: false })).toEqual(['a']);
  });

  it.each(['completed', 'dropped'] as const)('excludes children of a %s task from all default queries', status => {
    const state = stateWith([
      project('p'), task('parent', { kind: 'project', id: 'p' }, { status }),
      task('child', { kind: 'task', id: 'parent' }), task('grandchild', { kind: 'task', id: 'child' })
    ]);
    for (const filter of [{}, { projectId: 'p' }, { keyword: 'child' }]) {
      expect(ids(state, filter)).not.toContain('child');
      expect(ids(state, filter)).not.toContain('grandchild');
      expect(ids(state, { ...filter, includeCompleted: true })).toContain('child');
    }
  });

  it.each(['completed', 'dropped'] as const)('excludes tasks of a %s project', status => {
    const state = stateWith([project('p', { status }), task('child', { kind: 'project', id: 'p' })]);
    expect(ids(state)).not.toContain('child');
    expect(ids(state, { projectId: 'p', includeCompleted: true })).toContain('child');
  });

  it('excludes children of a deleted task unless includeDeleted is true', () => {
    const state = stateWith([
      project('p'), task('parent', { kind: 'project', id: 'p' }), task('child', { kind: 'task', id: 'parent' })
    ], [{ op: 'delete', entity: 'task', id: 'parent' }]);
    expect(ids(state, { projectId: 'p' })).not.toContain('child');
    expect(ids(state, { projectId: 'p', includeCompleted: true })).not.toContain('child');
    expect(ids(state, { projectId: 'p', includeDeleted: true })).toContain('child');
  });

  it('finds nested folders and skips deleted folder and project branches', () => {
    const state = stateWith([
      folder('root'), folder('child', { parentId: 'root' }), folder('grand', { parentId: 'child' }),
      folder('removed', { parentId: 'root' }), project('p', { folderId: 'grand' }),
      project('bad', { folderId: 'removed' }), project('gone', { folderId: 'root' }),
      task('a', { kind: 'project', id: 'p' }), task('b', { kind: 'task', id: 'a' }),
      task('excludedFolder', { kind: 'project', id: 'bad' }),
      task('excludedProject', { kind: 'project', id: 'gone' })
    ], [{ op: 'delete', entity: 'folder', id: 'removed' }, { op: 'delete', entity: 'project', id: 'gone' }]);
    expect(ids(state, { folderId: 'root' })).toEqual(['a', 'b']);
    expect(ids(state, { folderId: 'root', includeDeleted: true })).toEqual(['a', 'b']);
    expect(ids(state, { folderId: 'removed' })).toEqual([]);
  });

  it('hides inbox children of a completed parent on unfiltered and tag queries', () => {
    const state = stateWith([
      task('parent', { kind: 'inbox' }, { status: 'completed' }),
      task('child', { kind: 'task', id: 'parent' })
    ], [{ op: 'tagAdd', taskId: 'child', tagId: 'tag' }, { op: 'create', entity: 'tag', id: 'tag', fields: { name: 'tag' } }]);
    expect(ids(state)).not.toContain('child');
    expect(ids(state, { tagId: 'tag' })).toEqual([]);
    expect(ids(state, { tagId: 'tag', includeCompleted: true })).toEqual(['child']);
  });

  it('handles missing ancestors and malformed task or folder cycles', () => {
    const state = stateWith([
      task('orphan', { kind: 'task', id: 'missing' }), task('a', { kind: 'inbox' }),
      task('b', { kind: 'task', id: 'a' }), folder('f'), folder('g', { parentId: 'f' }),
      project('p', { folderId: 'f' }), task('projectTask', { kind: 'project', id: 'p' })
    ]);
    state.entities.task.a.fields.location.value = { kind: 'task', id: 'b' };
    state.entities.folder.f.fields.parentId = { value: 'g', hlc: '1', txId: 'seed', seq: 1 };
    expect(() => query(state)).not.toThrow();
    expect(ids(state, { projectId: 'p' })).toEqual(['projectTask']);
    expect(() => query(state, { folderId: 'f' })).not.toThrow();
    expect(ids(state, { projectId: 'missing' })).toEqual([]);
  });

  it('queries 20,000 tasks across five task levels within 500 ms', () => {
    const state = stateWith([project('p')]);
    const fields = (location: unknown): Record<string, Version> => ({
      name: { value: 'task', hlc: '1', txId: 'seed', seq: 1 },
      location: { value: location, hlc: '1', txId: 'seed', seq: 1 }
    });
    for (let i = 0; i < 20_000; i++) {
      const id = `task-${i}`;
      const location = i < 5 ? (i === 0 ? { kind: 'project', id: 'p' } : { kind: 'task', id: `task-${i - 1}` }) : { kind: 'task', id: `task-${i % 5}` };
      state.entities.task[id] = { id, fields: fields(location), deleted: false, tags: [] } as Item;
    }
    const started = performance.now();
    const result = query(state, { projectId: 'p' });
    const elapsed = performance.now() - started;
    console.log(`QUERY_PERF_20000_5_LEVELS_MS=${elapsed.toFixed(1)}`);
    expect(result).toHaveLength(20_000);
    expect(elapsed).toBeLessThan(500);
  });
});
