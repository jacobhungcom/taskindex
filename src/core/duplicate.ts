// Duplicate a task with its subtasks, or a whole project, every date moved N months or weeks later (recurring work such as a
// quarterly monitoring round, where rounds overlap so a repeat would arrive too late). Pure: ids come from the caller.
import type { Item, Op, State } from './types';
import { rankBetween, sortSiblings } from './rank';
import { taskDependencies } from './dependencies';
import { addDays } from './repeat';

const field=(item:Item,key:string)=>item.fields[key]?.value;
const DATE_FIELDS=['deferAt','plannedAt','plannedEndAt','dueAt'] as const;
// Copied as they are; status, completion, repeat and attachments are not (the copy is a fresh round).
const COPY_FIELDS=['note','url','flagged','milestone','estimateMinutes','placeReminder'] as const;
const leap=(y:number)=>y%4===0&&(y%100!==0||y%400===0);
const monthDays=(y:number,m:number)=>[31,leap(y)?29:28,31,30,31,30,31,31,30,31,30,31][m-1];
const addMonths=(y:number,m:number,n:number)=>{const total=y*12+(m-1)+n;return {y:Math.floor(total/12),m:total%12+1};};

// "2027-01-31T17:00" + 1 month = "2027-02-28T17:00" (the day is clamped to the month).
export function shiftMonths(value:string,months:number):string {
 const [y,m,d]=value.slice(0,10).split('-').map(Number),t=addMonths(y,m,months),day=Math.min(d,monthDays(t.y,t.m));
 return `${String(t.y).padStart(4,'0')}-${String(t.m).padStart(2,'0')}-${String(day).padStart(2,'0')}${value.slice(10)}`;
}

const DIGITS='零一二三四五六七八九';
function parseChinese(s:string):number|null {
 if(/^[0-9]+$/.test(s))return Number(s);
 let total=0,current=0;
 for(const ch of s.replace(/兩/g,'二').replace(/〇/g,'零')){
  const digit=DIGITS.indexOf(ch);
  if(digit>=0){current=digit;continue;}
  const unit=ch==='十'?10:ch==='百'?100:0;if(!unit)return null;
  total+=(current||1)*unit;current=0;
 }
 return total+current;
}
function formatChinese(n:number):string {
 if(n<10)return DIGITS[n];
 if(n<20)return '十'+(n%10?DIGITS[n%10]:'');
 if(n<100)return DIGITS[Math.floor(n/10)]+'十'+(n%10?DIGITS[n%10]:'');
 const rest=n%100;return DIGITS[Math.floor(n/100)]+'百'+(rest===0?'':rest<10?'零'+DIGITS[rest]:rest<20?'一'+formatChinese(rest):formatChinese(rest));
}

// How far a copy moves: calendar months (a plain number means months), or whole weeks, which keep the weekday.
export type Shift=number|{unit:'months'|'weeks';count:number};
const weeksOf=(by:Shift)=>typeof by==='object'&&by.unit==='weeks'?by.count:null;
// Weeks to the nearest whole month, for a name that only says year and month (13 weeks = 3 months).
const monthsOf=(by:Shift)=>typeof by==='number'?by:by.unit==='months'?by.count:Math.round(by.count*3/13);
export function shiftDate(value:string,by:Shift):string {
 const weeks=weeksOf(by);return weeks===null?shiftMonths(value,monthsOf(by)):addDays(value.slice(0,10),weeks*7)+value.slice(10);
}
// The same distance in the other unit, so switching units keeps the copy about where it was.
export const convertShift=(count:number,to:'months'|'weeks')=>Math.round(to==='weeks'?count*13/3:count*3/13);

