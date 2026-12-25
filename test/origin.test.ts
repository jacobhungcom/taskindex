import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { Env } from '../src/worker';
import { createdAt, recordCreated, type CreatedIndex } from '../src/core/created';
import { isoFromMs, movedDeviceNumber, writerOf, writtenAt } from '../src/core/origin';
import { sameNames } from '../src/core/same-names';
import { replay } from '../src/core/state';
import type { StoredTransaction } from '../src/protocol';

const A='ios-11111111-1111-4111-8111-111111111111',B='ios-22222222-2222-4222-8222-222222222222',TOKEN='tok-phone';
const MOVE='2026-12-24T08:00:00.000Z',ms=(iso:string)=>Date.parse(iso);
const tx=(seq:number,id:string,device:string,written:string,ops:unknown[],parents:string[]=[],deviceId=TOKEN):StoredTransaction=>
 ({seq,id,parents,hlc:`${ms(written)}.0000.${device}`,deviceId,receivedAt:MOVE,payload:{v:1,ops}} as StoredTransaction);
const make=(entity:string,id:string,name:string,extra:Record<string,unknown>={})=>({op:'create',entity,id,fields:{name,...(entity==='task'?{location:{kind:'inbox'}}:{}),...extra}});

describe('where a moved task came from',()=>{
 it('turns milliseconds into ISO time without Date',()=>{
  for(const iso of ['1970-01-01T00:00:00.000Z','2024-02-29T23:59:59.999Z','2026-12-31T16:00:00.007Z','2100-03-01T00:00:00.000Z'])expect(isoFromMs(ms(iso))).toBe(iso);
 });
 it('uses the original device and time for moved transactions only',()=>{
  const moved=tx(1,'a',A,'2026-11-20T01:12:00.000Z',[]),own=tx(2,'b',TOKEN,'2026-12-10T06:05:00.000Z',[]),inICloud=tx(3,'c',A,'2026-11-20T01:12:00.000Z',[],[],A);
  expect([writerOf(moved),writtenAt(moved)]).toEqual([A,'2026-11-20T01:12:00.000Z']);
  expect([writerOf(own),writtenAt(own)]).toEqual([TOKEN,MOVE]);
  expect([writerOf(inICloud),writtenAt(inICloud)]).toEqual([A,MOVE]);
 });
 it('keeps created dates and tells two phones apart by number',()=>{
  const log=[tx(1,'s',TOKEN,'2026-12-01T00:00:00.000Z',[make('task','web','web')]),tx(2,'a',A,'2026-11-20T01:12:00.000Z',[make('task','one','one')])];
  const index:CreatedIndex=new Map();for(const t of log)recordCreated(index,t);
  const single=replay(log);
  expect(createdAt(single.entities.task.one,index)).toBe('2026-11-20T09:12');
  expect(createdAt(single.entities.task.web,index)).toBe('2026-12-24T16:00');
  expect(movedDeviceNumber(single,A)).toBe(0);expect(movedDeviceNumber(single,TOKEN)).toBeNull();
  const both=replay([...log,tx(3,'b',B,'2026-11-21T00:00:00.000Z',[make('task','two','two')],['a'])]);
  expect([movedDeviceNumber(both,A),movedDeviceNumber(both,B)]).toEqual([1,2]);
 });
 it('lists names that exist on both sides, and never merges them',()=>{
  const state=replay([
   tx(1,'s',TOKEN,'2026-12-01T00:00:00.000Z',[make('tag','t-web','工作'),make('tag','t-only','電話'),make('project','p-web','書房'),make('task','w','w'),{op:'tagAdd',taskId:'w',tagId:'t-web'}]),
   tx(2,'a',A,'2026-11-20T00:00:00.000Z',[make('tag','t-ios','工作 '),make('tag','t-twice','家'),make('tag','t-twice2','家'),make('project','p-ios','書房'),make('task','i','i',{location:{kind:'project',id:'p-ios'}}),make('task','j','j',{location:{kind:'task',id:'i'}})])]);
  const rows=sameNames(state,['t-ios','t-twice','t-twice2','p-ios']);
  expect(rows.map(r=>[r.entity,r.name,r.rows.map(x=>[x.id,x.moved,x.count])])).toEqual([
   ['tag','工作',[['t-ios',true,0],['t-web',false,1]]],['project','書房',[['p-ios',true,2],['p-web',false,0]]]]);
  expect(sameNames(state,[])).toEqual([]);
 });
 it('the server keeps the time and names the phone after an upload',async()=>{
  const namespace=(env as Env).USER_LOG,stub=namespace.get(namespace.idFromName(`moved-${crypto.randomUUID()}`));
  const sent={id:'m1',parents:[],hlc:`${ms('2026-11-20T01:12:00.000Z')}.0000.${A}`,payload:{v:1,ops:[make('task','one','one')]}};
  const post=(token:string)=>stub.fetch(new Request('https://internal/internal/tx',{method:'POST',headers:{'X-Token-Id':token},body:JSON.stringify({transactions:[sent]})}));
  expect((await post(TOKEN)).status).toBe(200);
  expect((await post(TOKEN)).status).toBe(200);
  // Another login is refused, which is why the app pulls first and skips what is already there.
  expect((await post('other')).status).toBe(409);
  const one=await (await stub.fetch('https://internal/internal/query',{method:'POST',body:JSON.stringify({kind:'task',filter:{id:'one'}})})).json() as any;
  expect(one.createdAt).toBe('2026-11-20T09:12');expect(one.lastModifiedBy).toBe('iPhone (iCloud)');
 });
});
