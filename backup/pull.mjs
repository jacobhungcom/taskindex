import { readFile, writeFile, mkdir, rename, access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { age } from './crypto.mjs';
const root=resolve(process.env.BACKUP_DIR??'.'),base=process.env.GTD_URL,token=process.env.GTD_BACKUP_TOKEN,recipient=process.env.AGE_RECIPIENT;
if(!base||!token||!recipient)throw Error('GTD_URL, GTD_BACKUP_TOKEN and AGE_RECIPIENT required');
const url=new URL(base);if(url.protocol!=='https:'&&!(['localhost','127.0.0.1'].includes(url.hostname)&&url.protocol==='http:'))throw Error('HTTPS required');
const api=async path=>{const r=await fetch(new URL(path,base),{headers:{Authorization:`Bearer ${token}`},redirect:'error',signal:AbortSignal.timeout(120000)});if(!r.ok)throw Error(`Backup HTTP ${r.status}`);return r;};
const exists=async path=>{try{await access(path);return true;}catch{return false;}};
const atomic=async(path,bytes)=>{await mkdir(resolve(path,'..'),{recursive:true});await writeFile(path+'.tmp',bytes,{mode:0o600});await rename(path+'.tmp',path);};
const encrypted=async(path,bytes)=>atomic(join(root,path),await age(['-r',recipient],bytes));
const cursorPath=join(root,'state/cursor.json');let previous=0;
if(await exists(cursorPath)){previous=JSON.parse(await readFile(cursorPath,'utf8')).seq;if(!Number.isSafeInteger(previous)||previous<0)throw Error('Invalid saved cursor');}
const collect=async after=>{
 const rows=[];let head;
 do{
  const p=await (await api(`/v1/tx?after=${after}&limit=500`)).json();head??=p.head;
  if(!Number.isSafeInteger(p.head)||p.head<after)throw Error('Remote log moved backwards; use a new backup directory');
  const next=p.transactions.filter(tx=>tx.seq<=head);
  for(const tx of next){if(tx.seq!==after+1)throw Error('Transaction gap');rows.push(tx);after=tx.seq;}
  if(after===head)break;if(!next.length)throw Error('No progress reading log');
 }while(true);return {rows,head};
};
const delta=await collect(previous),skipped=[];
let after='';
do {
 const page=await (await api(`/v1/backup/attachments?after=${after}&limit=100`)).json();
 for(const file of page.attachments){
  if(!/^[a-f0-9]{64}$/.test(file.sha256))throw Error('Invalid attachment hash');
  if(file.size===null)throw Error(`Referenced attachment missing: ${file.sha256}`);
  if(file.size>50*1024*1024){skipped.push(file);continue;}
  const path=`data/attachments/${file.sha256}.age`;if(await exists(join(root,path)))continue;
  const response=await api(`/v1/attachments/${file.sha256}`),bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length>50*1024*1024)throw Error('Attachment exceeds limit');
  if(createHash('sha256').update(bytes).digest('hex')!==file.sha256)throw Error('Attachment hash mismatch');
  await encrypted(path,bytes);
 }
 if(!page.hasMore)break;if(page.cursor<=after)throw Error('Attachment cursor stalled');after=page.cursor;
}while(true);
if(delta.rows.length){
 const text=delta.rows.map(tx=>JSON.stringify(tx)).join('\n')+'\n';
 await encrypted(`data/tx/${previous+1}-${delta.head}.jsonl.gz.age`,gzipSync(text));
}
if(delta.rows.length||!await exists(join(root,'data/snapshot/latest.json.gz.age'))){
 const full=await collect(0),rows=full.rows.filter(tx=>tx.seq<=delta.head);
 if(rows.length!==delta.head)throw Error('Snapshot log incomplete');
 await encrypted('data/snapshot/latest.json.gz.age',gzipSync(JSON.stringify({format:'gtd-transactions-v1',transactions:rows})));
}
await atomic(join(root,'state/skipped.json'),JSON.stringify(skipped,null,2)+'\n');
await atomic(cursorPath,JSON.stringify({seq:delta.head})+'\n');
console.log(JSON.stringify({from:previous+1,to:delta.head,transactions:delta.rows.length,skipped:skipped.length}));
