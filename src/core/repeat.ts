import { sortSiblings } from './rank';
import type { Entity, Item, Op, State } from './types';

// Repeating tasks and projects (spec section 5, docs/repeat.md).
// Completing or dropping a repeating item creates the next occurrence with a fixed id `<series>~<occurrence>`,
// so two offline devices create the same item. Children of a repeating group or project are copied with ids
// `<occurrence id>/<outline path>`.
export type WeekdaySpec=number|'day'|'weekday'|'weekend';
export type RepeatRule={
 freq:'minutely'|'hourly'|'daily'|'weekly'|'monthly'|'yearly';interval:number;
 weekdays?:number[];// weekly: 0 = Sunday
 monthDays?:number[];// monthly: 1..31, -1 = last day
 monthDay?:number;// monthly, older single-day form of monthDays
 monthWeek?:{ordinal:1|2|3|4|5|-1|-2;day:WeekdaySpec};// monthly: e.g. 2nd Tuesday, last weekday
};
export type Repeat={series:string;occurrence:number;rule:RepeatRule;method:'fixed'|'fromCompletion';catchUp?:boolean;until?:string;
 basedOn?:'due'|'defer'|'planned';count?:number;made?:number};

const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const keys=(x:Record<string,unknown>,allowed:string[])=>Object.keys(x).every(k=>allowed.includes(k));
const day=(x:unknown)=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x);
const int=(x:unknown,min:number,max:number)=>Number.isInteger(x)&&Number(x)>=min&&Number(x)<=max;
const monthDayOk=(d:unknown)=>Number.isInteger(d)&&(d===-1||int(d,1,31));
export function validRepeat(x:unknown):boolean {
 if(x===null)return true;
 if(!object(x)||!keys(x,['series','occurrence','rule','method','catchUp','until','basedOn','count','made']))return false;
 if(typeof x.series!=='string'||!x.series||x.series.length>150||/[~/]/.test(x.series))return false;
 if(!int(x.occurrence,0,1e9))return false;
 if(!['fixed','fromCompletion'].includes(String(x.method)))return false;
 if(x.catchUp!==undefined&&typeof x.catchUp!=='boolean')return false;
 if(x.until!==undefined&&!day(x.until))return false;
 if(x.basedOn!==undefined&&!['due','defer','planned'].includes(String(x.basedOn)))return false;
 if(x.count!==undefined&&!int(x.count,1,100000))return false;
 if(x.made!==undefined&&!int(x.made,0,100000))return false;
 const r=x.rule;
 if(!object(r)||!keys(r,['freq','interval','weekdays','monthDays','monthDay','monthWeek']))return false;
 if(!['minutely','hourly','daily','weekly','monthly','yearly'].includes(String(r.freq))||!int(r.interval,1,999))return false;
 if(r.weekdays!==undefined&&(r.freq!=='weekly'||!Array.isArray(r.weekdays)||!r.weekdays.length||!r.weekdays.every(d=>int(d,0,6))||new Set(r.weekdays).size!==r.weekdays.length))return false;
 if(r.monthDays!==undefined&&(r.freq!=='monthly'||!Array.isArray(r.monthDays)||!r.monthDays.length||r.monthDays.length>32||!r.monthDays.every(monthDayOk)||new Set(r.monthDays).size!==r.monthDays.length))return false;
 if(r.monthDay!==undefined&&(r.freq!=='monthly'||!monthDayOk(r.monthDay)))return false;
 if(r.monthWeek!==undefined){
  const w=r.monthWeek;
  if(r.freq!=='monthly'||!object(w)||!keys(w,['ordinal','day'])||![1,2,3,4,5,-1,-2].includes(Number(w.ordinal))||!(int(w.day,0,6)||['day','weekday','weekend'].includes(String(w.day))))return false;
 }
 const monthly=[r.monthDays,r.monthDay,r.monthWeek].filter(v=>v!==undefined).length;
 return monthly<=1;
}

