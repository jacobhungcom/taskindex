import { describe, expect, it } from 'vitest';
import { projectReport } from '../src/core/project-report';
import { replay } from '../src/core/state';
import type { Entity, Location, Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const now='2026-10-19T12:00';
const create=(entity:Entity,id:string,fields:Record<string,unknown>):Op=>({op:'create',entity,id,fields:{name:id,...fields}});
const task=(id:string,location:Location,fields:Record<string,unknown>={}):Op=>create('task',id,{location,...fields});
const state=(ops:Op[])=>replay([{seq:1,id:'base',deviceId:'test',parents:[],hlc:'1',receivedAt:'',payload:{v:1,ops}} as StoredTransaction]);
const p={kind:'project',id:'p'} as const;
describe('projectReport',()=>{
 it('indents nested tasks in outline order with status, due dates, and overdue marks',()=>{
  const s=state([
   create('folder','acme',{name:'ACME'}),create('folder','hq',{name:'本部',parentId:'acme'}),create('project','p',{name:'書單',folderId:'hq'}),
   task('b',p,{name:'2026',rank:'b'}),task('a',p,{name:'會議',rank:'a'}),
   task('b1',{kind:'task',id:'b'},{name:'清單修正',rank:'a'}),task('b2',{kind:'task',id:'b'},{name:'讀書會',rank:'b',dueAt:'2026-12-18T09:00',status:'onHold'}),
   task('b1a',{kind:'task',id:'b1'},{name:'計算不一樣',dueAt:'2026-10-21T17:00',flagged:true}),
   task('b2a',{kind:'task',id:'b2'},{name:'補充來源',dueAt:'2026-10-19T09:00'}),task('todayLater',p,{name:'今天稍晚',rank:'c',dueAt:'2026-10-19T18:00'}),
   task('done',p,{name:'已完成',rank:'d',status:'completed'}),task('doneChild',{kind:'task',id:'done'},{name:'隱藏'}),
   task('dropped',p,{name:'已放棄',rank:'e',status:'dropped'}),task('deleted',p,{name:'已刪除',rank:'f'}),{op:'delete',entity:'task',id:'deleted'}
  ]);
  expect(projectReport(s,{now,projectIds:['p']})).toBe([
   '**書單（ACME／本部）**',
   '- 會議',
   '- 2026',
   '  - 清單修正',
   '    - 計算不一樣 · 10/21',
   '  - 讀書會 · 暫停 · 12/18',
   '    - 補充來源 · 10/19 ⚠️',
   '- 今天稍晚 · 10/19'
  ].join('\n'));
 });
 it('reports empty projects, project status, and keeps the given order',()=>{
  const s=state([create('project','x',{name:'X',status:'onHold'}),create('project','y',{name:'Y'}),task('t',{kind:'project',id:'y'},{status:'completed'})]);
  expect(projectReport(s,{now,projectIds:['y','x','y']})).toBe('**Y**\n（沒有未完成任務）\n\n**X** · 暫停\n（沒有未完成任務）');
 });
 it('includes every active or on-hold project under a folder and its subfolders',()=>{
  const s=state([
   create('folder','a',{name:'子區'}),create('folder','sub',{name:'子',parentId:'a'}),create('folder','other',{name:'其他'}),
   create('project','p2',{name:'相簿',folderId:'a',rank:'b'}),create('project','p1',{name:'食譜',folderId:'a',rank:'a'}),
   create('project','p3',{name:'深層',folderId:'sub'}),create('project','done',{name:'結案',folderId:'a',status:'completed'}),
   create('project','out',{name:'外面',folderId:'other'}),task('t',{kind:'project',id:'p2'},{name:'附件整理'})
  ]);
  expect(projectReport(s,{now,folderId:'a'})).toBe('**食譜（子區）**\n（沒有未完成任務）\n\n**相簿（子區）**\n- 附件整理\n\n**深層（子區／子）**\n（沒有未完成任務）');
 });
 it('lists tagged tasks flat with parent paths, child tags, inbox first, and skips untagged parents',()=>{
  const s=state([
   create('folder','f',{name:'ACME'}),create('project','p',{name:'甲',folderId:'f',rank:'a'}),create('project','q',{name:'乙',folderId:'f',rank:'b'}),
   create('project','r',{name:'丙'}),create('tag','people',{name:'People'}),create('tag','hui',{name:'小明',parentId:'people'}),create('tag','other',{name:'其他'}),
   task('parent',p,{name:'父',rank:'a'}),task('child',{kind:'task',id:'parent'},{name:'子',rank:'a'}),
   task('grand',{kind:'task',id:'child'},{name:'孫',dueAt:'2026-10-18T09:00',status:'onHold'}),task('top',p,{name:'頂層',rank:'b',dueAt:'2026-10-21T09:00'}),
   task('untagged',p,{name:'沒標籤',rank:'c'}),task('qTask',{kind:'project',id:'q'},{name:'乙的任務'}),task('rTask',{kind:'project',id:'r'},{name:'別的'}),
   task('inboxTask',{kind:'inbox'},{name:'收件'}),task('done',p,{name:'完成',rank:'d',status:'completed'}),
   task('closed',p,{name:'已完成父',rank:'e',status:'completed'}),task('hidden',{kind:'task',id:'closed'},{name:'藏起來'}),
   ...['grand','top','qTask','inboxTask','done','hidden'].map(taskId=>({op:'tagAdd',taskId,tagId:'hui'}) as Op),
   {op:'tagAdd',taskId:'child',tagId:'people'},{op:'tagAdd',taskId:'rTask',tagId:'other'}
  ]);
  expect(projectReport(s,{now,tagId:'people'})).toBe([
   '**收件匣**\n- 收件',
   '**甲（ACME）**\n- 子（父）\n- 孫（父 › 子） · 暫停 · 10/18 ⚠️\n- 頂層 · 10/21',
   '**乙（ACME）**\n- 乙的任務'
  ].join('\n\n'));
  expect(projectReport(s,{now,tagId:'hui',folderId:'f',projectIds:['q','r']})).toBe('**乙（ACME）**\n- 乙的任務');
  expect(projectReport(s,{now,tagId:'hui',projectIds:['r']})).toBe('（沒有帶這個標籤的未完成任務）');
 });
 it('trims spaces around task, parent, project, and folder names',()=>{
  const s=state([create('folder','f',{name:' 資料夾 '}),create('project','p',{name:' 專案 ',folderId:'f'}),create('tag','t',{}),
   task('parent',p,{name:' 父 '}),task('child',{kind:'task',id:'parent'},{name:'子 '}),{op:'tagAdd',taskId:'child',tagId:'t'}]);
  expect(projectReport(s,{now,projectIds:['p']})).toBe('**專案（資料夾）**\n- 父\n  - 子');
  expect(projectReport(s,{now,tagId:'t'})).toBe('**專案（資料夾）**\n- 子（父）');
  expect(()=>projectReport(s,{now,tagId:'nope'})).toThrow('Unknown tag: nope');
 });
 it('rejects missing arguments and unknown ids',()=>{
  const s=state([create('project','p',{})]);
  expect(()=>projectReport(s,{now})).toThrow('projectIds, folderId, or tagId');
  expect(()=>projectReport(s,{now,projectIds:['nope']})).toThrow('Unknown project: nope');
  expect(()=>projectReport(s,{now,folderId:'nope'})).toThrow('Unknown folder: nope');
 });
});
