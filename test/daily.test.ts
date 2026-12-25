import { describe, expect, it } from 'vitest';
import { dailyReport } from '../src/core/daily';
import { replay } from '../src/core/state';
import type { Entity, Location, Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const now='2026-10-19T12:00',days=['2026-10-19','2026-10-20','2026-10-21','2026-10-22','2026-10-23'];
const create=(entity:Entity,id:string,fields:Record<string,unknown>):Op=>({op:'create',entity,id,fields:{name:id,...fields}});
const task=(id:string,location:Location,fields:Record<string,unknown>={}):Op=>create('task',id,{location,...fields});
const run=(ops:Op[])=>{
 const tx:StoredTransaction={seq:1,id:'base',deviceId:'test',parents:[],hlc:'1',receivedAt:'',payload:{v:1,ops}};
 return dailyReport(replay([tx]),{now,days});
};
const p={kind:'project',id:'p'} as const;
describe('dailyReport',()=>{
 it('groups by Taipei calendar day with 00:00 boundaries and past times today as overdue',()=>{
  expect(run([
   create('project','p',{name:'專案'}),task('group',p,{name:'父任務'}),
   task('yesterday',p,{dueAt:'2026-10-18T23:59'}),task('earlier',p,{dueAt:'2026-10-19T09:00'}),
   task('atNow',{kind:'task',id:'group'},{dueAt:now}),task('midnightToday',p,{dueAt:'2026-10-19T23:59'}),
   task('tomorrowMidnight',{kind:'inbox'},{dueAt:'2026-10-20T00:00'}),task('third',p,{dueAt:'2026-10-21T08:00'}),
   task('fourth',p,{dueAt:'2026-10-22T23:59'}),task('outside',p,{dueAt:'2026-10-23T00:00'}),
   task('done',p,{dueAt:'2026-10-19T09:00',status:'completed'})
  ])).toBe([
   '**10/19**',
   '**逾期**\n- yesterday（專案）\n- earlier（專案）',
   '**今天到期**\n- 12:00 atNow（專案 › 父任務）\n- 23:59 midnightToday（專案）',
   '**明天到期**\n- tomorrowMidnight（收件匣）',
   '**10/21 到期**\n- third（專案）',
   '**10/22 到期**\n- fourth（專案）'
  ].join('\n\n'));
 });
 it('lists flagged tasks once, skipping those already in a due group',()=>{
  expect(run([
   create('project','p',{name:'專案'}),
   task('dueFlag',p,{dueAt:'2026-10-20T10:00',flagged:true}),task('plainFlag',{kind:'inbox'},{flagged:true}),
   task('laterFlag',p,{dueAt:'2026-10-30T10:00',flagged:true}),task('doneFlag',p,{flagged:true,status:'completed'})
  ])).toBe('**10/19**\n\n**明天到期**\n- dueFlag（專案）\n\n**其他標旗**\n- plainFlag（收件匣）\n- laterFlag（專案）');
 });
 it('reports an empty day',()=>{
  expect(run([task('someday',{kind:'inbox'},{dueAt:'2026-10-30T10:00'})])).toBe('**10/19**\n沒有到期或標旗的事。');
 });
});
