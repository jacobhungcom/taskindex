import { describe, expect, it } from 'vitest';
import type { Item } from '../src/core/types';
import { inspectorDateSummary, inspectorNoteSummary, calendarView, calendarViewDays, calendarViewNewDueAt, calendarViewLoad, hashFor, itemUrl, projectTaskDeepLink, parseHash, searchItems, shortcut, shortcutDefinitions } from '../src/web/view-logic';
import { taskStatus, replay } from '../src/core/state';
const task=(id:string,fields:Record<string,unknown>,deleted=false):Item=>({id,deleted,tags:[],fields:Object.fromEntries(Object.entries(fields).map(([key,value])=>[key,{value,hlc:'0',txId:'x',seq:1}]))});
describe('web view logic',()=>{
 it('reads explicit status and keeps old completedAt data compatible',()=>{
  expect(taskStatus(task('old',{completedAt:'2026-10-18T10:00'}))).toBe('completed');
  expect(taskStatus(task('active',{name:'A'}))).toBe('active');
  expect(taskStatus(task('held',{status:'onHold'}))).toBe('onHold');
  expect(taskStatus(task('dropped',{status:'dropped'}))).toBe('dropped');
 });
 it('groups due and planned dates and hides deferred tasks',()=>{
  const today=new Date(2026,9,18,12);const rows=calendarView([
   task('overdue',{dueAt:'2026-10-17T09:00'}),task('today',{plannedAt:'2026-10-18T10:00'}),task('tomorrow',{dueAt:'2026-10-19T09:00'}),task('deferred',{dueAt:'2026-10-18T09:00',deferAt:'2026-10-20T09:00'}),task('later',{dueAt:'2026-11-20T09:00'})],today);
  expect(rows.map(x=>[x.item.id,x.group,x.planned])).toEqual([['overdue','逾期',false],['today','今天',true],['tomorrow','明天',false],['later','2026-11',false]]);
 });
 it('groups beyond the week by month, then by year after twelve months',()=>{
  const today=new Date(2026,9,19,12);const rows=calendarView([task('week',{dueAt:'2026-10-25T09:00'}),task('oct',{dueAt:'2026-10-26T17:00'}),task('sep',{dueAt:'2027-09-30T09:00'}),task('next',{dueAt:'2027-10-01T09:00'}),task('far',{dueAt:'2029-01-05T09:00'})],today);
  expect(rows.map(x=>[x.item.id,x.group])).toEqual([['week','2026-10-25'],['oct','2026-10'],['sep','2027-09'],['next','2027'],['far','2029']]);
 });
 it('carries a past planned date to today instead of overdue, but keeps past due dates overdue',()=>{
  const today=new Date(2026,9,20,12);const rows=calendarView([task('plan',{plannedAt:'2026-10-18T09:00'}),task('late',{dueAt:'2026-10-18T09:00'}),task('both',{plannedAt:'2026-10-17T09:00',dueAt:'2026-10-25T09:00'})],today);
  expect(rows.map(x=>[x.item.id,x.group,x.carried]).sort()).toEqual([['both','2026-10-25',undefined],['late','逾期',undefined],['plan','今天','2026-10-18']]);
 });
 it('searches name and note, including deleted results',()=>{const found=searchItems([task('a',{name:'Book flight'}),task('b',{note:'book hotel'},true)],'book');expect(found.active.map(x=>x.id)).toEqual(['a']);expect(found.deleted.map(x=>x.id)).toEqual(['b']);});
 it('parses and serializes deep links',()=>{expect(parseHash(hashFor('project:hello world',null))).toEqual({view:'project:hello world',selected:null});expect(parseHash('#/task/a%20b')).toEqual({view:'inbox',selected:'a b'});expect(parseHash(hashFor('project:p1','t 1'))).toEqual({view:'project:p1',selected:'t 1'});expect(parseHash(hashFor('calendar','t2'))).toEqual({view:'calendar',selected:'t2'});expect(parseHash('#/inbox/junk')).toEqual({view:'inbox',selected:null});});
 it('ignores keyboard actions while typing',()=>{expect(shortcut('n',false,false,true)).toBeNull();expect(shortcut('k',true,false,true)).toBe('palette');expect(shortcut(' ',false,false,false)).toBe('complete');});
});

