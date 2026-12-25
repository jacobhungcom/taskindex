import { sortSiblings } from './rank';
import { compactProjects, folderDescendants, tagDescendants, taskStatus } from './state';
import type { Item, State, TaskView } from './types';

const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0;
const value=(item:Item,key:string)=>item.fields[key]?.value;
const statusLabel:Record<string,string>={onHold:'暫停',completed:'已完成',dropped:'已放棄'};

// One markdown section per project: unfinished tasks in outline order, two spaces per level.
// With tagId, only tagged tasks (child tags included) are listed flat, with their parent path, and the inbox gets its own section.
export function projectReport(state:State,{now,projectIds,folderId,tagId}:{now:string;projectIds?:string[];folderId?:string;tagId?:string}):string {
 if(!projectIds?.length&&!folderId&&!tagId)throw new Error('projectIds, folderId, or tagId is required');
 const rows=new Map(compactProjects(state).map(row=>[String(row.id),row]));
 const open=(row:Record<string,unknown>)=>!row.status||row.status==='active'||row.status==='onHold';
 const rank=(id:string)=>String(value(state.entities.project[id],'rank')??'');
 const byOutline=(a:string,b:string)=>cmp(String(rows.get(a)!.folderPath??''),String(rows.get(b)!.folderPath??''))||cmp(rank(a),rank(b))||cmp(a,b);
 let ids:string[]|null=null;
 if(projectIds?.length){
  ids=[];
  for(const id of projectIds){if(!rows.has(id))throw new Error(`Unknown project: ${id}`);if(!ids.includes(id))ids.push(id);}
 }
 if(folderId){
  const folders=folderDescendants(state,folderId);
  if(!folders.size)throw new Error(`Unknown folder: ${folderId}`);
  const inFolder=[...rows.values()].filter(row=>folders.has(String(row.folderId??''))&&open(row)).map(row=>String(row.id)).sort(byOutline);
  ids=ids?ids.filter(id=>inFolder.includes(id)):inFolder;
 }
 const tags=tagId?tagDescendants(state,tagId):null;
 if(tags&&!tags.size)throw new Error(`Unknown tag: ${tagId}`);
 const children=new Map<string,Item[]>();
 for(const item of Object.values(state.entities.task)){
  if(item.deleted)continue;
  const location=value(item,'location') as TaskView['location'];
  if(!location)continue;
  const key=location.kind==='inbox'?'inbox':`${location.kind}:${location.id}`;
  const group=children.get(key)??[];group.push(item);children.set(key,group);
 }
 const day=(date:string)=>`${Number(date.slice(5,7))}/${Number(date.slice(8,10))}`;
 const suffix=(item:Item,status:string)=>{
  const due=value(item,'dueAt');
  return `${statusLabel[status]?` · ${statusLabel[status]}`:''}${typeof due==='string'?` · ${day(due)}${due<now?' ⚠️':''}`:''}`;
 };
 const taskLines=(key:string)=>{
  const lines:string[]=[],seen=new Set<string>();
  const walk=(key:string,path:string[])=>{
   for(const item of sortSiblings(children.get(key)??[])){
    const status=taskStatus(item);
    if(seen.has(item.id)||status==='completed'||status==='dropped')continue;seen.add(item.id);
    const name=String(value(item,'name')??'').trim();
    if(!tags)lines.push(`${'  '.repeat(path.length)}- ${name}${suffix(item,status)}`);
    else if(item.tags.some(id=>tags.has(id)))lines.push(`- ${name}${path.length?`（${path.join(' › ')}）`:''}${suffix(item,status)}`);
    walk(`task:${item.id}`,[...path,name]);
   }
  };
  walk(key,[]);
  return lines;
 };
 const section=(title:string,lines:string[])=>[title,...(lines.length?lines:['（沒有未完成任務）'])].join('\n');
 const projectTitle=(id:string)=>{
  const row=rows.get(id)!,status=String(row.status??'active');
  return `**${String(row.name).trim()}${row.folderPath?`（${String(row.folderPath).split('/').map(part=>part.trim()).join('／')}）`:''}**${statusLabel[status]?` · ${statusLabel[status]}`:''}`;
 };
 if(!tags)return ids!.map(id=>section(projectTitle(id),taskLines(`project:${id}`))).join('\n\n');
 const sections:string[]=[];
 if(!ids){
  const inbox=taskLines('inbox');
  if(inbox.length)sections.push(section('**收件匣**',inbox));
 }
 for(const id of ids??[...rows.values()].filter(open).map(row=>String(row.id)).sort(byOutline)){
  const lines=taskLines(`project:${id}`);
  if(lines.length)sections.push(section(projectTitle(id),lines));
 }
 return sections.length?sections.join('\n\n'):'（沒有帶這個標籤的未完成任務）';
}
