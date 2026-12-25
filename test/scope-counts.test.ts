import { describe, expect, it } from 'vitest';
import { taskAvailability } from '../src/core/availability';
import { overview } from '../src/core/overview';
import { isOverdue, overdueCount, scopeCounts, scopeOverdue } from '../src/core/scope-counts';
import { replay } from '../src/core/state';
import type { Entity, Location, Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const now='2026-10-19T12:00';
const create=(entity:Entity,id:string,fields:Record<string,unknown>):Op=>({op:'create',entity,id,fields:{name:id,...fields}});
const task=(id:string,location:Location,fields:Record<string,unknown>={}):Op=>create('task',id,{location,...fields});
const setup=(ops:Op[])=>{
 const state=replay([{seq:1,id:'base',deviceId:'test',parents:[],hlc:'1',receivedAt:'',payload:{v:1,ops}} as StoredTransaction]);
 return {state,result:taskAvailability(state,{now})};
};
const ops:Op[]=[
 create('folder','f',{}),create('folder','sub',{parentId:'f'}),
 create('project','p',{kind:'sequential',folderId:'f'}),create('project','q',{kind:'parallel',folderId:'sub'}),
 create('project','done',{status:'completed',folderId:'f'}),create('tag','t',{}),
 task('first',{kind:'project',id:'p'},{rank:'a'}),task('child',{kind:'task',id:'first'}),{op:'tagAdd',taskId:'child',tagId:'t'},
 task('second',{kind:'project',id:'p'},{rank:'b',flagged:true}),
 task('later',{kind:'project',id:'q'},{deferAt:'2026-10-20T00:00'}),{op:'tagAdd',taskId:'later',tagId:'t'},task('now',{kind:'project',id:'q'}),
 task('closed',{kind:'project',id:'done'}),
 task('in1',{kind:'inbox'}),task('in2',{kind:'inbox'},{status:'completed'})
];
describe('scopeCounts',()=>{
 it('counts remaining leaves and available ones for tree views, matching overview',()=>{
  const {state,result}=setup(ops);
  const rows=overview(state,{now,soonBefore:now}).projects;
  for(const id of ['p','q']){
   const row=rows.find(r=>r.id===id)!;
   expect(scopeCounts(state,result,`project:${id}`)).toEqual({available:row.available,remaining:row.remaining});
  }
  expect(scopeCounts(state,result,'project:p')).toEqual({available:1,remaining:2});
  expect(scopeCounts(state,result,'folder:f')).toEqual({available:2,remaining:4});
  expect(scopeCounts(state,result,'folder:sub')).toEqual({available:1,remaining:2});
  expect(scopeCounts(state,result,'inbox')).toEqual({available:1,remaining:1});
 });
 it('counts every remaining listed task for tag and flagged views',()=>{
  const {state,result}=setup(ops);
  expect(scopeCounts(state,result,'tag:t')).toEqual({available:1,remaining:2});
  expect(scopeCounts(state,result,'flagged')).toEqual({available:0,remaining:1});
 });
 it('returns null for views that keep the plain item count',()=>{
  const {state,result}=setup(ops);
  for(const view of ['deleted','completed','conflicts','calendar','settings','perspective:x'])expect(scopeCounts(state,result,view)).toBeNull();
 });
 it('counts overdue tasks in each scope and nothing else',()=>{
  const {state,result}=setup([...ops,
   task('late',{kind:'project',id:'p'},{rank:'c',dueAt:'2026-10-18T17:00'}),
   task('late-parent',{kind:'project',id:'q'},{dueAt:'2026-10-19T08:00'}),task('late-child',{kind:'task',id:'late-parent'}),
   task('soon',{kind:'project',id:'q'},{dueAt:'2026-10-19T12:01'}),
   task('late-done',{kind:'project',id:'p'},{dueAt:'2026-10-01T09:00',status:'completed'}),
   task('late-inbox',{kind:'inbox'},{dueAt:'2026-10-10T09:00',flagged:true}),{op:'tagAdd',taskId:'late',tagId:'t'}]);
  expect(scopeOverdue(state,result,'project:p',now)).toBe(1);
  expect(scopeOverdue(state,result,'project:q',now)).toBe(1);
  expect(scopeOverdue(state,result,'folder:f',now)).toBe(2);
  expect(scopeOverdue(state,result,'inbox',now)).toBe(1);
  expect(scopeOverdue(state,result,'flagged',now)).toBe(1);
  expect(scopeOverdue(state,result,'tag:t',now)).toBe(1);
  expect(scopeOverdue(state,result,'perspective:x',now)).toBeNull();
  expect(isOverdue(state.entities.task['late-done'],now)).toBe(false);
  expect(overdueCount(state,['late','soon','late-done','missing'],now)).toBe(1);
 });
});
