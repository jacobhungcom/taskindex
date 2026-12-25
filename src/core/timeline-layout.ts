// The timeline's relations in day units (docs/timeline.md), for the iPhone: brackets over subtasks, a summary line and
// progress per project, sequential arrows and the next action, predecessor arrows cut into per-row pieces, folding,
// and conflicts that folding never hides. x = days from the window's first day (0 = its left edge); a bar spans
// [left, left+size). The web draws the same rules in pixels in src/web/timeline.ts.
import type { Item, State } from './types';
import { taskStatus, taskContainerChain } from './state';
import { taskAvailability } from './availability';
import { taskDependencyChecks } from './dependencies';
import { isWaitingTask } from './tags';
import { dayDistance, taskDates, timelineSegment } from './timeline';
import type { PerspectiveSelection } from './scope';

const field=(item:Item,key:string)=>item.fields[key]?.value;
// hook: bar to bar into the successor's start (docs/timeline.md). x = the predecessor's edge (its finish for 'right',
// its start for 'left'), from = its bar's start, to = the successor's start. The drawing picks an L (down from under the
// predecessor, one turn into `to`) when there is room under the bar, else an S (out of the side, along the gap between
// the rows, in from the left). over = the bars [left, right] on the rows in between: the drawing keeps its vertical line
// off them, so the line can't be read as coming out of a bar it only passes (2026-11-11, iPhone).
export type LayoutPiece={kind:'out'|'through'|'in';x:number;to?:number;up?:boolean;broken?:boolean;seq?:boolean;lag?:number;hook?:'right'|'left';from?:number;over?:[number,number,number][];flags?:[number,number][];till?:number;behind?:boolean};
// One link drawn as one path (2026-11-12): start / end are row keys (a task id, or `group:<id>` for a project line);
// the other fields are the same as the pieces'. The iPhone draws these; the pieces stay for older callers and tests.
export type LayoutLink=Omit<LayoutPiece,'kind'>&{start:string;end:string};
export type LayoutRow={id:string;depth:number;kind:string;left:number;size:number;lead:number;bar:boolean;spanOnly:boolean;status:string;
 overdue:boolean;overdueFrom:number;dueAt:number|null;done:number|null;late:boolean;waitingTag:boolean;blocked:boolean;next:boolean;
 parent:boolean;collapsed:boolean;bracket:{left:number;right:number}|null;undated:boolean;conflict:boolean;hiddenConflicts:number;pieces:LayoutPiece[]};
export type LayoutGroup={id:string;sequential:boolean;collapsed:boolean;summary:{left:number;right:number}|null;done:number;total:number;hiddenConflicts:number;pieces:LayoutPiece[];rows:LayoutRow[]};

