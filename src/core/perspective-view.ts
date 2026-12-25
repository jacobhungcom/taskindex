import type { Item, State } from './types';
import type { Display, Rules } from './perspective-rules';
import { taskContainerChain, taskStatus } from './state';
import { projectFolderPath, type PerspectiveSelection } from './scope';
import { sortSiblings } from './rank';
const field=(item:Item,key:string)=>item.fields[key]?.value;
export type PerspectiveDays={today:string;tomorrow:string;weekEnd:string};
export type PerspectiveGroup={key:string;title:string;labelKey?:string;rows:{item:Item;depth:number;parentName?:string}[]};
// Hosts supply calendar boundaries and collation; grouping stays portable and shared.
export function perspectiveGroups(state:State,items:Item[],display:Display,days:PerspectiveDays,compareText:(a:string,b:string)=>number,collapsed:ReadonlySet<string>=new Set()):PerspectiveGroup[]{
 const {today,tomorrow,weekEnd}=days;
 const groups=new Map<string,Item[]>(),kind=display.group??'project';
 // Flat lists show actions without parent-task rows or ancestor context.
 if(display.layout==='flat'){const parents=new Set(Object.values(state.entities.task).filter(item=>!item.deleted).flatMap(item=>{const loc=field(item,'location') as {kind:string;id?:string}|undefined;return loc?.kind==='task'&&loc.id?[loc.id]:[];}));items=items.filter(item=>!parents.has(item.id));}
 for(const item of items){let keys:string[];
  if(kind==='project'){const root=taskContainerChain(state,item.id,new Map()).root;keys=[root?.kind==='project'?root.id!:'inbox'];}
  else if(kind==='tag')keys=item.tags.filter(id=>state.entities.tag[id]&&!state.entities.tag[id].deleted);else keys=['none'];
  if(kind==='tag'&&!keys.length)keys=['untagged'];
  if(kind==='due'){const due=String(field(item,'dueAt')??'').slice(0,10);keys=[!due?'noDue':due<today?'overdue':due===today?'today':due===tomorrow?'tomorrow':due<=weekEnd?'week':'later'];}
  for(const key of keys){if(!groups.has(key))groups.set(key,[]);groups.get(key)!.push(item);}
 }
 const dueOrder=['overdue','today','tomorrow','week','later','noDue'];
 const compare=(a:Item,b:Item)=>display.sort==='name'?compareText(String(field(a,'name')??''),String(field(b,'name')??'')):display.sort==='due'?compareText(String(field(a,'dueAt')??'9999'),String(field(b,'dueAt')??'9999')):0;
 return [...groups].sort(([a],[b])=>kind==='due'?dueOrder.indexOf(a)-dueOrder.indexOf(b):0).map(([key,list])=>{
  const labelKey=kind==='project'&&key==='inbox'?'ui_main_158':kind==='tag'&&key==='untagged'?'perspective.untagged':kind==='due'?`editor.bucket.${key}`:undefined;
  const title=kind==='project'&&key!=='inbox'?String(field(state.entities.project[key],'name')??key):kind==='tag'&&key!=='untagged'?String(field(state.entities.tag[key],'name')??key):'';
  const rows:PerspectiveGroup['rows']=[];
  const parentContext=(item:Item,ids:Set<string>)=>{const loc=field(item,'location') as {kind:string;id?:string}|undefined,parent=loc?.kind==='task'&&loc.id&&!ids.has(loc.id)?state.entities.task[loc.id]:undefined;return parent&&!parent.deleted?{parentName:String(field(parent,'name')??parent.id)}:{};};
  if(display.layout==='flat')return {key,title,labelKey,rows:[...list].sort(compare).map(item=>({item,depth:0,...parentContext(item,new Set())}))};
  const ids=new Set(list.map(item=>item.id)),children=new Map<string,Item[]>();
  for(const item of list){const loc=field(item,'location') as {kind:string;id?:string}|undefined,key=loc?.kind==='task'&&ids.has(loc.id!)?loc.id!:'';if(!children.has(key))children.set(key,[]);children.get(key)!.push(item);}
  const seen=new Set<string>();const walk=(key:string,depth:number)=>{for(const item of (children.get(key)??[]).sort(compare)){if(seen.has(item.id))continue;seen.add(item.id);rows.push({item,depth,...parentContext(item,ids)});if(!collapsed.has(item.id))walk(item.id,depth+1);}};walk('',0);
  return {key,title,labelKey,rows};
 });
}


