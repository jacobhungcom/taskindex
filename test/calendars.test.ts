/// <reference types="@cloudflare/vitest-plugin/types" />
import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';
import worker, { type Env } from '../src/worker';
const call=(path:string,method='GET',token='test-admin-token',body?:unknown)=>worker.fetch(new Request('https://example.test'+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),env as Env);
it('keeps URLs outside public metadata/logs and rejects AI access to every calendar operation',async()=>{
 const userId='calendar-'+crypto.randomUUID();
 const make=async(kind:string)=>(await (await call('/admin/tokens','POST',undefined,{userId,kind,name:'calendar test'})).json() as {token:string}).token;
 const device=await make('device'),ai=await make('ai'),url='https://calendar.example.test/private-secret.ics';
 for(const [path,method] of [['/v1/calendars','GET'],['/v1/calendars','POST'],['/v1/calendars/test','PATCH'],['/v1/calendars/test','DELETE'],['/v1/calendar-events?from=2026-10-20&to=2026-10-21','GET']])expect((await call(path,method,ai,method==='POST'||method==='PATCH'?{}:undefined)).status).toBe(403);
 expect((await call('/v1/calendars','POST',device,{name:'Personal',url,color:'#29B3C8'})).status).toBe(201);
 const response=await call('/v1/calendars','GET',device),text=await response.text();expect(text).not.toContain('url');expect(text).not.toContain('private-secret');expect(response.headers.get('Cache-Control')).toBe('no-store');
 const [calendar]=JSON.parse(text);expect(calendar).toMatchObject({name:'Personal',rank:0,enabled:true});
 expect((await call('/v1/calendars/'+calendar.id,'PATCH',device,{enabled:false,rank:5})).status).toBe(200);
 expect(await (await call('/v1/calendar-events?from=2026-10-20&to=2026-10-21','GET',device)).json()).toEqual([]);
 expect((await call('/v1/calendar-events?from=2026-01-01&to=2026-12-31','GET',device)).status).toBe(400);
 expect((await call('/v1/calendars','POST',device,{name:'bad',url:'http://example.com',color:'#29B3C8'})).status).toBe(400);
 expect((await call('/v1/calendars/'+calendar.id,'PATCH',device,{url:'https://calendar.example.test/replacement.ics'})).status).toBe(200);
 expect(await (await call('/v1/tx','GET',device)).text()).not.toContain('private-secret');
 expect((await call('/v1/calendars/'+calendar.id,'DELETE',device)).status).toBe(200);expect(await (await call('/v1/calendars','GET',device)).json()).toEqual([]);
});

it('uses a 15-minute DO feed cache and returns stale data with error IDs after a refresh failure',async()=>{
 const { runInDurableObject }=await import('cloudflare:test');
 const { vi }=await import('vitest');
 const ns=(env as Env).USER_LOG,stub=ns.get(ns.idFromName('calendar-cache-'+crypto.randomUUID()));
 await runInDurableObject(stub,async(instance,ctx)=>{
  const object=instance as unknown as {fetch(request:Request):Promise<Response>;calendarCache:Map<string,{url:string;text:string;fetchedAt:number;retryAt?:number}>};
  ctx.storage.sql.exec('INSERT INTO calendars (id,name,color,rank,enabled,url,created_at) VALUES (?,?,?,?,?,?,?)','fixture','Fixture','#29B3C8',0,1,'https://calendar.example.test/feed.ics',0);
  const text='BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:cached\r\nSUMMARY:Cached event\r\nDTSTART:20261020T090000\r\nDURATION:PT1H\r\nEND:VEVENT\r\nEND:VCALENDAR';
  const mock=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response(text));
  const get=()=>object.fetch(new Request('https://internal/internal/calendar-events?from=2026-10-20&to=2026-10-20'));
  try{
   expect(await (await get()).json()).toMatchObject([{title:'Cached event'}]);expect(mock).toHaveBeenCalledTimes(1);
   expect(await (await get()).json()).toHaveLength(1);expect(mock).toHaveBeenCalledTimes(1);
   object.calendarCache.get('fixture')!.fetchedAt-=900001;
   mock.mockRejectedValue(new Error('simulated outage'));
   const stale=await get();expect(stale.headers.get('X-Calendar-Stale')).toBe('fixture');expect(stale.headers.get('X-Calendar-Errors')).toBe('fixture');expect(await stale.json()).toHaveLength(1);
   await get();expect(mock).toHaveBeenCalledTimes(2); // retry throttled while stale
   await object.fetch(new Request('https://internal/internal/calendars/fixture',{method:'PATCH',body:JSON.stringify({url:'https://calendar.example.test/replacement.ics'})}));
   const replaced=await get();expect(await replaced.json()).toEqual([]);expect(replaced.headers.get('X-Calendar-Stale')).toBe('');expect(replaced.headers.get('X-Calendar-Errors')).toBe('fixture');
  }finally{mock.mockRestore();}
 });
});
