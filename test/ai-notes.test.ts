/// <reference types="@cloudflare/vitest-plugin/types" />
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import worker, { type Env } from '../src/worker';
import { looksSecret, noteLength } from '../src/ai-notes';
const call=(path:string,method='GET',token='test-admin-token',body?:unknown,headers:Record<string,string>={})=>worker.fetch(new Request('https://example.test'+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),env as Env);
async function tokens(){const userId='notes-'+crypto.randomUUID();const make=async(kind:string,scope='full')=>(await (await call('/admin/tokens','POST',undefined,{userId,kind,scope,name:`${kind} ${scope}`})).json() as {token:string}).token;return {device:await make('device'),ai:await make('ai'),reader:await make('ai','readonly')};}
const web=async(token:string,method='GET',body?:unknown)=>{const r=await call('/v1/ai-notes',method,token,body);return {status:r.status,body:await r.json() as any};};
async function tool(token:string,name:string,args:unknown={}){
 const r=await call('/mcp','POST',token,{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}},{Accept:'application/json, text/event-stream','MCP-Protocol-Version':'2025-06-18'});
 const text=await r.text(),line=text.startsWith('{')?text:text.split('\n').find(l=>l.startsWith('data: {'))!.slice(6),result=JSON.parse(line).result;
 const out=result.content[0].text as string;return {error:Boolean(result.isError),text:out,value:result.isError?null:JSON.parse(out)};
}
describe('AI notes',()=>{
 it('lets the user write rules and an AI keep the notes',async()=>{
  const {device,ai}=await tokens();
  expect((await tool(ai,'get_ai_notes')).value).toMatchObject({rules:'',notes:'',version:0,used:0,limit:4000});
  expect((await web(device,'PUT',{section:'rules',content:'- 搬移前先問我',baseVersion:0})).status).toBe(200);
  const saved=await tool(ai,'update_ai_notes',{content:'## 搬家\n- 等屋主回覆',version:0,summary:'新增搬家'});
  expect(saved.value).toMatchObject({rules:'- 搬移前先問我',notes:'## 搬家\n- 等屋主回覆',updatedBy:'ai full'});
  expect((await web(device)).body).toMatchObject({rules:{content:'- 搬移前先問我',ai:false},notes:{ai:true,by:'ai full',summary:'新增搬家'},older:[]});
 });
 it('refuses a stale version and accepts a retry',async()=>{
  const {device,ai}=await tokens(),first={content:'一',version:0,summary:'a'};
  const v=(await tool(ai,'update_ai_notes',first)).value.version;
  expect((await tool(ai,'update_ai_notes',first)).value.version).toBe(v);
  const stale=await tool(ai,'update_ai_notes',{content:'二',version:0,summary:'b'});
  expect(stale.error).toBe(true);expect(stale.text).toContain('changed since');
  expect((await web(device,'PUT',{section:'notes',content:'三',baseVersion:0})).status).toBe(409);
 });
 it('keeps read-only AI and AI tokens on the web address out',async()=>{
  const {ai,reader}=await tokens();
  expect((await tool(reader,'get_ai_notes')).error).toBe(false);
  expect((await tool(reader,'update_ai_notes',{content:'x',version:0,summary:'x'})).error).toBe(true);
  expect((await call('/v1/ai-notes','GET',ai)).status).toBe(403);
 });
 it('counts both parts against the limit',async()=>{
  const {device,ai}=await tokens();
  expect((await web(device,'PUT',{section:'rules',content:'字'.repeat(1000),baseVersion:0})).status).toBe(200);
  const over=await tool(ai,'update_ai_notes',{content:'字'.repeat(3001),version:0,summary:'x'});
  expect(over.error).toBe(true);expect(over.text).toContain('4000');
  expect((await tool(ai,'update_ai_notes',{content:'字'.repeat(3000),version:0,summary:'x'})).value.used).toBe(4000);
  expect(noteLength('👍𠮷')).toBe(2);
 });
 it('refuses secrets from the user and from an AI, summary included',async()=>{
  const {device,ai}=await tokens();
  expect((await web(device,'PUT',{section:'rules',content:'密碼：abc12345',baseVersion:0})).body.error).toBe('secret');
  expect((await tool(ai,'update_ai_notes',{content:'ok',version:0,summary:'password: hunter22'})).text).toContain('Not saved');
  expect((await web(device)).body).toMatchObject({rules:{version:0},notes:{version:0}});
 });
 it('keeps 20 earlier versions, and an earlier version can be deleted for good',async()=>{
  const {device,ai}=await tokens();let version=0;
  for(let i=0;i<24;i++)version=(await tool(ai,'update_ai_notes',{content:`第 ${i} 版`,version,summary:`v${i}`})).value.version;
  const {older}=(await web(device)).body;expect(older).toHaveLength(20);
  expect((await web(device,'DELETE',{version})).status).toBe(400);
  const left=(await web(device,'DELETE',{version:older[0].version})).body;
  expect(left.older).toHaveLength(19);expect(left.notes.content).toBe('第 23 版');
 });
 it('backs up only the current text, overwritten each time, and never writes for an account without notes',async()=>{
  const userId='notes-backup-'+crypto.randomUUID(),bucket=(env as Env).ATTACHMENTS,key=`backups/${userId}/ai-notes.md`;
  const device=(await (await call('/admin/tokens','POST',undefined,{userId,kind:'device',name:'d'})).json() as {token:string}).token;
  const backup=async()=>{const r=await call(`/admin/backup/run?userId=${userId}`,'POST',undefined,{});expect(r.status).toBe(200);return (await r.json() as {objects:{key:string}[]}).objects.map(o=>o.key);};
  await bucket.put(key,'last good copy');expect(await backup()).not.toContain(key);expect(await (await bucket.get(key))!.text()).toBe('last good copy');
  await web(device,'PUT',{section:'rules',content:'先問我',baseVersion:0});
  const first=(await web(device,'PUT',{section:'notes',content:'要拿掉的內容',baseVersion:0})).body.notes.version;
  expect(await backup()).toContain(key);expect(await (await bucket.get(key))!.text()).toContain('要拿掉的內容');
  await web(device,'PUT',{section:'notes',content:'新內容',baseVersion:first});await backup();
  const text=await (await bucket.get(key))!.text();expect(text).toContain('先問我');expect(text).toContain('新內容');expect(text).not.toContain('要拿掉的內容');
 });
 it('rejects bad bodies',async()=>{
  const {device}=await tokens();
  for(const body of [null,{},{section:'x',content:'a',baseVersion:0},{section:'notes',content:1,baseVersion:0}])expect((await web(device,'PUT',body)).status).toBe(400);
 });
});
describe('looksSecret',()=>{
 it.each(['password: stored elsewhere, PIN: 0412','token: https://example.com/ password: abc12345','token: https://example.com/?token=abc12345','密碼：在密碼管理器，PIN：0412','密碼：abc12345','密碼是 1234','網站密碼: hunter','API key = abcd-1234','`token`: "a1b2c3d4"','Password：Ｐａｓｓ１２３','PIN: 0412','sk-test-abcDEF1234567890','ghp_abcdefghijklmnopqrstuvwxyz0123456789','AKIAIOSFODNN7EXAMPLE','u_bWU.abcdefghijklmnopqrstuvwxyz012345','Authorization: Bearer abcdefghijklmnop1234','https://me:pass1@example.com/','-----BEGIN PRIVATE KEY-----','0123456789abcdef0123456789abcdef','aB3dE5fG7hJ9kL1mN3pQ5rS7'])('catches %s',text=>expect(looksSecret(text)).toBe(true));
 it.each(['不要寫密碼或金鑰','密碼：在密碼管理器','token: stored in the password manager','- 改密碼的任務放「帳號」專案','新任務放 task-0123456789abcdef0123456789abcdef','專案 01234567-89ab-cdef-0123-456789abcdef','https://drive.google.com/file/d/1aB3dE5fG7hJ9kL1mN3pQ5rS7tU9/view','12/28 搬家日期等屋主回覆','docs/2026/Some-Long-Folder-Name-V2/notes','每季一次，用上一季的專案複製'])('allows %s',text=>expect(looksSecret(text)).toBe(false));
});
