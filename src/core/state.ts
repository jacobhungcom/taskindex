import type { StoredTransaction } from '../protocol';
import { asPayload } from './payload';
import { canonical } from './canonical';
import { writerOf } from './origin';
import { wouldCycle } from './rank';
import { isRepeatingFromCompletion } from './repeat';
import type { Conflict,Entity,Item,Op,State,TaskFilter,TaskStatus,TaskView,Version } from './types';
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
// Fields that may have a recorded conflict, per conflicts array, so settle skips the scan for every other write
// (a long log with many conflicts was O(writes x conflicts)). A superset is fine: settle still checks the array.
const conflictKeys=new WeakMap<Conflict[],Set<string>>();
const conflictKey=(entity:string,id:string,field:string)=>`${entity}\u0000${id}\u0000${field}`;
const keysOf=(list:Conflict[])=>{let keys=conflictKeys.get(list);if(!keys){keys=new Set(list.map(c=>conflictKey(c.entity,c.id,c.field)));conflictKeys.set(list,keys);}return keys;};
const pushConflict=(s:State,c:Conflict)=>{s.conflicts.push(c);conflictKeys.get(s.conflicts)?.add(conflictKey(c.entity,c.id,c.field));};
const filterConflicts=(s:State,keep:(c:Conflict)=>boolean)=>{const keys=conflictKeys.get(s.conflicts);s.conflicts=s.conflicts.filter(keep);if(keys)conflictKeys.set(s.conflicts,keys);};
const empty=():State=>({entities:{task:{},project:{},folder:{},tag:{},perspective:{}},conflicts:[],transactions:{},tips:{},moveVersions:{},blockedMoves:{},tagVersions:{},linear:true,lastTxId:null});
export const stableStringify=(state:State):string=>canonical(state);
export function replay(log:StoredTransaction[]):State {const state=empty();for(const tx of [...log].sort((a,b)=>a.seq-b.seq))applyInPlace(state,tx);return state;}
export function apply(state:State,tx:StoredTransaction):State {
 if(state.transactions[tx.id])return state;
 const s:State=structuredClone(state);
 return applyInPlace(s,tx);
}
export function applyInPlace(s:State,tx:StoredTransaction):State {
 if(s.transactions[tx.id])return s;
 const linearStep=s.linear&&(s.lastTxId===null?tx.parents.length===0:tx.parents.length===1&&tx.parents[0]===s.lastTxId);
 const ancestors=new Map<string,boolean>();
 const isAncestor=(candidate:string):boolean=>{
  if(candidate===tx.id)return true;
  if(linearStep&&!!s.transactions[candidate])return true;
  if(ancestors.has(candidate))return ancestors.get(candidate)!;
  const target=s.transactions[candidate];if(!target)return false;
  const seen=new Set<string>();const stack=[...tx.parents];
  while(stack.length){const id=stack.pop()!;if(id===candidate){ancestors.set(candidate,true);return true}if(seen.has(id))continue;seen.add(id);const p=s.transactions[id];if(p&&p.seq>target.seq)stack.push(...p.parents);}
  ancestors.set(candidate,false);return false;
 };
 const moved=new Map<Entity,Set<string>>();
 const incoming=(value:unknown):Version=>({value,hlc:tx.hlc,txId:tx.id,seq:tx.seq});
 const wins=(a:Version,b:Version)=>cmp(a.hlc,b.hlc)>0||(a.hlc===b.hlc&&cmp(a.txId,b.txId)>0);
 const conflict=(entity:Entity,id:string,field:string,winner?:Version,loser?:Version,reason?:string)=>pushConflict(s,{entity,id,field,winner,loser,reason,txId:tx.id});
 // A write that descends from both sides of a recorded conflict settles it: someone saw both and chose (docs/sync-core-v0.md, 衝突處理).
 const settle=(entity:Entity,id:string,field:string)=>{
  if(!s.conflicts.length||!keysOf(s.conflicts).has(conflictKey(entity,id,field)))return;
  const done=(c:Conflict)=>c.entity===entity&&c.id===id&&c.field===field&&(!c.winner||isAncestor(c.winner.txId))&&(!c.loser||isAncestor(c.loser.txId));
  if(s.conflicts.some(done))filterConflicts(s,c=>!done(c));
 };
 const write=(entity:Entity,id:string,field:string,value:unknown,generated=false)=>{
  const item=s.entities[entity][id];if(!item){conflict(entity,id,field,undefined,incoming(value),'找不到項目');return;}
  settle(entity,id,field);
  const next=incoming(value),prev=item.fields[field];
  const moving=(entity==='task'&&field==='location')||((entity==='folder'||entity==='tag')&&field==='parentId');
  if(moving){
   const versions=s.moveVersions[entity]??(s.moveVersions[entity]={});
   const history=versions[id]??(versions[id]=[]);
   if(history.length&&history[history.length-1].txId===tx.id)history[history.length-1]=next;else history.push(next);
   const ids=moved.get(entity)??new Set<string>();ids.add(id);moved.set(entity,ids);
  }
  if(prev&&prev.txId!==tx.id&&!isAncestor(prev.txId)){
   // Two devices generated the same next occurrence of a from-completion repeat: the earlier completion wins (spec 5).
   const earliest=generated&&(entity==='task'||entity==='project')&&['dueAt','deferAt','plannedAt'].includes(field)&&isRepeatingFromCompletion(item)&&typeof prev.value==='string'&&typeof value==='string';
   if(earliest){const newWins=String(value)<String(prev.value)||(value===prev.value&&wins(next,prev));conflict(entity,id,field,newWins?next:prev,newWins?prev:next,'這一期在兩台裝置都勾了完成，以較早完成為準');if(newWins)item.fields[field]=next;return;}
   const newWins=wins(next,prev);
   if(canonical(next.value)!==canonical(prev.value))conflict(entity,id,field,newWins?next:prev,newWins?prev:next);
   if(!newWins)return;
  }
  // Tree priority is HLC/txId even for a causal write with a lower clock. The full materializer uses the same order.
  if(!moving||!prev||prev.txId===tx.id||wins(next,prev))item.fields[field]=next;
  if(field==='deleted')item.deleted=Boolean(value);
 };
 const tag=(op:'tagAdd'|'tagRemove',taskId:string,tagId:string)=>{
  const item=s.entities.task[taskId];if(!item){conflict('task',taskId,`tag:${tagId}`,undefined,incoming(op),'找不到項目');return;}
  settle('task',taskId,`tag:${tagId}`);
  const key=`${taskId}\u0000${tagId}`,record=s.tagVersions[key]??{tokens:{}};
  const side=op==='tagAdd'?'add':'remove',next=incoming(true),previous=record[side];
  if(!previous||isAncestor(previous.txId)||wins(next,previous))record[side]=next;
  if(op==='tagAdd'){
   record.tokens[tx.id]=next;
   if(record.remove&&!isAncestor(record.remove.txId))conflict('task',taskId,`tag:${tagId}`,next,record.remove);
  }else{
   for(const [id,add] of Object.entries(record.tokens)){
    if(isAncestor(id))delete record.tokens[id];
    else conflict('task',taskId,`tag:${tagId}`,add,next);
   }
  }
  s.tagVersions[key]=record;
  item.tags=item.tags.filter(x=>x!==tagId);if(Object.keys(record.tokens).length)item.tags.push(tagId);item.tags.sort(cmp);
 };
 const payload=asPayload(tx.payload);
 if(!payload)conflict('task','', 'payload',undefined,undefined,'格式不支援');
 else for(const op of payload.ops as Op[]){
  if(op.op==='create'){
   const existing=s.entities[op.entity][op.id];
   if(!existing)s.entities[op.entity][op.id]={id:op.id,fields:{},deleted:false,tags:[]};
   else if((op.entity==='task'||op.entity==='project')&&op.id.includes('~')&&'repeat' in op.fields){const first=Object.values(existing.fields).sort((a,b)=>a.seq-b.seq)[0];if(first&&first.txId!==tx.id&&!isAncestor(first.txId))conflict(op.entity,op.id,'repeat',first,incoming(op.fields.repeat),'兩台裝置都產生了這一期重複任務，已合成一筆');}
   // Repeat ops sort first so date writes can see the series method.
   for(const [field,value] of Object.entries(op.fields).sort(([a],[b])=>a==='repeat'?-1:b==='repeat'?1:cmp(a,b)))write(op.entity,op.id,field,value,(op.entity==='task'||op.entity==='project')&&op.id.includes('~'));
  }else if(op.op==='set')write(op.entity,op.id,op.field,op.value);
  else if(op.op==='delete'||op.op==='restore')write(op.entity,op.id,'deleted',op.op==='delete');
  else if(op.op==='tagAdd'||op.op==='tagRemove')tag(op.op,op.taskId,op.tagId);
 }
 // Rebuild only tree kinds touched by this transaction, from all versions rather than the current tree.
 // A higher-priority accepted edge is fixed; a rejected edge leaves its item eligible for an older version.
 for(const [entity,ids] of moved){
  const field=entity==='task'?'location':'parentId',versions=s.moveVersions[entity]!;
  const parentOf=(value:unknown)=>entity==='task'?(value&&typeof value==='object'&&'kind' in value&&value.kind==='task'&&'id' in value?String(value.id):null):typeof value==='string'?value:null;
  // With no rejected candidates, the current tree already contains each item's highest-priority version.
  // If the tentative replacements are acyclic, greedy reconstruction would accept exactly those versions.
  // Otherwise (including any previously rejected edge) rebuild so old rejected moves can become live again.
  if(!s.blockedMoves[entity]&&![...ids].some(id=>wouldCycle(s,entity,id,parentOf(s.entities[entity][id].fields[field]?.value))))continue;
  s.blockedMoves[entity]=false;
  for(const id of Object.keys(versions))delete s.entities[entity][id].fields[field];
  filterConflicts(s,c=>!(c.entity===entity&&c.field===field&&c.reason==='移動會形成迴圈'));
  const candidates=Object.entries(versions).flatMap(([id,history])=>history.map(version=>({id,version})))
   .sort((a,b)=>cmp(b.version.hlc,a.version.hlc)||cmp(b.version.txId,a.version.txId)||cmp(a.id,b.id));
  const accepted=new Set<string>();
  for(const {id,version} of candidates){
   if(accepted.has(id))continue;
   if(wouldCycle(s,entity,id,parentOf(version.value))){
    s.blockedMoves[entity]=true;
    pushConflict(s,{entity,id,field,loser:version,reason:'移動會形成迴圈',txId:version.txId});continue;
   }
   s.entities[entity][id].fields[field]=version;accepted.add(id);
  }
 }
 s.transactions[tx.id]={seq:tx.seq,parents:[...tx.parents],deviceId:writerOf(tx)};
 for(const p of tx.parents)delete s.tips[p];s.tips[tx.id]=true;
 s.linear=linearStep;s.lastTxId=tx.id;
 return s;
}
export const frontier=(state:State):string[]=>Object.keys(state.tips).sort(cmp);
export function taskStatus(item:Item):TaskStatus {
 const explicit=item.fields.status?.value;
 if(explicit==='active'||explicit==='onHold'||explicit==='completed'||explicit==='dropped')return explicit;
 return item.fields.completedAt?.value?'completed':'active';
}
export function tagDescendants(state:State,tagId:string):Set<string> {
 const result=new Set<string>();
 const root=state.entities.tag[tagId];
 if(!root||root.deleted)return result;
 result.add(tagId);
 let changed=true;
 while(changed){changed=false;for(const tag of Object.values(state.entities.tag)){
  if(tag.deleted||result.has(tag.id))continue;
  const parent=tag.fields.parentId?.value;
  if(typeof parent==='string'&&result.has(parent)){result.add(tag.id);changed=true;}
 }}
 return result;
}
const MAX_CONTAINER_DEPTH=128;
type TaskChain={root:TaskView['location'];closed:boolean;deleted:boolean};
export function taskContainerChain(state:State,id:string,memo:Map<string,TaskChain>):TaskChain {
 const path:string[]=[],seen=new Set<string>();
 let cursor=id,base:TaskChain={root:undefined,closed:false,deleted:false};
 while(true){
  const cached=memo.get(cursor);if(cached){base=cached;break;}
  if(seen.has(cursor)||path.length>=MAX_CONTAINER_DEPTH)break;
  const item=state.entities.task[cursor];if(!item)break;
  seen.add(cursor);path.push(cursor);
  const location=item.fields.location?.value as TaskView['location'];
  if(location?.kind==='task'&&typeof location.id==='string'){cursor=location.id;continue;}
  if(location?.kind==='project'||location?.kind==='inbox')base={root:location,closed:false,deleted:false};
  break;
 }
 for(let index=path.length-1;index>=0;index--){
  const item=state.entities.task[path[index]];
  const status=taskStatus(item);
  base={root:base.root,closed:base.closed||status==='completed'||status==='dropped',deleted:base.deleted||item.deleted};
  memo.set(item.id,base);
 }
 return base;
}
export function folderDescendants(state:State,folderId:string):Set<string> {
 const found=new Set<string>(),root=state.entities.folder[folderId];
 if(!root||root.deleted)return found;
 const children=new Map<string,string[]>();
 for(const folder of Object.values(state.entities.folder)){
  if(folder.deleted)continue;
  const parent=folder.fields.parentId?.value;
  if(typeof parent!=='string')continue;
  const siblings=children.get(parent)??[];siblings.push(folder.id);children.set(parent,siblings);
 }
 const queue:[string,number][]=[[folderId,0]];
 for(let index=0;index<queue.length;index++){
  const [id,depth]=queue[index];if(found.has(id))continue;found.add(id);
  if(depth>=MAX_CONTAINER_DEPTH)continue;
  for(const child of children.get(id)??[])if(!found.has(child))queue.push([child,depth+1]);
 }
 return found;
}
export function query(state:State,filter:TaskFilter={}):TaskView[]{
 const result:TaskView[]=[];
 const matchingTags=filter.tagId?tagDescendants(state,filter.tagId):null;
 const folders=filter.folderId?folderDescendants(state,filter.folderId):null;
 const folderProjects=folders?new Set(Object.values(state.entities.project).filter(project=>!project.deleted&&folders.has(String(project.fields.folderId?.value??''))).map(project=>project.id)):null;
 const chainMemo=new Map<string,TaskChain>();
 for(const item of Object.values(state.entities.task)){
  const get=(k:string)=>item.fields[k]?.value;
  const location=get('location') as TaskView['location'];
  const chain=taskContainerChain(state,item.id,chainMemo);
  const project=chain.root?.kind==='project'?state.entities.project[chain.root.id]:undefined;
  if(!filter.includeDeleted&&(chain.deleted||project?.deleted))continue;
  if(!filter.includeCompleted&&(chain.closed||(project&&['completed','dropped'].includes(String(project.fields.status?.value)))))continue;
  const status=taskStatus(item);
  if(filter.inbox&&location?.kind!=='inbox')continue;
  if(filter.projectId&&(!state.entities.project[filter.projectId]||(filter.includeDescendants===false?(location?.kind!=='project'||location.id!==filter.projectId):(chain.root?.kind!=='project'||chain.root.id!==filter.projectId))))continue;
  if(folderProjects&&!(chain.root?.kind==='project'&&folderProjects.has(chain.root.id)))continue;
  if(matchingTags&&!item.tags.some(id=>matchingTags.has(id)))continue;
  if(filter.dueBefore&&(!(typeof get('dueAt')==='string')||String(get('dueAt'))>filter.dueBefore))continue;
  if(filter.flagged!==undefined&&get('flagged')!==filter.flagged)continue;
  if(filter.keyword&&!`${get('name')??''} ${get('note')??''}`.toLowerCase().includes(filter.keyword.toLowerCase()))continue;
  result.push({id:item.id,name:String(get('name')??''),status,note:get('note') as string|undefined,url:get('url') as string|undefined,location,rank:get('rank') as string|undefined,dueAt:get('dueAt') as string|undefined,deferAt:get('deferAt') as string|undefined,plannedAt:get('plannedAt') as string|undefined,completedAt:get('completedAt') as string|undefined,flagged:get('flagged') as boolean|undefined,deleted:item.deleted,tags:[...item.tags]});
 }
 return result.sort((a,b)=>cmp(a.id,b.id));
}
export function compactTasks(state:State,views:TaskView[],includeDeleted=false):Record<string,unknown>[] {
 const memo=new Map<string,TaskChain>();
 return views.map(view=>{
  const row:Record<string,unknown>={id:view.id,name:view.name,status:view.status};
  for(const date of ['dueAt','deferAt','plannedAt'] as const)if(view[date])row[date]=view[date];
  if(view.flagged===true)row.flagged=true;
  if(includeDeleted&&view.deleted)row.deleted=true;
  if(view.note)row.hasNote=true;
  const root=taskContainerChain(state,view.id,memo).root;
  if(root?.kind==='project'){
   row.projectId=root.id;
   const project=state.entities.project[root.id];
   if(project)row.projectName=String(project.fields.name?.value??'');
  }
  if(view.location?.kind==='task'){
   row.parentId=view.location.id;
   const parent=state.entities.task[view.location.id];
   if(parent)row.parentName=String(parent.fields.name?.value??'');
  }
  const tags=view.tags.map(id=>({id,item:state.entities.tag[id]})).filter(pair=>pair.item&&!pair.item.deleted).sort((a,b)=>cmp(a.id,b.id));
  if(tags.length){row.tagIds=tags.map(pair=>pair.id);row.tagNames=tags.map(pair=>String(pair.item.fields.name?.value??''));}
  return row;
 });
}
export function compactProjects(state:State,includeDeleted=false):Record<string,unknown>[] {
 return Object.values(state.entities.project).filter(project=>includeDeleted||!project.deleted).map(project=>{
  const get=(name:string)=>project.fields[name]?.value;
  const row:Record<string,unknown>={id:project.id,name:String(get('name')??'')};
  for(const name of ['status','kind','dueAt'] as const)if(get(name)!=null)row[name]=get(name);
  if(get('flagged')===true)row.flagged=true;
  const folderId=get('folderId');
  if(typeof folderId==='string'){
   row.folderId=folderId;
   const names:string[]=[],seen=new Set<string>();let cursor:string|null=folderId;
   while(cursor&&names.length<MAX_CONTAINER_DEPTH&&!seen.has(cursor)){
    seen.add(cursor);const folder:Item|undefined=state.entities.folder[cursor];if(!folder)break;
    names.push(String(folder.fields.name?.value??''));
    const parent:unknown=folder.fields.parentId?.value;cursor=typeof parent==='string'?parent:null;
   }
   if(names.length)row.folderPath=names.reverse().join('/');
  }
  return row;
 });
}