// The next round's name: "第九次…" → "第十次…" (Chinese or Arabic numerals; 次 季 期 輪 回 屆 週 周 月 年),
// "Q3" → "Q4" stays as is, and every year/month written in the name (2026/11, 2026-11, 2026/11/09) moves along.
export function nextRoundName(name:string,by:Shift):string {
 const months=monthsOf(by),weeks=weeksOf(by);
 let out=name.replace(/第([0-9]+|[零〇一二兩三四五六七八九十百]+)(次|季|期|輪|回|屆|週|周|月|年)/g,(all,num:string,unit:string)=>{
  const n=parseChinese(num);if(n===null||n>=999)return all;
  return `第${/^[0-9]+$/.test(num)?String(n+1):formatChinese(n+1)}${unit}`;});
 if(months||weeks)out=out.replace(/(?<!\d)((?:19|20)\d{2})([/.-])(\d{1,2})(?:\2(\d{1,2}))?(?!\d)/g,(all,y:string,sep:string,m:string,d?:string)=>{
  const month=Number(m);if(month<1||month>12)return all;
  const t=addMonths(Number(y),month,months),mm=m.length===2?String(t.m).padStart(2,'0'):String(t.m);
  if(d===undefined)return `${t.y}${sep}${mm}`;
  if(weeks!==null){
   if(Number(d)<1||Number(d)>monthDays(Number(y),month))return all;
   const [ny,nm,nd]=addDays(`${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`,weeks*7).split('-');
   return `${ny}${sep}${m.length===2?nm:Number(nm)}${sep}${d.length===2?nd:Number(nd)}`;}
  const day=Math.min(Number(d),monthDays(t.y,t.m));return `${t.y}${sep}${mm}${sep}${d.length===2?String(day).padStart(2,'0'):String(day)}`;});
 return out;
}

export type DuplicatePreview={id:string;name:string;depth:number;from:string;to:string}[];
type Tree={item:Item;depth:number}[];
const live=(state:State,kind:'task'|'project',id:string)=>sortSiblings(Object.values(state.entities.task).filter(t=>{
 if(t.deleted)return false;const loc=field(t,'location') as {kind?:string;id?:string}|undefined;return loc?.kind===kind&&loc.id===id;}));
// The subtree in outline order (the task itself first), at most 500 tasks.
export function duplicateSubtree(state:State,taskId:string):{item:Item;depth:number}[] {
 const root=state.entities.task[taskId];if(!root||root.deleted)return [];
 const out=[{item:root,depth:0}],walk=(id:string,depth:number)=>{if(depth>20||out.length>=500)return;for(const kid of live(state,'task',id)){if(out.length>=500)return;out.push({item:kid,depth});walk(kid.id,depth+1);}};
 walk(taskId,1);return out;
}
// One transaction holds at most 500 ops (payload.ts); a copy or conversion bigger than that is refused up front.
export const MAX_OPS_PER_WRITE=500;
// True when the subtree goes past what duplicateSubtree walks (500 tasks, 20 levels): a partial copy is never made.
export function duplicateTooLarge(state:State,taskId:string):boolean {
 let count=0;const walk=(id:string,depth:number):boolean=>{for(const kid of live(state,'task',id)){count++;if(count>=500||depth>=20||walk(kid.id,depth+1))return true;}return false;};
 return walk(taskId,1);
}
// What the dialog lists: each task's first date before → after.
export function duplicatePreview(state:State,taskId:string,by:Shift):DuplicatePreview {
 return previewRows(duplicateSubtree(state,taskId),by);
}
const previewRows=(tree:Tree,by:Shift):DuplicatePreview=>tree.map(({item,depth})=>{const first=DATE_FIELDS.map(f=>field(item,f)).find((v):v is string=>typeof v==='string'&&!!v)??'';
  return {id:item.id,name:String(field(item,'name')??''),depth,from:first,to:first?shiftDate(first,by):''};});

// Ops for the copy: placed right after the original, every date moved, links inside the subtree point to the copies
// (links to tasks outside stay as they are), completed or dropped subtasks start again as active.
export function duplicateTaskOps(state:State,taskId:string,by:Shift,name:string,newId:()=>string):{ops:Op[];rootId:string}|null {
 if(duplicateTooLarge(state,taskId))return null;
 const tree=duplicateSubtree(state,taskId);if(!tree.length)return null;
 const ids=new Map(tree.map(({item})=>[item.id,newId()]));
 const root=tree[0].item,loc=field(root,'location') as {kind:'inbox'|'project'|'task';id?:string}|undefined;
 const siblings=loc?.kind&&loc.kind!=='inbox'&&loc.id?live(state,loc.kind==='project'?'project':'task',loc.id):sortSiblings(Object.values(state.entities.task).filter(t=>!t.deleted&&(field(t,'location') as {kind?:string}|undefined)?.kind==='inbox'));
 const at=siblings.findIndex(s=>s.id===root.id),rank=(i:Item|undefined)=>i?String(field(i,'rank')??'')||null:null;
 const ops=copyOps(state,tree,ids,by,item=>item.id===root.id?{name,location:loc??{kind:'inbox'},rank:rankBetween(rank(root),rank(siblings[at+1]))}:null);
 return ops.length>MAX_OPS_PER_WRITE?null:{ops,rootId:ids.get(root.id)!};
}

