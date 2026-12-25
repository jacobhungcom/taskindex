import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import worker, { type Env } from '../src/worker';
import { canonical } from '../src/core/canonical';
import { esc } from '../src/web/html';
import { noteUrls } from '../src/web/date-picker';

const call = (path:string, method='GET', token?:string, body?:string, type='application/json') => worker.fetch(new Request(`http://example.test${path}`, {method, headers:{...(token?{Authorization:`Bearer ${token}`} : {}),'Content-Type':type},body}), env as Env);
const create = async(kind:string) => {
 const r=await call('/admin/tokens','POST','test-admin-token',JSON.stringify({kind,name:'security',userId:`sec-${crypto.randomUUID()}`}));
 expect(r.status).toBe(201);return (await r.json() as {token:string}).token;
};
describe('S1 security',()=>{
 it('rejects AI access to every device transport before parsing or changing data',async()=>{
  const token=await create('ai');
  for(const [method,path] of [['GET','/v1/tx'],['POST','/v1/tx'],['POST','/v1/ws-ticket'],['PUT',`/v1/attachments/${'a'.repeat(64)}`],['GET',`/v1/attachments/${'a'.repeat(64)}`],['HEAD',`/v1/attachments/${'a'.repeat(64)}`],['GET','/v1/devices'],['POST','/v1/logout'],['GET','/v1/calendars'],['GET','/v1/notifications']]){
   const r=await call(path,method,token);expect(r.status,`${method} ${path}`).toBe(403);
   expect(await r.json()).toEqual({error:'AI tokens can only use /mcp'});
   expect(r.headers.get('Cache-Control')).toBe('no-store');
  }
 });
 it('adds no-store/nosniff on JSON successes and errors including proxied responses',async()=>{
  const token=await create('device');
  for(const [path,auth] of [['/health',undefined],['/v1/tx',undefined],['/v1/tx',token],['/admin/tokens',undefined],['/mcp',token]] as const){
   const r=await call(path,'GET',auth);expect(r.headers.get('Cache-Control')).toBe('no-store');expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff');
  }
  expect((await call('/v1/ws-ticket','POST',token)).status).toBe(201);
 });
 it('sends the bare host to the app, which is the address wrangler deploy prints',async()=>{
  for(const method of ['GET','HEAD']){const r=await call('/',method);expect(r.status,method).toBe(302);expect(r.headers.get('Location')).toBe('/app/');}
  expect((await call('/','POST')).status).not.toBe(302);
 });
 it('checks admin headers of different lengths and wrong same-length values',async()=>{
  for(const token of ['', 'x', 'test-admin-tokem', 'test-admin-token-extra'])for(const path of ['/admin/tokens','/admin/tokens/test-id/revoke'])expect((await call(path,'POST',token,'{}')).status).toBe(401);
 });
 it('forces active content and non-images to download while allowing raster images',async()=>{
  const token=await create('device');
  for(const type of ['text/html','image/svg+xml','application/json','application/octet-stream','text/plain','image/png','IMAGE/JPEG; charset=binary']){
   const body=`<html>${type}</html>`,hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body))),n=>n.toString(16).padStart(2,'0')).join(''),path=`/v1/attachments/${hash}`;
   expect((await call(path,'PUT',token,body,type)).status).toBe(201);
   for(const method of ['GET','HEAD']){
    const r=await call(path,method,token);expect(r.status).toBe(200);expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff');expect(r.headers.get('Content-Disposition')).toBe(['image/png','IMAGE/JPEG; charset=binary'].includes(type)?'inline':'attachment');expect(r.headers.get('Cache-Control')).not.toBe('no-store');
   }
  }
 });
 it('escapes all HTML delimiters and rejects executable note URL schemes',()=>{
  expect(esc(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  for(const text of ['<img src=x onerror=window.__xss=1>','"><svg onload=window.__xss=1>','</textarea><script>window.__xss=1</script>'])expect(esc(text)).not.toMatch(/[<>"']/);
  for(const scheme of ['javascript:window.__xss=1','data:text/html,<script>window.__xss=1</script>','vbscript:window.__xss=1'])expect(noteUrls(scheme)).toEqual([]);
  expect(noteUrls('https://example.test http://example.test things://show?id=abc')).toEqual(['https://example.test','http://example.test','things://show?id=abc']);
  expect(noteUrls('javascript://x%0Aalert(1) file:///etc/passwd data://x obsidian://open?vault=a')).toEqual(['obsidian://open?vault=a']);
 });
});

describe('HLC admission',()=>{
 it('rejects malformed and future new transactions atomically, preserving legacy retries and AI clock safety',async()=>{
  const { runInDurableObject }=await import('cloudflare:test');
  const ns=(env as Env).USER_LOG,stub=ns.get(ns.idFromName(`hlc-${crypto.randomUUID()}`));
  const now=Date.now(),clock=(ms:number)=>`${ms}.0000.d`;
  const tx=(id:string,hlc:string)=>({id,hlc,parents:[],payload:{v:1,ops:[{op:'create',entity:'task',id,fields:{name:id}}]}});
  // Fixed DO clock makes the inclusive boundary and +1 ms rejection exact.
  await runInDurableObject(stub,async(instance,ctx)=>{
   const append=(transactions:unknown[])=>instance.fetch(new Request('http://internal/internal/tx',{method:'POST',headers:{'X-Token-Id':'d'},body:JSON.stringify({transactions})}));
   const original=Date.now;Date.now=()=>now;
   try {
    for(const bad of ['1-0-device',`${now}.0000.`,clock(now)+'\n',clock(now+300001),clock(now+3600000)]){
     expect((await append([tx('rollback',clock(now)),tx('bad',bad)])).status).toBe(400);
     expect(ctx.storage.sql.exec('SELECT id FROM transactions').toArray()).toEqual([]);
    }
    expect((await append([tx('boundary',clock(now+300000))])).status).toBe(200);
    expect((await append([tx('valid',clock(now))])).status).toBe(200);
    // Seed pre-upgrade history directly: admission must never rewrite it.
    for(const [id,hlc] of [['legacy','1-0-device'],['polluted',clock(now+3600000)]]){
     const value=tx(id,hlc);
     ctx.storage.sql.exec('INSERT INTO transactions (id,device_id,request_id,hlc,parents,payload,received_at) VALUES (?,?,NULL,?,?,?,?)',id,'d',hlc,'[]',canonical(value.payload),'');
     expect((await (await append([value])).json()) as object).toMatchObject({results:[{id,status:'duplicate'}]});
     expect((await append([{...value,hlc:'broken'}])).status).toBe(409);
    }
    const result=await instance.fetch(new Request('http://internal/internal/write-ops',{method:'POST',body:JSON.stringify({txId:'ai-safe',tokenId:'ai',requestId:'ai',ops:[{op:'create',entity:'task',id:'ai-task',fields:{name:'safe'}}]})}));
    expect(result.status).toBe(200);
    expect(ctx.storage.sql.exec("SELECT hlc FROM transactions WHERE id='ai-safe'").one().hlc).toBe(`${now}.0000.ai`);
    expect(ctx.storage.sql.exec("SELECT hlc FROM transactions WHERE id='polluted'").one().hlc).toBe(clock(now+3600000));
   } finally { Date.now=original; }
  });
 });
});
