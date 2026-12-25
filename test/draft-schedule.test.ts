import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { addWorkdays, draftApplyOps, draftContext, draftSchedule, draftState, isWorkday, scopeDraftSchedule, workdaysBetween } from '../src/core/draft-schedule';
import { validatePayload } from '../src/core/payload';
import type { Op } from '../src/core/types';

const now='2026-11-13T09:00'; // a Friday
const day=(n:number)=>({estimateMinutes:n*480});
const fs=(taskId:string,lagDays=0)=>({taskId,type:'FS',lagDays});
// The worked example from the draft-schedule mockup (docs/timeline.md, 草稿排程).
function example(extra:Op[]=[]){
 const t=(id:string,fields:Record<string,unknown>):Op=>({op:'create',entity:'task',id,fields:{name:id,location:{kind:'project',id:'p'},...fields}});
 const ops:Op[]=[{op:'create',entity:'project',id:'p',fields:{name:'第十次設備巡檢',plannedAt:'2026-11-16T08:00'}},
  t('sample',day(3)),t('call',day(1)),t('lab',{...day(5),dependsOn:[fs('sample'),fs('call')]}),t('report',{...day(4),dependsOn:[fs('lab')]}),t('review',{...day(2),dueAt:'2026-12-03T17:00',dependsOn:[fs('report',1)]}),...extra];
 return replay([{seq:1,id:'t1',parents:[],hlc:'1.0000.d',deviceId:'d',receivedAt:'',payload:{v:1,ops}}]);
}
const ids=['sample','call','lab','report','review'];

describe('working days',()=>{
 it('skips weekends',()=>{
  expect(isWorkday('2026-11-13')).toBe(true);expect(isWorkday('2026-11-14')).toBe(false);expect(isWorkday('2026-11-15')).toBe(false);
  expect(addWorkdays('2026-11-19',4)).toBe('2026-11-25');expect(addWorkdays('2026-11-14',0)).toBe('2026-11-16');expect(addWorkdays('2026-11-23',-1)).toBe('2026-11-20');
  expect(workdaysBetween('2026-12-03','2026-12-04')).toBe(1);expect(workdaysBetween('2026-11-20','2026-11-23')).toBe(1);
 });
});

