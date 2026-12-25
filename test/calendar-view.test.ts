import {describe,it,expect} from 'vitest';
import type {Item} from '../src/core/types';
import {calendarView as rows,calendarViewDays as counts,calendarViewNewDueAt as due,calendarViewLoad} from '../src/core/calendar-view';
import {calendarViewContext,calendarView as webCalendarView} from '../src/web/view-logic';
const calendarView=(items:Item[],now:Date,filter='')=>rows(items,calendarViewContext(now),filter);
const calendarViewDays=(items:Item[],now:Date)=>counts(items,calendarViewContext(now));
const calendarViewNewDueAt=(view:string,now:Date)=>due(view.slice(9),calendarViewContext(now));
const task=(id:string,fields:Record<string,unknown>,deleted=false):Item=>({id,deleted,tags:[],fields:Object.fromEntries(Object.entries(fields).map(([key,value])=>[key,{value,hlc:'0',txId:'x',seq:1}]))});
describe('core calendarView',()=>{
 it('preserves web locale ordering and stable ties after portable core sorting',()=>{
   const items=[task('nfd',{name:'e\u0301',dueAt:'2026-10-30T17:00'}),task('nfc',{name:'é',dueAt:'2026-10-30T17:00'}),task('a',{name:'a',dueAt:'2026-10-30T17:00'})];
   expect(webCalendarView(items,new Date(2026,9,30)).map(r=>r.item.id)).toEqual(['a','nfd','nfc']);
 });
 it('groups due and planned dates and hides deferred tasks',()=>{
  const today=new Date(2026,9,18,12);const rows=calendarView([
   task('overdue',{dueAt:'2026-10-17T09:00'}),task('today',{plannedAt:'2026-10-18T10:00'}),task('tomorrow',{dueAt:'2026-10-19T09:00'}),task('deferred',{dueAt:'2026-10-18T09:00',deferAt:'2026-10-20T09:00'}),task('later',{dueAt:'2026-11-20T09:00'})],today);
  expect(rows.map(x=>[x.item.id,x.group,x.planned])).toEqual([['overdue','overdue',false],['today','today',true],['tomorrow','tomorrow',false],['later','2026-11',false]]);
 });
 it('groups beyond the week by month, then by year after twelve months',()=>{
  const today=new Date(2026,9,19,12);const rows=calendarView([task('week',{dueAt:'2026-10-25T09:00'}),task('oct',{dueAt:'2026-10-26T17:00'}),task('sep',{dueAt:'2027-09-30T09:00'}),task('next',{dueAt:'2027-10-01T09:00'}),task('far',{dueAt:'2029-01-05T09:00'})],today);
  expect(rows.map(x=>[x.item.id,x.group])).toEqual([['week','2026-10-25'],['oct','2026-10'],['sep','2027-09'],['next','2027'],['far','2029']]);
 });
 it('carries a past planned date to today instead of overdue, but keeps past due dates overdue',()=>{
  const today=new Date(2026,9,20,12);const rows=calendarView([task('plan',{plannedAt:'2026-10-18T09:00'}),task('late',{dueAt:'2026-10-18T09:00'}),task('both',{plannedAt:'2026-10-17T09:00',dueAt:'2026-10-25T09:00'})],today);
  expect(rows.map(x=>[x.item.id,x.group,x.carried]).sort()).toEqual([['both','2026-10-25',undefined],['late','overdue',undefined],['plan','today','2026-10-18']]);
 });
describe('calendarView date filters and counts',()=>{
 const now=new Date(2026,9,30,0,15);
 const items=[task('late',{dueAt:'2026-10-28T09:00'}),task('carry',{plannedAt:'2026-10-28T10:00'}),task('today',{dueAt:'2026-10-30T17:00'}),task('tomorrow',{plannedAt:'2026-10-31T09:00'}),task('month',{dueAt:'2026-11-01T09:00'}),task('six',{dueAt:'2026-11-05T09:00'}),task('seven',{dueAt:'2026-11-06T09:00'}),task('defer',{dueAt:'2026-10-30T09:00',deferAt:'2026-10-31T00:00'}),task('closed',{dueAt:'2026-10-30T09:00',status:'completed'}),task('deleted',{dueAt:'2026-10-30T09:00'},true),task('held',{plannedAt:'2026-10-30T09:00',status:'onHold'}),task('dueWins',{plannedAt:'2026-10-30T09:00',dueAt:'2026-11-06T09:00'})];
 it('counts the same effective dates as the list across month boundaries',()=>{
  const counts=calendarViewDays(items,now);
  expect(counts.past).toBe(1);expect(counts.future).toBe(2);
  expect(counts.days['2026-10-28']).toEqual({total:1,due:1,planned:0});
  expect(counts.days['2026-10-30']).toEqual({total:2,due:1,planned:1});
  expect(counts.days['2026-10-31']).toEqual({total:1,due:0,planned:1});
  expect(counts.days['2026-11-06']).toEqual({total:2,due:2,planned:0});
  for(const [day,count] of Object.entries(counts.days))expect(calendarView(items,now,day)).toHaveLength(count.total);
  expect(calendarView(items,now).filter(row=>row.group==='today')).toHaveLength(counts.days['2026-10-30'].total);
 });
 it('filters overdue on original dates and carried plans on today, with day seven in future',()=>{
  const ids=(filter:string)=>calendarView(items,now,filter).map(row=>row.item.id);
  expect(ids('past')).toEqual(['late']);expect(ids('2026-10-28')).toEqual(['late']);
  expect(ids('2026-10-30')).toEqual(['carry','today']);
  expect(ids('2026-11-05')).toEqual(['six']);expect(ids('future')).toEqual(['seven','dueWins']);
  expect(ids('2026-12-01')).toEqual([]);
 });
});
describe('calendarView creation defaults and fixed quantity scale',()=>{
 const now=new Date(2026,11,29,23,50);
 it('uses the selected floating date and the shared default due time',()=>{
  expect(calendarViewNewDueAt('calendar:2027-01-03',now)).toBe('2027-01-03T17:00');
  expect(calendarViewNewDueAt('calendar:2026-12-01',now)).toBe('2026-12-01T17:00');
  expect(calendarViewNewDueAt('calendar:2026-12-29',now)).toBe('2026-12-29T17:00');
 });
 it('defaults all and past to today, and future to day eight across the year',()=>{
  expect(calendarViewNewDueAt('calendar',now)).toBe('2026-12-29T17:00');
  expect(calendarViewNewDueAt('calendar:past',now)).toBe('2026-12-29T17:00');
  expect(calendarViewNewDueAt('calendar:future',now)).toBe('2027-01-05T17:00');
  const future=task('new',{dueAt:calendarViewNewDueAt('calendar:future',now)});
  expect(calendarView([future],now,'future')).toHaveLength(1);
 });
 it('uses four load levels',()=>expect([0,1,2,3,4,26,100].map(calendarViewLoad)).toEqual([0,1,2,2,3,3,3]));
});
});
