// Undo a whole AI batch (spec 6, docs/ai-undo.md). A batch is every transaction with the same requestId (MCP sends
// `<tokenId>:<batchId>` for one conversation request). Before each batch transaction is applied, trackBatch records the
// value each field and tag pair had, so an undo can put it back even when the earlier value was written long ago.
// The host keeps the index next to its replayed State and rebuilds it with the State.
//
// undoPlan follows spec 6:
// - Items the batch created are deleted (to the trash, restorable), unless they hold your things: a task, project or
//   folder you added or moved into them (not placed there by this batch). Then they stay and nothing of yours moves.
// - Fields and tags the batch changed on items that existed before go back to their earlier value; one you changed
//   again afterwards is skipped and reported.
// - The undo itself is an ordinary transaction sent with requestId `undo:<requestId>`, so undoing the undo uses the
//   same rule ("復原撤銷"), and the list knows each batch's state from the chain.
import type { StoredTransaction } from '../protocol';
import { asPayload, validField } from './payload';
import type { Entity, Op, State, Version } from './types';
import { toDays } from './created';

export type BatchChange = {kind:'create'|'set'|'delete'|'restore'|'tagAdd'|'tagRemove';entity:Entity;id:string;field?:string;value?:unknown;tagId?:string};
export type Batch = {
 requestId:string;deviceId:string;txIds:string[];firstSeq:number;receivedAt:string;hlc:string;
 created:{entity:Entity;id:string}[];
 before:Record<string,{entity:Entity;id:string;field:string;version?:Version}>;
 tagBefore:Record<string,{taskId:string;tagId:string;had:boolean}>;
 changes:BatchChange[];
};
export type BatchIndex = Map<string,Batch>;
export const UNDO_PREFIX = 'undo:';
// The value a field has before anything sets it, for fields where null is not a valid write.
const FIRST_VALUES:Record<string,unknown> = {flagged:false,status:'active',kind:'parallel'};
const key=(...parts:string[])=>parts.join('\u0000');

// Call before applyInPlace(state, tx): it reads the values the transaction is about to replace.
export function trackBatch(index:BatchIndex,state:State,tx:StoredTransaction):void {
 const requestId=tx.requestId;if(!requestId||state.transactions[tx.id])return;
 const payload=asPayload(tx.payload);if(!payload)return;
 let batch=index.get(requestId);
 if(!batch){batch={requestId,deviceId:tx.deviceId,txIds:[],firstSeq:tx.seq,receivedAt:tx.receivedAt,hlc:tx.hlc,created:[],before:{},tagBefore:{},changes:[]};index.set(requestId,batch);}
 batch.txIds.push(tx.id);batch.receivedAt=tx.receivedAt;batch.hlc=tx.hlc;
 const created=new Set(batch.created.map(c=>key(c.entity,c.id)));
 const remember=(entity:Entity,id:string,field:string)=>{
  const k=key(entity,id,field);if(k in batch!.before||created.has(key(entity,id)))return;
  batch!.before[k]={entity,id,field,version:state.entities[entity][id]?.fields[field]};
 };
 for(const op of payload.ops as Op[]){
  if(op.op==='create'){
   if(!state.entities[op.entity][op.id]&&!created.has(key(op.entity,op.id))){batch.created.push({entity:op.entity,id:op.id});created.add(key(op.entity,op.id));batch.changes.push({kind:'create',entity:op.entity,id:op.id});}
   else for(const [field,value] of Object.entries(op.fields)){remember(op.entity,op.id,field);batch.changes.push({kind:'set',entity:op.entity,id:op.id,field,value});}
  }else if(op.op==='set'){remember(op.entity,op.id,op.field);if(!created.has(key(op.entity,op.id)))batch.changes.push({kind:'set',entity:op.entity,id:op.id,field:op.field,value:op.value});}
  else if(op.op==='delete'||op.op==='restore'){remember(op.entity,op.id,'deleted');if(!created.has(key(op.entity,op.id)))batch.changes.push({kind:op.op,entity:op.entity,id:op.id});}
  else if(op.op==='tagAdd'||op.op==='tagRemove'){
   if(created.has(key('task',op.taskId)))continue;
   const k=key(op.taskId,op.tagId);
   if(!(k in batch.tagBefore))batch.tagBefore[k]={taskId:op.taskId,tagId:op.tagId,had:!!state.entities.task[op.taskId]?.tags.includes(op.tagId)};
   batch.changes.push({kind:op.op,entity:'task',id:op.taskId,tagId:op.tagId});
  }
 }
}

// How many times a batch has been undone (0 = in effect, 1 = undone, 2 = undo taken back, ...).
export function undoDepth(index:BatchIndex,requestId:string):number {let n=0;while(index.has(UNDO_PREFIX.repeat(n+1)+requestId))n++;return n;}

