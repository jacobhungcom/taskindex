import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { plannedStartFields } from '../src/core/timeline';

// 2026-11-14: changing the planned start in the details moves the planned end too (the plan keeps its length).
const task=(fields:Record<string,unknown>)=>replay([{seq:1,id:'t1',parents:[],hlc:'1.0000.d',deviceId:'d',receivedAt:'',payload:{v:1,ops:[{op:'create',entity:'task',id:'a',fields:{name:'a',...fields}}]}}]).entities.task.a;

describe('plannedStartFields',()=>{
 const planned=task({plannedAt:'2026-11-16T08:00',plannedEndAt:'2026-11-18T17:00'});
 it('moves the end by the same days, later or earlier, keeping its time',()=>{
  expect(plannedStartFields(planned,'2026-11-19T09:00')).toEqual({plannedAt:'2026-11-19T09:00',plannedEndAt:'2026-11-21T17:00'});
  expect(plannedStartFields(planned,'2026-11-13T08:00')).toEqual({plannedAt:'2026-11-13T08:00',plannedEndAt:'2026-11-15T17:00'});
 });
 it('same day, cleared start, or no end: only the start',()=>{
  expect(plannedStartFields(planned,'2026-11-16T10:00')).toEqual({plannedAt:'2026-11-16T10:00'});
  expect(plannedStartFields(planned,null)).toEqual({plannedAt:null});
  expect(plannedStartFields(task({plannedAt:'2026-11-16T08:00'}),'2026-11-20T08:00')).toEqual({plannedAt:'2026-11-20T08:00'});
 });
 it('no old start: the end only moves when it would fall before the new start',()=>{
  const endOnly=task({plannedEndAt:'2026-11-18T17:00'});
  expect(plannedStartFields(endOnly,'2026-11-17T08:00')).toEqual({plannedAt:'2026-11-17T08:00'});
  expect(plannedStartFields(endOnly,'2026-11-20T08:00')).toEqual({plannedAt:'2026-11-20T08:00',plannedEndAt:'2026-11-20T17:00'});
 });
});

import { timelineShowRows } from '../src/core/timeline';
// 2026-11-14: the timeline's show menu (可行／剩餘／全部).
describe('timelineShowRows',()=>{
 const s=replay([{seq:1,id:'t1',parents:[],hlc:'1.0000.d',deviceId:'d',receivedAt:'',payload:{v:1,ops:[
  {op:'create',entity:'task',id:'parent',fields:{name:'parent',status:'completed'}},
  {op:'create',entity:'task',id:'child',fields:{name:'child',location:{kind:'task',id:'parent'}}},
  {op:'create',entity:'task',id:'later',fields:{name:'later'}},
  {op:'create',entity:'task',id:'done',fields:{name:'done',status:'completed'}}]}}]);
 const rows=['parent','child','later','done'].map(id=>({item:s.entities.task[id],depth:id==='child'?1:0}));
 const availability=new Map([['child','available'],['later','unavailable']]);
 const ids=(option:'available'|'remaining'|'everything')=>timelineShowRows(s,rows,availability,option).map(r=>r.item.id);
 it('everything keeps all; remaining drops closed ones but keeps a parent of an open one; available only what can be done now',()=>{
  expect(ids('everything')).toEqual(['parent','child','later','done']);
  expect(ids('remaining')).toEqual(['parent','child','later']);
  expect(ids('available')).toEqual(['parent','child']);
 });
});

import { plannedEndFields } from '../src/core/timeline';
describe('plannedEndFields',()=>{
 const planned=task({plannedAt:'2026-11-20T08:00',plannedEndAt:'2026-11-22T17:00'});
 it('an end before the start pulls the start to that day, keeping its time; otherwise only the end',()=>{
  expect(plannedEndFields(planned,'2026-11-19T17:00')).toEqual({plannedEndAt:'2026-11-19T17:00',plannedAt:'2026-11-19T08:00'});
  expect(plannedEndFields(planned,'2026-11-20T17:00')).toEqual({plannedEndAt:'2026-11-20T17:00'});
  expect(plannedEndFields(planned,null)).toEqual({plannedEndAt:null});
  expect(plannedEndFields(task({}),'2026-11-01T17:00')).toEqual({plannedEndAt:'2026-11-01T17:00'});
 });
});
