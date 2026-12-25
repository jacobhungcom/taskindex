import type { StoredTransaction } from '../protocol';
import { fromDays, toDays } from './created';
import type { State } from './types';

// Moving from iCloud to a self-hosted server uploads transactions unchanged, but the server stamps
// them with the uploading phone's token and the upload time. The HLC still holds when and where each one was written, and
// device ids made in iCloud mode start with "ios-" (ICloudAccount.deviceId); server token ids never do.
const MOVED=/^([0-9]{13})\.[0-9]{4}\.(ios-[A-Za-z0-9-]+)$/;
const pad=(n:number,width=2)=>String(n).padStart(width,'0');

export function isoFromMs(ms:number):string {
 const day=Math.floor(ms/86400000),rest=ms-day*86400000;
 return `${fromDays(toDays('1970-01-01')+day)}T${pad(Math.floor(rest/3600000))}:${pad(Math.floor(rest/60000)%60)}:${pad(Math.floor(rest/1000)%60)}.${pad(rest%1000,3)}Z`;
}
function moved(tx:Pick<StoredTransaction,'hlc'|'deviceId'>):{deviceId:string;at:string}|null {
 const match=MOVED.exec(tx.hlc);
 return match&&match[2]!==tx.deviceId?{deviceId:match[2],at:isoFromMs(Number(match[1]))}:null;
}
/** The device that wrote the transaction, even after a move. */
export const writerOf=(tx:Pick<StoredTransaction,'hlc'|'deviceId'>):string=>moved(tx)?.deviceId??tx.deviceId;
/** When it was written: the server time, or for a moved transaction the original device's time. */
export const writtenAt=(tx:Pick<StoredTransaction,'hlc'|'deviceId'|'receivedAt'>):string=>moved(tx)?.at??tx.receivedAt;

export const isICloudDevice=(id:string):boolean=>id.startsWith('ios-');
/** iCloud never stored device names, so moved phones are told apart by number, in the order they first appear in the log.
 *  0 when there is only one (no number needed), null when the id is not an iCloud device. */
export function movedDeviceNumber(state:State,id:string):number|null {
 if(!isICloudDevice(id))return null;
 const first=new Map<string,number>();
 for(const tx of Object.values(state.transactions))if(isICloudDevice(tx.deviceId)&&tx.seq<(first.get(tx.deviceId)??Infinity))first.set(tx.deviceId,tx.seq);
 if(first.size<2)return 0;
 const order=[...first].sort((a,b)=>a[1]-b[1]).map(([device])=>device),index=order.indexOf(id);
 return index<0?0:index+1;
}
