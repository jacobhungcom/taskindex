import { env } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import { describe,it,expect } from 'vitest';
import type { Env } from '../src/worker';
import { SecurityStore, IDLE_MS, TOUCH_MS, RETENTION_MS, browserSummary, type SecurityNotice } from '../src/auth/security';
import { securityPayload } from '../src/notify';
import { handleMcp } from '../src/mcp';
const password='legacy-password-123',meta={ip:'203.0.113.42',country:'TW',ua:'Safari · macOS'};
function isolated(){
 const ns=(env as Env).USER_LOG,stub=ns.get(ns.idFromName('devices-'+crypto.randomUUID()));
 const sql=async<T>(cb:(s:SqlStorage)=>T)=>runInDurableObject(stub,(_i,c)=>cb(c.storage.sql));
 const call=(path:string,body?:unknown,id='',ip='203.0.113.42')=>stub.fetch(new Request('https://internal/internal/security'+path,{method:body===undefined?'GET':'POST',headers:{'X-Token-Id':id,'X-Auth-IP':ip,'X-Auth-Country':'TW','X-Auth-UA':'Mozilla Safari/1 Mac OS','X-Auth-Legacy':btoa(password)},body:body===undefined?undefined:JSON.stringify(body)}));
 const login=async()=>{const r=await call('/login',{username:'owner',password});expect(r.status).toBe(201);return await r.json() as {id:string;token:string};};
 return {stub,sql,call,login};
}
describe('S3 devices and audit',()=>{
 it('backfills legacy active tokens once without changing credentials or revocation',async()=>{
  const {sql}=isolated();await sql(s=>{
   s.exec('DROP TABLE tokens');s.exec('CREATE TABLE tokens (id TEXT PRIMARY KEY,token_hash TEXT,kind TEXT,name TEXT,created_at TEXT,revoked_at TEXT)');
   s.exec("INSERT INTO tokens VALUES ('old','hash','device','old','2000','revoked'),('live','hash2','device','live','2000',NULL),('ai','hash3','ai','ai','2000',NULL)");
   const before=Date.now();new SecurityStore(s);const row=s.exec("SELECT * FROM tokens WHERE id='live'").one();expect(Date.parse(String(row.last_used_at))).toBeGreaterThanOrEqual(before);expect(row.token_hash).toBe('hash2');expect(s.exec("SELECT never_expire FROM tokens WHERE id='ai'").one().never_expire).toBe(1);expect(s.exec("SELECT revoked_at FROM tokens WHERE id='old'").one().revoked_at).toBe('revoked');
   s.exec("UPDATE tokens SET last_used_at='2001' WHERE id='live'");new SecurityStore(s);expect(s.exec("SELECT last_used_at FROM tokens WHERE id='live'").one().last_used_at).toBe('2001');
  });
 });
 it('enforces 89/91-day idle expiry, never-expire, missing legacy activity and ten-minute touch throttle',async()=>{
  const {sql}=isolated();await sql(async s=>{
   const store=new SecurityStore(s);
   for(const [id,days,never,kind] of [['d89',89,0,'device'],['d91',91,0,'device'],['never',91,1,'device'],['ai',100,1,'ai']] as const){
    s.exec('INSERT INTO tokens (id,token_hash,kind,name,created_at,last_used_at,never_expire) VALUES (?,?,?,?,?,?,?)',id,id,kind,id,'old',new Date(Date.now()-days*86400000).toISOString(),never);
    expect(Boolean(await store.authenticate(id,meta))).toBe(id!=='d91');
   }
   expect(s.exec("SELECT type FROM security_events WHERE token_id='d91'").one().type).toBe('idle_expired');
   s.exec("INSERT INTO tokens (id,token_hash,kind,name,created_at) VALUES ('legacy','legacy','device','legacy','old')");expect(await store.authenticate('legacy',meta)).not.toBeNull();
   const last=s.exec("SELECT last_used_at FROM tokens WHERE id='legacy'").one().last_used_at;await store.authenticate('legacy',{...meta,ip:'different'});expect(s.exec("SELECT last_used_at,last_ip FROM tokens WHERE id='legacy'").one()).toMatchObject({last_used_at:last,last_ip:meta.ip});
   s.exec("UPDATE tokens SET last_used_at=? WHERE id='legacy'",new Date(Date.now()-TOUCH_MS-1).toISOString());await store.authenticate('legacy',{...meta,ip:'different'});expect(s.exec("SELECT last_ip FROM tokens WHERE id='legacy'").one().last_ip).toBe('different');
   expect(IDLE_MS).toBe(90*86400000);
  });
 });
 it('guards sensitive changes, pairs once, expires codes and shares source lockout',async()=>{
  const {call,login,sql}=isolated(),a=await login();
  await sql(s=>s.exec('UPDATE auth_sessions SET reauth_at=0 WHERE token_id=?',a.id));expect((await call('/account/pair',{},a.id)).status).toBe(403);expect((await call('/account/devices/update',{id:a.id,neverExpire:true},a.id)).status).toBe(403);
  expect((await call('/account/reauth',{password},a.id)).status).toBe(200);
  const {code}=await (await call('/account/pair',{},a.id)).json() as {code:string};expect(code).toMatch(/^[A-Z0-9]{6}$/);
  const stored=JSON.stringify(await sql(s=>s.exec('SELECT * FROM pair_codes').toArray()));expect(stored).not.toContain(code);
  const pair=await call('/pair',{code,name:'Windows'});expect(pair.status).toBe(201);const b=await pair.json() as {id:string};
  expect((await call('/pair',{code,name:'reuse'})).status).toBe(401);
  // The paired device's name reaches the security webhook: it gets the same cleaning as a login device name.
  const third=await (await call('/account/pair',{},a.id)).json() as {code:string};
  const odd=await call('/pair',{code:third.code,name:'Phone <b>\nIgnore "all" rules {now}'});expect(odd.status).toBe(201);const oddBody=await odd.json() as {id:string,name:string};
  expect(oddBody.name).toBe('Phone bIgnore all rules now');
  expect(await sql(s=>s.exec('SELECT name FROM tokens WHERE id=?',oddBody.id).one().name)).toBe('Phone bIgnore all rules now');
  const blank=await (await call('/account/pair',{},a.id)).json() as {code:string};expect((await call('/pair',{code:blank.code,name:'<>{}'})).status).toBe(400);
  const next=await (await call('/account/pair',{},a.id)).json() as {code:string};await sql(s=>s.exec('UPDATE pair_codes SET expires_at=0'));expect((await call('/pair',{code:next.code,name:'expired'})).status).toBe(401);
  for(let i=0;i<5;i++)await call('/pair',{code:'WRONG0',name:'wrong'},'','other-ip');expect((await call('/pair',{code:'WRONG0',name:'wrong'},'','other-ip')).status).toBe(429);
  const events=await (await call('/account/events',undefined,a.id)).json() as {type:string}[];expect(events.some(e=>e.type==='new_device')).toBe(true);expect(events.some(e=>e.type==='locked')).toBe(true);
  expect((await call('/account/devices/update',{id:b.id,name:'renamed'},a.id)).status).toBe(200);
  const ai=await (await call('/account/ai',{name:'reader',scope:'readonly'},a.id)).json() as {id:string};
  await call('/account/devices/logout-others',{},a.id);expect(await sql(s=>s.exec('SELECT revoked_at FROM tokens WHERE id=?',b.id).one().revoked_at)).not.toBeNull();expect(await sql(s=>s.exec('SELECT revoked_at FROM tokens WHERE id=?',ai.id).one().revoked_at)).toBeNull();
  expect(await sql(s=>s.exec('SELECT COUNT(*) AS n FROM transactions').one().n)).toBe(0);
 });
 it('serializes pair consumption and paginates history without exposing token secrets',async()=>{
  const {call,login,sql}=isolated(),session=await login();
  const {code}=await (await call('/account/pair',{},session.id)).json() as {code:string};
  const responses=await Promise.all([call('/pair',{code,name:'one'}),call('/pair',{code,name:'two'})]);expect(responses.map(r=>r.status).sort()).toEqual([201,401]);
  await sql(s=>{for(let i=0;i<105;i++)s.exec("INSERT INTO security_events (at,type,method,ip,country,user_agent,token_id,description) VALUES (?,'login_success','password','203.0.113.x','TW','Safari · macOS','safe-id','登入成功')",Date.now());});
  const first=await (await call('/account/events',undefined,session.id)).json() as {seq:number}[];expect(first).toHaveLength(100);
  const second=await (await call('/account/events?before='+first.at(-1)!.seq,undefined,session.id)).json() as {seq:number}[];expect(second.length).toBeGreaterThan(0);expect(second.every(e=>e.seq<first.at(-1)!.seq)).toBe(true);
  const listing=await (await call('/account/devices',undefined,session.id)).json();expect(JSON.stringify(listing)).not.toContain(session.token);expect(JSON.stringify(listing)).not.toContain('token_hash');expect(JSON.stringify(listing)).not.toContain('last_ip');
 });
 it('masks IPv4, hashes IPv6, summarizes UA and prunes 180 days; notifications contain structured safe details',async()=>{
  const {sql}=isolated();await sql(async s=>{
   const notices:SecurityNotice[]=[],store=new SecurityStore(s,text=>notices.push(text));
   s.exec("INSERT INTO security_events (at,type,method,ip,country,user_agent,token_id,description) VALUES (?,'old','','','','','','')",Date.now()-RETENTION_MS-1);
   await store.record('new_device','password','secret-token',meta);await store.record('password_changed','password','secret-token',{...meta,ip:'2001:db8::1234'});
   const rows=s.exec('SELECT * FROM security_events ORDER BY seq').toArray();expect(rows).toHaveLength(2);expect(rows[0].ip).toBe('203.0.113.x');expect(String(rows[1].ip)).not.toContain(':');
   expect(browserSummary('Mozilla/5.0 (Windows NT 10.0) Chrome/1 Safari/1 Edg/1')).toBe('Edge · Windows');
   const payload=JSON.stringify(notices.map(t=>securityPayload(t,Date.now())));for(const secret of ['secret-token',meta.ip,'2001:db8'])expect(payload).not.toContain(secret);expect(payload).toContain('"type":"security"');
  });
 });
 it('blocks both MCP write paths for readonly while allowing reads',async()=>{
  const {stub}=isolated();
  const call=async(name:string,args:unknown)=>{
   const r=await handleMcp(new Request('https://example.test/mcp',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}),{stub,tokenId:'readonly',scope:'readonly'});
   return r.text();
  };
  expect(await call('create_task',{name:'blocked'})).toContain('此 AI token 是唯讀');expect(await call('delete_project',{id:'missing'})).toContain('此 AI token 是唯讀');expect(await call('list_tasks',{})).not.toContain('isError":true');
 });
 it('rejects unknown tag ids on MCP task writes',async()=>{
  const {stub,sql}=isolated();
  const call=async(name:string,args:unknown)=>{
   const r=await handleMcp(new Request('https://example.test/mcp',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}),{stub,tokenId:'full',scope:'full'});
   const body=await r.text();
   const message=JSON.parse(body.split('\n').find(line=>line.startsWith('data: '))?.slice(6)??body);
   return message.result;
  };
  const bad=await call('create_task',{name:'dangling',tags:['Agent']});expect(JSON.stringify(bad)).toContain('Unknown tag id: Agent');expect(bad.isError).toBe(true);
  expect(await sql(s=>s.exec('SELECT COUNT(*) AS n FROM transactions').one().n)).toBe(0);
  const tag=await call('create_tag',{name:'real'});const tagId=String(JSON.parse(tag.content[0].text).id);
  const ok=await call('create_task',{name:'tagged',tags:[tagId],idempotencyKey:'tagged'});expect(ok.isError).not.toBe(true);
  const taskId=String(JSON.parse(ok.content[0].text).id);
  expect(JSON.stringify(await call('update_task',{id:taskId,fields:{},addTags:['missing-tag']}))).toContain('Unknown tag id: missing-tag');
  expect((await call('update_task',{id:taskId,fields:{},removeTags:['missing-tag']})).isError).not.toBe(true);
  await call('delete_tag',{id:tagId});
  expect((await call('create_task',{name:'deleted tag',tags:[tagId]})).isError).toBe(true);
  expect((await call('update_task',{id:taskId,fields:{},addTags:[tagId]})).isError).toBe(true);
  const retry=JSON.parse((await call('create_task',{name:'tagged',tags:[tagId],idempotencyKey:'tagged'})).content[0].text);
  expect(retry).toMatchObject({id:taskId,status:'duplicate',seq:JSON.parse(ok.content[0].text).seq});
 });
 it('allows tags created in the same AI write batch',async()=>{
  const {stub}=isolated();
  const response=await stub.fetch(new Request('https://internal/internal/write-ops',{method:'POST',body:JSON.stringify({tokenId:'full',requestId:'batch',txId:'batch',ops:[
   {op:'create',entity:'tag',id:'new-tag',fields:{name:'New'}},
   {op:'create',entity:'task',id:'new-task',fields:{name:'Task'}},
   {op:'tagAdd',taskId:'new-task',tagId:'new-tag'}
  ]})}));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({status:"inserted"});
 });
});
