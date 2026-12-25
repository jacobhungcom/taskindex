// Critical path (PMP CPM) over the tasks of one scope, usually one project (docs/timeline.md 要徑).
// Shared by the web, iPhone (JavaScriptCore) and MCP. Whole days; `now` comes from the caller.
//
// Monday–Friday CPM, using the draft scheduler's shared calendar, scheduled the PMP way (docs/timeline.md 要徑，2026-11-23).
// - Dates come from the logic. Duration counts planned working days inclusively, else ceil(estimateMinutes / 480),
//   else zero; milestones have zero duration. Planned start is not a constraint: defer is the only
//   start-no-earlier-than, and open work starts no earlier than today (next working day).
// - FS uses the next working day even for milestones, as in draft scheduling; SS/FF/SF are inclusive offsets.
// - Latest finish runs back from the deadlines (P6 "must finish by"): own, summary parent and project due dates,
//   and for the ends of the network the latest of their due dates, never before the earliest finish.
// - Critical = the longest path, the chain that sets the earliest finish. Negative float shows a missed deadline.
// - Summary rows (subtasks, no planned start and end of their own) are not work; a milestone with no predecessors is
//   pinned to its own date. Completed tasks retain actual dates; dropped/on-hold/deleted tasks and cyclic links are
//   excluded. Outside predecessors constrain this scope; outside successors are ignored.
import type { Item, State } from './types';
import { taskStatus, taskContainerChain } from './state';
import { taskDependencies, dependencySpan, type Dependency } from './dependencies';
import { dayDistance, shiftDay, timelineGroups, timelineRows } from './timeline';
import type { PerspectiveSelection } from './scope';
import { isWaitingTask } from './tags';
import { isWorkday, nextWorkday, previousWorkday, workdaysBetween } from './workdays';

export const WORKDAY_MINUTES=480;
export type CriticalTask={
 id:string;es:string;ef:string;ls:string|null;lf:string|null;float:number|null;critical:boolean;
 done:boolean;noDuration:boolean;waiting:boolean;cycle:boolean;summary:boolean;pinned:boolean;
 // The user's own plan (planned start and end), and how many working days its end is past the latest finish (null when on time).
 plannedStart:string|null;plannedEnd:string|null;planLate:number|null;
 // Schedule checks (DCMA 14-point, docs/timeline.md 要徑 第 3 批): open work with no successor (openEnd), a milestone on a
 // fixed date with no predecessor (openStart), total float above HIGH_FLOAT working days (highFloat: usually a missing link).
 openStart:boolean;openEnd:boolean;highFloat:boolean;
};
export const HIGH_FLOAT=44;
export type CriticalPath={tasks:Map<string,CriticalTask>;finish:string|null;path:string[];cycles:string[][]};

