import { describe, expect, it } from 'vitest';
import { draftDaysTo, draftEnd, draftEstimate } from '../src/core/draft-schedule';

// Dragging the end of a draft bar (docs/timeline.md, 拖虛線右端改天數). 2026-11-16 is a Monday.
describe('draft length from a dragged end', () => {
  it('counts working days from the start and skips weekends', () => {
    expect(draftDaysTo('2026-11-16', '2026-11-16')).toBe(1);
    expect(draftDaysTo('2026-11-16', '2026-11-20')).toBe(5);
    expect(draftDaysTo('2026-11-16', '2026-11-22')).toBe(5); // dropped on Sunday
    expect(draftDaysTo('2026-11-16', '2026-11-23')).toBe(6);
    expect(draftDaysTo('2026-11-16', '2026-11-10')).toBe(1); // before the start: at least 1
  });
  it('ends on the n-th working day and stores 480 minutes a day', () => {
    expect(draftEnd('2026-11-16', 1)).toBe('2026-11-16');
    expect(draftEnd('2026-11-19', 3)).toBe('2026-11-23');
    expect(draftEnd('2026-11-16', 0)).toBe('2026-11-16');
    expect(draftEstimate(5)).toBe(2400);
    expect(draftEstimate(0)).toBe(480);
  });
});