// Civil-day arithmetic on YYYY-MM-DD (no Date: core stays clock- and timezone-free).
const toDays=(d:string)=>{const [y,m,dd]=d.split('-').map(Number);const a=Math.floor((14-m)/12),yy=y+4800-a,mm=m+12*a-3;return dd+Math.floor((153*mm+2)/5)+365*yy+Math.floor(yy/4)-Math.floor(yy/100)+Math.floor(yy/400)-32045;};
const fromDays=(n:number)=>{const a=n+32044,b=Math.floor((4*a+3)/146097),c=a-Math.floor(146097*b/4),d=Math.floor((4*c+3)/1461),e=c-Math.floor(1461*d/4),m=Math.floor((5*e+2)/153);const dd=e-Math.floor((153*m+2)/5)+1,mm=m+3-12*Math.floor(m/10),yy=100*b+d-4800+Math.floor(m/10);return `${String(yy).padStart(4,'0')}-${String(mm).padStart(2,'0')}-${String(dd).padStart(2,'0')}`;};
export const addDays=(d:string,n:number)=>fromDays(toDays(d)+n);
const weekday=(d:string)=>(toDays(d)+1)%7;
const pad=(n:number)=>String(n).padStart(2,'0');
const monthLength=(y:number,m:number)=>[31,(y%4===0&&y%100!==0)||y%400===0?29:28,31,30,31,30,31,31,30,31,30,31][m-1];
const ym=(d:string)=>{const [y,m]=d.split('-').map(Number);return {y,m};};
const shiftMonth=(y:number,m:number,delta:number)=>{const total=y*12+(m-1)+delta;return {y:Math.floor(total/12),m:total%12+1};};
const dateOf=(y:number,m:number,d:number)=>`${String(y).padStart(4,'0')}-${pad(m)}-${pad(d)}`;
// Clamped days of a month for a list of month days (31 in February is its last day).
const daysIn=(y:number,m:number,list:number[])=>[...new Set(list.map(d=>d===-1?monthLength(y,m):Math.min(d,monthLength(y,m))))].sort((a,b)=>a-b).map(d=>dateOf(y,m,d));
function weekOfMonth(y:number,m:number,spec:NonNullable<RepeatRule['monthWeek']>):string|null {
 const all=Array.from({length:monthLength(y,m)},(_,i)=>dateOf(y,m,i+1));
 const fits=all.filter(d=>{const w=weekday(d);return spec.day==='day'||(spec.day==='weekday'?w>=1&&w<=5:spec.day==='weekend'?w===0||w===6:w===spec.day);});
 const pick=spec.ordinal>0?fits[spec.ordinal-1]:fits[fits.length+spec.ordinal];
 return pick??null;
}

// The scheduled day after `from` for a day-or-longer rule.
export function nextDay(from:string,rule:RepeatRule):string {
 switch(rule.freq){
  case 'minutely':case 'hourly':case 'daily':return addDays(from,rule.freq==='daily'?rule.interval:0);
  case 'weekly':{
   if(!rule.weekdays?.length)return addDays(from,7*rule.interval);
   const days=[...rule.weekdays].sort((a,b)=>a-b),current=weekday(from);
   const later=days.find(d=>d>current);
   if(later!==undefined)return addDays(from,later-current);
   return addDays(from,7*(rule.interval-1)+(7-current)+days[0]);
  }
  case 'monthly':{
   const {y,m}=ym(from),list=rule.monthDays??(rule.monthDay!==undefined?[rule.monthDay]:undefined);
   if(rule.monthWeek){
    const here=weekOfMonth(y,m,rule.monthWeek);if(here&&here>from)return here;
    // A 5th weekday may not exist; move on by the interval until it does.
    for(let k=1;k<=60;k++){const t=shiftMonth(y,m,k*rule.interval),hit=weekOfMonth(t.y,t.m,rule.monthWeek);if(hit)return hit;}
    return addDays(from,1);
   }
   if(list){
    const later=daysIn(y,m,list).find(d=>d>from);if(later)return later;
    const t=shiftMonth(y,m,rule.interval);return daysIn(t.y,t.m,list)[0];
   }
   const t=shiftMonth(y,m,rule.interval),[, ,dd]=from.split('-').map(Number);
   return dateOf(t.y,t.m,Math.min(dd,monthLength(t.y,t.m)));
  }
  case 'yearly':{const {y,m}=ym(from),[, ,dd]=from.split('-').map(Number),ny=y+rule.interval;return dateOf(ny,m,Math.min(dd,monthLength(ny,m)));}
 }
}

