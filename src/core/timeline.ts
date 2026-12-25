import type { Item, State } from './types';
import { taskStatus } from './state';
import { taskContainerChain } from './state';
import { perspectiveTasks } from './perspective';
import { filterPerspectiveScope, projectFolderPath, type PerspectiveSelection } from './scope';
const field=(item:Item,key:string)=>item.fields[key]?.value;
export type Zoom='day'|'week'|'month'|'quarter';
const leap=(y:number)=>y%4===0&&(y%100!==0||y%400===0);
const monthDays=(y:number,m:number)=>[31,leap(y)?29:28,31,30,31,30,31,31,30,31,30,31][m-1];
export function shiftDay(day:string,n:number):string {
 let [y,m,d]=day.slice(0,10).split('-').map(Number);d+=n;
 while(d>monthDays(y,m)){d-=monthDays(y,m);if(++m===13){m=1;y++;}}
 while(d<1){if(--m===0){m=12;y--;}d+=monthDays(y,m);}
 return `${String(y).padStart(4,'0')}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
}
export function dayDistance(from:string,to:string):number {
 const serial=(s:string)=>{const [y,m,d]=s.slice(0,10).split('-').map(Number),a=Math.floor((14-m)/12),yy=y+4800-a,mm=m+12*a-3;return d+Math.floor((153*mm+2)/5)+365*yy+Math.floor(yy/4)-Math.floor(yy/100)+Math.floor(yy/400)-32045;};return serial(to)-serial(from);
}
// iPhone date header (docs/timeline.md 日期表頭). Up to 14 days: evenly spaced M/D labels and no month row. Longer: a month
// row (the year only on January) and the day of the month on Mondays, every nth Monday so at most 12 labels.
const MONTHS_EN=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export function timelineAxis(from:string,to:string,language:string):{ticks:{offset:number;label:string}[];months:{offset:number;days:number;label:string}[]} {
 const days=dayDistance(from,to)+1;
 if(days<=14){const step=days<=7?1:Math.ceil(days/7);return {ticks:Array.from({length:Math.ceil(days/step)},(_,i)=>({offset:i*step,label:shiftDay(from,i*step).slice(5).split('-').map(Number).join('/')})),months:[]};}
 const first=(7-((dayDistance('2024-01-01',from)%7)+7)%7)%7,count=Math.ceil((days-first)/7),step=Math.ceil(count/12); // 2024-01-01 is a Monday
 const ticks=[];for(let i=0;i<count;i+=step){const offset=first+i*7;ticks.push({offset,label:String(Number(shiftDay(from,offset).slice(8)))});}
 const months=[];for(let offset=0;offset<days;){const [y,m,d]=shiftDay(from,offset).split('-').map(Number),length=Math.min(days-offset,monthDays(y,m)-d+1);
  months.push({offset,days:length,label:language==='en'?MONTHS_EN[m-1]+(m===1?` ${y}`:''):(m===1?`${y} `:'')+`${m}月`});offset+=length;}
 return {ticks,months};
}
// Each page has one civil day, ISO week or calendar month. A quarter (2026-11-17, docs/timeline.md) is 13 weeks that start
// on the Monday two weeks before the anchor's week, so today sits near the left instead of a calendar quarter leaving
// the weeks behind empty; pages step by 13 weeks.
export const QUARTER_DAYS=91,QUARTER_LEAD_DAYS=14;
export function timelineWindow(anchor:string,zoom:Zoom,offset=0){
 let from=anchor.slice(0,10),to=from;
 if(zoom==='day')from=to=shiftDay(from,offset);
 else if(zoom==='week'||zoom==='quarter'){const weekday=((dayDistance('1970-01-05',from)%7)+7)%7;if(zoom==='week'){from=shiftDay(from,-weekday+offset*7);to=shiftDay(from,6);}else{from=shiftDay(from,-weekday-QUARTER_LEAD_DAYS+offset*QUARTER_DAYS);to=shiftDay(from,QUARTER_DAYS-1);}}
 else {let [y,m]=from.split('-').map(Number);const step=1;m=m+offset*step;while(m>12){m-=12;y++;}while(m<1){m+=12;y--;}from=`${String(y).padStart(4,'0')}-${String(m).padStart(2,'0')}-01`;let ey=y,em=m+step;if(em>12){em-=12;ey++;}to=shiftDay(`${String(ey).padStart(4,'0')}-${String(em).padStart(2,'0')}-01`,-1);}
 return {from,to};
}
// Dates on the timeline (docs/terms.md): the bar runs from the planned start (plannedAt, else the defer day) to the
// planned end (plannedEndAt, else the due day). The defer day before the bar is a thin line (can't start before it); the
// due day is a red flag. A task marked as a milestone is a diamond on one day: planned end, due, planned start or defer.
// kind: bar | start (start only) | due (one day, due only) | milestone | unscheduled. overdue looks at the due day only.
export function taskDates(item:Item,now:string){
 const raw=(key:string)=>typeof field(item,key)==='string'?String(field(item,key)):'';
 const defer=raw('deferAt'),planned=raw('plannedAt'),plannedEnd=raw('plannedEndAt'),due=raw('dueAt'),status=taskStatus(item),closed=status==='completed'?raw('completedAt'):status==='dropped'?raw('droppedAt'):'';
 const milestone=field(item,'milestone')===true;
 let start=planned||defer,end=plannedEnd||due||(!start?closed:'');
 if(milestone){const day=plannedEnd||due||planned||defer||closed;start=end=day;}
 const startDay=start.slice(0,10);let endDay=end.slice(0,10);if(startDay&&endDay&&endDay<startDay)endDay=startDay;
 const kind=milestone?(startDay?'milestone':'unscheduled'):startDay&&endDay?'bar':startDay?'start':endDay?'due':'unscheduled';
 return {start:startDay,end:endDay,deferDay:defer.slice(0,10),plannedDay:planned.slice(0,10),plannedEndDay:plannedEnd.slice(0,10),dueDay:due.slice(0,10),
  planned:!defer&&!!planned,milestone,kind,overdue:!!due&&due<now&&!['completed','dropped'].includes(status),
  // Past its own planned end, still open and not overdue: a grey dashed line from the bar's end to today (2026-11-12).
  // Not red: the planned end is a soft intention, red stays for real deadlines (docs/timeline.md).
  behind:kind==='bar'&&!!plannedEnd&&endDay<now.slice(0,10)&&status==='active'&&!(!!due&&due<now),title:[start,end].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(' → ')};
}
// Dragging on the timeline (docs/terms.md): a bar writes the plan only, never defer or due; the red flag writes due.
// move shifts planned start and end together, start/end resize one side (never past the other), days snap to whole
// days and each field keeps its time (taken from the date the bar was drawn with, else the default). null = no change.
export type TimelineDrag='move'|'start'|'end'|'due';
const DRAG_TIMES:Record<string,string>={dueAt:'17:00',plannedAt:'08:00',plannedEndAt:'17:00'};
export function timelineDragFields(item:Item,now:string,mode:TimelineDrag,days:number):Record<string,string>|null {
 const n=Math.trunc(days);if(!n)return null;
 const raw=(key:string)=>typeof field(item,key)==='string'?String(field(item,key)):'',time=(...keys:string[])=>keys.map(k=>raw(k).slice(11,16)).find(Boolean)??'';
 const d=taskDates(item,now);
 if(mode==='due'){if(!d.dueDay)return null;return {dueAt:`${shiftDay(d.dueDay,n)}T${time('dueAt')||DRAG_TIMES.dueAt}`};}
 if(d.kind!=='bar'&&d.kind!=='due')return null;
 const start=d.start||d.end,end=d.end||d.start,startTime=time('plannedAt','deferAt')||DRAG_TIMES.plannedAt,endTime=time('plannedEndAt','dueAt')||DRAG_TIMES.plannedEndAt;
 if(mode==='move')return {plannedAt:`${shiftDay(start,n)}T${startTime}`,plannedEndAt:`${shiftDay(end,n)}T${endTime}`};
 if(mode==='start'){let s=shiftDay(start,n);if(s>end)s=end;return s===start?null:{plannedAt:`${s}T${startTime}`};}
 let e=shiftDay(end,n);if(e<start)e=start;return e===end?null:{plannedEndAt:`${e}T${endTime}`};
}
// Guard for the other side (2026-11-14, the user: 沒有自動防呆): a planned end typed or picked before the planned start
// pulls the start back to that day (its time kept), so the end is never before the start. Otherwise only the end.
export function plannedEndFields(item:Item,next:string|null):{plannedEndAt:string|null;plannedAt?:string} {
 const start=typeof field(item,'plannedAt')==='string'?String(field(item,'plannedAt')):'';
 if(!next||!start||next.slice(0,10)>=start.slice(0,10))return {plannedEndAt:next};
 return {plannedEndAt:next,plannedAt:`${next.slice(0,10)}${start.slice(10)}`};
}
// The timeline's show menu (docs/timeline.md, 可行／剩餘／全部, 2026-11-14): everything = all the rows (done and dropped
// too); remaining = open ones (active or on hold); available = open ones that can be done now (core taskAvailability:
// not deferred, not waiting on an earlier step of a sequential list). A kept action keeps its parents as context.
export function timelineShowRows<R extends {item:Item}>(state:State,rows:R[],availability:ReadonlyMap<string,string>,option:'available'|'remaining'|'everything'):R[] {
 if(option==='everything')return rows;
 const keep=new Set(rows.filter(({item})=>['active','onHold'].includes(taskStatus(item))&&(option==='remaining'||availability.get(item.id)==='available')).map(r=>r.item.id));
 for(const id of [...keep]){const seen=new Set([id]);let loc=field(state.entities.task[id],'location') as {kind?:string;id?:string}|undefined;
  while(loc?.kind==='task'&&loc.id&&!seen.has(loc.id)){seen.add(loc.id);keep.add(loc.id);loc=field(state.entities.task[loc.id],'location') as typeof loc;}}
 return rows.filter(r=>keep.has(r.item.id));
}
// Changing the planned start in the task details moves the planned end by the same number of days, earlier or later,
// so the plan keeps its length (docs/timeline.md, 2026-11-14 the user asked). The end keeps its time of day. With no
// old start to measure from, the end only moves when it would fall before the new start (it becomes that day).
// Clearing the start leaves the end. The timeline's edge drag still changes one side only (timelineDragFields).
export function plannedStartFields(item:Item,next:string|null):{plannedAt:string|null;plannedEndAt?:string} {
 const raw=(key:string)=>typeof field(item,key)==='string'?String(field(item,key)):'',old=raw('plannedAt'),end=raw('plannedEndAt');
 if(!next||!end||next===old)return {plannedAt:next};
 const endDay=end.slice(0,10),endTime=end.slice(10),day=next.slice(0,10);
 if(!old)return day>endDay?{plannedAt:next,plannedEndAt:`${day}${endTime}`}:{plannedAt:next};
 const n=dayDistance(old.slice(0,10),day);
 return n?{plannedAt:next,plannedEndAt:`${shiftDay(endDay,n)}${endTime}`}:{plannedAt:next};
}
// Dropping an undated action on a day of the timeline (docs/timeline.md, 未設日期欄): it becomes a one-day plan,
// planned start 08:00 and planned end 17:00 of that day. Defer and due stay untouched. null = not allowed (the action
// already has a date of its own, or the day is not a YYYY-MM-DD day).
export function timelineScheduleFields(item:Item,day:string):{plannedAt:string;plannedEndAt:string}|null {
 if(item.deleted||hasOwnDates(item)||!/^\d{4}-\d{2}-\d{2}$/.test(day))return null;
 return {plannedAt:`${day}T${DRAG_TIMES.plannedAt}`,plannedEndAt:`${day}T${DRAG_TIMES.plannedEndAt}`};
}
export function timelineGroups(state:State,tasks:Item[]){
 const groups=new Map<string,{id:string;path:Item[];project?:Item;tasks:Item[]}>(),memo=new Map();
 for(const item of tasks){const root=taskContainerChain(state,item.id,memo).root,id=root?.kind==='project'?root.id!:'inbox';let group=groups.get(id);if(!group){const project=state.entities.project[id];group={id,project,path:project?projectFolderPath(state,id):[],tasks:[]};groups.set(id,group);}group.tasks.push(item);}
 return [...groups.values()];
}
// Leaf detection uses all live children, not just scoped/active rows: a hidden or dated child
// still makes its parent a container. Group only the already-filtered timeline task set.
export function timelineUnscheduledGroups(state:State,tasks:Item[],now:string){
 const parents=new Set<string>();
 for(const child of Object.values(state.entities.task)){
  const location=field(child,'location') as {kind?:string;id?:string}|undefined;
  if(!child.deleted&&location?.kind==='task'&&location.id)parents.add(location.id);
 }
 return timelineGroups(state,tasks.filter(item=>!item.deleted&&!parents.has(item.id)&&taskDates(item,now).kind==='unscheduled'));
}
// includeClosed (web): completed and dropped actions are drawn too, so you can see what was there and a parent's
// bracket reads whole. Deleted and on-hold ones stay out. The iPhone keeps the default (open actions only).
export function timelineRows(state:State,now:string,scope:PerspectiveSelection|null=null,includeClosed=false){
 const open=perspectiveTasks(state,{match:'all',conditions:[{type:'availability',value:'remaining'}]},now).map(id=>state.entities.task[id]).filter(item=>taskStatus(item)==='active');
 let pool=open;
 // An open action under a completed or dropped parent is still work to do: the timeline keeps it (the lists hide it),
 // so it can be seen and its parent unfolded. Not when its project is on hold, dropped or deleted.
 const projectOpen=(root:{kind?:string;id?:string}|undefined)=>root?.kind!=='project'||(!!state.entities.project[root.id!]&&!state.entities.project[root.id!].deleted&&(field(state.entities.project[root.id!],'status')??'active')==='active');
 if(includeClosed){const memo=new Map(),ids=new Set(open.map(i=>i.id));pool=perspectiveTasks(state,{match:'all',conditions:[{type:'availability',value:'everything'}]},now).map(id=>state.entities.task[id]).filter(item=>{if(!item||item.deleted)return false;if(ids.has(item.id))return true;const chain=taskContainerChain(state,item.id,memo),status=taskStatus(item);return !chain.deleted&&(['completed','dropped'].includes(status)||status==='active'&&chain.closed&&projectOpen(chain.root));});}
 const tasks=filterPerspectiveScope(state,pool,scope);
 return timelineGroups(state,tasks).flatMap(group=>{
  const ids=new Set(group.tasks.map(i=>i.id)),children=new Map<string,Item[]>();
  for(const item of group.tasks){const loc=field(item,'location') as {kind:string;id?:string}|undefined,key=loc?.kind==='task'&&ids.has(loc.id!)?loc.id!:'';if(!children.has(key))children.set(key,[]);children.get(key)!.push(item);}
  const rows:{item:Item;depth:number}[]=[],seen=new Set<string>();
  const walk=(key:string,depth:number)=>{for(const item of children.get(key)??[]){if(seen.has(item.id))continue;seen.add(item.id);rows.push({item,depth});walk(item.id,depth+1);}};walk('',0);return rows;
 });
}
// Which zoom shows a scope's open work (docs/timeline.md): the smallest of week, month, quarter whose window holds every
// open dated task, else quarter. day = the day to show: today when the work spans it, else the nearest end of the work.
// First and last date of a scope's open work (start, end, defer, due), or null when nothing is dated.
function openWorkSpan(state:State,now:string,scope:PerspectiveSelection|null):{min:string;max:string}|null {
 let min='',max='';
 // The same actions the timeline draws (open ones under a closed parent included), open ones only.
 for(const {item} of timelineRows(state,now,scope,true)){if(taskStatus(item)!=='active')continue;const d=taskDates(item,now);for(const day of [d.start,d.end,d.deferDay,d.dueDay])if(day){if(!min||day<min)min=day;if(!max||day>max)max=day;}}
 return min?{min,max}:null;
}
// A parent action with no dates of its own still has a span: its subtasks' first to last day, at every level
// (docs/timeline.md). Dropped and deleted subtasks are left out. One pass for every parent: Map<parentId, span>.
const DATE_KEYS=['deferAt','plannedAt','plannedEndAt','dueAt'];
export const hasOwnDates=(item:Item)=>DATE_KEYS.some(key=>typeof field(item,key)==='string'&&!!field(item,key));
export function subtaskSpans(state:State,now:string):Map<string,{from:string;to:string}> {
 const kids=new Map<string,Item[]>();
 for(const item of Object.values(state.entities.task)){if(item.deleted||taskStatus(item)==='dropped')continue;const loc=field(item,'location') as {kind?:string;id?:string}|undefined;if(loc?.kind==='task'&&loc.id){const list=kids.get(loc.id);if(list)list.push(item);else kids.set(loc.id,[item]);}}
 const spans=new Map<string,{from:string;to:string}>(),busy=new Set<string>(),empty=new Set<string>();
 // Each parent is walked once: "no span" is remembered too, or undated chains go quadratic.
 const walk=(id:string):{from:string;to:string}|null=>{
  if(spans.has(id))return spans.get(id)!;if(empty.has(id)||busy.has(id))return null;busy.add(id);let from='',to='';
  for(const kid of kids.get(id)??[]){const d=taskDates(kid,now),own=d.start||d.end?{from:d.start||d.end,to:d.end||d.start}:null;
   for(const s of [own,walk(kid.id)])if(s){if(!from||s.from<from)from=s.from;if(!to||s.to>to)to=s.to;}}
  busy.delete(id);if(!from){empty.add(id);return null;}const span={from,to};spans.set(id,span);return span;};
 for(const id of kids.keys())walk(id);
 return spans;
}
export const TIMELINE_RANGE_MAX_DAYS=366;
// The custom range for 「整個範圍」 (docs/timeline.md): the open work with 3 days either side. Longer than a year: the year
// that starts 60 days before today (or at the first date, if later), so what is current stays in view.
export function timelineSpan(state:State,now:string,scope:PerspectiveSelection|null):{from:string;to:string}|null {
 const work=openWorkSpan(state,now,scope);if(!work)return null;
 let from=shiftDay(work.min,-3),to=shiftDay(work.max,3);
 if(dayDistance(from,to)+1>TIMELINE_RANGE_MAX_DAYS){const today=now.slice(0,10),start=shiftDay(today,-60);from=start>from?start:from;if(dayDistance(from,to)+1>TIMELINE_RANGE_MAX_DAYS)to=shiftDay(from,TIMELINE_RANGE_MAX_DAYS-1);else from=shiftDay(to,-(TIMELINE_RANGE_MAX_DAYS-1));}
 return {from,to};
}
// Which page (offset from the page holding anchor) shows day, at this zoom. Shared by the web and the iPhone.
export function timelineOffsetForDay(anchor:string,zoom:Zoom,day:string){
 const from=timelineWindow(anchor,zoom).from;
 if(zoom!=='month')return Math.floor(dayDistance(from,day)/(zoom==='week'?7:zoom==='quarter'?QUARTER_DAYS:1));
 return (Number(day.slice(0,4))-Number(from.slice(0,4)))*12+Number(day.slice(5,7))-Number(from.slice(5,7));
}
export function timelineFit(state:State,now:string,scope:PerspectiveSelection|null):{zoom:Zoom;day:string}|null {
 const work=openWorkSpan(state,now,scope);if(!work)return null;const {min,max}=work;
 const today=now.slice(0,10),day=today<min?min:today>max?max:today;
 for(const zoom of ['week','month','quarter'] as Zoom[]){const w=timelineWindow(today,zoom,timelineOffsetForDay(today,zoom,day));if(w.from<=min&&w.to>=max)return {zoom,day};}
 return {zoom:'quarter',day};
}
// keep: the rows the show menu leaves (timelineShowRows); none = all.
export function timelineSegment(state:State,now:string,from:string,to:string,scope:PerspectiveSelection|null=null,includeClosed=false,keep?:ReadonlySet<string>){
 const rows=timelineRows(state,now,scope,includeClosed).filter(r=>!keep||keep.has(r.item.id)),tasks=rows.map(r=>r.item),depth=new Map(rows.map(r=>[r.item.id,r.depth]));
 // A parent with no dates of its own is still a row while its subtasks fall in the window (drawn as their span).
 let spans:Map<string,{from:string;to:string}>|null=null;const spanOf=(item:Item)=>(spans??=subtaskSpans(state,now)).get(item.id);
 const dated=tasks.filter(i=>{const d=taskDates(i,now);if(d.kind==='unscheduled'){if(hasOwnDates(i))return false;const span=spanOf(i);return !!span&&span.from<=to&&span.to>=from;}const today=now.slice(0,10),start=[d.start||d.end,d.deferDay].filter(Boolean).sort()[0],last=[d.end||d.start,d.dueDay,d.overdue&&d.kind==='bar'?today:''].filter(Boolean).sort().at(-1)!;return start<=to&&last>=from;});
 return {from,to,groups:timelineGroups(state,dated),unscheduled:timelineUnscheduledGroups(state,tasks.filter(i=>taskStatus(i)==='active'),now),depth,spans:spans??new Map<string,{from:string;to:string}>()};
}

// Floating calendar dates have exclusive all-day/midnight ends, matching the web.
export function timelineEvents(events:{calendarId:string;title:string;start:string;end:string;allDay:boolean}[],from:string,to:string){
 return events.flatMap(event=>{
  const start=event.start.slice(0,10),rawEnd=event.end.slice(0,10),last=event.allDay||event.end.slice(11)==='00:00'?shiftDay(rawEnd,-1):rawEnd,end=last<start?start:last;
  if(start>to||end<from)return [];
  return [{...event,startOffset:dayDistance(from,start),endOffset:dayDistance(from,end)}];
 });
}
