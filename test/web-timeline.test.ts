import { hashFor, parseHash } from '../src/web/view-logic';
import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import type { Item } from '../src/core/types';
import { timelineUnscheduledGroups, offscreenSide, dayDistance, dayWidth, dayX, eventGeometry, calendarChunks, rangeChunks, shiftDay, taskDates, timelineGroups, timelineRows, timelineRange, virtualRange, periodLabel, timelineTick, timelineOffsetForDay } from '../src/web/timeline';
const item=(id:string,values:Record<string,unknown>={}):Item=>({id,deleted:false,tags:[],fields:Object.fromEntries(Object.entries(values).map(([key,value])=>[key,{value,hlc:'1.0000.test',txId:'tx',seq:1}]))});
describe('timeline civil-date layout',()=>{
 it('uses calendar days across month, leap year and DST boundaries at every zoom',()=>{
  expect(shiftDay('2024-02-28',2)).toBe('2024-03-01');expect(dayDistance('2026-03-07','2026-03-10')).toBe(3);
  for(const z of ['day','week','month','quarter'] as const)expect(dayX('2026-11-02','2026-10-31',z)).toBe(2*dayWidth(z));
 });
 it('distinguishes bars, hollow starts, due diamonds, unscheduled and completed overdue',()=>{
  const now='2026-10-21T12:00';expect(taskDates(item('a',{deferAt:'2026-10-20T09:00',plannedAt:'2026-10-19T09:00',dueAt:'2026-10-22T17:00'}),now)).toMatchObject({start:'2026-10-19',deferDay:'2026-10-20',planned:false,kind:'bar',overdue:false}); // planned start wins (docs/terms.md)
  expect(taskDates(item('b',{plannedAt:'2026-10-19T09:00',dueAt:'2026-10-20T17:00'}),now)).toMatchObject({planned:true,kind:'bar',overdue:true});
  expect(taskDates(item('c',{deferAt:'2026-10-22T09:00'}),now).kind).toBe('start');expect(taskDates(item('d',{dueAt:'2026-10-20T09:00'}),now).kind).toBe('due');expect(taskDates(item('e'),now).kind).toBe('unscheduled');
  expect(taskDates(item('f',{dueAt:'2026-10-20T09:00',completedAt:'2026-10-20T10:00'}),now).overdue).toBe(false);
 });
 it('bar = planned start → planned end; due stays the deadline; milestone is one day',()=>{
  const now='2026-10-21T12:00';
  expect(taskDates(item('a',{deferAt:'2026-10-20T09:00',plannedAt:'2026-10-22T09:00',plannedEndAt:'2026-10-24T17:00',dueAt:'2026-10-27T17:00'}),now)).toMatchObject({start:'2026-10-22',end:'2026-10-24',deferDay:'2026-10-20',dueDay:'2026-10-27',kind:'bar',overdue:false});
  // Planned end passed but due not: not overdue.
  expect(taskDates(item('b',{plannedAt:'2026-10-18T09:00',plannedEndAt:'2026-10-19T17:00',dueAt:'2026-10-25T17:00'}),now).overdue).toBe(false);
  // Planned end before start is clamped.
  expect(taskDates(item('c',{plannedAt:'2026-10-22T09:00',plannedEndAt:'2026-10-20T17:00'}),now)).toMatchObject({start:'2026-10-22',end:'2026-10-22'});
  expect(taskDates(item('m',{milestone:true,plannedAt:'2026-10-20T09:00',dueAt:'2026-10-30T17:00'}),now)).toMatchObject({kind:'milestone',start:'2026-10-30',end:'2026-10-30',milestone:true});
  expect(taskDates(item('n',{milestone:true}),now).kind).toBe('unscheduled');
 });
 it('includes the default window and all task dates with padding; chunks never exceed 62 days',()=>{
  const r=timelineRange([item('a',{dueAt:'2027-03-01T10:00'}),item('b',{deferAt:'2026-01-01T09:00'})],'2026-10-21');expect(r).toEqual({from:'2025-12-25',to:'2027-03-08'});
  const chunks=rangeChunks(r.from,r.to);expect(chunks[0].from).toBe(r.from);expect(chunks.at(-1)!.to).toBe(r.to);chunks.forEach((c,i)=>{expect(dayDistance(c.from,c.to)).toBeLessThan(62);if(i)expect(c.from).toBe(shiftDay(chunks[i-1].to,1));});
 });
 it('fetches calendar events only from today on',()=>{
  expect(calendarChunks('2026-10-14','2026-12-16','2026-10-21')).toEqual([{from:'2026-10-21',to:'2026-12-16'}]);
  expect(calendarChunks('2026-10-25','2026-11-01','2026-10-21')[0].from).toBe('2026-10-25');
  expect(calendarChunks('2026-09-01','2026-10-20','2026-10-21')).toEqual([]);
 });
 it('groups descendants under full project paths, preserving input order and inbox',()=>{
  const s=replay([]);s.entities.folder.f=item('f',{name:'Folder'});s.entities.project.p=item('p',{folderId:'f'});s.entities.task.a=item('a',{location:{kind:'project',id:'p'}});s.entities.task.b=item('b',{location:{kind:'task',id:'a'}});s.entities.task.c=item('c',{location:{kind:'inbox'}});
  const groups=timelineGroups(s,[s.entities.task.b,s.entities.task.c,s.entities.task.a]);expect(groups.map(g=>[g.id,g.tasks.map(t=>t.id)])).toEqual([['p',['b','a']],['inbox',['c']]]);expect(groups[0].path.map(x=>x.id)).toEqual(['f']);
 });
 it('places exclusive all-day ends, timed and cross-midnight events into complete cells and clips range',()=>{
  const e={calendarId:'c',title:'Event',start:'2026-10-20',end:'2026-10-23',allDay:true};expect(eventGeometry(e,'2026-10-19','2026-11-01','week')).toEqual({left:30,width:90});
  expect(eventGeometry({...e,start:'2026-10-20T23:00',end:'2026-10-21T01:00',allDay:false},'2026-10-19','2026-11-01','week')).toEqual({left:30,width:60});
  expect(eventGeometry({...e,start:'2026-10-20T09:00',end:'2026-10-20T10:00',allDay:false},'2026-10-19','2026-11-01','month')!.width).toBe(8);
  expect(eventGeometry(e,'2026-10-21','2026-10-21','day')).toEqual({left:0,width:48});expect(eventGeometry(e,'2026-10-23','2026-10-30','week')).toBeNull();
  expect(eventGeometry({...e,start:'2026-10-20T00:00',end:'2026-10-20T00:00',allDay:false},'2026-10-20','2026-10-21','week')).toEqual({left:0,width:30});
 });
});

