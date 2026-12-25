// Draft schedule (docs/timeline.md, 草稿排程): actions with a length in working days but no dates are laid out from the
// project's planned start and their dependencies, before anything is decided. Nothing is written until the user applies.
// Shared by the web and (later) the iPhone. Whole days; `now` comes from the caller.
//
// - Start: the project's plannedAt day, else today; never before today; moved to the next working day.
//   A subtask starts no earlier than the planned start of the nearest action above it that has one.
// - Working days are Monday to Friday. Length = estimateMinutes / 480 rounded up (at least 1); none = 0 days, noDuration.
//   A milestone is 0 days. A task of n days runs from its start to the n-th working day.
// - FS: the next working day after the predecessor finishes, plus lag working days. SS: the predecessor's start plus lag.
//   FF: finish no earlier than the predecessor's finish plus lag. SF: finish no earlier than its start plus lag.
//   With several predecessors the latest wins.
// - Actions with a planned start or end of their own, and completed ones, are fixed (dependencySpan) and only constrain the drafts.
//   Parents (actions with live subtasks) are not drafted; their subtasks are. Links to dropped or deleted actions, and
//   links on a dependency loop, are skipped.
// - Due is a deadline only: lateDays = working days the draft finishes after it. float = working days a draft can slip
//   without moving a successor or the end of its project (only drafts and fixed actions in the same set count).
import type { Item, State } from './types';
import { taskStatus } from './state';
import { taskDependencies, dependencySpan, findDependencyCycles, type Dependency } from './dependencies';
import { shiftDay, timelineRows } from './timeline';
import { WORKDAY_MINUTES, HANDS_ON_LIMIT } from './critical-path';
import { isWaitingTask } from './tags';
import { taskContainerChain } from './state';
import { filterPerspectiveScope, projectFolderPath, type PerspectiveSelection } from './scope';

import { isWorkday, nextWorkday, addWorkdays, workdaysBetween } from './workdays';
export { isWorkday, nextWorkday, addWorkdays, workdaysBetween } from './workdays';

export type DraftTask={id:string;start:string;end:string;days:number;noDuration:boolean;float:number;critical:boolean;lateDays:number};
export type DraftSchedule={start:string;finish:string|null;tasks:Map<string,DraftTask>};
const raw=(item:Item,key:string)=>{const v=item.fields[key]?.value;return typeof v==='string'?v.slice(0,10):'';};
export function draftDays(item:Item):{days:number;noDuration:boolean} {
 if(item.fields.milestone?.value===true)return {days:0,noDuration:false};
 const minutes=item.fields.estimateMinutes?.value;
 return typeof minutes==='number'&&minutes>0?{days:Math.max(1,Math.ceil(minutes/WORKDAY_MINUTES)),noDuration:false}:{days:0,noDuration:true};
}
const endOf=(start:string,days:number)=>days>0?addWorkdays(start,days-1):start;
// Dragging the end of a draft bar (web, desktop): the working days from its start to the day it is dropped on, at least 1,
// stored as estimateMinutes = days * 480. draftEnd is where a draft of that length ends.
export const draftEnd=(start:string,days:number)=>endOf(start,Math.max(1,days));
export const draftDaysTo=(start:string,day:string)=>Math.max(1,(isWorkday(start)?1:0)+workdaysBetween(start,day));
export const draftEstimate=(days:number)=>Math.max(1,Math.round(days))*WORKDAY_MINUTES;
const startFor=(end:string,days:number)=>days>0?addWorkdays(end,-(days-1)):end;

