import { describe,expect,it } from 'vitest';
import { replay } from '../src/core/state';
import { nextDay, nextOccurrenceOps, validRepeat, occurrenceId, type Repeat } from '../src/core/repeat';
import { validatePayload } from '../src/core/payload';
import type { StoredTransaction } from '../src/protocol';

const tx=(seq:number,id:string,parents:string[],hlc:string,ops:unknown[]):StoredTransaction=>({seq,id,parents,hlc,deviceId:'dev',receivedAt:'',payload:{v:1,ops}});
const weekly:Repeat={series:'rent',occurrence:0,rule:{freq:'weekly',interval:1},method:'fixed'};
const base=(repeat:Repeat,fields:object={})=>replay([tx(1,'base',[],'1760780000000.0000.dev',[
 {op:'create',entity:'tag',id:'home',fields:{name:'Home'}},
 {op:'create',entity:'task',id:'rent',fields:{name:'Pay rent',location:{kind:'inbox'},dueAt:'2026-10-20T17:00',deferAt:'2026-10-18T09:00',repeat,...fields}},
 {op:'tagAdd',taskId:'rent',tagId:'home'}])]);

describe('repeat rules',()=>{
 it('steps days, weekdays, months (clamped, last day) and years',()=>{
  expect(nextDay('2026-10-20',{freq:'daily',interval:3})).toBe('2026-10-23');
  expect(nextDay('2026-10-20',{freq:'weekly',interval:2})).toBe('2026-11-03');
  // 2026-10-20 is a Tuesday: next listed weekday is Thursday, then Monday of the week after next for interval 2.
  expect(nextDay('2026-10-20',{freq:'weekly',interval:1,weekdays:[1,4]})).toBe('2026-10-22');
  expect(nextDay('2026-10-22',{freq:'weekly',interval:2,weekdays:[1,4]})).toBe('2026-11-02');
  expect(nextDay('2026-01-31',{freq:'monthly',interval:1})).toBe('2026-02-28');
  expect(nextDay('2026-01-15',{freq:'monthly',interval:1,monthDay:-1})).toBe('2026-01-31');
  expect(nextDay('2026-01-31',{freq:'monthly',interval:1,monthDays:[-1]})).toBe('2026-02-28');
  expect(nextDay('2026-01-01',{freq:'monthly',interval:2,monthDays:[1,15]})).toBe('2026-01-15');
  expect(nextDay('2026-01-15',{freq:'monthly',interval:2,monthDays:[1,15]})).toBe('2026-03-01');
  // 2nd Tuesday, last weekday, first weekend day, 5th Friday (skips months without one).
  expect(nextDay('2026-10-13',{freq:'monthly',interval:1,monthWeek:{ordinal:2,day:2}})).toBe('2026-11-10');
  expect(nextDay('2026-10-01',{freq:'monthly',interval:1,monthWeek:{ordinal:-1,day:'weekday'}})).toBe('2026-10-30');
  expect(nextDay('2026-10-04',{freq:'monthly',interval:1,monthWeek:{ordinal:1,day:'weekend'}})).toBe('2026-11-01');
  expect(nextDay('2026-10-30',{freq:'monthly',interval:1,monthWeek:{ordinal:5,day:5}})).toBe('2027-01-29');
  expect(nextDay('2026-10-20',{freq:'monthly',interval:1,monthWeek:{ordinal:-2,day:'day'}})).toBe('2026-10-30');
  expect(nextDay('2028-02-29',{freq:'yearly',interval:1})).toBe('2029-02-28');
 });
 it('validates the repeat field',()=>{
  expect(validRepeat(weekly)).toBe(true);expect(validRepeat(null)).toBe(true);
  expect(validRepeat({...weekly,rule:{freq:'weekly',interval:0}})).toBe(false);
  expect(validRepeat({...weekly,rule:{freq:'daily',interval:1,weekdays:[1]}})).toBe(false);
  expect(validRepeat({...weekly,series:'a~b'})).toBe(false);
  expect(validatePayload({v:1,ops:[{op:'set',entity:'task',id:'x',field:'repeat',value:weekly}]})).toBe(true);
 });
});

