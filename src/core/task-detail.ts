import type { Item, Op, State, TaskStatus, Version } from './types';
import { taskStatus } from './state';
import { nextOccurrenceOps } from './repeat';
import { placementRank } from './placement';
import { sortSiblings } from './rank';
const field=(i:Item,k:string)=>i.fields[k]?.value;
export function taskUpdateOps(state:State,id:string,key:string,value:unknown,now:string):Op[] {
 const item=state.entities.task[id];if(!item||item.deleted)return [];
 if(key!=='status')return JSON.stringify(field(item,key)??null)===JSON.stringify(value)?[]:[{op:'set',entity:'task',id,field:key,value}];
 const next=value as TaskStatus;if(taskStatus(item)===next)return [];
 const ops:Op[]=[{op:'set',entity:'task',id,field:'status',value:next}];
 if(next==='completed'){
  ops.push({op:'set',entity:'task',id,field:'completedAt',value:now});
  if(field(item,'droppedAt'))ops.push({op:'set',entity:'task',id,field:'droppedAt',value:null});
  ops.push(...nextOccurrenceOps(state,id,now,now));
 }else if(next==='dropped'){
  ops.push({op:'set',entity:'task',id,field:'droppedAt',value:now},...nextOccurrenceOps(state,id,now,now));
  if(field(item,'completedAt'))ops.push({op:'set',entity:'task',id,field:'completedAt',value:null});
 }else for(const key of ['completedAt','droppedAt'])if(field(item,key))ops.push({op:'set',entity:'task',id,field:key,value:null});
 return ops;
}
export function projectChoiceItems(state:State,current:string|undefined,label:(i:Item)=>string,held:string) {
 const live=(entity:'project'|'folder')=>Object.values(state.entities[entity]).filter(i=>!i.deleted);
 const out:{project:Item;path:string}[]=[],usable=(p:Item)=>p.id===current||!['completed','dropped'].includes(String(field(p,'status')));
 const add=(p:Item,trail:string[])=>out.push({project:p,path:[...trail,label(p)].join(' › ')+(field(p,'status')==='onHold'?` (${held})`:'')});
 for(const p of sortSiblings(live('project').filter(p=>!field(p,'folderId')&&usable(p))))add(p,[]);
 const walk=(parent:string|null,trail:string[],depth:number)=>{if(depth>10)return;for(const f of sortSiblings(live('folder').filter(f=>(field(f,'parentId')??null)===parent))){const here=[...trail,label(f)];for(const p of sortSiblings(live('project').filter(p=>field(p,'folderId')===f.id&&usable(p))))add(p,here);walk(f.id,here,depth+1);}};
 walk(null,[],0);return out;
}
export function tagChoiceItems(state:State,label:(i:Item)=>string) {
 const out:{tag:Item;trail:string[]}[]=[];
 const walk=(parent:string|null,trail:string[],depth:number)=>{if(depth>10)return;for(const tag of sortSiblings(Object.values(state.entities.tag).filter(i=>!i.deleted&&(field(i,'parentId')??null)===parent&&field(i,'status')!=='dropped'))){out.push({tag,trail});walk(tag.id,[...trail,label(tag)],depth+1);}};
 walk(null,[],0);return out;
}
export function canCreateTag(state:State,raw:string,label:(tag:Item)=>string=tag=>String(field(tag,'name')??''),fold:(text:string)=>string=text=>text.toLowerCase()) {const name=raw.trim();return !!name&&!name.includes('›')&&!Object.values(state.entities.tag).some(tag=>!tag.deleted&&fold(label(tag))===fold(name));}
export function latestTaskVersion(state:State,item:Item):Version|undefined {
 const versions=Object.values(item.fields);
 for(const [key,record] of Object.entries(state.tagVersions))if(key.startsWith(`${item.id}\u0000`)){if(record.add)versions.push(record.add);if(record.remove)versions.push(record.remove);}
 return versions.sort((a,b)=>b.seq-a.seq)[0];
}
export function pickerMatches(path:string,query:string,aliases:string[]=[]):boolean {
 const normalize=(text:string)=>text.normalize('NFKC').toLowerCase();
 const needle=normalize(query).trim();return [path,...aliases].some(text=>normalize(text).includes(needle));
}
/** A new tag at the end of its level; nothing when the name is empty, taken or holds the level mark, or the parent is gone. */
export function newTagOps(state:State,id:string,name:string,parentId:string|null=null):Op[] {
 const parent=parentId?state.entities.tag[parentId]:null;
 if(!canCreateTag(state,name)||(parentId&&(!parent||parent.deleted)))return [];
 const rank=placementRank(state,{entity:'tag',id,container:parentId});
 return [{op:'create',entity:'tag',id,fields:{name:name.trim(),status:'active',...(parentId?{parentId}:{}),...(rank?{rank}:{})}}];
}
export function taskTagOps(state:State,taskId:string,tagId:string,name?:string):Op[] {
 const task=state.entities.task[taskId];if(!task||task.deleted)return [];
 if(name!==undefined){
  const create=newTagOps(state,tagId,name);
  return create.length?[...create,{op:'tagAdd',taskId,tagId}]:[];
 }
 const tag=state.entities.tag[tagId];if(!tag||tag.deleted)return [];
 return [{op:task.tags.includes(tagId)?'tagRemove':'tagAdd',taskId,tagId}];
}

// Status writes from AI tools carry their own dates: completed/dropped get completedAt/droppedAt (now unless supplied),
// the other finished date is cleared, and reopening clears both — the same rule taskUpdateOps applies for the web.
export function statusDateOps(state:State,ops:Op[],now:string):Op[] {
 const extra:Op[]=[];
 for(const op of ops){
  if(op.op!=='set'||op.field!=='status'||(op.entity!=='task'&&op.entity!=='project'))continue;
  const item=state.entities[op.entity][op.id];if(!item)continue;
  if((op.entity==='task'?taskStatus(item):String(field(item,'status')??'active'))===op.value)continue;
  const dates=op.entity==='task'?['completedAt','droppedAt']:['completedAt'];
  const supplied=(key:string)=>ops.some(o=>o.op==='set'&&o.entity===op.entity&&o.id===op.id&&o.field===key);
  const keep=op.value==='completed'?'completedAt':op.value==='dropped'?'droppedAt':null;
  for(const key of dates){
   if(supplied(key))continue;
   if(key===keep)extra.push({op:'set',entity:op.entity,id:op.id,field:key,value:now});
   else if(field(item,key))extra.push({op:'set',entity:op.entity,id:op.id,field:key,value:null});
  }
 }
 return [...ops,...extra];
}
