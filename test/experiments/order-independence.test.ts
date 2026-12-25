import { afterAll, expect, it } from 'vitest';
import { applyInPlace, replay } from '../../src/core/state';
import { nextOccurrenceOps } from '../../src/core/repeat';
import { canonical } from '../../src/core/canonical';
import type { StoredTransaction } from '../../src/protocol';
import type { Op, State } from '../../src/core/types';

// iCloud mode experiment: with no server seq, every device applies the same
// transactions in its own topological order. Does replay converge to the same state?
// Deterministic PRNG (the core bans Math.random only in src/core).
function rng(seed: number) { return () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }; }

function history(seed: number, devices = 3, rounds = 40): StoredTransaction[] {
  const r = rng(seed), pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const tasks = ['a', 'b', 'c', 'd'], tags = ['x', 'y'], folders = ['f', 'g', 'h'];
  const base: StoredTransaction = {seq: 1, id: 'base', parents: [], hlc: '1000.0000.d0', deviceId: 'd0', receivedAt: '', payload: {v: 1, ops: [
    ...tasks.map((id, i) => ({op: 'create', entity: 'task', id, fields: {name: id, location: {kind: 'inbox'}, rank: `A${i}`, dueAt: '2026-11-01T10:00', repeat: {series: id, occurrence: 0, method: 'fromCompletion', rule: {freq: 'daily', interval: 1}}}}) as Op),
    ...folders.map(id => ({op: 'create', entity: 'folder', id, fields: {name: id}}) as Op),
    ...tags.map(id => ({op: 'create', entity: 'tag', id, fields: {name: id}}) as Op)]}};
  const all = [base], heads = Array.from({length: devices}, () => ['base']);
  let clock = 1000;
  for (let i = 0; i < rounds; i++) {
    const d = Math.floor(r() * devices);
    // Sometimes a device first syncs with another (merges its head), creating real concurrency elsewhere.
    if (r() < 0.3) { const other = Math.floor(r() * devices); heads[d] = [...new Set([...heads[d], ...heads[other]])]; }
    clock += 1 + Math.floor(r() * 3);
    const t = pick(tasks), kind = r();
    const op: Op = kind < 0.25 ? {op: 'set', entity: 'task', id: t, field: 'name', value: `${t}-${i}`}
      : kind < 0.35 ? {op: 'set', entity: 'task', id: t, field: 'flagged', value: r() < 0.5}
      : kind < 0.5 ? {op: r() < 0.5 ? 'tagAdd' : 'tagRemove', taskId: t, tagId: pick(tags)}
      : kind < 0.6 ? {op: r() < 0.5 ? 'delete' : 'restore', entity: 'task', id: t}
      : kind < 0.75 ? {op: 'set', entity: 'task', id: t, field: 'location', value: r() < 0.5 ? {kind: 'inbox'} : {kind: 'task', id: pick(tasks.filter(x => x !== t))}}
      : {op: 'set', entity: 'task', id: t, field: 'note', value: `n${i}`};
    let ops: Op[] = [op];
    if (kind >= 0.8 && kind < 0.9) {
      const id = pick(folders);
      ops = [{op: 'set', entity: 'folder', id, field: 'parentId', value: r() < 0.3 ? null : pick(folders.filter(x => x !== id))}];
    } else if (kind >= 0.9 && kind < 0.95) {
      const id = pick(tags);
      ops = [{op: 'set', entity: 'tag', id, field: 'parentId', value: r() < 0.3 ? null : pick(tags.filter(x => x !== id))}];
    } else if (kind >= 0.95) {
      // Generate the payload from this device's causal past, as a real offline completion does.
      const known = new Set<string>(), stack = [...heads[d]];
      while (stack.length) { const id = stack.pop()!; if (known.has(id)) continue; known.add(id); stack.push(...all.find(tx => tx.id === id)!.parents); }
      const local = replay(all.filter(tx => known.has(tx.id)));
      const doneAt = `2026-11-${String(2 + i % 20).padStart(2, '0')}T10:00`;
      ops = [{op: 'set', entity: 'task', id: t, field: 'status', value: 'completed'}, {op: 'set', entity: 'task', id: t, field: 'completedAt', value: doneAt}, ...nextOccurrenceOps(local, t, doneAt, doneAt)];
    }
    const tx: StoredTransaction = {seq: all.length + 1, id: `t${i}`, parents: heads[d], hlc: `${clock}.0000.d${d}`, deviceId: `d${d}`, receivedAt: '', payload: {v: 1, ops}};
    all.push(tx); heads[d] = [tx.id];
  }
  return all;
}
// A random topological order (parents first), renumbered as that device's local seq.
function shuffleTopo(log: StoredTransaction[], seed: number): StoredTransaction[] {
  const r = rng(seed), done = new Set<string>(), out: StoredTransaction[] = [];
  const left = [...log];
  while (left.length) {
    const ready = left.filter(tx => tx.parents.every(p => done.has(p)));
    const tx = ready[Math.floor(r() * ready.length)];
    left.splice(left.indexOf(tx), 1); done.add(tx.id); out.push({...tx, seq: out.length + 1});
  }
  return out;
}
const view = (s: State, part: 'fields' | 'tags' | 'deleted') => canonical(Object.fromEntries(Object.entries(s.entities).map(([entity, items]) =>
  [entity, Object.fromEntries(Object.values(items).map(t => [t.id, part === 'fields' ? Object.fromEntries(Object.entries(t.fields).map(([k, v]) => [k, v.value])) : part === 'tags' ? t.tags : t.deleted]))])));
