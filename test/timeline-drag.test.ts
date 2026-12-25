import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { timelineDragFields, timelineScheduleFields } from '../src/core/timeline';
import type { Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const tx = (ops: Op[]): StoredTransaction => ({seq: 1, id: 't1', parents: [], hlc: '1.0000.test', deviceId: 'test', receivedAt: '', payload: {v: 1, ops}});
const item = (fields: Record<string, unknown>) => replay([tx([{op: 'create', entity: 'task', id: 'a', fields: {name: 'a', location: {kind: 'inbox'}, ...fields}}])]).entities.task.a;
const now = '2026-11-10T09:00';

describe('timelineDragFields', () => {
  it('moves a planned bar: both planned dates shift, times kept, due untouched', () => {
    const a = item({plannedAt: '2026-11-09T09:30', plannedEndAt: '2026-11-11T18:00', dueAt: '2026-11-20T17:00'});
    expect(timelineDragFields(a, now, 'move', 3)).toEqual({plannedAt: '2026-11-12T09:30', plannedEndAt: '2026-11-14T18:00'});
  });
  it('a defer → due bar becomes a planned bar; defer and due stay', () => {
    const a = item({deferAt: '2026-11-09T10:00', dueAt: '2026-11-12T16:00'});
    expect(timelineDragFields(a, now, 'move', -1)).toEqual({plannedAt: '2026-11-08T10:00', plannedEndAt: '2026-11-11T16:00'});
  });
  it('resizes one side only and never past the other', () => {
    const a = item({plannedAt: '2026-11-09T08:00', dueAt: '2026-11-12T17:00'});
    expect(timelineDragFields(a, now, 'end', 2)).toEqual({plannedEndAt: '2026-11-14T17:00'});
    expect(timelineDragFields(a, now, 'start', 10)).toEqual({plannedAt: '2026-11-12T08:00'});
    expect(timelineDragFields(a, now, 'end', -10)).toEqual({plannedEndAt: '2026-11-09T17:00'});
  });
  it('a due-only one-day bar gets planned dates; the flag drag changes due', () => {
    const a = item({dueAt: '2026-11-12T17:00'});
    expect(timelineDragFields(a, now, 'start', -2)).toEqual({plannedAt: '2026-11-10T08:00'});
    expect(timelineDragFields(a, now, 'due', 2)).toEqual({dueAt: '2026-11-14T17:00'});
  });
  it('no change: zero days, milestones, start-only markers, no due for the flag', () => {
    expect(timelineDragFields(item({plannedAt: '2026-11-09T08:00', dueAt: '2026-11-12T17:00'}), now, 'move', 0)).toBeNull();
    expect(timelineDragFields(item({dueAt: '2026-11-12T17:00', milestone: true}), now, 'move', 1)).toBeNull();
    expect(timelineDragFields(item({plannedAt: '2026-11-09T08:00'}), now, 'move', 1)).toBeNull();
    expect(timelineDragFields(item({plannedAt: '2026-11-09T08:00'}), now, 'due', 1)).toBeNull();
    expect(timelineDragFields(item({plannedAt: '2026-11-12T08:00', dueAt: '2026-11-12T17:00'}), now, 'start', 1)).toBeNull();
  });
});

describe('timelineScheduleFields', () => {
  it('schedules an undated action as one planned day, 08:00 to 17:00', () => {
    expect(timelineScheduleFields(item({}), '2026-12-23')).toEqual({plannedAt: '2026-12-23T08:00', plannedEndAt: '2026-12-23T17:00'});
  });
  it('refuses an action with any date of its own, a deleted one, or a bad day', () => {
    for (const fields of [{dueAt: '2026-12-31T17:00'}, {deferAt: '2026-12-01T08:00'}, {plannedAt: '2026-12-02T08:00'}]) expect(timelineScheduleFields(item(fields), '2026-12-23')).toBeNull();
    expect(timelineScheduleFields({...item({}), deleted: true}, '2026-12-23')).toBeNull();
    expect(timelineScheduleFields(item({}), '12/23')).toBeNull();
  });
});
