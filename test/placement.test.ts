import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { placementRank } from '../src/core/placement';
import { rankBetween } from '../src/core/rank';
import type { Entity, Location, Op, State } from '../src/core/types';

const inbox:Location={kind:'inbox'};
const state=(ops:Op[]):State=>replay([{seq:1,id:'seed',deviceId:'dev',requestId:null,hlc:'1',parents:[],receivedAt:'',payload:{v:1,ops}}]);
const create=(entity:Entity,id:string,fields:Record<string,unknown>):Op=>({op:'create',entity,id,fields});

describe('placement',()=>{
  it.each([
    ['task','location',inbox],['project','folderId',null],['folder','parentId',null],['tag','parentId',null]
  ] as const)('%s uses its container, excludes deleted siblings and includes completed siblings',(entity,field,container)=>{
    const first=rankBetween(null,null);
    const s=state([
      create(entity,'a',{[field]:container,rank:first,...(entity==='task'||entity==='project'?{status:'completed'}:{})}),
      ...(entity==='task'||entity==='project'?[create(entity,'other',{[field]:entity==='task'?{kind:'project',id:'p'}:'p'})]:[]),
      create(entity,'deleted',{[field]:container}),
      {op:'delete',entity,id:'deleted'}
    ]);
    expect(placementRank(s,{entity,id:'new',container})).toBe(rankBetween(first,null));
    expect(placementRank(state([]),{entity,id:'new',container})).toBe(rankBetween(null,null));
    expect(placementRank(state([create(entity,'legacy',{[field]:container})]),{entity,id:'new',container})).toBeUndefined();
  });
  it('respects nested task and entity containers',()=>{
    for(const [entity,field,container] of [
      ['task','location',{kind:'task',id:'parent'}],['task','location',{kind:'project',id:'p'}],
      ['project','folderId','folder'],['folder','parentId','folder'],['tag','parentId','tag']
    ] as const){
      const rank=rankBetween(null,null);
      const s=state([create(entity,'a',{[field]:container,rank})]);
      expect(placementRank(s,{entity,id:'new',container})).toBe(rankBetween(rank,null));
    }
  });
  it('moves before, after and to tail, excluding itself',()=>{
    const a=rankBetween(null,null),b=rankBetween(a,null);
    const s=state([create('task','a',{location:inbox,rank:a}),create('task','b',{location:inbox,rank:b})]);
    expect(placementRank(s,{entity:'task',id:'moving',container:inbox,before:'b'})).toBe(rankBetween(a,b));
    expect(placementRank(s,{entity:'task',id:'moving',container:inbox,after:'a'})).toBe(rankBetween(a,b));
    expect(placementRank(s,{entity:'task',id:'b',container:inbox})).toBe(rankBetween(a,null));
    expect(()=>placementRank(s,{entity:'task',id:'a',container:inbox,before:'b',after:'b'})).toThrow('Choose');
    expect(()=>placementRank(s,{entity:'task',id:'x',container:{kind:'project',id:'p'},before:'a'})).toThrow('Sibling not found');
    const legacy=state([create('task','a',{location:inbox}),create('task','b',{location:inbox,rank:b})]);
    expect(()=>placementRank(legacy,{entity:'task',id:'x',container:inbox,after:'b'})).toThrow('Sibling has no rank');
  });
  it('puts new top-level tasks first, below no ranked sibling',()=>{
    const a=rankBetween(null,null),b=rankBetween(a,null);
    const s=state([create('task','b',{location:inbox,rank:b}),create('task','a',{location:inbox,rank:a}),create('task','legacy',{location:inbox})]);
    const first=placementRank(s,{entity:'task',id:'new',container:inbox,at:'start'})!;
    expect(first<a).toBe(true);
    expect(placementRank(state([]),{entity:'task',id:'new',container:inbox,at:'start'})).toBe(rankBetween(null,null));
    expect(placementRank(state([create('task','legacy',{location:inbox})]),{entity:'task',id:'new',container:inbox,at:'start'})).toBe(rankBetween(null,null));
    expect(()=>placementRank(s,{entity:'task',id:'new',container:inbox,at:'start',after:'a'})).toThrow('Choose at');
  });
});
