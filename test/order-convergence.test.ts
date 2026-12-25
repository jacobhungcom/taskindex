import { expect, it } from 'vitest';
import { applyInPlace, replay } from '../src/core/state';
import { canonical } from '../src/core/canonical';
import { nextOccurrenceOps } from '../src/core/repeat';
import type { Entity, Op, State } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const tx=(id:string,parents:string[],hlc:string,ops:Op[]):StoredTransaction=>({id,parents,hlc,seq:0,deviceId:id,receivedAt:'',payload:{v:1,ops}});
function* orders(log:StoredTransaction[],prefix:StoredTransaction[]=[]):Generator<StoredTransaction[]> {
 if(!log.length){yield prefix;return;}
 const done=new Set(prefix.map(t=>t.id));
 for(const t of log)if(t.parents.every(p=>done.has(p)))yield* orders(log.filter(x=>x!==t),[...prefix,{...t,seq:prefix.length+1}]);
}
const view=(s:State)=>canonical(Object.fromEntries((['task','folder','tag'] as Entity[]).map(entity=>[entity,Object.fromEntries(Object.values(s.entities[entity]).map(item=>[item.id,{fields:Object.fromEntries(Object.entries(item.fields).map(([k,v])=>[k,v.value])),tags:item.tags,deleted:item.deleted}]))])));

it('converges for every legal order of three-way task, folder and tag cycles, including HLC ties',()=>{
 const entities=['task','folder','tag'] as const,ids=['a','b','c'];
 const base=tx('base',[],'1',entities.flatMap(entity=>ids.map(id=>({op:'create',entity,id,fields:entity==='task'?{location:{kind:'inbox'}}:{}} as Op))));
 const moves=ids.map((id,i)=>tx(`move-${id}`,['base'],i===0?'3':'2',entities.map(entity=>({op:'set',entity,id,field:entity==='task'?'location':'parentId',value:entity==='task'?{kind:'task',id:ids[(i+1)%3]}:ids[(i+1)%3]}))));
 let reference:string|undefined;
 for(const log of orders([base,...moves])){
  const full=replay(log),incremental=replay([]);for(const t of log)applyInPlace(incremental,t);
  expect(canonical(incremental)).toBe(canonical(full));
  reference??=view(full);expect(view(full)).toBe(reference);
  expect(full.entities.task.b.fields.location.value).toEqual({kind:'inbox'});
  expect(full.entities.folder.b.fields.parentId).toBeUndefined();
  expect(full.entities.tag.b.fields.parentId).toBeUndefined();
 }
});
it('retains a concurrent unobserved add, enumerating every legal order and every incremental prefix',()=>{
 const base=tx('base',[],'1',[{op:'create',entity:'task',id:'a',fields:{}}]);
 const log=[base,tx('add-one',['base'],'3',[{op:'tagAdd',taskId:'a',tagId:'x'}]),tx('add-two',['base'],'2',[{op:'tagAdd',taskId:'a',tagId:'x'}]),tx('remove',['add-one'],'4',[{op:'tagRemove',taskId:'a',tagId:'x'}])];
 for(const ordered of orders(log)){
  const incremental=replay([]);
  for(let i=0;i<ordered.length;i++){
   applyInPlace(incremental,ordered[i]);expect(canonical(incremental)).toBe(canonical(replay(ordered.slice(0,i+1))));
  }
  expect(incremental.entities.task.a.tags).toEqual(['x']);
 }
});
it('applies add/remove/add operations in payload order within one transaction',()=>{
 for(const ops of [['tagAdd','tagRemove'],['tagAdd','tagRemove','tagAdd']] as const){
  const s=replay([{...tx('base',[],'1',[{op:'create',entity:'task',id:'a',fields:{}},...ops.map(op=>({op,taskId:'a',tagId:'x'}))]),seq:1}]);
  expect(s.entities.task.a.tags).toEqual(ops.length===2?[]:['x']);
 }
});
it('breaks equal earliest repeat dates by HLC then transaction id, for every legal order',()=>{
 const base=tx('base',[],'1',[{op:'create',entity:'task',id:'a',fields:{dueAt:'2026-11-01T10:00',repeat:{series:'a',occurrence:0,method:'fromCompletion',rule:{freq:'daily',interval:1}}}}]);
 base.seq=1;
 const generated=nextOccurrenceOps(replay([base]),'a','2026-11-02T10:00','2026-11-02T10:00');
 for(const clock of ['2','3']){
  for(const log of orders([base,tx('left',['base'],'2',generated),tx('right',['base'],clock,generated)])){
   const s=replay(log);expect(s.entities.task['a~1'].fields.dueAt.txId).toBe('right');
   const incremental=replay([]);for(const t of log)applyInPlace(incremental,t);
   expect(canonical(incremental)).toBe(canonical(s));
  }
 }
});

