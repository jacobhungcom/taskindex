import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { handleMcp } from '../src/mcp';
import type { Env } from '../src/worker';

// docs/timeline.md 草稿排程: AI plans with lengths and dependencies, reads the draft, applies it with the fingerprint.
describe('MCP draft schedule', () => {
  it('previews the same layout as the web, refuses a stale fingerprint, applies once, retries safely', async () => {
    const ns = (env as Env).USER_LOG;
    const stub = ns.get(ns.idFromName(`draft-${crypto.randomUUID()}`));
    const raw = async (name: string, args: unknown) => {
      const response = await handleMcp(new Request('https://example.test/mcp', {
        method: 'POST', headers: {'Content-Type':'application/json', Accept:'application/json, text/event-stream'},
        body: JSON.stringify({jsonrpc:'2.0', id:1, method:'tools/call', params:{name, arguments:args}})
      }), {stub, tokenId:'full', scope:'full'});
      const body = await response.text();
      return JSON.parse(body.split('\n').find(line => line.startsWith('data: '))?.slice(6) ?? body).result as {isError?: boolean; content: {text: string}[]};
    };
    const call = async (name: string, args: unknown) => { const r = await raw(name, args); expect(r.isError, r.content[0].text).not.toBe(true); return JSON.parse(r.content[0].text); };
    // A Monday far ahead, so "never before today" does not move it.
    const project = (await call('create_project', {name:'monitoring'})).id as string;
    await call('update_project', {id:project, fields:{plannedAt:'2030-01-07T08:00'}});
    const make = async (name: string, days: number|null, extra: Record<string, unknown> = {}) => (await call('create_task', {name, location:{kind:'project', id:project}, ...(days?{estimateMinutes:days*480}:{}), ...extra})).id as string;
    const fs = (taskId: string, lagDays = 0) => ({taskId, type:'FS', lagDays});
    const sample = await make('sample', 3), call1 = await make('call', 1);
    const lab = await make('lab', 5, {dependsOn:[fs(sample), fs(call1)]});
    const report = await make('report', 4, {dependsOn:[fs(lab)]});
    const review = await make('review', 2, {dueAt:'2030-01-24T17:00', dependsOn:[fs(report, 1)]});
    const misc = await make('misc', null);
    // Another project already has work planned on 1/8: with the sample draft that day has 3 hands-on actions.
    const other = (await call('create_project', {name:'office'})).id;
    const site = (await call('create_task', {name:'site visit', location:{kind:'project', id:other}, plannedAt:'2030-01-08T08:00', plannedEndAt:'2030-01-08T17:00'})).id;
    await call('create_task', {name:'memo', location:{kind:'project', id:other}, plannedAt:'2030-01-08T08:00', after:site});

    const both = await raw('draft_schedule', {projectId:project, folderId:'x'});
    expect(both.isError).toBe(true);
    const d = await call('draft_schedule', {projectId:project});
    expect(d.mode.finishToStart).toContain('next working day');
    expect(d.projects).toHaveLength(1);
    expect(d.projects[0]).toMatchObject({id:project, name:'monitoring', start:'2030-01-07', finish:'2030-01-25'});
    const byId = new Map(d.projects[0].tasks.map((t: {id: string}) => [t.id, t]));
    expect(byId.get(sample)).toMatchObject({start:'2030-01-07', end:'2030-01-09', days:3, critical:true});
    expect(byId.get(call1)).toMatchObject({start:'2030-01-07', end:'2030-01-07', float:2, critical:false});
    expect(byId.get(lab)).toMatchObject({start:'2030-01-10', end:'2030-01-16'});
    expect(byId.get(report)).toMatchObject({start:'2030-01-17', end:'2030-01-22'});
    expect(byId.get(review)).toMatchObject({start:'2030-01-24', end:'2030-01-25', lateDays:1});
    expect(byId.get(misc)).toMatchObject({noDuration:true, days:0});
    expect(d.missingLength).toEqual([{id:misc, name:'misc'}]);
    expect(d.warnings.join(' ')).toContain('no length');
    expect(d.count).toBe(6);
    expect(d.busyDays).toHaveLength(1);
    expect(d.busyDays[0]).toMatchObject({day:'2030-01-08', total:3, drafts:1, inScope:0});
    expect(d.busyDays[0].others.map((o: {name: string; project: string}) => `${o.name}/${o.project}`).sort()).toEqual(['memo/office', 'site visit/office']);
    expect(d.warnings.join(' ')).toContain('busyDays');

    const stale = await raw('apply_draft_schedule', {projectId:project, fingerprint:'6-00000000', idempotencyKey:'apply-1'});
    expect(stale.isError).toBe(true);
    expect(stale.content[0].text).toContain('call draft_schedule again');
    const applied = await call('apply_draft_schedule', {projectId:project, fingerprint:d.fingerprint, idempotencyKey:'apply-2', batchId:'plan-1'});
    expect(applied.status).toBe('inserted');
    expect((await call('get_task', {id:review})).fields).toMatchObject({plannedAt:'2030-01-24T08:00', plannedEndAt:'2030-01-25T17:00', dueAt:'2030-01-24T17:00'});
    expect((await call('get_task', {id:lab})).fields).toMatchObject({plannedAt:'2030-01-10T08:00', plannedEndAt:'2030-01-16T17:00'});
    // A retry with the same key returns the first write instead of failing on "nothing to apply".
    const retry = await call('apply_draft_schedule', {projectId:project, fingerprint:d.fingerprint, idempotencyKey:'apply-2', batchId:'plan-1'});
    expect(retry.id).toBe(applied.id);
    expect((await call('draft_schedule', {projectId:project})).count).toBe(0);
    const empty = await raw('apply_draft_schedule', {projectId:project, fingerprint:'0-811c9dc5', idempotencyKey:'apply-3'});
    expect(empty.isError).toBe(true);
    expect(empty.content[0].text).toContain('Nothing to apply');
  });
});
