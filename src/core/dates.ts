import { shiftDay } from './timeline';
export const DEFAULT_TIMES:Record<string,string>={dueAt:'17:00',deferAt:'08:00',plannedAt:'08:00',plannedEndAt:'17:00'};
const pad=(n:number)=>String(n).padStart(2,'0');
const daysInMonth=(y:number,m:number)=>[31,(y%4===0&&(y%100!==0||y%400===0))?29:28,31,30,31,30,31,31,30,31,30,31][m-1];
export function parseDateInput(raw:string,defaultTime:string|undefined,yearNow:number):string|null|undefined {
 const text=raw.trim().replace(/\s+/g,' ');
 if(!text)return null;
 const parts=text.split(/[T ]/);
 if(parts.length>2)return undefined;
 const [datePart,timePart]=parts;
 let y:string,mo:string,d:string,r:RegExpExecArray|null;
 if((r=/^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/.exec(datePart)))[y,mo,d]=[r[1],r[3],r[4]];
 else if((r=/^(\d{4})(\d{2})(\d{2})$/.exec(datePart)))[y,mo,d]=[r[1],r[2],r[3]];
 else if((r=/^(\d{1,2})([-/.])(\d{1,2})$/.exec(datePart)))[y,mo,d]=[String(yearNow),r[1],r[3]];
 else if((r=/^(\d{2})(\d{2})$/.exec(datePart)))[y,mo,d]=[String(yearNow),r[1],r[2]];
 else return undefined;
 let h:string,mi:string;
 if(timePart===undefined){if(!defaultTime)return undefined;[h,mi]=defaultTime.split(':');}
 else if((r=/^(\d{1,2}):(\d{2})$/.exec(timePart)))[h,mi]=[r[1],r[2]];
 else if((r=/^(\d{2})(\d{2})$/.exec(timePart)))[h,mi]=[r[1],r[2]];
 else if((r=/^(\d{1,2})$/.exec(timePart)))[h,mi]=[r[1],'00'];
 else return undefined;
 const year=Number(y),month=Number(mo),day=Number(d),date=`${y}-${pad(month)}-${pad(day)}`;
 if(year<100||year>9999||month<1||month>12||day<1||day>daysInMonth(year,month)||Number(h)>23||Number(mi)>59)return undefined;
 return `${date}T${pad(Number(h))}:${mi}`;
}

export type DateShortcut = 'today'|'day'|'week'|'month';
export function calendarDate(day:string,raw:string,defaultTime:string):string { return `${day}T${raw ? raw.slice(11,16) : defaultTime}`; }
export function shortcutDate(raw:string,action:DateShortcut,now:string,defaultTime:string):string {
 const base=raw||`${now.slice(0,10)}T${defaultTime}`;
 if(action==='today')return calendarDate(now.slice(0,10),base,defaultTime);
 let day=base.slice(0,10);
 if(action==='month'){let [y,m,d]=day.split('-').map(Number);if(++m===13){m=1;y++;}day=`${y}-${pad(m)}-${pad(Math.min(d,daysInMonth(y,m)))}`;}
 else day=shiftDay(day,action==='week'?7:1);
 return calendarDate(day,base,defaultTime);
}
