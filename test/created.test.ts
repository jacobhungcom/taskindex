import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { Env } from '../src/worker';
import { createdAt, recordCreated, taipeiFloating, withCreated, type CreatedIndex } from '../src/core/created';
import { validField } from '../src/core/payload';
import { replay } from '../src/core/state';
import type { StoredTransaction } from '../src/protocol';

const tx=(seq:number,ops:unknown[],receivedAt:string):StoredTransaction=>({seq,id:`tx-${seq}`,deviceId:'d',requestId:null,hlc:`${String(1760000000000+seq).padStart(13,'0')}.0000.d`,parents:seq>1?[`tx-${seq-1}`]:[],payload:{v:1,ops},receivedAt} as StoredTransaction);
const create=(id:string,fields:Record<string,unknown>={})=>({op:'create',entity:'task',id,fields:{name:id,location:{kind:'inbox'},...fields}});

describe('created dates',()=>{
  it('converts UTC to Asia/Taipei across midnight, month and year ends',()=>{
    expect(taipeiFloating('2026-10-25T06:03:12.345Z')).toBe('2026-10-25T14:03');
    expect(taipeiFloating('2026-10-25T16:30:00.000Z')).toBe('2026-10-26T00:30');
    expect(taipeiFloating('2026-02-28T20:00:00.000Z')).toBe('2026-03-01T04:00');
    expect(taipeiFloating('2026-12-31T23:59:00.000Z')).toBe('2027-01-01T07:59');
    expect(taipeiFloating('')).toBeNull();
  });
  it('keeps the first create time even after every field is rewritten',()=>{
    const log=[tx(1,[create('a')],'2026-10-01T00:00:00.000Z'),
      tx(2,[{op:'set',entity:'task',id:'a',field:'name',value:'renamed'},{op:'set',entity:'task',id:'a',field:'location',value:{kind:'inbox'}}],'2026-10-20T00:00:00.000Z'),
      tx(3,[create('a',{name:'dup'})],'2026-10-21T00:00:00.000Z')];
    const index:CreatedIndex=new Map();for(const t of log)recordCreated(index,t);
    const state=replay(log);
    expect(createdAt(state.entities.task.a,index)).toBe('2026-10-01T08:00');
    expect(createdAt({id:'missing',fields:{},deleted:false,tags:[]},index)).toBeNull();
  });
  it('prefers a calibrated originCreatedAt and filters with createdBefore',()=>{
    const log=[tx(1,[create('old',{originCreatedAt:'2025-01-02T03:04'}),create('new')],'2026-10-25T00:00:00.000Z')];
    const index:CreatedIndex=new Map();recordCreated(index,log[0]);
    const state=replay(log);
    const rows=withCreated([{id:'old'},{id:'new'}],state.entities.task,index);
    expect(rows).toEqual([{id:'old',createdAt:'2025-01-02T03:04'},{id:'new',createdAt:'2026-10-25T08:00'}]);
    expect(withCreated([{id:'old'},{id:'new'}],state.entities.task,index,'2026-01-01T00:00').map(r=>r.id)).toEqual(['old']);
    expect(validField('task','originCreatedAt','2025-01-02T03:04')).toBe(true);
    expect(validField('task','originCreatedAt','yesterday')).toBe(false);
    expect(validField('project','originCreatedAt','2025-01-02T03:04')).toBe(false);
  });
  it('DO query returns createdAt, filters by createdBefore and hides originCreatedAt',async()=>{
    const namespace=(env as Env).USER_LOG;
    const stub=namespace.get(namespace.idFromName(`created-${crypto.randomUUID()}`));
    const write=(id:string,fields:Record<string,unknown>={})=>stub.fetch(new Request('https://internal/internal/write-ops',{method:'POST',body:JSON.stringify({txId:id,tokenId:'ai',requestId:id,ops:[create(id,fields)]})}));
    expect((await write('fresh')).status).toBe(200);
    expect((await write('imported',{originCreatedAt:'2024-05-06T07:08'})).status).toBe(200);
    const query=async(kind:string,filter:Record<string,unknown>)=>(await stub.fetch('https://internal/internal/query',{method:'POST',body:JSON.stringify({kind,filter})})).json() as Promise<any>;
    const all=await query('tasks',{fields:'compact'}) as {id:string;createdAt:string}[];
    expect(all.find(r=>r.id==='fresh')?.createdAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
    expect(all.find(r=>r.id==='imported')?.createdAt).toBe('2024-05-06T07:08');
    expect((await query('tasks',{createdBefore:'2025-01-01T00:00'})).map((r:{id:string})=>r.id)).toEqual(['imported']);
    const one=await query('task',{id:'imported'});
    expect(one.createdAt).toBe('2024-05-06T07:08');
    expect(one.fields.originCreatedAt).toBeUndefined();
  },30000);
});