// The create and tag ops for copied tasks; `place` overrides name, location and rank for a task that is not simply under its copied parent.
function copyOps(state:State,tree:Tree,ids:Map<string,string>,by:Shift,place:(item:Item)=>Record<string,unknown>|null):Op[] {
 const ops:Op[]=[];
 for(const {item} of tree){
  const id=ids.get(item.id)!,parent=field(item,'location') as {kind:string;id?:string}|undefined;
  const fields:Record<string,unknown>={name:String(field(item,'name')??''),status:'active',location:{kind:'task',id:ids.get(parent?.id??'')??parent?.id},
   rank:String(field(item,'rank')??'')||rankBetween(null,null),...place(item)};
  for(const key of COPY_FIELDS){const v=field(item,key);if(v!==undefined&&v!==null)fields[key]=v;}
  for(const key of DATE_FIELDS){const v=field(item,key);if(typeof v==='string'&&v)fields[key]=shiftDate(v,by);}
  const deps=taskDependencies(item);if(deps.length)fields.dependsOn=deps.map(d=>({...d,taskId:ids.get(d.taskId)??d.taskId}));
  ops.push({op:'create',entity:'task',id,fields});
  for(const tagId of item.tags)if(!state.entities.tag[tagId]?.deleted)ops.push({op:'tagAdd',taskId:id,tagId});
 }
 return ops;
}

// Duplicate a whole project: every task in it, in any status, starts again as active in a new project right after the
// original in the same folder. The repeat rule, completion and attachments stay behind; the next review date is the caller's.
const PROJECT_FIELDS=['note','kind','flagged','reviewRule','reviewIntervalDays','reviewOff'] as const;
export function projectTree(state:State,projectId:string):Tree {
 const project=state.entities.project[projectId];if(!project||project.deleted)return [];
 return [{item:project,depth:0},...live(state,'project',projectId).flatMap(top=>duplicateSubtree(state,top.id).map(({item,depth})=>({item,depth:depth+1})))];
}
export const projectPreview=(state:State,projectId:string,by:Shift):DuplicatePreview=>previewRows(projectTree(state,projectId),by);
// Null when the project is gone or the copy does not fit in one write: a partial copy is never made.
export function duplicateProjectOps(state:State,projectId:string,by:Shift,name:string,newId:()=>string):{ops:Op[];projectId:string}|null {
 const project=state.entities.project[projectId];if(!project||project.deleted)return null;
 if(live(state,'project',projectId).some(top=>duplicateTooLarge(state,top.id)))return null;
 const [,...tasks]=projectTree(state,projectId),copyId=newId(),ids=new Map(tasks.map(({item})=>[item.id,newId()]));
 const raw=field(project,'folderId'),folderId=typeof raw==='string'&&state.entities.folder[raw]&&!state.entities.folder[raw].deleted?raw:null;
 const siblings=sortSiblings(Object.values(state.entities.project).filter(p=>!p.deleted&&(field(p,'folderId')??null)===(raw??null)));
 const next=siblings[siblings.findIndex(p=>p.id===projectId)+1],rank=(i:Item|undefined)=>i?String(field(i,'rank')??'')||null:null;
 const fields:Record<string,unknown>={name,status:'active',kind:'parallel',rank:rankBetween(rank(project),rank(next))};
 if(folderId)fields.folderId=folderId;
 for(const key of PROJECT_FIELDS){const v=field(project,key);if(v!==undefined&&v!==null)fields[key]=v;}
 for(const key of DATE_FIELDS){const v=field(project,key);if(typeof v==='string'&&v)fields[key]=shiftDate(v,by);}
 const ops:Op[]=[{op:'create',entity:'project',id:copyId,fields},...copyOps(state,tasks,ids,by,item=>{
  const loc=field(item,'location') as {kind?:string}|undefined;return loc?.kind==='project'?{location:{kind:'project',id:copyId}}:null;})];
 return ops.length>MAX_OPS_PER_WRITE?null:{ops,projectId:copyId};
}
