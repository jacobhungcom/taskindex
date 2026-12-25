import './local-only.mjs';
// Local-only, fresh database per scale. Leaves logs/persistence in the OS temp directory.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { chromium } from 'playwright';
const base=new URL(process.env.BASE_URL??'http://127.0.0.1:8798');
assert(['localhost','127.0.0.1','[::1]'].includes(base.hostname)&&base.protocol==='http:'&&!base.username&&!base.password&&base.pathname==='/'&&!base.search&&!base.hash,'BASE_URL must be localhost HTTP origin');
const env={...parseEnv(await readFile('.dev.vars','utf8')),...process.env,WRANGLER_SEND_METRICS:'false'};
assert(env.ADMIN_TOKEN,'ADMIN_TOKEN required in .dev.vars or environment');
const sizes=(process.env.SIZES??'2000,10000,20000').split(',').map(Number);
assert(sizes.every(n=>Number.isSafeInteger(n)&&n>0&&n<=20000),'SIZES must be 1..20000');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const results=[];
const rounds=Number(process.env.ROUNDS??2);assert(Number.isSafeInteger(rounds)&&rounds>0&&rounds<=5);
for(const size of sizes)for(let round=1;round<=rounds;round++){
 // Refuse to reuse an existing server, even on localhost.
 let occupied=false;try{await fetch(new URL('/health',base),{signal:AbortSignal.timeout(700)});occupied=true;}catch{}
 assert(!occupied,'BASE_URL already has a server; choose an unused local port');
 const persistence=await mkdtemp(join(tmpdir(),'gtd-web-perf-'));
 const log=await open(join(persistence,'wrangler.log'),'w');
 const server=spawn('./node_modules/.bin/wrangler',['dev','--local','--ip',base.hostname==='[::1]'?'::1':base.hostname,'--port',base.port||'80','--persist-to',persistence,'--log-level','error','--show-interactive-dev-session=false'],{env,stdio:['ignore',log.fd,log.fd]});
 const exited=new Promise(resolve=>server.once('exit',resolve));
 let browser;
 try{
  let ready=false;
  for(let i=0;i<160;i++){try{if((await fetch(new URL('/health',base),{signal:AbortSignal.timeout(500)})).ok){ready=true;break;}}catch{}if(server.exitCode!==null)break;await sleep(250);}
  assert(ready,`Wrangler failed; see ${persistence}/wrangler.log`);
  const request=async(path,body,token=env.ADMIN_TOKEN)=>{const r=await fetch(new URL(path,base),{method:'POST',redirect:'error',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});assert(r.ok,`${path}: ${r.status} ${r.ok?'':await r.text()}`);return r.json();};
  const device=await request('/admin/tokens',{kind:'device',name:'local-web-perf',userId:'me'});
  const stamp=Date.now();
  for(let from=0;from<size;from+=250){
   const transactions=Array.from({length:Math.min(250,size-from)},(_,j)=>{
    const i=from+j,task=`perf-task-${Math.floor(i/10)}`,id=`perf-tx-${i}`;
    const op=i%10===0?{op:'create',entity:'task',id:task,fields:{name:`Task ${i}`,location:{kind:'inbox'},note:'Synthetic local benchmark'}}:{op:'set',entity:'task',id:task,field:'note',value:`Revision ${i}`};
    return {id,parents:i?[`perf-tx-${i-(i%20===19?2:1)}`]:[],hlc:`${stamp+i}.0000.perf`,payload:{v:1,ops:[op]}};
   });
   await request('/v1/tx',{transactions},device.token);
  }
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(d=>{localStorage.setItem('gtd-web-token',d.token);localStorage.setItem('gtd-web-device',d.id);localStorage.setItem('gtd-perf','1');localStorage.setItem('gtd-lang','zh-TW');},device);
  await page.goto(new URL('/app/',base).href);
  await page.waitForFunction(()=>window.__gtdPerf?.some(e=>e.name==='first-load'),null,{timeout:120000});
  const entries=await page.evaluate(()=>window.__gtdPerf.slice(0,window.__gtdPerf.findIndex(e=>e.name==='first-load')+1));
  assert.deepEqual(errors,[]);
  const sum=name=>+entries.filter(e=>e.name===name).reduce((a,e)=>a+e.ms,0).toFixed(2);
  const pages=entries.filter(e=>e.name==='page');
  assert.equal(pages.reduce((a,e)=>a+e.transactions,0),size);
  const row={transactions:size,round,pages:pages.length,bytes:pages.reduce((a,e)=>a+e.bytes,0),fetch:sum('fetch'),json:sum('json'),apply:sum('apply'),clone:sum('clone'),pending:sum('pending'),render:sum('render'),total:sum('first-load')};
  await page.reload();
  await page.waitForFunction(()=>window.__gtdPerf?.some(e=>e.name==='first-load'),null,{timeout:120000});
  const warm=await page.evaluate(()=>window.__gtdPerf.slice(0,window.__gtdPerf.findIndex(e=>e.name==='first-load')+1));
  row.cachedStages=Object.fromEntries(['cache-read','cache-replay','cache-first-render','cache-validate','incremental-pull','cache-second-render'].map(name=>[name,+warm.filter(e=>e.name===name).reduce((n,e)=>n+e.ms,0).toFixed(2)]));
  row.cachedFirstRenders=warm.filter(e=>e.name==='cache-first-render').length;
  row.cachedSecondRenders=warm.filter(e=>e.name==='cache-second-render').length;
  row.cachedRenders=warm.filter(e=>e.name==='render-commit').length;
  row.firstRenders=entries.filter(e=>e.name==='render-commit').length;
  row.cachedTotal=+warm.find(e=>e.name==='first-load').ms.toFixed(2);
  row.cachedPages=warm.filter(e=>e.name==='page').length;
  row.cachedTransactions=warm.filter(e=>e.name==='page').reduce((n,e)=>n+e.transactions,0);
  assert.equal(row.cachedTransactions,0);
  assert.deepEqual(errors,[]);
  results.push(row);console.log('PERF_RESULT',JSON.stringify(row));console.log('LOCAL_LOG',persistence);
 }finally{
  await browser?.close();server.kill('SIGTERM');await exited;await log.close();
 }
}
console.log('Times: milliseconds. Bytes: decoded UTF-8 response bodies. Independent fresh local database per round.');
console.table(results);
for(const size of sizes){
 const rows=results.filter(r=>r.transactions===size),cold=rows.reduce((a,b)=>a.total<b.total?a:b),warm=rows.reduce((a,b)=>a.cachedTotal<b.cachedTotal?a:b);
 const summary={transactions:size,first: cold.total,firstRound:cold.round,cached:warm.cachedTotal,cachedRound:warm.round,cachedStages:warm.cachedStages,cachedRenders:warm.cachedRenders,cachedFirstRenders:warm.cachedFirstRenders,cachedSecondRenders:warm.cachedSecondRenders};
 console.log('PERF_MIN',JSON.stringify(summary));
 assert(summary.cached<=summary.first,`Warm load slower than first load at ${size}`);
}
