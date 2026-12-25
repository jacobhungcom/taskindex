import { rankBetween, rankSequence, sortSiblings, wouldCycle } from './rank';
import type { Entity, Item, Location, Op, State } from './types';
export type Target={entity:Entity|'inbox';id:string;edge:'top'|'bottom'|'center'};
export type Source={entity:Entity;ids:string[]};
// Neighbours can be missing (empty container, insert at an end), so tolerate undefined.
const field=(item:Item|undefined,key:string)=>item?.fields[key]?.value;
const parentField=(entity:Entity)=>entity==='project'?'folderId':'parentId';
const container=(item:Item,entity:Entity):unknown=>entity==='task'?field(item,'location'):field(item,parentField(entity))??null;
const same=(a:unknown,b:unknown)=>{
  if(a&&b&&typeof a==='object'&&typeof b==='object'&&'kind' in a&&'kind' in b)return a.kind===b.kind&&('id' in a?a.id:undefined)===('id' in b?b.id:undefined);
  return a===b;
};
const siblings=(state:State,entity:Entity,destination:unknown)=>sortSiblings(Object.values(state.entities[entity]).filter(item=>!item.deleted&&same(container(item,entity),destination)));
const set=(entity:Entity,id:string,field:string,value:unknown):Op=>({op:'set',entity,id,field,value});
const destinationFor=(entity:Entity,target:Target):unknown=>{
  if(entity==='task')return target.entity==='inbox'?{kind:'inbox'}:target.entity==='project'||target.entity==='task'?{kind:target.entity,id:target.id}:null;
  if(entity==='project')return target.entity==='folder'?target.id:target.entity==='project'?undefined:null;
  return target.entity===entity?target.id:null;
};
export function moveOps(state:State,source:Source,target:Target):Op[]|null {
  const {entity,ids}=source;
  if(!ids.length||ids.some(id=>!state.entities[entity][id]))return null;
  if(entity==='task'&&target.entity==='tag')return ids.filter(id=>!state.entities.task[id].tags.includes(target.id)).map(taskId=>({op:'tagAdd',taskId,tagId:target.id}));
  // Each kind only lands on its own kind of container; anything else (a project dropped on a tag,
  // a folder dropped on a task row) is not a move at all and must not fall through to "no parent".
  const accepts:Record<Entity,(Entity|'inbox')[]>={task:['inbox','project','task','tag'],project:['project','folder'],folder:['folder'],tag:['tag'],perspective:[]};
  if(!accepts[entity].includes(target.entity))return null;
  const targetItem=target.entity!=='inbox'?state.entities[target.entity][target.id]:undefined;
  if(target.entity!=='inbox'&&!targetItem)return null;
  let dest=destinationFor(entity,target);
  if(target.edge!=='center'&&target.entity===entity&&targetItem)dest=container(targetItem,entity);
  if(dest===null&&entity==='task')return null;
  if(dest===undefined&&entity==='project'&&target.entity==='project')dest=container(targetItem!,entity);
  if(dest===undefined)return null;
  if((entity==='task'&&typeof dest==='object'&&dest!==null&&(dest as Location).kind==='task'&&ids.some(id=>wouldCycle(state,'task',id,(dest as {id:string}).id)))||
    ((entity==='folder'||entity==='tag')&&typeof dest==='string'&&ids.some(id=>wouldCycle(state,entity,id,dest))))return null;
  const ordered=siblings(state,entity,dest).filter(item=>!ids.includes(item.id));
  const index=target.edge==='center'||target.entity==='inbox'||target.entity!==entity?ordered.length:
    Math.max(0,ordered.findIndex(item=>item.id===target.id)+(target.edge==='bottom'?1:0));
  const insertion=Math.min(index,ordered.length);
  const moving=ids.map(id=>state.entities[entity][id]);
  const resulting=[...ordered.slice(0,insertion),...moving,...ordered.slice(insertion)];
  const ops:Op[]=[];
  for(const item of moving)if(!same(container(item,entity),dest))ops.push(set(entity,item.id,entity==='task'?'location':parentField(entity),dest));
  if(resulting.some(item=>typeof field(item,'rank')!=='string')){
    const ranks=rankSequence(resulting.length);
    for(let i=0;i<resulting.length;i++)if(field(resulting[i],'rank')!==ranks[i])ops.push(set(entity,resulting[i].id,'rank',ranks[i]));
  }else{
    const before=ordered[insertion-1],after=ordered[insertion],ranks=rankSequence(moving.length,(field(before,'rank') as string|undefined)??null,(field(after,'rank') as string|undefined)??null);
    moving.forEach((item,i)=>{if(field(item,'rank')!==ranks[i])ops.push(set(entity,item.id,'rank',ranks[i]));});
  }
  return ops.length?ops:null;
}
export function undoOps(state:State,ops:Op[]):Op[] {
  const saved=new Map<string,Op>();
  for(const op of ops){if(op.op==='set'){const key=`${op.entity}:${op.id}:${op.field}`;if(!saved.has(key))saved.set(key,set(op.entity,op.id,op.field,state.entities[op.entity][op.id]?.fields[op.field]?.value??null));}
    else if(op.op==='tagAdd')saved.set(`tag:${op.taskId}:${op.tagId}`,{op:'tagRemove',taskId:op.taskId,tagId:op.tagId});}
  return [...saved.values()];
}
