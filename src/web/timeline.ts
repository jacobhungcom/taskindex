import type { Item, State } from '../core/types';
import { formatDependency, taskDependencies, taskDependencyChecks } from '../core/dependencies';
import { scopeCriticalPath, HANDS_ON_LIMIT } from '../core/critical-path';
import type { Calendar as ICalSource, CalendarEvent as ICalEvent } from '../ical';
import { field } from './view-logic';
import { getLanguage, t } from './i18n';

export type Zoom = 'day'|'week'|'month'|'quarter';
export const dayWidth = (zoom:Zoom,available?:number) => available?Math.max(({day:56,week:28,month:10,quarter:2.7})[zoom],available/({day:1,week:7,month:31,quarter:92})[zoom]):({day:48,week:30,month:8,quarter:2})[zoom];
import { shiftDay, dayDistance, timelineWindow, timelineSegment, timelineDragFields, hasOwnDates, type TimelineDrag } from '../core/timeline';
export { shiftDay, dayDistance } from '../core/timeline';
export const dayX=(day:string,from:string,zoom:Zoom)=>dayDistance(from,day)*dayWidth(zoom);
export function timelineTick(day:string,from:string,zoom:Zoom,width:number):boolean {
 const date=new Date(`${day}T12:00`),offset=dayDistance('1970-01-05',day);
 if(zoom==='day'||zoom==='week')return true;
 if(zoom==='quarter')return date.getDate()===1;
 const stride=7*Math.max(1,Math.ceil(56/(width*7)));
 return ((offset%stride)+stride)%stride===0;
}
import { taskDates, timelineGroups, timelineRows, timelineUnscheduledGroups } from '../core/timeline';
export { taskDates } from '../core/timeline';
export function offscreenSide(start:number,end:number,left:number,width:number):'before'|'after'|null {return end<left?'before':start>left+width?'after':null;}
export function timelineRange(tasks:Item[],today:string,zoom:Zoom='week'){
 let from=shiftDay(today,zoom==='quarter'?-45:-7),to=shiftDay(today,zoom==='quarter'?320:zoom==='month'?100:56);
 for(const item of tasks){const dates=taskDates(item,today);for(const day of [dates.start,dates.end,dates.deferDay,dates.dueDay])if(day){if(day<shiftDay(from,7))from=shiftDay(day,-7);if(day>shiftDay(to,-7))to=shiftDay(day,7);}}
 return {from,to};
}
export function rangeChunks(from:string,to:string):{from:string;to:string}[]{const chunks=[];for(let day=from;day<=to;day=shiftDay(day,62))chunks.push({from:day,to:shiftDay(day,61)<to?shiftDay(day,61):to});return chunks;}
// Past calendar events are not fetched: the timeline only shows calendars from today on.
export function calendarChunks(from:string,to:string,today:string){return today>to?[]:rangeChunks(from>today?from:today,to);}
export { timelineGroups, timelineUnscheduledGroups } from '../core/timeline';
function taskAncestors(state:State,item:Item):Item[]{
 const ancestors:Item[]=[],seen=new Set([item.id]);let cursor=item;
 while(true){
  const location=field(cursor,'location') as {kind?:string;id?:string}|undefined;
  const parent=location?.kind==='task'&&location.id?state.entities.task[location.id]:undefined;
  if(!parent||parent.deleted||seen.has(parent.id))break;
  seen.add(parent.id);ancestors.unshift(parent);cursor=parent;
 }
 return ancestors;
}
// The fixed entry shows active tasks, including deferred/blocked work and undated tasks.
// Reuse the existing remaining-task query and scope intersection, then its outline ordering.
export { timelineRows };
export function eventGeometry(event:ICalEvent,from:string,to:string,zoom:Zoom){
 const start=event.start.slice(0,10),rawEnd=event.end.slice(0,10),lastDay=event.allDay||event.end.slice(11)==='00:00'?shiftDay(rawEnd,-1):rawEnd,end=lastDay<start?start:lastDay;
 if(start>to||end<from)return null;
 const a=start<from?from:start,b=end<a?a:end>to?to:end;
 return {left:dayX(a,from,zoom),width:Math.max(dayWidth(zoom),(dayDistance(a,b)+1)*dayWidth(zoom))};
}
export type TextMeasure = (text:string,size:number)=>number;
export function eventTextWidth(event:ICalEvent,zoom:Zoom,measure:TextMeasure):number {
 return Math.ceil(measure(event.title,12)+(!event.allDay&&(zoom==='day'||zoom==='week')?measure(event.start.slice(11,16),11)+4:0)+18);
}
export function layoutIcalEvents(events:ICalEvent[],from:string,to:string,zoom:Zoom,w:number,measure:TextMeasure){
 const ends:number[]=[];
 const bars=events.slice().sort((a,b)=>a.start.localeCompare(b.start)).flatMap(event=>{
  if(!eventGeometry(event,from,to,zoom))return [];
  const fraction=(value:string)=>event.allDay?0:(Number(value.slice(11,13))+Number(value.slice(14,16))/60)/24;
  const start=(dayDistance(from,event.start.slice(0,10))+fraction(event.start))*w;
  const end=(dayDistance(from,event.end.slice(0,10))+fraction(event.end))*w;
  const left=Math.max(0,start),duration=Math.max(0,Math.min((dayDistance(from,to)+1)*w,end)-left);
  // The coloured block is the real duration; a title that does not fit goes to its right without a background,
  // so a one-day meeting never looks like several days. `width` is the block plus that title (lanes and clicks).
  const text=eventTextWidth(event,zoom,measure),span=Math.max(3,duration),inside=text<=span,width=inside?span:span+text;
  let lane=ends.findIndex(end=>end+4<=left);if(lane<0)lane=ends.length;ends[lane]=left+width;
  return [{event,left,width,lane,span,inside}];
 });
 return {bars,height:Math.max(36,ends.length*28+12)};
}
let textContext:CanvasRenderingContext2D|null=null;
function measureEventText(text:string,size:number){
 textContext??=document.createElement('canvas').getContext('2d');
 if(!textContext)throw Error('Canvas text measurement unavailable');
 textContext.font=`${size}px ${getComputedStyle(document.documentElement).fontFamily}`;
 return textContext.measureText(text).width;
}
import { esc } from './html';
import { depColumn } from '../core/dep-route';
import { moveOps } from '../core/move';
import { taskAvailability } from '../core/availability';
import type { PerspectiveSelection } from '../core/scope';
import { taskStatus, taskContainerChain } from '../core/state';
import { icon } from './icons';
// The legend is closed until asked for (it took half the screen); the choice is remembered on this device.
const LEGEND_KEY='gtd-timeline-legend';
const legendOpen=()=>{try{return localStorage.getItem(LEGEND_KEY)==='1';}catch{return false;}};
// Critical path (docs/timeline.md 要徑): off by default, remembered on this device, only offered with a scope.
export const CRITICAL_KEY='gtd-timeline-critical';
const criticalOn=()=>{try{return localStorage.getItem(CRITICAL_KEY)==='1';}catch{return false;}};
import { isWaitingTask } from '../core/tags';
import { draftState, draftContext, draftEnd, draftDaysTo, BUSY_LIMIT, type DraftTask } from '../core/draft-schedule';
// Draft mode can show the other projects' planned work as a grey lane (docs/timeline.md 草稿排程); remembered on this device.
export const OTHERS_KEY='gtd-timeline-others';
const othersOn=()=>{try{return localStorage.getItem(OTHERS_KEY)!=='0';}catch{return true;}};
const name=(item:Item)=>String(field(item,'name')??t('ui_main_001'));
const TRAY_OPEN=220,TRAY_CLOSED=36;
const short=(day:string)=>day.slice(5).split('-').map(Number).join('/');

