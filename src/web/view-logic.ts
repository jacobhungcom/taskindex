import { perspectiveGroups as corePerspectiveGroups } from '../core/perspective-view';
import type { Entity, Item, State } from '../core/types';
import { taskStatus, taskContainerChain, folderDescendants, tagDescendants } from '../core/state';
import type { AvailabilityResult } from '../core/availability';
import type { Display } from '../core/perspective-rules';
import { calendarViewZh } from './i18n';
import { calendarView as coreCalendarView, calendarViewDays as coreDays, calendarViewNewDueAt as coreNewDueAt, type CalendarViewContext } from '../core/calendar-view';
export const field = (item: Item, name: string) => item.fields[name]?.value;
export { filterViewTasks, type ViewOption } from '../core/view-filter';
export const localDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
export type { CalendarViewRow } from '../core/calendar-view';
export function calendarViewContext(now:Date):CalendarViewContext {
  return {days:Array.from({length:8},(_,i)=>{const d=new Date(now);d.setDate(d.getDate()+i);return localDay(d);}),lastMonth:localDay(new Date(now.getFullYear()+1,now.getMonth(),1,12)).slice(0,7)};
}
export function calendarView(items:Item[],now:Date,filter='') {
  const order=new Map(items.map((item,index)=>[item.id,index]));
  return coreCalendarView(items,calendarViewContext(now),filter).sort((a,b)=>a.sort.localeCompare(b.sort)||String(field(a.item,'name')).localeCompare(String(field(b.item,'name')))||order.get(a.item.id)!-order.get(b.item.id)!).map(row=>({...row,group:row.group==='overdue'?calendarViewZh.overdue:row.group==='today'?calendarViewZh.today:row.group==='tomorrow'?calendarViewZh.tomorrow:row.group}));
}
export const isCalendarView = (view:string) => view==='calendar'||view.startsWith('calendar:');
export const calendarViewFilter = (view:string) => isCalendarView(view)?view.slice(9):'';
export function calendarViewNewDueAt(view:string,now:Date):string|undefined {
  if(!isCalendarView(view))return undefined;
  const filter=calendarViewFilter(view);
  return coreNewDueAt(validCalendarViewFilter(filter)?filter:'',calendarViewContext(now));
}
export { calendarViewLoad } from '../core/calendar-view';
export function calendarViewDays(items:Item[],now:Date) { return coreDays(items,calendarViewContext(now)); }
function validCalendarViewFilter(value:string):boolean {
  if(value==='past'||value==='future')return true;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  return localDay(new Date(`${value}T12:00`))===value;
}
export { searchItems } from '../core/search';
// The hash carries both the view and the open task (#/project/<id>/task/<id>), so opening a task
// never changes the list the user is looking at. A bare #/task/<id> still works as a deep link.
export type { PerspectiveSelection } from '../core/scope';
import type { PerspectiveSelection } from '../core/scope';
export function parseHash(hash:string): {view:string;selected:string|null;scope?:PerspectiveSelection} {
  hash=hash.replace(/\/focus$/,'');
  const match=/^#\/(inbox|calendar|timeline|flagged|review|places|completed|deleted|conflicts|settings|project|tag|folder|perspective|views|task)(?:\/([^/?#]+))?(?:\/scope\/(folder|project|tag)\/([^/?#]+)(?:\/in\/([^/?#]+))?)?(?:\/task\/([^/?#]+))?$/.exec(hash);
  // Views is the screen name for saved perspectives (2026-11-06); the data keeps the perspective type.
  if(match&&match[1]==='views')match[1]='perspective';
  if(!match)return {view:'inbox',selected:null};
  const [,kind,id,scopeKind,scopeId,scopeTask,task]=match;
  const parsedScope=():PerspectiveSelection=>({kind:scopeKind as PerspectiveSelection['kind'],id:decodeURIComponent(scopeId),...(scopeTask&&scopeKind==='project'?{task:decodeURIComponent(scopeTask)}:{})});
  if(scopeKind&&kind!=='perspective'&&kind!=='timeline')return {view:'inbox',selected:null};
  const selected=task?decodeURIComponent(task):null;
  if(kind==='task')return {view:'inbox',selected:id?decodeURIComponent(id):null};
  if(['project','tag','folder','perspective'].includes(kind))return id?{view:`${kind}:${decodeURIComponent(id)}`,selected,...(scopeKind?{scope:parsedScope()}:{})}:{view:'inbox',selected:null};
  if(kind==='calendar'&&id&&validCalendarViewFilter(id))return {view:`calendar:${id}`,selected};
  if(id)return {view:'inbox',selected:null};
  return {view:kind,selected,...(kind==='timeline'&&scopeKind?{scope:parsedScope()}:{})};
}
// One string per scope, for keys (fit, custom range): a parent action inside a project is its own scope.
export const scopeKey=(scope:PerspectiveSelection|null|undefined)=>scope?`${scope.kind}:${scope.id}${scope.task?`/${scope.task}`:''}`:'';
export function hashFor(view:string,selected:string|null,scope:PerspectiveSelection|null=null):string {
  const [kind,id]=view.split(':');
  const base=`#/${kind==='perspective'?'views':kind}${id?`/${encodeURIComponent(id)}`:''}${(kind==='perspective'||kind==='timeline')&&scope?`/scope/${scope.kind}/${encodeURIComponent(scope.id)}${scope.task?`/in/${encodeURIComponent(scope.task)}`:''}`:''}`;
  return selected?`${base}/task/${encodeURIComponent(selected)}`:base;
}
// Share the web URL format used by MCP, resolving nested tasks to their project.
export function itemUrl(origin:string,entity:Entity,id:string,state:State):string {
 if(entity!=='task')return `${origin}/app/${hashFor(`${entity}:${id}`,null)}`;
 const root=taskContainerChain(state,id,new Map()).root;
 return `${origin}/app/${root?.kind==='project'?hashFor(`project:${root.id}`,id):hashFor(`task:${id}`,null)}`;
}
export function projectTaskDeepLink(hash:string,state:State):{view:string;selected:string|null}|null {
 if(!hash.startsWith('#/task/'))return null;
 const parsed=parseHash(hash);if(!parsed.selected||!state.entities.task[parsed.selected])return null;
 const root=taskContainerChain(state,parsed.selected,new Map()).root;
 return root?.kind==='project'?{view:`project:${root.id}`,selected:parsed.selected}:null;
}
type ShortcutBinding={key:string;label:string;shift?:boolean;alt?:boolean;command?:boolean;typing?:boolean};
type ShortcutDefinition={action:string;group:'navigation'|'editing'|'organizing'|'view';bindings:ShortcutBinding[];passive?:boolean};
// Both dispatch and help read this registry. Labels describe physical keys across platforms.
export const shortcutDefinitions:ShortcutDefinition[]=[
 {action:'tab',group:'navigation',bindings:[{key:'Tab',label:'Tab / ⇧Tab'}],passive:true},
 {action:'palette',group:'navigation',bindings:[{key:'o',label:'o'},{key:'k',label:'⌘K / Ctrl+K',command:true,typing:true,shift:false}]},
 {action:'search',group:'navigation',bindings:[{key:'/',label:'/'}]},
 {action:'up',group:'navigation',bindings:[{key:'ArrowUp',label:'↑',shift:false}]},
 {action:'down',group:'navigation',bindings:[{key:'ArrowDown',label:'↓',shift:false}]},
 {action:'newSibling',group:'editing',bindings:[{key:'Enter',label:'Enter'}]},
 {action:'escape',group:'navigation',bindings:[{key:'Escape',label:'Esc',typing:true}]},
 {action:'new',group:'editing',bindings:[{key:'n',label:'n'}]},
 {action:'focusEdit',group:'editing',bindings:[{key:'e',label:'⇧⌘E / Ctrl+Shift+E',command:true,shift:true,typing:true}]},
 {action:'editTitle',group:'editing',bindings:[{key:'e',label:'e'}]},
 {action:'editNote',group:'editing',bindings:[{key:"'",label:"'"}]},
 {action:'markReviewed',group:'editing',bindings:[{key:'r',label:'⇧⌘R / Ctrl+Shift+R',command:true,shift:true}]},
 {action:'cleanup',group:'editing',bindings:[{key:'k',label:'⇧⌘K / Ctrl+Shift+K',command:true,shift:true}]},
 {action:'complete',group:'editing',bindings:[{key:' ',label:'Space'}]},
 {action:'flag',group:'editing',bindings:[{key:'f',label:'f'}]},
 {action:'delete',group:'editing',bindings:[{key:'Backspace',label:'⌫ / Backspace'}]},
 {action:'tag',group:'editing',bindings:[{key:'t',label:'t'}]},
 {action:'indent',group:'organizing',bindings:[{key:']',label:']'},{key:'ArrowRight',label:'⌥→ / Alt+→',alt:true}]},
 {action:'outdent',group:'organizing',bindings:[{key:'[',label:'['},{key:'ArrowLeft',label:'⌥← / Alt+←',alt:true}]},
 {action:'moveUp',group:'organizing',bindings:[{key:'ArrowUp',label:'⇧↑',shift:true},{key:'ArrowUp',label:'⌥↑ / Alt+↑',alt:true}]},
 {action:'moveDown',group:'organizing',bindings:[{key:'ArrowDown',label:'⇧↓',shift:true},{key:'ArrowDown',label:'⌥↓ / Alt+↓',alt:true}]},
 {action:'expandAll',group:'organizing',bindings:[{key:'arrowdown',label:'⌥⌘↓',command:true,alt:true}]},
 {action:'collapseAll',group:'organizing',bindings:[{key:'arrowup',label:'⌥⌘↑',command:true,alt:true}]},
 {action:'inspector',group:'view',bindings:[{key:'I',label:'⇧I',shift:true}]},
 {action:'sidebar',group:'view',bindings:[{key:'S',label:'⇧S',shift:true}]},
 {action:'viewOptions',group:'view',bindings:[{key:'v',label:'v'}]},
 {action:'undo',group:'editing',bindings:[{key:'z',label:'z',shift:false},{key:'z',label:'⌘Z / Ctrl+Z',command:true,shift:false}]},
 {action:'redo',group:'editing',bindings:[{key:'Z',label:'⇧Z',shift:true},{key:'z',label:'⇧⌘Z / Ctrl+Shift+Z',command:true,shift:true},{key:'y',label:'Ctrl+Y',command:true}]},
 {action:'help',group:'view',bindings:[{key:'?',label:'?'}]},
];
export function shortcut(key:string,meta:boolean,ctrl:boolean,typing:boolean,shift=false,alt=false):string|null {
 for(const definition of shortcutDefinitions){if(definition.passive)continue;for(const binding of definition.bindings){
  if((binding.command?key.toLowerCase():key)!==binding.key)continue;
  if(binding.command?!(meta||ctrl):(meta||ctrl))continue;
  if(alt!==Boolean(binding.alt)||(binding.shift!==undefined&&shift!==binding.shift))continue;
  if(typing&&!binding.typing)continue;
  return definition.action;
 }}
 return null;
}

