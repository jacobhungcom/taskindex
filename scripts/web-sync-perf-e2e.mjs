import './local-only.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=new URL(process.env.BASE_URL??'http://127.0.0.1:8787');
assert(['localhost','127.0.0.1'].includes(base.hostname),'Local e2e only');
assert(process.env.ADMIN_TOKEN);
const request=async(path,body,token=process.env.ADMIN_TOKEN)=>{const r=await fetch(new URL(path,base),{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});assert(r.ok,`${path}: ${r.status}`);return r.json();};
const device=await request('/admin/tokens',{kind:'device',name:'sync-perf-e2e',userId:'me'});
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage(),errors=[];let pulls=0;
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(new URL(r.url()).pathname==='/v1/tx'&&r.method()==='GET')pulls++;});
 await page.clock.install();
 await page.addInitScript(d=>{localStorage.setItem('gtd-web-token',d.token);localStorage.setItem('gtd-web-device',d.id);localStorage.setItem('gtd-perf','1');localStorage.setItem('gtd-lang','zh-TW');},device);
 await page.goto(new URL('/app/',base).href);
 await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true');
 await page.waitForTimeout(300);
 const count=()=>page.evaluate(()=>window.__gtdPerf.filter(e=>['render','clone','pending'].includes(e.name)).length);
 const before=await count(),beforePulls=pulls;
 const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/tx'&&r.request().method()==='GET');
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await response;
 await page.waitForFunction(()=>document.body.dataset.syncing!=='true');
 assert.equal(await count(),before,'empty pull must not rebuild or render');assert(pulls>beforePulls,'foreground must pull');
 const livePulls=pulls;
 await page.clock.fastForward(31000);await page.waitForTimeout(300);
 assert.equal(pulls,livePulls,'healthy WS must not poll at 30 seconds');
 // The admin-issued fixture token intentionally has no account-management session.
 await request(`/admin/tokens/${device.id}/revoke`,{userId:'me'});
 await page.clock.fastForward(300000);
 await page.locator('#username').waitFor({timeout:15000});
 assert.deepEqual(errors,[]);
 console.log('PASS web-sync-perf-e2e: empty pull 0 rebuild/render; healthy WS 0 polls/31s; revoked device logged out within 5-minute fallback');
}finally{await browser.close();}