export { timelineOffsetForDay } from '../core/timeline';
export function periodLabel(from:string,to:string,zoom:Zoom,language=getLanguage()):string {
 const format=(day:string,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat(language==='en'?'en-US':'zh-TW',options).format(new Date(day+'T12:00'));
 if(zoom==='month')return format(from,{year:'numeric',month:'long'});
 if(zoom==='day')return format(from,{year:'numeric',month:'numeric',day:'numeric'});
 return `${format(from,{year:'numeric',month:'numeric',day:'numeric'})} – ${format(to,{...(from.slice(0,4)!==to.slice(0,4)?{year:'numeric' as const}:{}),month:'numeric',day:'numeric'})}`;
}
export function virtualRange(heights:readonly number[],top:number,height:number,buffer=180){
 const offsets=[0];for(const h of heights)offsets.push(offsets.at(-1)!+h);
 let start=0,end=0;while(start<heights.length&&offsets[start+1]<Math.max(0,top-buffer))start++;
 end=start;while(end<heights.length&&offsets[end]<top+height+buffer)end++;
 return {start,end,before:offsets[start],after:offsets.at(-1)!-offsets[end]};
}
// Task and project rows on the timeline (keep in step with .timeline-task/.timeline-group in style.css).
const TIMELINE_ROW=44;
type VirtualRow={height:number;taskId?:string;markup:()=>string};
let virtualLists:{id:string;rows:VirtualRow[]}[]=[];
// The state the timeline was last drawn from: the drag tip asks the core which dates a drag would write.
let drawnState:State|null=null,drawnNow='';
// A pointer drag on the timeline (bar, link dot, undated card, name) is in progress: main.ts holds renders until it
// ends, since a render rebinds these handlers and would cancel the drag halfway (a sync or a toast timer, 2026-11-14).
let pointerDrags=0;
export const timelinePointerDrag=()=>pointerDrags>0;
function holdRenders(){pointerDrags++;let held=true;return ()=>{if(!held)return;held=false;pointerDrags--;queueMicrotask(()=>document.dispatchEvent(new Event('timeline-pointer-end')));};}
const tipDate=(value:string)=>{const day=value.slice(0,10),date=new Date(`${day}T12:00`);return t('timeline.dragDate',{date:short(day),weekday:t('calendarView.weekdays').split(' ')[date.getDay()]});};
function dragTipText(id:string,mode:TimelineDrag,days:number):string {
 const item=drawnState?.entities.task[id],f=days&&item?timelineDragFields(item,drawnNow,mode,days):null;if(!f)return t('timeline.dragNone');
 const shift=t('timeline.dragDays',{days:(days>0?'+':'−')+Math.abs(days)});
 if(mode==='move')return t('timeline.dragTipMove',{start:tipDate(f.plannedAt),end:tipDate(f.plannedEndAt),days:shift});
 const value=mode==='start'?f.plannedAt:mode==='end'?f.plannedEndAt:f.dueAt;
 return t(mode==='start'?'timeline.dragTipStart':mode==='end'?'timeline.dragTipEnd':'timeline.dragTipDue',{date:tipDate(value),days:shift});
}
function virtualMarkup(id:string,rows:VirtualRow[],top=0){
 virtualLists.push({id,rows});return `<div id="${id}" class="timeline-virtual-rows">${virtualRows(rows,top,700)}</div>`;
}
function virtualRows(rows:VirtualRow[],top:number,height:number){
 const r=virtualRange(rows.map(r=>r.height),top,height);
 return `<div aria-hidden="true" style="height:${r.before}px"></div>${rows.slice(r.start,r.end).map(r=>r.markup()).join('')}<div aria-hidden="true" style="height:${r.after}px"></div>`;
}
export function refreshTimelineVirtual(root:HTMLElement,reveal:string|null=null){
 for(const list of virtualLists){
  const body=root.querySelector<HTMLElement>('#'+list.id),scroll=body?.closest<HTMLElement>('.timeline-scroll,.timeline-undated-scroll');if(!body||!scroll)continue;
  if(reveal){const index=list.rows.findIndex(row=>row.taskId===reveal);if(index>=0){
   const top=body.offsetTop+list.rows.slice(0,index).reduce((sum,row)=>sum+row.height,0),bottom=top+list.rows[index].height,header=scroll.querySelector<HTMLElement>('.timeline-header')?.offsetHeight??0;
   if(top<scroll.scrollTop+header||bottom>scroll.scrollTop+scroll.clientHeight)scroll.scrollTop=Math.max(0,top-header-(scroll.clientHeight-header-list.rows[index].height)/2);
  }}
  const update=()=>{const top=Math.max(0,scroll.scrollTop-body.offsetTop),height=scroll.clientHeight;
   const r=virtualRange(list.rows.map(r=>r.height),top,height),key=`${r.start}:${r.end}`;
   if(body.dataset.window===key||body.dataset.window==='print')return;
   // Keep a keyboard-focused row mounted until focus leaves it.
   if(body.contains(document.activeElement))return;
   body.dataset.window=key;body.innerHTML=virtualRows(list.rows,top,height);
   scroll.dispatchEvent(new CustomEvent('timeline-rows'));
  };
  update();scroll.addEventListener('scroll',update,{passive:true,signal:timelineListeners!.signal});
 }
 if(printing)expandTimelineForPrint(root);
}

// Printing: every virtual row is mounted while the print dialog is open, and the grid is scaled to the page width.
const PRINT_WIDTH=1040; // A4 landscape minus 10 mm margins, in CSS px.
let printing=false;
export function expandTimelineForPrint(root:HTMLElement){
 printing=true;
 for(const list of virtualLists){const body=root.querySelector<HTMLElement>('#'+list.id);if(!body)continue;body.dataset.window='print';body.innerHTML=list.rows.map(r=>r.markup()).join('');}
 const grid=root.querySelector<HTMLElement>('.timeline-grid');if(grid){const scale=Math.min(1,PRINT_WIDTH/grid.scrollWidth);grid.style.setProperty('zoom',String(scale));}
}
export function restoreTimelineAfterPrint(root:HTMLElement){
 printing=false;
 root.querySelector<HTMLElement>('.timeline-grid')?.style.removeProperty('zoom');
 // A render while printing may have windowed the rows against the print height, so reset every list.
 for(const list of virtualLists){const body=root.querySelector<HTMLElement>('#'+list.id);if(!body)continue;delete body.dataset.window;const scroll=body.closest('.timeline-scroll,.timeline-undated-scroll');requestAnimationFrame(()=>scroll?.dispatchEvent(new Event('scroll')));}
}

export function timelineMarkup(options:{othersIn?:(projectId:string)=>boolean;keep?:ReadonlySet<string>;state:State;tasks:Item[];depth:Map<string,number>;zoom:Zoom;now:string;icals:ICalSource[];events:ICalEvent[];selected:string|null;loading:boolean;error:boolean;availableWidth?:number;hiddenCalendars?:ReadonlySet<string>;collapsedCalendars?:ReadonlySet<string>;calendarMenuOpen?:boolean;unscheduledOpen?:boolean;unscheduledGroupsOpen?:ReadonlySet<string>;collapsed?:ReadonlySet<string>;offset?:number;scope?:Parameters<typeof timelineSegment>[4];scrollTop?:number;range?:{from:string;to:string}|null;rangeOpen?:boolean;rangeCard?:string;tray?:boolean;trayOpen?:boolean;drafts?:ReadonlyMap<string,DraftTask>;draftOn?:boolean;draftStart?:string|null}){
 // Draft schedule (docs/timeline.md, 草稿排程): drafts are drawn as planned dates on a copy of the state.
 const drafts=options.drafts??new Map<string,DraftTask>(),drawn0=drafts.size?draftState(options.state,drafts):options.state;
 virtualLists=[];drawnState=drawn0;drawnNow=options.now;
 // A custom range (docs/timeline.md) fits the whole span in the width; its ticks and labels follow the zoom of that length.
 const {now,icals,events,selected}=options,state=drawn0,chosen=options.zoom,custom=options.range??null,today=now.slice(0,10),{from,to}=custom??timelineWindow(today,chosen,options.offset),count=dayDistance(from,to)+1;
 const zoom:Zoom=custom?(count<=10?'week':count<=62?'month':'quarter'):chosen;
 // Folders above the scope are already in the breadcrumb: show only the path below it (none for a project scope), so the project name fits.
 const pathPrefix=(path:Item[])=>{const scope=options.scope,shown=scope?.kind==='project'?[]:scope?.kind==='folder'?path.slice(path.findIndex(f=>f.id===scope.id)+1):path;return shown.length?`<span class="timeline-path">${esc(shown.map(name).join(' › '))} › </span>`:'';};
 const segment=timelineSegment(state,now,from,to,options.scope,true,options.keep),
  // Desktop: the undated actions sit in a column left of the chart (docs/timeline.md, 未設日期欄), which takes its width.
  trayCount=options.tray?segment.unscheduled.reduce((n,g)=>n+g.tasks.length,0):0,
  chartWidth=options.availableWidth===undefined?undefined:Math.max(150,options.availableWidth-(trayCount?(options.trayOpen?TRAY_OPEN:TRAY_CLOSED):0)),
  depth=segment.depth,w=custom?Math.max(2.7,(chartWidth??1000)/count):dayWidth(zoom,chartWidth),width=count*w,days=Array.from({length:count},(_,i)=>shiftDay(from,i));
 const x=(day:string)=>dayDistance(from,day)*w;
 // Drafts that all fall outside the window (a custom range, or after paging away): say where they are and offer to go there.
 const draftList=options.draftOn?[...drafts.values()]:[],draftAway=draftList.length&&!draftList.some(d=>d.end>=from&&d.start<=to)?draftList.map(d=>d.start).sort()[0]:'';
 // Draft mode with a scope: what other projects already planned in this window (busy days, grey lane).
 const ctx0=options.draftOn&&options.scope?draftContext(options.state,options.scope,drafts,from,to):null;
 // While focused, the grey lane only shows projects inside the focus (none for a focused project); busy numbers still count everything.
 const ctx=ctx0&&options.othersIn?{...ctx0,others:ctx0.others.filter(g=>options.othersIn!(g.id))}:ctx0,othersButton=Boolean(ctx&&(!options.othersIn||ctx.others.length));
 // Only the days a draft covers carry a number: the whole load that day (other projects, this scope, drafts); red over the limit.
 // Narrow days (quarter) show only the red ones, or the numbers run together.
 const busyShown=(b:{drafts:string[];busy:boolean})=>b.drafts.length>0&&(w>=16||b.busy);
 const draftBusy=(day:string)=>{const b=ctx?.days.get(day);if(!b||!busyShown(b))return '';
  return `<button type="button" class="timeline-draft-busy${b.busy?' over':''}" data-draft-busy="${day}" aria-expanded="false" aria-controls="timeline-busy-${day}" title="${esc(t('timeline.draft.busyTitle',{others:b.others.length,total:b.total}))}">${b.total}</button>`;};
 // Relations drawn from what the outline already holds: sequential order (arrows, dimmed blocked tasks, the next action),
 // parent tasks as a bracket over their children, and a summary bar with progress per project. Each row draws only its
 // own piece of a connector, so the virtualized list never needs a neighbouring row.
 // Actual completion day of a completed action; a bar finished late runs on to it (arrows and brackets use it too).
 const doneDay=(item:Item)=>{const v=field(item,'completedAt');return taskStatus(item)==='completed'&&typeof v==='string'?v.slice(0,10):'';};
 // Bars run planned start → planned end (else defer → due, docs/terms.md); a due-only task is a one-day bar. An earlier
 // defer day is a thin line before the bar (`lead`, included in brackets and summaries); a milestone is a diamond.
 const geom=(item:Item)=>{const d=taskDates(item,now),only=d.kind==='unscheduled'?segment.spans.get(item.id):undefined;if(only)return {d,left:x(only.from),size:(dayDistance(only.from,only.to)+1)*w,done:'',lead:0,bar:false,spanOnly:true};const done=doneDay(item),bar=d.kind==='bar'||d.kind==='due',start=d.start||d.end,left=x(start),lead=d.kind!=='milestone'&&d.deferDay&&d.deferDay<start?x(start)-x(d.deferDay):0;let displayEnd=d.end||d.start;if(bar&&d.overdue&&displayEnd<today)displayEnd=today;if(bar&&done>displayEnd)displayEnd=done;const size=bar?Math.max(w,(dayDistance(start,displayEnd)+1)*w):w;return {d,left,size,done,lead,bar,spanOnly:false};};
 // A red flag just after the bar marks its due day (open, not overdue: an overdue bar already ends in red).
 const FLAG=20,dueFlag=(item:Item)=>{const d=taskDates(item,now);return (d.kind==='bar'||d.kind==='due')&&!d.overdue&&taskStatus(item)==='active'&&!!d.dueDay;};
 const flagX=(item:Item)=>x(taskDates(item,now).dueDay)+w+3;
 // "Due 11/12 · completed 11/14 (2 days late)" for the hover text.
 const doneNote=(item:Item)=>{const d=taskDates(item,now),done=doneDay(item),target=d.dueDay;if(!done)return ''; /* early/late is measured against the due day only */const diff=target?dayDistance(target,done):0;return ' · '+t('timeline.doneOn',{date:short(done)})+(diff>0?` (${t('timeline.doneLate',{days:diff})})`:diff<0?` (${t('timeline.doneEarly',{days:-diff})})`:'');};
 const avail=taskAvailability(state,{now});
 // Critical path per project in the scope, over all its open and completed actions (not only the window's).
 const critical=!!options.scope&&criticalOn(),cp=critical?scopeCriticalPath(state,now,options.scope??null):null,crit=cp?.tasks??new Map(),finishOf=cp?.finish??new Map<string,string>(),load=cp?.load??new Map<string,number>();
 const liveChildren=(item:Item)=>(avail.children.get(`task:${item.id}`)??[]).filter(child=>!child.deleted&&taskStatus(child)==='active'&&taskDates(child,now).kind!=='unscheduled');
 const span=(item:Item,seen=new Set<string>()):{left:number;right:number}=>{const g=geom(item);let left=g.left-g.lead,right=g.left+g.size;if(seen.has(item.id))return {left,right};seen.add(item.id);for(const child of liveChildren(item)){const s=span(child,seen);left=Math.min(left,s.left);right=Math.max(right,s.right);}return {left,right};};
 const linkOut=new Map<string,number>(),linkIn=new Map<string,{from:number;to:number}>(),linkThrough=new Map<string,number[]>(),nextAction=new Set<string>(),waiting=new Set<string>();
 for(const group of segment.groups){
  if(!group.project||field(group.project,'kind')!=='sequential')continue;
  for(const item of group.tasks)if(avail.firstAvailable.has(item.id))nextAction.add(item.id);
  const top=group.tasks.map((item,i)=>({item,i})).filter(({item})=>(depth.get(item.id)??0)===0);
  // Faded: an earlier step is still open (a future defer date makes the core say unavailable, not blocked).
  top.forEach(({item,i},k)=>{const done=['completed','dropped'].includes(taskStatus(item));if(!done&&(top.slice(0,k).some(p=>!['completed','dropped'].includes(taskStatus(p.item)))||avail.availability.get(item.id)==='blocked'))waiting.add(item.id);const next=top[k+1];if(!next)return;const a=span(item),from=Math.max(0,a.right-6),to=geom(next.item).left+2;linkOut.set(item.id,from);linkIn.set(next.item.id,{from,to});for(const between of group.tasks.slice(i+1,next.i))linkThrough.set(between.id,[...(linkThrough.get(between.id)??[]),from]);});
 }
 // Collapsing: a parent action or project hides what is under it; the bracket and project line still show the span.
 // The selected action's parents stay open so a selection is never hidden.
 const parentRows=new Set<string>();for(const group of segment.groups)for(const item of group.tasks){const loc=field(item,'location') as {kind?:string;id?:string}|undefined;if(loc?.kind==='task'&&loc.id)parentRows.add(loc.id);}
 const collapsed=new Set(options.collapsed??[]),keep=new Set<string>();
 if(selected){let cursor=state.entities.task[selected];for(let i=0;cursor&&i<64;i++){const loc=field(cursor,'location') as {kind?:string;id?:string}|undefined;if(loc?.kind==='task'&&loc.id){keep.add(`task:${loc.id}`);cursor=state.entities.task[loc.id];}else{if(loc?.kind==='project'&&loc.id)keep.add(`project:${loc.id}`);break;}}}
 const isCollapsed=(key:string)=>collapsed.has(key)&&!keep.has(key);
 const fold=(key:string,label:string,depth:number)=>`<button type="button" class="timeline-fold" data-timeline-fold="${esc(key)}" aria-expanded="${!isCollapsed(key)}" aria-label="${esc(t(isCollapsed(key)?'timeline.expand':'timeline.collapse',{name:label}))}" style="--level:${depth}">${icon(isCollapsed(key)?'chevron-right':'chevron-down',14)}</button>`;
 // shown: rows on screen; owner: the collapsed row a hidden action is folded into (task id or group:<id>).
 const shown=new Map<string,Item[]>(),owner=new Map<string,string>();
 for(const group of segment.groups){const list:Item[]=[];if(isCollapsed(`project:${group.id}`)){for(const item of group.tasks)owner.set(item.id,`group:${group.id}`);}else{let hideBelow=Infinity,folder='';for(const item of group.tasks){const level=depth.get(item.id)??0;if(level>hideBelow){owner.set(item.id,folder);continue;}hideBelow=parentRows.has(item.id)&&isCollapsed(`task:${item.id}`)?level:Infinity;folder=item.id;list.push(item);}}shown.set(group.id,list);}
 // Design principle 3 (problems are never hidden): a collapsed row counts the broken links folded into it,
 // and a visible action with a broken link gets a red mark by its name.
 const hiddenConflicts=new Map<string,number>(),conflictRows=new Set<string>();
 for(const group of segment.groups)for(const item of group.tasks)for(const check of taskDependencyChecks(state,item)){if(check.state!=='violated')continue;
  const at=owner.get(item.id)??owner.get(check.taskId);if(at)hiddenConflicts.set(at,(hiddenConflicts.get(at)??0)+1);else conflictRows.add(item.id);}
 const conflictChip=(key:string)=>{const n=hiddenConflicts.get(key);return n?`<span class="timeline-conflicts" title="${esc(t('timeline.conflictsAria',{count:n}))}" aria-label="${esc(t('timeline.conflictsAria',{count:n}))}">${esc(t('timeline.conflicts',{count:n}))}</span>`:'';};
 // Dependencies (dependsOn): an elbow from the predecessor's end (or start for SS/SF) to the successor's start (or end for
 // FF/SF), drawn as pieces on each row it crosses like the sequential arrows. Red when the order is broken.
 const depPieces=new Map<string,string[]>(),depNote=new Map<string,string>(),order=segment.groups.flatMap(g=>[`group:${g.id}`,...shown.get(g.id)!.map(i=>i.id)]),rowOf=new Map(order.map((id,i)=>[id,i]));
 const piece=(id:string,html:string)=>{const list=depPieces.get(id)??[];list.push(html);depPieces.set(id,list);};
 // verticals: the vertical legs drawn so far (rows lo–hi), so a new line keeps 8px clear of them. entering: this
 // successor's lines, drawn after all of them are routed so a long run can join another line's last leg (one arrow).
 const verticals:{x:number;lo:number;hi:number}[]=[];
 // Several finish-to-start lines into one task (docs/timeline.md 相依線匯流, 2026-11-23): each leaves its bar's end, runs
 // along the gap above (below) its own row to one shared vertical just before the successor's start, and the trunk
 // brings them in with a single arrow. One line keeps the routing above; a predecessor that ends too close to the
 // successor's start keeps its own line.
 const ROW=44,rowObstaclesOf=(k:string):[number,number][]=>{const t=state.entities.task[k];if(!t)return [];const g=geom(t);
  if(g.d.kind==='unscheduled'&&!g.spanOnly)return [];const list:[number,number][]=[[g.left,g.left+(g.bar||g.spanOnly?g.size:w)]];if(dueFlag(t))list.push([flagX(t),flagX(t)+FLAG]);return list;};
 const depBus=(id:string,j:number,item:Item)=>{const b=geom(item);if(!b.bar)return null;
  const members=taskDependencyChecks(state,item).filter(c=>c.type==='FS'&&c.state!=='inactive'&&c.state!=='undated'&&rowOf.has(c.taskId)&&rowOf.get(c.taskId)!==j&&!!state.entities.task[c.taskId]&&geom(state.entities.task[c.taskId]).bar)
   .map(c=>{const g=geom(state.entities.task[c.taskId]);return {c,i:rowOf.get(c.taskId)!,left:g.left+2,right:g.left+g.size-2};});
  if(members.length<2)return null;
  const entryX=b.left+2,lo=Math.min(j,...members.map(m=>m.i)),hi=Math.max(j,...members.map(m=>m.i)),rows=order.slice(lo,hi+1).filter(k=>k!==id);
  const obstacles=new Map(rows.map(k=>[k,rowObstaclesOf(k).filter(([l])=>!members.some(m=>m.c.taskId===k)||l>geom(state.entities.task[k]).left+1)]));
  const maxRight=Math.max(...members.map(m=>m.right)),route=depColumn({finish:true,barLeft:maxRight,barRight:maxRight,entry:entryX,preferred:entryX-14,obstacles:[...obstacles.values()].flat(),pad:4,entryGap:14,stub:10,maxBack:0,minX:2,narrow:60,clear:16,
   taken:verticals.filter(v=>v.lo<hi&&v.hi>lo).map(v=>v.x)});
  const trunk=route.x,kept=members.filter(m=>m.right+20<=trunk);if(kept.length<2)return null;
  return {ids:new Set(kept.map(m=>m.c.taskId)),draw:()=>{
   const up=kept.filter(m=>m.i>j),down=kept.filter(m=>m.i<j),top=down.length?Math.min(...down.map(m=>m.i)):j,bottom=up.length?Math.max(...up.map(m=>m.i)):j;
   verticals.push({x:trunk,lo:top,hi:bottom});
   const live=selected===id||kept.some(m=>selected===m.c.taskId),shared=live?'':' soft',ends=new Set([top,bottom]);
   for(const m of kept){const goesUp=m.i>j,bad=m.c.state==='violated'?' dep-broken':'',cls=bad+(!bad&&selected!==id&&selected!==m.c.taskId?' soft':''),stub=Math.max(m.left,m.right-10),lane=goesUp?6:ROW-6,edge=goesUp?12:32;
    const pred=state.entities.task[m.c.taskId],tip=`${name(pred)} → ${name(item)} · ${t('dependency.type.FS')}${m.c.lagDays?' '+t('timeline.depLag',{days:m.c.lagDays>0?`+${m.c.lagDays}`:String(m.c.lagDays)}):''}`;
    // Straight up (down) from under the bar's end into the gap, so it clears the due flag, the link dot and the float
    // label after the bar; along the gap to the trunk; the row at the trunk's far end also carries its last bit.
    piece(m.c.taskId,`<i class="timeline-link dep bus${cls}" style="left:${stub}px;width:0;top:${goesUp?lane:edge}px;height:${Math.abs(edge-lane)}px;border-width:0 0 0 2px" aria-hidden="true"></i>`
     +`<i class="timeline-link dep bus${cls}" style="left:${stub}px;width:${trunk+2-stub}px;top:${goesUp?lane-2:lane}px;height:0;border-width:2px 0 0 0" title="${esc(tip)}"></i>`
     +(ends.has(m.i)?`<i class="timeline-link dep bus${shared}" style="left:${trunk}px;width:0;top:${goesUp?0:lane}px;height:${goesUp?lane:ROW-lane}px;border-width:0 0 0 2px" aria-hidden="true"></i>`:'')
     +`<button type="button" class="timeline-dep-hit lane${goesUp?'':' up'}" style="left:${stub+2}px;width:${Math.max(12,trunk-stub-6)}px" data-dep-succ="${esc(id)}" data-dep-pred="${esc(m.c.taskId)}" data-dep-type="FS" data-dep-lag="${m.c.lagDays}" data-dep-label="${esc(`${name(pred)} → ${name(item)}`)}" aria-label="${esc(t('timeline.depEdit',{link:tip}))}" title="${esc(tip)}"></button>`
     +(m.c.lagDays?`<span class="timeline-dep-lag" style="left:${stub+4}px" aria-hidden="true">${esc(t('timeline.depLag',{days:m.c.lagDays>0?`+${m.c.lagDays}`:String(m.c.lagDays)}))}</span>`:''));}
   // The trunk through every row between its ends (other members' rows too), broken where it would cross a bar.
   for(const k of order.slice(top,bottom+1)){const r=rowOf.get(k)!;if(r===j||ends.has(r))continue;const cut=route.cross&&(obstacles.get(k)??[]).some(([l,r])=>trunk>=l-4&&trunk<=r+4);
    piece(k,cut?`<i class="timeline-link dep through cut-top${shared}" style="left:${trunk}px" aria-hidden="true"></i><i class="timeline-link dep through cut-bottom${shared}" style="left:${trunk}px" aria-hidden="true"></i>`
     :`<i class="timeline-link dep through${shared}" style="left:${trunk}px" aria-hidden="true"></i>`);}
   // One arrow into the successor's start, from above and/or below.
   const into=(dir:string)=>`<i class="timeline-link dep hook-in direct ${dir} bus-in${shared}" style="left:${trunk}px;width:${entryX-4-trunk}px" aria-hidden="true"></i>`;
   piece(id,(down.length?into('down'):'')+(up.length?into('up'):''));}};};
 order.forEach((id,j)=>{const item=state.entities.task[id];if(!item)return;const entering:{dir:string;gap:boolean;lineX:number;dropX:number;draw:(join?:number)=>void}[]=[];
 const bus=depBus(id,j,item);
 for(const check of taskDependencyChecks(state,item)){
  if(check.state==='inactive'||check.state==='undated')continue;const i=rowOf.get(check.taskId);if(i===undefined||i===j)continue;
  // Bars connect at their ends; a diamond or dot (one day) at its centre, stopping beside it; same column goes straight down.
  const pred=state.entities.task[check.taskId],a=geom(pred),b=geom(item),fromX=a.bar?(check.type[0]==='F'?Math.max(0,a.left+a.size-6):a.left+2):a.left+w/2;
  let toX=b.bar?(check.type[1]==='S'?b.left+2:Math.max(b.left+2,b.left+b.size-2)):b.left+w/2;const straight=Math.abs(toX-fromX)<8;
  if(straight)toX=fromX;else if(!b.bar)toX+=toX>fromX?-7:7;
  const bad=check.state==='violated'?' dep-broken':'',up=i>j?' up':'',rev=straight?' down':toX<fromX?' rev':'',tip=`${name(pred)} → ${name(item)} · ${t(`dependency.type.${check.type}`)}${check.lagDays?' '+t('timeline.depLag',{days:check.lagDays>0?`+${check.lagDays}`:String(check.lagDays)}):''}`;
  // Lines sit at 45% until their predecessor or successor is selected; broken ones stay full red (docs/timeline.md).
  const cls=bad+(!bad&&selected!==id&&selected!==check.taskId?' soft':'');
  // Bar to bar, into the successor's start (docs/timeline.md): never a line straight down through a bar's end.
  // L: it drops from under the predecessor (near its finish, or near its start for SS/SF, and at least 24px before the
  // successor, so the click target on that leg stays clear of the successor's start dot), turns once and comes into the
  // successor's start with the arrow. S: when the successor starts before there is room under the predecessor, it leaves
  // the bar's side, runs along the gap between the rows and comes in from the left (MS Project style). Rounded corners.
  const barLeft=a.left+2,barRight=a.left+a.size-2,entryX=b.left+2,dir=up?'up':'down';
  if(bus?.ids.has(check.taskId)){/* drawn once below as a shared trunk */}
  else if(a.bar&&b.bar&&check.type[1]==='S'){
   const finish=check.type[0]==='F',plainDropX=Math.min(finish?barRight-10:barLeft+6,entryX-24),plainDrop=plainDropX>=barLeft+4;
   const edgeX=finish?barRight:barLeft,stubX=finish?edgeX+10:edgeX-10,side=stubX>edgeX?'right':'left';
   // The vertical leg keeps off the bars, due flags and points of the rows in between, each its own obstacle, so the
   // gap between a bar and its flag can carry the line (core depColumn, the iPhone uses the same rule).
   const between=order.slice(Math.min(i,j)+1,Math.max(i,j)),rowObstacles=new Map(between.map(k=>{const t=state.entities.task[k];if(!t)return [k,[]];const g=geom(t);
    if(g.d.kind==='unscheduled'&&!g.spanOnly)return [k,[]];const list:[number,number][]=[[g.left,g.left+(g.bar||g.spanOnly?g.size:w)]];if(dueFlag(t))list.push([flagX(t),flagX(t)+FLAG]);return [k,list];}));
   const obstacles=[...rowObstacles.values()].flat();if(finish&&dueFlag(pred))obstacles.push([flagX(pred),flagX(pred)+FLAG]);
   const route=depColumn({finish,barLeft,barRight,entry:entryX,preferred:plainDrop?plainDropX:side==='right'?stubX-2:stubX,obstacles,pad:4,entryGap:24,stub:10,maxBack:24,minX:2,narrow:60,clear:16,
    taken:verticals.filter(v=>v.lo<Math.max(i,j)&&v.hi>Math.min(i,j)).map(v=>v.x)});
   const lineX=route.x;verticals.push({x:lineX,lo:Math.min(i,j),hi:Math.max(i,j)});
   const drop=route.moved||plainDrop,under=route.moved&&lineX>=barLeft+4&&lineX<=barRight;
   // A long run into the successor goes along the gap above (below) its row, not along the row's middle; it turns
   // down 12px before the start. Next-row L shapes keep their short corner; a line out of a bar's side (no room under
   // it) always takes the gap when the successor starts further right.
   const laneEnd=entryX-12,gapLane=drop?Math.abs(i-j)>1&&laneEnd-lineX>96:laneEnd>lineX+4;
   // FS whose column is left of its own (short) bar: out of the finish end, back along the gap under (above) the bar,
   // then down (up); from the start end it would read as SS.
   const back=route.moved&&lineX<barLeft&&finish,gapTop=up?6:21,gapH=up?15:17;
   piece(check.taskId,back?`<i class="timeline-link dep${cls}" style="left:${edgeX}px;width:${stubX-edgeX}px;top:${gapTop}px;height:${gapH}px;border-width:${up?'0 2px 2px 0':'2px 2px 0 0'};border-radius:0 6px 6px 0" aria-hidden="true"></i><i class="timeline-link dep${cls}" style="left:${lineX}px;width:${stubX-lineX}px;top:${up?0:38}px;height:6px;border-width:${up?'0 0 2px 2px':'2px 0 0 2px'};border-radius:${up?'0 0 0 6px':'6px 0 0 0'}" aria-hidden="true"></i>`
    // Its own due flag, or its grey past-the-plan dashes, sit where the line would leave the finish end: down from under
    // the bar, along the gap instead.
    :route.moved&&!under&&finish&&lineX>edgeX&&plainDrop&&(dueFlag(pred)&&flagX(pred)<lineX||!!a.d.behind)?`<i class="timeline-link dep${cls}" style="left:${plainDropX}px;width:${lineX-plainDropX}px;top:${up?5:32}px;height:7px;border-width:${up?'2px 0 0 2px':'0 0 2px 2px'};border-radius:${up?'6px 0 0 0':'0 0 0 6px'}" aria-hidden="true"></i><i class="timeline-link dep${cls}" style="left:${lineX}px;top:${up?0:37}px;height:7px;border-width:0 0 0 2px" aria-hidden="true"></i>`
    :route.moved&&!under?`<i class="timeline-link dep hook-out ${dir} ${lineX>edgeX?'right':'left'}${cls}" style="left:${Math.min(edgeX,lineX)}px;width:${lineX>edgeX?lineX+2-edgeX:edgeX-lineX}px" aria-hidden="true"></i>`
    :drop?`<i class="timeline-link dep drop-out ${dir}${cls}" style="left:${lineX}px" aria-hidden="true"></i>`
    :`<i class="timeline-link dep hook-out ${dir} ${side}${cls}" style="left:${Math.min(edgeX,stubX)}px;width:${Math.abs(stubX-edgeX)}px" aria-hidden="true"></i>`);
   // No free column: straight through, broken where it crosses a bar (docs/timeline.md, fallback B).
   for(const k of between){const cut=route.cross&&(rowObstacles.get(k)??[]).some(([l,r])=>lineX>=l-4&&lineX<=r+4);
    piece(k,cut?`<i class="timeline-link dep through cut-top${cls}" style="left:${lineX}px" aria-hidden="true"></i><i class="timeline-link dep through cut-bottom${cls}" style="left:${lineX}px" aria-hidden="true"></i>`
     :`<i class="timeline-link dep through${cls}" style="left:${lineX}px" aria-hidden="true"></i>`);}
   // The click target sits on the last leg; for the gap run on the run itself, clear of the successor's start dot.
   // join: another line into the same task comes straight down at join; this run ends there instead of turning on its
   // own, so the two share the last leg and one arrow (2026-11-12, two arrows made a small box at the entry).
   // join at or left of this line's own column: the other line already runs along the row's middle, so this one just
   // comes straight down onto it (an L) instead of running a second, parallel line along the gap.
   const draw=(join?:number)=>{const own=gapLane&&join!==undefined&&join<=lineX+8,lane=gapLane&&!own,end=join??laneEnd;
   const sLane=Math.min(laneEnd,lineX-12),hitLeft=lane?lineX+4:drop||own?lineX-6:sLane-2,hitWidth=lane?Math.max(12,end-lineX-16):drop||own?12:14;
   const hit=`<button type="button" class="timeline-dep-hit${up}${lane?' lane':''}" style="left:${hitLeft}px;width:${hitWidth}px" data-dep-succ="${esc(id)}" data-dep-pred="${esc(check.taskId)}" data-dep-type="${check.type}" data-dep-lag="${check.lagDays}" data-dep-label="${esc(`${name(pred)} → ${name(item)}`)}" aria-label="${esc(t('timeline.depEdit',{link:tip}))}" title="${esc(tip)}"></button>`;
   const lines=lane&&join!==undefined?`<i class="timeline-link dep hook-lane ${dir} left joined${cls}" style="left:${lineX}px;width:${join+2-lineX}px" title="${esc(tip)}"></i>`
    :lane?`<i class="timeline-link dep hook-lane ${dir} left${cls}" style="left:${lineX}px;width:${laneEnd+2-lineX}px" aria-hidden="true"></i><i class="timeline-link dep hook-in direct gap ${dir}${cls}" style="left:${laneEnd}px;width:${entryX-4-laneEnd}px" title="${esc(tip)}"></i>`
    :drop||own?`<i class="timeline-link dep hook-in direct ${dir}${cls}" style="left:${lineX}px;width:${entryX-4-lineX}px" title="${esc(tip)}"></i>`
    :`<i class="timeline-link dep hook-lane ${dir} right${cls}" style="left:${sLane}px;width:${lineX+2-sLane}px" aria-hidden="true"></i><i class="timeline-link dep hook-in ${dir}${cls}" style="left:${sLane}px;width:${entryX-4-sLane}px" title="${esc(tip)}"></i>`;
   piece(id,lines+hit+(check.lagDays?`<span class="timeline-dep-lag" style="left:${drop&&!lane?lineX+4:entryX+4}px" aria-hidden="true">${esc(t('timeline.depLag',{days:check.lagDays>0?`+${check.lagDays}`:String(check.lagDays)}))}</span>`:''));};
   entering.push({dir,gap:gapLane,lineX,dropX:drop&&!gapLane?lineX:NaN,draw});
  }else{
  piece(check.taskId,`<i class="timeline-link dep out${up}${cls}" style="left:${fromX}px" aria-hidden="true"></i>`);
  for(const k of order.slice(Math.min(i,j)+1,Math.max(i,j)))piece(k,`<i class="timeline-link dep through${cls}" style="left:${fromX}px" aria-hidden="true"></i>`);
  // A click target over the arrow's last leg opens a small editor (lag days, remove).
  const hitLeft=straight?fromX-8:Math.min(fromX,toX),hitWidth=straight?16:Math.max(12,Math.abs(toX-fromX));
  const hit=`<button type="button" class="timeline-dep-hit${straight?' down':''}${up?' up':''}" style="left:${hitLeft}px;width:${hitWidth}px" data-dep-succ="${esc(id)}" data-dep-pred="${esc(check.taskId)}" data-dep-type="${check.type}" data-dep-lag="${check.lagDays}" data-dep-label="${esc(`${name(pred)} → ${name(item)}`)}" aria-label="${esc(t('timeline.depEdit',{link:tip}))}" title="${esc(tip)}"></button>`;
  piece(id,`<i class="timeline-link dep in${up}${rev}${cls}" style="left:${Math.min(fromX,toX)}px;width:${Math.max(2,Math.abs(toX-fromX))}px" title="${esc(tip)}"></i>`+hit+(check.lagDays?`<span class="timeline-dep-lag" style="left:${Math.min(fromX,toX)+4}px" aria-hidden="true">${esc(t('timeline.depLag',{days:check.lagDays>0?`+${check.lagDays}`:String(check.lagDays)}))}</span>`:''));
  }
  // The warning sits after the bar, or before it when it would run past the period's end.
  if(bad&&!depNote.has(id)){const text=t('timeline.depLate',{name:name(pred),date:short(check.required!)}),est=[...text].length*10+8,after=Math.max(b.left+b.size,dueFlag(item)?flagX(item)+FLAG-4:0)+4;
   depNote.set(id,`<span class="timeline-dep-note" style="left:${after+est<=width||b.left<est?after:b.left-4-est}px" title="${esc(text)}">${esc(text)}</span>`);}
 }
 for(const e of entering){const others=e.gap?entering.filter(o=>o!==e&&o.dir===e.dir&&Number.isFinite(o.dropX)).map(o=>o.dropX):[];
  e.draw(!others.length?undefined:Math.min(...others)<=e.lineX+8?e.lineX:Math.max(...others));}
 bus?.draw();
 });
 const progress=new Map<string,{done:number;total:number}>(),chainMemo=new Map();
 for(const task of Object.values(state.entities.task)){if(task.deleted)continue;const status=taskStatus(task);if(status==='dropped')continue;const root=taskContainerChain(state,task.id,chainMemo).root;if(root?.kind!=='project'||!root.id)continue;const p=progress.get(root.id)??{done:0,total:0};p.total++;if(status==='completed')p.done++;progress.set(root.id,p);}
 const months:{month:string;count:number}[]=[];for(const day of days){const month=day.slice(0,7);if(months.at(-1)?.month===month)months.at(-1)!.count++;else months.push({month,count:1});}
 const weekends=days.map((day,i)=>[0,6].includes(new Date(`${day}T12:00`).getDay())?`<i class="timeline-weekend" style="left:${i*w}px;width:${w}px"></i>`:'').join('');
 const background=weekends+(today>=from&&today<=to?`<i class="timeline-today" style="left:${x(today)+w/2}px" aria-label="${t('timeline.today')}"></i>`:'');
 const row=(label:string,content:string,cls='',attrs='')=>`<div class="timeline-row ${cls}" ${attrs}><div class="timeline-label">${label}</div><div class="timeline-track">${cls==='timeline-unscheduled'?'':background}${content}</div></div>`;
 const open=(item:Item,content:string,cls='',style='',extra='')=>`<button type="button" class="${cls}" data-row-edit="${esc(item.id)}"${extra} title="${esc(name(item)+' · '+taskDates(item,now).title+doneNote(item))}" aria-label="${esc(name(item))}" ${style?`style="${style}"`:''}>${content}</button>`;
 const taskRow=(item:Item)=>{
  const {d,left,size,done,lead,bar,spanOnly}=geom(item),status=taskStatus(item),active=status==='active',waits=active&&isWaitingTask(state,item);
  const draft=drafts.get(item.id);
  // Planned vs actual: a dark tick on the completion day; finished late = red hatching past the due day,
  // finished early = the rest of the bar faded. One-day points get a tick and a dotted line to it instead.
  let actual='',actualPoint='';
  if(done&&bar){const end=d.dueDay||d.end||d.start,tick=Math.min(size-6,Math.max(1,x(done)+w-left-6)); // end of the completion day (the bar is drawn 4px narrower)
   if(done>end)actual+=`<i class="timeline-late-segment" style="left:${x(end)+w-left}px;width:${Math.max(2,size-(x(end)+w-left))}px"></i>`;
   else if(done<end)actual+=`<i class="timeline-unused-segment" style="left:${x(done)+w-left}px;width:${Math.max(2,size-(x(done)+w-left))}px"></i>`;
   actual+=`<i class="timeline-done-line" style="left:${tick}px" aria-hidden="true"></i>`;}
  else if(done&&done!==(d.end||d.start)){const from=left+w/2,to=x(done)+w/2;actualPoint=`<i class="timeline-done-link${to>from?' late':''}" style="left:${Math.min(from,to)}px;width:${Math.abs(to-from)}px" aria-hidden="true"></i><i class="timeline-done-point" style="left:${to-1}px" aria-hidden="true"></i>`;}
  // The bar starts on the planned day (or the defer day); a planned day before the defer day or after the due day
  // still gets the white notch.
  const plannedX=d.plannedDay?x(d.plannedDay)-left:NaN;
  const planned=Number.isFinite(plannedX)&&plannedX>0&&plannedX<size&&!lead?`<i class="timeline-plan-line" style="left:${Math.max(0,plannedX-2)}px" aria-label="${t('timeline.planLine')}"></i>`:'';
  const behindDays=d.behind?dayDistance(d.end,today):0,behindLine=d.behind?`<i class="timeline-behind-line" style="left:${left+size-2}px;width:${Math.max(4,x(today)+w/2-(left+size-2))}px" title="${esc(t('timeline.behind',{days:behindDays}))}" aria-label="${esc(t('timeline.behind',{days:behindDays}))}"></i>`:'';
  const deferLine=lead?`<i class="timeline-defer-line" style="left:${left-lead+w/2}px;width:${lead-w/2+2}px" title="${esc(t('timeline.deferLine',{date:short(d.deferDay)}))}" aria-hidden="true"></i>`:'';
  const flag=dueFlag(item)?`<span class="timeline-due-flag" data-drag-task="${esc(item.id)}" data-drag-mode="due" style="left:${flagX(item)}px" title="${esc(t('timeline.dueFlag',{date:short(d.dueDay)})+' · '+t('timeline.dragFlag'))}" aria-hidden="true">${icon('calendar-clock',14)}</span>`:'';
  // Drag from the dot at the end of an action onto another action: that one then waits for this one (desktop).
  // Completed actions have the dots too (the order is still worth recording); dropped ones do not.
  const handle=status!=='dropped'?`<span class="timeline-link-handle" data-link-from="${esc(item.id)}" style="left:${bar?Math.max(left+size+2,dueFlag(item)?flagX(item)+18:0):left+w/2+6}px" title="${esc(t('timeline.linkDrag'))}" aria-hidden="true"></span>`:'';
  // The dot before the bar: drag it onto another action and that one waits for this one to start (SS). Left out when
  // the bar starts at the edge of the window, where there is no room for it.
  const startHandle=status!=='dropped'&&bar&&left-(lead||0)>=16?`<span class="timeline-link-handle start" data-link-from="${esc(item.id)}" data-link-type="SS" style="left:${left-(lead||0)-15}px" title="${esc(t('timeline.linkDragStart'))}" aria-hidden="true"></span>`:'';
  const overdueStart=d.overdue?Math.max(0,x(d.dueDay)-left):size;
  const overdue=d.overdue?`<i class="timeline-overdue-segment" style="left:${overdueStart}px;width:${Math.max(w,size-overdueStart)}px"></i>`:'';
  const doneMark=status==='completed'||status==='dropped'?`<span class="timeline-done-mark" aria-label="${t(status==='completed'?'timeline.done':'timeline.dropped')}">${icon(status==='completed'?'check':'x',12)}</span>`:'';
  const shape=actualPoint+(bar?open(item,doneMark+actual+overdue+planned,'timeline-bar'+(draft?' draft':d.planned?' planned':'')+(d.overdue?' overdue':''),`left:${left+2}px;width:${Math.max(2,size-4)}px`,` data-drag-task="${esc(item.id)}" data-drag-mode="move"${draft?' data-draft="1"':''}`)+(size>=18&&!draft?`<span class="timeline-resize start" data-drag-task="${esc(item.id)}" data-drag-mode="start" style="left:${left}px" title="${esc(t('timeline.dragStart'))}" aria-hidden="true"></span><span class="timeline-resize end" data-drag-task="${esc(item.id)}" data-drag-mode="end" style="left:${left+size-7}px" title="${esc(t('timeline.dragEnd'))}" aria-hidden="true"></span>`:'')+(draft&&item.fields.milestone?.value!==true?`<span class="timeline-resize end draft-days" data-drag-task="${esc(item.id)}" data-drag-mode="days" data-draft-start="${draft.start}" data-draft-days="${draft.noDuration?0:draft.days}" style="left:${left+size-7}px" title="${esc(t('timeline.draft.dragDaysTitle'))}" aria-hidden="true"></span>`:'')+`<span class="timeline-range-edge before" data-range-start="${left}" data-range-end="${left+size}" hidden aria-hidden="true">‹</span><span class="timeline-range-edge after" data-range-start="${left}" data-range-end="${left+size}" hidden aria-hidden="true">›</span>`:open(item,doneMark,'timeline-marker'+(d.kind==='start'?' start':' due milestone')+(d.overdue?' overdue':''),`left:${left}px;width:${w}px`));
  const parent=liveChildren(item).length>0||spanOnly,bracket=parent?span(item):null;
  // A parent with no dates of its own: its span is only the bracket, so say so and draw the bracket dashed.
  const undated=parent&&!!bracket&&status==='active'&&!hasOwnDates(item);
  const out=linkOut.get(item.id),into=linkIn.get(item.id);
  let links=(linkThrough.get(item.id)??[]).map(px=>`<i class="timeline-link through" style="left:${px}px" aria-hidden="true"></i>`).join('');
  links+=(depPieces.get(item.id)??[]).join('')+(depNote.get(item.id)??'');
  if(out!==undefined)links+=`<i class="timeline-link out" style="left:${out}px" aria-hidden="true"></i>`;
  if(into)links+=into.to<into.from+4?`<i class="timeline-link in broken" style="left:${into.to}px;width:${Math.max(2,into.from-into.to)}px" title="${esc(t('timeline.linkBroken'))}"></i>`:`<i class="timeline-link in" style="left:${into.from}px;width:${into.to-into.from}px" aria-hidden="true"></i>`;
  // A parent keeps its own bar (planned line, overdue) with the bracket over its children above it.
  const drawn=(bracket?`<i class="timeline-bracket${undated?' undated':''}" style="left:${bracket.left+2}px;width:${Math.max(4,bracket.right-bracket.left-4)}px" aria-hidden="true"></i>`:'')+(spanOnly?'':deferLine+behindLine+shape+flag+handle+startHandle);
  const cue=spanOnly?'':`<button type="button" hidden class="timeline-offscreen" data-row-edit="${esc(item.id)}" data-timeline-edge data-edge-start="${left}" data-edge-end="${left+size}" data-edge-before="${esc(short(d.start||d.end))}" data-edge-after="${esc(short(d.end||d.start))}" title="${esc(name(item)+' · '+d.title)}" aria-label="${esc(name(item))}"></button>`;
  // Critical path: a red ring on the bar; after it "N days to spare" with a dotted line to the latest finish, or
  // "N days late" in red. Left out when a dependency warning already sits there.
  const c=crit.get(item.id),floatNote=c&&!c.done&&!spanOnly&&!depNote.has(item.id)?(()=>{const after=Math.max(left+size,dueFlag(item)?flagX(item)+FLAG-4:0)+4;
   if(c.float===null)return '';
   if(c.float!<0)return `<span class="timeline-float late" style="left:${after}px">${esc(t('timeline.criticalLate',{days:-c.float!}))}</span>`;
   // In front of the bar when there is room: the late plan usually runs past the window's right edge.
   if(c.planLate)return `<span class="timeline-float late plan" style="${left>=220?`left:${left-6}px;transform:translateX(-100%)`:`left:${after}px`}">${esc(t('timeline.criticalPlanLate',{days:c.planLate,date:short(c.lf!)}))}</span>`;
   if(c.float===0)return '';const end=Math.min(width,x(c.lf!)+w);return (end>left+size?`<i class="timeline-slack" style="left:${left+size}px;width:${end-left-size}px" aria-hidden="true"></i>`:'')+`<span class="timeline-float" style="left:${after}px">${esc(t('timeline.criticalFloat',{days:c.float!}))}</span>`;})():'';
  // Schedule checks (docs/timeline.md 要徑 第 3 批): only with the critical path on.
  const check=(on:boolean|undefined,key:string)=>on?`<span class="timeline-undated-chip timeline-check" data-check="${key}" title="${esc(t(`timeline.${key}Title`,{days:44}))}">${t(`timeline.${key}`)}</span>`:'';
  const checks=c&&!c.done&&!c.summary?check(c.openStart,'noPredecessor')+check(c.openEnd,'noSuccessor')+check(c.highFloat,'highFloat'):'';
  const noDuration=c?.noDuration&&!c.done?`<span class="timeline-undated-chip" title="${esc(t('timeline.noDurationTitle'))}">${t('timeline.noDuration')}</span>`:'';
  const next=nextAction.has(item.id)?`<span class="timeline-next">${t('timeline.nextAction')}</span>`:'';
  const level=depth.get(item.id)??0,hasKids=parentRows.has(item.id),conflict=conflictRows.has(item.id)?`<i class="timeline-conflict-dot" aria-label="${esc(t('timeline.conflictsAria',{count:1}))}"></i>`:'';
  const nextTrack=next?`<span class="timeline-next timeline-next-track" style="left:${left+4}px" aria-hidden="true">${t('timeline.nextAction')}</span>`:'';
  return row((hasKids?fold(`task:${item.id}`,name(item),level):'')+open(item,`${conflict}<span class="timeline-name-text">${esc(name(item))}</span>${next}${waits?`<span class="timeline-waiting-chip">${t('timeline.waiting')}</span>`:''}${undated?`<span class="timeline-undated-chip" title="${esc(t('timeline.undatedTitle'))}">${t('timeline.undated')}</span>`:''}${noDuration}${checks}${draft?`<span class="timeline-draft-chip" title="${esc(t('timeline.draft.daysTitle'))}">${draft.noDuration?t('timeline.draft.noDays'):t('timeline.draft.days',{n:draft.days})}</span>${draft.lateDays?`<span class="timeline-draft-chip late">${t('timeline.draft.late',{n:draft.lateDays})}</span>`:''}`:''}${conflictChip(item.id)}`,'timeline-name',`--level:${level}`),links+drawn+floatNote+cue+nextTrack,'timeline-task'+(c?.critical&&!c.summary?' critical':'')+(selected===item.id?' selected':'')+(waiting.has(item.id)?' blocked':'')+(waits?' waiting':'')+(taskStatus(item)==='completed'?' done':taskStatus(item)==='dropped'?' dropped':''),`data-timeline-task="${esc(item.id)}"`);
 };
 const availableCalendars=icals.filter(c=>c.enabled);
 const virtual:VirtualRow[]=[];for(const c of availableCalendars.filter(c=>!options.hiddenCalendars?.has(c.id))){
  const collapsed=options.collapsedCalendars?.has(c.id),layout=layoutIcalEvents(events.filter(e=>e.calendarId===c.id),from,to,zoom,w,measureEventText);
  const bars=layout.bars.map(({event:e,left,width,lane,span,inside},index)=>collapsed?`<i class="timeline-event-tick" style="left:${left}px"></i>`:`<button type="button" class="timeline-event" data-timeline-event="${esc(c.id)}:${index}" data-event-title="${esc(e.title)}" data-event-start="${esc(e.start)}" data-event-end="${esc(e.end)}" data-event-all-day="${e.allDay}" data-event-ical="${esc(c.name)}" data-event-color="${esc(c.color)}" title="${esc(e.title+' · '+e.start+' → '+e.end)}" style="left:${left}px;width:${width}px;top:${6+lane*28}px;--event-span:${span}px"><i class="timeline-event-span" aria-hidden="true"></i><span class="timeline-event-label${inside?'':' outside'}">${!e.allDay&&(zoom==='day'||zoom==='week')?`<span class="timeline-event-time">${esc(e.start.slice(11,16))}</span>`:''}${esc(e.title)}</span></button>`).join('');
  virtual.push({height:collapsed?36:layout.height,markup:()=>row(`<button type="button" class="timeline-ical-toggle" data-timeline-collapse="${esc(c.id)}" aria-expanded="${!collapsed}"><span aria-hidden="true">${collapsed?'▸':'▾'}</span><i class="ical-dot" style="--ical-color:${esc(c.color)}"></i><span>${esc(c.name)}</span>${collapsed?`<small>${layout.bars.length}</small>`:''}</button>`,bars,'timeline-ical',`data-timeline-ical="${esc(c.id)}" style="--ical-color:${esc(c.color)};--row-height:${collapsed?36:layout.height}px"`)});
 }
 const calendarMenu=`<div class="timeline-ical-controls"><button type="button" id="timeline-icals" aria-label="${t('timeline.calendars')}" aria-expanded="${Boolean(options.calendarMenuOpen)}" aria-controls="timeline-ical-menu">${icon('calendar',16)}<span class="timeline-ical-menu-text">${t('timeline.calendarCount',{shown:availableCalendars.filter(c=>!options.hiddenCalendars?.has(c.id)).length,total:availableCalendars.length})} ▾</span></button>${options.calendarMenuOpen?`<section id="timeline-ical-menu" aria-label="${t('timeline.calendars')}"><p>${t('timeline.showCalendars')}</p>${availableCalendars.map(c=>`<label><input type="checkbox" data-timeline-visible="${esc(c.id)}" ${options.hiddenCalendars?.has(c.id)?'':'checked'}><i class="ical-dot" style="--ical-color:${esc(c.color)}"></i>${esc(c.name)}</label>`).join('')}<button type="button" data-timeline-collapse-all="true">${t('timeline.collapseAll')}</button><button type="button" data-timeline-collapse-all="false">${t('timeline.expandAll')}</button></section>`:''}</div>`;
 if(ctx&&othersOn()&&ctx.others.length){
  virtual.push({height:TIMELINE_ROW,markup:()=>row(`<strong>${esc(t('timeline.draft.othersLane',{n:ctx.others.length}))}</strong>`,'','timeline-group timeline-others-head')});
  for(const g of ctx.others){
   // Collapsed by default: the key in the collapsed set means "expanded" here.
   const key=`other:${g.id}`,open1=collapsed.has(key),label=g.project?name(g.project):t('ui_main_012');
   const foldBtn=`<button type="button" class="timeline-fold" data-timeline-fold="${esc(key)}" aria-expanded="${open1}" aria-label="${esc(t(open1?'timeline.collapse':'timeline.expand',{name:label}))}" style="--level:0">${icon(open1?'chevron-down':'chevron-right',14)}</button>`;
   const bit=(task:{item:Item;start:string;end:string})=>{const a=task.start<from?from:task.start,b=task.end>to?to:task.end;return {left:x(a),width:(dayDistance(a,b)+1)*w};};
   const sums=g.tasks.map(task=>{const b=bit(task);return `<i class="timeline-other-sum" style="left:${b.left+2}px;width:${Math.max(4,b.width-4)}px" title="${esc(name(task.item))}"></i>`;}).join('');
   virtual.push({height:TIMELINE_ROW,markup:()=>row(`${foldBtn}${pathPrefix(g.path)}<span class="timeline-other-name">${esc(label)}</span><small class="timeline-progress">${g.tasks.length}</small>`,sums,'timeline-group timeline-others-group',`data-timeline-other="${esc(g.id)}"`)});
   if(open1)for(const task of g.tasks){const b=bit(task);virtual.push({height:TIMELINE_ROW,markup:()=>row(open(task.item,`<span class="timeline-name-text">${esc(name(task.item))}</span>`,'timeline-name','padding-left:28px'),open(task.item,esc(name(task.item)),'timeline-other-bar',`left:${b.left+2}px;width:${Math.max(4,b.width-4)}px`),'timeline-others-task')});}
  }
 }
 for(const group of segment.groups){
  const sequential=Boolean(group.project&&field(group.project,'kind')==='sequential'),p=group.project?progress.get(group.id):undefined;
  const spans=group.tasks.map(item=>span(item)),summary=spans.length?{left:Math.min(...spans.map(s=>s.left)),right:Math.max(...spans.map(s=>s.right))}:null;
  const summaryBar=group.project&&summary?`<i class="timeline-summary" style="left:${summary.left+2}px;width:${Math.max(4,summary.right-summary.left-4)}px" aria-hidden="true"></i>`:'';
  virtual.push({height:TIMELINE_ROW,markup:()=>row(`${group.project?fold(`project:${group.id}`,name(group.project),0):''}${pathPrefix(group.path)}<strong>${esc(group.project?name(group.project):t('ui_main_012'))}</strong>${sequential?`<span class="timeline-kind">${t('timeline.sequential')}</span>`:''}${p?`<small class="timeline-progress" aria-label="${esc(t('timeline.progress',{done:p.done,total:p.total}))}">${p.done}/${p.total}</small>`:''}${finishOf.has(group.id)?`<span class="timeline-undated-chip timeline-finish">${esc(t('timeline.criticalFinish',{date:tipDate(finishOf.get(group.id)!)}))}</span>`:''}${conflictChip(`group:${group.id}`)}`,(depPieces.get(`group:${group.id}`)??[]).join('')+summaryBar,'timeline-group',group.project?`data-timeline-project="${esc(group.id)}"`:'')});for(const item of shown.get(group.id)!)virtual.push({height:TIMELINE_ROW,taskId:item.id,markup:()=>taskRow(item)});}
 const body=virtualMarkup('timeline-dated-rows',virtual,options.scrollTop);
 const unscheduledGroups=segment.unscheduled,unscheduledCount=unscheduledGroups.reduce((n,g)=>n+g.tasks.length,0);
 const unscheduledMarkup=unscheduledCount?`<section class="timeline-unscheduled" aria-label="${t('timeline.unscheduled',{count:unscheduledCount})}"><h2><button type="button" id="timeline-unscheduled-toggle" class="timeline-unscheduled-toggle" data-unscheduled-toggle="all" aria-expanded="${Boolean(options.unscheduledOpen)}" aria-controls="timeline-unscheduled-body"><span>${t('timeline.unscheduled',{count:unscheduledCount})}</span><i aria-hidden="true"></i></button></h2><div id="timeline-unscheduled-body" ${options.unscheduledOpen?'':'hidden'}>${unscheduledGroups.map(group=>{
  const expanded=Boolean(options.unscheduledGroupsOpen?.has(group.id)),key=`timeline-unscheduled-project-${group.id}`,title=group.project?name(group.project):t('ui_main_012');
  return `<section class="timeline-unscheduled-group" data-unscheduled-project="${esc(group.id)}"><h3><button type="button" id="${esc(key)}" class="timeline-unscheduled-toggle" data-unscheduled-toggle="project" data-unscheduled-project-id="${esc(group.id)}" aria-expanded="${expanded}" aria-controls="${esc(key)}-body"><span>${pathPrefix(group.path)}<strong>${esc(title)}</strong> <span class="timeline-path">(${group.tasks.length})</span></span><i aria-hidden="true"></i></button></h3><div class="timeline-undated-scroll" id="${esc(key)}-body" ${expanded?'':'hidden'}>${options.unscheduledOpen&&expanded?virtualMarkup(`timeline-undated-${virtualLists.length}`,group.tasks.map(item=>({taskId:item.id,height:typeof innerWidth!=='undefined'&&innerWidth<768?44:36,markup:()=>{
   const trail=taskAncestors(state,item).map(name).join(' › ');
   return `<div data-unscheduled-task="${esc(item.id)}" class="timeline-unscheduled-task ${selected===item.id?'selected':''}">${open(item,`${trail?`<span class="timeline-path">${esc(trail)} › </span>`:''}${esc(name(item))}`,'timeline-name',`padding-left:${12+(depth.get(item.id)??0)*16}px`)}</div>`;
  }}))):''}</div></section>`;
 }).join('')}</div></section>`:'';

 const trayMarkup=!trayCount?'':options.trayOpen?`<aside class="timeline-tray" aria-label="${esc(t('timeline.tray.title'))}"><div class="timeline-tray-head"><strong>${t('timeline.tray.title')}</strong><span class="timeline-tray-count">${t('timeline.tray.count',{count:trayCount})}</span><button type="button" id="timeline-tray-toggle" class="icon-button" aria-expanded="true" aria-label="${esc(t('timeline.tray.collapse'))}" title="${esc(t('timeline.tray.collapse'))}"><span class="rotate-back">${icon('chevron-right',14)}</span></button></div>${segment.unscheduled.map(group=>`<section class="timeline-tray-group"><h3>${pathPrefix(group.path)}${esc(group.project?name(group.project):t('ui_main_012'))}</h3>${group.tasks.map(item=>{const trail=taskAncestors(state,item).map(name).join(' › ');return `<div class="timeline-tray-task ${selected===item.id?'selected':''}" data-tray-task="${esc(item.id)}"><span class="timeline-tray-grip" aria-hidden="true">⋮⋮</span>${open(item,`<span class="timeline-tray-name">${esc(name(item))}</span>${trail?`<span class="timeline-path">${esc(trail)}</span>`:''}`,'timeline-name')}</div>`;}).join('')}</section>`).join('')}<p class="timeline-tray-hint">${t('timeline.tray.hint')}</p></aside>`:`<button type="button" id="timeline-tray-toggle" class="timeline-tray-rail" aria-expanded="false" aria-label="${esc(t('timeline.tray.expand',{count:trayCount}))}" title="${esc(t('timeline.tray.expand',{count:trayCount}))}">${icon('chevron-right',14)}<span class="timeline-tray-rail-label">${t('timeline.tray.title')}</span><b>${trayCount}</b></button>`;

 // The list behind each busy number: hidden until its number is clicked (bindTimelineDetails positions it).
 const busyPops=ctx?[...ctx.days.values()].filter(busyShown).map(b=>`<div class="timeline-busy-pop" id="timeline-busy-${b.day}" data-busy-pop="${b.day}" role="dialog" aria-label="${esc(t('timeline.draft.busyHead',{day:short(b.day),n:b.total}))}" hidden><b>${esc(t('timeline.draft.busyHead',{day:short(b.day),n:b.total}))}</b><small>${esc(t('timeline.draft.busyOthers',{n:b.others.length}))}</small>${b.others.map(id=>{const item=options.state.entities.task[id];if(!item)return '';const root=taskContainerChain(options.state,id,new Map()).root,project=root?.kind==='project'?options.state.entities.project[root.id!]:undefined;return open(item,`${esc(name(item))} <span>· ${esc(project?name(project):t('ui_main_012'))}</span>`,'timeline-busy-item');}).join('')}<small>${esc(t('timeline.draft.busyScope',{n:b.scope.length+b.drafts.length}))}</small>${b.busy?`<em>${esc(t('timeline.draft.busyOver',{total:b.total,limit:BUSY_LIMIT}))}</em>`:''}</div>`).join(''):'';
 return `<section class="timeline${ctx&&[...ctx.days.values()].some(busyShown)?' timeline-has-busy':''}" aria-label="${t('timeline.title')}">${busyPops}<div class="timeline-toolbar"><div role="group" aria-label="${t('timeline.zoom')}">${(['day','week','month','quarter'] as Zoom[]).map(z=>`<button type="button" data-timeline-zoom="${z}" aria-pressed="${!custom&&chosen===z}">${t('timeline.'+z)}</button>`).join('')}</div><button type="button" data-timeline-pan="-1" aria-label="${t('timeline.previous')}">‹</button><button type="button" id="timeline-today" aria-label="${t('timeline.today')}">${t('timeline.today')}</button><button type="button" data-timeline-pan="1" aria-label="${t('timeline.next')}">›</button><span class="timeline-period-wrap"><button type="button" id="timeline-range" class="timeline-period${custom?' custom':''}" aria-haspopup="dialog" aria-expanded="${!!options.rangeOpen}" aria-live="polite" title="${esc(t('timeline.rangeTitle'))}">${esc(periodLabel(from,to,custom?'week':zoom))}${icon('chevron-down',12)}</button>${options.rangeOpen?options.rangeCard??'':''}</span>${options.scope?`<button type="button" id="timeline-critical" class="timeline-export" aria-pressed="${critical}" title="${esc(t('timeline.criticalTitle'))}">${icon('project-sequential',16)}<span>${t('timeline.critical')}</span></button>`:''}<button type="button" id="timeline-draft" class="timeline-export" aria-pressed="${!!options.draftOn}" title="${esc(t('timeline.draft.title'))}">${icon('edit',16)}<span>${t('timeline.draft.toggle')}</span></button>${options.draftOn?`${options.draftStart!==undefined?`<label class="timeline-draft-start"><span>${t('timeline.draft.start')}</span><input type="date" id="timeline-draft-start" value="${esc(options.draftStart??'')}"></label>`:''}<button type="button" id="timeline-draft-apply" class="timeline-export primary" ${drafts.size?'':'disabled'}>${t('timeline.draft.apply',{n:drafts.size})}</button>${draftAway?`<button type="button" id="timeline-draft-jump" class="timeline-export" data-day="${esc(draftAway)}" title="${esc(t('timeline.draft.awayTitle'))}">${esc(t('timeline.draft.away',{n:draftList.length,date:short(draftAway)}))}</button>`:''}${othersButton?`<button type="button" id="timeline-others" class="timeline-export" aria-pressed="${othersOn()}" title="${esc(t('timeline.draft.othersTitle'))}">${icon('folder',16)}<span>${t('timeline.draft.others')}</span></button>`:''}`:''}<button type="button" id="timeline-export" class="timeline-export" aria-label="${t('timeline.exportCsv')}">${icon('file',16)}<span>${t('timeline.exportCsv')}</span></button><button type="button" id="timeline-print" class="timeline-export" aria-label="${t('timeline.print')}">${icon('printer',16)}<span>${t('timeline.print')}</span></button>${calendarMenu}${options.loading?`<span class="muted" role="status">${t('timeline.loading')}</span>`:''}${options.error?`<span role="status" class="timeline-error">${t('calendars.loadError')}</span>`:''}</div>${trayCount?`<div class="timeline-with-tray">${trayMarkup}`:''}<div class="timeline-scroll" tabindex="0" role="region" aria-label="${t('timeline.scroll')}" data-timeline-from="${from}" data-timeline-to="${to}" data-timeline-zoom="${zoom}" data-timeline-cell-width="${w}"><div class="timeline-grid" style="--timeline-width:${width}px;--day-width:${w}px"><div class="timeline-row timeline-header"><div class="timeline-label">${t('timeline.tasks')}</div><div class="timeline-track"><div class="timeline-months">${months.map(m=>{const name=esc(new Intl.DateTimeFormat(getLanguage()==='en'?'en-US':'zh-TW',{year:zoom==='quarter'?undefined:'numeric',month:zoom==='quarter'?'short':'long'}).format(new Date(`${m.month}-01T12:00`)));/* A month with only a few days on the page (a quarter starts mid-month) is too narrow for its name: leave it blank, name on hover. */return m.count*w<32?`<span style="width:${m.count*w}px" title="${name}"></span>`:`<span style="width:${m.count*w}px">${name}</span>`;}).join('')}</div><div class="timeline-days">${days.map(day=>{const date=new Date(`${day}T12:00`),weekend=[0,6].includes(date.getDay());const busy=ctx?draftBusy(day):(load.get(day)??0)>HANDS_ON_LIMIT?`<em class="timeline-load" title="${esc(t('timeline.handsOn',{count:load.get(day)!}))}">${load.get(day)}</em>`:'';return `<span data-timeline-day="${day}" class="${weekend?'weekend ':''}${day===today?'today':''}">${busy}${timelineTick(day,from,zoom,w)?(zoom==='day'||zoom==='week'?`${t('calendarView.weekdays').split(' ')[date.getDay()]}<b>${w<44?String(Number(day.slice(8))):short(day)}</b>`:zoom==='quarter'?String(date.getMonth()+1):short(day)):''}</span>`;}).join('')}</div></div></div>${body}</div></div>${trayCount?'</div>':''}${options.tray?'':unscheduledMarkup}<button type="button" id="timeline-legend-toggle" class="timeline-legend-toggle" aria-expanded="${legendOpen()}" aria-controls="timeline-legend">${icon(legendOpen()?'chevron-down':'chevron-right',14)}<span>${t('timeline.legendTitle')}</span></button><ul id="timeline-legend" class="timeline-legend" aria-label="${t('timeline.legendTitle')}"${legendOpen()?'':' hidden'}>${(['summary','arrow','blocked','waiting','bracket','bar','defer','flag','done','actual','dropped','overdue','behind','due','today',...(critical?['critical','slack'] as const:[])] as const).map(k=>`<li><i class="timeline-swatch ${k}" aria-hidden="true">${k==='flag'?icon('calendar-clock',14):''}</i><span>${t(`timeline.legend.${k}`)}</span></li>`).join('')}</ul></section>`;
}

// These listeners belong to one render; abort them before installing the next set.
let timelineListeners:AbortController|undefined;
// Where a dragged action lands over the name column (docs/timeline.md 未設日期欄 › 拖拉): the middle of an action's name
// puts it inside (last subtask), its top or bottom quarter puts it before or after that action on the same level; a
// project line takes it to the project's top level. The core moveOps decides what may go where. While dragging, the
// result is drawn: a blue line between rows (before/after) or an indented preview row under the action (inside).
type DropTarget={el:HTMLElement;entity:'task'|'project'|'inbox'|'folder'|'tag';id:string;edge:'top'|'bottom'|'center'};
// The sidebar takes a dragged action too (2026-11-14, the user asked): a project or the inbox = move there (dates stay),
// a tag = tag it, a folder = turn it into a project there (main.ts asks first, like the lists).
function sidebarDropTarget(state:State,id:string,el:Element|null):DropTarget|null {
 const entry=el?.closest<HTMLElement>('.sidebar [data-view^="project:"],.sidebar [data-view^="folder:"],.sidebar [data-view^="tag:"],.sidebar [data-view="inbox"],.sidebar [data-tree-inbox]');if(!entry)return null;
 const view=entry.dataset.view??'',[kind,key]=entry.dataset.treeInbox||view==='inbox'?['inbox','inbox']:view.split(':');
 const next={el:entry,entity:kind as DropTarget['entity'],id:key,edge:'center' as const};
 if(kind==='folder')return state.entities.folder[key]&&!state.entities.folder[key].deleted?next:null;
 return (moveOps(state,{entity:'task',ids:[id]},next as Parameters<typeof moveOps>[2])?.length??0)>0?next:null;
}
function nameDropTarget(root:HTMLElement,state:State,id:string,el:Element|null,y:number,rows:string):DropTarget|null {
 const task=el?.closest<HTMLElement>(rows),project=el?.closest<HTMLElement>('[data-timeline-project]');
 if(task&&root.contains(task)){
  const key=task.dataset.timelineTask??task.dataset.unscheduledTask!,r=task.getBoundingClientRect(),q=r.height/4;
  const edge=y<r.top+q?'top':y>r.bottom-q?'bottom':'center';
  if(key===id)return null;
  const next={el:task,entity:'task' as const,id:key,edge} as DropTarget;
  if((moveOps(state,{entity:'task',ids:[id]},next)?.length??0)>0)return next;
  // Already right there: still that spot (dropping changes nothing), not "inside" by surprise.
  const loc=(key:string)=>JSON.stringify(state.entities.task[key]?.fields.location?.value??null);
  if(edge!=='center'&&loc(key)===loc(id))return next;
  return edge==='center'?null:(moveOps(state,{entity:'task',ids:[id]},{...next,edge:'center'})?.length??0)>0?{...next,edge:'center'}:null;
 }
 if(project&&root.contains(project)){const next={el:project,entity:project.dataset.timelineProject==='inbox'?'inbox' as const:'project' as const,id:project.dataset.timelineProject!,edge:'center' as const};return (moveOps(state,{entity:'task',ids:[id]},next)?.length??0)>0?next:null;}
 return null;
}
function dropTip(state:State,id:string,target:DropTarget):string {
 const nameOf=(entity:'task'|'project',key:string)=>name(state.entities[entity][key]);
 if(target.entity==='task')return target.edge==='top'?t('timeline.moveBefore',{name:nameOf('task',target.id)}):target.edge==='bottom'?t('timeline.moveAfter',{name:nameOf('task',target.id)}):t('timeline.moveInto',{name:nameOf('task',target.id)});
 if(target.entity==='folder')return t('timeline.moveFolder',{name:name(state.entities.folder[target.id])});
 if(target.entity==='tag')return t('timeline.moveTag',{name:name(state.entities.tag[target.id])});
 return target.entity==='project'?t('timeline.moveTop',{name:nameOf('project',target.id)}):t('timeline.moveInbox');
}
// One preview element in the grid: a line (before/after, or a project's top) or an indented row (inside an action).
function dropPreview(grid:HTMLElement,state:State,id:string):{show:(target:DropTarget|null)=>void;remove:()=>void} {
 const el=document.createElement('div');el.setAttribute('aria-hidden','true');let shown:DropTarget|null=null;
 const remove=()=>{el.remove();shown?.el.classList.remove('move-target');shown=null;};
 return {remove,show:target=>{
  if(shown?.el!==target?.el)shown?.el.classList.remove('move-target');
  shown=target;if(!target){el.remove();return;}
  const g=grid.getBoundingClientRect(),r=target.el.getBoundingClientRect(),label=target.el.querySelector<HTMLElement>('.timeline-label');
  const inside=target.entity==='task'&&target.edge==='center';
  target.el.classList.toggle('move-target',inside);
  if(inside){
   const level=Number(getComputedStyle(target.el.querySelector<HTMLElement>('[data-row-edit]')??target.el).paddingLeft.replace('px',''))||12;
   el.className='timeline-drop-preview';el.style.top=`${r.bottom-g.top}px`;el.style.width=`${label?.offsetWidth??210}px`;el.style.paddingLeft=`${level+16}px`;
   el.textContent=`↳ ${name(state.entities.task[id]??({fields:{}} as Item))}`;
  }else{
   el.className='timeline-drop-line';el.textContent='';el.style.paddingLeft='';el.style.width='';
   el.style.top=`${(target.edge==='top'?r.top:r.bottom)-g.top-1}px`;
  }
  if(!el.isConnected)grid.appendChild(el);
 }};
}
export function bindTimelineDetails(root:HTMLElement){
 timelineListeners?.abort();document.querySelector('.timeline-event-detail')?.remove();
 timelineListeners=new AbortController();const {signal}=timelineListeners;
 // Draft mode: a busy number opens the list of what other projects planned that day; outside click, Escape or scroll closes it.
 const closeBusy=(restore?:HTMLElement|null)=>{for(const pop of document.querySelectorAll<HTMLElement>('.timeline-busy-pop:not([hidden])'))pop.hidden=true;for(const b of document.querySelectorAll('[data-draft-busy][aria-expanded="true"]'))b.setAttribute('aria-expanded','false');restore?.focus();};
 document.addEventListener('click',event=>{
  const target=event.target as HTMLElement,button=target.closest<HTMLElement>('[data-draft-busy]');
  if(!button){if(!target.closest('.timeline-busy-pop'))closeBusy();return;}
  const pop=document.getElementById(`timeline-busy-${button.dataset.draftBusy}`);if(!pop)return;
  const wasOpen=!pop.hidden;closeBusy();if(wasOpen)return;
  const r=button.getBoundingClientRect();pop.hidden=false;button.setAttribute('aria-expanded','true');
  const width=pop.offsetWidth;pop.style.left=`${Math.max(8,Math.min(innerWidth-width-8,r.left+r.width/2-width/2))}px`;pop.style.top=`${r.bottom+6}px`;
  pop.querySelector<HTMLElement>('button')?.focus({preventScroll:true});
 },{signal});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&document.querySelector('.timeline-busy-pop:not([hidden])')){const day=document.querySelector<HTMLElement>('.timeline-busy-pop:not([hidden])')!.dataset.busyPop;closeBusy(document.querySelector<HTMLElement>(`[data-draft-busy="${day}"]`));}},{signal});
 root.querySelector('.timeline-scroll')?.addEventListener('scroll',()=>closeBusy(),{signal,passive:true});
 let trigger:HTMLButtonElement|null=null;
 const close=(restore=false)=>{document.querySelector('.timeline-event-detail')?.remove();if(restore)trigger?.focus();};
 // Handle calendar buttons before the task list's delegated click handlers.
 document.addEventListener('click',event=>{
  const button=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-timeline-event]');if(!button||!root.contains(button))return;
  event.stopPropagation();
  close();trigger=button;
  const d=button.dataset,allDay=d.eventAllDay==='true',start=d.eventStart!,end=d.eventEnd!;
  const date=(value:string)=>new Intl.DateTimeFormat(getLanguage()==='en'?'en-US':'zh-TW',{month:'numeric',day:'numeric',weekday:'short'}).format(new Date(value.slice(0,10)+'T12:00'));
  const last=allDay?shiftDay(end.slice(0,10),-1):end.slice(0,10);
  const when=allDay?date(start)+(last!==start.slice(0,10)?' – '+date(last):'')+' · '+t('timeline.allDay'):date(start)+' '+start.slice(11,16)+' – '+(last!==start.slice(0,10)?date(end)+' ':'')+end.slice(11,16);
  const card=document.createElement('section');card.className='timeline-event-detail';card.setAttribute('role','dialog');card.setAttribute('aria-label',t('timeline.eventDetails'));card.tabIndex=-1;
  card.innerHTML=`<button type="button" class="icon-button" aria-label="${t('shortcuts.close')}">×</button><h2>${esc(d.eventTitle!)}</h2><p>${esc(when)}</p><p><i class="ical-dot" style="--ical-color:${esc(d.eventColor!)}"></i>${esc(d.eventIcal!)}</p>`;
  document.body.appendChild(card);const rect=button.getBoundingClientRect();
  card.style.left=`${Math.max(8,Math.min(rect.left,innerWidth-card.offsetWidth-8))}px`;
  card.style.top=`${Math.max(8,Math.min(rect.bottom+6,innerHeight-card.offsetHeight-8))}px`;
  card.querySelector('button')!.addEventListener('click',()=>close(true),{signal});card.focus({preventScroll:true});
 },{signal,capture:true});
 // A dependency arrow: a small card to change the lag days or remove the link. Changes go to main.ts as a
 // 'timeline-dep' event on the root (the card lives in <body>), and the render that follows closes the card.
 document.addEventListener('click',event=>{
  const button=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-dep-succ]');if(!button||!root.contains(button))return;
  event.stopPropagation();close();trigger=button;
  const d=button.dataset,type=d.depType!,ev=(c:string)=>t(c==='F'?'dependency.finish':'dependency.start'),send=(action:'lag'|'remove',value='')=>root.dispatchEvent(new CustomEvent('timeline-dep',{detail:{action,succ:d.depSucc,pred:d.depPred,type,value}}));
  const card=document.createElement('section');card.className='timeline-event-detail timeline-dep-card';card.setAttribute('role','dialog');card.setAttribute('aria-label',t('timeline.depCard'));card.tabIndex=-1;
  card.innerHTML=`<button type="button" class="icon-button" data-dep-close aria-label="${t('shortcuts.close')}">×</button><h2>${esc(d.depLabel!)}</h2><label class="dependency-lag"><span>${esc(ev(type[0]))}${t('dependency.gapBefore')}</span><input type="number" inputmode="numeric" step="1" value="${esc(d.depLag??'0')}" aria-label="${esc(t('dependency.lagAria',{name:d.depLabel!,pred:ev(type[0]),succ:ev(type[1])}))}"><span>${t('dependency.gapAfter',{succ:ev(type[1])})}</span></label><p class="dependency-note">${t('dependency.gapHint')}</p><button type="button" class="danger-link" data-dep-remove>${t('timeline.depRemove')}</button>`;
  document.body.appendChild(card);const rect=button.getBoundingClientRect();
  card.style.left=`${Math.max(8,Math.min(rect.left,innerWidth-card.offsetWidth-8))}px`;
  card.style.top=`${Math.max(8,Math.min(rect.bottom+6,innerHeight-card.offsetHeight-8))}px`;
  const input=card.querySelector('input')!;
  card.querySelector('[data-dep-close]')!.addEventListener('click',()=>close(true),{signal});
  card.querySelector('[data-dep-remove]')!.addEventListener('click',()=>{close();send('remove');},{signal});
  input.addEventListener('change',()=>{if(input.value!==d.depLag)send('lag',input.value);},{signal});
  input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();input.blur();}},{signal});
  input.focus({preventScroll:true});input.select();
 },{signal,capture:true});
 document.addEventListener('click',event=>{if(!(event.target as HTMLElement).closest('.timeline-event-detail,[data-timeline-event],[data-dep-succ]'))close();},{signal});
 // Drag a bar (move), its edges (start / end) or the red flag (due), snapped to whole days. Desktop pointers only.
 // Completed and dropped bars can be dragged too (fixing a wrong plan afterwards); the flag is only on open ones.
 // Sent to main.ts as 'timeline-drag' {id, mode, days}; core timelineDragFields decides which dates change.
 root.addEventListener('pointerdown',event=>{
  const el=(event.target as HTMLElement).closest<HTMLElement>('[data-drag-mode]'),grid=root.querySelector<HTMLElement>('.timeline-grid');
  if(!el||!grid||!root.contains(el)||event.button!==0||event.pointerType==='touch'||event.ctrlKey||event.metaKey||event.shiftKey)return;
  const id=el.dataset.dragTask!,mode=el.dataset.dragMode as 'move'|'start'|'end'|'due'|'days',row=el.closest<HTMLElement>('[data-timeline-task]')??grid;
  const w=parseFloat(getComputedStyle(grid).getPropertyValue('--day-width'))||30,x0=event.clientX;
  const bar=row.querySelector<HTMLElement>(mode==='days'?'.timeline-bar.draft':`[data-drag-mode="move"][data-drag-task="${CSS.escape(id)}"]`),moveEls=[...row.querySelectorAll<HTMLElement>(`[data-drag-task="${CSS.escape(id)}"]:not([data-drag-mode="due"])`)];
  const left0=bar?parseFloat(bar.style.left):0,width0=bar?parseFloat(bar.style.width):0;
  const days0=Number(el.dataset.draftDays??0),linkEnd=mode==='days'?row.querySelector<HTMLElement>('.timeline-link-handle:not(.start)'):null;let newDays=days0;
  let moving=false,days=0;const tip=document.createElement('div');tip.className='timeline-drag-tip';tip.setAttribute('aria-hidden','true');
  const drag=new AbortController(),opts={signal:drag.signal};signal.addEventListener('abort',()=>end(false));
  const reset=()=>{for(const e of [...moveEls,el])e.style.transform='';if(linkEnd)linkEnd.style.transform='';if(bar){bar.style.left=`${left0}px`;bar.style.width=`${width0}px`;}};
  const preview=()=>{reset();const px=days*w;
   if(mode==='move')for(const e of moveEls)e.style.transform=`translateX(${px}px)`;
   else if(mode==='due')el.style.transform=`translateX(${px}px)`;
   else if(bar&&mode==='start'){const dx=Math.min(px,width0-Math.max(2,w-4));bar.style.left=`${left0+dx}px`;bar.style.width=`${width0-dx}px`;el.style.transform=`translateX(${dx}px)`;}
   else if(bar&&mode==='days'){
    // Draft length: snap to working days from the draft's start; the bar grows over weekends it crosses.
    const start=el.dataset.draftStart!,end0=draftEnd(start,days0);newDays=draftDaysTo(start,shiftDay(end0,days));
    const dx=(dayDistance(end0,draftEnd(start,newDays)))*w;bar.style.width=`${Math.max(2,width0+dx)}px`;el.style.transform=`translateX(${dx}px)`;if(linkEnd)linkEnd.style.transform=`translateX(${dx}px)`;
    const end=draftEnd(start,newDays);tip.textContent=t('timeline.draft.dragDaysTip',{n:newDays,date:tipDate(end)});return;}
   else if(bar){const dx=Math.max(px,-(width0-Math.max(2,w-4)));bar.style.width=`${width0+dx}px`;el.style.transform=`translateX(${dx}px)`;}
   tip.textContent=dragTipText(id,mode as TimelineDrag,days);};
  let finished=false;
  const release=holdRenders(),end=(drop:boolean)=>{if(finished)return;finished=true;release();drag.abort();tip.remove();document.body.classList.remove('timeline-dragging');
   if(!moving)return;
   // The click that follows a drag must not open the task (dropped once the pointerup's click has passed).
   const swallow=(e:Event)=>{e.stopPropagation();e.preventDefault();};document.addEventListener('click',swallow,{capture:true,once:true});setTimeout(()=>document.removeEventListener('click',swallow,{capture:true}),0);
   if(mode==='days'){if(drop&&days&&newDays!==days0)root.dispatchEvent(new CustomEvent('timeline-draft-days',{detail:{id,days:newDays}}));else reset();return;}
   // A dashed draft that is dragged gets planned dates where it was dropped (main.ts reads the draft's dates).
   if(drop&&days)root.dispatchEvent(new CustomEvent('timeline-drag',{detail:{id,mode,days,draft:bar?.dataset.draft==='1'}}));else reset();};
  document.addEventListener('pointermove',e=>{const dx=e.clientX-x0;if(!moving){if(Math.abs(dx)<4)return;moving=true;close();document.body.classList.add('timeline-dragging');document.body.appendChild(tip);}
   const next=Math.round(dx/w);tip.style.left=`${e.clientX+12}px`;tip.style.top=`${e.clientY-28}px`;if(next!==days||!tip.textContent){days=next;preview();}},opts);
  document.addEventListener('pointerup',()=>end(true),opts);
  document.addEventListener('pointercancel',()=>end(false),opts);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&moving){e.stopImmediatePropagation();days=0;end(false);}},{...opts,capture:true});
  event.preventDefault();
 },{signal});
 // Drag an undated action from the left column (desktop) onto a day of the chart: it is planned for that day.
 // Any row counts, only the day (column) matters. Sent to main.ts as 'timeline-schedule' {id, day}; Escape cancels.
 root.addEventListener('pointerdown',event=>{
  const card=(event.target as HTMLElement).closest<HTMLElement>('[data-tray-task]'),grid=root.querySelector<HTMLElement>('.timeline-grid'),scroller=root.querySelector<HTMLElement>('.timeline-scroll');
  if(!card||!grid||!scroller||!root.contains(card)||event.button!==0||event.pointerType==='touch'||event.ctrlKey||event.metaKey||event.shiftKey)return;
  const id=card.dataset.trayTask!,x0=event.clientX,y0=event.clientY;
  let moving=false,finished=false,day='',target:DropTarget|null=null;
  // Over the name column it is the same move as dragging a name (nameDropTarget): before, after or inside an action.
  const state=drawnState!,preview=dropPreview(grid,state,id);
  const mark=(next:DropTarget|null)=>{target=next;preview.show(next);};
  // Over the chart it only plans a day: a "+ name" row at the bottom of what is visible, its dashed bar on that day.
  const ghost=document.createElement('div');ghost.className='timeline-drop-row';ghost.setAttribute('aria-hidden','true');
  ghost.innerHTML=`<span class="timeline-drop-row-label"></span><i class="timeline-drop-row-bar"></i>`;
  ghost.querySelector<HTMLElement>('.timeline-drop-row-label')!.textContent=`＋ ${name(state.entities.task[id]??({fields:{}} as Item))}`;
  const tip=document.createElement('div');tip.className='timeline-drag-tip';tip.setAttribute('aria-hidden','true');
  const column=document.createElement('i');column.className='timeline-day-target';column.setAttribute('aria-hidden','true');
  const drag=new AbortController(),opts={signal:drag.signal};signal.addEventListener('abort',()=>end(false));
  const dayAt=(x:number,y:number)=>{const box=scroller.getBoundingClientRect();if(y<box.top||y>box.bottom||x<box.left||x>box.right)return null;
   for(const span of root.querySelectorAll<HTMLElement>('.timeline-days>[data-timeline-day]')){const r=span.getBoundingClientRect();if(x>=r.left&&x<r.right)return {day:span.dataset.timelineDay!,left:r.left,width:r.width};}return null;};
  let rowsHeight=0;
  const release=holdRenders(),end=(drop:boolean)=>{if(finished)return;finished=true;release();drag.abort();tip.remove();column.remove();ghost.remove();grid.classList.remove('timeline-drop-room');card.classList.remove('lifted');document.body.classList.remove('timeline-scheduling');const moveTo=target;preview.remove();target=null;
   if(!moving)return;
   const swallow=(e:Event)=>{e.stopPropagation();e.preventDefault();};document.addEventListener('click',swallow,{capture:true,once:true});setTimeout(()=>document.removeEventListener('click',swallow,{capture:true}),0);
   if(drop&&day)root.dispatchEvent(new CustomEvent('timeline-schedule',{detail:{id,day}}));
   else if(drop&&moveTo)root.dispatchEvent(new CustomEvent('timeline-move',{detail:{id,entity:moveTo.entity,target:moveTo.id,edge:moveTo.edge}}));};
  document.addEventListener('pointermove',e=>{if(!moving){if(Math.hypot(e.clientX-x0,e.clientY-y0)<5)return;moving=true;close();card.classList.add('lifted');document.body.classList.add('timeline-scheduling');document.body.appendChild(tip);rowsHeight=grid.offsetHeight;grid.classList.add('timeline-drop-room');}
   const under=document.elementFromPoint(e.clientX,e.clientY),onName=!!under?.closest('.timeline-label')&&root.contains(under);
   const next=onName?nameDropTarget(root,state,id,under,e.clientY,'[data-timeline-task]'):null;mark(next);
   const hit=onName?null:dayAt(e.clientX,e.clientY);day=hit?.day??'';
   if(next){column.remove();ghost.remove();tip.textContent=dropTip(state,id,next);}
   else if(hit){const g=grid.getBoundingClientRect(),s=scroller.getBoundingClientRect(),labelWidth=grid.querySelector<HTMLElement>('.timeline-label')?.offsetWidth??210;
    column.style.left=`${hit.left-g.left}px`;column.style.width=`${Math.max(2,hit.width)}px`;if(!column.isConnected)grid.appendChild(column);
    // The ghost row sits on the last visible row line (or right under the last row when the list is short).
    const rowH=TIMELINE_ROW,top=Math.max(0,Math.min(rowsHeight,s.bottom-g.top-rowH-(scroller.offsetHeight-scroller.clientHeight)));
    ghost.style.top=`${top}px`;ghost.style.width=`${grid.scrollWidth}px`;const label=ghost.querySelector<HTMLElement>('.timeline-drop-row-label')!;label.style.left=`${scroller.scrollLeft}px`;label.style.width=`${labelWidth}px`;
    const bar=ghost.querySelector<HTMLElement>('.timeline-drop-row-bar')!;bar.style.left=`${hit.left-g.left+2}px`;bar.style.width=`${Math.max(4,hit.width-4)}px`;if(!ghost.isConnected)grid.appendChild(ghost);
    tip.textContent=t('timeline.tray.tip',{date:tipDate(hit.day)});}
   else{column.remove();ghost.remove();tip.textContent=t('timeline.tray.dragHint',{name:name(state.entities.task[id]??({fields:{}} as Item))});}
   tip.style.left=`${e.clientX+12}px`;tip.style.top=`${e.clientY-28}px`;},opts);
  document.addEventListener('pointerup',()=>end(true),opts);
  document.addEventListener('pointercancel',()=>end(false),opts);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&moving){e.stopImmediatePropagation();day='';end(false);}},{...opts,capture:true});
  event.preventDefault();
 },{signal});
 // Drag an action's name onto another action's name: it goes inside, as the last subtask; onto a project line: back to
 // the project's top level. Dates stay. The core moveOps decides what may go where (no moving into its own subtasks).
 // Sent to main.ts as 'timeline-move' {id, entity, target}; desktop mouse only, Escape cancels.
 root.addEventListener('pointerdown',event=>{
  const handle=(event.target as HTMLElement).closest<HTMLElement>('[data-timeline-task] .timeline-label [data-row-edit],[data-unscheduled-task] [data-row-edit]');
  if(!handle||!root.contains(handle)||!drawnState||event.button!==0||event.pointerType==='touch'||event.ctrlKey||event.metaKey||event.shiftKey)return;
  const id=handle.dataset.rowEdit!,x0=event.clientX,y0=event.clientY,state=drawnState;
  let moving=false,finished=false,target:DropTarget|null=null;
  const tip=document.createElement('div');tip.className='timeline-drag-tip';tip.setAttribute('aria-hidden','true');
  const drag=new AbortController(),opts={signal:drag.signal};signal.addEventListener('abort',()=>end(false));
  const grid=root.querySelector<HTMLElement>('.timeline-grid'),preview=grid?dropPreview(grid,state,id):null;
  const pick=(el:Element|null,y:number)=>{
   document.querySelectorAll('.sidebar .drop-center').forEach(e=>e.classList.remove('drop-center'));
   const side=sidebarDropTarget(state,id,el);
   if(side){preview?.show(null);root.querySelectorAll('.move-target').forEach(e=>e.classList.remove('move-target'));target=side;side.el.classList.add('drop-center');tip.textContent=dropTip(state,id,side);return;}
   target=nameDropTarget(root,state,id,el,y,'[data-timeline-task],[data-unscheduled-task]');
   // The undated section under the chart has no room for a preview; it keeps the plain highlight.
   if(target&&target.el.matches('[data-unscheduled-task]')){preview?.show(null);target={...target,edge:'center'};target.el.classList.add('move-target');}else preview?.show(target);
   for(const other of root.querySelectorAll('[data-unscheduled-task].move-target'))if(other!==target?.el)other.classList.remove('move-target');
   tip.textContent=target?dropTip(state,id,target):t('timeline.moveDrag',{name:name(state.entities.task[id])});};
  const release=holdRenders(),end=(drop:boolean)=>{if(finished)return;finished=true;release();drag.abort();tip.remove();preview?.remove();grid?.classList.remove('timeline-drop-room');target?.el.classList.remove('move-target','drop-center');document.body.classList.remove('timeline-moving');
   if(!moving)return;
   const swallow=(e:Event)=>{e.stopPropagation();e.preventDefault();};document.addEventListener('click',swallow,{capture:true,once:true});setTimeout(()=>document.removeEventListener('click',swallow,{capture:true}),0);
   if(drop&&target)root.dispatchEvent(new CustomEvent('timeline-move',{detail:{id,entity:target.entity,target:target.id,edge:target.edge}}));};
  document.addEventListener('pointermove',e=>{if(!moving){if(Math.hypot(e.clientX-x0,e.clientY-y0)<6)return;moving=true;close();document.body.classList.add('timeline-moving');document.body.appendChild(tip);grid?.classList.add('timeline-drop-room');}
   tip.style.left=`${e.clientX+12}px`;tip.style.top=`${e.clientY-28}px`;pick(document.elementFromPoint(e.clientX,e.clientY),e.clientY);},opts);
  document.addEventListener('pointerup',()=>end(true),opts);
  document.addEventListener('pointercancel',()=>end(false),opts);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&moving){e.stopImmediatePropagation();target=null;end(false);}},{...opts,capture:true});
 },{signal});
 // Drag from an action's end dot onto another action: that one gets this one as a predecessor (finish → start).
 // Sent to main.ts as 'timeline-link'; Escape or dropping anywhere else cancels.
 root.addEventListener('pointerdown',event=>{
  const handle=(event.target as HTMLElement).closest<HTMLElement>('[data-link-from]'),grid=root.querySelector<HTMLElement>('.timeline-grid');if(!handle||!grid||event.button!==0)return;
  event.preventDefault();event.stopPropagation();close();
  const from=handle.dataset.linkFrom!,type=handle.dataset.linkType==='SS'?'SS':'FS',box=()=>grid.getBoundingClientRect(),h=handle.getBoundingClientRect(),g0=box(),x1=h.left+h.width/2-g0.left,y1=h.top+h.height/2-g0.top;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('class','timeline-drag-line');svg.setAttribute('aria-hidden','true');
  const line=document.createElementNS('http://www.w3.org/2000/svg','line');line.setAttribute('x1',String(x1));line.setAttribute('y1',String(y1));line.setAttribute('x2',String(x1));line.setAttribute('y2',String(y1));svg.appendChild(line);grid.appendChild(svg);
  document.body.classList.add('timeline-linking');
  let target:HTMLElement|null=null;const drag=new AbortController(),opts={signal:drag.signal};signal.addEventListener('abort',()=>end(false));
  const mark=(el:HTMLElement|null)=>{if(target===el)return;target?.classList.remove('link-target');target=el;target?.classList.add('link-target');};
  const release=holdRenders(),end=(drop:boolean)=>{release();const to=target?.dataset.timelineTask;mark(null);svg.remove();document.body.classList.remove('timeline-linking');drag.abort();if(drop&&to&&to!==from)root.dispatchEvent(new CustomEvent('timeline-link',{detail:{from,to,type}}));};
  document.addEventListener('pointermove',e=>{const g=box();line.setAttribute('x2',String(e.clientX-g.left));line.setAttribute('y2',String(e.clientY-g.top));
   const row=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-timeline-task]');mark(row&&root.contains(row)&&row.dataset.timelineTask!==from?row:null);},opts);
  document.addEventListener('pointerup',()=>end(true),opts);
  document.addEventListener('pointercancel',()=>end(false),opts);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopImmediatePropagation();end(false);}},{...opts,capture:true});
 },{signal});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&document.querySelector('.timeline-event-detail')){event.stopImmediatePropagation();close(true);}},{signal,capture:true});
 window.addEventListener('resize',()=>close(),{signal});
}