describe('draftSchedule',()=>{
 it('starts a subtask no earlier than the planned start of the nearest dated action above it',()=>{
  const sub=(id:string,parent:string,fields:Record<string,unknown>={}):Op=>({op:'create',entity:'task',id,fields:{name:id,location:{kind:'task',id:parent},...fields}});
  const s=example([{op:'create',entity:'task',id:'print',fields:{name:'print',location:{kind:'project',id:'p'},plannedAt:'2027-02-06T08:00',plannedEndAt:'2027-02-10T17:00'}},
   sub('paper','print',day(2)),sub('group','print'),sub('file','group',day(1)),sub('early','print',{...day(1),dependsOn:[fs('paper')]})]);
  const r=draftSchedule(s,[...ids,'print','paper','group','file','early'],'2026-11-16',now),get=(id:string)=>r.tasks.get(id)!;
  // 2027-02-06 is a Saturday: the floor moves to Monday 02-08. The undated group in between passes the floor down.
  expect([get('paper').start,get('paper').end]).toEqual(['2027-02-08','2027-02-09']);
  expect(get('file').start).toBe('2027-02-08');
  expect(get('early').start).toBe('2027-02-10');
  // Nothing else moves: actions outside that parent still start from the project.
  expect(get('sample').start).toBe('2026-11-16');
 });
 it('lays out the mockup example from the project start, skipping weekends',()=>{
  const s=example(),r=draftSchedule(s,ids,'2026-11-16',now),get=(id:string)=>r.tasks.get(id)!;
  expect([get('sample').start,get('sample').end]).toEqual(['2026-11-16','2026-11-18']);
  expect([get('call').start,get('call').end,get('call').float]).toEqual(['2026-11-16','2026-11-16',2]);
  expect([get('lab').start,get('lab').end]).toEqual(['2026-11-19','2026-11-25']);
  expect([get('report').start,get('report').end]).toEqual(['2026-11-26','2026-12-01']);
  expect([get('review').start,get('review').end,get('review').lateDays]).toEqual(['2026-12-03','2026-12-04',1]);
  expect(['sample','lab','report','review'].every(id=>get(id).critical)).toBe(true);expect(get('call').critical).toBe(false);
  expect(r.finish).toBe('2026-12-04');
 });
 it('scopes per project from its planned start; no start = today, never before today',()=>{
  const s=example(),all=scopeDraftSchedule(s,now,{kind:'project',id:'p'});
  expect(all.get('sample')?.start).toBe('2026-11-16');
  expect(draftSchedule(s,ids,'2026-01-01',now).tasks.get('sample')?.start).toBe('2026-11-13');
 });
 it('keeps dated, completed and parent actions fixed, and they constrain the drafts',()=>{
  const s=example([{op:'set',entity:'task',id:'lab',field:'plannedEndAt',value:'2026-11-30T17:00'},{op:'set',entity:'task',id:'lab',field:'plannedAt',value:'2026-11-24T08:00'}]);
  const r=draftSchedule(s,ids,'2026-11-16',now);
  expect(r.tasks.has('lab')).toBe(false);
  expect(r.tasks.get('report')?.start).toBe('2026-12-01');
 });
 it('an action without a length is a point marked noDuration; a loop does not hang',()=>{
  const s=example([{op:'create',entity:'task',id:'x',fields:{name:'x',location:{kind:'project',id:'p'},dependsOn:[fs('y')]}},{op:'create',entity:'task',id:'y',fields:{name:'y',location:{kind:'project',id:'p'},...day(2),dependsOn:[fs('x')]}}]);
  const r=draftSchedule(s,[...ids,'x','y'],'2026-11-16',now);
  expect(r.tasks.get('x')?.noDuration).toBe(true);expect(r.tasks.get('x')?.start).toBe(r.tasks.get('x')?.end);
  expect(r.tasks.get('y')?.days).toBe(2);
 });
 it('draws through a copy and applies as valid planned dates',()=>{
  const s=example(),drafts=draftSchedule(s,ids,'2026-11-16',now).tasks,v=draftState(s,drafts);
  expect(v.entities.task.lab.fields.plannedAt.value).toBe('2026-11-19T08:00');expect(s.entities.task.lab.fields.plannedAt).toBeUndefined();
  const ops=draftApplyOps(drafts);expect(ops).toHaveLength(10);expect(validatePayload({v:1,ops})).toBe(true);
 });
 it('shows what other projects already planned: busy days and the grey lane',()=>{
  const at=(id:string,location:{kind:string;id:string},fields:Record<string,unknown>):Op=>({op:'create',entity:'task',id,fields:{name:id,location,...fields}});
  const q={kind:'project',id:'q'},r={kind:'project',id:'r'};
  const s=example([{op:'create',entity:'project',id:'q',fields:{name:'第九次設備巡檢'}},{op:'create',entity:'project',id:'r',fields:{name:'old',status:'dropped'}},
   at('site',q,{plannedAt:'2026-11-18T08:00',plannedEndAt:'2026-11-19T17:00'}),at('memo',q,{plannedEndAt:'2026-11-18T17:00'}),
   at('box',q,{plannedAt:'2026-11-18T08:00'}),at('inbox-child',{kind:'task',id:'box'},{plannedAt:'2026-11-18T08:00'}),
   at('gone',r,{plannedAt:'2026-11-18T08:00'}),at('fixed',{kind:'project',id:'p'},{plannedAt:'2026-11-18T08:00'})]);
  const drafts=scopeDraftSchedule(s,now,{kind:'project',id:'p'}),ctx=draftContext(s,{kind:'project',id:'p'},drafts,'2026-11-16','2026-11-22');
  const d18=ctx.days.get('2026-11-18')!;
  expect(d18.others.sort()).toEqual(['inbox-child','memo','site']); // box has a live subtask; the dropped project does not count
  expect(d18.scope).toEqual(['fixed']);expect(d18.drafts).toEqual(['sample']);
  expect([d18.total,d18.busy]).toEqual([5,true]);
  expect(ctx.days.get('2026-11-17')).toMatchObject({total:1,busy:false});
  expect(ctx.days.get('2026-11-19')).toMatchObject({others:['site'],busy:false}); // lab starts here: 2 in all, not more than 2
  expect(ctx.others.map(g=>[g.id,g.tasks.map(t=>t.item.id)])).toEqual([['q',['inbox-child','memo','site']]]);
  expect(ctx.others[0].tasks.find(t=>t.item.id==='memo')).toMatchObject({start:'2026-11-18',end:'2026-11-18'});
 });
 it('a Waiting draft is drawn but adds no load, like Waiting planned work',()=>{
  const s=example([{op:'create',entity:'tag',id:'w',fields:{name:'等待',status:'active',parentId:null}},{op:'tagAdd',taskId:'call',tagId:'w'},
   {op:'create',entity:'project',id:'q',fields:{name:'q'}},{op:'create',entity:'task',id:'site',fields:{name:'site',location:{kind:'project',id:'q'},plannedAt:'2026-11-16T08:00'}}]);
  const drafts=scopeDraftSchedule(s,now,{kind:'project',id:'p'});expect(drafts.has('call')).toBe(true);
  const d16=draftContext(s,{kind:'project',id:'p'},drafts,'2026-11-16','2026-11-22').days.get('2026-11-16')!;
  expect(d16.drafts).toEqual(['sample']);expect([d16.total,d16.busy]).toEqual([2,false]); // sample + site; call is waiting
 });
});
