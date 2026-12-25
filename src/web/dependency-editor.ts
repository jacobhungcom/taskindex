// Task detail: predecessors and successors, both editable (one FS/SS/FF/SF select, lag days, remove).
// New links start as finish-to-start. Checks and loops come from the shared core.
import type { Item, State } from '../core/types';
import { taskStatus, taskContainerChain } from '../core/state';
import { dependencyCycle, dependents, taskDependencyChecks, type Dependency, type DependencyCheck } from '../core/dependencies';
import { MAX_DEPENDENCIES, MAX_LAG_DAYS } from '../core/dependency-shape';
import { field, pickerMatches } from './view-logic';
import { sortSiblings } from '../core/rank';
import { getLanguage, t } from './i18n';
import { esc } from './html';
import { icon } from './icons';

const name=(item:Item|undefined)=>String(item?field(item,'name')??'':'');
const day=(value:string)=>new Intl.DateTimeFormat(getLanguage()==='en'?'en-US':'zh-TW',{month:'numeric',day:'numeric'}).format(new Date(`${value}T12:00`));
// "完成後 2 天開始" / "Start 2 days after finish": the predecessor's end, the gap (negative = before), the successor's end.
// The PMP code (FS+2d) goes in the hover text only.
const ev=(c:string)=>t(c==='F'?'dependency.finish':'dependency.start');
export const dependencyText=(dep:Pick<Dependency,'type'|'lagDays'>)=>t(dep.lagDays>0?'dependency.phraseAfter':dep.lagDays<0?'dependency.phraseBefore':'dependency.phraseZero',{pred:ev(dep.type[0]),succ:ev(dep.type[1]),days:Math.abs(dep.lagDays)});
const pmp=(dep:Pick<Dependency,'type'|'lagDays'>)=>`${dep.type}${dep.lagDays?`${dep.lagDays>0?'+':''}${dep.lagDays}d`:''}`;
function projectPath(state:State,item:Item,memo:Map<string,unknown>){const root=taskContainerChain(state,item.id,memo as never).root;return root?.kind==='project'&&root.id?name(state.entities.project[root.id]):t('ui_main_012');}

export type PredecessorChoice={id:string;name:string;path:string;depth:number;own:boolean;done:boolean};
// Tasks that can become a predecessor (live, not dropped, not already linked, not closing a loop).
// Empty search: only this project's (or the inbox's) open tasks, in outline order and indented.
// Typing: matches in this project first (completed ones too), then other projects' open tasks; at most 40 rows.
export function predecessorChoices(state:State,item:Item,query:string):PredecessorChoice[] {
 const linked=new Set(taskDependencyChecks(state,item).map(d=>d.taskId)),memo=new Map(),searching=query.trim().length>0;
 const rootKey=(task:Item)=>{const root=taskContainerChain(state,task.id,memo as never).root;return root?.kind==='project'?`project:${root.id}`:'inbox';};
 const own=rootKey(item),children=new Map<string,Item[]>();
 for(const task of Object.values(state.entities.task)){if(task.deleted)continue;const loc=field(task,'location') as {kind?:string;id?:string}|undefined;const key=loc?.kind==='inbox'||!loc?'inbox':`${loc.kind}:${loc.id}`;const list=children.get(key)??[];list.push(task);children.set(key,list);}
 const usable=(task:Item,allowDone:boolean)=>task.id!==item.id&&!linked.has(task.id)&&taskStatus(task)!=='dropped'&&(allowDone||taskStatus(task)!=='completed');
 const out:PredecessorChoice[]=[],limit=40;
 const offer=(task:Item,depth:number,own:boolean)=>{if(out.length>=limit||dependencyCycle(state,item.id,[...linked,task.id]))return;out.push({id:task.id,name:name(task),path:projectPath(state,task,memo),depth,own,done:taskStatus(task)==='completed'});};
 // This project, outline order. A collapsed match keeps its depth so the hierarchy still reads.
 const walk=(key:string,depth:number,seen:Set<string>)=>{for(const task of sortSiblings(children.get(key)??[])){if(seen.has(task.id))continue;seen.add(task.id);if(usable(task,searching)&&(!searching||pickerMatches(name(task),query)))offer(task,depth,true);walk(`task:${task.id}`,depth+1,seen);}};
 walk(own,0,new Set());
 if(!searching)return out;
 const others=Object.values(state.entities.task).filter(task=>!task.deleted&&usable(task,false)&&rootKey(task)!==own&&pickerMatches(`${name(task)} ${projectPath(state,task,memo)}`,query))
  .map(task=>({task,path:projectPath(state,task,memo)})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:name(a.task)<name(b.task)?-1:1);
 for(const {task} of others)offer(task,0,false);
 return out;
}
export function addPredecessor(state:State,item:Item,predecessorId:string,type:'FS'|'SS'='FS'):{value:Dependency[]}|{error:string} {
 const current=taskDependencyChecks(state,item).map(({taskId,type,lagDays})=>({taskId,type,lagDays}));
 if(current.length>=MAX_DEPENDENCIES)return {error:t('dependency.tooMany',{max:MAX_DEPENDENCIES})};
 if(current.some(d=>d.taskId===predecessorId&&d.type===type))return {value:current};
 const cycle=dependencyCycle(state,item.id,[...current.map(d=>d.taskId),predecessorId]);
 if(cycle)return {error:t('dependency.loop',{tasks:cycle.map(id=>name(state.entities.task[id])||id).join(' → ')})};
 return {value:[...current,{taskId:predecessorId,type,lagDays:0}]};
}
export function removePredecessor(state:State,item:Item,predecessorId:string,type:string):Dependency[] {
 return taskDependencyChecks(state,item).filter(d=>!(d.taskId===predecessorId&&d.type===type)).map(({taskId,type,lagDays})=>({taskId,type,lagDays}));
}
export function setPredecessorLag(state:State,item:Item,predecessorId:string,type:string,raw:string):Dependency[] {
 const parsed=Math.trunc(Number(raw.trim()||'0')),lag=Number.isFinite(parsed)?Math.max(-MAX_LAG_DAYS,Math.min(MAX_LAG_DAYS,parsed)):0;
 return taskDependencyChecks(state,item).map(({taskId,type:kind,lagDays})=>({taskId,type:kind,lagDays:taskId===predecessorId&&kind===type?lag:lagDays}));
}

