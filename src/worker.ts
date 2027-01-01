import { geocodeAddress, reverseGeocode } from './geocode';
import { BACKUP_USERS } from './backup';
import type { TokenCreated } from './protocol';
import { handleMcp } from './mcp';
import { ATTACHMENT_MAX_BYTES } from './core/attachments';
export { UserLog } from './user-log';

export interface Env {
  USER_LOG: DurableObjectNamespace;
  ATTACHMENTS: R2Bucket;
  ADMIN_TOKEN: string;
  WEB_PASSWORD?: string;
  PUBLIC_APP_URL?: string;
  DEFAULT_USERNAME?: string;
  SETUP_CODE?: string;
  ALLOW_HTTP_CALENDAR?: string;
  ALLOW_HTTP_NOTIFY?: string;
  NOTIFY_RETRY_MS?: string;
  AUTH_LIMIT?: RateLimit;
}

const json = (value: unknown, status = 200) => Response.json(value, { status });
// Names starting with __ are reserved for internal objects such as the user registry.
const validUser = (value: unknown): value is string => typeof value === 'string' && /^(?!__)[A-Za-z0-9_-]{1,64}$/.test(value);
// Every userId gets its own Durable Object, and a token names its userId. Without this check, anyone could make up
// tokens for new names and have the account create (and keep paying for) one empty object per name.
// 'me' is the owner; other users exist only after POST /admin/tokens registers them.
const REGISTRY = '__users';
const knownUsers = new Set<string>(['me']);
const registered = async (env: Env, userId: string): Promise<boolean> => {
  if (knownUsers.has(userId)) return true;
  const response = await env.USER_LOG.get(env.USER_LOG.idFromName(REGISTRY)).fetch(new Request('https://internal/internal/registry/has', { method: 'POST', body: JSON.stringify({ userId }) }));
  const known = response.ok && (await response.json() as { known?: boolean }).known === true;
  if (known) knownUsers.add(userId);
  return known;
};
// Sign-in endpoints run before any token check and some hash passwords, so a flood of them uses the account's
// Durable Object time. Count them per client IP; skipped locally, where there is no CF-Connecting-IP.
const rateLimited = async (env: Env, request: Request, url: URL): Promise<boolean> => {
  const ip = request.headers.get('CF-Connecting-IP');
  if (!env.AUTH_LIMIT || !ip || ['localhost', '127.0.0.1'].includes(url.hostname)) return false;
  return !(await env.AUTH_LIMIT.limit({ key: ip })).success;
};
const randomSecret = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const tokenUser = (token: string, prefix = 'u'): string | null => {
  const match = new RegExp(`^${prefix}_([A-Za-z0-9_-]+)\\.([A-Za-z0-9_-]{32,})$`).exec(token);
  if (!match) return null;
  try {
    const user = atob(match[1].replace(/-/g, '+').replace(/_/g, '/'));
    return validUser(user) ? user : null;
  } catch { return null; }
};
const stubFor = (env: Env, userId: string) => env.USER_LOG.get(env.USER_LOG.idFromName(userId));
const proxy = (stub: DurableObjectStub, path: string, method: string, body?: BodyInit | null, extra?: HeadersInit) =>
  stub.fetch(new Request(`https://internal${path}`, { method, body, headers: extra }));
const authorized = async (env: Env, token: string, headers:HeadersInit) => {
  const userId = tokenUser(token);
  if (!userId || !(await registered(env, userId))) return null;
  const stub = stubFor(env, userId);
  const response = await proxy(stub, '/internal/auth', 'POST', JSON.stringify({ token }),headers);
  if (!response.ok) return null;
  const identity = await response.json() as { id: string; kind: 'device' | 'ai' | 'backup'; resetRequired?: boolean; scope?:'full'|'readonly' };
  return { userId, stub, identity };
};
const samePassword = async (given: string, expected: string): Promise<boolean> => {
  const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  // Cloudflare extension; DOM's SubtleCrypto declaration omits it.
  return (crypto.subtle as SubtleCrypto & { timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean }).timingSafeEqual(a, b);
};

