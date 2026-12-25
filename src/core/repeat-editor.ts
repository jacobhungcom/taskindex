import { nextDay, nextTime, validRepeat, type Repeat, type RepeatRule, type WeekdaySpec } from './repeat';
import { canonical } from './canonical';
import type { State, Op } from './types';
export type Language='en'|'zh-TW';
const messages={
  "en": {
    "repeat.title": "Repeat",
    "repeat.command": "Repeat…",
    "repeat.none": "Does not repeat",
    "repeat.daily": "Daily",
    "repeat.everyDays": "Every {n} days",
    "repeat.weekly": "Weekly",
    "repeat.weeklyOn": "Weekly on {days}",
    "repeat.everyWeeks": "Every {n} weeks",
    "repeat.everyWeeksOn": "Every {n} weeks on {days}",
    "repeat.monthly": "Monthly",
    "repeat.monthlyDay": "Monthly on the {day}",
    "repeat.monthlyLast": "Monthly on the last day",
    "repeat.everyMonths": "Every {n} months",
    "repeat.everyMonthsDay": "Every {n} months on the {day}",
    "repeat.everyMonthsLast": "Every {n} months on the last day",
    "repeat.yearly": "Yearly",
    "repeat.everyYears": "Every {n} years",
    "repeat.fromCompletion": " (from completion)",
    "repeat.catchUp": " · skip missed",
    "repeat.until": " · until {date}",
    "repeat.add": "Add Repeat",
    "repeat.remove": "Stop Repeating",
    "repeat.freq": "Frequency",
    "repeat.freq.daily": "Daily",
    "repeat.freq.weekly": "Weekly",
    "repeat.freq.monthly": "Monthly",
    "repeat.freq.yearly": "Yearly",
    "repeat.interval": "Every",
    "repeat.unit.daily": "days",
    "repeat.unit.weekly": "weeks",
    "repeat.unit.monthly": "months",
    "repeat.unit.yearly": "years",
    "repeat.weekdays": "Weekdays",
    "repeat.monthDay": "Day of month",
    "repeat.lastDay": "Last day",
    "repeat.method": "Schedule from",
    "repeat.method.fixed": "Due date",
    "repeat.method.fromCompletion": "Completion date",
    "repeat.catchUpLabel": "Skip missed",
    "repeat.untilLabel": "End date",
    "repeat.next": "Next: ",
    "repeat.error.freq": "Choose a frequency",
    "repeat.error.interval": "Interval must be a whole number from 1 to 999",
    "repeat.error.weekdays": "Choose at least one weekday",
    "repeat.error.monthDay": "Choose a day of the month",
    "repeat.error.method": "Choose when the schedule starts",
    "repeat.error.until": "End date must be YYYY-MM-DD",
    "repeat.freq.minutely": "Minutes",
    "repeat.freq.hourly": "Hours",
    "repeat.unit.minutely": "minutes",
    "repeat.unit.hourly": "hours",
    "repeat.minutely": "Every minute",
    "repeat.everyMinutes": "Every {n} minutes",
    "repeat.hourly": "Every hour",
    "repeat.everyHours": "Every {n} hours",
    "repeat.onlyOn": "Only on",
    "repeat.onlyOn.days": "Dates",
    "repeat.onlyOn.week": "Weekday",
    "repeat.ordinal": "Occurrence",
    "repeat.weekSpec": "Day",
    "repeat.monthlyDays": "Monthly on the {days}",
    "repeat.everyMonthsDays": "Every {n} months on the {days}",
    "repeat.monthlyWeek": "Monthly on the {when}",
    "repeat.everyMonthsWeek": "Every {n} months on the {when}",
    "repeat.ord.1": "first",
    "repeat.ord.2": "2nd",
    "repeat.ord.3": "3rd",
    "repeat.ord.4": "4th",
    "repeat.ord.5": "5th",
    "repeat.ord.-2": "next to last",
    "repeat.ord.-1": "last",
    "repeat.nth.1": "1st",
    "repeat.nth.2": "2nd",
    "repeat.nth.3": "3rd",
    "repeat.nth.4": "4th",
    "repeat.nth.5": "5th",
    "repeat.nth.-2": "Next to last",
    "repeat.nth.-1": "Last",
    "repeat.weekSpec.day": "day",
    "repeat.weekSpec.weekday": "weekday",
    "repeat.weekSpec.weekend": "weekend",
    "repeat.basedOn": "Based on",
    "repeat.basedOn.due": "Due date",
    "repeat.basedOn.defer": "Defer date",
    "repeat.basedOn.planned": "Planned date",
    "repeat.basedOnSuffix.defer": " · based on defer date",
    "repeat.basedOnSuffix.planned": " · based on planned date",
    "repeat.end": "End",
    "repeat.end.never": "Never",
    "repeat.end.until": "On date",
    "repeat.end.count": "After",
    "repeat.countLabel": "Times",
    "repeat.countSuffix": " · after {n} times",
    "repeat.error.count": "Times must be a whole number from 1 to 100000",
    "repeat.error.end": "Choose how the repeat ends",
    "repeat.error.basedOn": "Choose which date the schedule follows"
  },
  "zh-TW": {
    "repeat.title": "重複",
    "repeat.command": "重複…",
    "repeat.none": "不重複",
    "repeat.daily": "每天",
    "repeat.everyDays": "每 {n} 天",
    "repeat.weekly": "每週",
    "repeat.weeklyOn": "每週的{days}",
    "repeat.everyWeeks": "每 {n} 週",
    "repeat.everyWeeksOn": "每 {n} 週的{days}",
    "repeat.monthly": "每月",
    "repeat.monthlyDay": "每月 {day} 日",
    "repeat.monthlyLast": "每月最後一天",
    "repeat.everyMonths": "每 {n} 個月",
    "repeat.everyMonthsDay": "每 {n} 個月的 {day} 日",
    "repeat.everyMonthsLast": "每 {n} 個月的最後一天",
    "repeat.yearly": "每年",
    "repeat.everyYears": "每 {n} 年",
    "repeat.fromCompletion": "（從完成日起算）",
    "repeat.catchUp": "・錯過時跳到下一期",
    "repeat.until": "・到 {date}",
    "repeat.add": "新增重複",
    "repeat.remove": "停止重複",
    "repeat.freq": "頻率",
    "repeat.freq.daily": "每天",
    "repeat.freq.weekly": "每週",
    "repeat.freq.monthly": "每月",
    "repeat.freq.yearly": "每年",
    "repeat.interval": "每",
    "repeat.unit.daily": "天",
    "repeat.unit.weekly": "週",
    "repeat.unit.monthly": "個月",
    "repeat.unit.yearly": "年",
    "repeat.weekdays": "星期",
    "repeat.monthDay": "幾號",
    "repeat.lastDay": "最後一天",
    "repeat.method": "起算方式",
    "repeat.method.fixed": "照到期日",
    "repeat.method.fromCompletion": "從完成日起算",
    "repeat.catchUpLabel": "錯過時跳到下一期",
    "repeat.untilLabel": "結束日",
    "repeat.next": "下一期：",
    "repeat.error.freq": "請選擇頻率",
    "repeat.error.interval": "間隔須為 1 到 999 的整數",
    "repeat.error.weekdays": "請至少選一個星期",
    "repeat.error.monthDay": "請選擇每月的日期",
    "repeat.error.method": "請選擇起算方式",
    "repeat.error.until": "結束日須為 YYYY-MM-DD",
    "repeat.freq.minutely": "分鐘",
    "repeat.freq.hourly": "小時",
    "repeat.unit.minutely": "分鐘",
    "repeat.unit.hourly": "小時",
    "repeat.minutely": "每分鐘",
    "repeat.everyMinutes": "每 {n} 分鐘",
    "repeat.hourly": "每小時",
    "repeat.everyHours": "每 {n} 小時",
    "repeat.onlyOn": "只在",
    "repeat.onlyOn.days": "日期",
    "repeat.onlyOn.week": "星期",
    "repeat.ordinal": "第幾個",
    "repeat.weekSpec": "星期幾",
    "repeat.monthlyDays": "每月 {days}",
    "repeat.everyMonthsDays": "每 {n} 個月的 {days}",
    "repeat.monthlyWeek": "每月{when}",
    "repeat.everyMonthsWeek": "每 {n} 個月的{when}",
    "repeat.ord.1": "第一個",
    "repeat.ord.2": "第 2 個",
    "repeat.ord.3": "第 3 個",
    "repeat.ord.4": "第 4 個",
    "repeat.ord.5": "第 5 個",
    "repeat.ord.-2": "倒數第二個",
    "repeat.ord.-1": "最後一個",
    "repeat.nth.1": "第 1",
    "repeat.nth.2": "第 2",
    "repeat.nth.3": "第 3",
    "repeat.nth.4": "第 4",
    "repeat.nth.5": "第 5",
    "repeat.nth.-2": "倒數第二",
    "repeat.nth.-1": "最後",
    "repeat.weekSpec.day": "天",
    "repeat.weekSpec.weekday": "工作日",
    "repeat.weekSpec.weekend": "週末",
    "repeat.basedOn": "依",
    "repeat.basedOn.due": "到期日",
    "repeat.basedOn.defer": "延後日",
    "repeat.basedOn.planned": "計畫日",
    "repeat.basedOnSuffix.defer": "・依延後日",
    "repeat.basedOnSuffix.planned": "・依計畫日",
    "repeat.end": "結束",
    "repeat.end.never": "永不",
    "repeat.end.until": "到某天",
    "repeat.end.count": "做滿幾次",
    "repeat.countLabel": "次數",
    "repeat.countSuffix": "・做滿 {n} 次",
    "repeat.error.count": "次數須為 1 到 100000 的整數",
    "repeat.error.end": "請選擇結束方式",
    "repeat.error.basedOn": "請選擇依哪個日期"
  }
};
export function repeatText(key:string,lang:Language):string { return (messages[lang] as Record<string,string>)[key]??key; }
export function repeatLabels(lang:Language) { return messages[lang]; }
const WEEKDAY:Record<Language,string[]>={
 'zh-TW':['週日','週一','週二','週三','週四','週五','週六'],
 en:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],
};
const WEEKDAY_NARROW:Record<Language,string[]>={
 'zh-TW':['日','一','二','三','四','五','六'],
 en:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],
};
const WEEKDAY_LONG:Record<Language,string[]>={
 'zh-TW':['週日','週一','週二','週三','週四','週五','週六'],
 en:['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'],
};
const FREQS:readonly RepeatRule['freq'][]=['minutely','hourly','daily','weekly','monthly','yearly'];
const ORDINALS=[1,2,3,4,5,-2,-1] as const;
type Ordinal=(typeof ORDINALS)[number];
type BasedOn='due'|'defer'|'planned';
export type RepeatDateChoices={due?:string|null;defer?:string|null;planned?:string|null};
// Same civil weekday as src/core/repeat.ts (0 = Sunday), so the default day matches nextDay.
const toDays=(d:string)=>{const [y,m,dd]=d.split('-').map(Number);const a=Math.floor((14-m)/12),yy=y+4800-a,mm=m+12*a-3;return dd+Math.floor((153*mm+2)/5)+365*yy+Math.floor(yy/4)-Math.floor(yy/100)+Math.floor(yy/400)-32045;};
export const weekdayOf=(d:string)=>(toDays(d)+1)%7;
const isFreq=(value:string):value is RepeatRule['freq']=>FREQS.includes(value as RepeatRule['freq']);
const isOrdinal=(value:number):value is Ordinal=>(ORDINALS as readonly number[]).includes(value);
const isDay=(value:string)=>{
 const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value);if(!match)return false;
 const year=Number(match[1]),month=Number(match[2]),day=Number(match[3]);
 if(month<1||month>12)return false;
 const leap=year%4===0&&(year%100!==0||year%400===0);
 return day>=1&&day<=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][month-1];
};
export const dayPart=(value:string|null|undefined)=>value&&isDay(value.slice(0,10))?value.slice(0,10):null;
export const monthDaysOf=(rule:RepeatRule)=>rule.monthDays?.length?rule.monthDays:rule.monthDay!==undefined?[rule.monthDay]:undefined;
export function previewSource(repeat:Repeat,anchor:string|null,dates?:RepeatDateChoices):string|null {
 if(dates){
  const order=[repeat.basedOn,'due','defer','planned'] as const;
  for(const key of order){if(!key)continue;const value=dates[key];if(typeof value==='string'&&value)return value;}
 }
 return anchor;
}
export function preview(anchor:string|null,rule:RepeatRule,lang:Language):string {
 const day=dayPart(anchor);if(!day)return '';
 const timed=rule.freq==='minutely'||rule.freq==='hourly';
 const next=timed?nextTime(anchor&&anchor.length>=16&&anchor[10]==='T'?anchor.slice(0,16):`${day}T00:00`,rule):nextDay(day,rule);
 const nextDayText=next.slice(0,10);if(!isDay(nextDayText))return '';
 const shown=`${Number(nextDayText.slice(5,7))}/${Number(nextDayText.slice(8,10))}${timed?` ${next.slice(11,16)}`:''}`;
 const name=WEEKDAY[lang][weekdayOf(nextDayText)]??'';
 const body=lang==='en'?`${shown} (${name})`:`${shown}（${name}）`;
 return repeatText('repeat.next',lang)+body;
}
export function addDefaultRepeat(anchorDay:string|null,series:string):Repeat {
 const rule:RepeatRule={freq:'weekly',interval:1};
 const day=dayPart(anchorDay);
 if(day)rule.weekdays=[weekdayOf(day)];
 return {series,occurrence:0,rule,method:'fixed'};
}
export function ruleForFreq(freq:RepeatRule['freq'],interval:number,anchor:string|null):RepeatRule {
 const rule:RepeatRule={freq,interval};
 const day=dayPart(anchor);
 if(freq==='weekly')rule.weekdays=[day?weekdayOf(day):1];
 if(freq==='monthly')rule.monthDays=[day?Number(day.slice(8,10)):1];
 return rule;
}

