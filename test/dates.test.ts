import { describe, expect, it } from 'vitest';
import { calendarDate, DEFAULT_TIMES, parseDateInput, shortcutDate } from '../src/core/dates';

describe('shared floating date logic',()=>{
 it('parses shorthand with the caller year and field default',()=>{
  expect(parseDateInput('1030 17',DEFAULT_TIMES.dueAt,2026)).toBe('2026-10-30T17:00');
  expect(parseDateInput('2/29',DEFAULT_TIMES.deferAt,2028)).toBe('2028-02-29T08:00');
  expect(parseDateInput('2/29',DEFAULT_TIMES.deferAt,2027)).toBeUndefined();
  expect(parseDateInput('1030 25',DEFAULT_TIMES.dueAt,2026)).toBeUndefined();
 });
 it('keeps the time through calendar selection, year boundaries and month ends',()=>{
  expect(calendarDate('2027-01-01','2026-12-31T09:42','17:00')).toBe('2027-01-01T09:42');
  expect(calendarDate('2027-01-01','','17:00')).toBe('2027-01-01T17:00');
  expect(shortcutDate('2026-12-31T09:42','day','2026-10-29','17:00')).toBe('2027-01-01T09:42');
  expect(shortcutDate('2028-01-31T09:42','month','2026-10-29','17:00')).toBe('2028-02-29T09:42');
 });
});