async function route(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    const securityHeaders = (tokenId = '') => ({
      'Content-Type': 'application/json', 'X-Token-Id': tokenId,
      'X-Auth-Legacy': btoa(String.fromCharCode(...new TextEncoder().encode(env.WEB_PASSWORD ?? ''))),
      'X-Auth-IP': request.headers.get('CF-Connecting-IP') ?? 'unknown',
      'X-Auth-Country': String(request.cf?.country??''),
      'X-Auth-Region': String(request.cf?.region??''),
      'X-Auth-City': String(request.cf?.city??''),
      'X-Auth-ASO': String(request.cf?.asOrganization??''),
      'X-Auth-UA': request.headers.get('User-Agent')??'',
      'X-Auth-RP': url.hostname,
      'X-Auth-Origin': url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)) ? url.origin : ''
    });
    const authStarted=performance.now();
    const token=request.headers.get('Authorization')?.replace(/^Bearer /,'');
    // Apply backup's allowlist before public login/admin/WS routes as well.
    const preAuth=token?.startsWith('u_')?await authorized(env,token,securityHeaders()):null;
    if(preAuth?.identity.kind==='backup' && !(request.method==='GET' && (url.pathname==='/v1/tx'||url.pathname==='/v1/backup/attachments'||/^\/v1\/attachments\/[a-f0-9]{64}$/.test(url.pathname))))return json({error:'Backup tokens are read only'},403);
    if (url.pathname === '/health' && request.method === 'GET') return json({ ok: true });
    // wrangler deploy prints the bare host; the app lives at /app/ (public/ has no root page).
    if (url.pathname === '/' && (request.method === 'GET' || request.method === 'HEAD')) return new Response(null, { status: 302, headers: { Location: '/app/', 'Cache-Control': 'no-store' } });
    const publicSecurity = new Map([
      ['/v1/pair','/pair'], ['/v1/auth/status','/status'], ['/v1/auth/setup','/setup'], ['/v1/login','/login'],
      ['/v1/auth/reset','/reset'], ['/v1/passkey/login/options','/passkey/login/options'], ['/v1/passkey/login/verify','/passkey/login/verify']
    ]);
    const securityPath = publicSecurity.get(url.pathname);
    if (securityPath) {
      if (await rateLimited(env, request, url)) return Response.json({ error: 'rate_limited' }, { status: 429, headers: { 'Retry-After': '60' } });
      if ((securityPath === '/status' ? request.method !== 'GET' : request.method !== 'POST')) return json({error:'Method not allowed'},405);
      return proxy(stubFor(env,'me'), `/internal/security${securityPath}`, request.method, request.method === 'POST' ? request.body : null, securityHeaders());
    }
    if (url.pathname === '/admin/recovery' && request.method === 'POST') {
      if (!env.ADMIN_TOKEN || !(await samePassword(request.headers.get('Authorization') ?? '', `Bearer ${env.ADMIN_TOKEN}`))) return json({error:'Unauthorized'},401);
      return proxy(stubFor(env,'me'), '/internal/security/admin-recovery','POST','{}',securityHeaders());
    }

    if ((url.pathname === '/admin/backup/run' && request.method === 'POST') || (url.pathname === '/admin/pitr/bookmark' && request.method === 'GET')) {
      if (!env.ADMIN_TOKEN || !(await samePassword(request.headers.get('Authorization') ?? '', `Bearer ${env.ADMIN_TOKEN}`))) return json({error:'Unauthorized'},401);
      const userId = url.searchParams.get('userId') ?? 'me';
      if (!validUser(userId)) return json({error:'Invalid userId'},400);
      return proxy(stubFor(env,userId), `/internal${url.pathname.slice(6)}${url.search}`,request.method, request.method==='POST'?JSON.stringify({userId}):null,securityHeaders());
    }
    if (url.pathname === '/admin/tokens' && request.method === 'POST') {
      if (!env.ADMIN_TOKEN || !(await samePassword(request.headers.get('Authorization') ?? '', `Bearer ${env.ADMIN_TOKEN}`))) return json({ error: 'Unauthorized' }, 401);
      let input: Record<string, unknown>;
      try { input = await request.json() as Record<string, unknown>; } catch { return json({ error: 'Invalid JSON' }, 400); }
      const userId = input.userId ?? 'me';
      if (!validUser(userId) || !['device', 'ai', 'backup'].includes(String(input.kind)) || (input.scope!==undefined && !['full','readonly'].includes(String(input.scope))) || typeof input.name !== 'string' || !input.name.trim() || input.name.length > 100) return json({ error: 'Invalid token details' }, 400);
      if (userId !== 'me') {
        const registry = await proxy(stubFor(env, REGISTRY), '/internal/registry/add', 'POST', JSON.stringify({ userId }));
        if (!registry.ok) return json({ error: 'Registry unavailable' }, 503);
        knownUsers.add(userId);
      }
      const secret = randomSecret();
      const encodedUser = btoa(userId).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const token = `u_${encodedUser}.${secret}`;
      const response = await proxy(stubFor(env, userId), '/internal/admin/create', 'POST', JSON.stringify({ token, kind: input.kind, name: input.name, scope: input.scope??'full' }),securityHeaders());
      const created = await response.json() as Omit<TokenCreated, 'token' | 'userId' | 'kind'> & {kind:'device'|'ai'|'backup'};
      return json({ ...created, token, userId }, response.status);
    }
    const revoke = /^\/admin\/tokens\/([A-Za-z0-9-]+)\/revoke$/.exec(url.pathname);
    if (revoke && request.method === 'POST') {
      if (!env.ADMIN_TOKEN || !(await samePassword(request.headers.get('Authorization') ?? '', `Bearer ${env.ADMIN_TOKEN}`))) return json({ error: 'Unauthorized' }, 401);
      let input: Record<string, unknown> = {};
      try { input = await request.json() as Record<string, unknown>; } catch { /* empty body defaults to me */ }
      const userId = input.userId ?? 'me';
      if (!validUser(userId)) return json({ error: 'Invalid userId' }, 400);
      return proxy(stubFor(env, userId), `/internal/admin/revoke/${revoke[1]}`, 'POST',null,securityHeaders());
    }

    // Browser WebSockets cannot set Authorization headers, so /v1/ws takes a short-lived, single-use ticket
    // from POST /v1/ws-ticket instead of the long-lived token (keeps tokens out of URL logs).
    if (url.pathname === '/v1/ws' && request.method === 'GET') {
      const ticket = url.searchParams.get('ticket');
      const userId = ticket ? tokenUser(ticket, 't') : null;
      if (!ticket || !userId || !(await registered(env, userId))) return json({ error: 'Unauthorized' }, 401);
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return json({ error: 'WebSocket upgrade required' }, 426);
      return proxy(stubFor(env, userId), `/internal/ws?ticket=${encodeURIComponent(ticket)}`, 'GET', null, { ...securityHeaders(),Upgrade: 'websocket' });
    }

    if (!token) return json({ error: 'Unauthorized' }, 401);
    const auth = preAuth ?? await authorized(env, token,securityHeaders());
    if (!auth) return json({ error: 'Unauthorized' }, 401);

    if (auth.identity.kind === 'ai' && url.pathname !== '/mcp') return json({ error: 'AI tokens can only use /mcp' }, 403);

    if (auth.identity.resetRequired && !['/v1/account','/v1/account/password','/v1/logout'].includes(url.pathname)) return json({error:'password_reset_required'},403);
    if (url.pathname === '/v1/backup/attachments' && request.method === 'GET') return proxy(auth.stub, `/internal/backup/attachments${url.search}`, 'GET', null, {'X-Backup-User':auth.userId});
    if (url.pathname === '/v1/account/export' && request.method === 'POST') {
      if(auth.identity.kind!=='device'||auth.userId!=='me')return json({error:'Unauthorized'},403);
      const check=await proxy(auth.stub,'/internal/security/account/export-check','POST','{}',securityHeaders(auth.identity.id));
      if(!check.ok)return check;
      return proxy(auth.stub,'/internal/backup/export','GET');
    }
    if (url.pathname === '/v1/account/backup' && request.method === 'GET') {
      if(auth.identity.kind!=='device'||auth.userId!=='me')return json({error:'Unauthorized'},403);
      return proxy(auth.stub,'/internal/backup/status','GET');
    }
    if (url.pathname === '/v1/account' || url.pathname.startsWith('/v1/account/') || url.pathname.startsWith('/v1/passkey/')) {
      if (auth.identity.kind !== 'device' || auth.userId !== 'me') return json({error:'Unauthorized'},403);
      return proxy(auth.stub, `/internal/security${url.pathname.slice(3)}${url.search}`,request.method,request.method === 'GET' ? null : request.body,securityHeaders(auth.identity.id));
    }

    if (url.pathname === '/v1/onboarding') {
      if (auth.identity.kind !== 'device') return json({ error: 'Unauthorized' }, 401);
      return proxy(auth.stub, '/internal/onboarding', request.method, request.method === 'PUT' ? request.body : null, { 'Content-Type': 'application/json' });
    }

    if (url.pathname === '/v1/ai-notes') {
      if (auth.identity.kind !== 'device') return json({ error: 'Unauthorized' }, 401);
      return proxy(auth.stub, '/internal/ai-notes', request.method, ['PUT', 'DELETE'].includes(request.method) ? request.body : null, { 'Content-Type': 'application/json', 'X-Token-Id': auth.identity.id, 'X-Token-Kind': 'device' });
    }

    if (url.pathname === '/v1/notifications' || url.pathname === '/v1/notifications/test') {
      if (auth.identity.kind !== 'device') return json({ error: 'Unauthorized' }, 401);
      return proxy(auth.stub, `/internal${url.pathname.slice(3)}`, request.method, request.method === 'PUT' ? request.body : null, { 'Content-Type': 'application/json' });
    }

    if (url.pathname === '/v1/calendars' || url.pathname.startsWith('/v1/calendars/') || url.pathname === '/v1/calendar-events') {
      if (auth.identity.kind !== 'device') return json({ error: 'Unauthorized' }, 401);
      return proxy(auth.stub, `/internal${url.pathname.slice(3)}${url.search}`, request.method, ['POST', 'PATCH'].includes(request.method) ? request.body : null, { 'Content-Type': 'application/json' });
    }

    if (url.pathname === '/v1/devices' && request.method === 'GET') return proxy(auth.stub, '/internal/devices', 'GET');
    if (url.pathname === '/v1/logout' && request.method === 'POST') return proxy(auth.stub, `/internal/admin/revoke/${auth.identity.id}`, 'POST',null,securityHeaders(auth.identity.id));

    if (url.pathname === '/mcp') {
      if (auth.identity.kind !== 'ai') return json({ error: 'Unauthorized' }, 401);
      const authMs=performance.now()-authStarted,mcpStarted=performance.now();
      const response=await handleMcp(request, { stub: auth.stub, tokenId: auth.identity.id, scope:auth.identity.scope });
      response.headers.append('Server-Timing',`auth;dur=${authMs.toFixed(3)}, mcp;dur=${(performance.now()-mcpStarted).toFixed(3)}`);
      return response;
    }

    if (url.pathname === '/v1/ws-ticket' && request.method === 'POST') {
      const encodedUser = btoa(auth.userId).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const ticket = `t_${encodedUser}.${randomSecret()}`;
      return proxy(auth.stub, '/internal/ws-ticket', 'POST', JSON.stringify({ ticket, tokenId: auth.identity.id }));
    }
    if (url.pathname === '/v1/tx' && request.method === 'POST') {
      return proxy(auth.stub, '/internal/tx', 'POST', request.body, { 'X-Token-Id': auth.identity.id, 'Content-Type': 'application/json' });
    }
    if (url.pathname === '/v1/geocode/reverse' && request.method === 'POST') {
      // Web map: a moved pin gets the street address back (src/geocode.ts). Only the coordinates leave.
      const body = await request.json().catch(() => null) as {lat?: unknown; lng?: unknown} | null;
      const lat = Number(body?.lat), lng = Number(body?.lng);
      if (typeof body?.lat !== 'number' || typeof body?.lng !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) return json({ error: 'Invalid coordinates' }, 400);
      try { const address = await reverseGeocode(lat, lng, undefined, env.PUBLIC_APP_URL); return address ? json({ address }) : json({ error: 'Not found' }, 404); }
      catch { return json({ error: 'Geocoder unavailable' }, 502); }
    }
    if (url.pathname === '/v1/geocode' && request.method === 'POST') {
      // Web tag editor: address → coordinates via OpenStreetMap (src/geocode.ts). Only the address text leaves.
      const body = await request.json().catch(() => null) as {address?: unknown} | null;
      const address = typeof body?.address === 'string' ? body.address.trim() : '';
      if (!address || address.length > 500) return json({ error: 'Invalid address' }, 400);
      try { const hit = await geocodeAddress(address, undefined, env.PUBLIC_APP_URL); return hit ? json(hit) : json({ error: 'Not found' }, 404); }
      catch { return json({ error: 'Geocoder unavailable' }, 502); }
    }
    if (url.pathname === '/v1/tx' && request.method === 'GET') {
      return proxy(auth.stub, `/internal/tx${url.search}`, 'GET');
    }
    const attachment = /^\/v1\/attachments\/([a-f0-9]{64})$/.exec(url.pathname);
    if (attachment) {
      const key = `${auth.userId}/${attachment[1]}`;
      if (request.method === 'PUT') {
        // Same cap as the task field (src/core/attachments.ts); check the header first to skip reading huge bodies.
        if (Number(request.headers.get('Content-Length') ?? 0) > ATTACHMENT_MAX_BYTES) return json({ error: 'Attachment too large' }, 413);
        const bytes = await request.arrayBuffer();
        if (bytes.byteLength > ATTACHMENT_MAX_BYTES) return json({ error: 'Attachment too large' }, 413);
        const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
        if (digest !== attachment[1]) return json({ error: 'SHA-256 mismatch' }, 400);
        if (await env.ATTACHMENTS.head(key)) return json({ status: 'exists' });
        await env.ATTACHMENTS.put(key, bytes, { httpMetadata: { contentType: request.headers.get('Content-Type') ?? 'application/octet-stream' } });
        return json({ status: 'created' }, 201);
      }
      if (request.method === 'GET' || request.method === 'HEAD') {
        const object = request.method === 'HEAD' ? await env.ATTACHMENTS.head(key) : await env.ATTACHMENTS.get(key);
        if (!object) return json({ error: 'Not found' }, 404);
        const headers = new Headers({ 'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream', 'Content-Length': String(object.size), ETag: object.httpEtag });
        // SVG and other active documents must never execute on the application origin.
        const type = headers.get('Content-Type')!.split(';')[0].trim().toLowerCase();
        headers.set('Content-Disposition', ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp', 'image/x-icon'].includes(type) ? 'inline' : 'attachment');
        headers.set('X-Content-Type-Options', 'nosniff');
        return new Response(request.method === 'HEAD' ? null : (object as R2ObjectBody).body, { headers });
      }
    }
    return json({ error: 'Not found' }, 404);
  }

export default {
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(Promise.all(BACKUP_USERS.map(userId => proxy(stubFor(env,userId), '/internal/backup/run','POST',JSON.stringify({userId})).then(async response=>{if(!response.ok)console.error('Backup failed',userId,response.status);}))).then(()=>{}));
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const routed = await route(request, env);
    const response = routed.status === 101 ? routed : new Response(routed.body, routed);
    // Keep WebSocket upgrades intact; JSON successes and failures share these headers.
    if (response.status !== 101) {
      const type = response.headers.get('Content-Type') ?? '';
      if (!response.headers.has('Content-Disposition') && (type.includes('application/json') || new URL(request.url).pathname === '/mcp')) {
        response.headers.set('Cache-Control', 'no-store');
        response.headers.set('X-Content-Type-Options', 'nosniff');
      }
    }
    return response;
  }
};
