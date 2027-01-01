import { env } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { AuthService } from '../src/auth/service';
import worker, { type Env } from '../src/worker';
import { dueCandidates, localInstant, notificationPayload } from '../src/notify';
import { replay } from '../src/core/state';
import { geocodeAddress, reverseGeocode } from '../src/geocode';
import { publicAppOrigin } from '../src/config';

const body = {username:'owner', password:'selfhost-test-password', confirmPassword:'selfhost-test-password'};
const setupCode = 'local-test-setup-code';
async function isolated(work: (call: (path: string, body?: unknown, origin?: string, ip?: string) => Promise<Response>, sql: SqlStorage) => Promise<void>, config: {setupCode?: string; defaultUsername?: string} = {}, fallback?: string) {
  const ns = (env as Env).USER_LOG;
  const stub = ns.get(ns.idFromName('selfhost-'+crypto.randomUUID()));
  await runInDurableObject(stub, async (_instance, ctx) => {
    const call = (path: string, value?: unknown, origin = 'https://selfhost.example', ip = 'test-ip') =>
      new AuthService(ctx.storage.sql, fallback, fn => ctx.storage.transactionSync(fn), undefined, config).handle(new Request('https://internal/internal/security'+path, {
        method: value === undefined ? 'GET' : 'POST', headers: {'Content-Type':'application/json','X-Auth-Origin':origin,'X-Auth-IP':ip},
        body: value === undefined ? undefined : JSON.stringify(value)
      }));
    await work(call,ctx.storage.sql);
  });
}

it('requires the configured code remotely and locally, and closes setup after success', () => isolated(async (call,sql) => {
  expect(await (await call('/status')).json()).toEqual({setupRequired:true});
  expect((await call('/setup',body)).status).toBe(401);
  expect((await call('/setup',{...body,setupCode:'wrong'})).status).toBe(401);
  expect((await call('/setup',body,'http://localhost:8787')).status).toBe(401);
  expect(sql.exec('SELECT COUNT(*) AS n FROM auth').one().n).toBe(0);
  expect((await call('/setup',{...body,setupCode})).status).toBe(201);
  expect((await call('/setup',{...body,setupCode})).status).toBe(409);
  expect((await call('/login',body)).status).toBe(201);
  expect(JSON.stringify(sql.exec('SELECT * FROM auth').toArray())).not.toContain(setupCode);
  expect(sql.exec('SELECT COUNT(*) AS n FROM transactions').one().n).toBe(0);
}, {setupCode}));

it('counts incorrect setup codes toward the existing IP and global lockout', () => isolated(async (call,sql) => {
  for(let i=0;i<5;i++)expect((await call('/setup',{...body,setupCode:'wrong'})).status).toBe(401);
  expect(sql.exec("SELECT failures FROM auth_attempts WHERE source='ip:test-ip'").one().failures).toBe(5);
  expect(sql.exec("SELECT failures FROM auth_attempts WHERE source='global'").one().failures).toBe(5);
  expect((await call('/setup',{...body,setupCode})).status).toBe(429);
  sql.exec("INSERT OR REPLACE INTO auth_attempts VALUES ('global',50,?,?)",Date.now(),Date.now()+900000);
  expect((await call('/setup',{...body,setupCode},undefined,'other-ip')).status).toBe(429);
}, {setupCode}));

it.each(['https://selfhost.example','https://localhost.evil.test','http://127.0.0.2',''])('rejects unconfigured remote/untrusted setup origin %s', origin => isolated(async (call) => {
  const response=await call('/setup',body,origin);
  expect(response.status).toBe(403);expect(await response.json()).toEqual({error:'setup_code_not_configured'});
}));

it.each(['http://localhost:8787','http://127.0.0.1:8787'])('allows code-free local setup at %s', origin => isolated(async call => {
  expect((await call('/setup',body,origin)).status).toBe(201);
}));

it('uses the actual Worker origin rather than a caller-supplied loopback header', async () => {
  const response = await worker.fetch(new Request('https://selfhost.example/v1/auth/setup', {
    method:'POST',headers:{'Content-Type':'application/json','X-Auth-Origin':'http://localhost:8787'},body:JSON.stringify(body)
  }), {...env,WEB_PASSWORD:undefined} as Env);
  expect(response.status).toBe(403);expect(await response.json()).toEqual({error:'setup_code_not_configured'});
});

it.each([undefined,'legacy-owner'])('defaults legacy fallback username to admin or configured value %s', username => isolated(async call => {
  expect((await call('/login',{username:username??'admin',password:body.password})).status).toBe(201);
}, {defaultUsername:username}, body.password));

it('keeps a stored account username even when the deployment default differs', () => isolated(async call => {
  expect((await call('/setup',body,'http://localhost')).status).toBe(201);
  expect((await call('/login',body)).status).toBe(201);
  expect((await call('/login',{...body,username:'other-default'})).status).toBe(401);
}, {defaultUsername:'other-default'}));

const state = replay([{seq:1,id:'base',hlc:'1',parents:[],deviceId:'d',receivedAt:'',payload:{v:1,ops:[
  {op:'create',entity:'task',id:'task with space',fields:{name:'Reminder',location:{kind:'inbox'},dueAt:'2026-11-08T12:00'}}
]}}]);
it.each([undefined,'','not-a-url','javascript:alert(1)','https://name:secret@example.test'])('still emits due notifications without a link for PUBLIC_APP_URL=%s', url => {
  const tasks=dueCandidates(state,0,{enabled:false,start:'00:00',end:'00:00'},new Set(),url).map(c=>c.task);
  expect(tasks).toHaveLength(1);expect(tasks[0]).not.toHaveProperty('url');
  expect(notificationPayload(tasks,localInstant('2026-11-08T12:00'))).toMatchObject({type:'due',text:expect.stringContaining('Reminder')});
});
it('uses the configured normalized origin in due links', () => {
  const task=dueCandidates(state,0,{enabled:false,start:'00:00',end:'00:00'},new Set(),'https://selfhost.example/')[0].task;
  expect(task.url).toBe('https://selfhost.example/app/#/task/task%20with%20space');
  expect(publicAppOrigin('http://localhost:8787/')).toBe('http://localhost:8787');
  expect(publicAppOrigin('http://external.example')).toBe('');
});

it.each([undefined,'https://selfhost.example/'])('sets a generic or configured geocoder identity without a personal URL', async url => {
  const headers: string[]=[];
  const fetcher=(async (_url: RequestInfo | URL, init?:RequestInit) => {
    headers.push(new Headers(init?.headers).get('User-Agent')!);
    return Response.json([]);
  }) as typeof fetch;
  await geocodeAddress('example address',fetcher,url);
  await reverseGeocode(25,121,fetcher,url);
  expect(headers).toEqual(Array(2).fill('taskindex-selfhost/1.0'+(url?' (https://selfhost.example)':'')));
});