describe('fixed timeline entry',()=>{
 it('round trips bare, scoped and selected-task links, retaining encoded ids',()=>{
  expect(parseHash('#/timeline')).toEqual({view:'timeline',selected:null});
  for(const kind of ['folder','project','tag'] as const){const scope={kind,id:'folder / 1'};expect(parseHash(hashFor('timeline','task / 2',scope))).toEqual({view:'timeline',selected:'task / 2',scope});}
  expect(parseHash('#/timeline/task/t1')).toEqual({view:'timeline',selected:'t1'});
  expect(parseHash('#/timeline/invalid')).toEqual({view:'inbox',selected:null});
 });
 it('uses remaining outline query and scope, includes deferred and undated active work, excludes held and finished work',()=>{
  const s=replay([]);s.entities.folder.f=item('f');s.entities.project.p=item('p',{folderId:'f',kind:'parallel'});s.entities.project.q=item('q',{status:'completed'});
  for(const [id,fields] of Object.entries({a:{location:{kind:'project',id:'p'}},child:{location:{kind:'task',id:'a'},deferAt:'2027-01-01T09:00'},done:{location:{kind:'project',id:'p'},status:'completed'},held:{location:{kind:'project',id:'p'},status:'onHold'},closed:{location:{kind:'project',id:'q'}},inbox:{location:{kind:'inbox'}}}))s.entities.task[id]=item(id,fields);
  expect(timelineRows(s,'2026-10-21T12:00').map(r=>r.item.id).sort()).toEqual(['a','child','inbox']);
  expect(timelineRows(s,'2026-10-21T12:00',{kind:'folder',id:'f'}).map(r=>[r.item.id,r.depth])).toEqual([['a',0],['child',1]]);
 });
});

