import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { duplicateTaskOps, duplicateTooLarge } from '../src/core/duplicate';
import { taskToProjectOps } from '../src/core/convert';
import type { Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

// Test data goes in chunks of 400 ops: a transaction over 500 ops is itself invalid and would be skipped.
const txs = (ops: Op[]): StoredTransaction[] => Array.from({length: Math.ceil(ops.length / 400)}, (_, i) => ({seq: i + 1, id: `t${i}`, parents: i ? [`t${i - 1}`] : [], hlc: `${i + 1}.0000.test`, deviceId: 'test', receivedAt: '', payload: {v: 1, ops: ops.slice(i * 400, i * 400 + 400)}}));
const tree = (kids: number, tagged = false) => {
  const ops: Op[] = [{op: 'create', entity: 'project', id: 'p', fields: {name: 'p', kind: 'parallel'}}, {op: 'create', entity: 'tag', id: 'g', fields: {name: 'g', status: 'active'}},
    {op: 'create', entity: 'task', id: 'r', fields: {name: 'r', location: {kind: 'project', id: 'p'}, rank: 'A'}}];
  for (let i = 0; i < kids; i++) { ops.push({op: 'create', entity: 'task', id: `k${i}`, fields: {name: `k${i}`, location: {kind: 'task', id: 'r'}, rank: `K${String(i).padStart(4, '0')}`}}); if (tagged) ops.push({op: 'tagAdd', taskId: `k${i}`, tagId: 'g'}); }
  return replay(txs(ops));
};
let n = 0; const id = () => `n${n++}`;
// One transaction holds at most 500 ops: a copy or a conversion past that is refused, never written in half.
describe('write size limits', () => {
  it('duplicate: a small tree is fine; 250 tagged subtasks (over 500 ops) and over 500 tasks are refused', () => {
    expect(duplicateTaskOps(tree(10), 'r', 3, 'r2', id)).not.toBeNull();
    expect(duplicateTaskOps(tree(250, true), 'r', 3, 'r2', id)).toBeNull();
    const big = tree(520); expect(duplicateTooLarge(big, 'r')).toBe(true); expect(duplicateTaskOps(big, 'r', 3, 'r2', id)).toBeNull();
  });
  it('convert: 499 direct subtasks (501 ops) are refused', () => {
    expect(taskToProjectOps(tree(10), 'r', 'np', null)).not.toBeNull();
    expect(taskToProjectOps(tree(499), 'r', 'np', null)).toBeNull();
  });
});
