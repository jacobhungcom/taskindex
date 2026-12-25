import { describe,expect,it } from 'vitest';
import { shortcutDate } from '../src/web/date-shortcuts';

describe('inspector date shortcuts',()=>{
 const now='2026-10-19T18:12';
 it('starts empty dates from today and the field default time',()=>{
  expect(shortcutDate('','today',now,'23:59')).toBe('2026-10-19T23:59');
  expect(shortcutDate('','day',now,'00:00')).toBe('2026-10-20T00:00');
 });
 it('moves calendar days while keeping the chosen clock time',()=>{
  expect(shortcutDate('2026-12-31T09:30','day',now,'00:00')).toBe('2027-01-01T09:30');
  expect(shortcutDate('2026-03-07T09:30','week',now,'00:00')).toBe('2026-03-14T09:30');
  expect(shortcutDate('2027-01-01T09:30','today',now,'00:00')).toBe('2026-10-19T09:30');
 });
 it('clamps month end in ordinary and leap years',()=>{
  expect(shortcutDate('2027-01-31T17:45','month',now,'00:00')).toBe('2027-02-28T17:45');
  expect(shortcutDate('2028-01-31T17:45','month',now,'00:00')).toBe('2028-02-29T17:45');
 });
});