it('indicates only dates wholly outside the horizontal viewport',()=>{expect(offscreenSide(20,40,50,200)).toBe('before');expect(offscreenSide(260,290,50,200)).toBe('after');expect(offscreenSide(20,60,50,200)).toBeNull();expect(offscreenSide(240,290,50,200)).toBeNull();});

describe('unscheduled leaf outline',()=>{
 it('groups only undated leaves by project, keeps order, and counts live children outside the supplied rows',()=>{
  const s=replay([]);s.entities.folder.f=item('f',{name:'Folder'});s.entities.project.p=item('p',{folderId:'f'});s.entities.project.q=item('q');
  const fields:Record<string,Record<string,unknown>>={
   parent:{location:{kind:'project',id:'p'}},nested:{location:{kind:'task',id:'parent'}},leaf:{location:{kind:'task',id:'nested'}},
   dated:{location:{kind:'task',id:'parent'},dueAt:'2026-10-22T17:00'},other:{location:{kind:'project',id:'q'}},inbox:{location:{kind:'inbox'}},
   finishedParent:{location:{kind:'project',id:'p'}},finishedChild:{location:{kind:'task',id:'finishedParent'},status:'completed'},
   formerParent:{location:{kind:'project',id:'p'}},removed:{location:{kind:'task',id:'formerParent'}},
  };
  for(const [id,values] of Object.entries(fields))s.entities.task[id]=item(id,values);s.entities.task.removed.deleted=true;
  const tasks=['parent','nested','leaf','dated','other','inbox','finishedParent','formerParent'].map(id=>s.entities.task[id]);
  const groups=timelineUnscheduledGroups(s,tasks,'2026-10-21T12:00');
  expect(groups.map(g=>[g.id,g.tasks.map(t=>t.id)])).toEqual([['p',['leaf','formerParent']],['q',['other']],['inbox',['inbox']]]);
  expect(groups[0].path.map(f=>f.id)).toEqual(['f']);
 });
 it('uses the scoped task set without reintroducing other projects or parents',()=>{
  const s=replay([]);s.entities.folder.f=item('f');s.entities.project.p=item('p',{folderId:'f',kind:'parallel'});s.entities.project.q=item('q',{kind:'parallel'});
  for(const [id,values] of Object.entries({parent:{location:{kind:'project',id:'p'}},leaf:{location:{kind:'task',id:'parent'}},other:{location:{kind:'project',id:'q'}}}))s.entities.task[id]=item(id,values);
  for(const scope of [{kind:'folder' as const,id:'f'},{kind:'project' as const,id:'p'}]){
   const rows=timelineRows(s,'2026-10-21T12:00',scope);
   expect(timelineUnscheduledGroups(s,rows.map(r=>r.item),'2026-10-21T12:00').map(g=>[g.id,g.tasks.map(t=>t.id)])).toEqual([['p',['leaf']]]);
   expect(rows.find(r=>r.item.id==='leaf')?.depth).toBe(1);
  }
 });
});

it('fits one civil period in the desktop track',()=>{
 const widths=['day','week','month','quarter'].map(z=>dayWidth(z as 'day',1000));
 expect(widths.map(w=>Math.round(1000/w))).toEqual([1,7,31,92]);
 expect(260/dayWidth('day',260)).toBe(1);
});

