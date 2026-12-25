import { sortSiblings } from './rank';
import { taskAvailability } from './availability';
import { folderDescendants, tagDescendants, taskContainerChain, taskStatus } from './state';
import { tagKind } from './tags';
import type { Item, State } from './types';

import { type Availability, type Condition, type Rules } from './perspective-rules';
export * from './perspective-rules';

const value=(item:Item|undefined,key:string)=>item?.fields[key]?.value;
// Calendar arithmetic on YYYY-MM-DD without Date (core stays clock- and timezone-free).
const dayNumber=(day:string)=>{const [y,m,d]=day.split('-').map(Number);const a=Math.floor((14-m)/12),yy=y+4800-a,mm=m+12*a-3;return d+Math.floor((153*mm+2)/5)+365*yy+Math.floor(yy/4)-Math.floor(yy/100)+Math.floor(yy/400)-32045;};

// Returns matching task ids in outline order; `now` is floating local time YYYY-MM-DDTHH:mm from the caller.
export function perspectiveTasks(state:State,rules:Rules,now:string):string[] {
 const availabilityRule=findAvailability(rules)??'remaining';
 const result=taskAvailability(state,{now});
 const memo=new Map<string,ReturnType<typeof taskContainerChain>>();
 const order:string[]=[],seen=new Set<string>();
 const walk=(key:string)=>{for(const item of result.children.get(key)??[]){if(seen.has(item.id))continue;seen.add(item.id);order.push(item.id);walk(`task:${item.id}`);}};
 walk('inbox');
 const folders=Object.values(state.entities.folder).filter(f=>!f.deleted),projects=Object.values(state.entities.project).filter(p=>!p.deleted);
 const visited=new Set<string>();
 const walkFolder=(parent:string|null)=>{
  const siblings=[...folders.filter(f=>(value(f,'parentId')??null)===parent),...projects.filter(p=>(value(p,'folderId')??null)===parent)];
  for(const item of sortSiblings(siblings)){
   const folder=state.entities.folder[item.id]===item,key=`${folder?'folder':'project'}:${item.id}`;
   if(visited.has(key))continue;visited.add(key);
   if(folder)walkFolder(item.id);else walk(`project:${item.id}`);
  }
 };
 walkFolder(null);
 // Keep tasks in orphaned containers queryable; malformed parent cycles cannot loop.
 for(const project of sortSiblings(projects))if(!visited.has(`project:${project.id}`))walk(`project:${project.id}`);
 const folderSets=new Map<string,Set<string>>(),tagSets=new Map<string,Set<string>>();
 const rootOf=(item:Item)=>taskContainerChain(state,item.id,memo).root;
 const matches=(item:Item,c:Condition):boolean=>{
  switch(c.type){
   case 'availability':{
    if(c.value==='everything')return true;
    if(!['active','onHold'].includes(taskStatus(item))||!result.availability.has(item.id))return false;
    if(c.value==='remaining')return true;
    if(!result.leaves.has(item.id))return false;
    if(result.availability.get(item.id)!=='available')return false;
    // Inbox actions have no project order, so each available one counts as first available.
    return c.value==='available'||result.firstAvailable.has(item.id)||rootOf(item)?.kind==='inbox';
   }
   case 'inbox':return rootOf(item)?.kind==='inbox';
   case 'project':{const root=rootOf(item);return root?.kind==='project'&&root.id===c.id;}
   case 'folder':{
    const root=rootOf(item);if(root?.kind!=='project')return false;
    if(!folderSets.has(c.id))folderSets.set(c.id,folderDescendants(state,c.id));
    const folder=value(state.entities.project[root.id],'folderId');return typeof folder==='string'&&folderSets.get(c.id)!.has(folder);
   }
   case 'tag':{if(!tagSets.has(c.id))tagSets.set(c.id,tagDescendants(state,c.id));const set=tagSets.get(c.id)!;return item.tags.some(t=>set.has(t));}
   case 'tagKind':return item.tags.some(t=>!state.entities.tag[t]?.deleted&&tagKind(state,t)===c.value);
   case 'untagged':return !item.tags.some(t=>state.entities.tag[t]&&!state.entities.tag[t].deleted);
   case 'flagged':return (value(item,'flagged')===true)===c.value;
   case 'due':{const due=value(item,'dueAt');return typeof due==='string'&&dayNumber(due.slice(0,10))-dayNumber(now.slice(0,10))<=c.withinDays;}
   case 'text':{const q=c.value.toLowerCase();return [value(item,'name'),value(item,'note')].some(v=>typeof v==='string'&&v.toLowerCase().includes(q));}
   case 'planned':{const planned=value(item,'plannedAt');return typeof planned==='string'&&dayNumber(planned.slice(0,10))-dayNumber(now.slice(0,10))<=c.withinDays;}
   case 'noDue':return typeof value(item,'dueAt')!=='string';
   case 'deferred':{const defer=value(item,'deferAt');return (typeof defer==='string'&&defer>now)===c.value;}
   case 'status':return taskStatus(item)===c.value;
   case 'completed':{const done=value(item,'completedAt');return taskStatus(item)==='completed'&&typeof done==='string'&&dayNumber(now.slice(0,10))-dayNumber(done.slice(0,10))<=c.withinDays;}
   case 'estimate':{const minutes=value(item,'estimateMinutes');return typeof minutes==='number'&&minutes>0&&minutes<=c.maxMinutes;}
  }
 };
 const test=(item:Item,r:Rules):boolean=>{
  const list=r.conditions.filter(c=>!('type' in c&&c.type==='availability'));
  if(!list.length)return true;
  const one=(c:Condition|Rules)=>'match' in c?test(item,c):matches(item,c);
  return r.match==='all'?list.every(one):r.match==='any'?list.some(one):!list.some(one);
 };
 const availability:Condition={type:'availability',value:availabilityRule};
 const ids=order.filter(taskId=>{const item=state.entities.task[taskId];return item&&!item.deleted&&matches(item,availability)&&test(item,rules);});
 return ids;
}
// Availability applies to the whole perspective, so it is read from the top level only.
// Without an explicit one, rules about finished work look at everything; otherwise remaining tasks.
function findAvailability(rules:Rules):Availability|undefined {
 for(const c of rules.conditions)if(!('match' in c)&&c.type==='availability')return c.value;
 const finished=(r:Rules):boolean=>r.conditions.some(c=>'match' in c?finished(c):c.type==='completed'||(c.type==='status'&&(c.value==='completed'||c.value==='dropped')));
 return finished(rules)?'everything':undefined;
}
