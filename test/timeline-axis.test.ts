import { describe, expect, it } from 'vitest';
import { timelineAxis } from '../src/core/timeline';

describe('timelineAxis (iPhone date header)', () => {
  it('a long window gets a month row and Mondays', () => {
    const axis = timelineAxis('2026-12-18', '2027-03-03', 'zh-TW');
    expect(axis.months).toEqual([{offset: 0, days: 14, label: '12月'}, {offset: 14, days: 31, label: '2027 1月'}, {offset: 45, days: 28, label: '2月'}, {offset: 73, days: 3, label: '3月'}]);
    expect(axis.ticks.map(t => t.label)).toEqual(['21', '28', '4', '11', '18', '25', '1', '8', '15', '22', '1']);
    expect(axis.ticks[0].offset).toBe(3);
    expect(axis.ticks.every((t, i, all) => i === 0 || t.offset - all[i - 1].offset === 7)).toBe(true);
  });
  it('English month names, the year on January', () => {
    expect(timelineAxis('2026-12-18', '2027-03-03', 'en').months.map(m => m.label)).toEqual(['Dec', 'Jan 2027', 'Feb', 'Mar']);
  });
  it('a quarter skips every other Monday so the labels fit', () => {
    const axis = timelineAxis('2026-10-01', '2026-12-31', 'zh-TW');
    expect(axis.months.map(m => m.label)).toEqual(['10月', '11月', '12月']);
    expect(axis.ticks.length).toBeLessThanOrEqual(12);
    expect(axis.ticks.every((t, i, all) => i === 0 || t.offset - all[i - 1].offset === 14)).toBe(true);
  });
  it('a calendar month: one month name, its Mondays', () => {
    const axis = timelineAxis('2026-11-01', '2026-11-30', 'zh-TW');
    expect(axis.months).toEqual([{offset: 0, days: 30, label: '11月'}]);
    expect(axis.ticks.map(t => t.label)).toEqual(['2', '9', '16', '23', '30']);
  });
  it('up to 14 days keeps the M/D labels and has no month row', () => {
    expect(timelineAxis('2026-11-09', '2026-11-15', 'zh-TW')).toEqual({ticks: [9, 10, 11, 12, 13, 14, 15].map((d, offset) => ({offset, label: `11/${d}`})), months: []});
    expect(timelineAxis('2026-11-11', '2026-11-11', 'zh-TW')).toEqual({ticks: [{offset: 0, label: '11/11'}], months: []});
    const eleven = timelineAxis('2026-11-25', '2026-12-05', 'zh-TW');
    expect(eleven.months).toEqual([]);
    expect(eleven.ticks.map(t => t.label)).toEqual(['11/25', '11/27', '11/29', '12/1', '12/3', '12/5']);
  });
});