// One set of actions (usually one project's), all drafted from the same start.
export function draftSchedule(state:State,ids:Iterable<string>,startDay:string,now:string):DraftSchedule {
 const today=now.slice(0,10),start=nextWorkday(startDay>today?startDay:today);
 const set=new Set<string>();for(const id of ids){const item=state.entities.task[id];if(item&&!item.deleted)set.add(id);}
 const parents=new Set<string>();
 for(const item of Object.values(state.entities.task)){if(item.deleted||taskStatus(item)==='dropped')continue;const loc=item.fields.location?.value as {kind?:string;id?:string}|undefined;if(loc?.kind==='task'&&loc.id)parents.add(loc.id);}
 // No plan of its own: due is only a deadline and defer only a floor, so those still get drafted.
 const drafted=(item:Item)=>set.has(item.id)&&taskStatus(item)==='active'&&!raw(item,'plannedAt')&&!raw(item,'plannedEndAt')&&!parents.has(item.id);
 const live=(dep:Dependency)=>{const p=state.entities.task[dep.taskId];return !!p&&!p.deleted&&taskStatus(p)!=='dropped';};
 // A subtask starts no earlier than the planned start of the nearest action above it that has one (the work belongs inside it).
 const parentStart=(item:Item):string=>{const seen=new Set<string>();let loc=item.fields.location?.value as {kind?:string;id?:string}|undefined;
  while(loc?.kind==='task'&&loc.id&&!seen.has(loc.id)){seen.add(loc.id);const up=state.entities.task[loc.id];if(!up||up.deleted)return '';const day=raw(up,'plannedAt');if(day)return day;loc=up.fields.location?.value as {kind?:string;id?:string}|undefined;}
  return '';};
 // Forward pass, depth first; a predecessor on the current path is a loop and that link is skipped.
 const early=new Map<string,{start:string;end:string}>(),busy=new Set<string>();
 const spanOf=(item:Item):{start:string;end:string}|null=>{
  if(!drafted(item)){const s=dependencySpan(item);return s?{start:s.start,end:s.finish}:null;}
  const known=early.get(item.id);if(known)return known;if(busy.has(item.id))return null;busy.add(item.id);
  const {days}=draftDays(item),defer=raw(item,'deferAt');let es=defer&&nextWorkday(defer)>start?nextWorkday(defer):start;
  const floor=parentStart(item);if(floor&&nextWorkday(floor)>es)es=nextWorkday(floor);
  for(const dep of taskDependencies(item)){if(!live(dep))continue;const pred=state.entities.task[dep.taskId];if(busy.has(pred.id))continue;const p=spanOf(pred);if(!p)continue;
   const from=dep.type[0]==='F'?p.end:p.start,need=dep.type==='FS'?addWorkdays(shiftDay(from,1),dep.lagDays):addWorkdays(from,dep.lagDays);
   const s=dep.type[1]==='S'?need:startFor(need,days);if(s>es)es=s;}
  busy.delete(item.id);const span={start:es,end:endOf(es,days)};early.set(item.id,span);return span;};
 const items=[...set].map(id=>state.entities.task[id]);
 for(const item of items)if(drafted(item))spanOf(item);
 // Finish of the set: the latest end among drafts and fixed open actions in it.
 let finish:string|null=null;
 for(const item of items){const s=drafted(item)?early.get(item.id):(taskStatus(item)==='active'?spanOf(item):null);if(s&&(!finish||s.end>finish))finish=s.end;}
 // Backward pass over drafts: the latest end each can have without moving a successor in the set or the finish.
 const succs=new Map<string,{id:string;dep:Dependency}[]>();
 for(const item of items)for(const dep of taskDependencies(item))if(live(dep)&&set.has(dep.taskId)){const list=succs.get(dep.taskId);if(list)list.push({id:item.id,dep});else succs.set(dep.taskId,[{id:item.id,dep}]);}
 const late=new Map<string,string>(),seen=new Set<string>();
 const latestEnd=(item:Item):string=>{
  if(!drafted(item))return early.get(item.id)?.end??spanOf(item)?.end??finish??start;
  const known=late.get(item.id);if(known)return known;if(seen.has(item.id))return early.get(item.id)!.end;seen.add(item.id);
  const {days}=draftDays(item);let lf=finish??early.get(item.id)!.end;
  for(const {id,dep} of succs.get(item.id)??[]){const succ=state.entities.task[id];let to:string;
   if(drafted(succ)){const sEnd=latestEnd(succ);to=dep.type[1]==='S'?startFor(sEnd,draftDays(succ).days):sEnd;}
   else{if(taskStatus(succ)!=='active')continue;const fixed=spanOf(succ);if(!fixed)continue;to=dep.type[1]==='S'?fixed.start:fixed.end;}
   const limit=dep.type==='FS'?addWorkdays(shiftDay(to,-1),-dep.lagDays):addWorkdays(to,-dep.lagDays);
   const end=dep.type[0]==='F'?limit:endOf(limit,days);if(end<lf)lf=end;}
  late.set(item.id,lf);return lf;};
 const tasks=new Map<string,DraftTask>();
 for(const item of items){if(!drafted(item))continue;const span=early.get(item.id)!,{days,noDuration}=draftDays(item),lf=latestEnd(item);
  const float=lf>=span.end?workdaysBetween(span.end,lf):-workdaysBetween(lf,span.end),due=raw(item,'dueAt');
  tasks.set(item.id,{id:item.id,start:span.start,end:span.end,days,noDuration,float,critical:float<=0,lateDays:due&&span.end>due?workdaysBetween(due,span.end):0});}
 return {start,finish,tasks};
}

