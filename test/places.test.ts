import { expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { validatePayload } from '../src/core/payload';
import { distanceMeters, formatDistance, placeLayout, placeEntries } from '../src/core/places';
import type { StoredTransaction } from '../src/protocol';
import type { Op } from '../src/core/types';
const tx = (ops: Op[]): StoredTransaction => ({seq: 1, id: 't1', parents: [], hlc: '1.0000.d', deviceId: 'd', receivedAt: '', payload: {v: 1, ops}});
const create = (entity: 'task' | 'tag' | 'project', id: string, fields: Record<string, unknown>): Op => ({op: 'create', entity, id, fields: {name: id, ...fields}});
it('validates chain and query on a tag place', () => {
  const set = (value: unknown) => validatePayload({v: 1, ops: [{op: 'set', entity: 'tag', id: 'x', field: 'place', value}]});
  expect(set({chain: true, query: '全聯福利中心'})).toBe(true);
  expect(set({address: '台北', lat: 25, lng: 121, chain: false})).toBe(true);
  expect(set({chain: 'yes'})).toBe(false);
  expect(set({query: 'x'.repeat(101)})).toBe(false);
  expect(set({other: 1})).toBe(false);
});
it('lists place tags with available tasks, including child tags, and skips other kinds', () => {
  const s = replay([tx([
    create('tag', 'home', {kind: 'place', rank: 'A', place: {address: '八德路', lat: 25.05, lng: 121.56}}),
    create('tag', 'room', {parentId: 'home', rank: 'A'}),
    create('tag', 'pxmart', {kind: 'place', rank: 'B', place: {chain: true}}),
    create('tag', 'ikea', {kind: 'place', rank: 'C', place: {chain: true, query: 'IKEA 宜家家居'}}),
    create('tag', 'boss', {kind: 'person', rank: 'D'}),
    create('tag', 'empty', {kind: 'place', rank: 'E', place: {lat: 1, lng: 1}}),
    create('tag', 'locations', {kind: 'place', rank: 'F'}),
    create('tag', 'office', {parentId: 'locations', rank: 'A', place: {lat: 25, lng: 121}}),
    create('task', 'bulb', {location: {kind: 'inbox'}, rank: 'A'}),
    create('task', 'desk', {location: {kind: 'inbox'}, rank: 'B'}),
    create('task', 'milk', {location: {kind: 'inbox'}, rank: 'C', flagged: true}),
    create('task', 'later', {location: {kind: 'inbox'}, rank: 'D', deferAt: '2099-01-01T09:00'}),
    create('task', 'call', {location: {kind: 'inbox'}, rank: 'E'}),
    {op: 'tagAdd', taskId: 'bulb', tagId: 'home'}, {op: 'tagAdd', taskId: 'desk', tagId: 'room'},
    {op: 'tagAdd', taskId: 'milk', tagId: 'pxmart'}, {op: 'tagAdd', taskId: 'later', tagId: 'ikea'}, {op: 'tagAdd', taskId: 'call', tagId: 'boss'},
    create('task', 'print', {location: {kind: 'inbox'}, rank: 'F'}), {op: 'tagAdd', taskId: 'print', tagId: 'office'},
  ])]);
  const places = placeEntries(s, '2026-11-03T10:00');
  expect(places.map(p => [p.id, p.kind, p.query, p.tasks.map(t => t.id)])).toEqual([['home', 'single', 'home', ['bulb', 'desk']], ['office', 'single', 'office', ['print']], ['room', 'single', 'room', ['desk']], ['pxmart', 'chain', 'pxmart', ['milk']]]);
  expect(places.some(p => p.id === 'locations')).toBe(false);
  expect(placeEntries(s, '2026-11-03T10:00', {all: true}).some(p => p.id === 'locations')).toBe(false);
  expect(places[0].point).toEqual({lat: 25.05, lng: 121.56});
  expect(places[3].tasks[0].flagged).toBe(true);
});
it('measures distance and groups places inside, outside and without a point', () => {
  const here = {lat: 25.0478, lng: 121.5170};
  expect(Math.round(distanceMeters(here, {lat: 25.0478, lng: 121.5170}))).toBe(0);
  expect(Math.round(distanceMeters({lat: 25, lng: 121}, {lat: 26, lng: 121}) / 100)).toBe(1112);
  const base = {kind: 'single' as const, query: '', tasks: []};
  const layout = placeLayout([
    {...base, id: 'far', name: 'far', point: {lat: 25.1, lng: 121.5170}},
    {...base, id: 'near', name: 'near', point: {lat: 25.049, lng: 121.5170}},
    {...base, id: 'none', name: 'none'},
  ], here, 1000);
  expect(layout.inside.map(r => [r.id, r.distance])).toEqual([['near', 133]]);
  expect(layout.outside.map(r => r.id)).toEqual(['far']);
  expect(layout.missing.map(r => r.id)).toEqual(['none']);
  expect(placeLayout([{...base, id: 'a', name: 'a', point: here}], null, 1000).missing).toHaveLength(1);
  expect(formatDistance(183, 'zh-TW')).toBe('180 公尺');
  expect(formatDistance(1234, 'zh-TW')).toBe('1.2 公里');
  expect(formatDistance(12345, 'en')).toBe('12 km');
  expect(formatDistance(1000, 'zh-TW')).toBe('1 公里');
});
it('edits tag info fields with validation and no-op detection; all:true keeps places without tasks', async () => {
  const { tagEditOps, tagInfo } = await import('../src/core/tag-edit');
  const s = replay([tx([create('tag', 'cafe', {kind: 'place', status: 'active'}), create('tag', 'child', {parentId: 'cafe'})])]);
  expect(tagEditOps(s, 'cafe', 'place', {lat: 25, lng: 121, address: '大安區'})).toEqual([{op: 'set', entity: 'tag', id: 'cafe', field: 'place', value: {lat: 25, lng: 121, address: '大安區'}}]);
  expect(tagEditOps(s, 'cafe', 'place', {})).toEqual([]);
  const placed = replay([tx([create('tag', 'cafe', {kind: 'place', place: {lat: 1, lng: 1}})])]);
  expect(tagEditOps(placed, 'cafe', 'place', {})).toEqual([{op: 'set', entity: 'tag', id: 'cafe', field: 'place', value: null}]);
  expect(tagEditOps(s, 'cafe', 'place', {lat: 99, lng: 0})).toEqual([]);
  expect(tagEditOps(s, 'cafe', 'name', '  ')).toEqual([]);
  expect(tagEditOps(s, 'cafe', 'name', 'cafe')).toEqual([]);
  expect(tagEditOps(s, 'cafe', 'kind', 'person')).toHaveLength(1);
  expect(tagEditOps(s, 'cafe', 'parentId', null)).toEqual([]);
  expect(tagEditOps(s, 'missing', 'name', 'x')).toEqual([]);
  expect(tagInfo(s, 'child')).toMatchObject({kind: null, effectiveKind: 'place', hasParent: true, placeKind: 'single', query: 'child', point: null});
  expect(placeEntries(s, '2026-11-03T10:00')).toEqual([]);
  expect(placeEntries(s, '2026-11-03T10:00', {all: true}).map(p => [p.id, p.tasks.length])).toEqual([['child', 0]]);
});
it('keeps tasks tagged directly on a grouping tag, and a parent whose children are all dropped is a place', () => {
  const s = replay([tx([
    create('tag', 'taipei', {kind: 'place', rank: 'A'}),
    create('tag', 'work', {parentId: 'taipei', rank: 'A', place: {lat: 25, lng: 121}}),
    create('tag', 'old', {kind: 'place', rank: 'B'}),
    create('tag', 'gone', {parentId: 'old', rank: 'A', status: 'dropped'}),
    create('task', 'walk', {location: {kind: 'inbox'}, rank: 'A'}), create('task', 'mail', {location: {kind: 'inbox'}, rank: 'B'}),
    create('task', 'visit', {location: {kind: 'inbox'}, rank: 'C'}),
    {op: 'tagAdd', taskId: 'walk', tagId: 'taipei'}, {op: 'tagAdd', taskId: 'mail', tagId: 'work'}, {op: 'tagAdd', taskId: 'visit', tagId: 'old'},
  ])]);
  expect(placeEntries(s, '2026-11-03T10:00').map(p => [p.id, p.tasks.map(t => t.id)])).toEqual([['taipei', ['walk']], ['work', ['mail']], ['old', ['visit']]]);
});
it('validates a task place reminder and passes it to places places', () => {
  const set = (value: unknown) => validatePayload({v: 1, ops: [{op: 'set', entity: 'task', id: 'x', field: 'placeReminder', value}]});
  expect(set({when: 'arrive', meters: 250})).toBe(true);
  expect(set({when: 'leave', meters: 100})).toBe(true);
  expect(set(null)).toBe(true);
  expect(set({when: 'leave'})).toBe(false);
  expect(set({when: 'stay', meters: 250})).toBe(false);
  expect(set({when: 'arrive', meters: 300})).toBe(false);
  expect(set({when: 'arrive', meters: 250, extra: 1})).toBe(false);
  const s = replay([tx([
    create('tag', 'home', {kind: 'place', rank: 'A', place: {lat: 25, lng: 121}}),
    create('task', 'umbrella', {location: {kind: 'inbox'}, rank: 'A', placeReminder: {when: 'leave', meters: 100}}),
    create('task', 'water', {location: {kind: 'inbox'}, rank: 'B'}),
    {op: 'tagAdd', taskId: 'umbrella', tagId: 'home'}, {op: 'tagAdd', taskId: 'water', tagId: 'home'},
  ])]);
  const [home] = placeEntries(s, '2026-11-03T10:00');
  expect(home.tasks.map(t => [t.id, t.reminder])).toEqual([['umbrella', {when: 'leave', meters: 100}], ['water', undefined]]);
});
