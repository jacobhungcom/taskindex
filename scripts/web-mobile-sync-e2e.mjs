import './local-only.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=new URL(process.env.BASE_URL??'http://127.0.0.1:8787');assert(['localhost','127.0.0.1'].includes(base.hostname));
const post=async(path,body,token=process.env.ADMIN_TOKEN)=>{const r=await fetch(new URL(path,base),{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});assert(r.ok);return r.json();};
const device=await post('/admin/tokens',{kind:'device',name:'mobile-sync-probe',userId:'me'}),id=crypto.randomUUID();
await post('/v1/tx',{transactions:[{id,parents:[],hlc:`${Date.now()}.0000.mobileprobe`,payload:{v:1,ops:[{op:'create',entity:'task',id,fields:{name:`Mobile baseline ${id}`,flagged:true,location:{kind:'inbox'}}}]}}]},device.token);
const browser=await chromium.launch({headless:true});let page;
try{
 page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});await page.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
 let release,entered;const gate=new Promise(r=>release=r),requested=new Promise(r=>entered=r);
 await page.route('**/v1/tx?**',async route=>{entered();await gate;await route.continue();});
 await page.goto(new URL('/app/',base).href);await page.locator('#username').fill('owner');await page.locator('#password').fill(process.env.WEB_PASSWORD);await page.locator('[data-auth-form=login] button[type=submit]').click();await requested;await page.locator('.mobile-bar').waitFor();
 const badge=()=>page.evaluate(()=>Number(document.querySelector('[data-mobile-badge=inbox]')?.textContent??0));
 const flagged=()=>page.evaluate(()=>Number(document.querySelector('.rail-item[data-view=flagged] small')?.textContent??0));
 const beforeFlagged=await flagged();assert.equal(beforeFlagged,0);
 const before=await badge();assert.equal(before,0,'login shows initial empty projection before network sync');
 release();await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true');
 await page.locator(`[data-row="${id}"]`).waitFor();const after=await badge();assert(after>before,'badge automatically reflects existing server data after sync');
 const afterFlagged=await flagged();assert(afterFlagged>beforeFlagged);
 console.log(`PASS web-mobile-sync-e2e: held initial pull; initialInbox=${before}, syncedInbox=${after}, flagged=${beforeFlagged}->${afterFlagged}; server data and badge update without interaction`);
}catch(error){const path=`/tmp/gtd-mobile-sync-${Date.now()}-failure.png`;await page?.screenshot({path,fullPage:true}).then(()=>console.error('FAILURE SCREENSHOT',path)).catch(()=>{});throw error;}finally{await browser.close();}
