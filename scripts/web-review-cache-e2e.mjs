import './local-only.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=new URL(process.env.BASE_URL??'http://127.0.0.1:8787');assert(['127.0.0.1','localhost'].includes(base.hostname));
const post=async(path,body,token=process.env.ADMIN_TOKEN)=>{const r=await fetch(new URL(path,base),{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});assert(r.ok);return r.json();};
const device=await post('/admin/tokens',{userId:`review-cache-${crypto.randomUUID()}`,kind:'device',name:'review-cache-probe'}),id=crypto.randomUUID();
const tx=async(ops,parents=[])=>{const tid=crypto.randomUUID();await post('/v1/tx',{transactions:[{id:tid,parents,hlc:`${Date.now()}.0000.review`,payload:{v:1,ops}}]},device.token);return tid;};
const parent=await tx([{op:'create',entity:'project',id,fields:{name:'Cache review probe',kind:'parallel',status:'active',nextReviewAt:'2099-01-01'}}]);
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext();await context.addInitScript(d=>{localStorage.setItem('gtd-web-token',d.token);localStorage.setItem('gtd-web-device',d.id);localStorage.setItem('gtd-lang','zh-TW');},device);
 const page=await context.newPage();await page.goto(new URL('/app/',base).href);await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true');await page.close();
 await tx([{op:'set',entity:'project',id,field:'nextReviewAt',value:'2000-01-01'}],[parent]);
 const warm=await context.newPage();let release;const gate=new Promise(r=>release=r);let entered;const requested=new Promise(r=>entered=r);
 await warm.route('**/v1/tx?**',async route=>{if(new URL(route.request().url()).searchParams.get('limit')==='500'){entered();await gate;}await route.continue();});
 await warm.goto(new URL('/app/',base).href);await requested;
 await warm.locator('.rail-item[data-view=review]').click();
 assert.equal(await warm.locator('[data-review=start]').count(),0,'cached view has no due project');
 release();
 await warm.locator('[data-review=start]').waitFor();
 assert.equal(await warm.locator('.review-bar').count(),0,'landing updates; starting a session remains explicit');
 await warm.locator('[data-review=start]').click();await warm.locator('.review-bar').waitFor();
 console.log('PASS review-cache: entered stale empty review before incremental pull; sync automatically updated due count/start action; explicit start opens current server project');
}finally{await browser.close();}