// Floating date-times as minutes since the civil epoch, for minute and hour repeats.
const toMinutes=(t:string)=>toDays(t.slice(0,10))*1440+Number(t.slice(11,13))*60+Number(t.slice(14,16));
const fromMinutes=(n:number)=>`${fromDays(Math.floor(n/1440))}T${pad(Math.floor((n%1440)/60))}:${pad(n%60)}`;
const unit=(rule:RepeatRule)=>rule.freq==='minutely'?1:rule.freq==='hourly'?60:0;
// The next scheduled time after `from` (YYYY-MM-DDTHH:mm), keeping the time of day for day-or-longer rules.
export function nextTime(from:string,rule:RepeatRule):string {
 const step=unit(rule);
 return step?fromMinutes(toMinutes(from)+step*rule.interval):`${nextDay(from.slice(0,10),rule)}${from.slice(10)}`;
}
// From completion: hours round to the nearest hour (keeps times predictable); days keep the anchor's time.
function fromCompletion(done:string,anchor:string,rule:RepeatRule):string {
 if(rule.freq==='hourly'){const m=toMinutes(done);return fromMinutes(Math.round(m/60)*60+60*rule.interval);}
 if(rule.freq==='minutely')return fromMinutes(toMinutes(done)+rule.interval);
 return `${nextDay(done.slice(0,10),rule)}${anchor.slice(10)}`;
}

const value=(item:Item|undefined,key:string)=>item?.fields[key]?.value;
const FIELD={due:'dueAt',defer:'deferAt',planned:'plannedAt'} as const;
const DATES=['dueAt','deferAt','plannedAt'] as const;
export const occurrenceId=(series:string,occurrence:number)=>`${series}~${occurrence}`;
// The next occurrence also carries the planned end (docs/timeline.md); DATES stays the anchor list for basedOn.
const MOVED_TASK_DATES=[...DATES,'plannedEndAt'] as const;
const COPY:Record<'task'|'project',string[]>={task:['name','note','url','location','flagged','estimateMinutes','rank','milestone','dependsOn'],project:['name','note','folderId','kind','flagged','rank','reviewIntervalDays','reviewOff','reviewRule']};

// A later occurrence of the same series that still exists: reopening `id` then leaves two of them active.
export function laterOccurrence(state:State,id:string,entity:'task'|'project'='task'):Item|undefined {
 const r=state.entities[entity][id]?.fields.repeat?.value as Repeat|undefined;if(!validRepeat(r)||!r)return undefined;
 return Object.values(state.entities[entity]).find(x=>{const o=x.fields.repeat?.value as Repeat|undefined;return !x.deleted&&x.id!==id&&validRepeat(o)&&!!o&&o.series===r.series&&o.occurrence>r.occurrence;});
}
// Ops that create the next occurrence when `id` is completed or dropped at `doneAt` (floating local time).
// `now` is the caller's floating local time, used to catch up past occurrences of fixed schedules.
export function nextOccurrenceOps(state:State,id:string,doneAt:string,now:string,entity:'task'|'project'='task'):Op[] {
 const item=state.entities[entity][id];if(!item||item.deleted)return [];
 const repeat=value(item,'repeat');if(!validRepeat(repeat)||!repeat)return [];
 const r=repeat as Repeat;
 if(r.count!==undefined&&(r.made??0)+1>=r.count)return [];
 const preferred=r.basedOn?FIELD[r.basedOn]:undefined;
 const anchorField=preferred&&typeof value(item,preferred)==='string'?preferred:DATES.find(f=>typeof value(item,f)==='string');
 const anchor=anchorField?String(value(item,anchorField)):`${doneAt.slice(0,10)}T00:00`;
 let next=r.method==='fromCompletion'?fromCompletion(doneAt,anchor,r.rule):nextTime(anchor,r.rule),occurrence=r.occurrence+1;
 if(r.method==='fixed'&&r.catchUp)for(let guard=0;next<=now&&guard<100000;guard++){next=nextTime(next,r.rule);occurrence++;}
 if(r.until&&next.slice(0,10)>r.until)return [];
 const nextId=occurrenceId(r.series,occurrence);
 const existing=state.entities[entity][nextId];
 if(existing&&!existing.deleted)return [];// already created, possibly by another device
 const shift=toMinutes(next)-toMinutes(anchor);
 const moved=(v:unknown)=>typeof v==='string'?fromMinutes(toMinutes(v)+shift):v;
 const fields:Record<string,unknown>={repeat:{...r,occurrence,...(r.count!==undefined?{made:(r.made??0)+1}:{})},status:'active'};
 for(const key of COPY[entity])if(value(item,key)!==undefined)fields[key]=value(item,key);
 for(const f of entity==='task'?MOVED_TASK_DATES:DATES)if(typeof value(item,f)==='string')fields[f]=moved(value(item,f));
 // A dateless repeat reappears on its next day.
 if(!anchorField)fields.deferAt=next;
 // Completing again after an undo brings the removed occurrence back. A concurrent create from another device
 // never does: create leaves the deleted flag alone, so a deliberately deleted occurrence stays deleted.
 const head:Op[]=existing?[{op:'restore',entity,id:nextId},...Object.entries(fields).map(([field,v])=>({op:'set' as const,entity,id:nextId,field,value:v}))]
  :[{op:'create',entity,id:nextId,fields}];
 const tags:Op[]=entity==='task'?item.tags.filter(tag=>!state.entities.tag[tag]?.deleted).map(tagId=>({op:'tagAdd',taskId:nextId,tagId})):[];
 const kids=copyChildren(state,entity,id,nextId,moved,!!existing);
 // The new round's own predecessors that point into the round (its subtasks) follow to the copies too.
 const own=fields.dependsOn;if(Array.isArray(own))fields.dependsOn=own.map(d=>d&&typeof d==='object'&&'taskId' in d?{...(d as Record<string,unknown>),taskId:kids.copies.get(String((d as {taskId:unknown}).taskId))??(d as {taskId:unknown}).taskId}:d);
 if(existing&&Array.isArray(own))for(const op of head)if(op.op==='set'&&op.field==='dependsOn')op.value=fields.dependsOn;
 return [...head,...tags,...kids.ops];
}

