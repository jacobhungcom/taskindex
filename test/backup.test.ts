import { env } from 'cloudflare:workers';
import { describe, it, expect, vi } from 'vitest';
import { runInDurableObject } from 'cloudflare:test';
import worker, { type Env } from '../src/worker';
import { csv, exportFiles, writeBackup, attachmentHashes } from '../src/backup';
import type { StoredTransaction } from '../src/protocol';
const call=(path:string,method='GET',token='test-admin-token',body?:unknown)=>worker.fetch(new Request('http://example.test'+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),env as Env);
const create=async(userId:string,kind:string)=>(await (await call('/admin/tokens','POST',undefined,{userId,kind,name:'backup test'})).json() as {id:string;token:string});
const tx=(seq:number):StoredTransaction=>({seq,id:`tx-${seq}`,deviceId:'original-device',hlc:`${String(seq).padStart(13,'0')}.0000.a`,parents:seq>1?[`tx-${seq-1}`]:[],receivedAt:'2026-10-21T00:00:00Z',payload:{v:1,ops:[{op:'create',entity:'task',id:`task-${seq}`,fields:{name:'中文,"換\n行',estimateMinutes:42,location:{kind:'inbox'}}}]}});
describe('S4 backups',()=>{
 it('allows only tx/list/attachment GET and revoked tokens fail',async()=>{
  const userId='backup-'+crypto.randomUUID(),device=await create(userId,'device'),backup=await create(userId,'backup');
  const ai=await create(userId,'ai');
  for(const path of ['/v1/backup/attachments','/v1/account/backup'])expect((await call(path,'GET',ai.token)).status).toBe(403);
  const bytes=new TextEncoder().encode('test attachment'),sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
  await (env as Env).ATTACHMENTS.put(`${userId}/${sha}`,bytes);
  const transaction=tx(1);transaction.payload={v:1,ops:[{op:'create',entity:'task',id:'attachment-task',fields:{name:'附件',note:sha}}]};
  expect((await call('/v1/tx','POST',device.token,{transactions:[transaction]})).status).toBe(200);
  expect((await call('/v1/tx','GET',backup.token)).status).toBe(200);
  expect((await call(`/v1/attachments/${sha}`,'GET',backup.token)).status).toBe(200);
  const list=await (await call('/v1/backup/attachments','GET',backup.token)).json() as any;
  expect(list.attachments).toEqual([{sha256:sha,size:bytes.length}]);
  for(const [method,path] of [['POST','/v1/tx'],['POST','/mcp'],['GET','/v1/devices'],['POST','/v1/logout'],['POST','/v1/ws-ticket'],['GET','/v1/account'],['POST','/v1/account/export'],['HEAD',`/v1/attachments/${sha}`],['PUT',`/v1/attachments/${sha}`],['GET','/unknown'],['GET','/health'],['POST','/v1/login'],['POST','/v1/pair'],['POST','/admin/tokens'],['GET','/v1/ws']])expect((await call(path,method,backup.token)).status,`${method} ${path}`).toBe(403);
  expect((await call('/admin/backup/run','POST',backup.token)).status).toBe(403);
  await call(`/admin/tokens/${backup.id}/revoke`,'POST',undefined,{userId});expect((await call('/v1/tx','GET',backup.token)).status).toBe(401);
 });
 it('writes standalone snapshots, permanent incremental segments and retains only recent snapshots',async()=>{
  const bucket=(env as Env).ATTACHMENTS,user='retention-'+crypto.randomUUID();
  await bucket.put(`backups/${user}/snapshot/20200101.json.gz`,'old');await bucket.put(`backups/${user}/tx/20200101-1-1.jsonl.gz`,'keep');
  const rows=[tx(1),tx(2)],first=await writeBackup(bucket,user,rows,0,new Date('2026-10-21T00:00:00Z'));
  expect(first.objects.map(o=>o.key)).toEqual([`backups/${user}/tx/20261021-1-2.jsonl.gz`,`backups/${user}/snapshot/20261021.json.gz`]);
  const snapshot=await bucket.get(first.objects[1].key);const plain=await new Response(snapshot!.body.pipeThrough(new DecompressionStream('gzip'))).text();expect(JSON.parse(plain).transactions).toEqual(rows);
  expect(await bucket.head(`backups/${user}/snapshot/20200101.json.gz`)).toBeNull();expect(await bucket.head(`backups/${user}/tx/20200101-1-1.jsonl.gz`)).not.toBeNull();
  const second=await writeBackup(bucket,user,[...rows,tx(3)],2,new Date('2026-10-21T01:00:00Z'));expect(second.objects[0].key).toContain('-3-3.jsonl.gz');expect(second.seq).toBe(3);
  expect((await writeBackup(bucket,user,rows,2)).objects).toHaveLength(1);
 });
 it('requires recent device reauth for export and token creation, keeps backup tokens nonexpiring',async()=>{
  const device=await create('me','device');
  for(const path of ['/v1/account/export','/v1/account/backup-token']){const r=await call(path,'POST',device.token,{name:'backup'});expect(r.status).toBe(403);expect(await r.json()).toMatchObject({error:'reauth_required'});}
  expect((await call('/admin/pitr/bookmark?at=bad')).status).toBe(400);
  expect((await call('/admin/pitr/bookmark?at=2026-10-01T00:00:00Z','GET','wrong')).status).toBe(401);
 });
 it('keeps the successful cursor on R2 failure, records an event and sends only failure notifications',async()=>{
  const userId='failure-'+crypto.randomUUID(),device=await create(userId,'device'),namespace=(env as Env).USER_LOG,stub=namespace.get(namespace.idFromName(userId));
  expect((await call('/v1/notifications','PUT',device.token,{url:'https://backup-notify.test/hook',key:'local-test-key',enabled:false})).status).toBe(200);
  await runInDurableObject(stub,async(instance,ctx)=>{
    const before={seq:0,at:'before',size:0,objects:[]};await ctx.storage.put('backup-info',before);
    const bucket=(instance as unknown as {env:Env}).env.ATTACHMENTS;
    const put=vi.spyOn(bucket,'put').mockRejectedValue(new Error('simulated R2 outage'));
    const notice=vi.spyOn(globalThis,'fetch').mockResolvedValue(new Response('ok'));
    const run=()=>instance.fetch(new Request('https://internal/internal/backup/run',{method:'POST',body:JSON.stringify({userId})}));
    try{
      expect((await run()).status).toBe(500);expect(await ctx.storage.get('backup-info')).toEqual(before);
      expect(ctx.storage.sql.exec("SELECT type FROM security_events WHERE type='backup_failed'").toArray()).toHaveLength(1);
      await vi.waitFor(()=>expect(notice).toHaveBeenCalledTimes(1));
      const payload=JSON.parse(String(notice.mock.calls[0][1]?.body));expect(payload).toMatchObject({type:'security',text:expect.stringContaining('備份失敗')});expect(JSON.stringify(payload)).not.toContain('local-test-key');
      put.mockRestore();expect((await run()).status).toBe(200);expect(notice).toHaveBeenCalledTimes(1);
      expect(ctx.storage.sql.exec('SELECT COUNT(*) AS n FROM transactions').one().n).toBe(0);
    }finally{put.mockRestore();notice.mockRestore();}
  });
 });
 it('exports BOM, CSV quotes/newlines, hierarchy, estimates and inert formulas',()=>{
  expect(csv([['中文','a,b','"x"','a\nb','=SUM(A1)']])).toBe('\ufeff中文,"a,b","""x""","a\nb",\'=SUM(A1)\r\n');
  const files=exportFiles([tx(1)]);expect(files['tasks.csv']).toContain('"中文,""換\n行"');expect(files['tasks.csv']).toContain('42');expect(Object.keys(files)).toHaveLength(4);expect(exportFiles([tx(1)],'筆記')['ai-notes.md']).toBe('筆記');
  expect(attachmentHashes([{...tx(1),payload:{deleted:{sha256:'a'.repeat(64)}}}])).toEqual(['a'.repeat(64)]);
 });
});