const conflictSet = (s: State) => canonical(s.conflicts.map(c => `${c.entity}:${c.id}:${c.field}`).sort());

const totals = {runs: 0, fields: 0, tags: 0, deleted: 0, conflicts: 0};
afterAll(() => console.log('ORDER-EXPERIMENT', JSON.stringify(totals)));
// Keep the full 200 histories / 1,600 orders, bounded per test without relaxing the timeout.
it.each([0, 1, 2, 3])('replay converges across topological orders (iCloud core regression shard %i)', shard => {
  const diff = {fields: 0, tags: 0, deleted: 0, conflicts: 0}, examples: string[] = [], byField: Record<string, number> = {};
  const histories = 50, orders = 8;
  for (let h = shard * histories; h < (shard + 1) * histories; h++) {
    const log = history(h + 1), ref = replay(log);
    for (let o = 0; o < orders; o++) {
      const ordered = shuffleTopo(log, h * 100 + o + 7), s = replay(ordered);
      const incremental = replay([]); for (const tx of ordered) applyInPlace(incremental, tx);
      expect(canonical(incremental)).toBe(canonical(s));
      for (const part of ['fields', 'tags', 'deleted'] as const) if (view(s, part) !== view(ref, part)) { diff[part]++; if (examples.length < 3) examples.push(`${part} h${h} o${o}`); }
      for (const t of Object.keys(ref.entities.task)) for (const f of Object.keys({...ref.entities.task[t].fields, ...s.entities.task[t].fields})) if (canonical(ref.entities.task[t].fields[f]?.value) !== canonical(s.entities.task[t].fields[f]?.value)) byField[f] = (byField[f] ?? 0) + 1;
      if (conflictSet(s) !== conflictSet(ref)) diff.conflicts++;
    }
  }
  totals.runs += histories * orders;
  for (const part of ['fields', 'tags', 'deleted', 'conflicts'] as const) totals[part] += diff[part];
  console.log('ORDER-SHARD', JSON.stringify({shard, runs: histories * orders, ...diff, byField, examples}));
  expect(diff.fields).toBe(0);
  expect(diff.tags).toBe(0);
  expect(diff.deleted).toBe(0);
});