// Copy the live subtree under a repeating group or project; child ids follow the outline path.
// Subtasks come along with their dates moved, milestone, link and predecessors; a predecessor inside the copied
// group points to its new copy, one outside stays as it is.
function copyChildren(state:State,entity:Entity,from:string,to:string,moved:(v:unknown)=>unknown,restoring:boolean):{ops:Op[];copies:Map<string,string>} {
 const ops:Op[]=[],copies=new Map<string,string>([[from,to]]),links:{childId:string;deps:unknown[];fields:Record<string,unknown>|null}[]=[];
 const walk=(fromKind:'task'|'project',fromId:string,toId:string,path:string,depth:number)=>{
  if(depth>20)return;
  const kids=sortSiblings(Object.values(state.entities.task).filter(t=>{if(t.deleted)return false;const loc=value(t,'location') as {kind?:string;id?:string}|undefined;return loc?.kind===fromKind&&loc.id===fromId;}));
  kids.forEach((kid,index)=>{
   const childPath=path?`${path}.${index}`:String(index),childId=`${to}/${childPath}`;
   if(state.entities.task[childId]&&!restoring)return;
   const fields:Record<string,unknown>={location:{kind:fromKind==='project'?'project':'task',id:toId},status:'active'};
   for(const key of ['name','note','url','flagged','estimateMinutes','rank','milestone'])if(value(kid,key)!==undefined)fields[key]=value(kid,key);
   for(const f of MOVED_TASK_DATES)if(typeof value(kid,f)==='string')fields[f]=moved(value(kid,f));
   copies.set(kid.id,childId);const deps=value(kid,'dependsOn');if(Array.isArray(deps)&&deps.length)links.push({childId,deps,fields:state.entities.task[childId]?null:fields});
   if(state.entities.task[childId])ops.push({op:'restore',entity:'task',id:childId},...Object.entries(fields).map(([field,v])=>({op:'set' as const,entity:'task' as const,id:childId,field,value:v})));
   else ops.push({op:'create',entity:'task',id:childId,fields},...kid.tags.filter(tag=>!state.entities.tag[tag]?.deleted).map(tagId=>({op:'tagAdd' as const,taskId:childId,tagId})));
   walk('task',kid.id,childId,childPath,depth+1);
  });
 };
 walk(entity==='project'?'project':'task',from,to,'',0);
 for(const {childId,deps,fields} of links){
  const remapped=deps.map(d=>d&&typeof d==='object'&&'taskId' in d?{...(d as Record<string,unknown>),taskId:copies.get(String((d as {taskId:unknown}).taskId))??(d as {taskId:unknown}).taskId}:d);
  if(fields)fields.dependsOn=remapped;else ops.push({op:'set',entity:'task',id:childId,field:'dependsOn',value:remapped});
 }
 return {ops,copies};
}
export const isRepeatingFromCompletion=(item:Item|undefined)=>{const r=value(item,'repeat');return validRepeat(r)&&!!r&&(r as Repeat).method==='fromCompletion';};