type Fields={status:'error';message:string}|{status:'ok';freq:RepeatRule['freq'];interval:number;weekdays?:number[];monthDays?:number[];monthWeek?:RepeatRule['monthWeek'];method:'fixed'|'fromCompletion';catchUp:boolean;until?:string;basedOn?:'defer'|'planned';count?:number};
export type RepeatForm={freq:string;interval:string;weekdays:number[];monthMode:string;monthDays:number[];ordinal:string;weekDay:string;method:string;basedOn:string;catchUp:boolean;end:string;until:string;count:string};
export function repeatForm(repeat:Repeat,anchor:string|null):RepeatForm {
 const spec=repeat.rule.monthWeek;
 return {freq:repeat.rule.freq,interval:String(repeat.rule.interval),weekdays:repeat.rule.weekdays??[],monthMode:spec?'week':'days',monthDays:monthDaysOf(repeat.rule)??[],ordinal:String(spec?.ordinal??1),weekDay:String(spec?.day??(dayPart(anchor)?weekdayOf(dayPart(anchor)!):1)),method:repeat.method,basedOn:repeat.basedOn??'due',catchUp:repeat.catchUp??false,end:repeat.count!==undefined?'count':repeat.until!==undefined?'until':'never',until:repeat.until??'',count:String(repeat.count??1)};
}
export function repeatError(raw:RepeatForm,lang:Language):string|null {const fields=readRepeatFields(raw,lang);return fields.status==='error'?fields.message:null;}
export function repeatPreview(raw:RepeatForm,previous:Repeat|null,series:string,anchor:string|null,lang:Language,dates?:RepeatDateChoices):string {
 const candidate=repeatBuild(raw,previous,series,lang);return candidate?preview(previewSource(candidate,anchor,dates),candidate.rule,lang):'';
}
// Compare normalized forms as well as canonical values: opening legacy monthDay or explicit due must not write.
export function repeatUpdateOps(state:State,id:string,raw:RepeatForm|null,lang:Language,initial?:RepeatForm):Op[] {
 const item=state.entities.task[id];if(!item||item.deleted)return [];
 const previous=(item.fields.repeat?.value??null) as Repeat|null;
 if(previous && raw && initial && canonical(raw)===canonical(initial))return [];
 const next=raw?repeatBuild(raw,previous,id.split('~')[0],lang):null;
 if(raw&&!next)return [];
 if(canonical(previous)===canonical(next))return [];
 return [{op:'set',entity:'task',id,field:'repeat',value:next}];
}
function weekSpec(value:string):WeekdaySpec|null {
 if(value==='day'||value==='weekday'||value==='weekend')return value;
 if(!value)return null;
 const day=Number(value);
 return Number.isInteger(day)&&day>=0&&day<=6?day:null;
}
export function readRepeatFields(raw:RepeatForm,lang:Language):Fields {
 const t=(key:string)=>repeatText(key,lang);
 const freq=raw.freq;
 if(!isFreq(freq))return {status:'error',message:t('repeat.error.freq')};
 const intervalText=raw.interval.trim();
 if(!/^\d{1,3}$/.test(intervalText)||Number(intervalText)<1)return {status:'error',message:t('repeat.error.interval')};
 const fields:Extract<Fields,{status:'ok'}>={status:'ok',freq,interval:Number(intervalText),method:'fixed',catchUp:false};
 if(freq==='weekly'){
  const days=raw.weekdays.filter(day=>Number.isInteger(day)&&day>=0&&day<=6);
  const weekdays=[...new Set(days)].sort((a,b)=>a-b);
  if(!weekdays.length)return {status:'error',message:t('repeat.error.weekdays')};
  fields.weekdays=weekdays;
 }
 if(freq==='monthly'){
  const mode=raw.monthMode;
  if(mode==='week'){
   const ordinal=Number(raw.ordinal.trim());
   const day=weekSpec(raw.weekDay.trim());
   if(!isOrdinal(ordinal)||day===null)return {status:'error',message:t('repeat.error.monthDay')};
   fields.monthWeek={ordinal,day};
  }else if(mode==='days'){
   const days=raw.monthDays.filter(day=>day===-1||(Number.isInteger(day)&&day>=1&&day<=31));
   const monthDays=[...new Set(days)].sort((a,b)=>(a===-1?100:a)-(b===-1?100:b));
   if(!monthDays.length)return {status:'error',message:t('repeat.error.monthDay')};
   fields.monthDays=monthDays;
  }else return {status:'error',message:t('repeat.error.monthDay')};
 }
 const method=raw.method.trim();
 if(method!=='fixed'&&method!=='fromCompletion')return {status:'error',message:t('repeat.error.method')};
 fields.method=method;
 const based=raw.basedOn.trim();
 if(based==='defer'||based==='planned')fields.basedOn=based;
 else if(based&&based!=='due')return {status:'error',message:t('repeat.error.basedOn')};
 fields.catchUp=method==='fixed'&&raw.catchUp;
 const end=raw.end.trim()||'never';
 if(end==='until'){
  const until=raw.until.trim();
  if(!isDay(until))return {status:'error',message:t('repeat.error.until')};
  fields.until=until;
 }else if(end==='count'){
  const count=raw.count.trim();
  if(!/^\d+$/.test(count)||Number(count)<1||Number(count)>100000)return {status:'error',message:t('repeat.error.count')};
  fields.count=Number(count);
 }else if(end!=='never')return {status:'error',message:t('repeat.error.end')};
 return fields;
}
export function repeatBuild(raw:RepeatForm,previous:Repeat|null,seriesFallback:string,lang:Language):Repeat|null {
 const fields=readRepeatFields(raw,lang);
 if(fields.status!=='ok')return null;
 const repeat:Repeat={series:previous?previous.series:seriesFallback,occurrence:previous?previous.occurrence:0,rule:{freq:fields.freq,interval:fields.interval},method:fields.method};
 if(fields.weekdays)repeat.rule.weekdays=fields.weekdays;
 // Legacy monthDay is shown as one selected day and written back as monthDays.
 if(fields.monthDays)repeat.rule.monthDays=fields.monthDays;
 if(fields.monthWeek)repeat.rule.monthWeek=fields.monthWeek;
 if(fields.catchUp)repeat.catchUp=true;
 if(fields.until)repeat.until=fields.until;
 if(fields.basedOn)repeat.basedOn=fields.basedOn;
 if(fields.count!==undefined){repeat.count=fields.count;if(previous?.made!==undefined)repeat.made=previous.made;}
 return validRepeat(repeat)?repeat:null;
}

