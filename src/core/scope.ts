import type { Item, State } from './types';
import { folderDescendants, tagDescendants, taskContainerChain } from './state';
const field=(item:Item,key:string)=>item.fields[key]?.value;
// task (only with kind 'project'): narrow to one action and everything under it, e.g. focus on a parent action.
export type PerspectiveSelection={kind:'folder'|'project'|'tag';id:string;task?:string};
// True when the action is task or sits (at any depth) under it.
function underTask(state:State,item:Item,task:string):boolean{
 const seen=new Set<string>();let cursor:Item|undefined=item;
 while(cursor&&!seen.has(cursor.id)){if(cursor.id===task)return true;seen.add(cursor.id);const loc=field(cursor,'location') as {kind?:string;id?:string}|undefined;cursor=loc?.kind==='task'&&loc.id?state.entities.task[loc.id]:undefined;}
 return false;
}
// Scope intersects the perspective result; it never injects tasks excluded by its rules.
export function filterPerspectiveScope(state:State,tasks:Item[],scope:PerspectiveSelection|null):Item[]{
 if(!scope)return tasks;
 const target=state.entities[scope.kind][scope.id];if(!target||target.deleted)return [];
 const descendants=scope.kind==='folder'?folderDescendants(state,scope.id):scope.kind==='tag'?tagDescendants(state,scope.id):null;
 return tasks.filter(item=>{
  if(scope.kind==='tag')return item.tags.some(id=>descendants!.has(id));
  const root=taskContainerChain(state,item.id,new Map()).root;if(root?.kind!=='project')return false;
  if(scope.kind==='project')return root.id===scope.id&&(!scope.task||underTask(state,item,scope.task));
  return descendants!.has(String(field(state.entities.project[root.id!]??{fields:{}} as Item,'folderId')??''));
 });
}
export function projectFolderPath(state:State,projectId:string):Item[]{
 const path:Item[]=[],seen=new Set<string>();let id=field(state.entities.project[projectId]??{fields:{}} as Item,'folderId');
 while(typeof id==='string'&&!seen.has(id)){seen.add(id);const folder=state.entities.folder[id];if(!folder||folder.deleted)break;path.unshift(folder);id=field(folder,'parentId');}
 return path;
}
