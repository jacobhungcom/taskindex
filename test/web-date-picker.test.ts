import { describe,expect,it } from 'vitest';
import { monthDays,noteUrls,parseDateInput,pickerTime,shiftMonth } from '../src/web/date-picker';

describe('date picker calendar and manual entry',()=>{
 it('builds a complete six-week calendar with adjacent-month dates',()=>{
  const days=monthDays('2028-02');
  expect(days).toHaveLength(42);
  expect(days[0]).toEqual({day:'2028-01-30',outside:true});
  expect(days.find(d=>d.day==='2028-02-29')?.outside).toBe(false);
  expect(new Set(days.map(d=>d.day)).size).toBe(42);
 });
 it('moves months across a year boundary',()=>{
  expect(shiftMonth('2026-12',1)).toBe('2027-01');
  expect(shiftMonth('2027-01',-1)).toBe('2026-12');
 });
 it('accepts local formats without UTC conversion',()=>{
  expect(parseDateInput('2028/02/29 09:45')).toBe('2028-02-29T09:45');
  expect(parseDateInput('2028-02-29T09:45')).toBe('2028-02-29T09:45');
  expect(parseDateInput('')).toBe(null);
  // A day alone takes the field's default time; without a default it is still incomplete.
  expect(parseDateInput('2026-10-23','17:00')).toBe('2026-10-23T17:00');
  expect(parseDateInput('2026/10/23')).toBeUndefined();
 });
 it('accepts compact and partial typing',()=>{
  const now=new Date(2026,9,20,12);
  expect(parseDateInput('20261020 0800',undefined,now)).toBe('2026-10-20T08:00');
  expect(parseDateInput('20261020','17:00',now)).toBe('2026-10-20T17:00');
  expect(parseDateInput('2026/10/5 8:30',undefined,now)).toBe('2026-10-05T08:30');
  expect(parseDateInput('2026.10.20 9',undefined,now)).toBe('2026-10-20T09:00');
  expect(parseDateInput('10/20 17',undefined,now)).toBe('2026-10-20T17:00');
  expect(parseDateInput('1020 0800',undefined,now)).toBe('2026-10-20T08:00');
  expect(parseDateInput('  1231   2359 ',undefined,now)).toBe('2026-12-31T23:59');
  expect(parseDateInput('1020','08:00',now)).toBe('2026-10-20T08:00');
  for(const input of ['20261320 0800','20261020 2500','20261020 0860','1020 08:0','20261020 08 00','202610200800'])expect(parseDateInput(input,undefined,now)).toBeUndefined();
 });
 it('rejects impossible dates, invalid times and timezone-bearing input',()=>{
  for(const input of ['2027-02-29 09:00','2028-02-30 09:00','2026-13-01 09:00','2026-10-20 24:00','2026-10-20 09:60','2026-10-20T09:00Z'])expect(parseDateInput(input)).toBeUndefined();
 });
 it('clamps calendar time typing to a valid HH:mm',()=>{
  expect(pickerTime('123','5')).toBe('23:05');
  expect(pickerTime('','')).toBe('00:00');
  expect(pickerTime('-3','75')).toBe('00:59');
  expect(pickerTime('9','30')).toBe('09:30');
 });
 it('extracts note links without trailing punctuation',()=>{
  expect(noteUrls('參考 https://example.com/a，明天再看')).toEqual(['https://example.com/a']);
  expect(noteUrls('(see https://x.com/a).')).toEqual(['https://x.com/a']);
  expect(noteUrls('https://en.wikipedia.org/wiki/Foo_(bar) 和 things:///show?id=abc。')).toEqual(['https://en.wikipedia.org/wiki/Foo_(bar)','things:///show?id=abc']);
  expect(noteUrls('https://a.com/x https://a.com/x')).toEqual(['https://a.com/x']);
 });
});
