import type { Item, Location, Op, State } from './types';
import { taskStatus } from './state';
import { sortSiblings } from './rank';
import { taskAvailability, type AvailabilityResult } from './availability';
import { filterViewTasks, type ViewOption } from './view-filter';
import { nextOccurrenceOps } from './repeat';
const field=(item:Item,key:string)=>item.fields[key]?.value;
export function taskOutline(state:State,root:Location,option:ViewOption,result:AvailabilityResult,collapsed:ReadonlySet<string>=new Set(),justCompleted:ReadonlySet<string>=new Set()) {
 const all=Object.values(state.entities.task).filter(x=>!x.deleted&&(option==='everything'||['active','onHold'].includes(taskStatus(x))||justCompleted.has(x.id)));
 const ordered:Item[]=[],depths=new Map<string,number>(),seen=new Set<string>();
 const visit=(parent:Location,depth:number)=>{for(const item of sortSiblings(all.filter(x=>{const loc=field(x,'location') as Location|undefined;return loc?.kind===parent.kind&&('id' in parent?('id' in loc&&loc.id===parent.id):true);}))) {if(seen.has(item.id))continue;seen.add(item.id);ordered.push(item);depths.set(item.id,depth);visit({kind:'task',id:item.id},depth+1);}};
 visit(root,0);
 const filtered=filterViewTasks(ordered,result,option,true,item=>{const loc=field(item,'location') as Location;return loc?.kind==='task'?loc.id:undefined;}),ids=new Set(filtered.map(x=>x.id)),hidden=new Set<string>();
 return ordered.filter(item=>{const loc=field(item,'location') as Location;if(loc?.kind==='task'&&(collapsed.has(loc.id)||hidden.has(loc.id))){hidden.add(item.id);return false;}return ids.has(item.id)||(option!=='everything'&&justCompleted.has(item.id));}).map(item=>({item,depth:depths.get(item.id)!}));
}
// Matches the web inspector, including repeating project creation in the same transaction.
export function projectUpdateOps(state:State,id:string,key:string,value:unknown,now:string):Op[] {
 const item=state.entities.project[id];if(!item||item.deleted||JSON.stringify(field(item,key)??null)===JSON.stringify(value))return [];
 if(key==='status'&&(value==='completed'||value==='dropped'))return [{op:'set',entity:'project',id,field:key,value},{op:'set',entity:'project',id,field:'completedAt',value:value==='completed'?now:null},...nextOccurrenceOps(state,id,now,now,'project')];
 // Reopening clears the old finish date, the same rule statusDateOps applies for AI writes.
 if(key==='status'&&field(item,'completedAt'))return [{op:'set',entity:'project',id,field:key,value},{op:'set',entity:'project',id,field:'completedAt',value:null}];
 return [{op:'set',entity:'project',id,field:key,value}];
}
export function projectOutline(state:State,id:string,now:string,option:ViewOption='remaining',collapsed:ReadonlySet<string>=new Set()) {
 const result=taskAvailability(state,{now});
 return taskOutline(state,{kind:'project',id},option,result,collapsed).map(({item,depth})=>({item,depth,availability:result.availability.get(item.id)??'unavailable',childCount:(result.children.get(`task:${item.id}`)??[]).length}));
}
