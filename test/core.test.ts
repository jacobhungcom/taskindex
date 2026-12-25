import { describe, expect, it } from 'vitest';
import { apply, frontier, query, replay, stableStringify, tagDescendants } from '../src/core/state';
import { acceptableHlc, MAX_HLC_FUTURE_MS, nextHlc, parseHlc, selectHlc } from '../src/core/hlc';
import { validatePayload } from '../src/core/payload';
import { rankBetween, rankSequence, sortSiblings } from '../src/core/rank';
import type { StoredTransaction } from '../src/protocol';
const t = (seq:number,id:string,parents:string[],hlc:string,ops:unknown[]):StoredTransaction => ({seq,id,parents,hlc,deviceId:'dev',receivedAt:'',payload:{v:1,ops}});
const coreSources=(import.meta as ImportMeta & {glob:(pattern:string,options:object)=>Record<string,string>}).glob('../src/core/*.ts',{query:'?raw',import:'default',eager:true});
const create=t(1,'base',[],'1760780000000.0000.dev',[{op:'create',entity:'task',id:'a',fields:{name:'Original',location:{kind:'inbox'}}}]);
const a=t(2,'a',['base'],'1760780000001.0000.a',[{op:'set',entity:'task',id:'a',field:'name',value:'A'}]);
const b=t(3,'b',['base'],'1760780000002.0000.b',[{op:'set',entity:'task',id:'a',field:'name',value:'B'}]);
const c=t(4,'c',['a'],'1760780000003.0000.c',[{op:'set',entity:'task',id:'a',field:'note',value:'C'}]);
describe('core',()=>{
 it('includes three nested tag levels and excludes deleted child branches',()=>{
  const s=replay([t(1,'tags',[],'1',[
   {op:'create',entity:'tag',id:'root',fields:{name:'Root'}},
   {op:'create',entity:'tag',id:'child',fields:{name:'Child',parentId:'root'}},
   {op:'create',entity:'tag',id:'grandchild',fields:{name:'Grandchild',parentId:'child'}},
   {op:'create',entity:'task',id:'a',fields:{name:'A'}},
   {op:'create',entity:'task',id:'b',fields:{name:'B'}},
   {op:'create',entity:'task',id:'c',fields:{name:'C'}},
   {op:'tagAdd',taskId:'a',tagId:'root'},
   {op:'tagAdd',taskId:'b',tagId:'child'},
   {op:'tagAdd',taskId:'c',tagId:'grandchild'},
  ])]);
  expect([...tagDescendants(s,'root')]).toEqual(['root','child','grandchild']);
  expect(query(s,{tagId:'root'}).map(x=>x.id)).toEqual(['a','b','c']);
  const deleted=apply(s,t(2,'delete-child',['tags'],'2',[{op:'delete',entity:'tag',id:'child'}]));
  expect([...tagDescendants(deleted,'root')]).toEqual(['root']);
  expect(query(deleted,{tagId:'root'}).map(x=>x.id)).toEqual(['a']);
 });
 it('generates deterministic bounded ranks and orders legacy siblings by creation seq',()=>{
  expect(rankBetween(null,null)).toBe(rankBetween(null,null));
  let after=rankBetween(null,null);for(let i=0;i<1000;i++){const next=rankBetween(null,after);expect(next<after).toBe(true);expect(next.length).toBeLessThanOrEqual(20);after=next;}
  const list=rankSequence(4);expect(list).toEqual([...list].sort());
  const s=replay([t(1,'one',[],'1',[{op:'create',entity:'task',id:'z',fields:{name:'old'}}]),t(2,'two',['one'],'2',[{op:'create',entity:'task',id:'a',fields:{name:'new',rank:list[0]}}]),t(3,'three',['two'],'3',[{op:'create',entity:'task',id:'b',fields:{name:'old2'}}])]);
  expect(sortSiblings(Object.values(s.entities.task)).map(x=>x.id)).toEqual(['a','z','b']);
 });
 it('rejects self, ancestor, folder and tag cycles including concurrent moves',()=>{
  const log=[t(1,'base',[],'1',[{op:'create',entity:'task',id:'a',fields:{location:{kind:'inbox'}}},{op:'create',entity:'task',id:'b',fields:{location:{kind:'inbox'}}},{op:'create',entity:'folder',id:'f',fields:{}},{op:'create',entity:'folder',id:'g',fields:{}},{op:'create',entity:'tag',id:'x',fields:{}},{op:'create',entity:'tag',id:'y',fields:{}}]),t(2,'left',['base'],'2',[{op:'set',entity:'task',id:'a',field:'location',value:{kind:'task',id:'b'}},{op:'set',entity:'folder',id:'f',field:'parentId',value:'g'},{op:'set',entity:'tag',id:'x',field:'parentId',value:'y'}]),t(3,'right',['base'],'3',[{op:'set',entity:'task',id:'b',field:'location',value:{kind:'task',id:'a'}},{op:'set',entity:'folder',id:'g',field:'parentId',value:'f'},{op:'set',entity:'tag',id:'y',field:'parentId',value:'x'}]),t(4,'self',['left','right'],'4',[{op:'set',entity:'task',id:'a',field:'location',value:{kind:'task',id:'a'}}])];
  const s=replay(log);expect(s.conflicts.filter(x=>x.reason==='移動會形成迴圈')).toHaveLength(4);expect(s.entities.task.a.fields.location.value).toEqual({kind:'inbox'});expect(s.entities.task.b.fields.location.value).toEqual({kind:'task',id:'a'});expect(s.entities.folder.f.fields.parentId).toBeUndefined();expect(s.entities.folder.g.fields.parentId.value).toBe('f');expect(s.entities.tag.x.fields.parentId).toBeUndefined();expect(s.entities.tag.y.fields.parentId.value).toBe('x');
 });
 it('is deterministic across full replay and incremental apply',()=>{const log=[create,a,b,c];const x=JSON.stringify(replay(log));expect(x).toBe(JSON.stringify(replay(log)));let y=replay(log.slice(0,2));for(const tx of log.slice(2))y=apply(y,tx);expect(x).toBe(JSON.stringify(y));expect(frontier(replay(log))).toEqual(['b','c']);});
 it('records only concurrent field writes',()=>{const s=replay([create,a,b]);expect(s.entities.task.a.fields.name.value).toBe('B');expect(s.conflicts).toHaveLength(1);expect(replay([create,a,t(3,'later',['a'],'1760780000000.0000.z',[{op:'set',entity:'task',id:'a',field:'name',value:'Later'}])]).conflicts).toHaveLength(0);});
 it('does not report equal concurrent values',()=>{const one=t(2,'one',['base'],'1760780000001.0000.a',[{op:'set',entity:'task',id:'a',field:'location',value:{kind:'project',id:'p'}}]);const two=t(3,'two',['base'],'1760780000002.0000.b',[{op:'set',entity:'task',id:'a',field:'location',value:{id:'p',kind:'project'}}]);const s=replay([create,one,two]);expect(s.conflicts).toHaveLength(0);expect(s.entities.task.a.fields.location.txId).toBe('two');});
 it('keeps a whole winning location',()=>{const s=replay([create,t(2,'move1',['base'],'1760780000001.0000.a',[{op:'set',entity:'task',id:'a',field:'location',value:{kind:'project',id:'p'}}]),t(3,'move2',['base'],'1760780000002.0000.b',[{op:'set',entity:'task',id:'a',field:'location',value:{kind:'task',id:'b'}}])]);expect(s.entities.task.a.fields.location.value).toEqual({kind:'task',id:'b'});});
 it('handles tags, delete and restore',()=>{const s=replay([create,t(2,'add',['base'],'1760780000001.0000.a',[{op:'tagAdd',taskId:'a',tagId:'x'},{op:'tagAdd',taskId:'a',tagId:'y'}]),t(3,'remove',['base'],'1760780000002.0000.b',[{op:'tagRemove',taskId:'a',tagId:'x'}]),t(4,'del',['add','remove'],'1760780000003.0000.a',[{op:'delete',entity:'task',id:'a'}]),t(5,'restore',['del'],'1760780000004.0000.a',[{op:'restore',entity:'task',id:'a'}])]);expect(s.entities.task.a.tags).toEqual(['x','y']);expect(query(s,{})).toHaveLength(1);expect(s.conflicts.some(x=>x.field==='tag:x')).toBe(true);});
 it('rejects Object.prototype keys as IDs anywhere in a payload',()=>{for(const bad of ['__proto__','constructor','hasOwnProperty']){expect(validatePayload({v:1,ops:[{op:'create',entity:'task',id:bad,fields:{name:'x'}}]})).toBe(false);expect(validatePayload({v:1,ops:[{op:'tagAdd',taskId:'t',tagId:bad}]})).toBe(false);expect(validatePayload({v:1,ops:[{op:'set',entity:'task',id:'t',field:'location',value:{kind:'project',id:bad}}]})).toBe(false);expect(validatePayload({v:1,ops:[{op:'set',entity:'folder',id:'f',field:'parentId',value:bad}]})).toBe(false);}expect(validatePayload({v:1,ops:[{op:'create',entity:'task',id:'proto-ok',fields:{name:'x'}}]})).toBe(true);});
 it('skips unsupported ops as conflicts and validates incoming payload',()=>{const s=replay([create,t(2,'bad',['base'],'1760780000001.0000.a',[{op:'future'}])]);expect(s.conflicts[0].reason).toBe('格式不支援');expect(validatePayload({v:1,ops:[{op:'future'}]})).toBe(false);});
 it('advances HLC and rejects core forbidden APIs',()=>{expect(nextHlc('1760780000000.0003.a',1760780000000,'b')).toBe('1760780000000.0004.b');for(const source of Object.values(coreSources))expect(source).not.toMatch(/cloudflare:|from ['"]node:|Date\.now|new Date\(|Intl\b|localeCompare|Math\.random/);});
 it('replays 20,000 linked transactions across 500 tasks within two seconds',()=>{
  const log:StoredTransaction[]=[];
  for(let i=0;i<20_000;i++)log.push(t(i+1,`tx-${i}`,i?[`tx-${i-1}`]:[],'1760780000000.0000.dev',i<500?[{op:'create',entity:'task',id:`task-${i}`,fields:{name:`initial-${i}`}}]:[{op:'set',entity:'task',id:`task-${i%500}`,field:'name',value:`name-${i}`}]))
  const start=performance.now();const state=replay(log);const elapsed=performance.now()-start;
  expect(Object.keys(state.entities.task)).toHaveLength(500);expect(elapsed).toBeLessThan(2000);
  console.log(`CORE_PERF_LINEAR_20000_MS=${elapsed.toFixed(1)}`);
 });
 it('replays 1,000 branch transactions deterministically',()=>{
  const log=[create,...Array.from({length:1000},(_,i)=>t(i+2,`branch-${i}`,['base'],`176078000${String(i).padStart(4,'0')}.0000.dev`,[{op:'set',entity:'task',id:'a',field:'name',value:`branch-${i}`}]))];
  const start=performance.now();const state=replay(log);const elapsed=performance.now()-start;
  expect(state.conflicts).toHaveLength(999);expect(elapsed).toBeLessThan(2000);expect(stableStringify(state)).toBe(stableStringify(replay(log)));
  console.log(`CORE_PERF_BRANCH_1000_MS=${elapsed.toFixed(1)}`);
 });
});

it('bounds adopted clocks without changing historical replay',()=>{
 const now=1760780000000, clock=(ms:number,counter='0000')=>`${ms}.${counter}.d`;
 expect(MAX_HLC_FUTURE_MS).toBe(300000);
 expect(acceptableHlc(clock(now+300000),now)).toBe(true);
 expect(acceptableHlc(clock(now+300001),now)).toBe(false);
 for(const bad of ['1-0-device','1760780000000.0000.','1760780000000.00000.d',clock(now)+'\n',clock(now)+'x'.repeat(200)]){
  expect(parseHlc(bad)).toBeNull();expect(nextHlc(bad,now,'b')).toBe(clock(now).replace('.d','.b'));
 }
 expect(nextHlc(clock(now+3600000),now,'b')).toBe(`${now}.0000.b`);
 expect(nextHlc(clock(now+300000,'0007'),now,'b')).toBe(`${now+300000}.0008.b`);
 expect(selectHlc([clock(now+3600000),null,clock(now),clock(now+1)],now)).toBe(clock(now+1));
 expect(()=>nextHlc(clock(now,'9999'),now,'b')).toThrow('Invalid HLC');
 expect(nextHlc(null,0,'b')).toBe('0000000000000.0000.b');
 const old=t(1,'future',[],clock(now+3600000),[{op:'create',entity:'task',id:'old',fields:{name:'keep'}}]);
 expect(replay([old]).entities.task.old.fields.name.hlc).toBe(old.hlc);
});
