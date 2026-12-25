import { validatePayload } from './payload';
import type { Entity, Op, State } from './types';

// Undo/redo for the web client. Every change goes through `enqueue`; before it is applied we record the ops
// that put things back. Undo and redo are new transactions (the log is append-only), so they sync like any edit.
export type HistoryEntry={label:string;undo:Op[]};

// Ops that reverse `ops` when applied to the state they were written against, newest change first.
export function inverseOps(state:State,ops:Op[]):Op[] {
 const out:Op[]=[],seenField=new Set<string>(),seenTag=new Set<string>();
 const exists=(entity:Entity,id:string)=>state.entities[entity]?.[id];
 for(const op of ops){
  if(op.op==='create'){
   const before=exists(op.entity,op.id);
   if(!before)out.push({op:'delete',entity:op.entity,id:op.id});
   else for(const field of Object.keys(op.fields))remember(op.entity,op.id,field);
  }else if(op.op==='set')remember(op.entity,op.id,op.field);
  else if(op.op==='delete'||op.op==='restore'){
   const item=exists(op.entity,op.id);
   if(item&&item.deleted!==(op.op==='delete'))out.push({op:item.deleted?'delete':'restore',entity:op.entity,id:op.id});
  }else if(op.op==='tagAdd'||op.op==='tagRemove'){
   const key=`${op.taskId}\u0000${op.tagId}`;if(seenTag.has(key))continue;seenTag.add(key);
   const had=!!state.entities.task[op.taskId]?.tags.includes(op.tagId);
   if(had===(op.op==='tagAdd'))continue;// already that way: nothing to undo
   out.push({op:had?'tagAdd':'tagRemove',taskId:op.taskId,tagId:op.tagId});
  }
 }
 function remember(entity:Entity,id:string,field:string){
  const key=`${entity}:${id}:${field}`;if(seenField.has(key))return;seenField.add(key);
  const item=exists(entity,id);if(!item)return;
  const set:Op={op:'set',entity,id,field,value:item.fields[field]?.value??null};
  // Some fields cannot be null (a name, a location); a field that never had a value is simply left as is.
  if(validatePayload({v:1,ops:[set]}))out.push(set);
 }
 return out.reverse();
}

const LIMIT=100;
export class History {
 private past:HistoryEntry[]=[];private future:HistoryEntry[]=[];
 record(state:State,ops:Op[],label:string){const undo=inverseOps(state,ops);if(!undo.length)return;this.past.push({label,undo});if(this.past.length>LIMIT)this.past.shift();this.future=[];}
 // Returns the ops to apply and pushes the opposite entry, computed against the current state.
 undo(state:State):HistoryEntry|null{const entry=this.past.pop();if(!entry)return null;const redo=inverseOps(state,entry.undo);if(redo.length)this.future.push({label:entry.label,undo:redo});return entry;}
 redo(state:State):HistoryEntry|null{const entry=this.future.pop();if(!entry)return null;const undo=inverseOps(state,entry.undo);if(undo.length)this.past.push({label:entry.label,undo});return entry;}
 get canUndo(){return this.past.length>0;}
 get canRedo(){return this.future.length>0;}
 clear(){this.past=[];this.future=[];}
}
