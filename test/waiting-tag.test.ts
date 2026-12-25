import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { isWaitingTask } from '../src/core/tags';
import type { Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const tx = (ops: Op[]): StoredTransaction => ({seq: 1, id: 't1', parents: [], hlc: '1.0000.test', deviceId: 'test', receivedAt: '', payload: {v: 1, ops}});
const tag = (id: string, name: string, parentId: string | null = null): Op => ({op: 'create', entity: 'tag', id, fields: {name, status: 'active', parentId}});
const task = (id: string): Op => ({op: 'create', entity: 'task', id, fields: {name: id, location: {kind: 'inbox'}}});

describe('isWaitingTask', () => {
  it('matches a Waiting/等待 tag by name, or any tag under one', () => {
    const s = replay([tx([tag('w', ' Waiting '), tag('vendor', 'Acme', 'w'), tag('zh', '等待中'), tag('other', 'Home'),
      task('a'), task('b'), task('c'), task('d'),
      {op: 'tagAdd', taskId: 'a', tagId: 'w'}, {op: 'tagAdd', taskId: 'b', tagId: 'vendor'}, {op: 'tagAdd', taskId: 'c', tagId: 'zh'}, {op: 'tagAdd', taskId: 'd', tagId: 'other'}])]);
    expect(['a', 'b', 'c', 'd'].map(id => isWaitingTask(s, s.entities.task[id]))).toEqual([true, true, true, false]);
  });
});