describe('next occurrence',()=>{
 it('creates a fixed-id copy with shifted dates, kept times and tags',()=>{
  const ops=nextOccurrenceOps(base(weekly),'rent','2026-10-21T08:00','2026-10-21T08:00');
  expect(ops[0]).toMatchObject({op:'create',entity:'task',id:occurrenceId('rent',1),fields:{name:'Pay rent',dueAt:'2026-10-27T17:00',deferAt:'2026-10-25T09:00',status:'active',repeat:{...weekly,occurrence:1}}});
  expect(ops[1]).toEqual({op:'tagAdd',taskId:'rent~1',tagId:'home'});
 });
 it('counts from the completion day when asked, and catches up fixed schedules',()=>{
  const fromDone=nextOccurrenceOps(base({...weekly,method:'fromCompletion'}),'rent','2026-10-24T08:00','2026-10-24T08:00');
  expect(fromDone[0]).toMatchObject({fields:{dueAt:'2026-10-31T17:00'}});
  const late=nextOccurrenceOps(base({...weekly,catchUp:true},{dueAt:'2026-09-01T17:00'}),'rent','2026-10-20T08:00','2026-10-20T08:00');
  expect(late[0]).toMatchObject({id:'rent~7',fields:{dueAt:'2026-10-20T17:00'}});
 });
 it('skips an existing occurrence, restores one removed by undo, keeps deliberate deletes, stops after until',()=>{
  const live=replay([tx(1,'base',[],'1760780000000.0000.dev',[{op:'create',entity:'task',id:'rent',fields:{name:'r',location:{kind:'inbox'},dueAt:'2026-10-20T17:00',repeat:weekly}},{op:'create',entity:'task',id:'rent~1',fields:{name:'r'}}])]);
  expect(nextOccurrenceOps(live,'rent','2026-10-20T18:00','2026-10-20T18:00')).toEqual([]);
  const s=replay([tx(1,'base',[],'1760780000000.0000.dev',[{op:'create',entity:'task',id:'rent',fields:{name:'r',location:{kind:'inbox'},dueAt:'2026-10-20T17:00',repeat:weekly}},{op:'create',entity:'task',id:'rent~1',fields:{name:'r'}},{op:'delete',entity:'task',id:'rent~1'}])]);
  expect(nextOccurrenceOps(s,'rent','2026-10-20T18:00','2026-10-20T18:00')[0]).toEqual({op:'restore',entity:'task',id:'rent~1'});
  // Another device's create of a deleted occurrence leaves it deleted.
  const again=replay([tx(1,'base',[],'1760780000000.0000.dev',[{op:'create',entity:'task',id:'rent~1',fields:{name:'r'}},{op:'delete',entity:'task',id:'rent~1'}]),tx(2,'other',['base'],'1760780000100.0000.x',[{op:'create',entity:'task',id:'rent~1',fields:{name:'r',repeat:{...weekly,occurrence:1}}}])]);
  expect(again.entities.task['rent~1'].deleted).toBe(true);
  expect(nextOccurrenceOps(base({...weekly,until:'2026-10-25'}),'rent','2026-10-20T18:00','2026-10-20T18:00')).toEqual([]);
 });
 it('merges the same occurrence from two offline devices; from-completion keeps the earlier completion',()=>{
  const create={op:'create',entity:'task',id:'rent',fields:{name:'r',location:{kind:'inbox'},dueAt:'2026-10-20T17:00',repeat:{...weekly,method:'fromCompletion'}}};
  const next=(due:string)=>({op:'create',entity:'task',id:'rent~1',fields:{name:'r',location:{kind:'inbox'},dueAt:due,status:'active',repeat:{...weekly,method:'fromCompletion',occurrence:1}}});
  // Phone completes Wednesday (earlier HLC), laptop Friday (later HLC): Wednesday's next due wins.
  const s=replay([tx(1,'base',[],'1760780000000.0000.dev',[create]),tx(2,'phone',['base'],'1760780000100.0000.a',[next('2026-10-28T17:00')]),tx(3,'laptop',['base'],'1760780000200.0000.b',[next('2026-10-30T17:00')])]);
  expect(s.entities.task['rent~1'].fields.dueAt.value).toBe('2026-10-28T17:00');
  expect(s.conflicts.map(c=>c.reason)).toEqual(expect.arrayContaining(['兩台裝置都產生了這一期重複任務，已合成一筆','這一期在兩台裝置都勾了完成，以較早完成為準']));
  const reversed=replay([tx(1,'base',[],'1760780000000.0000.dev',[create]),tx(2,'laptop',['base'],'1760780000100.0000.b',[next('2026-10-30T17:00')]),tx(3,'phone',['base'],'1760780000200.0000.a',[next('2026-10-28T17:00')])]);
  expect(reversed.entities.task['rent~1'].fields.dueAt.value).toBe('2026-10-28T17:00');
 });
 it('repeats by hours and minutes, rounding from-completion hours to the hour',()=>{
  const hourly:Repeat={series:'pill',occurrence:0,rule:{freq:'hourly',interval:8},method:'fixed'};
  const s=replay([tx(1,'base',[],'1760780000000.0000.dev',[{op:'create',entity:'task',id:'pill',fields:{name:'pill',location:{kind:'inbox'},dueAt:'2026-10-20T22:00',repeat:hourly}}])]);
  expect(nextOccurrenceOps(s,'pill','2026-10-20T22:05','2026-10-20T22:05')[0]).toMatchObject({fields:{dueAt:'2026-10-21T06:00'}});
  const done=replay([tx(1,'base',[],'1760780000000.0000.dev',[{op:'create',entity:'task',id:'pill',fields:{name:'pill',location:{kind:'inbox'},dueAt:'2026-10-20T22:00',repeat:{...hourly,method:'fromCompletion',rule:{freq:'hourly',interval:2}}}}])]);
  expect(nextOccurrenceOps(done,'pill','2026-10-20T22:40','2026-10-20T22:40')[0]).toMatchObject({fields:{dueAt:'2026-10-21T01:00'}});
 });
 it('anchors on the chosen date, keeping the others in step, and ends after N times',()=>{
  const s=base({...weekly,basedOn:'defer',rule:{freq:'weekly',interval:1,weekdays:[1]}});
  // Defer 10-18 (Sunday) moves to Monday 10-19; due keeps its two-day gap.
  expect(nextOccurrenceOps(s,'rent','2026-10-20T08:00','2026-10-20T08:00')[0]).toMatchObject({fields:{deferAt:'2026-10-19T09:00',dueAt:'2026-10-21T17:00'}});
  const limited=base({...weekly,count:2});
  expect(nextOccurrenceOps(limited,'rent','2026-10-20T08:00','2026-10-20T08:00')[0]).toMatchObject({fields:{repeat:{made:1}}});
  expect(nextOccurrenceOps(base({...weekly,count:2,made:1}),'rent','2026-10-20T08:00','2026-10-20T08:00')).toEqual([]);
 });
 it('copies the subtree of a repeating group and a repeating project',()=>{
  const group=replay([tx(1,'base',[],'1760780000000.0000.dev',[
   {op:'create',entity:'task',id:'trip',fields:{name:'Trip',location:{kind:'inbox'},dueAt:'2026-10-20T09:00',repeat:{...weekly,series:'trip'}}},
   {op:'create',entity:'task',id:'pack',fields:{name:'Pack',location:{kind:'task',id:'trip'},rank:'a',dueAt:'2026-10-19T20:00'}},
   {op:'create',entity:'task',id:'socks',fields:{name:'Socks',location:{kind:'task',id:'pack'},rank:'a'}},
   {op:'create',entity:'task',id:'book',fields:{name:'Book',location:{kind:'task',id:'trip'},rank:'b',status:'completed'}}])]);
  const ops=nextOccurrenceOps(group,'trip','2026-10-20T10:00','2026-10-20T10:00');
  expect(ops.filter(o=>o.op==='create').map(o=>(o as {id:string}).id)).toEqual(['trip~1','trip~1/0','trip~1/0.0','trip~1/1']);
  expect(ops.find(o=>o.op==='create'&&o.id==='trip~1/0')).toMatchObject({fields:{location:{kind:'task',id:'trip~1'},dueAt:'2026-10-26T20:00',status:'active'}});
  expect(ops.find(o=>o.op==='create'&&o.id==='trip~1/1')).toMatchObject({fields:{status:'active'}});
  const project=replay([tx(1,'base',[],'1760780000000.0000.dev',[
   {op:'create',entity:'project',id:'close',fields:{name:'Month close',kind:'sequential',dueAt:'2026-10-31T17:00',repeat:{series:'close',occurrence:0,rule:{freq:'monthly',interval:1,monthDays:[-1]},method:'fixed'}}},
   {op:'create',entity:'task',id:'bank',fields:{name:'Bank',location:{kind:'project',id:'close'},rank:'a'}}])]);
  const p=nextOccurrenceOps(project,'close','2026-10-31T18:00','2026-10-31T18:00','project');
  expect(p[0]).toMatchObject({op:'create',entity:'project',id:'close~1',fields:{name:'Month close',kind:'sequential',dueAt:'2026-11-30T17:00'}});
  expect(p[1]).toMatchObject({op:'create',entity:'task',id:'close~1/0',fields:{location:{kind:'project',id:'close~1'}}});
  expect(validatePayload({v:1,ops:p})).toBe(true);
 });
 it('keeps a monthly bill deferred to the 17th and due on the 23rd, month after month',()=>{
  const log:StoredTransaction[]=[tx(1,'b',[],'1760780000000.0000.dev',[{op:'create',entity:'task',id:'bill',fields:{name:'帳單',location:{kind:'inbox'},deferAt:'2026-10-17T09:00',dueAt:'2026-10-23T17:00',repeat:{series:'bill',occurrence:0,rule:{freq:'monthly',interval:1},method:'fixed'}}}])];
  let id='bill';const seen:string[]=[];
  for(let i=0;i<6;i++){
   const next=nextOccurrenceOps(replay(log),id,'2026-10-20T10:00','2026-10-20T10:00')[0] as {id:string;fields:Record<string,string>};
   seen.push(`${next.fields.deferAt} ${next.fields.dueAt}`);log.push(tx(i+2,`n${i}`,[log[log.length-1].id],`176078000${i+1}000.0000.dev`,[next]));id=next.id;
  }
  console.log(`BILL\n${seen.join('\n')}`);
  expect(seen).toEqual(['2026-11-17T09:00 2026-11-23T17:00','2026-12-17T09:00 2026-12-23T17:00','2027-01-17T09:00 2027-01-23T17:00','2027-02-17T09:00 2027-02-23T17:00','2027-03-17T09:00 2027-03-23T17:00','2027-04-17T09:00 2027-04-23T17:00']);
 });
 it('carries the planned end, milestone and predecessors; links inside the subtasks point to the new copies',()=>{
  const state=replay([tx(1,'base',[],'1760780000000.0000.dev',[
   {op:'create',entity:'task',id:'outside',fields:{name:'Outside',location:{kind:'inbox'}}},
   {op:'create',entity:'task',id:'round',fields:{name:'Round',location:{kind:'inbox'},plannedAt:'2026-10-01T08:00',plannedEndAt:'2026-10-20T17:00',milestone:true,dependsOn:[{taskId:'outside',type:'FS',lagDays:0}],repeat:{series:'round',occurrence:0,rule:{freq:'monthly',interval:3},method:'fixed'}}},
   {op:'create',entity:'task',id:'a',fields:{name:'A',location:{kind:'task',id:'round'},rank:'A',plannedAt:'2026-10-01T08:00',plannedEndAt:'2026-10-03T17:00',milestone:true,url:'https://example.com'}},
   {op:'create',entity:'task',id:'b',fields:{name:'B',location:{kind:'task',id:'round'},rank:'B',dependsOn:[{taskId:'a',type:'FS',lagDays:2},{taskId:'outside',type:'SS',lagDays:0}]}}])]);
  const ops=nextOccurrenceOps(state,'round','2026-10-20T18:00','2026-10-20T18:00');
  const created=Object.fromEntries(ops.filter(o=>o.op==='create').map(o=>[(o as {id:string}).id,(o as {fields:Record<string,unknown>}).fields]));
  const next=occurrenceId('round',1);
  expect(created[next]).toMatchObject({plannedAt:'2027-01-01T08:00',plannedEndAt:'2027-01-20T17:00',milestone:true,dependsOn:[{taskId:'outside',type:'FS',lagDays:0}]});
  expect(created[`${next}/0`]).toMatchObject({name:'A',plannedEndAt:'2027-01-03T17:00',milestone:true,url:'https://example.com'});
  expect(created[`${next}/1`].dependsOn).toEqual([{taskId:`${next}/0`,type:'FS',lagDays:2},{taskId:'outside',type:'SS',lagDays:0}]);
  expect(validatePayload({v:1,ops})).toBe(true);
 });
 it('a round whose parent waits for a subtask (and a subtask for the parent) links to the new round, not the old one',()=>{
  const state=replay([tx(1,'base',[],'1760780000000.0000.dev',[
   {op:'create',entity:'task',id:'r',fields:{name:'R',location:{kind:'inbox'},dueAt:'2026-10-20T17:00',dependsOn:[{taskId:'k1',type:'FF',lagDays:0}],repeat:{series:'r',occurrence:0,rule:{freq:'weekly',interval:1},method:'fixed'}}},
   {op:'create',entity:'task',id:'k1',fields:{name:'K1',location:{kind:'task',id:'r'},rank:'A'}},
   {op:'create',entity:'task',id:'k2',fields:{name:'K2',location:{kind:'task',id:'r'},rank:'B',dependsOn:[{taskId:'r',type:'SS',lagDays:0}]}}])]);
  const ops=nextOccurrenceOps(state,'r','2026-10-20T18:00','2026-10-20T18:00'),next=occurrenceId('r',1);
  const created=Object.fromEntries(ops.filter(o=>o.op==='create').map(o=>[(o as {id:string}).id,(o as {fields:Record<string,unknown>}).fields]));
  expect(created[next].dependsOn).toEqual([{taskId:`${next}/0`,type:'FF',lagDays:0}]);
  expect(created[`${next}/1`].dependsOn).toEqual([{taskId:next,type:'SS',lagDays:0}]);
 });
});

