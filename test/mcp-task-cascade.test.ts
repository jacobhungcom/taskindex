import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { handleMcp } from '../src/mcp';
import { replay } from '../src/core/state';
import type { Env } from '../src/worker';
import type { PullResult } from '../src/protocol';

describe('MCP task cascade', () => {
  it('deletes and restores descendants atomically, preserves earlier deletions, and leaves parents when deleting children', async () => {
    const ns = (env as Env).USER_LOG;
    const stub = ns.get(ns.idFromName(`task-cascade-${crypto.randomUUID()}`));
    const call = async (name: string, args: unknown) => {
      const response = await handleMcp(new Request('https://example.test/mcp', {
        method: 'POST', headers: {'Content-Type':'application/json', Accept:'application/json, text/event-stream'},
        body: JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call', params:{name, arguments:args}})
      }), {stub, tokenId:'full', scope:'full'});
      const body = await response.text();
      const message = JSON.parse(body.split('\n').find(line => line.startsWith('data: '))?.slice(6) ?? body);
      expect(message.result.isError).not.toBe(true);
      return JSON.parse(message.result.content[0].text);
    };
    const state = async () => {
      const response = await stub.fetch(new Request('https://internal/internal/tx?after=0&limit=500'));
      return replay(((await response.json()) as PullResult).transactions);
    };
    const parent = (await call('create_task', {name:'parent'})).id;
    const child = (await call('create_task', {name:'child', location:{kind:'task', id:parent}})).id;
    const grandchild = (await call('create_task', {name:'grandchild', location:{kind:'task', id:child}})).id;
    const earlier = (await call('create_task', {name:'earlier', location:{kind:'task', id:parent}})).id;
    await call('delete_task', {id:earlier});
    const deleted = await call('delete_task', {id:parent, idempotencyKey:'delete-parent'});
    let s = await state();
    const batch = s.entities.task[parent].fields.deleted.txId;
    for (const id of [parent, child, grandchild]) {
      expect(s.entities.task[id].deleted).toBe(true);
      expect(s.entities.task[id].fields.deleted.txId).toBe(batch);
    }
    expect(await call('delete_task', {id:parent, idempotencyKey:'delete-parent'})).toMatchObject({status:'duplicate', seq:deleted.seq});
    await call('restore_task', {id:parent});
    s = await state();
    for (const id of [parent, child, grandchild]) expect(s.entities.task[id].deleted).toBe(false);
    expect(s.entities.task[earlier].deleted).toBe(true);
    await call('delete_task', {id:child});
    s = await state();
    expect(s.entities.task[parent].deleted).toBe(false);
    expect(s.entities.task[child].deleted).toBe(true);
    expect(s.entities.task[grandchild].deleted).toBe(true);
    await call('restore_task', {id:child});
    s = await state();
    for (const id of [parent, child, grandchild]) expect(s.entities.task[id].deleted).toBe(false);
  }, 30_000);
});