// The same fixed scope used by the web to omit redundant folder ancestors.
export function perspectiveRuleScope(rules:Rules):PerspectiveSelection|null {
 const scope=rules.conditions.find(c=>'type' in c&&['folder','project','tag'].includes(c.type));
 return scope&&'id' in scope?{kind:scope.type as PerspectiveSelection['kind'],id:scope.id}:null;
}
export type PerspectiveSection={id:string;kind:'folder'|'group';name:string;depth:number;groupKey?:string};
export function perspectiveSections(state:State,groups:PerspectiveGroup[],scope:PerspectiveSelection|null):PerspectiveSection[] {
 type Node={folder?:Item;entries:Map<string,Node|{group:PerspectiveGroup}>};
 const tree:Node={entries:new Map()};
 for(const group of groups){
  let path=projectFolderPath(state,group.key);
  if(scope?.kind==='project'&&scope.id===group.key)path=[];
  else if(scope?.kind==='folder')path=path.slice(path.findIndex(f=>f.id===scope.id)+1);
  let node=tree;
  for(const folder of path){const key='folder:'+folder.id;let child=node.entries.get(key) as Node|undefined;if(!child){child={folder,entries:new Map()};node.entries.set(key,child);}node=child;}
  node.entries.set('project:'+group.key,{group});
 }
 const out:PerspectiveSection[]=[];
 const walk=(node:Node,depth:number)=>{for(const entry of node.entries.values()){
  if('group' in entry)out.push({id:'group:'+entry.group.key,kind:'group',name:entry.group.title,depth,groupKey:entry.group.key});
  else {out.push({id:'folder:'+entry.folder!.id,kind:'folder',name:String(field(entry.folder!,'name')??''),depth});walk(entry,depth+1);}
 }};walk(tree,0);return out;
}
export function perspectiveCounts(state:State,groups:PerspectiveGroup[]) {
 const ids=new Set(groups.flatMap(g=>g.rows.map(r=>r.item.id))),projects=new Set<string>();
 for(const id of ids){const root=taskContainerChain(state,id,new Map()).root;if(root?.kind==='project'&&root.id)projects.add(root.id);}
 return {taskCount:ids.size,projectCount:projects.size};
}
// Destination order follows the matched outline, independently of display sorting or folding.
export function perspectiveDestinations(state:State,items:Item[],groups?:PerspectiveGroup[]) {
 const shown=groups?new Set(groups.flatMap(g=>g.rows.map(r=>r.item.id))):null;
 const seen=new Set<string>(),out:{id:string;name:string;path:string}[]=[];
 for(const item of items){if(shown&&!shown.has(item.id))continue;const root=taskContainerChain(state,item.id,new Map()).root;if(root?.kind!=='project'||!root.id||seen.has(root.id))continue;
  seen.add(root.id);const project=state.entities.project[root.id];if(!project||project.deleted||['completed','dropped'].includes(taskStatus(project)))continue;
  const name=String(field(project,'name')??'');out.push({id:project.id,name,path:[...projectFolderPath(state,project.id).map(f=>String(field(f,'name')??'')),name].join(' › ')});
 }return out;
}
// Where a new action from a perspective goes by default, matching the web's perspectiveCreation: a project
// condition picks that project, a folder condition its first open project (folder tree order), anything else the inbox (null).
const openProject=(p:Item|undefined)=>!!p&&!p.deleted&&!['completed','dropped'].includes(taskStatus(p));
export function perspectiveDefaultProject(state:State,rules:Rules):string|null {
 const firstInFolder=(folderId:string,seen=new Set<string>()):string|null=>{
  if(seen.has(folderId))return null;seen.add(folderId);
  const children=sortSiblings([...Object.values(state.entities.project).filter(p=>openProject(p)&&field(p,'folderId')===folderId),...Object.values(state.entities.folder).filter(f=>!f.deleted&&field(f,'parentId')===folderId)]);
  for(const child of children){if(state.entities.project[child.id]===child)return child.id;const found=firstInFolder(child.id,seen);if(found)return found;}
  return null;
 };
 let out:string|null=null;
 const visit=(r:Rules)=>{if(r.match!=='all')return;for(const c of r.conditions){if('match' in c){visit(c);continue;}
  if(c.type==='project'&&openProject(state.entities.project[c.id]))out=c.id;
  else if(c.type==='folder'&&out===null)out=firstInFolder(c.id);}};
 visit(rules);return out;
}
