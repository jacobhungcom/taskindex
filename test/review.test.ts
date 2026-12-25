import { describe, expect, it } from 'vitest';
import { overview } from '../src/core/overview';
import { validatePayload } from '../src/core/payload';
import { nextOccurrenceOps } from '../src/core/repeat';
import { addDays, markReviewedOps, newProjectReviewOps, reviewForm, reviewInterval, reviewOffOps, reviewProjects, reviewRuleEditOps, reviewRuleFromForm, reviewRuleOf, reviewSummary } from '../src/core/review';
import { replay } from '../src/core/state';
import type { Entity, Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const today='2026-11-03';
const create=(entity:Entity,id:string,fields:Record<string,unknown>={}):Op=>({op:'create',entity,id,fields:{name:id,...fields}});
const tx=(seq:number,ops:Op[])=>({seq,id:`tx${seq}`,deviceId:'test',parents:seq>1?[`tx${seq-1}`]:[],hlc:String(seq),receivedAt:'',payload:{v:1,ops}}) as StoredTransaction;
const state=(...batches:Op[][])=>replay(batches.map((ops,i)=>tx(i+1,ops)));
const base:Op[]=[
 create('folder','f',{rank:'b'}),create('folder','g',{rank:'a',parentId:'f'}),
 create('project','top',{rank:'a',nextReviewAt:'2026-11-03'}),
 create('project','inF',{rank:'c',folderId:'f',nextReviewAt:'2026-11-03'}),
 create('project','inG',{folderId:'g',nextReviewAt:'2026-11-03'}),
 create('project','old',{folderId:'f',rank:'d'}),
 create('project','early',{folderId:'f',rank:'e',nextReviewAt:'2026-10-20',lastReviewedAt:'2026-10-13',reviewIntervalDays:7}),
 create('project','later',{nextReviewAt:'2026-11-04'}),
 create('project','paused',{status:'onHold',nextReviewAt:'2026-11-01',reviewIntervalDays:14}),
 create('project','done',{status:'completed'}),create('project','gone',{status:'dropped'}),
 create('project','off',{reviewOff:true}),
];

describe('review',()=>{
 it('validates the new fields',()=>{
  const ok=(field:string,value:unknown)=>validatePayload({v:1,ops:[{op:'set',entity:'project',id:'p',field,value}]});
  expect([ok('nextReviewAt','2026-11-03'),ok('lastReviewedAt',null),ok('reviewOff',true),ok('reviewOff',null)]).toEqual([true,true,true,true]);
  expect([ok('nextReviewAt','2026-11-03T08:00'),ok('reviewOff','yes'),ok('lastReviewedAt',3)]).toEqual([false,false,false]);
  expect(validatePayload({v:1,ops:[{op:'set',entity:'task',id:'t',field:'nextReviewAt',value:'2026-11-03'}]})).toBe(false);
 });
 it('lists due projects: earliest date first, missing date first, then sidebar order',()=>{
  const rows=reviewProjects(state(base),today);
  expect(rows.map(r=>r.id)).toEqual(['old','early','paused','top','inG','inF']);
  expect(rows.find(r=>r.id==='paused')).toEqual({id:'paused',name:'paused',status:'onHold',rule:{freq:'weekly',interval:2},nextReviewAt:'2026-11-01',lastReviewedAt:null});
  expect(rows.find(r=>r.id==='early')?.lastReviewedAt).toBe('2026-10-13');
 });
 it('skips completed, dropped, deleted, reviewOff and future projects',()=>{
  const ids=reviewProjects(state(base,[{op:'delete',entity:'project',id:'top'}]),today).map(r=>r.id);
  for(const id of ['done','gone','off','later','top'])expect(ids).not.toContain(id);
 });
 it('mark reviewed sets last = today and next = today + interval',()=>{
  expect(markReviewedOps('paused',{freq:'weekly',interval:2},today)).toEqual([
   {op:'set',entity:'project',id:'paused',field:'lastReviewedAt',value:'2026-11-03'},
   {op:'set',entity:'project',id:'paused',field:'nextReviewAt',value:'2026-11-17'}]);
  const s=state(base,markReviewedOps('early',{freq:'weekly',interval:1},today));
  expect(reviewProjects(s,today).map(r=>r.id)).not.toContain('early');
  expect(reviewProjects(s,'2026-11-10').map(r=>r.id)).toContain('early');
 });
 it('null, 0 and bad intervals mean a week; dates cross months and years',()=>{
  expect([reviewInterval(null),reviewInterval(0),reviewInterval(-3),reviewInterval('9'),reviewInterval(30)]).toEqual([7,7,7,7,30]);
  expect([addDays('2026-12-28',7),addDays('2028-02-28',1),addDays('2026-03-01',-1)]).toEqual(['2027-01-04','2028-02-29','2026-02-28']);
  expect(newProjectReviewOps('p',today)).toEqual([{op:'set',entity:'project',id:'p',field:'nextReviewAt',value:'2026-11-10'}]);
  expect(()=>markReviewedOps('p',{freq:'weekly',interval:1},'2026-11-03T10:00')).toThrow();
 });
 it('reviewOff hides a project; turning it back on makes it due today',()=>{
  const off=state(base,reviewOffOps('inF',true,today));
  expect(reviewProjects(off,today).map(r=>r.id)).not.toContain('inF');
  expect(off.entities.project.inF.fields.nextReviewAt.value).toBe('2026-11-03');
  const on=state(base,reviewOffOps('later',true,today),reviewOffOps('later',false,today));
  expect(reviewProjects(on,today).map(r=>r.id)).toContain('later');
 });
 it('overview reports the review count, and the list with details',()=>{
  const s=state(base);
  expect(overview(s,{now:`${today}T09:00`,soonBefore:`${today}T23:00`}).reviewDue).toBe(6);
  expect(overview(s,{now:`${today}T09:00`,soonBefore:`${today}T23:00`,details:true}).review?.[0].id).toBe('old');
  expect('reviewDue' in overview(s,{now:`${today}T09:00`,soonBefore:`${today}T23:00`,projectId:'top'})).toBe(false);
 });
 it('a repeating project copies reviewOff but not its review dates',()=>{
  const s=state([create('project','r',{dueAt:'2026-11-03T17:00',reviewOff:true,reviewIntervalDays:14,lastReviewedAt:'2026-11-01',nextReviewAt:'2026-11-15',repeat:{rule:{freq:'weekly',interval:1},method:'fixed',series:'r',occurrence:0}})]);
  const made=nextOccurrenceOps(s,'r','2026-11-03T18:00','2026-11-03T18:00','project').find(op=>op.op==='create') as {fields:Record<string,unknown>};
  expect(made.fields).toMatchObject({reviewOff:true,reviewIntervalDays:14});
  expect('lastReviewedAt' in made.fields||'nextReviewAt' in made.fields).toBe(false);
 });
 it('review rules follow the repeat rule shape; old day intervals still work',()=>{
  // 2026-11-03 is a Tuesday.
  const next=(rule:Parameters<typeof markReviewedOps>[1])=>(markReviewedOps('p',rule,today)[1] as {value:string}).value;
  expect(next({freq:'weekly',interval:1,weekdays:[5]})).toBe('2026-11-06');
  expect(next({freq:'weekly',interval:2,weekdays:[2]})).toBe('2026-11-17');
  expect(next({freq:'monthly',interval:1,monthDays:[1]})).toBe('2026-12-01');
  expect(next({freq:'monthly',interval:1,monthWeek:{ordinal:-1,day:'weekday'}})).toBe('2026-11-30');
  expect(next({freq:'daily',interval:3})).toBe('2026-11-06');
  expect(next({freq:'yearly',interval:1})).toBe('2027-11-03');
  expect([reviewRuleOf(undefined,null),reviewRuleOf(undefined,14),reviewRuleOf(undefined,10),reviewRuleOf({freq:'hourly',interval:1},30)]).toEqual([{freq:'weekly',interval:1},{freq:'weekly',interval:2},{freq:'daily',interval:10},{freq:'daily',interval:30}]);
  expect(reviewProjects(state([create('project','r',{reviewRule:{freq:'monthly',interval:1,monthDays:[1]}})]),today)[0].rule).toEqual({freq:'monthly',interval:1,monthDays:[1]});
  expect([reviewSummary({freq:'weekly',interval:2,weekdays:[5]},'zh-TW'),reviewSummary({freq:'monthly',interval:1,monthDays:[1]},'en')]).toEqual(['每 2 週的週五','Monthly on the 1st']);
  const form=reviewForm({freq:'weekly',interval:1,weekdays:[5]});
  expect(reviewRuleFromForm({...form,interval:'3'})).toEqual({freq:'weekly',interval:3,weekdays:[5]});
  expect(reviewRuleFromForm({...form,freq:'hourly'})).toBeNull();
  expect(reviewRuleFromForm({...form,weekdays:[]})).toEqual({freq:'weekly',interval:1});
  expect(validatePayload({v:1,ops:[{op:'set',entity:'project',id:'p',field:'reviewRule',value:{freq:'weekly',interval:1,weekdays:[5]}}]})).toBe(true);
  expect(validatePayload({v:1,ops:[{op:'set',entity:'project',id:'p',field:'reviewRule',value:{freq:'minutely',interval:1}}]})).toBe(false);
 });
 it('editor changes go through one core function',()=>{
  const s0=state([create('project','p',{})]);
  const rule=(ops:Op[])=>(ops[0] as {value:unknown})?.value;
  expect(rule(reviewRuleEditOps(s0,'p','interval','2',today))).toEqual({freq:'weekly',interval:2});
  expect(rule(reviewRuleEditOps(s0,'p','weekday','5',today))).toEqual({freq:'weekly',interval:1,weekdays:[5]});
  expect(rule(reviewRuleEditOps(s0,'p','freq','monthly',today))).toEqual({freq:'monthly',interval:1,monthDays:[3]});
  const monthly=state([create('project','p',{reviewRule:{freq:'monthly',interval:1,monthDays:[3]}})]);
  expect(rule(reviewRuleEditOps(monthly,'p','monthDay','-1',today))).toEqual({freq:'monthly',interval:1,monthDays:[-1]});
  expect(rule(reviewRuleEditOps(monthly,'p','monthMode','week',today))).toEqual({freq:'monthly',interval:1,monthWeek:{ordinal:1,day:2}});
  const friday=state([create('project','p',{reviewRule:{freq:'weekly',interval:1,weekdays:[5]}})]);
  expect(rule(reviewRuleEditOps(friday,'p','weekday','5',today))).toEqual({freq:'weekly',interval:1});
  expect(reviewRuleEditOps(s0,'p','interval','0',today)).toEqual([]);
  expect(reviewRuleEditOps(s0,'p','freq','hourly',today)).toEqual([]);
  expect(reviewRuleEditOps(s0,'missing','interval','2',today)).toEqual([]);
 });
});
