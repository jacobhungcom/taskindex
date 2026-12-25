import type { Item, State } from './types';
import { taskContainerChain, taskStatus } from './state';
import { sortSiblings } from './rank';
const field=(i:Item,k:string)=>i.fields[k]?.value;
// Shared by web and iPhone so both match the same tasks: name or note contains the query, case-insensitive.
export function searchItems(items:Item[],query:string):{active:Item[];deleted:Item[]} {
 const q=query.trim().toLocaleLowerCase();if(!q)return {active:[],deleted:[]};
 const found=items.filter(item=>['name','note'].some(k=>String(field(item,k)??'').toLocaleLowerCase().includes(q)));
 return {active:found.filter(x=>!x.deleted),deleted:found.filter(x=>x.deleted)};
}
export type SearchGroup={id:string;kind:'inbox'|'project';path:string;taskIds:string[]};
// Live results grouped by their top container (inbox or project), inbox first, then projects in library order.
// 'remaining' hides completed and dropped tasks.
export function searchGroups(state:State,query:string,option:'remaining'|'everything',inboxLabel:string):SearchGroup[] {
 const memo=new Map<string,ReturnType<typeof taskContainerChain>>(),groups=new Map<string,SearchGroup>();
 const tasks=sortSiblings(searchItems(Object.values(state.entities.task),query).active.filter(i=>option==='everything'||!['completed','dropped'].includes(taskStatus(i))));
 const folderPath=(id:unknown,depth=0):string[]=>{const f=typeof id==='string'?state.entities.folder[id]:undefined;return f&&depth<10?[...folderPath(field(f,'parentId'),depth+1),String(field(f,'name')??'')]:[];};
 for(const task of tasks){
  const root=taskContainerChain(state,task.id,memo).root;
  const project=root?.kind==='project'&&root.id?state.entities.project[root.id]:undefined;
  const key=project?project.id:'inbox';
  if(!groups.has(key))groups.set(key,project?{id:project.id,kind:'project',path:[...folderPath(field(project,'folderId')),String(field(project,'name')??'')].join(' › '),taskIds:[]}:{id:'inbox',kind:'inbox',path:inboxLabel,taskIds:[]});
  groups.get(key)!.taskIds.push(task.id);
 }
 const order=new Map(libraryOrder(state).map((id,index)=>[id,index]));
 return [...groups.values()].sort((a,b)=>(a.kind==='inbox'?-1:order.get(a.id)??1e9)-(b.kind==='inbox'?-1:order.get(b.id)??1e9));
}
function libraryOrder(state:State):string[] {
 const out:string[]=[],live=(entity:'project'|'folder')=>Object.values(state.entities[entity]).filter(i=>!i.deleted);
 const walk=(parent:string|null,depth:number)=>{if(depth>10)return;for(const i of sortSiblings([...live('folder').filter(f=>(field(f,'parentId')??null)===parent),...live('project').filter(p=>(field(p,'folderId')??null)===parent)])){if(state.entities.folder[i.id]===i)walk(i.id,depth+1);else out.push(i.id);}};
 walk(null,0);return out;
}
