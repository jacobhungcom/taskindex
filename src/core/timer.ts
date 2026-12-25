import { placementRank } from './placement';
import { rankSequence } from './rank';
import { taskContainerChain, taskStatus } from './state';
import { tagKind } from './tags';
import { isTimerUrl, MAX_URL_LENGTH, urlParam } from './url';
import { canCreateTag } from './task-detail';
import type { Op, State } from './types';

// Start a Stepwise sequence from a task. The link lives on a timer tag, set once; a task
// carrying that tag gets a start button. The task's name is added when the link is built and never stored.
const nameOf=(item:{fields:Record<string,{value:unknown}|undefined>}|undefined)=>String(item?.fields.name?.value??'').trim();
/** What Stepwise records: "project:task", or "Inbox:task" (always English) outside a project. A subtask uses its top project. */
export function timerNote(state:State,taskId:string):string {
 const root=taskContainerChain(state,taskId,new Map()).root;
 return `${root?.kind==='project'&&nameOf(state.entities.project[root.id])||'Inbox'}:${nameOf(state.entities.task[taskId])}`;
}
/** The link to open for a task. A note the user typed into the link is kept as is. */
export function timerStartUrl(state:State,taskId:string,url:string):string {
 if(!isTimerUrl(url)||urlParam(url,'note'))return url;
 const [base,...rest]=url.split('#'),at=base.indexOf('?');
 const kept=base.slice(at+1).split('&').filter(part=>part&&!/^note(=|$)/i.test(part));
 // A lone surrogate (half an emoji) makes encodeURIComponent throw.
 const encode=(text:string)=>encodeURIComponent(text.replace(/\p{Surrogate}/gu,''));
 const build=(note:string)=>`${base.slice(0,at)}?${[...kept,`note=${encode(note)}`].join('&')}${rest.length?`#${rest.join('#')}`:''}`;
 // Keep the whole link within the length every link here is allowed to have.
 let note=[...timerNote(state,taskId)],full=build(note.join(''));
 while(full.length>MAX_URL_LENGTH&&note.length){note=note.slice(0,-Math.max(1,Math.ceil((full.length-MAX_URL_LENGTH)/12)));full=build(note.join(''));}
 return full;
}
/** A timer tag's link: its own, or the nearest parent timer tag's (the kind is inherited the same way). */
export function tagTimerUrl(state:State,tagId:string):string|null {
 const seen=new Set<string>();
 for(let id:unknown=tagId;typeof id==='string'&&!seen.has(id)&&tagKind(state,id)==='timer';){
  seen.add(id);const tag=state.entities.tag[id];if(!tag||tag.deleted)break;
  const url=tag.fields.timerUrl?.value;if(isTimerUrl(url))return url;
  id=tag.fields.parentId?.value;
 }
 return null;
}
export type TaskTimer={id:string;name:string;url:string};
/** What an unfinished task can start: one entry per timer tag, then its own link when that is a Stepwise link (id "link", no name). */
export function taskTimers(state:State,taskId:string):TaskTimer[] {
 const task=state.entities.task[taskId];
 if(!task||task.deleted||['completed','dropped'].includes(taskStatus(task)))return [];
 const out:TaskTimer[]=[],seen=new Set<string>();
 const add=(id:string,name:string,url:string)=>{if(seen.has(url))return;seen.add(url);out.push({id,name,url:timerStartUrl(state,taskId,url)});};
 for(const id of task.tags){const tag=state.entities.tag[id];if(!tag||tag.deleted||tag.fields.status?.value==='dropped')continue;const url=tagTimerUrl(state,id);if(url)add(id,nameOf(tag),url);}
 const own=task.fields.url?.value;if(isTimerUrl(own))add('link','',own);
 return out;
}
/** Every task that can start a timer, for list rows. */
export function allTaskTimers(state:State):Record<string,TaskTimer[]> {
 const out:Record<string,TaskTimer[]>={},tags=new Set(Object.keys(state.entities.tag).filter(id=>tagTimerUrl(state,id)));
 for(const task of Object.values(state.entities.task)){
  if(!isTimerUrl(task.fields.url?.value)&&!task.tags.some(id=>tags.has(id)))continue;
  const timers=taskTimers(state,task.id);if(timers.length)out[task.id]=timers;
 }
 return out;
}
/** The sequence a start link names, in capitals as Stepwise writes it. */
export const timerSequenceId=(url:unknown):string|null=>isTimerUrl(url)?urlParam(url,'id')!.toUpperCase():null;
/** Sequences that already have their own timer tag; "add from Stepwise" does not offer them again. */
export function taggedSequences(state:State):string[] {
 const out=new Set<string>();
 for(const tag of Object.values(state.entities.tag)){const id=!tag.deleted&&tagKind(state,tag.id)==='timer'?timerSequenceId(tag.fields.timerUrl?.value):null;if(id)out.add(id);}
 return [...out];
}
export type StepwiseSequence={id:string;name:string;tagId:string};
/** One timer tag per picked Stepwise sequence, at the end of the top level and in the given order. A name in use gets a number. */
export function timerTagOps(state:State,sequences:StepwiseSequence[]):Op[] {
 const have=new Set(taggedSequences(state)),used=new Set<string>(),picked:{tagId:string;name:string;url:string}[]=[];
 for(const {id,name:raw,tagId} of sequences){
  const url=`stepwise://start?id=${id.toUpperCase()}`;
  if(!isTimerUrl(url)||have.has(id.toUpperCase()))continue;
  // "›" separates tag levels, so a tag name cannot hold it.
  const base=raw.replace(/›/g,'>').trim()||'Stepwise';
  let name=base;for(let n=2;used.has(name.toLowerCase())||!canCreateTag(state,name);n++)name=`${base} ${n}`;
  have.add(id.toUpperCase());used.add(name.toLowerCase());picked.push({tagId,name,url});
 }
 if(!picked.length)return [];
 const first=placementRank(state,{entity:'tag',id:picked[0].tagId,container:null}),ranks=first?[first,...rankSequence(picked.length-1,first)]:[];
 return picked.map(({tagId,name,url},i)=>({op:'create',entity:'tag',id:tagId,fields:{name,status:'active',kind:'timer',timerUrl:url,...(ranks[i]?{rank:ranks[i]}:{})}}));
}