export type { PerspectiveGroup } from '../core/perspective-view';
export function perspectiveGroups(state:State,items:Item[],display:Display,now:Date,collapsed:ReadonlySet<string>=new Set()) {
 const tomorrow=new Date(now),weekEnd=new Date(now);tomorrow.setDate(now.getDate()+1);weekEnd.setDate(now.getDate()+((7-now.getDay())%7));
 return corePerspectiveGroups(state,items,display,{today:localDay(now),tomorrow:localDay(tomorrow),weekEnd:localDay(weekEnd)},(a,b)=>a.localeCompare(b),collapsed);
}

// Scope intersects the perspective result; it never injects tasks excluded by its rules.
export function filterPerspectiveScope(state:State,tasks:Item[],scope:PerspectiveSelection|null):Item[]{
 if(!scope)return tasks;
 const target=state.entities[scope.kind][scope.id];if(!target||target.deleted)return [];
 const descendants=scope.kind==='folder'?folderDescendants(state,scope.id):scope.kind==='tag'?tagDescendants(state,scope.id):null;
 return tasks.filter(item=>{
  if(scope.kind==='tag')return item.tags.some(id=>descendants!.has(id));
  const root=taskContainerChain(state,item.id,new Map()).root;if(root?.kind!=='project')return false;
  return scope.kind==='project'?root.id===scope.id:descendants!.has(String(field(state.entities.project[root.id!]??{fields:{}} as Item,'folderId')??''));
 });
}
export function projectFolderPath(state:State,projectId:string):Item[]{
 const path:Item[]=[],seen=new Set<string>();let id=field(state.entities.project[projectId]??{fields:{}} as Item,'folderId');
 while(typeof id==='string'&&!seen.has(id)){seen.add(id);const folder=state.entities.folder[id];if(!folder||folder.deleted)break;path.unshift(folder);id=field(folder,'parentId');}
 return path;
}
export function notificationResultTime(raw:string,now=new Date()):string{
 const date=new Date(raw);if(!Number.isFinite(date.getTime()))return raw;
 const parts=(d:Date)=>Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Taipei',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(d).map(p=>[p.type,p.value]));
 const p=parts(date);return `${p.year===parts(now).year?'':`${p.year}/`}${p.month}/${p.day} ${p.hour}:${p.minute}`;
}

/** Search complete picker paths using width-insensitive, case-insensitive text. */
export { pickerMatches } from '../core/task-detail';

// Floating local dates sort chronologically without timezone conversion.
export function inspectorDateSummary(item:Item):string {
 return ['dueAt','deferAt','plannedAt'].map(name=>field(item,name)).filter((v):v is string=>typeof v==='string'&&Boolean(v)).sort()[0]?.replace('T',' ')??'';
}
export function inspectorNoteSummary(note:string):string {return [...note.split(/\r?\n/,1)[0]].slice(0,20).join('');}
