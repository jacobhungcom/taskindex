/// <reference types="@cloudflare/vitest-plugin/types" />
import { env } from 'cloudflare:workers';
import { runInDurableObject, runDurableObjectAlarm } from 'cloudflare:test';
import { expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/worker';
import { localInstant } from '../src/notify';
const call=(path:string,method='GET',token='test-admin-token',body?:unknown)=>worker.fetch(new Request('https://example.test'+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})}),env as Env);
async function fixture(){const userId='notify-'+crypto.randomUUID();const make=async(kind:string)=>(await (await call('/admin/tokens','POST',undefined,{userId,kind,name:'notify test'})).json() as {token:string}).token;return {device:await make('device'),ai:await make('ai'),stub:(env as Env).USER_LOG.get((env as Env).USER_LOG.idFromName(userId))};}
it('protects device-only endpoints, validates partial settings and never exposes credentials or puts them in transactions',async()=>{
 const {device,ai,stub}=await fixture();
 for(const [path,method] of [['/v1/notifications','GET'],['/v1/notifications','PUT'],['/v1/notifications','DELETE'],['/v1/notifications/test','POST']])expect((await call(path,method,ai,method==='PUT'?{}:undefined)).status).toBe(403);
 for(const body of [{enabled:true},{url:'http://127.0.0.1/x'},{url:'http://external.test/x'},{url:'https://a.test/'+ 'x'.repeat(2048)},{header:'Host'},{header:'X\r\nBad'},{key:'x\nBad'},{prefix:'\n'},{quiet:{enabled:true,start:'24:00',end:'07:00'}},null,[]])expect((await call('/v1/notifications','PUT',device,body)).status).toBe(400);
 const secret='private-notify-key',url='https://receiver.test/private-url';
 expect((await call('/v1/notifications','PUT',device,{url,key:secret,header:'X-Sender',prefix:'',enabled:true})).status).toBe(200);
 expect((await call('/v1/notifications','PUT',device,{quiet:{enabled:false,start:'23:00',end:'07:00'}})).status).toBe(200);
 const get=await call('/v1/notifications','GET',device),text=await get.text();expect(get.headers.get('Cache-Control')).toBe('no-store');expect(text).not.toContain(secret);expect(text).not.toContain(url);expect(JSON.parse(text)).toMatchObject({configured:true,enabled:true,header:'X-Sender',prefix:''});expect(await (await call('/v1/tx','GET',device)).text()).not.toContain(secret);
 await runInDurableObject(stub,async(instance)=>{
  const mock=vi.spyOn(globalThis,'fetch').mockImplementation(async(_url,init)=>{expect(_url).toBe(url);const headers=new Headers(init?.headers);expect(headers.get('X-Sender')).toBe(secret);expect(headers.get('Content-Type')).toBe('application/json');const bytes=new TextEncoder(),key=await crypto.subtle.importKey('raw',bytes.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);const sig=headers.get('X-GTD-Signature')!.slice(7);expect(await crypto.subtle.verify('HMAC',key,Uint8Array.from(sig.match(/../g)!,h=>parseInt(h,16)),bytes.encode(String(init?.body)))).toBe(true);expect(JSON.parse(String(init?.body))).toMatchObject({type:'test'});expect(init?.redirect).toBe('manual');return new Response(secret+' '+url,{status:202});});
  try{const result=await (await instance.fetch(new Request('https://internal/internal/notifications/test',{method:'POST'}))).text();expect(result).toContain('202');expect(result).not.toContain(secret);expect(result).not.toContain(url);}finally{mock.mockRestore();}
 });
 await call('/v1/notifications','DELETE',device);expect(await (await call('/v1/notifications','GET',device)).json()).toMatchObject({configured:false,enabled:false});await runInDurableObject(stub,async(_instance,ctx)=>expect(await ctx.storage.getAlarm()).toBeNull());
});
it('schedules on append/writeOps, merges due tasks, retries persistently, abandons only after three retries, and suppresses completed/old periods',async()=>{
 const {device,ai,stub}=await fixture();
 await call('/v1/notifications','PUT',device,{url:'https://mock.test/notify',key:'test-key',enabled:true,quiet:{enabled:false,start:'23:00',end:'07:00'}});
 const due='2099-01-01T17:00',time=localInstant(due);
 await runInDurableObject(stub,async(_instance,ctx)=>{const s=JSON.parse(ctx.storage.sql.exec('SELECT data FROM notification_settings').one().data as string);s.enabledAt=time-60000;ctx.storage.sql.exec('UPDATE notification_settings SET data=?',JSON.stringify(s));});
 const root=crypto.randomUUID();
 const response=await call('/v1/tx','POST',device,{transactions:[{id:root,parents:[],hlc:'1792500000000.0000.dev',payload:{v:1,ops:['a','b','done','old'].map(id=>({op:'create',entity:'task',id,fields:{name:id,location:{kind:'inbox'},dueAt:id==='old'?'2098-12-31T17:00':due,...(id==='done'?{status:'completed'}:{})}}))}}]});expect(response.status).toBe(200);
 await runInDurableObject(stub,async(instance,ctx)=>{
  expect(await ctx.storage.getAlarm()).toBe(time);
  // Reconstruct cached state from durable transactions before firing a delayed alarm.
  (instance as unknown as {state:unknown}).state=null;
  const now=vi.spyOn(Date,'now').mockReturnValue(time+3000),mock=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>new Response('retry',{status:500}));
  try{
   await instance.alarm!();expect(mock).toHaveBeenCalledTimes(1);const payload=JSON.parse(String(mock.mock.calls[0][1]?.body));expect(payload.tasks.map((t:{id:string})=>t.id)).toEqual(['a','b']);expect(payload.text).toContain('收件匣');
   for(const delay of [60000,300000,900000]){const at=await ctx.storage.getAlarm();expect(at).toBe(Date.now()+delay);now.mockReturnValue(at!);await instance.alarm!();}
   expect(mock).toHaveBeenCalledTimes(4);expect(await ctx.storage.getAlarm()).toBeNull();expect(ctx.storage.sql.exec("SELECT outcome FROM notification_occurrences").toArray()).toEqual([{outcome:'abandoned'},{outcome:'abandoned'}]);
  }finally{now.mockRestore();mock.mockRestore();}
 });
 // MCP's writeOps uses the same scheduling hook. Altering dueAt starts a fresh period.
 const next='2099-01-02T17:00',nextTime=localInstant(next);
 const tokenId=await (await stub.fetch(new Request('https://internal/internal/auth',{method:'POST',body:JSON.stringify({token:ai})}))).json() as {id:string};
 expect((await stub.fetch(new Request('https://internal/internal/write-ops',{method:'POST',body:JSON.stringify({ops:[{op:'set',entity:'task',id:'a',field:'dueAt',value:next}],tokenId:tokenId.id,requestId:'r',txId:'next-period'})}))).status).toBe(200);
 await runInDurableObject(stub,async(instance,ctx)=>{
  expect(await ctx.storage.getAlarm()).toBe(nextTime);const now=vi.spyOn(Date,'now').mockReturnValue(nextTime+1000),mock=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>new Response('ok',{status:200}));
  try{await instance.alarm!();await instance.alarm!();expect(mock).toHaveBeenCalledTimes(1);expect(ctx.storage.sql.exec("SELECT outcome FROM notification_occurrences WHERE task_id='a' AND due_at=?",next).one().outcome).toBe('sent');expect(await ctx.storage.getAlarm()).toBeNull();}finally{mock.mockRestore();now.mockRestore();}
 });
 expect(await runDurableObjectAlarm(stub)).toBe(false);
});
it('keeps retry batches independent of new due tasks and cancels a completed task before retry',async()=>{
 const {device,stub}=await fixture();const first=localInstant('2099-01-01T09:00');
 // This scenario jumps to 2099 to test due scheduling, not session expiry.
 await runInDurableObject(stub,(_instance,ctx)=>{ctx.storage.sql.exec("UPDATE tokens SET never_expire=1 WHERE kind='device'");});
 await call('/v1/notifications','PUT',device,{url:'https://mock.test/notify',key:'local-key',enabled:true,quiet:{enabled:false,start:'23:00',end:'07:00'}});
 let parent='';const append=async(ops:unknown[])=>{const id=crypto.randomUUID();expect((await call('/v1/tx','POST',device,{transactions:[{id,parents:parent?[parent]:[],hlc:`${Date.now()}.0000.test`,payload:{v:1,ops}}]})).status).toBe(200);parent=id;};
 await append([{op:'create',entity:'task',id:'first',fields:{name:'First',dueAt:'2099-01-01T09:00',location:{kind:'inbox'}}},{op:'create',entity:'task',id:'new',fields:{name:'New',dueAt:'2099-01-01T09:01',location:{kind:'inbox'}}}]);
 const now=vi.spyOn(Date,'now').mockReturnValue(first),mock=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>new Response('busy',{status:500}));
 try{
  expect(await runDurableObjectAlarm(stub)).toBe(true);expect(mock).toHaveBeenCalledTimes(1);
  // First retry at 09:01 fails; its next retry is 09:06. New's first failure has retry at 09:02.
  now.mockReturnValue(first+60000);expect(await runDurableObjectAlarm(stub)).toBe(true);expect(JSON.parse(String(mock.mock.calls[1][1]?.body)).tasks).toHaveLength(2);
  await runInDurableObject(stub,async(_instance,ctx)=>expect(await ctx.storage.getAlarm()).toBe(first+120000));
  await append([{op:'set',entity:'task',id:'new',field:'status',value:'completed'}]);
  now.mockReturnValue(first+120000);await runDurableObjectAlarm(stub);expect(mock).toHaveBeenCalledTimes(2);
  await runInDurableObject(stub,async(_instance,ctx)=>expect(await ctx.storage.getAlarm()).toBe(first+360000));
  mock.mockImplementation(async()=>new Response('ok'));now.mockReturnValue(first+360000);await runDurableObjectAlarm(stub);expect(JSON.parse(String(mock.mock.calls[2][1]?.body)).tasks.map((t:{id:string})=>t.id)).toEqual(['first']);
 }finally{mock.mockRestore();now.mockRestore();}
});
it('does not follow redirects, limits/redacts response text, and times out requests after ten seconds',async()=>{
 const {stub}=await fixture();
 await runInDurableObject(stub,async instance=>{
  const object=instance as unknown as {sendNotification(settings:unknown,tasks:null):Promise<{status?:number;response?:string;error?:string}>};
  const settings={url:'https://mock.test/secret',key:'fake-secret',header:'Authorization',prefix:'Bearer '};
  const mock=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>new Response('fake-secret '+settings.url+'x'.repeat(1000),{status:307,headers:{Location:'http://external.test/'}}));
  try{
   const result=await object.sendNotification(settings,null);expect(result.status).toBe(307);expect(result.error).toBe('HTTP 307');expect(result.response?.length).toBe(200);expect(result.response).not.toContain(settings.key);expect(result.response).not.toContain(settings.url);expect(mock).toHaveBeenCalledTimes(1);
   vi.useFakeTimers();mock.mockImplementation(async(_url,init)=>new Promise((_resolve,reject)=>init?.signal?.addEventListener('abort',()=>reject(Error('aborted')))));
   const pending=object.sendNotification(settings,null);await vi.advanceTimersByTimeAsync(10000);expect(await pending).toMatchObject({error:'Timeout (10s)'});
  }finally{vi.useRealTimers();mock.mockRestore();}
 });
});
