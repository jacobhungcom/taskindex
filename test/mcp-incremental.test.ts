import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { handleMcp } from '../src/mcp';
import type { Env } from '../src/worker';

// Two shortcuts found while reorganising a real project over MCP (2026-11-14):
// creating several tasks in order, and adding one dependency without rewriting the list.
function client(name: string) {
  const ns = (env as Env).USER_LOG;
  const stub = ns.get(ns.idFromName(`${name}-${crypto.randomUUID()}`));
  const raw = async (tool: string, args: unknown) => {
    const response = await handleMcp(new Request('https://example.test/mcp', {
      method: 'POST', headers: {'Content-Type':'application/json', Accept:'application/json, text/event-stream'},
      body: JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call', params:{name:tool, arguments:args}})
    }), {stub, tokenId:'full', scope:'full'});
    const body = await response.text();
    return JSON.parse(body.split('\n').find(line => line.startsWith('data: '))?.slice(6) ?? body).result as {isError?: boolean; content: {text: string}[]};
  };
  const call = async (tool: string, args: unknown) => { const r = await raw(tool, args); expect(r.isError, r.content[0].text).not.toBe(true); return JSON.parse(r.content[0].text); };
  return {raw, call};
}

describe('MCP create_task before/after', () => {
  it('creates several tasks in order with after, and before puts one in front', async () => {
    const {raw, call} = client('order');
    const project = (await call('create_project', {name:'P'})).id;
    const location = {kind:'project', id:project};
    const a = (await call('create_task', {name:'a', location})).id;
    const b = (await call('create_task', {name:'b', location, after:a})).id;
    const c = (await call('create_task', {name:'c', location, after:b})).id;
    const first = (await call('create_task', {name:'first', location, before:a})).id;
    const sub = (await call('create_task', {name:'sub', location:{kind:'task', id:a}})).id;
    const sub0 = (await call('create_task', {name:'sub0', location:{kind:'task', id:a}, before:sub})).id;
    const rows = await call('list_tasks', {projectId:project, fields:'compact'}) as {id:string; parentId?:string}[];
    const rank = async (id:string) => (await call('get_task', {id})).fields.rank as string;
    const order = async (ids:string[]) => (await Promise.all(ids.map(async id => [id, await rank(id)] as const))).sort((x, y) => x[1] < y[1] ? -1 : 1).map(x => x[0]);
    expect(await order(rows.filter(r => !r.parentId).map(r => r.id))).toEqual([first, a, b, c]);
    expect(await order([sub, sub0])).toEqual([sub0, sub]);

    // Retrying with the same key returns the same task; a sibling from another place is refused.
    expect((await call('create_task', {name:'c', location, after:b, idempotencyKey:'k'})).id).toBe((await call('create_task', {name:'c', location, after:b, idempotencyKey:'k'})).id);
    const wrong = await raw('create_task', {name:'x', location, after:sub});
    expect(wrong.isError).toBe(true);
    expect(wrong.content[0].text).toContain('Sibling not found');
    const both = await raw('create_task', {name:'x', location, before:a, after:b});
    expect(both.isError).toBe(true);
  });
});

describe('MCP update_task addDependsOn/removeDependsOn', () => {
  it('adds and removes single links without touching the others', async () => {
    const {raw, call} = client('depedit');
    const license = (await call('create_task', {name:'license'})).id;
    const ci = (await call('create_task', {name:'ci'})).id;
    const docs = (await call('create_task', {name:'docs'})).id;
    const repo = (await call('create_task', {name:'repo', dependsOn:[{taskId:license, type:'FS', lagDays:0}]})).id;
    const deps = async () => (await call('get_task', {id:repo})).fields.dependsOn;

    await call('update_task', {id:repo, addDependsOn:[{taskId:ci, type:'FS', lagDays:0}]});
    expect(await deps()).toEqual([{taskId:license, type:'FS', lagDays:0}, {taskId:ci, type:'FS', lagDays:0}]);
    // A link to a task already listed replaces it (here: a new lag).
    await call('update_task', {id:repo, fields:{}, addDependsOn:[{taskId:ci, type:'FS', lagDays:2}]});
    expect(await deps()).toEqual([{taskId:license, type:'FS', lagDays:0}, {taskId:ci, type:'FS', lagDays:2}]);
    // Other fields and a dependency edit in the same call; removing an id that is not linked is harmless.
    await call('update_task', {id:repo, fields:{flagged:true}, addDependsOn:[{taskId:docs, type:'SS', lagDays:0}], removeDependsOn:[license, 'not-linked']});
    expect(await deps()).toEqual([{taskId:ci, type:'FS', lagDays:2}, {taskId:docs, type:'SS', lagDays:0}]);
    expect((await call('get_task', {id:repo})).fields.flagged).toBe(true);

    // Same idempotency key retried: the same transaction, even though the list now already contains the link.
    const first = await call('update_task', {id:repo, fields:{}, addDependsOn:[{taskId:license, type:'FF', lagDays:1}], idempotencyKey:'add-license'});
    const again = await call('update_task', {id:repo, fields:{}, addDependsOn:[{taskId:license, type:'FF', lagDays:1}], idempotencyKey:'add-license'});
    expect(again).toMatchObject({id:first.id, status:'duplicate'});
    const changed = await raw('update_task', {id:repo, fields:{}, addDependsOn:[{taskId:docs, type:'FF', lagDays:3}], idempotencyKey:'add-license'});
    expect(changed.isError).toBe(true);
    expect(changed.content[0].text).toContain('conflict');

    // Same checks as a full rewrite: loops and unknown ids are refused.
    const loop = await raw('update_task', {id:ci, fields:{}, addDependsOn:[{taskId:repo, type:'FS', lagDays:0}]});
    expect(loop.isError).toBe(true);
    expect(loop.content[0].text).toContain('Dependency loop');
    const unknown = await raw('update_task', {id:repo, fields:{}, addDependsOn:[{taskId:'nope', type:'FS', lagDays:0}]});
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0].text).toContain('Unknown task id in dependsOn: nope');
    const mixed = await raw('update_task', {id:repo, fields:{dependsOn:[]}, addDependsOn:[{taskId:ci, type:'FS', lagDays:0}]});
    expect(mixed.isError).toBe(true);
    const missing = await raw('update_task', {id:'gone', fields:{}, removeDependsOn:[ci]});
    expect(missing.isError).toBe(true);
    expect(missing.content[0].text).toContain('Task not found');
  });
});
