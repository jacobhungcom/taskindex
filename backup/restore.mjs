import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { resolve, join, dirname, relative, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { age } from './crypto.mjs';
const args=process.argv.slice(2),option=key=>{const i=args.indexOf(key);return i<0?undefined:args[i+1];};
const root=resolve(option('--dir')??process.env.BACKUP_DIR??'.'),out=option('--output');
if(!out)throw Error('Use --output /absolute/path/outside-repository/transactions.jsonl');
const safe=path=>{const target=resolve(path);for(const parent of [root,process.cwd()]){const rel=relative(parent,target);if(!rel.startsWith('..')&&!isAbsolute(rel))throw Error('Plaintext output must be outside repository and working directory');}return target;};
const output=safe(out);let identity=process.env.AGE_IDENTITY_FILE;
if(!identity&&process.env.AGE_SECRET_KEY){const dir=await mkdtemp(join(tmpdir(),'gtd-age-'));identity=join(dir,'identity');await writeFile(identity,process.env.AGE_SECRET_KEY+'\n',{mode:0o600});}
if(!identity)throw Error('AGE_IDENTITY_FILE or AGE_SECRET_KEY required');
const decode=async path=>gunzipSync(await age(['-d','-i',identity],await readFile(path))).toString('utf8');
const rows=new Map();let foundSnapshot=false;
const add=tx=>{if(!Number.isSafeInteger(tx.seq)||tx.seq<1||typeof tx.id!=='string'||!Array.isArray(tx.parents))throw Error('Invalid transaction');const old=rows.get(tx.seq);if(old&&JSON.stringify(old)!==JSON.stringify(tx))throw Error('Conflicting seq');rows.set(tx.seq,tx);};
try{const snapshot=JSON.parse(await decode(join(root,'data/snapshot/latest.json.gz.age')));if(snapshot.format!=='gtd-transactions-v1')throw Error('Unsupported snapshot');snapshot.transactions.forEach(add);foundSnapshot=true;}catch(error){if(error.code!=='ENOENT')throw error;}
let segments=[];try{segments=await readdir(join(root,'data/tx'));}catch(error){if(error.code!=='ENOENT')throw error;}
if(!foundSnapshot&&!segments.some(f=>/^\d+-\d+\.jsonl\.gz\.age$/.test(f)))throw Error('No encrypted backup found');
for(const file of segments.filter(f=>/^\d+-\d+\.jsonl\.gz\.age$/.test(f)).sort((a,b)=>Number(a.split('-')[0])-Number(b.split('-')[0]))){for(const line of (await decode(join(root,'data/tx',file))).split('\n').filter(Boolean))add(JSON.parse(line));}
const transactions=[...rows.values()].sort((a,b)=>a.seq-b.seq),ids=new Set();
for(let i=0;i<transactions.length;i++){const tx=transactions[i];if(tx.seq!==i+1||ids.has(tx.id)||tx.parents.some(id=>!ids.has(id)))throw Error('Log gap, duplicate id or missing parent');ids.add(tx.id);}
try{const cursor=JSON.parse(await readFile(join(root,'state/cursor.json'),'utf8'));if(!Number.isSafeInteger(cursor.seq)||cursor.seq<0||(transactions.at(-1)?.seq??0)<cursor.seq)throw Error('Backup is missing committed transactions');}catch(error){if(error.code!=='ENOENT')throw error;}
let skipped=[];try{skipped=JSON.parse(await readFile(join(root,'state/skipped.json'),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
const summary={transactions:transactions.length,maxSeq:transactions.at(-1)?.seq??0,skippedAttachments:skipped.length};
const {replay}=await import('./replay.mjs');const state=replay(transactions);
summary.tasks=Object.values(state.entities.task).filter(x=>!x.deleted).length;
if(args.includes('--replay'))for(const entity of ['task','project','tag','folder'])summary[entity]=Object.values(state.entities[entity]).filter(x=>!x.deleted).length;
await mkdir(dirname(output),{recursive:true});await writeFile(output,transactions.map(tx=>JSON.stringify(tx)).join('\n')+(transactions.length?'\n':''),{mode:0o600,flag:'wx'});
const attachmentDir=option('--attachments-dir');if(attachmentDir){
const destination=safe(attachmentDir);await mkdir(destination,{recursive:true});
let files=[];try{files=await readdir(join(root,'data/attachments'));}catch(error){if(error.code!=='ENOENT')throw error;}
const references=new Set(),visit=value=>{if(typeof value==='string'&&/^[a-f0-9]{64}$/.test(value))references.add(value);else if(Array.isArray(value))value.forEach(visit);else if(value&&typeof value==='object')Object.values(value).forEach(visit);};
transactions.forEach(tx=>visit(tx.payload));const omitted=new Set(skipped.map(file=>file.sha256));
for(const sha of references)if(!omitted.has(sha)&&!files.includes(sha+'.age'))throw Error('Missing encrypted attachment: '+sha);
for(const file of files){if(!/^[a-f0-9]{64}\.age$/.test(file))continue;const sha=file.slice(0,-4),bytes=await age(['-d','-i',identity],await readFile(join(root,'data/attachments',file)));if(createHash('sha256').update(bytes).digest('hex')!==sha)throw Error('Attachment hash mismatch');await writeFile(join(destination,sha),bytes,{mode:0o600,flag:'wx'});}}
console.log(JSON.stringify(summary));