// Change a link's type (FS/SS/FF/SF). Refuses a type this predecessor already has.
export function setPredecessorType(state:State,item:Item,predecessorId:string,type:string,value:string):{value:Dependency[]}|{error:string} {
 const current=taskDependencyChecks(state,item).map(({taskId,type,lagDays})=>({taskId,type,lagDays}));
 const next=value as Dependency['type'];
 if(!['FS','SS','FF','SF'].includes(next)||next===type)return {value:current};
 if(current.some(d=>d.taskId===predecessorId&&d.type===next))return {error:t('dependency.duplicateType',{type:`${next} ${t(`dependency.type.${next}`)}`})};
 return {value:current.map(d=>d.taskId===predecessorId&&d.type===type?{...d,type:next}:d)};
}
const typeSelect=(c:Dependency,key:string,label:string,owner='')=>`<select class="dependency-end" id="predecessor-type-${esc(key)}" data-predecessor-retype="${esc(c.taskId)}" data-predecessor-type="${c.type}"${owner?` data-dep-owner="${esc(owner)}"`:''} aria-label="${esc(t('dependency.typeAria',{name:label}))}">${(['FS','SS','FF','SF'] as const).map(x=>`<option value="${x}" ${x===c.type?'selected':''}>${x} ${esc(t(`dependency.type.${x}`))}</option>`).join('')}</select>`;

