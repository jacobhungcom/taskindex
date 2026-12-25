import './local-only.mjs';
// Undo a whole AI batch from Settings › AI changes (docs/ai-undo.md). Local server only.
// An AI token writes one batch through MCP (new project + task, a changed due date, a completion); the web lists it,
// undoes it, checks the server state, then restores it ("復原撤銷"). A field changed by you afterwards is skipped.
import { chromium } from 'playwright';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD,admin=process.env.ADMIN_TOKEN;
if(!['127.0.0.1','localhost'].includes(new URL(base).hostname))throw Error('AI undo e2e requires a local server');
if(!password||!admin)throw Error('Set WEB_PASSWORD and ADMIN_TOKEN from .dev.vars');
const unique=`aiundo-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,assert=(v,m)=>{if(!v)throw Error(m);},files=[];
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1280,height:1000}});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));context.setDefaultTimeout(30000);
const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
const stable=async()=>{await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);};
const goto=async hash=>{await page.evaluate(h=>location.hash=h,hash);await page.waitForFunction(h=>location.hash===h,hash);await stable();};
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});files.push(path);};
let token='';
const txLog=async()=>{let after=0,all=[];for(;;){const r=await fetch(`${base}/v1/tx?after=${after}&limit=500`,{headers:{Authorization:`Bearer ${token}`}});assert(r.ok,`pull ${r.status}`);const b=await r.json();all.push(...b.transactions);if(!b.hasMore)return all;after=b.transactions.at(-1).seq;}};
const server=async()=>{const transactions=await txLog();const s={};for(const tx of transactions)for(const op of tx.payload.ops??[]){if(op.op==='create'){s[op.id]??={};Object.assign(s[op.id],op.fields);}if(op.op==='set'){s[op.id]??={};s[op.id][op.field]=op.value;}if(op.op==='delete'||op.op==='restore'){s[op.id]??={};s[op.id].deleted=op.op==='delete';}}return s;};
const wait=async(predicate,message)=>{for(let i=0;i<60;i++){if(predicate(await server()))return;await page.waitForTimeout(200);}throw Error(message);};
try{
 await page.goto(`${base}/app/#/inbox`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();await stable();
 token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 // Your own task, which the AI will change.
 await page.locator('.quick-trigger').click();await page.locator('#new-task').fill(`${unique} 退租押金`);await page.keyboard.press('Enter');await stable();
 const own=Object.entries(await server()).find(([,v])=>v.name===`${unique} 退租押金`)?.[0];assert(own,'own task missing');
 // One AI request: a project with a task, a due date on your task, a completion.
 const ai=await (await fetch(`${base}/admin/tokens`,{method:'POST',headers:{Authorization:`Bearer ${admin}`,'Content-Type':'application/json'},body:JSON.stringify({kind:'ai',scope:'full',name:`Grok ${unique.slice(-6)}`,userId:'me'})})).json();
 const client=new Client({name:'ai-undo-e2e',version:'0.1.0'});await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`),{requestInit:{headers:{Authorization:`Bearer ${ai.token}`}}}));
 const call=async(name,args)=>{const r=await client.callTool({name,arguments:{batchId:unique,...args}});if(r.isError)throw Error(JSON.stringify(r));return JSON.parse(r.content.find(x=>x.type==='text').text);};
 const project=(await call('create_project',{name:`${unique} 搬家`,idempotencyKey:`${unique}-p`})).id;
 const find=(await call('create_task',{name:`${unique} 找搬家公司`,location:{kind:'project',id:project},idempotencyKey:`${unique}-t`})).id;
 await call('update_task',{id:own,fields:{dueAt:'2026-11-20T17:00'},idempotencyKey:`${unique}-u`});
 const other=(await call('create_task',{name:`${unique} 紙本報告`,idempotencyKey:`${unique}-o`})).id;
 await client.close();
 // [list] the batch shows up with its counts and changes.
 // The entry sits beside the AI connections (Settings › Devices & Connections).
 await goto('#/settings/devices');await page.locator('.ai-log-link').click();await page.waitForFunction(()=>location.hash==='#/settings/ai');await stable();const card=page.locator('.ai-batch').filter({hasText:`Grok ${unique.slice(-6)}`});await card.waitFor();
 assert((await card.locator('.ai-sum').textContent()).includes('新增 3'),'counts');
 await card.locator('[data-batch-open]').click();await card.locator('.ai-changes li').filter({hasText:`${unique} 找搬家公司`}).waitFor();
 await goto(`#/inbox/task/${own}`);await page.locator('#detail-name').waitFor();
 await page.locator('.ai-link').click();await page.waitForFunction(()=>location.hash==='#/settings/ai');await card.locator('.ai-changes').waitFor();
 // [undo] confirm text, then undo.
 await card.locator('[data-batch-undo]').click();await card.locator('.ai-confirm').waitFor();await shot('1280-confirm');
 assert((await card.locator('.ai-confirm').textContent()).includes('刪掉新增的 3 個項目'),'confirm text');
 await card.locator('[data-batch-confirm]').click();
 await wait(s=>s[project]?.deleted&&s[find]?.deleted&&s[other]?.deleted&&s[own]?.dueAt==null,'undo not applied');
 await card.locator('.ai-sum').filter({hasText:'已撤銷'}).waitFor();await shot('1280-undone');
 // [redo] restore the batch.
 await card.locator('[data-batch-undo]').click();await card.locator('[data-batch-confirm]').click();
 await wait(s=>!s[project]?.deleted&&!s[find]?.deleted&&s[own]?.dueAt==='2026-11-20T17:00','redo not applied');
 await page.waitForFunction(()=>![...document.querySelectorAll('.ai-sum')].some(x=>x.textContent.includes('已撤銷')));
 // [skip] you change the AI's due date afterwards (a device write on top of the latest transaction): undo leaves it.
 const last=(await txLog()).at(-1);
 const mine=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[last.id],hlc:`${Date.now()+1000}.0000.e2e`,payload:{v:1,ops:[{op:'set',entity:'task',id:own,field:'dueAt',value:'2026-11-25T17:00'}]}}]})});assert(mine.ok,`own edit ${mine.status}`);
 await page.waitForFunction(()=>true);await stable();
 await goto('#/settings/ai');await card.locator('[data-batch-undo]').click();await card.locator('.ai-skip').filter({hasText:`${unique} 退租押金`}).waitFor();await shot('1280-skip');
 await card.locator('[data-batch-cancel]').click();await card.locator('.ai-confirm').waitFor({state:'detached'});
 assert(!errors.length,`page errors: ${errors.join('; ')}`);
 console.log(`PASS web-ai-undo-e2e: list, changes, inspector link, undo, restore, skip your later edit\nSCREENSHOTS\n${files.join('\n')}`);
}finally{await browser.close();}
