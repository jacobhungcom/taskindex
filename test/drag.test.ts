import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { moveOps } from '../src/web/drag';
import type { StoredTransaction } from '../src/protocol';

describe('drag move targets', () => {
  it('does not move a project when dropped on a tag or task row', () => {
    const tx: StoredTransaction = {
      seq: 1, id: 'seed', parents: [], hlc: '1.0000.dev', deviceId: 'dev', receivedAt: '',
      payload: { v: 1, ops: [
        { op: 'create', entity: 'folder', id: 'folder', fields: { name: 'Folder' } },
        { op: 'create', entity: 'project', id: 'project', fields: { name: 'Project', folderId: 'folder' } },
        { op: 'create', entity: 'tag', id: 'tag', fields: { name: 'Tag' } },
        { op: 'create', entity: 'task', id: 'task', fields: { name: 'Task', location: { kind: 'inbox' } } },
      ] },
    };
    const state = replay([tx]);
    expect(moveOps(state, { entity: 'project', ids: ['project'] }, { entity: 'tag', id: 'tag', edge: 'center' })).toBeNull();
    expect(moveOps(state, { entity: 'project', ids: ['project'] }, { entity: 'task', id: 'task', edge: 'center' })).toBeNull();
    expect(state.entities.project.project.fields.folderId.value).toBe('folder');
  });
});