// CSV of what the timeline shows (the same window and scope): one row per action, dated ones first, then unscheduled.
// Plain English column names so another AI or a spreadsheet can read it; raw floating dates (YYYY-MM-DDTHH:mm).
export function timelineCsv(state:State,now:string,zoom:Zoom,offset:number,scope:PerspectiveSelection|null,origin='',range:{from:string;to:string}|null=null){
 const {from,to}=range??timelineWindow(now.slice(0,10),zoom,offset),segment=timelineSegment(state,now,from,to,scope,true),avail=taskAvailability(state,{now});
 const cell=(v:unknown)=>{let s=v===undefined||v===null?'':String(v);if(/^[=+\-@\t\r]/.test(s))s="'"+s;return /[",\n\r]/.test(s)?`"${s.replaceAll('"','""')}"`:s;};
 const header=['project','folder_path','project_type','task','depth','parent_task','defer','planned','planned_end','due','milestone','estimate_minutes','status','availability','sequence','next_action','predecessors','scheduled','url'];
 const lines=[header.join(',')];
 const add=(group:{id:string;path:Item[];project?:Item;tasks:Item[]},scheduled:boolean)=>{
  const sequential=Boolean(group.project&&field(group.project,'kind')==='sequential');let order=0;
  for(const item of group.tasks){
   const depth=segment.depth.get(item.id)??0,location=field(item,'location') as {kind?:string;id?:string}|undefined,parent=location?.kind==='task'&&location.id?state.entities.task[location.id]:undefined;
   if(depth===0)order++;
   const raw=(k:string)=>typeof field(item,k)==='string'?String(field(item,k)):'';
   lines.push([group.project?name(group.project):'Inbox',group.path.map(name).join(' / '),group.project?String(field(group.project,'kind')??'parallel'):'',name(item),depth,parent?name(parent):'',raw('deferAt'),raw('plannedAt'),raw('plannedEndAt'),raw('dueAt'),field(item,'milestone')===true?'yes':'',field(item,'estimateMinutes')??'',taskStatus(item),avail.availability.get(item.id)??'',sequential&&depth===0?order:'',avail.firstAvailable.has(item.id)?'yes':'',taskDependencies(item).map(d=>`${state.entities.task[d.taskId]?name(state.entities.task[d.taskId]):d.taskId} ${formatDependency(d)}`).join('; '),scheduled?'yes':'no',`${origin}/app/#/task/${item.id}`].map(cell).join(','));
  }
 };
 for(const group of segment.groups)add(group,true);
 for(const group of segment.unscheduled)add(group,false);
 return {csv:lines.join('\r\n')+'\r\n',from,to};
}
