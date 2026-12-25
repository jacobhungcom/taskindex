import { expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { validatePayload } from '../src/core/payload';
import { viewChoices, viewCheck, viewEditData, viewSaveOps } from '../src/core/perspective-edit';
import type { StoredTransaction } from '../src/protocol';
import type { Op } from '../src/core/types';
const tx = (ops: Op[]): StoredTransaction => ({seq: 1, id: 't1', parents: [], hlc: '1.0000.d', deviceId: 'd', receivedAt: '', payload: {v: 1, ops}});
const create = (entity: 'task' | 'tag' | 'project' | 'folder' | 'perspective', id: string, fields: Record<string, unknown>): Op => ({op: 'create', entity, id, fields: {name: id, ...fields}});
const state = () => replay([tx([
  create('folder', 'work', {rank: 'A'}), create('project', 'site', {folderId: 'work', rank: 'A'}), create('project', 'old', {folderId: 'work', rank: 'B', status: 'completed'}),
  create('tag', 'places', {kind: 'place', rank: 'A'}), create('tag', 'home', {parentId: 'places', rank: 'A'}),
  create('task', 'a', {location: {kind: 'project', id: 'site'}, rank: 'A', flagged: true}), create('task', 'b', {location: {kind: 'inbox'}, rank: 'B'}),
  create('perspective', 'v1', {rank: 'M', icon: 'flag', color: '#DC4735', rules: {match: 'all', conditions: [{type: 'flagged', value: true}]}, display: {group: 'project'}}),
])]);
it('lists projects, folders and tags with their paths for the condition pickers', () => {
  const choices = viewChoices(state());
  expect(choices.folder).toEqual([{id: 'work', path: 'work'}]);
  expect(choices.project).toEqual([{id: 'site', path: 'work / site'}]);
  expect(choices.tag).toEqual([{id: 'places', path: 'places', kind: 'place'}, {id: 'home', path: 'places / home', kind: 'place'}]);
});
it('reads a view, counts matches and rejects broken rules', () => {
  const s = state();
  expect(viewEditData(s, 'v1')).toMatchObject({name: 'v1', icon: 'flag', color: '#DC4735', display: {group: 'project'}});
  expect(viewCheck(s, {match: 'all', conditions: [{type: 'flagged', value: true}]}, {}, '2026-11-06T10:00')).toEqual({valid: true, count: 1});
  expect(viewCheck(s, {match: 'all', conditions: [{type: 'project', id: ''}]}, {}, '2026-11-06T10:00').valid).toBe(false);
});
it('creates at the end, edits only changed fields, and writes nothing invalid', () => {
  const s = state(), rules = {match: 'any' as const, conditions: [{type: 'inbox' as const}]};
  const created = viewSaveOps(s, {id: 'v2', isNew: true, name: ' Inbox view ', icon: 'inbox', color: '#29B3C8', rules, display: {}});
  expect(created).toHaveLength(1);
  expect(created[0]).toMatchObject({op: 'create', entity: 'perspective', id: 'v2', fields: {name: 'Inbox view', icon: 'inbox'}});
  expect(String((created[0] as unknown as {fields: {rank: string}}).fields.rank) > 'M').toBe(true);
  expect(validatePayload({v: 1, ops: created})).toBe(true);
  const edit = viewSaveOps(s, {id: 'v1', isNew: false, name: 'Flags', icon: 'flag', color: '#DC4735', rules: {match: 'all', conditions: [{type: 'flagged', value: true}]}, display: {group: 'project'}});
  expect(edit).toEqual([{op: 'set', entity: 'perspective', id: 'v1', field: 'name', value: 'Flags'}]);
  expect(viewSaveOps(s, {id: 'v3', isNew: true, name: '', icon: 'list', color: '#29B3C8', rules, display: {}})).toEqual([]);
  expect(viewSaveOps(s, {id: 'v3', isNew: true, name: 'x', icon: 'list', color: '#29B3C8', rules: {match: 'all', conditions: [{type: 'tag', id: ''}]} as never, display: {}})).toEqual([]);
});
