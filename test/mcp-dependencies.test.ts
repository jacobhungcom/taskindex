import { env } from 'cloudflare:workers';
import { addWorkdays, nextWorkday } from '../src/core/draft-schedule';
import { describe, expect, it } from 'vitest';
import { handleMcp } from '../src/mcp';
import type { Env } from '../src/worker';

describe('MCP dependencies', () => {
  it('writes dependsOn, reports link states and dependents, rejects loops and unknown ids', async () => {
    const ns = (env as Env).USER_LOG;
    const stub = ns.get(ns.idFromName(`deps-${crypto.randomUUID()}`));
    const raw = async (name: string, args: unknown) => {
      const response = await handleMcp(new Request('https://example.test/mcp', {
        method: 'POST', headers: {'Content-Type':'application/json', Accept:'application/json, text/event-stream'},
        body: JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call', params:{name, arguments:args}})
      }), {stub, tokenId:'full', scope:'full'});
      const body = await response.text();
      return JSON.parse(body.split('\n').find(line => line.startsWith('data: '))?.slice(6) ?? body).result as {isError?: boolean; content: {text: string}[]};
    };
    const call = async (name: string, args: unknown) => { const r = await raw(name, args); expect(r.isError, r.content[0].text).not.toBe(true); return JSON.parse(r.content[0].text); };
    const design = (await call('create_task', {name:'design', deferAt:'2026-11-02T09:00', dueAt:'2026-11-05T17:00'})).id;
    const build = (await call('create_task', {name:'build', deferAt:'2026-11-04T09:00', dueAt:'2026-11-10T17:00', dependsOn:[{taskId:design, type:'FS', lagDays:0}]})).id;
    const ship = (await call('create_task', {name:'ship', dueAt:'2026-11-12T17:00'})).id;
    await call('update_task', {id:ship, fields:{dependsOn:[{taskId:build, type:'FF', lagDays:1}]}});

    const got = await call('get_task', {id:build});
    expect(got.fields.dependsOn).toEqual([{taskId:design, type:'FS', lagDays:0}]);
    expect(got.dependencies).toEqual([{taskId:design, type:'FS', lagDays:0, state:'violated', required:'2026-11-06'}]); // FS: the next working day after Thu 11/5
    expect(got.dependents).toEqual([{taskId:ship, type:'FF', lagDays:1}]);
    expect((await call('get_task', {id:ship})).dependencies[0]).toMatchObject({state:'ok', required:'2026-11-11'});

    const loop = await raw('update_task', {id:design, fields:{dependsOn:[{taskId:ship, type:'SS', lagDays:0}]}});
    expect(loop.isError).toBe(true);
    expect(loop.content[0].text).toContain('Dependency loop: design → ship → build → design');
    const unknown = await raw('update_task', {id:design, fields:{dependsOn:[{taskId:'nope', type:'FS', lagDays:0}]}});
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0].text).toContain('Unknown task id in dependsOn: nope');

    // Planned end is the finish for checks (docs/terms.md); milestone is a plain flag.
    const plan = (await call('create_task', {name:'plan', plannedAt:'2026-11-02T09:00', plannedEndAt:'2026-11-09T17:00', dueAt:'2026-11-12T17:00', milestone:true})).id;
    const after = (await call('create_task', {name:'after', plannedAt:'2026-11-10T09:00', dependsOn:[{taskId:plan, type:'FS', lagDays:0}]})).id;
    const p = await call('get_task', {id:plan});
    expect(p.fields).toMatchObject({plannedEndAt:'2026-11-09T17:00', milestone:true});
    expect((await call('get_task', {id:after})).dependencies[0]).toMatchObject({state:'ok', required:'2026-11-10'}); // plan ends Mon 11/9; after may start Tue 11/10
    await call('update_task', {id:build, fields:{dependsOn:[]}});
    expect((await call('get_task', {id:build})).dependencies).toBeUndefined();
  });
  it('critical_path: earliest finish, the critical chain, float and days late per project', async () => {
    const ns = (env as Env).USER_LOG;
    const stub = ns.get(ns.idFromName(`crit-${crypto.randomUUID()}`));
    const raw = async (name: string, args: unknown) => {
      const response = await handleMcp(new Request('https://example.test/mcp', {
        method: 'POST', headers: {'Content-Type':'application/json', Accept:'application/json, text/event-stream'},
        body: JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call', params:{name, arguments:args}})
      }), {stub, tokenId:'full', scope:'full'});
      const body = await response.text();
      return JSON.parse(body.split('\n').find(line => line.startsWith('data: '))?.slice(6) ?? body).result as {isError?: boolean; content: {text: string}[]};
    };
    const call = async (name: string, args: unknown) => { const r = await raw(name, args); expect(r.isError, r.content[0].text).not.toBe(true); return JSON.parse(r.content[0].text); };
    // The server plans from today (Asia/Taipei), so dates are relative to it.
    const today = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Taipei'}).format(new Date());
    const day = (n: number, time = '09:00') => `${addWorkdays(nextWorkday(today), n)}T${time}`;
    const project = (await call('create_project', {name:'release'})).id;
    const make = async (name: string, fields: Record<string, unknown>) => (await call('create_task', {name, location:{kind:'project', id:project}, ...fields})).id as string;
    const build = await make('build', {plannedAt:day(0), plannedEndAt:day(1, '17:00')});
    const submit = await make('submit', {plannedAt:day(1), plannedEndAt:day(1, '17:00'), dependsOn:[{taskId:build, type:'FS', lagDays:0}]});
    const launch = await make('launch', {milestone:true, dueAt:day(4, '17:00'), dependsOn:[{taskId:submit, type:'FS', lagDays:3}]});
    const site = await make('site', {plannedAt:day(0), plannedEndAt:day(0, '17:00')});
    const policy = await make('policy', {plannedAt:day(0), plannedEndAt:day(2, '17:00'), dueAt:day(1, '17:00')});
    const r = await call('critical_path', {projectId:project});
    expect(r.projects).toHaveLength(1);
    const p = r.projects[0];
    expect(p).toMatchObject({id:project, name:'release', finish:day(6).slice(0, 10)});
    expect(p.critical.map((t: {name: string}) => t.name)).toEqual(['build', 'submit', 'launch']); // the longest path; the policy's -1 is late but off it
    const byId = new Map(p.tasks.map((t: {id: string}) => [t.id, t]));
    expect(byId.get(site)).toMatchObject({float:6, critical:false, latestFinish:day(6).slice(0, 10)});
    expect(byId.get(policy)).toMatchObject({float:-1, daysLate:1, critical:false});
    expect(byId.get(launch)).toMatchObject({earliestStart:day(6).slice(0, 10), float:-2});
    // Busy days follow the planned dates: day 0 build, site, policy; day 1 build, submit, policy.
    expect(r.busyDays).toEqual([{day:day(0).slice(0, 10), count:3}, {day:day(1).slice(0, 10), count:3}]);
    expect(byId.get(policy)).toMatchObject({plannedFinish:day(2).slice(0, 10), planLateDays:1});
    const missing = await raw('critical_path', {projectId:'nope'});
    expect(missing.isError).toBe(true);
    expect(missing.content[0].text).toContain('project not found');
  });
});
