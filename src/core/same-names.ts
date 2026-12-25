import { filterPerspectiveScope } from './scope';
import type { Item, State } from './types';

export type SameName={entity:'tag'|'project'|'folder';name:string;rows:{id:string;moved:boolean;count:number}[]};
const nameOf=(item:Item)=>String(item.fields.name?.value??'').trim();

/** After a move: tags, projects and folders whose name exists on both sides. `moved` lists the ids that came from iCloud.
 *  Nothing is merged; the user decides. */
export function sameNames(state:State,moved:string[]):SameName[] {
 const fromICloud=new Set(moved),live=Object.values(state.entities.task).filter(t=>!t.deleted),out:SameName[]=[];
 for(const entity of ['tag','project','folder'] as const){
  const groups=new Map<string,Item[]>();
  for(const item of Object.values(state.entities[entity])){const name=nameOf(item);if(item.deleted||!name)continue;const group=groups.get(name);if(group)group.push(item);else groups.set(name,[item]);}
  for(const [name,items] of groups){
   if(!items.some(i=>fromICloud.has(i.id))||!items.some(i=>!fromICloud.has(i.id)))continue;
   out.push({entity,name,rows:items.map(i=>({id:i.id,moved:fromICloud.has(i.id),
    count:entity==='tag'?live.filter(t=>t.tags.includes(i.id)).length:filterPerspectiveScope(state,live,{kind:entity,id:i.id}).length}))
    .sort((a,b)=>Number(b.moved)-Number(a.moved)||(a.id<b.id?-1:1))});
  }
 }
 return out;
}
