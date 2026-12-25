// Duplicate a task with its subtasks, every date moved N months later (docs/timeline.md: recurring work such as a
// quarterly monitoring round, where rounds overlap so a repeat would arrive too late). Pure: ids come from the caller.
import type { Item, Op, State } from './types';
import { rankBetween, sortSiblings } from './rank';
import { taskDependencies } from './dependencies';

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

// The next round's name: "第九次…" → "第十次…" (Chinese or Arabic numerals; 次 季 期 輪 回 屆 週 周 月 年),
// "Q3" → "Q4" stays as is, and every year/month written in the name (2026/11, 2026-11, 2026/11/09) moves N months.
export function nextRoundName(name:string,months:number):string {
 let out=name.replace(/第([0-9]+|[零〇一二兩三四五六七八九十百]+)(次|季|期|輪|回|屆|週|周|月|年)/g,(all,num:string,unit:string)=>{
  const n=parseChinese(num);if(n===null||n>=999)return all;
  return `第${/^[0-9]+$/.test(num)?String(n+1):formatChinese(n+1)}${unit}`;});
 if(months)out=out.replace(/(?<!\d)((?:19|20)\d{2})([/.-])(\d{1,2})(?:\2(\d{1,2}))?(?!\d)/g,(all,y:string,sep:string,m:string,d?:string)=>{
  const month=Number(m);if(month<1||month>12)return all;
  const t=addMonths(Number(y),month,months),mm=m.length===2?String(t.m).padStart(2,'0'):String(t.m);
  if(d===undefined)return `${t.y}${sep}${mm}`;
  const day=Math.min(Number(d),monthDays(t.y,t.m));return `${t.y}${sep}${mm}${sep}${d.length===2?String(day).padStart(2,'0'):String(day)}`;});
 return out;
}

export type DuplicatePreview={id:string;name:string;depth:number;from:string;to:string}[];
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
export function duplicatePreview(state:State,taskId:string,months:number):DuplicatePreview {
 return duplicateSubtree(state,taskId).map(({item,depth})=>{const first=DATE_FIELDS.map(f=>field(item,f)).find((v):v is string=>typeof v==='string'&&!!v)??'';
  return {id:item.id,name:String(field(item,'name')??''),depth,from:first,to:first?shiftMonths(first,months):''};});
}

// Ops for the copy: placed right after the original, every date moved, links inside the subtree point to the copies
// (links to tasks outside stay as they are), completed or dropped subtasks start again as active.
export function duplicateTaskOps(state:State,taskId:string,months:number,name:string,newId:()=>string):{ops:Op[];rootId:string}|null {
 if(duplicateTooLarge(state,taskId))return null;
 const tree=duplicateSubtree(state,taskId);if(!tree.length)return null;
 const ids=new Map(tree.map(({item})=>[item.id,newId()]));
 const root=tree[0].item,loc=field(root,'location') as {kind:'inbox'|'project'|'task';id?:string}|undefined;
 const siblings=loc?.kind&&loc.kind!=='inbox'&&loc.id?live(state,loc.kind==='project'?'project':'task',loc.id):sortSiblings(Object.values(state.entities.task).filter(t=>!t.deleted&&(field(t,'location') as {kind?:string}|undefined)?.kind==='inbox'));
 const at=siblings.findIndex(s=>s.id===root.id),rank=(i:Item|undefined)=>i?String(field(i,'rank')??'')||null:null;
 const ops:Op[]=[];
 for(const {item} of tree){
  const id=ids.get(item.id)!,isRoot=item.id===root.id,parent=field(item,'location') as {kind:string;id?:string}|undefined;
  const fields:Record<string,unknown>={name:isRoot?name:String(field(item,'name')??''),status:'active',
   location:isRoot?(loc??{kind:'inbox'}):{kind:'task',id:ids.get(parent?.id??'')??parent?.id},
   rank:isRoot?rankBetween(rank(root),rank(siblings[at+1])):String(field(item,'rank')??'')||rankBetween(null,null)};
  for(const key of COPY_FIELDS){const v=field(item,key);if(v!==undefined&&v!==null)fields[key]=v;}
  for(const key of DATE_FIELDS){const v=field(item,key);if(typeof v==='string'&&v)fields[key]=shiftMonths(v,months);}
  const deps=taskDependencies(item);if(deps.length)fields.dependsOn=deps.map(d=>({...d,taskId:ids.get(d.taskId)??d.taskId}));
  ops.push({op:'create',entity:'task',id,fields});
  for(const tagId of item.tags)if(!state.entities.tag[tagId]?.deleted)ops.push({op:'tagAdd',taskId:id,tagId});
 }
 return ops.length>MAX_OPS_PER_WRITE?null:{ops,rootId:ids.get(root.id)!};
}