// Civil-day coordinate from 2000-01-01 to YYYY-MM-DD in constant time (proleptic Gregorian).
const civilDay=(n:number)=>{
 const z=n+730425,era=Math.floor(z/146097),doe=z-era*146097,yoe=Math.floor((doe-Math.floor(doe/1460)+Math.floor(doe/36524)-Math.floor(doe/146096))/365);
 const doy=doe-(365*yoe+Math.floor(yoe/4)-Math.floor(yoe/100)),mp=Math.floor((5*doy+2)/153),d=doy-Math.floor((153*mp+2)/5)+1,m=mp<10?mp+3:mp-9,y=yoe+era*400+(m<=2?1:0);
 return `${String(y).padStart(4,'0')}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
};
// Monday 2000-01-03 is working-day coordinate 0. Round starts forward and finishes/deadlines backward.
// Only the remainder of a week uses the shared counter; a 20,000-task chain stays linear in its task count.
const toN=(day:string,finish=false)=>{
 const d=finish&&!isWorkday(day)?previousWorkday(day):nextWorkday(day);
 const n=dayDistance('2000-01-03',d),weeks=Math.floor(n/7),monday=civilDay(2+weeks*7);
 return weeks*5+workdaysBetween(monday,d);
};
const toDay=(n:number)=>{const weeks=Math.floor(n/5);return civilDay(2+weeks*7+n-weeks*5);};
const raw=(item:Item,key:string)=>{const v=item.fields[key]?.value;return typeof v==='string'?v.slice(0,10):'';};

type Node={id:string;item:Item;done:boolean;len:number;noDuration:boolean;floor:number|null;deadline:number|null;fixedStart?:number;fixedFinish?:number;pinned:boolean;
 preds:{id:string;dep:Dependency}[];succs:{id:string;dep:Dependency}[];es:number;ef:number;ls:number;lf:number;cycle:boolean};

export function criticalPath(state:State,ids:Iterable<string>,now:string):CriticalPath {
 const today=toN(now.slice(0,10)),nodes=new Map<string,Node>(),containerMemo=new Map();
 const live=(item:Item|undefined)=>!!item&&!item.deleted&&['active','completed'].includes(taskStatus(item));
 const scope=[...new Set(ids)].filter(id=>live(state.entities.task[id]));
 const inScope=new Set(scope),parentOf=(id:string)=>{const loc=state.entities.task[id]?.fields.location?.value as {kind?:string;id?:string}|undefined;return loc?.kind==='task'&&loc.id&&inScope.has(loc.id)?loc.id:null;};
 const kids=new Map<string,string[]>();for(const id of scope){const p=parentOf(id);if(p){const list=kids.get(p)??[];list.push(id);kids.set(p,list);}}
 // Summary rows (PMP summary task): a task with subtasks in the scope and no complete plan of its own. It is not work;
 // its span rolls up from its subtasks, a link to it means a link to each of its work tasks, and its own links,
 // defer and due date pass down to them. A parent with its own planned start and end stays a work task.
 const summary=new Set([...kids.keys()].filter(id=>{const it=state.entities.task[id];return taskStatus(it)!=='completed'&&!(raw(it,'plannedAt')&&raw(it,'plannedEndAt'));}));
 const ancestors=(id:string)=>{const out:string[]=[];for(let p=parentOf(id);p&&summary.has(p);p=parentOf(p))out.push(p);return out;};
 const work=(id:string):string[]=>summary.has(id)?(kids.get(id)??[]).flatMap(work):[id];
 const linksOf=(id:string)=>[id,...ancestors(id)].flatMap(k=>taskDependencies(state.entities.task[k]));
 for(const id of scope){
  if(summary.has(id))continue;const item=state.entities.task[id];
  const done=taskStatus(item)==='completed',milestone=item.fields.milestone?.value===true;
  const start=raw(item,'plannedAt'),finish=raw(item,'plannedEndAt'),up=ancestors(id).map(k=>state.entities.task[k]);
  const root=taskContainerChain(state,id,containerMemo).root,project=root?.kind==='project'?state.entities.project[root.id!]:undefined;
  const deadlines=[raw(item,'dueAt'),...up.map(t=>raw(t,'dueAt')),project?raw(project,'dueAt'):''].filter(Boolean).map(d=>toN(d,true));
  const node:Node={id,item,done,len:0,noDuration:false,floor:null,deadline:deadlines.length?Math.min(...deadlines):null,pinned:false,preds:[],succs:[],es:0,ef:0,ls:0,lf:0,cycle:false};
  if(done){const s=dependencySpan(item);if(!s)continue;node.fixedStart=toN(s.start);node.fixedFinish=toN(s.finish,true);}
  else {
   // Planned dates give the length only (PMP: dates come from the logic); defer is the one start-no-earlier-than.
   const defers=[raw(item,'deferAt'),...up.map(t=>raw(t,'deferAt'))].filter(Boolean).map(d=>toN(d));node.floor=defers.length?Math.max(...defers):null;
   const minutes=item.fields.estimateMinutes?.value;
   if(milestone)node.len=0;
   // O(1) from working-day coordinates: a far-off end date must not loop day by day.
   else if(start&&finish)node.len=Math.max(0,toN(finish,true)-toN(start));
   else if(typeof minutes==='number'&&minutes>0)node.len=Math.ceil(minutes/WORKDAY_MINUTES)-1;
   else node.noDuration=true;
   // A milestone with no predecessors is an event on its own date (docs/timeline.md): it has no float to spend.
   const when=start||raw(item,'dueAt')||raw(item,'deferAt');
   if(milestone&&when&&!linksOf(id).some(d=>d.taskId!==id&&live(state.entities.task[d.taskId]))){node.pinned=true;node.es=node.ef=toN(when,!start);}
  }
  nodes.set(id,node);
 }
 // Links inside the scope (to a summary row: to each of its work tasks); predecessors outside it are fixed by their own dates.
 const outside=new Map<string,{start:number;finish:number}|null>();
 const outsideSpan=(id:string)=>{if(!outside.has(id)){const pred=state.entities.task[id],s=live(pred)?dependencySpan(pred):null;outside.set(id,s?{start:toN(s.start),finish:toN(s.finish,true)}:null);}return outside.get(id)!;};
 const external=new Map<string,{span:{start:number;finish:number};dep:Dependency}[]>();
 for(const node of nodes.values())for(const dep of linksOf(node.id)){
  if(dep.taskId===node.id)continue;
  if(inScope.has(dep.taskId)){for(const pid of work(dep.taskId)){const pred=nodes.get(pid);if(!pred||pred===node||node.preds.some(p=>p.id===pid))continue;node.preds.push({id:pid,dep});pred.succs.push({id:node.id,dep});}}
  else {const span=outsideSpan(dep.taskId);if(span){const list=external.get(node.id)??[];list.push({span,dep});external.set(node.id,list);}}
 }
 const cycles=dependencyLoops(nodes),loopOf=new Map<string,number>();
 cycles.forEach((loop,i)=>{for(const id of loop){nodes.get(id)!.cycle=true;loopOf.set(id,i);}});
 const inLoop=(a:Node,b:Node)=>a.cycle&&loopOf.get(a.id)===loopOf.get(b.id);
 for(const node of nodes.values()){node.preds=node.preds.filter(p=>!inLoop(node,nodes.get(p.id)!));node.succs=node.succs.filter(s=>!inLoop(node,nodes.get(s.id)!));}
 const order=topological(nodes);

 // Forward pass. required start for the successor from one link, given the predecessor's start/finish and own length.
 const need=(dep:Dependency,ps:number,pf:number,len:number)=>{const from=dep.type[0]==='F'?pf:ps,at=from+dep.lagDays+(dep.type==='FS'?1:0);return dep.type[1]==='S'?at:at-len;};
 for(const node of order){
  if(node.done){node.es=node.fixedStart!;node.ef=node.fixedFinish!;continue;}
  if(node.pinned)continue;
  let es=Math.max(node.floor??today,today);
  for(const p of node.preds){const pred=nodes.get(p.id)!;es=Math.max(es,need(p.dep,pred.es,pred.ef,node.len));}
  for(const x of external.get(node.id)??[])es=Math.max(es,need(x.dep,x.span.start,x.span.finish,node.len));
  node.es=es;node.ef=Math.max(es+node.len,today);
 }
 const open=order.filter(n=>!n.done);
 // Pinned milestones are events on their own dates, not work: they never set the finish or join the longest path.
 const busy=open.filter(n=>!n.pinned),finishN=busy.length?Math.max(...busy.map(n=>n.ef)):open.length?Math.max(...open.map(n=>n.ef)):null;
 // Backward pass from the deadlines (P6 "must finish by"): the project's latest finish is the latest due date among
 // the ends of the network, never before the earliest finish; every task also keeps its own (and its project's) due
 // date. Float is how far a task can slip before a deadline moves.
 const tail=(n:Node)=>!n.succs.some(s=>!nodes.get(s.id)!.done);
 const ends=open.filter(n=>!n.pinned&&tail(n)&&n.deadline!==null).map(n=>n.deadline!),target=Math.max(finishN!,...ends);
 const allow=(dep:Dependency,ls:number,lf:number,len:number)=>{const to=(dep.type[1]==='S'?ls:lf)-dep.lagDays-(dep.type==='FS'?1:0);return dep.type[0]==='F'?to:to+len;};
 for(let i=order.length-1;i>=0;i--){
  const node=order[i];if(node.done)continue;
  if(node.pinned){node.ls=node.es;node.lf=node.ef;continue;}
  let lf=target;if(node.deadline!==null)lf=Math.min(lf,node.deadline);
  for(const s of node.succs){const succ=nodes.get(s.id)!;if(succ.done)continue;lf=Math.min(lf,allow(s.dep,succ.ls,succ.lf,node.ef-node.es));}
  node.lf=lf;node.ls=lf-(node.ef-node.es);
 }
 // Longest path (the chain that sets the earliest finish): back from the tasks finishing last, through the links that
 // drive each start. Float is shown on its own; a task late for its deadline has negative float even off this path.
 const onPath=new Set<string>(),walk=busy.filter(n=>n.ef===finishN);
 while(walk.length){const n=walk.pop()!;if(onPath.has(n.id)||n.pinned)continue;onPath.add(n.id);
  for(const p of n.preds){const pred=nodes.get(p.id)!;if(!pred.done&&need(p.dep,pred.es,pred.ef,n.len)===n.es)walk.push(pred);}}
 const tasks=new Map<string,CriticalTask>();
 for(const node of order){
  const float=node.done||node.pinned?null:node.ls-node.es;
  const actual=node.done?dependencySpan(node.item):null,ps=raw(node.item,'plannedAt')||null,pe=raw(node.item,'plannedEndAt')||null;
  const planLate=!node.done&&!node.pinned&&pe&&toN(pe,true)>node.lf?toN(pe,true)-node.lf:null;
  const milestone=node.item.fields.milestone?.value===true,openEnd=!node.done&&!milestone&&!node.succs.some(x=>!nodes.get(x.id)!.done);
  tasks.set(node.id,{id:node.id,es:actual?.start??toDay(node.es),ef:actual?.finish??toDay(node.ef),ls:node.done?null:toDay(node.ls),lf:node.done?null:toDay(node.lf),float,critical:!node.done&&onPath.has(node.id),
   done:node.done,noDuration:node.noDuration,waiting:!node.done&&isWaitingTask(state,node.item),cycle:node.cycle,summary:false,pinned:node.pinned,plannedStart:ps,plannedEnd:pe,planLate,
   openStart:node.pinned,openEnd,highFloat:!openEnd&&float!==null&&float>HIGH_FLOAT});
 }
 // Summary rows: the span and least float of their work tasks, never on the path themselves.
 const rollup=(id:string):CriticalTask|null=>{const list=work(id).map(k=>tasks.get(k)).filter((t):t is CriticalTask=>!!t);if(!list.length)return null;
  const open=list.filter(t=>!t.done),floats=open.map(t=>t.float).filter((f):f is number=>f!==null);
  return {id,es:list.map(t=>t.es).sort()[0],ef:list.map(t=>t.ef).sort().at(-1)!,ls:null,lf:open.length?open.map(t=>t.lf!).sort().at(-1)!:null,float:floats.length?Math.min(...floats):null,critical:false,
   done:!open.length,noDuration:false,waiting:false,cycle:false,summary:true,pinned:false,plannedStart:null,plannedEnd:null,planLate:null,openStart:false,openEnd:false,highFloat:false};};
 for(const id of summary){const r=rollup(id);if(r)tasks.set(id,r);}
 const path=[...tasks.values()].filter(t=>t.critical).sort((a,b)=>a.es<b.es?-1:a.es>b.es?1:a.ef<b.ef?-1:a.ef>b.ef?1:0).map(t=>t.id);
 return {tasks,finish:finishN===null?null:toDay(finishN),path,cycles};
}

// The timeline's critical path for a scope (web and iPhone): one pass per project over all its open and completed actions
// (not only the window's), merged. HANDS_ON_LIMIT: days with more hands-on work than this are shown as busy.
export const HANDS_ON_LIMIT=2;
export function scopeCriticalPath(state:State,now:string,scope:PerspectiveSelection|null){
 const tasks=new Map<string,CriticalTask>(),finish=new Map<string,string>(),load=new Map<string,number>(),cycles:string[][]=[];
 for(const group of timelineGroups(state,timelineRows(state,now,scope,true).map(r=>r.item))){
  const result=criticalPath(state,group.tasks.map(i=>i.id),now);
  for(const [id,c] of result.tasks)tasks.set(id,c);
  if(result.finish&&group.project)finish.set(group.id,result.finish);
  for(const [day,ids] of handsOnLoad(result))load.set(day,(load.get(day)??0)+ids.length);
  cycles.push(...result.cycles);
 }
 return {tasks,finish,load,cycles};
}

// For MCP (critical_path): per project in the scope, the earliest finish, the critical chain in order and every open
// action's dates and float; plus busy days (more than HANDS_ON_LIMIT hands-on actions) and loops. Names, not just ids,
// so an AI can answer "what can't slip" without more calls.
export function criticalPathReport(state:State,now:string,scope:PerspectiveSelection){
 const name=(id:string)=>{const v=state.entities.task[id]?.fields.name?.value;return typeof v==='string'?v:'';};
 const projects=[],load=new Map<string,number>(),cycles:string[][]=[];
 for(const group of timelineGroups(state,timelineRows(state,now,scope,true).map(r=>r.item))){
  const result=criticalPath(state,group.tasks.map(i=>i.id),now);
  for(const [day,ids] of handsOnLoad(result))load.set(day,(load.get(day)??0)+ids.length);
  cycles.push(...result.cycles.map(loop=>loop.map(name)));
  const open=[...result.tasks.values()].filter(t=>!t.done).sort((a,b)=>a.es<b.es?-1:a.es>b.es?1:(a.float??0)-(b.float??0));
  projects.push({id:group.id,name:group.project?String(group.project.fields.name?.value??''):'',finish:result.finish,
   critical:result.path.filter(id=>!result.tasks.get(id)!.summary).map(id=>({id,name:name(id)})),
   tasks:open.map(t=>({id:t.id,name:name(t.id),earliestStart:t.es,earliestFinish:t.ef,latestFinish:t.lf,float:t.float,critical:t.critical,
    ...(t.float!<0?{daysLate:-t.float!}:{}),...(t.noDuration?{noDuration:true}:{}),...(t.waiting?{waiting:true}:{}),...(t.summary?{summary:true}:{}),...(t.pinned?{pinned:true}:{}),...(t.planLate?{plannedFinish:t.plannedEnd,planLateDays:t.planLate}:{}),...(t.openStart?{noPredecessor:true}:{}),...(t.openEnd?{noSuccessor:true}:{}),...(t.highFloat?{highFloat:true}:{}),...(t.cycle?{loop:true}:{})}))});
 }
 const busyDays=[...load].filter(([,n])=>n>HANDS_ON_LIMIT).sort(([a],[b])=>a<b?-1:1).map(([day,count])=>({day,count}));
 return {projects,busyDays,cycles};
}

// Hands-on work per day: open tasks that are not waiting and not summary rows, counted on every working day of the user's own
// plan (planned start to planned end). Not the CPM dates: those put every unlinked task on today (docs/timeline.md 要徑).
// One person does one thing at a time, so days above the caller's limit make the plan optimistic.
export function handsOnLoad(result:CriticalPath):Map<string,string[]> {
 const out=new Map<string,string[]>();
 for(const t of result.tasks.values()){
  if(t.done||t.waiting||t.summary||!t.plannedStart||!t.plannedEnd)continue;
  for(let day=t.plannedStart;day<=t.plannedEnd;day=shiftDay(day,1))if(isWorkday(day)){const list=out.get(day)??[];list.push(t.id);out.set(day,list);}
 }
 return out;
}

// Order where every predecessor comes first (Kahn). Ties keep insertion order, so results are stable.
function topological(nodes:Map<string,Node>):Node[] {
 const indegree=new Map<string,number>(),out:Node[]=[];
 for(const n of nodes.values())indegree.set(n.id,n.preds.length);
 const queue=[...nodes.values()].filter(n=>!n.preds.length);
 for(let i=0;i<queue.length;i++){const n=queue[i];out.push(n);for(const s of n.succs){const left=indegree.get(s.id)!-1;indegree.set(s.id,left);if(!left)queue.push(nodes.get(s.id)!);}}
 return out;
}

// Strongly connected components with more than one task (or a task linked to itself), iterative Tarjan.
function dependencyLoops(nodes:Map<string,Node>):string[][] {
 const index=new Map<string,number>(),low=new Map<string,number>(),stack:string[]=[],onStack=new Set<string>(),loops:string[][]=[];
 let counter=0;
 for(const root of nodes.keys()){
  if(index.has(root))continue;
  const work:[string,number][]=[[root,0]];
  index.set(root,counter);low.set(root,counter++);stack.push(root);onStack.add(root);
  while(work.length){
   const top=work[work.length-1],[id,i]=top,succs=nodes.get(id)!.succs;
   if(i<succs.length){
    top[1]++;const next=succs[i].id;
    if(!index.has(next)){index.set(next,counter);low.set(next,counter++);stack.push(next);onStack.add(next);work.push([next,0]);}
    else if(onStack.has(next))low.set(id,Math.min(low.get(id)!,index.get(next)!));
    continue;
   }
   work.pop();
   if(work.length){const parent=work[work.length-1][0];low.set(parent,Math.min(low.get(parent)!,low.get(id)!));}
   if(low.get(id)===index.get(id)){
    const comp:string[]=[];let x:string;do{x=stack.pop()!;onStack.delete(x);comp.push(x);}while(x!==id);
    if(comp.length>1)loops.push(comp.reverse());
   }
  }
 }
 return loops;
}
