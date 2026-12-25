import type { StoredTransaction } from '../protocol';
import { writtenAt } from './origin';
import { asPayload } from './payload';
import type { Item, Op } from './types';

// Task id -> server ISO time of the transaction that first created it (the original time if it moved from iCloud).
export type CreatedIndex = Map<string,string>;

export function recordCreated(index:CreatedIndex,tx:StoredTransaction):void {
 const payload=asPayload(tx.payload);
 if(!payload||!tx.receivedAt)return;
 for(const op of payload.ops as Op[])if(op.op==='create'&&op.entity==='task'&&!index.has(op.id))index.set(op.id,writtenAt(tx));
}

export const toDays=(d:string)=>{const [y,m,dd]=d.split('-').map(Number);const a=Math.floor((14-m)/12),yy=y+4800-a,mm=m+12*a-3;return dd+Math.floor((153*mm+2)/5)+365*yy+Math.floor(yy/4)-Math.floor(yy/100)+Math.floor(yy/400)-32045;};
export const fromDays=(n:number)=>{const a=n+32044,b=Math.floor((4*a+3)/146097),c=a-Math.floor(146097*b/4),d=Math.floor((4*c+3)/1461),e=c-Math.floor(1461*d/4),m=Math.floor((5*e+2)/153);const dd=e-Math.floor((153*m+2)/5)+1,mm=m+3-12*Math.floor(m/10),yy=100*b+d-4800+Math.floor(m/10);return `${String(yy).padStart(4,'0')}-${String(mm).padStart(2,'0')}-${String(dd).padStart(2,'0')}`;};

// UTC ISO timestamp -> floating Asia/Taipei time (UTC+8, no DST).
export function taipeiFloating(iso:string):string|null {
 const match=/^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d)/.exec(iso);
 if(!match)return null;
 const minutes=Number(match[2])*60+Number(match[3])+8*60;
 const day=fromDays(toDays(match[1])+Math.floor(minutes/1440)),rest=minutes%1440;
 return `${day}T${String(Math.floor(rest/60)).padStart(2,'0')}:${String(rest%60).padStart(2,'0')}`;
}

// originCreatedAt (calibrated from the imported source) wins over the log time.
export function createdAt(item:Item,index:CreatedIndex):string|null {
 const origin=item.fields.originCreatedAt?.value;
 if(typeof origin==='string')return origin;
 const received=index.get(item.id);
 return received?taipeiFloating(received):null;
}

// Adds createdAt to task rows (full or compact) and keeps only rows created at or before createdBefore.
export function withCreated<T extends {id:string}>(rows:T[],tasks:Record<string,Item>,index:CreatedIndex,createdBefore?:string):(T&{createdAt:string|null})[] {
 const out=rows.map(row=>({...row,createdAt:tasks[row.id]?createdAt(tasks[row.id],index):null}));
 return createdBefore?out.filter(row=>row.createdAt!==null&&row.createdAt<=createdBefore):out;
}