function warning(check:DependencyCheck,predName:string){
 if(check.state==='violated')return `<p class="dependency-warning" role="status">${esc(t(check.type[1]==='S'?'dependency.lateStart':'dependency.lateFinish',{date:day(check.required!),name:predName}))}</p>`;
 if(check.state==='inactive')return `<p class="dependency-note">${t('dependency.inactive')}</p>`;
 if(check.state==='undated')return `<p class="dependency-note">${t('dependency.undated')}</p>`;
 return '';
}
export function dependencySection(state:State,item:Item,picker:{open:boolean;query:string;active:string}){
 const checks=taskDependencyChecks(state,item),waiting=(dependents(state).get(item.id)??[]).filter(w=>!state.entities.task[w.taskId]?.deleted);
 if(!checks.length&&!waiting.length&&!picker.open)return `<div class="detail-section dependency-section" id="dependency-section"><button type="button" class="text-button add-predecessor" id="add-predecessor">${icon('plus',13)}${t('dependency.add')}</button></div>`;
 const rows=checks.map(c=>{const pred=state.entities.task[c.taskId],label=name(pred)||t('dependency.missing'),key=`${c.taskId}:${c.type}`;
  return `<li class="dependency-row ${c.state}" data-dependency="${esc(key)}"><button type="button" class="dependency-name" ${pred&&!pred.deleted?`data-row-edit="${esc(c.taskId)}"`:'disabled'}>${esc(label)}</button><span class="dependency-lag" title="${esc(pmp(c))}">${typeSelect(c,key,label)}<input id="predecessor-lag-${esc(key)}" type="number" inputmode="numeric" step="1" min="${-MAX_LAG_DAYS}" max="${MAX_LAG_DAYS}" data-predecessor-lag="${esc(c.taskId)}" data-predecessor-type="${c.type}" value="${c.lagDays}" aria-label="${esc(t('dependency.lagAria',{name:label,pred:ev(c.type[0]),succ:ev(c.type[1])}))}"><span>${t('dependency.days')}</span></span><button type="button" class="icon-button" data-remove-predecessor="${esc(c.taskId)}" data-predecessor-type="${c.type}" aria-label="${esc(t('dependency.remove',{name:label}))}">${icon('x',14)}</button>${warning(c,label)}</li>`;}).join('');
 const choices=picker.open?predecessorChoices(state,item,picker.query):[],active=choices.some(c=>c.id===picker.active)?picker.active:choices[0]?.id??'';
 const pickerMarkup=picker.open?`<div class="choice-picker predecessor-picker" data-predecessor-picker><input id="predecessor-filter" role="combobox" aria-label="${t('dependency.search')}" placeholder="${t('dependency.search')}…" autocomplete="off" aria-autocomplete="list" aria-expanded="true" aria-controls="predecessor-options" ${active?`aria-activedescendant="predecessor-option-${esc(active)}"`:''} value="${esc(picker.query)}"><div class="choice-options" id="predecessor-options" role="listbox" aria-label="${t('dependency.search')}">${choices.length?choices.map((c,i)=>`${i===0&&c.own?`<p class="predecessor-group">${t('dependency.thisProject')}</p>`:''}${!c.own&&(i===0||choices[i-1].own)?`<p class="predecessor-group">${t('dependency.otherProjects')}</p>`:''}<button type="button" role="option" tabindex="-1" id="predecessor-option-${esc(c.id)}" data-add-predecessor="${esc(c.id)}" aria-selected="false" class="${c.id===active?'active':''}${c.done?' done':''}" style="--depth:${c.depth}"><span>${esc(c.name)}</span>${c.own?'':`<small>${esc(c.path)}</small>`}</button>`).join(''):`<p class="dependency-note">${t(picker.query.trim()?'dependency.noChoices':'dependency.noProjectChoices')}</p>`}${picker.query.trim()?'':`<p class="predecessor-hint">${t('dependency.searchHint')}</p>`}</div></div>`:'';
 // Successors: the same controls, written to the successor's dependsOn (data-dep-owner), so both sides read alike.
 const after=waiting.length?`<h2 class="dependency-heading">${t('dependency.dependents')}</h2><ul class="dependency-list">${waiting.map(w=>{const succ=state.entities.task[w.taskId],label=name(succ),key=`succ-${w.taskId}:${w.dep.type}`,dep={...w.dep,taskId:item.id};return `<li class="dependency-row" data-successor="${esc(`${w.taskId}:${w.dep.type}`)}"><button type="button" class="dependency-name" data-row-edit="${esc(w.taskId)}">${esc(label)}</button><span class="dependency-lag" title="${esc(pmp(w.dep))}">${typeSelect(dep,key,label,w.taskId)}<input id="predecessor-lag-${esc(key)}" type="number" inputmode="numeric" step="1" min="${-MAX_LAG_DAYS}" max="${MAX_LAG_DAYS}" data-predecessor-lag="${esc(item.id)}" data-predecessor-type="${w.dep.type}" data-dep-owner="${esc(w.taskId)}" value="${w.dep.lagDays}" aria-label="${esc(t('dependency.lagAria',{name:label,pred:ev(w.dep.type[0]),succ:ev(w.dep.type[1])}))}"><span>${t('dependency.days')}</span></span><button type="button" class="icon-button" data-remove-predecessor="${esc(item.id)}" data-predecessor-type="${w.dep.type}" data-dep-owner="${esc(w.taskId)}" aria-label="${esc(t('dependency.removeSuccessor',{name:label}))}">${icon('x',14)}</button></li>`;}).join('')}</ul>`:'';
 return `<div class="detail-section dependency-section" id="dependency-section"><div class="section-heading"><h2>${t('dependency.title')}</h2><button type="button" class="text-button" id="add-predecessor" aria-expanded="${picker.open}">${icon('plus',13)}${t('dependency.addShort')}</button></div>${rows?`<ul class="dependency-list">${rows}</ul><p class="dependency-note">${t('dependency.gapHint')}</p>`:''}${pickerMarkup}${after}</div>`;
}
export const predecessorActive=(state:State,item:Item,query:string,active:string,step:number)=>{const rows=predecessorChoices(state,item,query);if(!rows.length)return '';const i=rows.findIndex(r=>r.id===active);return rows[(Math.max(i,step>0?-1:0)+step+rows.length)%rows.length].id;};