// Every action the timeline shows in a scope, drafted per project from that project's planned start (inbox: today).
export function draftGroups(state:State,now:string,scope:PerspectiveSelection|null):{projectId:string;ids:string[];schedule:DraftSchedule}[] {
 const groups=new Map<string,string[]>(),memo=new Map();
 for(const {item} of timelineRows(state,now,scope,true)){const root=taskContainerChain(state,item.id,memo).root,key=root?.kind==='project'?root.id!:'';const list=groups.get(key);if(list)list.push(item.id);else groups.set(key,[item.id]);}
 return [...groups].map(([projectId,ids])=>{const p=projectId?state.entities.project[projectId]:undefined,day=p?raw(p,'plannedAt'):'';return {projectId,ids,schedule:draftSchedule(state,ids,day||now.slice(0,10),now)};});
}
export function scopeDraftSchedule(state:State,now:string,scope:PerspectiveSelection|null):Map<string,DraftTask> {
 const out=new Map<string,DraftTask>();
 for(const g of draftGroups(state,now,scope))for(const [id,task] of g.schedule.tasks)out.set(id,task);
 return out;
}
// A short fingerprint of what would be applied (id, start, end of every draft), so a write can check that nothing
// changed since the preview. FNV-1a over the sorted list; deterministic, no clock or randomness.
export function draftFingerprint(drafts:ReadonlyMap<string,DraftTask>):string {
 const text=[...drafts.values()].map(d=>`${d.id}:${d.start}:${d.end}`).sort().join('|');
 let h=0x811c9dc5;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0;}
 return `${drafts.size}-${h.toString(16).padStart(8,'0')}`;
}
export const DRAFT_APPLY_LIMIT=250;
// What MCP draft_schedule returns (src/mcp.ts): per project its start, finish and drafts, plus warnings.
export function draftScheduleReport(state:State,now:string,scope:PerspectiveSelection){
 const name=(entity:'task'|'project',id:string)=>{const v=state.entities[entity][id]?.fields.name?.value;return typeof v==='string'?v:'';};
 const all=new Map<string,DraftTask>(),missing:{id:string;name:string}[]=[],loops:string[][]=[];
 const projects=draftGroups(state,now,scope).filter(g=>g.schedule.tasks.size).map(g=>{
  for(const [id,t] of g.schedule.tasks){all.set(id,t);if(t.noDuration)missing.push({id,name:name('task',id)});}
  for(const loop of findDependencyCycles(state,g.ids))loops.push(loop.map(id=>name('task',id)));
  return {id:g.projectId||null,name:g.projectId?name('project',g.projectId):'Inbox',start:g.schedule.start,finish:g.schedule.finish,
   tasks:[...g.schedule.tasks.values()].sort((a,b)=>a.start<b.start?-1:a.start>b.start?1:a.float-b.float).map(t=>({id:t.id,name:name('task',t.id),start:t.start,end:t.end,days:t.days,float:t.float,critical:t.critical,...(t.lateDays?{lateDays:t.lateDays}:{}),...(t.noDuration?{noDuration:true}:{})}))};});
 const span=[...all.values()],first=span.map(t=>t.start).sort()[0],last=span.map(t=>t.end).sort().at(-1);
 const taskName=(id:string)=>name('task',id),projectOf=(id:string)=>{const root=taskContainerChain(state,id,new Map()).root;return root?.kind==='project'?name('project',root.id!):'Inbox';};
 const busyDays=first&&last?[...draftContext(state,scope,all,first,last).days.values()].filter(d=>d.busy).sort((a,b)=>a.day<b.day?-1:1)
  .map(d=>({day:d.day,total:d.total,drafts:d.drafts.length,inScope:d.scope.length,others:d.others.map(id=>({id,name:taskName(id),project:projectOf(id)}))})):[];
 const warnings=[...(busyDays.length?[`${busyDays.length} days have more than ${BUSY_LIMIT} hands-on actions with the drafts (busyDays); other projects already have work planned then`]:[]),...(missing.length?[`${missing.length} drafts have no length (estimateMinutes); they count as 0 days and the plan is optimistic`]:[]),...(loops.length?['dependency loops were skipped; those links do not constrain the draft']:[]),...(all.size>DRAFT_APPLY_LIMIT?[`more than ${DRAFT_APPLY_LIMIT} drafts; apply one project at a time`]:[])];
 return {asOf:now,mode:{days:'working days Monday to Friday (no public holidays)',length:'estimateMinutes / 480, rounded up',finishToStart:'the next working day after the predecessor finishes',lag:'working days'},
  projects,busyDays,missingLength:missing,loops,warnings,count:all.size,fingerprint:draftFingerprint(all)};
}

