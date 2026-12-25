import type { Item } from './types';
import { taskStatus } from './state';
import type { AvailabilityResult } from './availability';
export type ViewOption = 'firstAvailable'|'available'|'remaining'|'everything';
export function filterViewTasks(items:Item[], result:AvailabilityResult, option:ViewOption, tree:boolean, parentOf:(item:Item)=>string|undefined):Item[] {
  if(option==='everything')return items.filter(item=>!item.deleted);
  const remaining=(item:Item)=>!item.deleted&&['active','onHold'].includes(taskStatus(item));
  if(option==='remaining')return items.filter(remaining);
  const included=new Set(items.filter(item=>remaining(item)&&(option==='available'?result.availability.get(item.id)==='available':result.firstAvailable.has(item.id))).map(item=>item.id));
  if(tree){const byId=new Map(items.map(item=>[item.id,item]));for(const id of [...included]){let cursor=byId.get(id),seen=new Set<string>([id]);while(cursor){const parent=parentOf(cursor);if(!parent||seen.has(parent))break;seen.add(parent);const ancestor=byId.get(parent);if(!ancestor)break;included.add(parent);cursor=ancestor;}}}
  return items.filter(item=>included.has(item.id));
}
