// Shared Monday–Friday calendar, extracted from draft-schedule for CPM reuse.
import { dayDistance, shiftDay } from './timeline';

// 2024-01-01 was a Monday: 0 = Monday ... 6 = Sunday.
const weekday=(day:string)=>((dayDistance('2024-01-01',day)%7)+7)%7;
export const isWorkday=(day:string)=>weekday(day)<5;
export const nextWorkday=(day:string)=>{let d=day;while(!isWorkday(d))d=shiftDay(d,1);return d;};
export const previousWorkday=(day:string)=>{let d=day;while(!isWorkday(d))d=shiftDay(d,-1);return d;};
// Move n working days from a working day (n < 0 goes back). A weekend start counts from the nearest working day.
export function addWorkdays(day:string,n:number):string {
 let d=n>=0?nextWorkday(day):previousWorkday(day),left=Math.abs(n);const step=n>=0?1:-1;
 while(left>0){d=shiftDay(d,step);if(isWorkday(d))left--;}
 return d;
}
// Working days after `from` up to and including `to` (0 when to <= from).
export function workdaysBetween(from:string,to:string):number {let n=0;for(let d=shiftDay(from,1);d<=to;d=shiftDay(d,1))if(isWorkday(d))n++;return n;}

