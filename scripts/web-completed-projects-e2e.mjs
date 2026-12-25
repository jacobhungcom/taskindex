import './local-only.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
// Settings › Completed & Dropped › Projects only: lists every finished project (also ones finished long before last month),
// hides tasks, stacks with the status switch, is remembered, and "Make active" puts a project back in the sidebar.
const base=process.env.BASE_URL??'http://127.0.0.1:8787';assert(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Local e2e only');assert(process.env.WEB_PASSWORD);
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1280,height:900}});
await context.addInitScript(()=>{localStorage.setItem('gtd-lang','zh-TW');if(window.PublicKeyCredential)PublicKeyCredential.isConditionalMediationAvailable=async()=>false;});
const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
const api=async(path,token,body)=>{const r=await fetch(base+path,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});return r.status;};
const settle=()=>page.waitForFunction(()=>document.body.dataset.syncing!=='true');
try{
 await page.goto(base+'/app/');await page.locator('#username').fill('owner');await page.locator('#password').fill(process.env.WEB_PASSWORD);await page.locator('[data-auth-form=login] button[type=submit]').click();await page.locator('.topbar').waitFor();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token')),u=Date.now();
 const oldDone=`舊完成專案-${u}`,oldDropped=`舊放棄專案-${u}`,task=`完成任務-${u}`,repeatDone=`重複專案-${u}`;
 const ops=[
  {op:'create',entity:'project',id:`p-done-${u}`,fields:{name:oldDone,status:'completed',completedAt:'2024-03-05T10:00',kind:'parallel'}},
  {op:'create',entity:'project',id:`w-${u}`,fields:{name:repeatDone,status:'completed',completedAt:'2024-02-01T10:00',kind:'parallel',repeat:{series:`w-${u}`,occurrence:0,method:'fixed',rule:{freq:'weekly',interval:1}}}},
  {op:'create',entity:'project',id:`w-${u}~1`,fields:{name:repeatDone,status:'active',kind:'parallel',repeat:{series:`w-${u}`,occurrence:1,method:'fixed',rule:{freq:'weekly',interval:1}}}},
  {op:'create',entity:'project',id:`p-drop-${u}`,fields:{name:oldDropped,status:'dropped',kind:'parallel'}},
  {op:'create',entity:'task',id:`t-${u}`,fields:{name:task,location:{kind:'inbox'},status:'completed',completedAt:new Date().toISOString().slice(0,16)}}];
 assert.equal(await api('/v1/tx',token,{transactions:[{id:`completed-projects-${u}`,hlc:`${u}.0000.e2e`,parents:[],payload:{v:1,ops}}]}),200);
 await page.evaluate(()=>location.hash='#/completed');await page.reload();await page.locator('.completed-filter').waitFor();await settle();
 const rowOf=name=>page.locator('.task-row').filter({hasText:name});
 // Default: two-month window, so projects finished in 2024 are behind "Show earlier".
 await rowOf(task).waitFor();assert.equal(await rowOf(oldDone).count(),0,'old project should wait behind Show earlier by default');
 await page.locator('[data-completed-projects]').click();
 await rowOf(oldDone).waitFor();await rowOf(oldDropped).waitFor();assert.equal(await rowOf(task).count(),0,'projects only must hide tasks');
 assert.equal(await page.locator('[data-completed-projects]').getAttribute('aria-pressed'),'true');
 await page.locator('[data-completed-filter="dropped"]').click();await rowOf(oldDropped).waitFor();assert.equal(await rowOf(oldDone).count(),0,'status switch must stack with projects only');
 await page.locator('[data-completed-filter="all"]').click();await rowOf(oldDone).waitFor();
 const shot=join(tmpdir(),`gtd-completed-projects-${u}.png`);await page.screenshot({path:shot,fullPage:true});console.log('SCREENSHOT '+shot);
 await page.reload();await page.locator('.completed-filter').waitFor();await settle();await rowOf(oldDone).waitFor();assert.equal(await page.locator('[data-completed-projects]').getAttribute('aria-pressed'),'true','toggle must be remembered');
 await rowOf(oldDone).locator('[data-reactivate-project]').click();await rowOf(oldDone).waitFor({state:'detached'});await settle();
 await page.locator(`.sidebar [data-view="project:p-done-${u}"]`).waitFor();
 // Reopening clears the old finish date, as AI writes do.
 const log=await (await fetch(base+'/v1/tx?after=0&limit=500',{headers:{Authorization:`Bearer ${token}`}})).json();
 assert.ok(log.transactions.some(t=>t.payload.ops.some(o=>o.op==='set'&&o.id===`p-done-${u}`&&o.field==='completedAt'&&o.value===null)),'make active must clear completedAt');
 // Plain project: no warning. Repeating project whose next one exists: say both are now active.
 assert.equal(await page.locator('.toast').filter({hasText:'重複專案'}).count(),0,'plain project must not warn');
 await rowOf(repeatDone).locator('[data-reactivate-project]').click();await page.locator('.toast').filter({hasText:'已經有下一次'}).waitFor();await settle();
 await page.locator('[data-completed-projects]').click();await rowOf(task).waitFor();
 assert.deepEqual(errors,[]);
 console.log('PASS web-completed-projects-e2e: old finished projects listed, tasks hidden, stacks with status, remembered, make active, repeat warning');
}catch(error){const file=join(tmpdir(),`gtd-completed-projects-failure-${Date.now()}.png`);await page.screenshot({path:file,fullPage:true}).catch(()=>{});console.error('FAILURE_SCREENSHOT '+file);throw error;}finally{await browser.close();}
