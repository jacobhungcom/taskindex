import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import worker, { type Env } from '../src/worker';
import type { AppendResult, PullResult, TokenCreated } from '../src/protocol';

const base = 'http://example.test';
const call = (path: string, method = 'GET', token?: string, body?: unknown, headers?: HeadersInit) =>
  worker.fetch(new Request(`${base}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  }), env as Env);
const makeToken = async () => {
  const response = await call('/admin/tokens', 'POST', 'test-admin-token', { kind: 'device', name: 'test' });
  expect(response.status).toBe(201);
  return response.json() as Promise<TokenCreated>;
};
const tx = (id: string, parents: string[] = [], payload: unknown = { v: 1, ops: [{ op: 'create', entity: 'task', id, fields: { name: id, location: { kind: 'inbox' } } }] }) => ({ id, hlc: '0000000000001.0000.device', parents, payload });

describe('DO placement writes',()=>{
  it('allocates unique ranks concurrently and deduplicates after another insert',async()=>{
    const namespace=(env as Env).USER_LOG;
    const stub=namespace.get(namespace.idFromName(`placement-${crypto.randomUUID()}`));
    const write=async(id:string,name=id,placement:Record<string,unknown>={entity:'task',id,container:{kind:'inbox'}})=>{
      const response=await stub.fetch(new Request('https://internal/internal/write-ops',{method:'POST',body:JSON.stringify({
        txId:id,tokenId:'ai',requestId:id,ops:[{op:'create',entity:'task',id,fields:{name,location:{kind:'inbox'}}}],placement
      })}));
      return {status:response.status,value:await response.json() as {seq:number;status:string}};
    };
    const results=await Promise.all(Array.from({length:10},(_,i)=>write(`task-${i}`)));
    expect(results.every(result=>result.status===200)).toBe(true);
    const rows=await (await stub.fetch('https://internal/internal/query',{method:'POST',body:JSON.stringify({kind:'tasks',filter:{}})})).json() as {id:string;rank:string}[];
    expect(new Set(rows.map(row=>row.rank)).size).toBe(10);
    const ordered=[...results].sort((a,b)=>a.value.seq-b.value.seq);
    const byId=new Map(rows.map(row=>[row.id,row.rank]));
    expect(ordered.map(result=>byId.get(`task-${results.indexOf(result)}`))).toEqual([...ordered.map(result=>byId.get(`task-${results.indexOf(result)}`))].sort());
    const first=results[0].value.seq;
    await write('extra');
    expect((await write('task-0')).value).toMatchObject({seq:first,status:'duplicate'});
    expect((await write('task-0','changed')).status).toBe(409);
  });
  it('places a move before and after siblings and deduplicates it',async()=>{
    const namespace=(env as Env).USER_LOG;
    const stub=namespace.get(namespace.idFromName(`placement-${crypto.randomUUID()}`));
    const send=async(body:unknown)=>{
      const response=await stub.fetch(new Request('https://internal/internal/write-ops',{method:'POST',body:JSON.stringify({tokenId:'ai',requestId:'request',...body as object})}));
      return {code:response.status,value:await response.json() as {seq:number;status:string}};
    };
    for(const id of ['a','b','c'])await send({txId:`create-${id}`,ops:[{op:'create',entity:'task',id,fields:{name:id,location:{kind:'inbox'}}}],placement:{entity:'task',id,container:{kind:'inbox'}}});
    const move=(txId:string,id:string,before?:string,after?:string)=>({txId,ops:[{op:'set',entity:'task',id,field:'location',value:{kind:'inbox'}}],placement:{entity:'task',id,container:{kind:'inbox'},before,after}});
    const first=await send(move('move-1','c','a'));
    expect(first.code).toBe(200);
    const second=await send(move('move-2','a',undefined,'b'));
    expect(second.code).toBe(200);
    const rows=await (await stub.fetch('https://internal/internal/query',{method:'POST',body:JSON.stringify({kind:'tasks',filter:{}})})).json() as {id:string;rank:string}[];
    expect(rows.sort((a,b)=>a.rank<b.rank?-1:1).map(row=>row.id)).toEqual(['c','b','a']);
    expect((await send(move('move-1','c','a'))).value).toMatchObject({seq:first.value.seq,status:'duplicate'});
  });
});

describe('transport API', () => {
  it('supports web login, device names, logout, and rate limiting', async () => {
    const webEnv = { ...env, WEB_PASSWORD: 'test-password' } as Env;
    const webCall = (path: string, method = 'GET', token?: string, body?: unknown, customEnv: Env = webEnv) =>
      worker.fetch(new Request(`${base}${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }), customEnv);
    expect((await webCall('/v1/login', 'POST', undefined, { username:'owner', password: 'test-password' }, { ...env, WEB_PASSWORD: undefined } as Env)).status).toBe(401);
    expect((await webCall('/v1/login', 'POST', undefined, { username:'owner', password: 'wrong' })).status).toBe(401);
    const login = await webCall('/v1/login', 'POST', undefined, { username:'owner', password: 'test-password' });
    expect(login.status).toBe(201);
    const created = await login.json() as TokenCreated;
    expect((await webCall('/v1/tx', 'GET', created.token)).status).toBe(200);
    const aiResponse = await call('/admin/tokens', 'POST', 'test-admin-token', { kind: 'ai', name: 'Claude Code' });
    const ai = await aiResponse.json() as TokenCreated;
    const devices = await (await webCall('/v1/devices', 'GET', created.token)).json() as Array<{ id: string; name: string; kind: string; revoked: boolean; token_hash?: string }>;
    expect(devices).toEqual(expect.arrayContaining([expect.objectContaining({ id: created.id, kind: 'device', revoked: false }), expect.objectContaining({ id: ai.id, name: 'Claude Code', kind: 'ai' })]));
    expect(devices.every(device => !('token_hash' in device))).toBe(true);
    expect((await webCall('/v1/logout', 'POST', created.token)).status).toBe(200);
    expect((await webCall('/v1/tx', 'GET', created.token)).status).toBe(401);
    const afterLogout = await (await webCall('/v1/devices', 'GET', (await makeToken()).token)).json() as typeof devices;
    expect(afterLogout.find(device => device.id === created.id)?.revoked).toBe(true);
    for (let i = 0; i < 3; i++) expect((await webCall('/v1/login', 'POST', undefined, { username:'owner', password: 'wrong' })).status).toBe(401);
    const locked = await webCall('/v1/login', 'POST', undefined, { username:'owner', password: 'test-password' });
    expect(locked.status).toBe(429);
    expect((await locked.json() as { retryAfterSeconds: number }).retryAfterSeconds).toBeGreaterThan(0);
  });
  it('appends, deduplicates, rejects conflicts atomically, validates parents, and pages', async () => {
    const { token } = await makeToken();
    const prefix = crypto.randomUUID();
    const first = tx(`${prefix}-a`);
    let response = await call('/v1/tx', 'POST', token, { transactions: [first] });
    expect(response.status).toBe(200);
    expect((await response.json() as AppendResult).results[0].status).toBe('inserted');
    response = await call('/v1/tx', 'POST', token, { transactions: [first] });
    expect((await response.json() as AppendResult).results[0].status).toBe('duplicate');
    response = await call('/v1/tx', 'POST', token, { transactions: [tx(first.id, [], { v: 1, ops: [{ op: 'create', entity: 'task', id: first.id, fields: { name: 'changed' } }] })] });
    expect(response.status).toBe(409);
    response = await call('/v1/tx', 'POST', token, { transactions: [tx(`${prefix}-rollback`), tx(first.id, [], { v: 1, ops: [{ op: 'create', entity: 'task', id: first.id, fields: { name: 'changed' } }] })] });
    expect(response.status).toBe(409);
    response = await call('/v1/tx', 'POST', token, { transactions: [tx(`${prefix}-bad-parent`, ['missing-parent'])] });
    expect(response.status).toBe(400);
    response = await call('/v1/tx', 'POST', token, { transactions: [tx(`${prefix}-b`, [first.id]), tx(`${prefix}-c`, [`${prefix}-b`])] });
    expect(response.status).toBe(200);
    const pulled = await call('/v1/tx?after=0&limit=2', 'GET', token);
    const page = await pulled.json() as PullResult;
    expect(page.snapshot).toBeNull();
    expect(page.transactions.map(t => t.id)).toEqual([first.id, `${prefix}-b`]);
    expect(page.hasMore).toBe(true);
    expect(page.head).toBe(3);
    const finalPage = await (await call(`/v1/tx?after=${page.transactions[1].seq}&limit=2`, 'GET', token)).json() as PullResult;
    expect(finalPage.transactions.map(t => t.id)).toEqual([`${prefix}-c`]);
    expect(finalPage.hasMore).toBe(false);
  });

  it('requires a live token', async () => {
    expect((await call('/v1/tx')).status).toBe(401);
    const { id, token } = await makeToken();
    expect((await call('/v1/tx', 'GET', token)).status).toBe(200);
    expect((await call(`/admin/tokens/${id}/revoke`, 'POST', 'test-admin-token', {})).status).toBe(200);
    expect((await call('/v1/tx', 'GET', token)).status).toBe(401);
  });

  it('rejects unsupported payloads atomically', async () => {
    const { token } = await makeToken();
    const id = crypto.randomUUID();
    const response = await call('/v1/tx', 'POST', token, { transactions: [tx(id), tx(`${id}-bad`, [id], { v: 2, ops: [] })] });
    expect(response.status).toBe(400);
    const page = await (await call('/v1/tx', 'GET', token)).json() as PullResult;
    expect(page.transactions.some(transaction => transaction.id === id)).toBe(false);
  });

  it('rejects IDs that are Object.prototype keys, so they never enter the log', async () => {
    const { token } = await makeToken();
    const id = crypto.randomUUID();
    const payload = (taskId: string) => ({ v: 1, ops: [{ op: 'create', entity: 'task', id: taskId, fields: { name: 'x', location: { kind: 'inbox' } } }] });
    for (const bad of ['__proto__', 'constructor', 'toString']) {
      expect((await call('/v1/tx', 'POST', token, { transactions: [tx(bad)] })).status).toBe(400);
      expect((await call('/v1/tx', 'POST', token, { transactions: [tx(`${id}-${bad}`, [], payload(bad))] })).status).toBe(400);
      expect((await call('/v1/tx', 'POST', token, { transactions: [tx(`${id}-p-${bad}`, [bad])] })).status).toBe(400);
    }
    expect((await call('/v1/tx', 'POST', token, { transactions: [tx(id, [], payload(crypto.randomUUID()))] })).status).toBe(200);
  });

  it('broadcasts a head notice over a hibernatable WebSocket', async () => {
    const { token } = await makeToken();
    const ws = (q: string) => call(`/v1/ws?${q}`, 'GET', undefined, undefined, { Upgrade: 'websocket' });
    expect((await ws(`token=${encodeURIComponent(token)}`)).status).toBe(401);
    const issued = await call('/v1/ws-ticket', 'POST', token);
    expect(issued.status).toBe(201);
    const { ticket } = await issued.json() as { ticket: string };
    const response = await ws(`ticket=${encodeURIComponent(ticket)}`);
    expect(response.status).toBe(101);
    expect((await ws(`ticket=${encodeURIComponent(ticket)}`)).status).toBe(401);
    const socket = response.webSocket!;
    socket.accept();
    const notice = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket notice timeout')), 3000);
      socket.addEventListener('message', (event: MessageEvent) => { clearTimeout(timer); resolve(String(event.data)); }, { once: true });
    });
    const id = crypto.randomUUID();
    expect((await call('/v1/tx', 'POST', token, { transactions: [tx(id)] })).status).toBe(200);
    const message = JSON.parse(await notice);
    expect(message).toMatchObject({ type: 'head', lastTxId: id });
    expect(message.head).toBeGreaterThan(0);
    socket.close();
  });

  it('closes the open WebSocket of a device as soon as it is revoked', async () => {
    const { token } = await makeToken();
    const { token: other } = await makeToken();
    const open = async (t: string) => {
      const { ticket } = await (await call('/v1/ws-ticket', 'POST', t)).json() as { ticket: string };
      const socket = (await call(`/v1/ws?ticket=${encodeURIComponent(ticket)}`, 'GET', undefined, undefined, { Upgrade: 'websocket' })).webSocket!;
      socket.accept();
      return socket;
    };
    const revokedSocket = await open(token), keptSocket = await open(other);
    let keptClosed = false;
    keptSocket.addEventListener('close', () => { keptClosed = true; });
    const closed = new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket was not closed')), 3000);
      revokedSocket.addEventListener('close', (event: CloseEvent) => { clearTimeout(timer); resolve(event.code); }, { once: true });
    });
    expect((await call('/v1/logout', 'POST', token)).status).toBeLessThan(300);
    expect(await closed).toBe(4401);
    expect(keptClosed).toBe(false);
    keptSocket.close();
  });

  it('rejects bad attachment hashes and round trips a valid attachment', async () => {
    const { token } = await makeToken();
    const bytes = new TextEncoder().encode('attachment-test');
    const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
    const wrong = '0'.repeat(64);
    const upload = (hash: string) => worker.fetch(new Request(`${base}/v1/attachments/${hash}`, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: bytes }), env as Env);
    expect((await upload(wrong)).status).toBe(400);
    expect((await upload(sha)).status).toBe(201);
    expect((await upload(sha)).status).toBe(200);
    const downloaded = await call(`/v1/attachments/${sha}`, 'GET', token);
    expect(new Uint8Array(await downloaded.arrayBuffer())).toEqual(bytes);
    const head = await call(`/v1/attachments/${sha}`, 'HEAD', token);
    expect(head.status).toBe(200);
    expect(head.headers.get('Content-Length')).toBe(String(bytes.length));
  });
  it('rejects attachments over 25 MB with 413', async () => {
    const { token } = await makeToken();
    const big = new Uint8Array(25 * 1024 * 1024 + 1);
    const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', big)), b => b.toString(16).padStart(2, '0')).join('');
    const response = await worker.fetch(new Request(`${base}/v1/attachments/${sha}`, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: big }), env as Env);
    expect(response.status).toBe(413);
  });
});

describe('geocode', () => {
  it('only takes device tokens and a non-empty address up to 500 characters', async () => {
    expect((await call('/v1/geocode', 'POST', undefined, { address: 'x' })).status).toBe(401);
    const ai = await (await call('/admin/tokens', 'POST', 'test-admin-token', { kind: 'ai', name: 'geo' })).json() as TokenCreated;
    expect((await call('/v1/geocode', 'POST', ai.token, { address: '臺北市信義區市府路1號' })).status).toBe(403);
    const device = await makeToken();
    expect((await call('/v1/geocode', 'POST', device.token, { address: '  ' })).status).toBe(400);
    expect((await call('/v1/geocode', 'POST', device.token, { address: 'x'.repeat(501) })).status).toBe(400);
    expect((await call('/v1/geocode/reverse', 'POST', ai.token, { lat: 25, lng: 121 })).status).toBe(403);
    for (const bad of [{ lat: 91, lng: 0 }, { lat: '25', lng: 121 }, {}]) expect((await call('/v1/geocode/reverse', 'POST', device.token, bad)).status).toBe(400);
  });
});