describe('keyboard shortcuts',()=>{
 const cases:[string,boolean,boolean,string][]=[['o',false,false,'palette'],['I',true,false,'inspector'],['S',true,false,'sidebar'],['e',false,false,'editTitle'],["'",false,false,'editNote'],[']',false,false,'indent'],['[',false,false,'outdent'],['ArrowUp',true,false,'moveUp'],['ArrowDown',true,false,'moveDown'],['t',false,false,'tag'],['ArrowUp',false,true,'moveUp'],['ArrowDown',false,true,'moveDown'],['ArrowRight',false,true,'indent'],['ArrowLeft',false,true,'outdent']];
 it.each(cases)('dispatches %s shift=%s alt=%s', (key,shift,alt,action)=>{
  const folded=key==='ArrowDown'&&alt&&!shift?'expandAll':key==='ArrowUp'&&alt&&!shift?'collapseAll':null;
  expect(shortcut(key,false,false,false,shift,alt)).toBe(action);
  expect(shortcut(key,false,false,true,shift,alt)).toBeNull();
  expect(shortcut(key,true,false,false,shift,alt)).toBe(folded);
  expect(shortcut(key,false,true,false,shift,alt)).toBe(folded);
 });
 it('keeps legacy keys and typing exceptions',()=>{
  for(const [key,action] of Object.entries({n:'new','/':'search',ArrowUp:'up',ArrowDown:'down',Enter:'newSibling',' ':'complete',f:'flag',v:'viewOptions',Backspace:'delete','?':'help'}))expect(shortcut(key,false,false,false)).toBe(action);
  expect(shortcut('Escape',false,false,true)).toBe('escape');expect(shortcut('K',false,true,true,true)).toBeNull();
  expect(shortcut('i',false,false,false)).toBeNull();expect(shortcut('s',false,false,false)).toBeNull();expect(shortcut('Tab',false,false,false)).toBeNull();
 });
 it('exposes every handled action once for help',()=>{
  const actions=shortcutDefinitions.map(row=>row.action);expect(new Set(actions).size).toBe(actions.length);
  for(const row of shortcutDefinitions.filter(row=>!row.passive))for(const binding of row.bindings)expect(shortcut(binding.key,Boolean(binding.command),false,false,binding.shift??false,binding.alt??false)).toBe(row.action);
 });
});

it('keeps a parent action inside a timeline scope',()=>{const scope={kind:'project' as const,id:'p 1',task:'t/2'};expect(hashFor('timeline','x',scope)).toBe('#/timeline/scope/project/p%201/in/t%2F2/task/x');expect(parseHash(hashFor('timeline','x',scope))).toEqual({view:'timeline',selected:'x',scope});expect(parseHash(hashFor('timeline',null,{kind:'folder',id:'f'}))).toEqual({view:'timeline',selected:null,scope:{kind:'folder',id:'f'}});});
it('round trips perspective routes with encoded task ids',()=>{expect(parseHash(hashFor('perspective:work space','task / 1'))).toEqual({view:'perspective:work space',selected:'task / 1'});expect(parseHash('#/perspective')).toEqual({view:'inbox',selected:null});expect(parseHash(hashFor('perspective:p1',null))).toEqual({view:'perspective:p1',selected:null});});