// What else is already planned while drafting (docs/timeline.md 草稿排程 › 看得到其他專案): per day, the hands-on work
// with planned dates in other projects, in the scope, and the drafts; and the other projects' planned actions for the
// grey lane. Hands-on = active, not tagged Waiting, not a parent with live subtasks (same rule as handsOnLoad), in an
// active project; drafts too (a Waiting draft is drawn but adds no load). Planned work counts every day of its span; a draft only its working days (none without a length). A day is busy when it has a
// draft and more than BUSY_LIMIT actions in all.
export const BUSY_LIMIT=HANDS_ON_LIMIT;
export type BusyDay={day:string;others:string[];scope:string[];drafts:string[];total:number;busy:boolean};
export type OtherProject={id:string;project?:Item;path:Item[];tasks:{item:Item;start:string;end:string}[]};
export function draftContext(state:State,scope:PerspectiveSelection|null,drafts:ReadonlyMap<string,DraftTask>,from:string,to:string):{days:Map<string,BusyDay>;others:OtherProject[]} {
 const live=Object.values(state.entities.task).filter(item=>!item.deleted&&taskStatus(item)==='active');
 const parents=new Set(live.flatMap(item=>{const l=item.fields.location?.value as {kind?:string;id?:string}|undefined;return l?.kind==='task'&&l.id?[l.id]:[];}));
 const memo=new Map();
 const planned=live.flatMap(item=>{
  if(parents.has(item.id)||drafts.has(item.id)||isWaitingTask(state,item))return [];
  const s=raw(item,'plannedAt'),e=raw(item,'plannedEndAt');if(!s&&!e)return [];
  const start=s||e,end=e&&e>=start?e:start;if(end<from||start>to)return [];
  const root=taskContainerChain(state,item.id,memo).root,project=root?.kind==='project'?state.entities.project[root.id!]:undefined;
  if(root?.kind==='project'&&(!project||project.deleted||(project.fields.status?.value??'active')!=='active'))return [];
  return [{item,start,end,projectId:project?.id??'inbox',project}];
 });
 const inScope=new Set((scope?filterPerspectiveScope(state,planned.map(p=>p.item),scope):planned.map(p=>p.item)).map(item=>item.id));
 const days=new Map<string,BusyDay>();
 const at=(day:string)=>{let d=days.get(day);if(!d){d={day,others:[],scope:[],drafts:[],total:0,busy:false};days.set(day,d);}return d;};
 for(const p of planned)for(let day=p.start<from?from:p.start;day<=p.end&&day<=to;day=shiftDay(day,1))(inScope.has(p.item.id)?at(day).scope:at(day).others).push(p.item.id);
 // Drafts follow the same hands-on rule as planned work: a Waiting draft or a draft parent adds no load.
 const handsOn=(id:string)=>{const item=state.entities.task[id];return !!item&&!parents.has(id)&&!isWaitingTask(state,item);};
 for(const d of drafts.values())if(!d.noDuration&&handsOn(d.id))for(let day=d.start<from?from:d.start;day<=d.end&&day<=to;day=shiftDay(day,1))if(isWorkday(day))at(day).drafts.push(d.id);
 for(const d of days.values()){d.total=d.others.length+d.scope.length+d.drafts.length;d.busy=d.drafts.length>0&&d.total>BUSY_LIMIT;}
 const groups=new Map<string,OtherProject>();
 for(const p of planned.filter(p=>!inScope.has(p.item.id)).sort((a,b)=>a.start<b.start?-1:a.start>b.start?1:a.item.id<b.item.id?-1:1)){
  let g=groups.get(p.projectId);if(!g){g={id:p.projectId,project:p.project,path:p.project?projectFolderPath(state,p.projectId):[],tasks:[]};groups.set(p.projectId,g);}
  g.tasks.push({item:p.item,start:p.start,end:p.end});
 }
 return {days,others:[...groups.values()]};
}

// The state the timeline draws in draft mode: each draft gets its days as a planned start and end. A copy; the
// confirmed and pending state are untouched. Versions carry txId 'draft' so nothing mistakes them for real writes.
export function draftState(state:State,drafts:ReadonlyMap<string,DraftTask>):State {
 if(!drafts.size)return state;
 const task={...state.entities.task},version=(value:string)=>({value,hlc:'',txId:'draft',seq:0});
 for(const d of drafts.values()){const item=task[d.id];if(!item)continue;task[d.id]={...item,fields:{...item.fields,plannedAt:version(`${d.start}T08:00`),plannedEndAt:version(`${d.end}T17:00`)}};}
 return {...state,entities:{...state.entities,task}};
}

// Apply: the drafts become planned dates (08:00 to 17:00), one op pair per action.
export function draftApplyOps(drafts:ReadonlyMap<string,DraftTask>){
 return [...drafts.values()].flatMap(d=>[{op:'set' as const,entity:'task' as const,id:d.id,field:'plannedAt',value:`${d.start}T08:00`},{op:'set' as const,entity:'task' as const,id:d.id,field:'plannedEndAt',value:`${d.end}T17:00`}]);
}
