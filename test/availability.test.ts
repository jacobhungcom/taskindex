import { describe, expect, it } from 'vitest';
import { taskAvailability } from '../src/core/availability';
import { replay } from '../src/core/state';
import type { Entity, Location, Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const now='2026-10-19T12:00';
const create=(entity:Entity,id:string,fields:Record<string,unknown>):Op=>({op:'create',entity,id,fields:{name:id,...fields}});
const task=(id:string,location:Location,fields:Record<string,unknown>={}):Op=>create('task',id,{location,...fields});
const run=(ops:Op[])=>taskAvailability(replay([{seq:1,id:'base',deviceId:'test',parents:[],hlc:'1',receivedAt:'',payload:{v:1,ops}} as StoredTransaction]),{now});
const of=(result:ReturnType<typeof run>)=>Object.fromEntries(result.availability);
describe('taskAvailability',()=>{
 it('blocks later siblings of a sequential project and passes the state to children',()=>{
  const result=run([create('project','p',{kind:'sequential'}),
   task('a',{kind:'project',id:'p'},{rank:'a'}),task('b',{kind:'project',id:'p'},{rank:'b'}),task('b1',{kind:'task',id:'b'}),
   task('done',{kind:'project',id:'p'},{rank:'0',status:'completed'})]);
  expect(of(result)).toEqual({a:'available',b:'blocked',b1:'blocked'});
  expect([...result.firstAvailable]).toEqual(['a']);
  expect([...result.leaves].sort()).toEqual(['a','b1']);
 });
 it('marks deferred, on-hold, held-tag tasks and their children unavailable',()=>{
  const result=run([create('project','p',{}),create('tag','held',{status:'onHold'}),create('tag','child',{parentId:'held'}),
   task('later',{kind:'project',id:'p'},{deferAt:'2026-10-20T00:00'}),task('laterChild',{kind:'task',id:'later'}),
   task('past',{kind:'project',id:'p'},{deferAt:'2026-10-19T11:59'}),task('hold',{kind:'project',id:'p'},{status:'onHold'}),
   task('tagged',{kind:'project',id:'p'}),{op:'tagAdd',taskId:'tagged',tagId:'child'}]);
  expect(of(result)).toEqual({later:'unavailable',laterChild:'unavailable',past:'available',hold:'unavailable',tagged:'unavailable'});
 });
 it('makes everything in on-hold or deferred projects unavailable and skips closed projects',()=>{
  const result=run([create('project','held',{status:'onHold'}),create('project','deferred',{deferAt:'2026-11-01T00:00'}),create('project','done',{status:'completed'}),
   task('a',{kind:'project',id:'held'}),task('b',{kind:'project',id:'deferred'}),task('c',{kind:'project',id:'done'})]);
  expect(of(result)).toEqual({a:'unavailable',b:'unavailable'});
  expect(result.firstAvailable.size).toBe(0);
 });
 it('picks the first available leaf in a parallel project, every one in single actions, none in the inbox',()=>{
  const result=run([create('project','par',{kind:'parallel'}),create('project','single',{kind:'singleActions'}),
   task('deferred',{kind:'project',id:'par'},{rank:'a',deferAt:'2026-12-01T00:00'}),task('group',{kind:'project',id:'par'},{rank:'b'}),
   task('g1',{kind:'task',id:'group'},{rank:'a'}),task('g2',{kind:'task',id:'group'},{rank:'b'}),
   task('s1',{kind:'project',id:'single'}),task('s2',{kind:'project',id:'single'}),task('in',{kind:'inbox'})]);
  expect([...result.firstAvailable].sort()).toEqual(['g1','s1','s2']);
  expect(result.availability.get('in')).toBe('available');
 });
});
