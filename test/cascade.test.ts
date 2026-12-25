import { describe, expect, it } from 'vitest';
import { applyInPlace, replay } from '../src/core/state';
import { deleteOps, opCounts, restoreOps } from '../src/core/cascade';
import type { Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const tx = (seq: number, id: string, ops: Op[]): StoredTransaction => ({seq, id, parents: seq === 1 ? [] : [seq === 2 ? 'base' : 'delete'], hlc: `${seq}.0000.test`, deviceId: 'test', receivedAt: '', payload: {v: 1, ops}});
const create = (entity: 'task'|'folder'|'project'|'tag', id: string, fields: Record<string, unknown>): Op => ({op: 'create', entity, id, fields: {name: id, ...fields}});

describe('cascade', () => {
  it('deletes nested folders, projects, and every level of tasks in one set of ops', () => {
    const s = replay([tx(1, 'base', [create('folder','f',{}), create('folder','f2',{parentId:'f'}), create('project','p',{folderId:'f2'}), create('task','a',{location:{kind:'project',id:'p'}}), create('task','b',{location:{kind:'task',id:'a'}}), create('task','c',{location:{kind:'task',id:'b'}}), create('task','other',{location:{kind:'inbox'}})])]);
    const ops = deleteOps(s,'folder','f');
    expect(opCounts(ops)).toEqual({folder:2,project:1,tag:0,task:3,perspective:0});
    expect(ops.some(op => 'id' in op && op.id === 'other')).toBe(false);
    applyInPlace(s, tx(2,'delete',ops));
    expect(deleteOps(s,'folder','f')).toEqual([]);
    expect(restoreOps(s,'folder','f')).toHaveLength(6);
    applyInPlace(s, tx(3,'restore',restoreOps(s,'folder','f')));
    expect(['f','f2'].every(id => !s.entities.folder[id].deleted)).toBe(true);
    expect(['a','b','c'].every(id => !s.entities.task[id].deleted)).toBe(true);
  });

  it('restores a deletion batch and deleted ancestors from earlier transactions', () => {
    const s = replay([tx(1,'base',[create('folder','f',{}),create('project','p',{folderId:'f'}),create('task','a',{location:{kind:'project',id:'p'}}),create('task','b',{location:{kind:'task',id:'a'}})])]);
    applyInPlace(s,tx(2,'delete',[{op:'delete',entity:'folder',id:'f'}]));
    applyInPlace(s,tx(3,'restore',[{op:'delete',entity:'project',id:'p'},{op:'delete',entity:'task',id:'a'},{op:'delete',entity:'task',id:'b'}]));
    expect(restoreOps(s,'task','b')).toEqual(expect.arrayContaining([{op:'restore',entity:'folder',id:'f'},{op:'restore',entity:'project',id:'p'},{op:'restore',entity:'task',id:'a'},{op:'restore',entity:'task',id:'b'}]));
  });

  it('deletes descendant tags without deleting tasks or writing already deleted tags', () => {
    const s = replay([tx(1,'base',[create('tag','t',{}),create('tag','child',{parentId:'t'}),create('task','a',{location:{kind:'inbox'}})])]);
    applyInPlace(s,tx(2,'delete',[{op:'delete',entity:'tag',id:'child'}]));
    expect(deleteOps(s,'tag','t')).toEqual([{op:'delete',entity:'tag',id:'t'}]);
    expect(s.entities.task.a.deleted).toBe(false);
  });
});
