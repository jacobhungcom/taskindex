import { getLanguage, t } from './i18n';
import { icon } from './icons';
import { BLOCKED_SCHEMES } from '../core/url';

export type Picker = {entity:'task'|'project';itemId:string;field:string;month:string;day:string;time:string};
const pad=(n:number)=>String(n).padStart(2,'0');
export const calendarDay=(d:Date)=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
export function monthDays(month:string):{day:string;outside:boolean}[] {
 const [year,m]=month.split('-').map(Number),first=new Date(year,m-1,1,12);
 const start=new Date(year,m-1,1-first.getDay(),12);
 return Array.from({length:42},(_,i)=>{const date=new Date(start);date.setDate(start.getDate()+i);return {day:calendarDay(date),outside:date.getMonth()!==m-1};});
}
export function shiftMonth(month:string,delta:number):string {
 const [year,m]=month.split('-').map(Number);return calendarDay(new Date(year,m-1+delta,1,12)).slice(0,7);
}
// Accept explicit local dates; never turn a floating time into a UTC timestamp.
// Default times when only a day is given or a date shortcut is used (user's choice, 2026-10-20).
export { DEFAULT_TIMES } from '../core/dates';
import { parseDateInput as parseCoreDate } from '../core/dates';
export function parseDateInput(raw:string,defaultTime?:string,now=new Date()):string|null|undefined { return parseCoreDate(raw,defaultTime,now.getFullYear()); }
export function calendarMarkup(picker:Picker,today:string,shortcuts=''):string {
 const [year,month]=picker.month.split('-').map(Number),locale=getLanguage()==='en'?'en-US':'zh-TW';
 const monthName=new Intl.DateTimeFormat(locale,{month:'long',year:'numeric'}).format(new Date(year,month-1,1,12));
 const week=Array.from({length:7},(_,i)=>new Intl.DateTimeFormat(locale,{weekday:'narrow'}).format(new Date(2026,9,18+i,12)));
 return `<div class="calendar-popover" role="dialog" aria-label="${t('calendar.title')}"><header><strong aria-live="polite">${monthName}</strong><button type="button" id="calendar-prev" class="icon-button" data-calendar-month="-1" aria-label="${t('calendar.previous')}"><span class="rotate-back">${icon('chevron-right',16)}</span></button><button type="button" id="calendar-next" class="icon-button" data-calendar-month="1" aria-label="${t('calendar.next')}">${icon('chevron-right',16)}</button></header><div class="calendar-week" aria-hidden="true">${week.map(d=>`<span>${d}</span>`).join('')}</div><div class="calendar-grid" role="group" aria-label="${t('calendar.days')}">${monthDays(picker.month).map(({day,outside})=>`<button type="button" id="calendar-day-${day}" data-calendar-day="${day}" class="${outside?'outside':''} ${day===picker.day?'chosen':''} ${day===today?'today':''}" aria-label="${day}" aria-pressed="${day===picker.day}" ${day===today?'aria-current="date"':''}>${Number(day.slice(-2))}</button>`).join('')}</div>${shortcuts}<div class="calendar-time"><span>${t('calendar.time')}</span><label class="sr-only" for="calendar-hour">${t('calendar.hour')}</label><input id="calendar-hour" type="number" inputmode="numeric" min="0" max="23" value="${Number(picker.time.slice(0,2))}" aria-label="${t('calendar.hour')}"><span>:</span><label class="sr-only" for="calendar-minute">${t('calendar.minute')}</label><input id="calendar-minute" type="number" inputmode="numeric" min="0" max="59" value="${Number(picker.time.slice(3,5))}" aria-label="${t('calendar.minute')}"><small>${t('calendar.clock')}</small></div><footer><button type="button" id="calendar-today" class="text-button">${t('dates.today')}</button><span></span><button type="button" id="calendar-cancel" class="text-button">${t('calendar.cancel')}</button><button type="button" id="calendar-done" class="primary">${t('calendar.apply')}</button></footer></div>`;
}
// Out-of-range typing (e.g. hour 123) must not corrupt the stored HH:mm.
export function pickerTime(hour:string,minute:string):string {
 const clamp=(raw:string,max:number)=>pad(Math.min(max,Math.max(0,Math.trunc(Number(raw))||0)));
 return `${clamp(hour,23)}:${clamp(minute,59)}`;
}
export { noteUrls } from '../core/url';