export type UndoPlan = {ops:Op[];deleted:number;kept:number;reverted:number;skipped:{entity:Entity;id:string;field:string}[]};
export function undoPlan(state:State,index:BatchIndex,requestId:string):UndoPlan {
 const depth=undoDepth(index,requestId),batch=index.get(UNDO_PREFIX.repeat(depth)+requestId);
 const plan:UndoPlan={ops:[],deleted:0,kept:0,reverted:0,skipped:[]};if(!batch)return plan;
 const mine=new Set(batch.txIds),created=new Set(batch.created.map(c=>key(c.entity,c.id)));
 const fromBatch=(v?:Version)=>!!v&&mine.has(v.txId);
 // Placed by this batch: created by it, or moved there by it (its write is still the current location).
 const batchPlaced=(entity:Entity,id:string,field:string)=>created.has(key(entity,id))||fromBatch(state.entities[entity][id]?.fields[field]);
 const children=(entity:Entity,id:string):{entity:Entity;id:string;field:string}[]=>{
  const out:{entity:Entity;id:string;field:string}[]=[];
  if(entity==='task'||entity==='project')for(const t of Object.values(state.entities.task)){const at=t.fields.location?.value as {kind?:string;id?:string}|undefined;if(!t.deleted&&at?.kind===entity&&at.id===id)out.push({entity:'task',id:t.id,field:'location'});}
  if(entity==='folder'){
   for(const p of Object.values(state.entities.project))if(!p.deleted&&p.fields.folderId?.value===id)out.push({entity:'project',id:p.id,field:'folderId'});
   for(const f of Object.values(state.entities.folder))if(!f.deleted&&f.fields.parentId?.value===id)out.push({entity:'folder',id:f.id,field:'parentId'});
  }
  if(entity==='tag')for(const t of Object.values(state.entities.tag))if(!t.deleted&&t.fields.parentId?.value===id)out.push({entity:'tag',id:t.id,field:'parentId'});
  return out;
 };
 const memo=new Map<string,boolean>();
 const holdsYours=(entity:Entity,id:string):boolean=>{
  const k=key(entity,id);if(memo.has(k))return memo.get(k)!;memo.set(k,false);
  let yours=children(entity,id).some(c=>!batchPlaced(c.entity,c.id,c.field)||(created.has(key(c.entity,c.id))&&holdsYours(c.entity,c.id)));
  // A tag the batch created but you put on your own tasks is yours too.
  if(!yours&&entity==='tag')yours=Object.values(state.entities.task).some(t=>!t.deleted&&!created.has(key('task',t.id))&&t.tags.includes(id)&&!fromBatch(state.tagVersions[key(t.id,id)]?.add));
  memo.set(k,yours);return yours;
 };
 for(const {entity,id} of batch.created){
  const item=state.entities[entity][id];if(!item||item.deleted)continue;
  if(holdsYours(entity,id)){plan.kept++;continue;}
  plan.ops.push({op:'delete',entity,id});plan.deleted++;
 }
 for(const {entity,id,field,version} of Object.values(batch.before)){
  const item=state.entities[entity][id];if(!item)continue;
  const now=item.fields[field];
  if(!fromBatch(now)){if(now?.txId!==version?.txId)plan.skipped.push({entity,id,field});continue;}
  if(field==='deleted'){const was=Boolean(version?.value);if(was!==item.deleted){plan.ops.push({op:was?'delete':'restore',entity,id});if(was)plan.deleted++;else plan.reverted++;}continue;}
  // A field the batch set for the first time goes back to its empty value. null is not a valid write for every
  // field (flagged stays a boolean, status and kind need a value, names and notes are strings).
  const value=version?version.value:[null,field in FIRST_VALUES?FIRST_VALUES[field]:'',undefined].find(v=>v===undefined||validField(entity,field,v));
  if(value===undefined){plan.skipped.push({entity,id,field});continue;}
  plan.ops.push({op:'set',entity,id,field,value});plan.reverted++;
 }
 for(const {taskId,tagId,had} of Object.values(batch.tagBefore)){
  const item=state.entities.task[taskId];if(!item)continue;
  const record=state.tagVersions[key(taskId,tagId)],last=[record?.add,record?.remove].filter((v):v is Version=>!!v).sort((a,b)=>b.seq-a.seq)[0];
  if(!fromBatch(last)){if(item.tags.includes(tagId)!==had)plan.skipped.push({entity:'task',id:taskId,field:`tag:${tagId}`});continue;}
  if(item.tags.includes(tagId)!==had){plan.ops.push({op:had?'tagAdd':'tagRemove',taskId,tagId});plan.reverted++;}
 }
 return plan;
}
export const undoRequestId=(index:BatchIndex,requestId:string)=>UNDO_PREFIX.repeat(undoDepth(index,requestId)+1)+requestId;

// The AI batches to list, newest first, within the last `days` days of `today` (YYYY-MM-DD; receivedAt starts with it).
export function aiBatchList(index:BatchIndex,isAi:(deviceId:string)=>boolean,today:string,days=30){
 return [...index.values()].filter(b=>!b.requestId.startsWith(UNDO_PREFIX)&&isAi(b.deviceId)&&/^\d{4}-\d{2}-\d{2}/.test(b.receivedAt)&&toDays(today)-toDays(b.receivedAt.slice(0,10))<=days)
  .sort((a,b)=>b.firstSeq-a.firstSeq).map(b=>{
   const depth=undoDepth(index,b.requestId),c=b.changes;
   const completed=c.filter(x=>x.kind==='set'&&x.field==='status'&&x.value==='completed').length;
   return {batch:b,undone:depth%2===1,counts:{created:b.created.length,completed,deleted:c.filter(x=>x.kind==='delete').length,changed:new Set(c.filter(x=>(x.kind==='set'&&!(x.field==='status'&&x.value==='completed')&&x.field!=='completedAt')||x.kind==='tagAdd'||x.kind==='tagRemove'||x.kind==='restore').map(x=>key(x.entity,x.id,x.field??x.tagId??x.kind))).size}};
  });
}
