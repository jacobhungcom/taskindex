import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { Env } from '../src/worker';
import { replay } from '../src/core/state';
import { statusDateOps } from '../src/core/task-detail';
import type { StoredTransaction } from '../src/protocol';

const state=replay([{seq:1,id:'tx-1',deviceId:'d',requestId:null,hlc:'1760000000001.0000.d',parents:[],receivedAt:'',
  payload:{v:1,ops:[{op:'create',entity:'task',id:'a',fields:{name:'a',location:{kind:'inbox'}}},
    {op:'create',entity:'task',id:'done',fields:{name:'done',location:{kind:'inbox'},status:'completed',completedAt:'2026-01-01T00:00'}},
    {op:'create',entity:'project',id:'p',fields:{name:'p'}}]}} as StoredTransaction]);
const set=(entity:'task'|'project',id:string,field:string,value:unknown)=>({op:'set' as const,entity,id,field,value});
const now='2026-10-26T20:00';

describe('status dates for AI writes',()=>{
  it('records droppedAt or completedAt and clears the other finished date',()=>{
    expect(statusDateOps(state,[set('task','a','status','dropped')],now)).toEqual([set('task','a','status','dropped'),set('task','a','droppedAt',now)]);
    expect(statusDateOps(state,[set('task','done','status','dropped')],now)).toEqual([set('task','done','status','dropped'),set('task','done','completedAt',null),set('task','done','droppedAt',now)]);
    expect(statusDateOps(state,[set('task','done','status','active')],now)).toEqual([set('task','done','status','active'),set('task','done','completedAt',null)]);
    expect(statusDateOps(state,[set('project','p','status','completed')],now)).toEqual([set('project','p','status','completed'),set('project','p','completedAt',now)]);
  });
  it('keeps supplied dates and leaves an unchanged status alone',()=>{
    const ops=[set('task','a','status','dropped'),set('task','a','droppedAt','2026-10-01T09:00')];
    expect(statusDateOps(state,ops,now)).toEqual(ops);
    expect(statusDateOps(state,[set('task','done','status','completed')],now)).toEqual([set('task','done','status','completed')]);
  });
  it('DO writes add droppedAt when an AI drops a task',async()=>{
    const namespace=(env as Env).USER_LOG;
    const stub=namespace.get(namespace.idFromName(`status-dates-${crypto.randomUUID()}`));
    const write=(txId:string,ops:unknown[])=>stub.fetch(new Request('https://internal/internal/write-ops',{method:'POST',body:JSON.stringify({txId,tokenId:'ai',requestId:txId,ops})}));
    expect((await write('c',[{op:'create',entity:'task',id:'t',fields:{name:'t',location:{kind:'inbox'}}}])).status).toBe(200);
    expect((await write('d',[set('task','t','status','dropped')])).status).toBe(200);
    const task=await (await stub.fetch('https://internal/internal/query',{method:'POST',body:JSON.stringify({kind:'task',filter:{id:'t'}})})).json() as {fields:Record<string,unknown>};
    expect(task.fields.status).toBe('dropped');
    expect(task.fields.droppedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
  },30000);
});
