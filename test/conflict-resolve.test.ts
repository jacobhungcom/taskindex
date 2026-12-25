import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { conflictAction, conflictKeepAllOps, conflictOps } from '../src/core/settings';
import type { StoredTransaction } from '../src/protocol';
const t=(seq:number,id:string,parents:string[],hlc:string,ops:unknown[]):StoredTransaction=>({seq,id,parents,hlc,deviceId:'dev',receivedAt:'',payload:{v:1,ops}});
const base=t(1,'base',[],'1760780000000.0000.dev',[{op:'create',entity:'task',id:'a',fields:{name:'Original',location:{kind:'inbox'}}},{op:'create',entity:'task',id:'b',fields:{name:'B task',location:{kind:'inbox'}}}]);
const one=t(2,'one',['base'],'1760780000001.0000.a',[{op:'set',entity:'task',id:'a',field:'name',value:'A'},{op:'tagAdd',taskId:'a',tagId:'x'}]);
const two=t(3,'two',['base'],'1760780000002.0000.b',[{op:'set',entity:'task',id:'a',field:'name',value:'B'},{op:'tagRemove',taskId:'a',tagId:'x'}]);
const merge=(seq:number,id:string,ops:unknown[],parents=['one','two'])=>t(seq,id,parents,`176078000000${seq}.0000.c`,ops);
describe('conflict resolution',()=>{
 it('keep writes the current value and the conflict goes away',()=>{
  const s=replay([base,one,two]);const i=s.conflicts.findIndex(c=>c.field==='name');
  expect(s.entities.task.a.fields.name.value).toBe('B');
  const ops=conflictOps(s,i,'keep');expect(ops).toEqual([{op:'set',entity:'task',id:'a',field:'name',value:'B'}]);
  const after=replay([base,one,two,merge(4,'keep',ops)]);
  expect(after.conflicts.some(c=>c.field==='name')).toBe(false);expect(after.entities.task.a.fields.name.value).toBe('B');
 });
 it('other writes the losing value',()=>{
  const s=replay([base,one,two]);const i=s.conflicts.findIndex(c=>c.field==='name');
  const after=replay([base,one,two,merge(4,'other',conflictOps(s,i,'other'))]);
  expect(after.entities.task.a.fields.name.value).toBe('A');expect(after.conflicts.some(c=>c.field==='name')).toBe(false);
 });
 it('a write that saw only one side keeps the conflict',()=>{
  const after=replay([base,one,two,merge(4,'late',[{op:'set',entity:'task',id:'a',field:'name',value:'Z'}],['two'])]);
  expect(after.conflicts.some(c=>c.field==='name')).toBe(true);
 });
 it('settles tag conflicts both ways',()=>{
  const s=replay([base,one,two]);const i=s.conflicts.findIndex(c=>c.field==='tag:x');
  expect(i).toBeGreaterThan(-1);
  const keep=replay([base,one,two,merge(4,'k',conflictOps(s,i,'keep'))]);expect(keep.conflicts.some(c=>c.field==='tag:x')).toBe(false);expect(keep.entities.task.a.tags).toEqual(s.entities.task.a.tags);
  const other=replay([base,one,two,merge(4,'o',conflictOps(s,i,'other'))]);expect(other.conflicts.some(c=>c.field==='tag:x')).toBe(false);expect(other.entities.task.a.tags.includes('x')).toBe(!s.entities.task.a.tags.includes('x'));
 });
 it('keep all settles every conflict in one transaction',()=>{
  const s=replay([base,one,two]);expect(s.conflicts.length).toBe(2);
  expect(replay([base,one,two,merge(4,'all',conflictKeepAllOps(s))]).conflicts).toHaveLength(0);
 });
 it('deleted target only acknowledges, missing target has no action',()=>{
  const del=merge(4,'del',[{op:'delete',entity:'task',id:'a'}],['two']);
  const s=replay([base,one,two,del]);const c=s.conflicts.find(x=>x.field==='name')!;
  expect(conflictAction(s,c)).toBe('ack');expect(conflictOps(s,s.conflicts.indexOf(c),'other')).toEqual([]);
  const ghost=replay([base,t(2,'g',['base'],'1760780000001.0000.a',[{op:'set',entity:'task',id:'nope',field:'name',value:'?'}])]);
  expect(conflictAction(ghost,ghost.conflicts[0])).toBeNull();expect(conflictKeepAllOps(ghost)).toEqual([]);
 });
});
