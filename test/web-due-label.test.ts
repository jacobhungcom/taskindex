import { describe,expect,it } from 'vitest';
import { dueLabel } from '../src/web/due-label';
const now='2026-10-20T10:00';
describe('task row due labels',()=>{
 it('counts overdue days and keeps the short date',()=>{
  expect(dueLabel('2026-10-18T19:46',now,'zh-TW')).toEqual({tone:'overdue',text:'逾期 2 天 · 10/18'});
  expect(dueLabel('2026-10-19T17:00',now,'en')).toEqual({tone:'overdue',text:'Overdue 1 day · Oct 19'});
  expect(dueLabel('2026-10-20T09:00',now,'zh-TW')).toEqual({tone:'overdue',text:'逾期 · 今天 09:00'});
 });
 it('marks today and tomorrow as due soon, hiding all-day times',()=>{
  expect(dueLabel('2026-10-20T19:46',now,'zh-TW')).toEqual({tone:'soon',text:'今天 19:46'});
  expect(dueLabel('2026-10-21T23:59',now,'zh-TW')).toEqual({tone:'soon',text:'明天'});
  expect(dueLabel('2026-10-21T17:00',now,'en')).toEqual({tone:'soon',text:'Tomorrow 5 PM'});
  expect(dueLabel('2026-10-20T19:46',now,'en').text).toBe('Today 7:46 PM');
 });
 it('uses weekday within a week, then a compact date, adding the year only when it differs',()=>{
  expect(dueLabel('2026-10-23T23:59',now,'zh-TW')).toEqual({tone:'later',text:'週五'});
  expect(dueLabel('2026-11-01T17:00',now,'zh-TW')).toEqual({tone:'later',text:'11/1'});
  expect(dueLabel('2027-01-05T09:00',now,'en')).toEqual({tone:'later',text:'Jan 5, 2027'});
 });
});