/** A draft is independent of subsequent state refreshes until the user commits it. */
export function repeatContext(state:State,id:string,lang:Language) {
 const item=state.entities.task[id];if(!item||item.deleted)return null;
 const date=(key:string)=>{const v=item.fields[key]?.value;return typeof v==='string'&&v?v:null;};
 const dates={due:date('dueAt'),defer:date('deferAt'),planned:date('plannedAt')};
 const anchor=dates.due||dates.defer||dates.planned;
 const previous=(item.fields.repeat?.value??null) as Repeat|null;
 return {previous,anchor,dates,series:previous?.series??id.split('~')[0],form:repeatForm(previous??addDefaultRepeat(anchor,id.split('~')[0]),anchor),labels:repeatLabels(lang),weekdays:WEEKDAY_LONG[lang],narrowWeekdays:WEEKDAY_NARROW[lang],made:previous?.made??null};
}
export function repeatFormForFreq(raw:RepeatForm,freq:RepeatRule['freq'],anchor:string|null):RepeatForm {
 const rule=ruleForFreq(freq,Number(raw.interval),anchor);
 const fields=repeatForm({series:'draft',occurrence:0,method:'fixed',rule},anchor);
 return {...raw,freq,weekdays:fields.weekdays,monthMode:fields.monthMode,monthDays:fields.monthDays,ordinal:fields.ordinal,weekDay:fields.weekDay};
}