export function timelineLayout(state:State,now:string,from:string,to:string,scope:PerspectiveSelection|null,collapsedKeys:readonly string[]=[],given?:ReturnType<typeof timelineSegment>):{groups:LayoutGroup[];links:LayoutLink[]} {
 // The caller may pass the segment it already built (the iPhone bridge does) so it is computed once.
 const segment=given??timelineSegment(state,now,from,to,scope,true),depth=segment.depth,today=now.slice(0,10),x=(day:string)=>dayDistance(from,day);
 const doneDay=(item:Item)=>{const v=field(item,'completedAt');return taskStatus(item)==='completed'&&typeof v==='string'?v.slice(0,10):'';};
 const geom=(item:Item)=>{
  const d=taskDates(item,now),only=d.kind==='unscheduled'?segment.spans.get(item.id):undefined;
  if(only)return {d,left:x(only.from),size:dayDistance(only.from,only.to)+1,done:'',lead:0,bar:false,spanOnly:true};
  const done=doneDay(item),bar=d.kind==='bar'||d.kind==='due',start=d.start||d.end,left=x(start),lead=d.kind!=='milestone'&&d.deferDay&&d.deferDay<start?x(start)-x(d.deferDay):0;
  let end=d.end||d.start;if(bar&&d.overdue&&end<today)end=today;if(bar&&done>end)end=done;
  return {d,left,size:bar?Math.max(1,dayDistance(start,end)+1):1,done,lead,bar,spanOnly:false};};
 const avail=taskAvailability(state,{now});
 const liveChildren=(item:Item)=>(avail.children.get(`task:${item.id}`)??[]).filter(child=>!child.deleted&&taskStatus(child)==='active'&&taskDates(child,now).kind!=='unscheduled');
 // Each subtree's span is worked out once per layout and shared by the summary line, brackets and arrows.
 const spanMemo=new Map<string,{left:number;right:number}>();
 const span=(item:Item,seen=new Set<string>()):{left:number;right:number}=>{const known=spanMemo.get(item.id);if(known)return known;const g=geom(item);let left=g.left-g.lead,right=g.left+g.size;if(seen.has(item.id))return {left,right};seen.add(item.id);for(const child of liveChildren(item)){const s=span(child,seen);left=Math.min(left,s.left);right=Math.max(right,s.right);}const result={left,right};spanMemo.set(item.id,result);return result;};
 const pieces=new Map<string,LayoutPiece[]>(),add=(id:string,piece:LayoutPiece)=>{const list=pieces.get(id)??[];list.push(piece);pieces.set(id,list);};
 const links:LayoutLink[]=[];
 const nextAction=new Set<string>(),blocked=new Set<string>();
 // Sequential projects: an arrow from each top-level step's end to the next one's start; later open steps are faded.
 for(const group of segment.groups){
  if(!group.project||field(group.project,'kind')!=='sequential')continue;
  for(const item of group.tasks)if(avail.firstAvailable.has(item.id))nextAction.add(item.id);
  const top=group.tasks.map((item,i)=>({item,i})).filter(({item})=>(depth.get(item.id)??0)===0);
  top.forEach(({item,i},k)=>{const closed=['completed','dropped'].includes(taskStatus(item));
   if(!closed&&(top.slice(0,k).some(p=>!['completed','dropped'].includes(taskStatus(p.item)))||avail.availability.get(item.id)==='blocked'))blocked.add(item.id);
   const next=top[k+1];if(!next)return;const fromX=Math.max(0,span(item).right-0.2),toX=geom(next.item).left+0.07;
   add(item.id,{kind:'out',x:fromX,seq:true});add(next.item.id,{kind:'in',x:fromX,to:toX,seq:true});links.push({start:item.id,end:next.item.id,x:fromX,to:toX,seq:true});
   for(const between of group.tasks.slice(i+1,next.i))add(between.id,{kind:'through',x:fromX,seq:true});});
 }
 // Folding: a folded parent or project hides what is under it; its bracket or summary line still shows the span.
 const parents=new Set<string>();for(const group of segment.groups)for(const item of group.tasks){const loc=field(item,'location') as {kind?:string;id?:string}|undefined;if(loc?.kind==='task'&&loc.id)parents.add(loc.id);}
 const folded=new Set(collapsedKeys),shown=new Map<string,Item[]>(),owner=new Map<string,string>();
 for(const group of segment.groups){const list:Item[]=[];
  if(folded.has(`project:${group.id}`)){for(const item of group.tasks)owner.set(item.id,`group:${group.id}`);}
  else{let hideBelow=Infinity,holder='';for(const item of group.tasks){const level=depth.get(item.id)??0;if(level>hideBelow){owner.set(item.id,holder);continue;}hideBelow=parents.has(item.id)&&folded.has(`task:${item.id}`)?level:Infinity;holder=item.id;list.push(item);}}
  shown.set(group.id,list);}
 // Broken links are never hidden: a folded row counts the ones inside it; a visible row gets its own mark.
 const hidden=new Map<string,number>(),conflicts=new Set<string>();
 for(const group of segment.groups)for(const item of group.tasks)for(const check of taskDependencyChecks(state,item)){if(check.state!=='violated')continue;
  const at=owner.get(item.id)??owner.get(check.taskId);if(at)hidden.set(at,(hidden.get(at)??0)+1);else conflicts.add(item.id);}
 // Predecessors: an elbow from the predecessor's end (start for SS/SF) to the successor's start (end for FF/SF),
 // cut into pieces on every row it crosses (group lines included). One-day marks connect at their centre.
 const order=segment.groups.flatMap(g=>[`group:${g.id}`,...shown.get(g.id)!.map(i=>i.id)]),rowOf=new Map(order.map((id,i)=>[id,i]));
 order.forEach((id,j)=>{const item=state.entities.task[id];if(!item)return;for(const check of taskDependencyChecks(state,item)){
  if(check.state==='inactive'||check.state==='undated')continue;const i=rowOf.get(check.taskId);if(i===undefined||i===j)continue;
  const a=geom(state.entities.task[check.taskId]),b=geom(item),fromX=a.bar?(check.type[0]==='F'?Math.max(0,a.left+a.size-0.2):a.left+0.07):a.left+0.5;
  let toX=b.bar?(check.type[1]==='S'?b.left+0.07:Math.max(b.left+0.07,b.left+b.size-0.07)):b.left+0.5;const straight=Math.abs(toX-fromX)<0.3;
  if(straight)toX=fromX;else if(!b.bar)toX+=toX>fromX?-0.3:0.3;
  const broken=check.state==='violated',up=i>j;
  const edge=check.type[0]==='F'?a.left+a.size:a.left;
  if(a.bar&&b.bar&&check.type[1]==='S'){const hook=check.type[0]==='F'?'right' as const:'left' as const,from=a.left,between=order.slice(Math.min(i,j)+1,Math.max(i,j));
   // Obstacles for the vertical leg: bars and one-day points; due flags go apart in `flags` (their day, drawn just after
   // it at a fixed size), so the gap between a bar and its flag can carry the line. The last number is the row, counted
   // from the upper of the two linked rows (0), so a line with no free column can break where it crosses.
   // till: an SS predecessor's finish, so its column stays under the bar or left of it. behind: the FS predecessor has
   // grey past-the-plan dashes after its bar, which the line must not run along.
   const top=Math.min(i,j),bars=between.flatMap((k,n)=>{const t=state.entities.task[k];if(!t)return [];const g=geom(t),row=n+1;return g.bar||g.spanOnly?[[g.left,g.left+g.size,row] as [number,number,number]]:g.d.kind==='unscheduled'?[]:[[g.left,g.left+1,row] as [number,number,number]];});
   const flags=[...between,check.type[0]==='F'?check.taskId:''].flatMap(k=>{const t=state.entities.task[k];if(!t)return [];const g=geom(t);return g.bar&&!g.d.overdue&&taskStatus(t)==='active'&&g.d.dueDay?[[x(g.d.dueDay),rowOf.get(k)!-top] as [number,number]]:[];});
   const over={...(bars.length?{over:bars}:{}),...(flags.length?{flags}:{}),...(hook==='left'?{till:a.left+a.size}:{}),...(hook==='right'&&a.d.behind?{behind:true}:{})};
   // Every piece carries `to`: each row picks the same column from the same numbers (the out and through rows
   // used their own x as `to` and their line landed a few points off the in row's).
   add(check.taskId,{kind:'out',x:edge,to:b.left,up,broken,hook,from,...over});
   for(const k of between)add(k,{kind:'through',x:edge,to:b.left,broken,hook,from,...over});
   add(id,{kind:'in',x:edge,to:b.left,up,broken,hook,from,...over,...(check.lagDays?{lag:check.lagDays}:{})});
   links.push({start:check.taskId,end:id,x:edge,to:b.left,up,broken,hook,from,...over,...(check.lagDays?{lag:check.lagDays}:{})});continue;}
  add(check.taskId,{kind:'out',x:fromX,up,broken});
  for(const k of order.slice(Math.min(i,j)+1,Math.max(i,j)))add(k,{kind:'through',x:fromX,broken});
  add(id,{kind:'in',x:fromX,to:toX,up,broken,...(check.lagDays?{lag:check.lagDays}:{})});
  links.push({start:check.taskId,end:id,x:fromX,to:toX,up,broken,...(check.lagDays?{lag:check.lagDays}:{})});
 }});
 const progress=new Map<string,{done:number;total:number}>(),memo=new Map();
 for(const task of Object.values(state.entities.task)){if(task.deleted)continue;const status=taskStatus(task);if(status==='dropped')continue;const root=taskContainerChain(state,task.id,memo).root;if(root?.kind!=='project'||!root.id)continue;const p=progress.get(root.id)??{done:0,total:0};p.total++;if(status==='completed')p.done++;progress.set(root.id,p);}
 const groups=segment.groups.map((group):LayoutGroup=>{
  const spans=group.tasks.map(item=>span(item)),summary=group.project&&spans.length?{left:Math.min(...spans.map(s=>s.left)),right:Math.max(...spans.map(s=>s.right))}:null;
  const p=progress.get(group.id)??{done:0,total:0};
  const rows=shown.get(group.id)!.map((item):LayoutRow=>{const g=geom(item),status=taskStatus(item),parent=liveChildren(item).length>0||parents.has(item.id),bracket=liveChildren(item).length>0||g.spanOnly?span(item):null;
   const due=g.d.dueDay?x(g.d.dueDay):null,overdueFrom=g.d.overdue&&due!==null?Math.max(g.left,due):g.left+g.size;
   return {id:item.id,depth:depth.get(item.id)??0,kind:g.spanOnly?'span':g.d.kind,left:g.left,size:g.size,lead:g.lead,bar:g.bar,spanOnly:g.spanOnly,status,
    overdue:g.d.overdue,overdueFrom,dueAt:due,done:g.done?x(g.done):null,late:!!g.done&&!!g.d.dueDay&&g.done>g.d.dueDay,waitingTag:status==='active'&&isWaitingTask(state,item),
    blocked:blocked.has(item.id),next:nextAction.has(item.id),parent,collapsed:parent&&folded.has(`task:${item.id}`),bracket,undated:g.spanOnly&&status==='active',
    conflict:conflicts.has(item.id),hiddenConflicts:hidden.get(item.id)??0,pieces:pieces.get(item.id)??[]};});
  return {id:group.id,sequential:!!group.project&&field(group.project,'kind')==='sequential',collapsed:folded.has(`project:${group.id}`),summary,done:p.done,total:p.total,hiddenConflicts:hidden.get(`group:${group.id}`)??0,pieces:pieces.get(`group:${group.id}`)??[],rows};});
 return {groups,links};
}
