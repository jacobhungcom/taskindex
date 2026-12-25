import { describe,expect,it } from 'vitest';
import { replay, applyInPlace } from '../src/core/state';
import { History, inverseOps } from '../src/web/history';
import type { Op, State } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

let seq=1;
const tx=(ops:Op[],parents:string[]):StoredTransaction=>({id:`t${++seq}`,seq,parents,hlc:`${1760780000000+seq}.0000.dev`,deviceId:'dev',receivedAt:'',payload:{v:1,ops}});
function world(){seq=1;const base:StoredTransaction={id:'t1',seq:1,parents:[],hlc:'1760780000001.0000.dev',deviceId:'dev',receivedAt:'',payload:{v:1,ops:[
 {op:'create',entity:'tag',id:'home',fields:{name:'Home'}},
 {op:'create',entity:'task',id:'a',fields:{name:'Pay rent',location:{kind:'inbox'},flagged:false}}]}};
 const state=replay([base]);let last='t1';
 const apply=(ops:Op[])=>{const t=tx(ops,[last]);applyInPlace(state,t);last=t.id;};
 return {state,apply};}
const name=(s:State,id:string)=>s.entities.task[id]?.fields.name?.value;

describe('undo and redo',()=>{
 it('reverses edits, creates, deletes and tags, newest first',()=>{
  const {state}=world();
  expect(inverseOps(state,[{op:'set',entity:'task',id:'a',field:'name',value:'X'},{op:'set',entity:'task',id:'a',field:'name',value:'Y'}])).toEqual([{op:'set',entity:'task',id:'a',field:'name',value:'Pay rent'}]);
  expect(inverseOps(state,[{op:'create',entity:'task',id:'b',fields:{name:'New',location:{kind:'inbox'}}}])).toEqual([{op:'delete',entity:'task',id:'b'}]);
  expect(inverseOps(state,[{op:'delete',entity:'task',id:'a'}])).toEqual([{op:'restore',entity:'task',id:'a'}]);
  expect(inverseOps(state,[{op:'tagAdd',taskId:'a',tagId:'home'}])).toEqual([{op:'tagRemove',taskId:'a',tagId:'home'}]);
  // A field that never had a value and cannot be null (dueAt can) is restored to null.
  expect(inverseOps(state,[{op:'set',entity:'task',id:'a',field:'dueAt',value:'2026-10-23T17:00'}])).toEqual([{op:'set',entity:'task',id:'a',field:'dueAt',value:null}]);
 });
 it('walks back and forth through a history',()=>{
  const {state,apply}=world(),h=new History();
  const edit=(ops:Op[],label:string)=>{h.record(state,ops,label);apply(ops);};
  edit([{op:'set',entity:'task',id:'a',field:'name',value:'Pay rent today'}],'rename');
  edit([{op:'create',entity:'task',id:'b',fields:{name:'Call bank',location:{kind:'inbox'}}},{op:'tagAdd',taskId:'b',tagId:'home'}],'create');
  let entry=h.undo(state)!;apply(entry.undo);expect(state.entities.task.b.deleted).toBe(true);
  entry=h.undo(state)!;apply(entry.undo);expect(name(state,'a')).toBe('Pay rent');
  expect(h.canUndo).toBe(false);
  entry=h.redo(state)!;apply(entry.undo);expect(name(state,'a')).toBe('Pay rent today');
  entry=h.redo(state)!;apply(entry.undo);expect(state.entities.task.b.deleted).toBe(false);expect(state.entities.task.b.tags).toEqual(['home']);
  expect(h.canRedo).toBe(false);
  // A new edit after undo drops the redo branch.
  entry=h.undo(state)!;apply(entry.undo);edit([{op:'set',entity:'task',id:'a',field:'flagged',value:true}],'flag');expect(h.canRedo).toBe(false);
 });
});
