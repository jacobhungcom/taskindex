import './local-only.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=new URL(process.env.BASE_URL??'http://127.0.0.1:8787');assert(['localhost','127.0.0.1'].includes(base.hostname));
const post=async(path,body,token=process.env.ADMIN_TOKEN)=>{const r=await fetch(new URL(path,base),{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});assert(r.ok,`${path} ${r.status}`);return r.json();};
const browser=await chromium.launch({headless:true});
try{
 const device=await post('/admin/tokens',{userId:'me',kind:'device',name:'cache-e2e'}),id=crypto.randomUUID();
 await post('/v1/tx',{transactions:[{id,parents:[],hlc:`${Date.now()}.0000.cache`,payload:{v:1,ops:[{op:'create',entity:'task',id,fields:{name:`Cache ${id}`,location:{kind:'inbox'}}}]}}]},device.token);
 const context=await browser.newContext();
 await context.addInitScript(d=>{localStorage.setItem('gtd-web-token',d.token);localStorage.setItem('gtd-web-device',d.id);localStorage.setItem('gtd-lang','zh-TW');localStorage.setItem('gtd-perf','1');},device);
 const page=await context.newPage(),errors=[],pulls=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const u=new URL(r.url());if(u.pathname==='/v1/tx'&&r.method()==='GET')pulls.push({after:Number(u.searchParams.get('after')),limit:Number(u.searchParams.get('limit'))});});
 const ready=async()=>{await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true');await page.locator(`[data-row="${id}"]`).waitFor();};
 await page.goto(new URL('/app/',base).href);await ready();
 const cachedRows=()=>page.evaluate(async()=>{const names=await indexedDB.databases(),name=names.find(n=>n.name.startsWith('gtd-transactions:')).name;return new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,t=db.transaction('transactions'),q=t.objectStore('transactions').getAll();q.onsuccess=()=>resolve(q.result);t.oncomplete=()=>db.close();};});});
 const rows=await cachedRows();let cursor=rows.at(-1).seq;assert(cursor>0);
 pulls.length=0;await page.reload();await ready();assert.deepEqual(pulls[0],{after:cursor-1,limit:1});assert(pulls.filter(p=>p.limit===500).every(p=>p.after>=cursor));
 const paints=await page.evaluate(()=>window.__gtdPerf);assert.equal(paints.filter(e=>e.name==='cache-first-render').length,1);assert.equal(paints.filter(e=>e.name==='cache-second-render').length,0,'empty warm pull must not repaint after device lookup');
 // Two tabs write the same seq keys without duplication.
 const other=await context.newPage();
 await post('/v1/tx',{transactions:[{id:crypto.randomUUID(),parents:[id],hlc:`${Date.now()}.0000.cache`,payload:{v:1,ops:[{op:'set',entity:'task',id,field:'note',value:'two-tab cache append'}]}}]},device.token);
 await Promise.all([page.reload(),other.goto(new URL('/app/',base).href)]);await ready();await other.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true');await other.close();cursor++;

 assert.equal((await cachedRows()).length,cursor);
 // Simulate a rebuilt server by placing an extra, structurally valid tail in the cache.
 await page.evaluate(async()=>{const name=(await indexedDB.databases()).find(n=>n.name.startsWith('gtd-transactions:')).name;await new Promise(resolve=>{const r=indexedDB.open(name);r.onsuccess=()=>{const db=r.result,t=db.transaction('transactions','readwrite'),s=t.objectStore('transactions'),q=s.getAll();q.onsuccess=()=>{const tail=q.result.at(-1);s.put({...tail,seq:tail.seq+1,tx:{...tail.tx,seq:tail.seq+1,id:'phantom-tail'}});};t.oncomplete=()=>{db.close();resolve();};};});});
 pulls.length=0;await page.reload();await ready();assert(pulls.some(p=>p.after===0&&p.limit===500));assert.equal((await cachedRows()).length,cursor);
 // Same head but a different last transaction must also invalidate the cache.
 await page.evaluate(async()=>{const name=(await indexedDB.databases()).find(n=>n.name.startsWith('gtd-transactions:')).name;await new Promise(resolve=>{const r=indexedDB.open(name);r.onsuccess=()=>{const db=r.result,t=db.transaction('transactions','readwrite'),s=t.objectStore('transactions'),q=s.getAll();q.onsuccess=()=>{const tail=q.result.at(-1);s.put({...tail,tx:{...tail.tx,id:'wrong-tail'}});};t.oncomplete=()=>{db.close();resolve();};};});});
 pulls.length=0;await page.reload();await ready();assert(pulls.some(p=>p.after===0&&p.limit===500));
 // Revocation is the same reset path as logout, with an in-flight pull.
 await post(`/admin/tokens/${device.id}/revoke`,{userId:'me'});
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.locator('#username').waitFor();
 await page.waitForFunction(async()=>{const name=(await indexedDB.databases()).find(n=>n.name.startsWith('gtd-transactions:'))?.name;if(!name)return true;return new Promise(resolve=>{const r=indexedDB.open(name);r.onsuccess=()=>{const db=r.result,t=db.transaction('transactions'),q=t.objectStore('transactions').count();q.onsuccess=()=>resolve(q.result===0);t.oncomplete=()=>db.close();};});});
 // Explicit UI logout also clears the account's transaction store.
 const login=await post('/v1/login',{username:'owner',password:process.env.WEB_PASSWORD});
 const logoutContext=await browser.newContext();
 await logoutContext.addInitScript(d=>{localStorage.setItem('gtd-web-token',d.token);localStorage.setItem('gtd-web-device',d.id);},login);
 const logoutPage=await logoutContext.newPage();await logoutPage.goto(new URL('/app/',base).href);
 await logoutPage.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true');
 await logoutPage.locator('#open-settings').click();await logoutPage.locator('#logout').click();await logoutPage.locator('#confirm-logout').click();await logoutPage.locator('#username').waitFor();
 await logoutPage.waitForFunction(async()=>{const name=(await indexedDB.databases()).find(n=>n.name.startsWith('gtd-transactions:'))?.name;if(!name)return true;return new Promise(resolve=>{const r=indexedDB.open(name);r.onsuccess=()=>{const db=r.result,t=db.transaction('transactions'),q=t.objectStore('transactions').count();q.onsuccess=()=>resolve(q.result===0);t.oncomplete=()=>db.close();};});});

 const disabled=await browser.newContext();await disabled.addInitScript(()=>{Object.defineProperty(window,'indexedDB',{get(){throw new Error('disabled');}});});
 const fallback=await disabled.newPage();await fallback.goto(new URL('/app/',base).href);await fallback.locator('#username').fill('owner');await fallback.locator('#password').fill(process.env.WEB_PASSWORD);await fallback.locator('[data-auth-form=login] button[type=submit]').click();await fallback.locator(`[data-row="${id}"]`).waitFor();assert.deepEqual(errors,[]);
 console.log('PASS web-cache-e2e: warm incremental pull, two tabs, lower head, mismatched tail, revoked/reset and UI logout cleared, IndexedDB-disabled login');
}finally{await browser.close();}
