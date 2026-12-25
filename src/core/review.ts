import { fromDays, toDays } from './created';
import { sortSiblings } from './rank';
import { nextDay, validRepeat, type RepeatRule } from './repeat';
import { repeatSummary, type SummaryLanguage } from './repeat-summary';
import { repeatBuild, repeatForm, ruleForFreq, type RepeatForm } from './repeat-editor';
import type { Item, Op, State } from './types';

// Project review (docs/review.md). Dates are days (YYYY-MM-DD); `today` comes from the caller.
export const REVIEW_DEFAULT_DAYS=7;
export const REVIEW_FIELDS=['lastReviewedAt','nextReviewAt','reviewOff','reviewRule'] as const;
export type ReviewRow={id:string;name:string;status:string;rule:RepeatRule;nextReviewAt:string|null;lastReviewedAt:string|null};
// Review frequency uses the repeat rule shape (docs/repeat.md) without minute or hour steps.
export const REVIEW_FREQS=['daily','weekly','monthly','yearly'] as const;

const value=(item:Item,key:string)=>item.fields[key]?.value;
export const validDay=(x:unknown)=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&fromDays(toDays(x))===x;
export const addDays=(day:string,days:number)=>fromDays(toDays(day)+days);
// reviewIntervalDays: null, 0 and invalid values all mean the default week.
export function reviewInterval(days:unknown):number {
 return typeof days==='number'&&Number.isFinite(days)&&days>=1?Math.floor(days):REVIEW_DEFAULT_DAYS;
}
export function validReviewRule(rule:unknown):rule is RepeatRule {
 return !!rule&&typeof rule==='object'&&REVIEW_FREQS.includes((rule as RepeatRule).freq as typeof REVIEW_FREQS[number])&&validRepeat({series:'review',occurrence:0,rule,method:'fixed'});
}
// reviewRule wins; older projects only have reviewIntervalDays (whole weeks read as weekly).
export function reviewRuleOf(rule:unknown,intervalDays:unknown):RepeatRule {
 if(validReviewRule(rule))return rule;
 const days=reviewInterval(intervalDays);
 return days%7===0?{freq:'weekly',interval:days/7}:{freq:'daily',interval:days};
}
export const reviewSummary=(rule:RepeatRule,lang:SummaryLanguage)=>repeatSummary({series:'review',occurrence:0,rule,method:'fixed'},lang);
const reviewable=(project:Item)=>!project.deleted&&['active','onHold',undefined].includes(value(project,'status') as string|undefined)&&value(project,'reviewOff')!==true;
const dayOf=(project:Item,key:string)=>{const day=value(project,key);return validDay(day)?String(day):null;};

// Live projects in sidebar order: folders depth-first, folders and projects sorted together by rank.
function treeOrder(state:State):Map<string,number> {
 const order=new Map<string,number>();const seen=new Set<string>();
 const folders=Object.values(state.entities.folder).filter(f=>!f.deleted),projects=Object.values(state.entities.project).filter(p=>!p.deleted);
 const folderIds=new Set(folders.map(f=>f.id));
 const parentOf=(item:Item,key:string)=>{const parent=value(item,key);return typeof parent==='string'&&folderIds.has(parent)?parent:null;};
 const walk=(parent:string|null)=>{
  if(parent){if(seen.has(parent))return;seen.add(parent);}
  for(const item of sortSiblings([...folders.filter(f=>parentOf(f,'parentId')===parent),...projects.filter(p=>parentOf(p,'folderId')===parent)])){
   if(state.entities.project[item.id]===item)order.set(item.id,order.size);else walk(item.id);
  }
 };
 walk(null);
 // Folders caught in a parent cycle are unreachable from the root; list their projects last.
 for(const folder of folders)if(!seen.has(folder.id))walk(folder.id);
 return order;
}

// Projects due for review on `today`: earliest nextReviewAt first (missing = due now), then sidebar order.
export function reviewProjects(state:State,today:string):ReviewRow[] {
 const order=treeOrder(state),rank=(id:string)=>order.get(id)??Number.MAX_SAFE_INTEGER;
 return Object.values(state.entities.project).filter(project=>{
  if(!reviewable(project))return false;
  const next=dayOf(project,'nextReviewAt');
  return next===null||next<=today;
 }).map(project=>({id:project.id,name:String(value(project,'name')??''),status:String(value(project,'status')??'active'),rule:reviewRuleOf(value(project,'reviewRule'),value(project,'reviewIntervalDays')),
  nextReviewAt:dayOf(project,'nextReviewAt'),lastReviewedAt:dayOf(project,'lastReviewedAt')}))
  .sort((a,b)=>(a.nextReviewAt??'')<(b.nextReviewAt??'')?-1:(a.nextReviewAt??'')>(b.nextReviewAt??'')?1:rank(a.id)-rank(b.id)||(a.id<b.id?-1:a.id>b.id?1:0));
}

