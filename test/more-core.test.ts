import { describe,it,expect } from 'vitest';
import { replay } from '../src/core/state';
import type { Item,Op } from '../src/core/types';
import { inverseOps,History } from '../src/core/history';
import { timelineWindow, timelineSegment, shiftDay, dayDistance, timelineEvents } from '../src/core/timeline';
import { destinationTasks,perspectiveSummary } from '../src/core/more';
const item=(id:string,fields:Record<string,unknown>={},tags:string[]=[]):Item=>({id,deleted:false,tags,fields:Object.fromEntries(Object.entries(fields).map(([k,value])=>[k,{value,hlc:'1.0000.test',txId:'t',seq:1}]))});
describe('shared more rules',()=>{
 it('reverses create, fields, delete/restore and tag ops in reverse order',()=>{
  const s=replay([]);s.entities.task.a=item('a',{name:'Before',flagged:false},['t']);
  const ops:Op[]=[{op:'create',entity:'task',id:'b',fields:{name:'New',location:{kind:'inbox'}}},{op:'set',entity:'task',id:'a',field:'name',value:'After'},{op:'set',entity:'task',id:'a',field:'name',value:'Again'},{op:'delete',entity:'task',id:'a'},{op:'tagRemove',taskId:'a',tagId:'t'},{op:'tagAdd',taskId:'a',tagId:'u'}];
  expect(inverseOps(s,ops)).toEqual([{op:'tagRemove',taskId:'a',tagId:'u'},{op:'tagAdd',taskId:'a',tagId:'t'},{op:'restore',entity:'task',id:'a'},{op:'set',entity:'task',id:'a',field:'name',value:'Before'},{op:'delete',entity:'task',id:'b'}]);
  s.entities.task.a.deleted=true;expect(inverseOps(s,[{op:'restore',entity:'task',id:'a'}])).toEqual([{op:'delete',entity:'task',id:'a'}]);
  expect(inverseOps(s,[{op:'set',entity:'task',id:'a',field:'dueAt',value:'2026-01-01T10:00'},{op:'tagAdd',taskId:'a',tagId:'t'}])).toEqual([{op:'set',entity:'task',id:'a',field:'dueAt',value:null}]);
  const h=new History();h.record(s,ops,'Edit');expect(h.canUndo).toBe(true);h.undo(s);expect(h.canRedo).toBe(true);h.record(s,ops,'Edit');expect(h.canRedo).toBe(false);
 });
 it('queries flagged and descendant tags with web remaining rules',()=>{
  const s=replay([]);s.entities.tag.t=item('t');s.entities.tag.u=item('u',{parentId:'t'});
  s.entities.task.a=item('a',{name:'A',flagged:true,location:{kind:'inbox'}},['u']);s.entities.task.b=item('b',{flagged:true,status:'completed',location:{kind:'inbox'}});
  expect(destinationTasks(s,'flagged','2026-10-26T12:00').map(i=>i.id)).toEqual(['a']);expect(destinationTasks(s,'tag:t','2026-10-26T12:00').map(i=>i.id)).toEqual(['a']);
  expect(perspectiveSummary(s,{match:'all',conditions:[{type:'flagged',value:true},{type:'due',withinDays:7}]},'en')).toBe('Flagged · Due within 7 days (including overdue)');
 });
 it('calculates bounded day/week/month/quarter pages with leap years and offsets',()=>{
  expect(shiftDay('2024-03-01',-1)).toBe('2024-02-29');expect(dayDistance('2024-02-28','2024-03-01')).toBe(2);
  expect(timelineWindow('2026-10-26','day',1)).toEqual({from:'2026-10-27',to:'2026-10-27'});
  expect(timelineWindow('2026-10-26','week',-1)).toEqual({from:'2026-10-19',to:'2026-10-25'});
  expect(timelineWindow('2024-01-31','month',1)).toEqual({from:'2024-02-01',to:'2024-02-29'});
  // A quarter is 13 weeks from the Monday two weeks before today's week (docs/timeline.md, 2026-11-17).
  expect(timelineWindow('2026-11-17','quarter')).toEqual({from:'2026-11-02',to:'2027-01-31'});
  expect(timelineWindow('2026-10-26','quarter')).toEqual({from:'2026-10-12',to:'2027-01-10'});
  expect(timelineWindow('2026-10-26','quarter',1)).toEqual({from:'2027-01-11',to:'2027-04-11'});
  expect(timelineWindow('2026-10-26','quarter',-1)).toEqual({from:'2026-07-13',to:'2026-10-11'});
 });
 it('includes crossing bars, due-only and overdue extensions; scope intersects, undated leaves stay separate',()=>{
  const s=replay([]);s.entities.folder.f=item('f');s.entities.project.p=item('p',{folderId:'f'});
  const loc={kind:'project',id:'p'};for(const [id,f] of Object.entries({cross:{deferAt:'2026-09-01T10:00',dueAt:'2026-12-01T10:00'},due:{dueAt:'2026-10-27T10:00'},late:{deferAt:'2026-09-01T10:00',dueAt:'2026-10-01T10:00'},outside:{dueAt:'2027-01-01T10:00'},undated:{},parent:{},child:{location:{kind:'task',id:'parent'},dueAt:'2027-01-01T10:00'}}))s.entities.task[id]=item(id,{location:loc,...f});
  const result=timelineSegment(s,'2026-10-26T12:00','2026-10-26','2026-11-01',{kind:'folder',id:'f'});
  expect(result.groups.flatMap(g=>g.tasks.map(i=>i.id)).sort()).toEqual(['cross','due','late']);expect(result.unscheduled.flatMap(g=>g.tasks.map(i=>i.id))).toEqual(['undated']);
  expect(timelineSegment(s,'2026-10-26T12:00','2026-10-26','2026-11-01',{kind:'project',id:'missing'}).groups).toEqual([]);
 });
});

it('clips calendar ranges with exclusive all-day ends',()=>{
 const events=[{calendarId:'c',title:'Calendar',start:'2026-10-26',end:'2026-10-28',allDay:true}];
 expect(timelineEvents(events,'2026-10-26','2026-11-01')[0]).toMatchObject({startOffset:0,endOffset:1});
 expect(timelineEvents(events,'2026-10-28','2026-11-01')).toEqual([]);
});

it('preserves the web fallback for unnamed referenced entities',()=>{const s=replay([]);s.entities.project.p=item('p');expect(perspectiveSummary(s,{match:'all',conditions:[{type:'project',id:'p'}]},'en')).toContain('Untitled');});