it('falls back to an older move and reconsiders rejected moves when a later move opens the cycle',()=>{
 const base=tx('base',[],'1',['a','b','c'].map(id=>({op:'create',entity:'task',id,fields:{location:{kind:'inbox'}}})));
 const move=(id:string,parents:string[],hlc:string,task:string,parent:string|null)=>tx(id,parents,hlc,[{op:'set',entity:'task',id:task,field:'location',value:parent?{kind:'task',id:parent}:{kind:'inbox'}}]);
 const log=[base,move('older',['base'],'2','a','c'),move('newer',['older'],'5','a','b'),move('opposite',['base'],'6','b','a')];
 for(const ordered of orders(log)){
  const s=replay(ordered);expect(s.entities.task.a.fields.location.value).toEqual({kind:'task',id:'c'});
  const opening={...move('open',['newer','opposite'],'7','b',null),seq:5};
  applyInPlace(s,opening);
  expect(s.entities.task.a.fields.location.value).toEqual({kind:'task',id:'b'});
  expect(s.conflicts.some(c=>c.reason==='移動會形成迴圈')).toBe(false);
  expect(canonical(s)).toBe(canonical(replay([...ordered,opening])));
 }
});

it('removes all observed tokens through transitive parents without consuming a concurrent add',()=>{
 const base=tx('base',[],'1',[{op:'create',entity:'task',id:'a',fields:{}}]);
 const add=(id:string)=>tx(id,['base'],'2',[{op:'tagAdd',taskId:'a',tagId:'x'}]);
 const log=[base,add('one'),add('two'),tx('merge',['one','two'],'3',[]),tx('remove',['merge'],'4',[{op:'tagRemove',taskId:'a',tagId:'x'}])];
 for(const ordered of orders(log))expect(replay(ordered).entities.task.a.tags).toEqual([]);
 for(const ordered of orders([...log,add('three')]))expect(replay(ordered).entities.task.a.tags).toEqual(['x']);
});

it('matches the full greedy materializer for low-clock writes, same-transaction moves and reopened cycles',()=>{
 const base=tx('base',[],'5',['a','b','c'].map(id=>({op:'create',entity:'task',id,fields:{location:{kind:'inbox'}}})));
 const log=[base,
  tx('low',['base'],'2',[{op:'set',entity:'task',id:'a',field:'location',value:{kind:'task',id:'b'}}]),
  tx('cycle',['low'],'7',[{op:'set',entity:'task',id:'a',field:'location',value:{kind:'task',id:'b'}},{op:'set',entity:'task',id:'b',field:'location',value:{kind:'task',id:'a'}}]),
  tx('open',['cycle'],'8',[{op:'set',entity:'task',id:'b',field:'location',value:{kind:'inbox'}}]),
  tx('multi',['open'],'9',[{op:'set',entity:'task',id:'c',field:'location',value:{kind:'task',id:'a'}},{op:'set',entity:'task',id:'a',field:'location',value:{kind:'task',id:'c'}},{op:'set',entity:'task',id:'c',field:'location',value:{kind:'inbox'}}])];
 const fast=replay([]),slow=replay([]);
 for(const [i,t] of log.entries()){
  const numbered={...t,seq:i+1};
  slow.blockedMoves.task=true; // Force the full reference path, bypassing the optimization only.
  applyInPlace(fast,numbered);applyInPlace(slow,numbered);
  const withoutCache=({blockedMoves,...state}:State)=>canonical(state);
  expect(withoutCache(fast)).toBe(withoutCache(slow));
 }
 expect(fast.entities.task.a.fields.location.value).toEqual({kind:'task',id:'c'});
});

it('replays 20,000 location transactions across 500 tasks within two seconds',()=>{
 const log:StoredTransaction[]=Array.from({length:20_000},(_,i)=>({...tx(`tx-${i}`,i?[`tx-${i-1}`]:[],String(1_760_780_000_000+i),i<500?
  [{op:'create',entity:'task',id:`task-${i}`,fields:{name:`task-${i}`,location:{kind:'inbox'}}}]:
  [{op:'set',entity:'task',id:`task-${i%500}`,field:'location',value:i%2?{kind:'project',id:'p'}:{kind:'inbox'}}]),seq:i+1}));
 const start=performance.now(),s=replay(log),elapsed=performance.now()-start;
 expect(Object.keys(s.entities.task)).toHaveLength(500);
 expect(s.entities.task['task-499'].fields.location.txId).toBe('tx-19999');
 expect(elapsed).toBeLessThan(2000);
 console.log(`CORE_PERF_MOVES_20000_MS=${elapsed.toFixed(1)}`);
});
