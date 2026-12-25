import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import worker, { type Env } from '../src/worker';

// Open-source deployments are public: made-up tokens and sign-in floods must not cost the owner's account.
const call = (path: string, init: RequestInit = {}, host = 'example.test') => worker.fetch(new Request(`https://${host}${path}`, init), env as Env);
const b64 = (value: string) => btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const forged = (userId: string) => `u_${b64(userId)}.${'x'.repeat(43)}`;
const admin = (body: unknown) => call('/admin/tokens', { method: 'POST', headers: { Authorization: 'Bearer test-admin-token', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

describe('abuse limits', () => {
  it('turns away tokens and tickets for userIds no admin created', async () => {
    const userId = `made-up-${crypto.randomUUID()}`;
    expect((await call('/v1/tx', { headers: { Authorization: `Bearer ${forged(userId)}` } })).status).toBe(401);
    expect((await call(`/v1/ws?ticket=t_${b64(userId)}.${'x'.repeat(43)}`, { headers: { Upgrade: 'websocket' } })).status).toBe(401);
  });

  it('accepts a user once /admin/tokens creates it, and keeps the owner working', async () => {
    const userId = `registered-${crypto.randomUUID()}`;
    const created = await admin({ kind: 'device', name: 'abuse', userId });
    expect(created.status).toBe(201);
    const { token } = await created.json() as { token: string };
    expect((await call('/v1/tx', { headers: { Authorization: `Bearer ${token}` } })).status).toBe(200);
    const owner = await admin({ kind: 'device', name: 'abuse-owner' });
    const { token: ownerToken } = await owner.json() as { token: string };
    expect((await call('/v1/tx', { headers: { Authorization: `Bearer ${ownerToken}` } })).status).toBe(200);
  });

  it('reserves names starting with __ for internal objects', async () => {
    expect((await admin({ kind: 'device', name: 'abuse', userId: '__users' })).status).toBe(400);
    expect((await call('/v1/tx', { headers: { Authorization: `Bearer ${forged('__users')}` } })).status).toBe(401);
  });

  it('limits sign-in requests per client IP, and leaves local development alone', async () => {
    const ip = `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
    const statuses: number[] = [];
    for (let i = 0; i < 35; i++) statuses.push((await call('/v1/auth/status', { headers: { 'CF-Connecting-IP': ip } })).status);
    expect(statuses.slice(0, 30).every(status => status === 200)).toBe(true);
    const blocked = await call('/v1/auth/status', { headers: { 'CF-Connecting-IP': ip } });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBe('60');
    expect(await blocked.json()).toEqual({ error: 'rate_limited' });
    // Another IP is counted separately; no header (wrangler dev, tests) is never limited.
    expect((await call('/v1/auth/status', { headers: { 'CF-Connecting-IP': '198.51.100.251' } })).status).toBe(200);
    expect((await call('/v1/auth/status')).status).toBe(200);
  });
});
