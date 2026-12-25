// Task dependencies (PMP precedence diagramming method). Stored on the successor as
// dependsOn: [{taskId, type, lagDays}] and merged like any other field (the whole array, last writer wins).
// FS finish→start, SS start→start, FF finish→finish, SF start→finish; lagDays > 0 is lag, < 0 is lead.
// Shared by the web, iPhone (JavaScriptCore) and MCP. Dates are whole days; times come from the caller.
import type { Item, State } from './types';
import { taskStatus } from './state';
import { addWorkdays, nextWorkday, previousWorkday } from './workdays';

import { validDependsOn, type Dependency } from './dependency-shape';
export { DEPENDENCY_TYPES, MAX_DEPENDENCIES, MAX_LAG_DAYS, validDependsOn, type Dependency, type DependencyType } from './dependency-shape';
export function taskDependencies(item:Item|undefined):Dependency[] {
 const value=item?.fields.dependsOn?.value;
 return Array.isArray(value)&&validDependsOn(value)?value as Dependency[]:[];
}

// Day span of a task for dependency checks (docs/terms.md): start = planned start, else defer; finish = planned end,
// else due; a completed task finishes on its completion day. A task with one date uses it for both ends; with none it
// cannot be checked.
export function dependencySpan(item:Item):{start:string;finish:string}|null {
 const raw=(k:string)=>{const v=item.fields[k]?.value;return typeof v==='string'?v.slice(0,10):'';};
 const start=raw('plannedAt')||raw('deferAt'),done=taskStatus(item)==='completed'?raw('completedAt'):'',finish=done||raw('plannedEndAt')||raw('dueAt');
 if(!start&&!finish)return null;
 return {start:start&&(!finish||start<=finish)?start:finish,finish:finish||start};
}

export type DependencyState='ok'|'violated'|'inactive'|'undated';
export type DependencyCheck=Dependency&{state:DependencyState;required?:string};
// inactive: the predecessor is missing, deleted or dropped (the link stays stored and comes back on restore).
// violated: the successor's start/finish is earlier than the predecessor's date plus lag, in Monday–Friday working
// days like the critical path (docs/timeline.md 要徑): FS starts the next working day after the predecessor finishes;
// SS/FF/SF are offsets of lag working days. Weekend starts count from Monday, weekend finishes from Friday.
export function checkDependency(state:State,successor:Item,dep:Dependency):DependencyCheck {
 const pred=state.entities.task[dep.taskId];
 if(!pred||pred.deleted||taskStatus(pred)==='dropped')return {...dep,state:'inactive'};
 const a=dependencySpan(pred),b=dependencySpan(successor);
 if(!a||!b)return {...dep,state:'undated'};
 const from=dep.type[0]==='F'?previousWorkday(a.finish):nextWorkday(a.start),required=addWorkdays(from,dep.lagDays+(dep.type==='FS'?1:0)),actual=dep.type[1]==='S'?nextWorkday(b.start):previousWorkday(b.finish);
 return {...dep,state:actual<required?'violated':'ok',required};
}
export function taskDependencyChecks(state:State,item:Item):DependencyCheck[] {
 return taskDependencies(item).map(dep=>checkDependency(state,item,dep));
}
// Successors of each task (reverse edges), for drawing and for "who waits on this".
export function dependents(state:State):Map<string,{taskId:string;dep:Dependency}[]> {
 const out=new Map<string,{taskId:string;dep:Dependency}[]>();
 for(const item of Object.values(state.entities.task)){if(item.deleted)continue;for(const dep of taskDependencies(item)){const list=out.get(dep.taskId)??[];list.push({taskId:item.id,dep});out.set(dep.taskId,list);}}
 return out;
}

// The cycle that would exist if `successorId` depended on `predecessorIds` (null when there is none):
// task ids in order, starting and ending at successorId. Deleted tasks still count, so a restore cannot close a loop.
export function dependencyCycle(state:State,successorId:string,predecessorIds:readonly string[]):string[]|null {
 // Breadth-first over "depends on" edges, so the shortest loop is reported and long chains cannot overflow the stack.
 const edges=(id:string)=>id===successorId?[...predecessorIds]:taskDependencies(state.entities.task[id]).map(d=>d.taskId);
 const parent=new Map<string,string>(),queue=[successorId];
 for(let i=0;i<queue.length;i++){
  const id=queue[i];
  for(const next of edges(id)){
   if(next===successorId){const path=[next];for(let at:string|undefined=id;at!==undefined&&at!==successorId;at=parent.get(at))path.unshift(at);return [successorId,...path];}
   if(parent.has(next))continue;parent.set(next,id);queue.push(next);
  }
 }
 return null;
}
// Any cycle in the stored graph (concurrent edits on two devices can still create one; checks keep working).
export function findDependencyCycles(state:State,ids:Iterable<string>=Object.keys(state.entities.task)):string[][] {
 const cycles:string[][]=[];
 for(const id of ids){const item=state.entities.task[id];if(!item)continue;const cycle=dependencyCycle(state,id,taskDependencies(item).map(d=>d.taskId));if(cycle)cycles.push(cycle);}
 return cycles;
}

// "FS+2d" style text for CSV and MCP; lead shows as a negative number.
export function formatDependency(dep:Dependency):string {
 return `${dep.type}${dep.lagDays?`${dep.lagDays>0?'+':''}${dep.lagDays}d`:''}`;
}
