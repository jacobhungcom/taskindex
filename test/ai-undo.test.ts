import { describe, expect, it } from 'vitest';
import { applyInPlace, replay } from '../src/core/state';
import { aiBatchList, trackBatch, undoPlan, undoRequestId, type BatchIndex } from '../src/core/ai-undo';
import type { StoredTransaction } from '../src/protocol';
import { validatePayload } from '../src/core/payload';
let seq=0;
const tx=(id:string,parents:string[],ops:unknown[],requestId?:string,deviceId='me'):StoredTransaction=>({seq:++seq,id,parents,hlc:`${String(1760780000000+seq).padStart(13,'0')}.0000.${deviceId}`,deviceId,requestId,receivedAt:'2026-11-12T06:00:00Z',payload:{v:1,ops}});
// Replays transactions the way a host does: track, then apply.
const run=(log:StoredTransaction[])=>{const index:BatchIndex=new Map(),state=replay([]);for(const t of log){trackBatch(index,state,t);applyInPlace(state,t);}return {index,state};};
const set=(entity:string,id:string,field:string,value:unknown)=>({op:'set',entity,id,field,value});
const create=(entity:string,id:string,fields:Record<string,unknown>)=>({op:'create',entity,id,fields});
const base=()=>{seq=0;return tx('base',[],[create('task','own',{name:'退租押金',location:{kind:'inbox'},dueAt:'2026-11-18T17:00'}),create('task','report',{name:'電子報告',location:{kind:'inbox'}})]);};
describe('AI batch undo',()=>{
 it('deletes what the batch created and restores fields it changed',()=>{
  const b=base(),ai=tx('ai1',['base'],[create('project','move',{name:'搬家'}),create('task','find',{name:'找搬家公司',location:{kind:'project',id:'move'}}),set('task','own','dueAt','2026-11-20T17:00'),{op:'tagAdd',taskId:'own',tagId:'phone'}],'grok:1','grok');
  const {index,state}=run([b,ai]);const plan=undoPlan(state,index,'grok:1');
  expect(plan.ops).toContainEqual({op:'delete',entity:'project',id:'move'});expect(plan.ops).toContainEqual({op:'delete',entity:'task',id:'find'});
  expect(plan.ops).toContainEqual({op:'set',entity:'task',id:'own',field:'dueAt',value:'2026-11-18T17:00'});
  expect(plan.ops).toContainEqual({op:'tagRemove',taskId:'own',tagId:'phone'});
  const undo=tx('u1',['ai1'],plan.ops,undoRequestId(index,'grok:1'));
  const after=run([b,ai,undo]);
  expect(after.state.entities.project.move.deleted).toBe(true);expect(after.state.entities.task.own.fields.dueAt.value).toBe('2026-11-18T17:00');expect(after.state.entities.task.own.tags).toEqual([]);
  expect(aiBatchList(after.index,d=>d==='grok','2026-11-12')[0].undone).toBe(true);
 });
 it('a field the batch set for the first time goes back to a valid empty value',()=>{
  const b=base(),ai=tx('ai1',['base'],[set('task','report','flagged',true),set('task','report','dueAt','2026-11-20T17:00'),set('task','report','note','AI note')],'grok:1','grok');
  const {index,state}=run([b,ai]);const plan=undoPlan(state,index,'grok:1');
  expect(plan.ops).toEqual(expect.arrayContaining([set('task','report','flagged',false),set('task','report','dueAt',null),set('task','report','note','')]));
  expect(validatePayload({v:1,ops:plan.ops})).toBe(true);
 });
 it('skips a field you changed afterwards and reports it',()=>{
  const b=base(),ai=tx('ai1',['base'],[set('task','own','dueAt','2026-11-20T17:00'),set('task','report','name','電子報告 v2')],'grok:1','grok'),mine=tx('m1',['ai1'],[set('task','own','dueAt','2026-11-25T17:00')]);
  const {index,state}=run([b,ai,mine]);const plan=undoPlan(state,index,'grok:1');
  expect(plan.skipped).toEqual([{entity:'task',id:'own',field:'dueAt'}]);expect(plan.ops).toEqual([set('task','report','name','電子報告')]);
 });
 it('keeps an AI project that holds your task, and your task stays',()=>{
  const b=base(),ai=tx('ai1',['base'],[create('project','move',{name:'搬家'}),create('task','find',{name:'找搬家公司',location:{kind:'project',id:'move'}})],'grok:1','grok');
  const mine=tx('m1',['ai1'],[create('task','box',{name:'訂紙箱',location:{kind:'project',id:'move'}}),set('task','own','location',{kind:'project',id:'move'})]);
  const {index,state}=run([b,ai,mine]);const plan=undoPlan(state,index,'grok:1');
  expect(plan.ops).toEqual([{op:'delete',entity:'task',id:'find'}]);expect(plan.kept).toBe(1);
 });
 it('a task the batch itself moved into its project goes back and the project is deleted',()=>{
  const b=base(),ai=tx('ai1',['base'],[create('project','move',{name:'搬家'}),set('task','own','location',{kind:'project',id:'move'})],'grok:1','grok');
  const {index,state}=run([b,ai]);const plan=undoPlan(state,index,'grok:1');
  expect(plan.ops).toContainEqual({op:'delete',entity:'project',id:'move'});expect(plan.ops).toContainEqual(set('task','own','location',{kind:'inbox'}));
 });
 it('restores what the batch deleted and completed',()=>{
  const b=base(),ai=tx('ai1',['base'],[{op:'delete',entity:'task',id:'report'},set('task','own','status','completed'),set('task','own','completedAt','2026-11-12T14:00')],'grok:1','grok');
  const {index,state}=run([b,ai]);const plan=undoPlan(state,index,'grok:1');
  expect(plan.ops).toContainEqual({op:'restore',entity:'task',id:'report'});expect(plan.ops).toContainEqual(set('task','own','status','active'));expect(validatePayload({v:1,ops:plan.ops})).toBe(true);expect(plan.ops).toContainEqual(set('task','own','completedAt',null));
 });
 it('undoing the undo brings the batch back, and the list follows the chain',()=>{
  const b=base(),ai=tx('ai1',['base'],[create('task','find',{name:'找搬家公司',location:{kind:'inbox'}}),set('task','own','dueAt','2026-11-20T17:00')],'grok:1','grok');
  let r=run([b,ai]);const u1=tx('u1',['ai1'],undoPlan(r.state,r.index,'grok:1').ops,undoRequestId(r.index,'grok:1'));
  r=run([b,ai,u1]);expect(undoPlan(r.state,r.index,'grok:1').deleted).toBe(0);const u2=tx('u2',['u1'],undoPlan(r.state,r.index,'grok:1').ops,undoRequestId(r.index,'grok:1'));
  expect(u2.requestId).toBe('undo:undo:grok:1');
  r=run([b,ai,u1,u2]);
  expect(r.state.entities.task.find.deleted).toBe(false);expect(r.state.entities.task.own.fields.dueAt.value).toBe('2026-11-20T17:00');
  const list=aiBatchList(r.index,d=>d==='grok','2026-11-12');expect(list).toHaveLength(1);expect(list[0].undone).toBe(false);expect(list[0].counts).toEqual({created:1,completed:0,deleted:0,changed:1});
  expect(undoPlan(r.state,r.index,'grok:1').deleted).toBe(1);
 });
 it('lists only AI batches in the last 30 days',()=>{
  const b=base(),ai=tx('ai1',['base'],[set('task','own','name','x')],'grok:1','grok'),web=tx('w1',['ai1'],[set('task','own','name','y')],'web:1','me');
  const {index}=run([b,ai,web]);
  expect(aiBatchList(index,d=>d==='grok','2026-11-12').map(x=>x.batch.requestId)).toEqual(['grok:1']);
  expect(aiBatchList(index,d=>d==='grok','2026-12-20')).toHaveLength(0);
 });
});
