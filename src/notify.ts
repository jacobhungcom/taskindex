import { publicAppOrigin } from './config';
import { APP_NAME } from './brand';
import type { SecurityNotice } from './auth/security';
import { CALENDAR_TIMEZONE } from './ical';
import { taskStatus, taskContainerChain } from './core/state';
import type { Item, State } from './core/types';
export interface QuietHours { enabled: boolean; start: string; end: string }
export interface DueTask { id: string; name: string; dueAt: string; url?: string; projectPath: string; repeating: boolean }
export interface Candidate { task: DueTask; at: number }
const field = (item: Item, key: string) => item.fields[key]?.value;
const formatters = new Map<string, Intl.DateTimeFormat>();
const format = (ms: number, zone = CALENDAR_TIMEZONE) => {
 let formatter=formatters.get(zone);
 if(!formatter){formatter=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});formatters.set(zone,formatter);}
 return formatter.format(new Date(ms)).replace(' ','T');
};
export function localInstant(value: string, zone = CALENDAR_TIMEZONE): number {
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return NaN;
 const wall=Date.parse(value+':00Z');if(!Number.isFinite(wall))return NaN;
 let instant=wall;
 for(let i=0;i<4;i++){const next=wall-(Date.parse(format(instant,zone)+'Z')-instant);if(next===instant)break;instant=next;}
 return format(instant,zone).slice(0,16)===value?instant:NaN;
}
export function quietUntil(at: number, quiet: QuietHours): number {
 if(!quiet.enabled||quiet.start===quiet.end)return at;
 const local=format(at),time=local.slice(11,16),overnight=quiet.start>quiet.end;
 if(!(overnight?time>=quiet.start||time<quiet.end:time>=quiet.start&&time<quiet.end))return at;
 let day=local.slice(0,10);
 if(overnight&&time>=quiet.start)day=new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10);
 return localInstant(day+'T'+quiet.end);
}
export function dueCandidates(state:State,enabledAt:number,quiet:QuietHours,excluded:Set<string>,publicUrl?:string):Candidate[]{
 const origin=publicAppOrigin(publicUrl);
 const containers=new Map<string, ReturnType<typeof taskContainerChain>>();
 return Object.values(state.entities.task).flatMap(item=>{
  const dueAt=field(item,'dueAt');if(item.deleted||taskStatus(item)!=='active'||typeof dueAt!=='string'||excluded.has(occurrenceKey(item.id,dueAt)))return [];
  const due=localInstant(dueAt);if(!Number.isFinite(due)||due<enabledAt)return [];
  const chain=taskContainerChain(state,item.id,containers),root=chain.root;
  const parts:string[]=[],seen=new Set<string>();let cursor=root?.kind==='project'?state.entities.project[root.id]:undefined;
  if(cursor){parts.unshift(String(field(cursor,'name')??''));let folder=field(cursor,'folderId');while(typeof folder==='string'&&!seen.has(folder)&&state.entities.folder[folder]){seen.add(folder);cursor=state.entities.folder[folder];parts.unshift(String(field(cursor,'name')??''));folder=field(cursor,'parentId');}}
  // Keep ancestor task names in the same order as the web breadcrumb.
  const ancestors:string[]=[];let loc=field(item,'location') as {kind?:string;id?:string}|undefined;seen.clear();
  while(loc?.kind==='task'&&loc.id&&!seen.has(loc.id)&&state.entities.task[loc.id]){seen.add(loc.id);const parent=state.entities.task[loc.id];ancestors.unshift(String(field(parent,'name')??''));loc=field(parent,'location') as typeof loc;}
  const task:DueTask={id:item.id,name:String(field(item,'name')??''),dueAt,...(origin?{url:`${origin}/app/#/${root?.kind==='project'?`project/${encodeURIComponent(root.id)}/task/${encodeURIComponent(item.id)}`:`task/${encodeURIComponent(item.id)}`}`} : {}),projectPath:[...(parts.length?parts:['收件匣']),...ancestors].join(' / '),repeating:!!field(item,'repeat')};
  return [{task,at:quietUntil(due,quiet)}];
 }).sort((a,b)=>a.at-b.at||(a.task.id<b.task.id?-1:1));
}
export const occurrenceKey=(id:string,due:string)=>JSON.stringify([id,due]);
export function notificationPayload(tasks:DueTask[]|null,now:number){
 const local=format(now),offset=(Date.parse(local+'Z')-Math.floor(now/1000)*1000)/60000;
 const sentAt=local+(offset>=0?'+':'-')+String(Math.floor(Math.abs(offset)/60)).padStart(2,'0')+':'+String(Math.abs(offset)%60).padStart(2,'0');
 return tasks?{type:'due',sentAt,timezone:CALENDAR_TIMEZONE,tasks,text:'⏰ 到期：\n'+tasks.map(t=>`- ${t.dueAt.slice(11)} ${t.name}（${t.projectPath}）`).join('\n')}:{type:'test',sentAt,text:`${APP_NAME} 測試通知`};
}

export function securityPayload(event:SecurityNotice,now:number){
 const lines=[`${APP_NAME} 安全通知：${event.type==='new_device'?'新裝置登入':event.label}`,`時間：${event.at.replace('T',' ')}`];
 if(event.device?.name||event.device?.ua)lines.push(`${event.type==='admin_token_created'?'管理員建立':'裝置'}：${event.device?.name??''}${event.device?.ua?`（${event.device.ua}）`:''}`);
 if(event.method)lines.push(`方式：${event.method}`);
 const location=[event.location?.country,event.location?.city||event.location?.region].filter(Boolean).join(' ');
 if(location||event.network)lines.push(`位置：${location}${event.network?`（${event.network}）`:''}`);
 if(event.ip)lines.push(`IP：${event.ip}`);
 if(event.url)lines.push(`不是你？到 ${event.url} 作廢`);
 return {type:'security',sentAt:new Date(now).toISOString(),text:lines.join('\n'),event};
}
