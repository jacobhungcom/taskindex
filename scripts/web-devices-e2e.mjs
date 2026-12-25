import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
const base=process.env.BASE_URL??'http://127.0.0.1:8787';
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Local e2e only');
const password=process.env.WEB_PASSWORD;assert(password);
let webhookStatus=200;const notices=[];const webhook=createServer((req,res)=>{let body='';req.on('data',c=>body+=c);req.on('end',()=>{notices.push({headers:req.headers,raw:body,payload:JSON.parse(body)});res.statusCode=webhookStatus;res.end('ok');});});
await new Promise(resolve=>webhook.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({headless:true}),shots=[],prefix=join(tmpdir(),`gtd-devices-${Date.now()}`);
const context=await browser.newContext({viewport:{width:1280,height:1000}});
await context.addInitScript(()=>{localStorage.setItem('gtd-lang','zh-TW');if(window.PublicKeyCredential)PublicKeyCredential.isConditionalMediationAvailable=async()=>false;});
const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
const shot=async name=>{const target={devices:'#device-settings',pair:'#pair-panel',ai:'#ai-settings',history:'#security-events',english:'#device-settings',mobile:'#device-settings'}[name];if(target){await page.waitForFunction(()=>document.body.dataset.syncing!=='true');await page.locator(target).evaluate(el=>el.scrollIntoView({block:'start'}));await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));}const path=`${prefix}-${name}.png`;await page.screenshot({path,fullPage:true});shots.push(path);};
const api=async(path,body,token)=>{const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,body:await response.json()};};
const current=()=>page.evaluate(()=>localStorage.getItem('gtd-web-token'));
const settings=async()=>{await page.evaluate(()=>location.hash='#/settings/devices');await page.locator('#device-settings').waitFor();await page.waitForFunction(()=>document.body.dataset.syncing!=='true');};
const clientFor=async token=>{const c=new Client({name:'devices-e2e',version:'1'});await c.connect(new StreamableHTTPClientTransport(new URL(base+'/mcp'),{requestInit:{headers:{Authorization:`Bearer ${token}`}}}));return c;};
try{
 await page.goto(base+'/app/');await page.locator('#username').fill('owner');await page.locator('#password').fill(password);await page.locator('[data-auth-form=login] button[type=submit]').click();await page.locator('.topbar').waitFor();await settings();
 const token=await current(),other=await api('/v1/login',{username:'owner',password});assert.equal(other.status,201);
 const otherContext=await browser.newContext();await otherContext.addInitScript(body=>{localStorage.setItem('gtd-web-token',body.token);localStorage.setItem('gtd-web-device',body.id);localStorage.setItem('gtd-lang','zh-TW');},other.body);const otherPage=await otherContext.newPage();await otherPage.goto(base+'/app/');await otherPage.locator('.topbar').waitFor();
 await page.reload();await settings();await page.locator('#device-settings').getByText('目前這台',{exact:true}).waitFor();
 const otherRow=page.locator(`[data-device-id="${other.body.id}"]`);await otherRow.locator('[name=device-name]').fill('Windows test');await otherRow.locator('button[type=submit]').click();await otherRow.locator('strong').filter({hasText:'Windows test'}).waitFor();await shot('devices');
 page.on('dialog',dialog=>dialog.accept());await otherRow.locator('[data-auth-action=device-revoke]').click();await otherRow.waitFor({state:'detached'});assert.equal((await api('/v1/tx',undefined,other.body.token)).status,401);await otherPage.reload();await otherPage.locator('#username').waitFor();
 const extra=await api('/v1/login',{username:'owner',password});assert.equal(extra.status,201);await Promise.all([page.waitForResponse(r=>r.url().endsWith('/v1/account/devices/logout-others')),page.locator('[data-auth-action=devices-logout]').click()]);await page.reload();await settings();assert.equal((await api('/v1/tx',undefined,extra.body.token)).status,401);
 const notify=await fetch(base+'/v1/notifications',{method:'PUT',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({url:`http://127.0.0.1:${webhook.address().port}/notify`,key:'local-security-test-key',enabled:true,quiet:{enabled:false,start:'23:00',end:'07:00'}})});assert.equal(notify.status,200);
 await page.locator('[data-auth-action=pair-create]').click();await page.locator('#pair-display').waitFor();const code=await page.locator('#pair-display').textContent();assert.match(code,/^[A-Z0-9]{6}$/);await shot('pair');
 const pairContext=await browser.newContext();await pairContext.addInitScript(()=>{localStorage.setItem('gtd-lang','zh-TW');});const pairPage=await pairContext.newPage();await pairPage.goto(base+'/app/#/pair/'+code);await pairPage.locator('#pair-name').fill('Paired Windows');await pairPage.locator('[data-auth-form=pair] button[type=submit]').click();await pairPage.locator('.topbar').waitFor();assert.equal((await api('/v1/pair',{code,name:'reuse'})).status,401);
 // An expired code is replaced while the panel stays open, and the fresh one pairs.
 await page.evaluate(()=>{document.querySelector('#pair-countdown').dataset.expires=String(Date.now()-1000);});
 await page.waitForFunction(old=>{const el=document.querySelector('#pair-display');return el&&el.textContent!==old;},code);
 const renewed=await page.locator('#pair-display').textContent();assert.match(renewed,/^[A-Z0-9]{6}$/);assert.notEqual(renewed,code);
 assert.match(await page.locator('#pair-panel img').getAttribute('src'),/^data:/);
 assert.equal((await api('/v1/pair',{code:renewed,name:'Renewed code'})).status,201);
 await page.reload();await settings();await page.locator('#device-settings strong').filter({hasText:'Paired Windows'}).waitFor();await page.locator('#security-events strong').filter({hasText:'新裝置'}).first().waitFor();
 await assertEventually(()=>notices.some(n=>n.payload.type==='security'));const security=notices.filter(n=>n.payload.type==='security');assert(security.every(n=>typeof n.payload.text==='string'&&!JSON.stringify(n.payload).includes(token)&&!JSON.stringify(n.payload).includes(password)));assert(security.every(n=>n.headers['x-gtd-signature']==='sha256='+createHmac('sha256','local-security-test-key').update(n.raw).digest('hex')));
 const makeAi=async(name,scope)=>{await page.locator('#ai-name').fill(name);await page.locator('#ai-scope').selectOption(scope);await page.locator('[data-auth-form=ai-create] button[type=submit]').click();await page.locator('#ai-secret code').waitFor();const secret=await page.locator('#ai-secret code').textContent();await page.locator('[data-auth-action=close-ai]').click();await page.locator('#ai-secret').waitFor({state:'detached'});return secret;};
 const full=await makeAi('Full bot','full'),client=await clientFor(full);assert(!(await client.callTool({name:'list_tasks',arguments:{}})).isError);await client.close();
 const readonly=await makeAi('Read bot','readonly'),reader=await clientFor(readonly);assert(!(await reader.callTool({name:'list_tasks',arguments:{}})).isError);const blocked=await reader.callTool({name:'create_task',arguments:{name:'must not exist'}});assert.equal(blocked.isError,true);assert(JSON.stringify(blocked).includes('此 AI token 是唯讀'));await reader.close();await shot('ai');
 // Leaving settings through the app (navigate(), no second hashchange render) must still forget the one-time secret.
 await page.locator('#ai-name').fill('Left open bot');await page.locator('[data-auth-form=ai-create] button[type=submit]').click();await page.locator('#ai-secret code').waitFor();await page.locator('.sidebar [data-view="inbox"]').first().click();await page.locator('#new-task').waitFor();await settings();assert.equal(await page.locator('#ai-secret').count(),0,'one-time AI token still shown after leaving settings');
 const readerRow=page.locator('#ai-settings li').filter({hasText:'Read bot'});await readerRow.locator('[data-auth-action=device-revoke]').click();await readerRow.waitFor({state:'detached'});assert.equal((await fetch(base+'/mcp',{method:'POST',headers:{Authorization:`Bearer ${readonly}`}})).status,401);
 // Exercise password-change audit without changing the local credential for the second e2e run.
 assert.equal((await api('/v1/account/password',{oldPassword:password,newPassword:password,confirmPassword:password},token)).status,200);
 await page.reload();await settings();await page.locator('#security-events strong').filter({hasText:'密碼變更'}).first().waitFor();await shot('history');
 await page.evaluate(()=>location.hash='#/settings');await page.locator('#language-switch').click();await page.evaluate(()=>location.hash='#/settings/devices');await page.locator('#device-settings h2').filter({hasText:'Devices'}).waitFor();await shot('english');await setViewport(page,{width:390,height:844});await shot('mobile');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
 webhookStatus=500;assert.equal((await api('/v1/login',{username:'owner',password})).status,201);
 await pairContext.close();await otherContext.close();console.log('PASS web-devices-e2e\nSCREENSHOTS\n'+shots.join('\n'));
}catch(error){await shot('failure').catch(()=>{});console.error('DEVICES FAILURE',shots.at(-1));throw error;}finally{await browser.close();await new Promise(resolve=>webhook.close(resolve));}
async function assertEventually(check){for(let i=0;i<80;i++){if(check())return;await new Promise(r=>setTimeout(r,100));}assert(check());}
