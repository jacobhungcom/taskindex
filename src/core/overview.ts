import { taskAvailability } from './availability';
import { compactProjects, tagDescendants } from './state';
import type { Item, State, TaskView } from './types';
import { reviewProjects, type ReviewRow } from './review';

const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
const value=(item:Item,key:string)=>item.fields[key]?.value;
type Counts={remaining:number;available:number;overdue?:number;dueSoon?:number;flagged?:number;nextAction?:{id:string;name:string}};
type ProjectRow=Counts&{id:string;name:string;folderPath?:string;status:string;kind?:string;dueAt?:string};
type TagRow={id:string;name:string;parentId?:string;status?:string;available:number};
type DetailRow={id:string;name:string;dueAt?:string;projectName?:string;parentName?:string};
type Result={now:string;inbox?:Counts;projects:ProjectRow[];tags?:TagRow[];due?:DetailRow[];flagged?:DetailRow[];reviewDue?:number;review?:ReviewRow[]};

export function overview(state:State,{now,soonBefore,projectId,details=false,activeOnly=false}:{now:string;soonBefore:string;projectId?:string;details?:boolean;activeOnly?:boolean}):Result {
 const projects=compactProjects(state).filter(row=>(!projectId||row.id===projectId)&&(!row.status||row.status==='active'||row.status==='onHold'));
 projects.sort((a,b)=>cmp(String(a.folderPath??''),String(b.folderPath??''))||cmp(String(state.entities.project[String(a.id)]?.fields.rank?.value??''),String(state.entities.project[String(b.id)]?.fields.rank?.value??''))||cmp(String(a.id),String(b.id)));
 const rows:ProjectRow[]=projects.map(row=>{
  const result:ProjectRow={id:String(row.id),name:String(row.name),status:String(row.status??'active'),remaining:0,available:0};
  for(const key of ['folderPath','kind','dueAt'] as const)if(row[key]!=null)result[key]=String(row[key]);
  return result;
 });
 const rowById=new Map(rows.map(row=>[row.id,row]));
 const inbox:Counts={remaining:0,available:0};
 const {availability,leaves,children}=taskAvailability(state,{now,projectIds:new Set(rowById.keys())});
 const dueRows:DetailRow[]=[],flaggedRows:DetailRow[]=[];
 const detail=(item:Item,project?:Item):DetailRow=>{
  const row:DetailRow={id:item.id,name:String(value(item,'name')??'')};
  const due=value(item,'dueAt');if(typeof due==='string')row.dueAt=due;
  if(project)row.projectName=String(value(project,'name')??'');
  const location=value(item,'location') as TaskView['location'];
  if(location?.kind==='task'){const parent=state.entities.task[location.id];if(parent)row.parentName=String(value(parent,'name')??'');}
  return row;
 };
 const count=(target:Counts,item:Item,isAvailable:boolean,project?:Item)=>{
  target.remaining++;
  if(isAvailable)target.available++;
  const due=value(item,'dueAt');
  if(typeof due==='string'&&due<soonBefore){
   if(due<now)target.overdue=(target.overdue??0)+1;
   else target.dueSoon=(target.dueSoon??0)+1;
   if(details)dueRows.push(detail(item,project));
  }
  if(value(item,'flagged')===true){target.flagged=(target.flagged??0)+1;if(details)flaggedRows.push(detail(item,project));}
  if(isAvailable&&!target.nextAction)target.nextAction={id:item.id,name:String(value(item,'name')??'')};
 };
 const availableIds=new Set<string>();
 const walk=(key:string,target:Counts,project?:Item,seen=new Set<string>()):void=>{
  for(const item of children.get(key)??[]){
   if(seen.has(item.id)||!availability.has(item.id))continue;seen.add(item.id);
   if(leaves.has(item.id)){
    const can=availability.get(item.id)==='available';
    count(target,item,can,project);if(can)availableIds.add(item.id);
   }else walk(`task:${item.id}`,target,project,seen);
  }
 };
 if(!projectId)walk('inbox',inbox);
 for(const row of rows){
  const project=state.entities.project[row.id];walk(`project:${row.id}`,row,project);
  if(value(project,'kind')==='singleActions')delete row.nextAction;
 }
 const result:Result={now,projects:activeOnly?rows.filter(row=>row.overdue||row.dueSoon||row.flagged):rows};
 if(details){
  result.due=dueRows.sort((a,b)=>cmp(a.dueAt!,b.dueAt!)||cmp(a.id,b.id));
  result.flagged=flaggedRows;
 }
 if(!projectId){
  result.inbox=inbox;
  const review=reviewProjects(state,now.slice(0,10));
  result.reviewDue=review.length;
  if(details)result.review=review;
 }
 if(!projectId&&!activeOnly){
  result.tags=Object.values(state.entities.tag).filter(tag=>!tag.deleted).sort((a,b)=>cmp(a.id,b.id)).map(tag=>{
   const row:TagRow={id:tag.id,name:String(value(tag,'name')??''),available:0};
   const parent=value(tag,'parentId'),status=value(tag,'status');
   if(typeof parent==='string')row.parentId=parent;
   if(typeof status==='string'&&status!=='active')row.status=status;
   const family=tagDescendants(state,tag.id);
   for(const id of availableIds)if(state.entities.task[id].tags.some(tagId=>family.has(tagId)))row.available++;
   return row;
  });
 }
 return result;
}