it('measures full titles, stacks intersecting labels with a 4px gap and keeps timed coordinates',async()=>{
 const {layoutIcalEvents,eventTextWidth}=await import('../src/web/timeline');
 const measure=(text:string,size:number)=>text.length*size;
 const e={calendarId:'c',title:'完整行程名稱'.repeat(8),start:'2026-10-25T09:00',end:'2026-10-25T10:00',allDay:false};
 expect(eventTextWidth(e,'week',measure)).toBe(e.title.length*12+55+4+18);
 expect(eventTextWidth(e,'month',measure)).toBe(e.title.length*12+18);
 const result=layoutIcalEvents([e,{...e,title:'第二個',start:'2026-10-25T11:00'}],'2026-10-25','2026-10-30','week',48,measure);
 expect(result.bars.map(b=>b.lane)).toEqual([0,1]);expect(result.bars[0].left).toBe(18);expect(result.height).toBe(68);
 const short={...e,title:'A',allDay:true,start:'2026-10-25',end:'2026-10-26'};
 const adjacent=layoutIcalEvents([short,{...short,start:'2026-10-26',end:'2026-10-27'}],'2026-10-25','2026-10-30','week',48,measure);
 expect(adjacent.bars.map(b=>b.lane)).toEqual([0,1]);
 expect(layoutIcalEvents([{...short,end:'2026-10-28'}],'2026-10-25','2026-10-30','week',48,measure).bars[0].width).toBe(144);
 // A one-day meeting in month view keeps a one-day block; its long title sits beside it.
 const meeting=layoutIcalEvents([{...short,title:'AI比賽小組會議401'}],'2026-10-01','2026-10-31','month',24,measure).bars[0];
 expect(meeting.span).toBe(24);expect(meeting.inside).toBe(false);expect(meeting.width).toBe(24+'AI比賽小組會議401'.length*12+18);
});

 it('windows mixed-height rows with spacers and bounded buffers',()=>{
  expect(virtualRange([],0,500)).toEqual({start:0,end:0,before:0,after:0});
  expect(virtualRange([60,36,36,80],70,36,0)).toEqual({start:1,end:3,before:60,after:80});
  const r=virtualRange(Array(3000).fill(36),36000,600);
  expect(r.end-r.start).toBeLessThan(30);expect(r.before+r.after+(r.end-r.start)*36).toBe(108000);
 });
 it('labels civil periods in both languages and keeps cross-year dates explicit',()=>{
  expect(periodLabel('2026-10-01','2026-10-31','month','en')).toBe('October 2026');
  expect(periodLabel('2026-10-01','2026-10-31','month','zh-TW')).toContain('2026');
  expect(periodLabel('2026-12-28','2027-01-03','week','en')).toContain('2027');
 });

it('labels every day of day and week windows even on narrow screens',()=>{
 for(const zoom of ['day','week'] as const)for(let i=0;i<7;i++)expect(timelineTick(shiftDay('2026-10-19',i),'2026-10-19',zoom,20)).toBe(true);
 expect(timelineTick('2026-10-24','2026-10-01','month',10)).toBe(false);
 expect(timelineTick('2026-11-01','2026-10-01','quarter',3)).toBe(true);
});

it('finds the containing offset for selected dates across week, year and quarter boundaries',()=>{
 expect(timelineOffsetForDay('2026-10-31','week','2026-11-02')).toBe(1);
 expect(timelineOffsetForDay('2026-10-31','month','2026-09-30')).toBe(-1);
 expect(timelineOffsetForDay('2026-10-31','quarter','2027-01-10')).toBe(0);
 expect(timelineOffsetForDay('2026-10-31','quarter','2027-01-11')).toBe(1);
 expect(timelineOffsetForDay('2026-10-31','quarter','2026-10-11')).toBe(-1);
 expect(timelineOffsetForDay('2026-10-31','day','2026-10-30')).toBe(-1);
});