const set=(id:string,field:string,v:unknown):Op=>({op:'set',entity:'project',id,field,value:v});

// Mark reviewed: one transaction sets last = today and next = the rule's next day after today.
export function markReviewedOps(id:string,rule:RepeatRule,today:string):Op[] {
 if(!validDay(today))throw new Error('Invalid day');
 return [set(id,'lastReviewedAt',today),set(id,'nextReviewAt',nextReviewDay(rule,today))];
}
export function nextReviewDay(rule:RepeatRule,today:string):string {
 return nextDay(today,validReviewRule(rule)?rule:{freq:'weekly',interval:1});
}

// New projects start a week out. Written as a separate transaction from the create so an older
// client that does not know the review fields still keeps the project.
export function newProjectReviewOps(id:string,today:string):Op[] {
 if(!validDay(today))throw new Error('Invalid day');
 return [set(id,'nextReviewAt',addDays(today,REVIEW_DEFAULT_DAYS))];
}

// Turning review back on puts the project up for review today; turning it off keeps its dates.
export function reviewOffOps(id:string,off:boolean,today:string):Op[] {
 if(!validDay(today))throw new Error('Invalid day');
 return off?[set(id,'reviewOff',true)]:[set(id,'reviewOff',false),set(id,'nextReviewAt',today)];
}

// Editor helpers: the review frequency editor reuses the repeat form (freq, interval, weekdays, month mode).
export function reviewForm(rule:RepeatRule,anchor:string|null=null):RepeatForm {
 return repeatForm({series:'review',occurrence:0,rule,method:'fixed'},anchor);
}
// Weekly with no weekday picked means every N weeks from the day it was reviewed (the default).
export function reviewRuleFromForm(form:RepeatForm,lang:SummaryLanguage='zh-TW'):RepeatRule|null {
 const plainWeekly=form.freq==='weekly'&&!form.weekdays.length;
 const built=repeatBuild({...form,...(plainWeekly?{weekdays:[0]}:{}),method:'fixed',basedOn:'due',catchUp:false,end:'never',until:'',count:''},null,'review',lang);
 if(built&&plainWeekly)delete built.rule.weekdays;
 return built&&validReviewRule(built.rule)?built.rule:null;
}

export const projectReviewRule=(project:Item)=>reviewRuleOf(value(project,'reviewRule'),value(project,'reviewIntervalDays'));
// One editor change (web and iPhone share this): part is freq, interval, weekday (toggle), monthMode, monthDay, ordinal or weekDay.
// Invalid input (no weekday left, bad number) returns no ops.
export function reviewRuleEditOps(state:State,id:string,part:string,raw:string,today:string,lang:SummaryLanguage='zh-TW'):Op[] {
 const project=state.entities.project[id];if(!project||project.deleted)return [];
 let form=reviewForm(projectReviewRule(project),today);
 if(part==='freq'){if(!REVIEW_FREQS.includes(raw as typeof REVIEW_FREQS[number]))return [];form=reviewForm(ruleForFreq(raw as RepeatRule['freq'],Math.max(1,Number(form.interval)||1),today),today);}
 else if(part==='weekday'){const day=Number(raw);form={...form,weekdays:form.weekdays.includes(day)?form.weekdays.filter(d=>d!==day):[...form.weekdays,day]};}
 else if(part==='monthDay')form={...form,monthMode:'days',monthDays:[Number(raw)]};
 else if(['interval','monthMode','ordinal','weekDay'].includes(part))form={...form,[part]:raw};
 else return [];
 const next=reviewRuleFromForm(form,lang);
 if(!next||JSON.stringify(next)===JSON.stringify(value(project,'reviewRule')??null))return [];
 return [set(id,'reviewRule',next)];
}
// What the project info screens show.
export function reviewInfo(project:Item,today:string,lang:SummaryLanguage){
 const rule=projectReviewRule(project);
 return {on:value(project,'reviewOff')!==true,next:dayOf(project,'nextReviewAt'),last:dayOf(project,'lastReviewedAt'),rule,summary:reviewSummary(rule,lang),form:reviewForm(rule,today)};
}
