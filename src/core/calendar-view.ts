import type { Item } from './types';
import { taskStatus } from './state';

// Calendar arithmetic and time zones belong to the caller. days contains today through +7.
export interface CalendarViewContext { days: string[]; lastMonth: string }
const field = (item:Item,name:string) => item.fields[name]?.value;
const compare = (a:string,b:string) => a<b?-1:a>b?1:0;
export type CalendarViewRow = {item: Item; group: string; planned: boolean; sort: string; day: string; carried?: string};
export function calendarView(items: Item[], context: CalendarViewContext, filter = ''): CalendarViewRow[] {
  const {days, lastMonth} = context, today = days[0];
  return items.flatMap(item=>{
    if(item.deleted || taskStatus(item)!=='active')return [];
    const defer=String(field(item,'deferAt')??'');if(defer && defer.slice(0,10)>today)return [];
    const due=String(field(item,'dueAt')??''), planned=String(field(item,'plannedAt')??'');
    const target=due||planned;if(!target)return [];
    const day=target.slice(0,10);
    // A past planned date is not overdue (only due dates are): it carries over to today, remembering the original day.
    if(!due&&day<today)return [{item,group:'today',planned:true,sort:target,day:today,carried:day}];
    const group=day<today?'overdue':day===today?'today':day===days[1]?'tomorrow':days.slice(0,7).includes(day)?day:day.slice(0,7)<lastMonth?day.slice(0,7):day.slice(0,4);
    return [{item,group,planned:!due,sort:target,day}];
  }).sort((a,b)=>compare(a.sort,b.sort)||compare(String(field(a.item,'name')),String(field(b.item,'name')))).filter(row=>!filter||(filter==='past'?row.day<today:filter==='future'?row.day>days[6]:row.day===filter));
}
export const calendarViewLoad = (total:number):0|1|2|3 => total<=0?0:total===1?1:total<=3?2:3;
export function calendarViewDays(items:Item[], context:CalendarViewContext) {
  const days:Record<string,{total:number;due:number;planned:number}>={};
  const today=context.days[0],end=context.days[6];
  let past=0,future=0;
  for(const row of calendarView(items,context)){
    const count=days[row.day]??={total:0,due:0,planned:0};
    count.total++;count[row.planned?'planned':'due']++;
    if(row.day<today)past++;else if(row.day>end)future++;
  }
  return {days,past,future};
}

export function calendarViewNewDueAt(filter:string, context:CalendarViewContext):string {
  const day=/^\d{4}-\d{2}-\d{2}$/.test(filter)?filter:context.days[filter==='future'?7:0];
  return `${day}T17:00`;
}
