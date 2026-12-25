import type { AvailabilityResult } from './availability';
import { destinationCandidates } from './more';
import { folderDescendants, taskStatus } from './state';
import type { Item, State } from './types';

export type ScopeCounts={available:number;remaining:number};

// 剩餘任務裡要數的：counted＝「可行 · 剩餘」數的（樹狀清單只數葉節點），visited＝清單上所有剩餘任務（含有子任務的母任務）。
function scopeTasks(state:State,result:AvailabilityResult,view:string):{counted:string[];visited:string[]}|null {
 const counted:string[]=[],visited:string[]=[];
 if(view==='flagged'||view.startsWith('tag:')){
  for(const item of destinationCandidates(state,view))if(result.availability.has(item.id)){counted.push(item.id);visited.push(item.id);}
  return {counted,visited};
 }
 let roots:string[];
 if(view==='inbox')roots=['inbox'];
 else if(view.startsWith('project:'))roots=[view];
 else if(view.startsWith('folder:')){
  const folders=folderDescendants(state,view.slice(7));
  roots=Object.values(state.entities.project).filter(p=>!p.deleted&&folders.has(String(p.fields.folderId?.value))).map(p=>`project:${p.id}`);
 }else return null;
 const seen=new Set<string>();
 const walk=(key:string):void=>{
  for(const item of result.children.get(key)??[]){
   if(seen.has(item.id)||!result.availability.has(item.id))continue;seen.add(item.id);visited.push(item.id);
   if(result.leaves.has(item.id))counted.push(item.id);else walk(`task:${item.id}`);
  }
 };
 roots.forEach(walk);
 return {counted,visited};
}

// 標頭的「可行 N · 剩餘 N」。跟 overview 同一套可用性算法：
// 樹狀清單（收件匣、專案、資料夾）只數剩餘的葉節點；平面清單（標籤、旗標）數清單上每個剩餘任務。
// 其他畫面（搜尋、已完成、已刪除、衝突、日曆、自訂檢視）回傳 null，沿用「N 個項目」。
export function scopeCounts(state:State,result:AvailabilityResult,view:string):ScopeCounts|null {
 const tasks=scopeTasks(state,result,view);if(!tasks)return null;
 const counts:ScopeCounts={available:0,remaining:tasks.counted.length};
 for(const id of tasks.counted)if(result.availability.get(id)==='available')counts.available++;
 return counts;
}

// 逾期：到期日早於 now（浮動時間）、狀態進行中的任務。
export const isOverdue=(item:Item|undefined,now:string)=>!!item&&!item.deleted&&taskStatus(item)==='active'&&typeof item.fields.dueAt?.value==='string'&&String(item.fields.dueAt.value)<now;
export const overdueCount=(state:State,ids:Iterable<string>,now:string)=>{let n=0;for(const id of ids)if(isOverdue(state.entities.task[id],now))n++;return n;};
// 標頭的「逾期 N」：清單上所有剩餘任務裡逾期的（母任務本身逾期也算）。不支援的畫面回傳 null。
export function scopeOverdue(state:State,result:AvailabilityResult,view:string,now:string):number|null {
 const tasks=scopeTasks(state,result,view);
 return tasks?overdueCount(state,tasks.visited,now):null;
}