describe('shareable item URLs',()=>{
 const state=replay([]),origin='https://example.test';
 state.entities.project['p / 1']=task('p / 1',{name:'Project'});
 state.entities.task.parent=task('parent',{location:{kind:'project',id:'p / 1'}});
 state.entities.task.child=task('child',{location:{kind:'task',id:'parent'}});
 state.entities.task.inbox=task('inbox',{location:{kind:'inbox'}});
 state.entities.task.loop=task('loop',{location:{kind:'task',id:'loop'}});
 it('resolves project ancestry and matches the MCP URL format',()=>{
  expect(itemUrl(origin,'task','parent',state)).toBe(`${origin}/app/#/project/p%20%2F%201/task/parent`);
  expect(itemUrl(origin,'task','child',state)).toBe(`${origin}/app/#/project/p%20%2F%201/task/child`);
  expect(itemUrl(origin,'task','inbox',state)).toBe(`${origin}/app/#/task/inbox`);
 });
 it('encodes every entity and safely handles unresolved task containers',()=>{
  for(const entity of ['project','folder','tag','perspective'] as const)expect(itemUrl(origin,entity,'id / 中文',state)).toBe(`${origin}/app/#/${entity==='perspective'?'views':entity}/id%20%2F%20%E4%B8%AD%E6%96%87`);
  // Views keep old perspective links working.
  expect(parseHash('#/perspective/abc')).toEqual(parseHash('#/views/abc'));
  expect(itemUrl(origin,'task','missing /',state)).toBe(`${origin}/app/#/task/missing%20%2F`);
  expect(itemUrl(origin,'task','loop',state)).toBe(`${origin}/app/#/task/loop`);
 });
 it('only expands short task links after their project ancestry is loaded',()=>{
  expect(projectTaskDeepLink('#/task/child',state)).toEqual({view:'project:p / 1',selected:'child'});
  expect(projectTaskDeepLink('#/task/inbox',state)).toBeNull();
  expect(projectTaskDeepLink('#/task/missing',state)).toBeNull();
  expect(projectTaskDeepLink('#/tag/t/task/child',state)).toBeNull();
  expect(projectTaskDeepLink('#/inbox/task/child',state)).toBeNull();
 });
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
  expect(calendarView(items,now).filter(row=>row.group==='今天')).toHaveLength(counts.days['2026-10-30'].total);
 });
 it('filters overdue on original dates and carried plans on today, with day seven in future',()=>{
  const ids=(filter:string)=>calendarView(items,now,filter).map(row=>row.item.id);
  expect(ids('past')).toEqual(['late']);expect(ids('2026-10-28')).toEqual(['late']);
  expect(ids('2026-10-30')).toEqual(['carry','today']);
  expect(ids('2026-11-05')).toEqual(['six']);expect(ids('future')).toEqual(['seven','dueWins']);
  expect(ids('2026-12-01')).toEqual([]);
 });
 it('round trips date and range routes with or without open tasks',()=>{
  for(const filter of ['past','future','2026-10-31'])for(const selected of [null,'task / 中文'])expect(parseHash(hashFor(`calendar:${filter}`,selected))).toEqual({view:`calendar:${filter}`,selected});
  for(const filter of ['junk','2026-02-30','2026-13-01','2026-1-01'])expect(parseHash(`#/calendar/${filter}`)).toEqual({view:'inbox',selected:null});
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
 it('does not assign calendarView dates outside calendarView, including forced Inbox',()=>{
  for(const view of ['inbox','project:p','tag:t','flagged','perspective:p','folder:f'])expect(calendarViewNewDueAt(view,now)).toBeUndefined();
 });
 it('keeps four fixed levels independent of the month maximum',()=>{
  expect([0,1,2,3,4,26,100].map(calendarViewLoad)).toEqual([0,1,2,2,3,3,3]);
 });
});


it('round trips settings and preserves existing data deep links',()=>{
 expect(parseHash('#/settings')).toEqual({view:'settings',selected:null});
 expect(hashFor('settings',null)).toBe('#/settings');
 expect(parseHash('#/settings/junk')).toEqual({view:'inbox',selected:null});
 for(const view of ['completed','deleted','conflicts']){
  expect(parseHash(hashFor(view,null))).toEqual({view,selected:null});
  expect(parseHash(hashFor(view,'task / 1'))).toEqual({view,selected:'task / 1'});
 }
});

describe('inspector presentation',()=>{
 it('summarizes the earliest floating date and first 20 Unicode characters of a note',()=>{
  expect(inspectorDateSummary(task('a',{dueAt:'2029-08-25T17:00',deferAt:'2029-01-01T08:00'}))).toBe('2029-01-01 08:00');
  expect(inspectorDateSummary(task('empty',{}))).toBe('');
  expect(inspectorNoteSummary('第一行\n第二行')).toBe('第一行');
  expect(inspectorNoteSummary('😀'.repeat(22))).toBe('😀'.repeat(20));
 });
 it('keeps task and perspective scope when refreshing a focus route',()=>{
  expect(parseHash(hashFor('project:p','t')+'/focus')).toEqual({view:'project:p',selected:'t'});
  const scope={kind:'folder' as const,id:'f'};
  expect(parseHash(hashFor('perspective:p','t',scope)+'/focus')).toEqual({view:'perspective:p',selected:'t',scope});
  expect(shortcut('E',true,false,true,true)).toBe('focusEdit');
  expect(shortcut('e',false,true,false,true)).toBe('focusEdit');
  expect(shortcut('e',true,false,false,false)).toBe(null);
 });
});

it('keeps Clean Up distinct from the palette and requires Shift',()=>{
 expect(shortcut('K',true,false,false,true)).toBe('cleanup');
 expect(shortcut('k',false,true,false,true)).toBe('cleanup');
 expect(shortcut('k',true,false,false,false)).toBe('palette');
 expect(shortcut('K',false,true,true,true)).toBe(null);
});
