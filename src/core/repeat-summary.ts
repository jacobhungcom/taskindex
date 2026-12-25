import type { Repeat, RepeatRule } from './repeat';
export type SummaryLanguage='en'|'zh-TW';
type Language=SummaryLanguage;
const messages:Record<Language,Record<string,string>>={
  "en": {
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
    "repeat.lastDay": "Last day",
    "repeat.minutely": "Every minute",
    "repeat.everyMinutes": "Every {n} minutes",
    "repeat.hourly": "Every hour",
    "repeat.everyHours": "Every {n} hours",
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
    "repeat.weekSpec.day": "day",
    "repeat.weekSpec.weekday": "weekday",
    "repeat.weekSpec.weekend": "weekend",
    "repeat.basedOnSuffix.defer": " · based on defer date",
    "repeat.basedOnSuffix.planned": " · based on planned date",
    "repeat.countSuffix": " · after {n} times"
  },
  "zh-TW": {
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
    "repeat.lastDay": "最後一天",
    "repeat.minutely": "每分鐘",
    "repeat.everyMinutes": "每 {n} 分鐘",
    "repeat.hourly": "每小時",
    "repeat.everyHours": "每 {n} 小時",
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
    "repeat.weekSpec.day": "天",
    "repeat.weekSpec.weekday": "工作日",
    "repeat.weekSpec.weekend": "週末",
    "repeat.basedOnSuffix.defer": "・依延後日",
    "repeat.basedOnSuffix.planned": "・依計畫日",
    "repeat.countSuffix": "・做滿 {n} 次"
  }
};
const tr=(lang:Language,key:string,args:Record<string,string|number>={})=>(messages[lang][key]??key).replace(/\{(\w+)\}/g,(_,k)=>String(args[k]??`{${k}}`));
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
const MONTHS_EN=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function ordinal(day:number):string {
 const mod100=day%100;
 if(mod100>=11&&mod100<=13)return `${day}th`;
 return `${day}${['th','st','nd','rd'][day%10]??'th'}`;
}
function weekdayList(days:number[]|undefined,lang:Language):string|null {
 if(!days?.length||days.length>=7)return null;
 const names=[...days].sort((a,b)=>a-b).map(day=>WEEKDAY[lang][day]).filter(Boolean);
 return names.length?names.join(lang==='en'?', ':'、'):null;
}
function untilText(until:string,lang:Language):string {
 const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(until);if(!match)return until;
 const [,year,month,day]=match;
 if(lang==='en')return `${MONTHS_EN[Number(month)-1]??month} ${Number(day)}, ${year}`;
 return `${year}/${month}/${day}`;
}
function monthDaysOf(rule:RepeatRule):number[]|undefined {
 if(rule.monthDays?.length)return rule.monthDays;
 if(rule.monthDay!==undefined)return [rule.monthDay];
 return undefined;
}
function dayListText(days:number[],lang:Language):string {
 const sorted=[...days].sort((a,b)=>(a===-1?100:a)-(b===-1?100:b));
 if(lang==='en'){
  const labels=sorted.map(day=>day===-1?tr(lang,'repeat.lastDay').toLowerCase():ordinal(day));
  if(labels.length===1)return labels[0];
  if(labels.length===2)return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0,-1).join(', ')}, and ${labels.at(-1)}`;
 }
 const nums=sorted.filter(day=>day!==-1).map(String),last=sorted.includes(-1);
 if(last&&!nums.length)return tr(lang,'repeat.lastDay');
 return last?`${nums.join('、')} 日、${tr(lang,'repeat.lastDay')}`:`${nums.join('、')} 日`;
}
function monthWeekWhen(spec:NonNullable<RepeatRule['monthWeek']>,lang:Language):string {
 const name=spec.day==='day'||spec.day==='weekday'||spec.day==='weekend'?tr(lang,`repeat.weekSpec.${spec.day}`):lang==='en'?WEEKDAY_LONG.en[spec.day]:WEEKDAY['zh-TW'][spec.day];
 const rank=tr(lang,`repeat.ord.${spec.ordinal}`);
 return lang==='en'?`${rank} ${name}`:`${rank}${name}`;
}
function baseSummary(rule:RepeatRule,lang:Language):string {
 const n=rule.interval,days=rule.freq==='weekly'?weekdayList(rule.weekdays,lang):null;
 if(rule.freq==='minutely')return n===1?tr(lang,'repeat.minutely'):tr(lang,'repeat.everyMinutes',{n});
 if(rule.freq==='hourly')return n===1?tr(lang,'repeat.hourly'):tr(lang,'repeat.everyHours',{n});
 if(rule.freq==='daily')return n===1?tr(lang,'repeat.daily'):tr(lang,'repeat.everyDays',{n});
 if(rule.freq==='weekly'){
  if(n===1)return days?tr(lang,'repeat.weeklyOn',{days}):tr(lang,'repeat.weekly');
  return days?tr(lang,'repeat.everyWeeksOn',{n,days}):tr(lang,'repeat.everyWeeks',{n});
 }
 if(rule.freq==='yearly')return n===1?tr(lang,'repeat.yearly'):tr(lang,'repeat.everyYears',{n});
 if(rule.monthWeek){
  const when=monthWeekWhen(rule.monthWeek,lang);
  return n===1?tr(lang,'repeat.monthlyWeek',{when}):tr(lang,'repeat.everyMonthsWeek',{n,when});
 }
 const monthDays=monthDaysOf(rule);
 if(!monthDays)return n===1?tr(lang,'repeat.monthly'):tr(lang,'repeat.everyMonths',{n});
 if(monthDays.length===1&&monthDays[0]===-1)return n===1?tr(lang,'repeat.monthlyLast'):tr(lang,'repeat.everyMonthsLast',{n});
 if(monthDays.length===1){
  const day=lang==='en'?ordinal(monthDays[0]):String(monthDays[0]);
  return n===1?tr(lang,'repeat.monthlyDay',{day}):tr(lang,'repeat.everyMonthsDay',{n,day});
 }
 const listed=dayListText(monthDays,lang);
 return n===1?tr(lang,'repeat.monthlyDays',{days:listed}):tr(lang,'repeat.everyMonthsDays',{n,days:listed});
}
export function repeatSummary(repeat:Repeat|null,lang:Language):string {
 if(!repeat)return tr(lang,'repeat.none');
 return baseSummary(repeat.rule,lang)
  +(repeat.method==='fromCompletion'?tr(lang,'repeat.fromCompletion'):'')
  +(repeat.basedOn&&repeat.basedOn!=='due'?tr(lang,`repeat.basedOnSuffix.${repeat.basedOn}`):'')
  +(repeat.catchUp?tr(lang,'repeat.catchUp'):'')
  +(repeat.until?tr(lang,'repeat.until',{date:untilText(repeat.until,lang)}):'')
  +(repeat.count!==undefined?tr(lang,'repeat.countSuffix',{n:repeat.count}):'');
}
