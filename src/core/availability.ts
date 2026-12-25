import { sortSiblings } from './rank';
import { taskContainerChain, taskStatus } from './state';
import type { Item, State, TaskView } from './types';

const value=(item:Item|undefined,key:string)=>item?.fields[key]?.value;
export type Availability='available'|'blocked'|'unavailable';
export type AvailabilityResult={
 // Every remaining (active or on-hold) task under the inbox or an active/on-hold project.
 availability:Map<string,Availability>;
 // Remaining tasks without remaining children; only leaves are counted as actions.
 leaves:Set<string>;
 // Per project: the first available leaf in outline order; every available leaf in a single actions list.
 firstAvailable:Set<string>;
 // Container key (inbox, project:<id>, task:<id>) -> live children in outline order.
 children:Map<string,Item[]>;
};

// Availability (GTD next actions):
// blocked = behind an earlier remaining sibling in a sequential project;
// unavailable = on hold, deferred to the future, held tag, or inside such a task or project.
export function taskAvailability(state:State,{now,projectIds}:{now:string;projectIds?:Set<string>}):AvailabilityResult {
 const children=new Map<string,Item[]>();
 for(const item of Object.values(state.entities.task)){
  if(item.deleted)continue;
  const location=value(item,'location') as TaskView['location'];
  if(!location)continue;
  const key=location.kind==='inbox'?'inbox':`${location.kind}:${location.id}`;
  const group=children.get(key)??[];group.push(item);children.set(key,group);
 }
 for(const [key,items] of children)children.set(key,sortSiblings(items));
 const memo=new Map<string,ReturnType<typeof taskContainerChain>>(),remaining=new Set<string>();
 for(const item of Object.values(state.entities.task)){
  if(item.deleted)continue;
  const chain=taskContainerChain(state,item.id,memo),root=chain.root;
  if(chain.closed||chain.deleted||!root)continue;
  if(root.kind==='project'){
   const status=value(state.entities.project[root.id],'status');
   if(status==='completed'||status==='dropped'||(projectIds&&!projectIds.has(root.id)))continue;
  }else if(root.kind!=='inbox')continue;
  const status=taskStatus(item);
  if(status==='active'||status==='onHold')remaining.add(item.id);
 }
 const leaves=new Set([...remaining].filter(id=>!(children.get(`task:${id}`)??[]).some(child=>remaining.has(child.id))));
 const tagHeld=new Map<string,boolean>();
 const tagBlocked=(tagId:string):boolean=>{
  const cached=tagHeld.get(tagId);if(cached!==undefined)return cached;
  const seen=new Set<string>();let cursor:string|undefined=tagId,held=false;
  while(cursor){if(seen.has(cursor)){held=true;break;}seen.add(cursor);
   const tag:Item|undefined=state.entities.tag[cursor];if(!tag||tag.deleted)break;
   if(value(tag,'status')==='onHold'||value(tag,'status')==='dropped'){held=true;break;}
   const parent=value(tag,'parentId');cursor=typeof parent==='string'?parent:undefined;
  }
  tagHeld.set(tagId,held);return held;
 };
 const deferred=(item:Item|undefined)=>typeof value(item,'deferAt')==='string'&&String(value(item,'deferAt'))>now;
 const availability=new Map<string,Availability>(),firstAvailable=new Set<string>();
 const walk=(key:string,inherited:Availability,sequential:boolean,seen:Set<string>,leafOrder:string[])=>{
  const siblings=(children.get(key)??[]).filter(item=>remaining.has(item.id));
  siblings.forEach((item,index)=>{
   if(seen.has(item.id))return;seen.add(item.id);
   const own:Availability=taskStatus(item)!=='active'||deferred(item)||item.tags.some(tagBlocked)?'unavailable':sequential&&index>0?'blocked':'available';
   const result=inherited!=='available'?inherited:own;
   availability.set(item.id,result);
   if(leaves.has(item.id))leafOrder.push(item.id);
   walk(`task:${item.id}`,result,false,seen,leafOrder);
  });
 };
 walk('inbox','available',false,new Set(),[]);
 for(const project of Object.values(state.entities.project)){
  if(project.deleted||(projectIds&&!projectIds.has(project.id)))continue;
  const status=value(project,'status');
  if(status==='completed'||status==='dropped')continue;
  const inherited:Availability=status==='onHold'||deferred(project)?'unavailable':'available';
  const order:string[]=[];
  walk(`project:${project.id}`,inherited,value(project,'kind')==='sequential',new Set(),order);
  const available=order.filter(id=>availability.get(id)==='available');
  for(const id of value(project,'kind')==='singleActions'?available:available.slice(0,1))firstAvailable.add(id);
 }
 return {availability,leaves,firstAvailable,children};
}
