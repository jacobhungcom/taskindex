// Turn an action into a project (docs/timeline.md): its direct subtasks become the project's top-level actions, deeper
// ones stay under their own parents, and the action itself is deleted (it can be restored). Pure: ids come from the caller.
import type { Item, Op, State } from './types';
import { rankBetween, sortSiblings } from './rank';
import { taskDependencies } from './dependencies';

const field=(item:Item,key:string)=>item.fields[key]?.value;
// What a project can hold of an action; the rest is listed as lost so the dialog can say so.
const CARRIED=['note','flagged','deferAt','dueAt'] as const;
const LOST=['plannedAt','plannedEndAt','milestone','estimateMinutes','url','repeat','placeReminder','attachments','dependsOn'] as const;
export type ProjectConversion={ops:Op[];undo:Op[];children:number;dependents:number;lost:string[]};

export function taskToProjectOps(state:State,taskId:string,projectId:string,folderId:string|null):ProjectConversion|null {
 const task=state.entities.task[taskId];if(!task||task.deleted)return null;
 if(folderId&&(!state.entities.folder[folderId]||state.entities.folder[folderId].deleted))return null;
 const siblings=sortSiblings(Object.values(state.entities.project).filter(p=>!p.deleted&&(field(p,'folderId')??null)===folderId));
 const last=siblings.at(-1),lastRank=last?String(field(last,'rank')??'')||null:null;
 const fields:Record<string,unknown>={name:String(field(task,'name')??''),status:'active',kind:'parallel',rank:rankBetween(lastRank,null)};
 if(folderId)fields.folderId=folderId;
 for(const key of CARRIED){const value=field(task,key);if(value!==undefined&&value!==null&&value!=='')fields[key]=value;}
 const kids=sortSiblings(Object.values(state.entities.task).filter(t=>{if(t.deleted)return false;const loc=field(t,'location') as {kind?:string;id?:string}|undefined;return loc?.kind==='task'&&loc.id===taskId;}));
 const ops:Op[]=[{op:'create',entity:'project',id:projectId,fields},
  ...kids.map((kid):Op=>({op:'set',entity:'task',id:kid.id,field:'location',value:{kind:'project',id:projectId}})),
  {op:'delete',entity:'task',id:taskId}];
 const undo:Op[]=[{op:'restore',entity:'task',id:taskId},
  ...kids.map((kid):Op=>({op:'set',entity:'task',id:kid.id,field:'location',value:{kind:'task',id:taskId}})),
  {op:'delete',entity:'project',id:projectId}];
 const dependents=Object.values(state.entities.task).filter(t=>!t.deleted&&t.id!==taskId&&taskDependencies(t).some(d=>d.taskId===taskId)).length;
 const lost=[...LOST.filter(key=>{const value=field(task,key);return value!==undefined&&value!==null&&value!==''&&value!==false&&!(Array.isArray(value)&&!value.length);}),...(task.tags.some(id=>state.entities.tag[id]&&!state.entities.tag[id].deleted)?['tags']:[])];
 // One transaction holds at most 500 ops; a bigger conversion is refused rather than half written.
 return ops.length>500||undo.length>500?null:{ops,undo,children:kids.length,dependents,lost};
}
// The folder a converted action's project goes to by default: the folder of the project it sits in (top level otherwise).
export function conversionFolder(state:State,taskId:string):string|null {
 let item=state.entities.task[taskId];
 for(let i=0;item&&i<64;i++){const loc=field(item,'location') as {kind?:string;id?:string}|undefined;
  if(loc?.kind==='task'&&loc.id){item=state.entities.task[loc.id];continue;}
  if(loc?.kind==='project'&&loc.id){const folder=state.entities.project[loc.id]?field(state.entities.project[loc.id],'folderId'):null;return typeof folder==='string'&&folder&&state.entities.folder[folder]&&!state.entities.folder[folder].deleted?folder:null;}
  return null;}
 return null;
}
