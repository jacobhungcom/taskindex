import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(new URL(base).hostname!=='127.0.0.1'||!password)throw Error('Notification e2e requires local server and WEB_PASSWORD');
const unique=`notify-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,key='fake-local-key-'+crypto.randomUUID(),assert=(v,m)=>{if(!v)throw Error(m);};
let fail=false;const received=[];
const server=createServer(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;received.push({body:JSON.parse(body),headers:req.headers,raw:body,status:fail?500:202});res.writeHead(fail?500:202,{'Content-Type':'text/plain'});res.end(fail?'local temporary failure':'local accepted');});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url=`http://127.0.0.1:${server.address().port}/private-${unique}`;
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1280,height:1100},colorScheme:'light'});await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),errors=[],files=[];page.on('pageerror',e=>errors.push(e.message));let token;
const api=async(path,method='GET',body)=>{const r=await fetch(base+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});assert(r.ok,`${method} ${path}: ${r.status} ${r.ok?'':await r.text()}`);return r;};
const waitFor=async(predicate,message,timeout=30000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(await predicate())return;await new Promise(r=>setTimeout(r,200));}throw Error('Timeout: '+message);};
let parent=null;const append=async ops=>{const id=crypto.randomUUID();await api('/v1/tx','POST',{transactions:[{id,parents:parent?[parent]:[],hlc:`${Date.now()}.0000.notify`,payload:{v:1,ops}}]});parent=id;};
const floating=ms=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(ms)).replace(' ','T');
const dueMessages=()=>received.filter(r=>r.body.type==='due');
const screenshot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});files.push(path);};
try{
 await setViewport(page,{width:390,height:260});await page.goto(base+'/app/#/settings/notifications');await page.getByLabel('密碼',{exact:true}).waitFor();
 assert(await page.evaluate(()=>getComputedStyle(document.documentElement).overflowY!=='hidden'&&getComputedStyle(document.body).overflowY!=='hidden'),'login page scroll locked');
 await page.getByRole('button',{name:'登入',exact:true}).scrollIntoViewIfNeeded();const loginBox=await page.getByRole('button',{name:'登入',exact:true}).boundingBox();assert(loginBox&&loginBox.y>=0&&loginBox.y+loginBox.height<=260,'login button unreachable on short mobile screen');await screenshot('390-short-login');
 await setViewport(page,{width:1280,height:1100});await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('#notification-form fieldset:not([disabled])').waitFor();token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 await page.locator('#notify-url').fill(url);await page.locator('#notify-key').fill(key);await page.locator('#notify-header').fill('X-Sender-Key');await page.locator('#notify-prefix').fill('Token ');await page.locator('#notify-enabled').check();await page.locator('#notify-quiet').uncheck();
 // A full rerender must preserve both unfocused drafts and the focused secret.
 await page.evaluate(()=>location.hash='#/settings');await page.locator('#language-switch').click();await page.evaluate(()=>location.hash='#/settings/notifications');assert(await page.locator('#notify-url').inputValue()===url,'URL draft lost');assert(await page.locator('#notify-key').inputValue()===key,'key draft lost');await page.evaluate(()=>location.hash='#/settings');await page.locator('#language-switch').click();await page.evaluate(()=>location.hash='#/settings/notifications');
 assert(await page.locator('#notify-key').getAttribute('type')==='password','key unmasked');assert(await page.locator('#notify-key').getAttribute('autocomplete')==='off','key autocomplete');
 await page.locator('#notification-form button[type=submit]').click();await page.waitForFunction(()=>document.querySelector('#notification-configured')?.textContent==='已設定'&&!document.querySelector('#notify-url')?.value&&!document.querySelector('#notify-key')?.value);
 const settings=await (await api('/v1/notifications')).text();assert(!settings.includes(url)&&!settings.includes(key),'GET leaked credentials');assert(!(await page.content()).includes(url)&&!(await page.content()).includes(key),'HTML leaked credentials');
 await page.locator('#notification-test').click();await page.waitForFunction(()=>document.querySelector('#notification-result')?.textContent.includes('202'));assert(received[0].body.type==='test','test payload');assert((await page.locator('#notification-result').innerText()).includes('local accepted'),'test response missing');
 await page.locator('#settings-notifications').evaluate(el=>el.scrollIntoView({block:'start'}));await screenshot('1280-settings');await setViewport(page,{width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile overflow');await page.locator('#settings-notifications').evaluate(el=>el.scrollIntoView({block:'start'}));await screenshot('390-settings');await page.locator('#notification-result').evaluate(el=>el.scrollIntoView({block:'center'}));assert(await page.locator('.content').evaluate(el=>el.scrollTop>0),'mobile settings cannot scroll');assert(await page.evaluate(()=>scrollY===0),'workspace scrolled the document');await screenshot('390-result');await setViewport(page,{width:1280,height:1100});
 const at=Math.ceil(Date.now()/60000)*60000+60000,due=floating(at);
 await append([{op:'create',entity:'folder',id:unique+'-folder',fields:{name:'Alex'}},{op:'create',entity:'project',id:unique+'-project',fields:{name:'Life',folderId:unique+'-folder'}},...['a','b','done','old'].map(id=>({op:'create',entity:'task',id:unique+'-'+id,fields:{name:unique+' '+id,location:{kind:'project',id:unique+'-project'},dueAt:id==='old'?floating(Date.now()-3600000):due,...(id==='done'?{status:'completed'}:{}),...(id==='a'?{deferAt:floating(at+86400000),repeat:{series:unique+'-a',occurrence:0,rule:{freq:'weekly',interval:1},method:'fixed'}}:{})}}))]);
 console.log(`WAIT ${unique}: real DO alarm at ${due} Asia/Taipei`);
 await waitFor(()=>dueMessages().length===1,'merged due alarm',at-Date.now()+30000);
 const first=dueMessages()[0];assert(first.body.tasks.length===2,'did not merge two active tasks');assert(first.body.text.includes(unique+' a')&&first.body.text.includes(unique+' b'),'text missing task names');assert(first.body.tasks[0].projectPath==='Alex / Life','project path');assert(first.body.tasks.some(t=>t.repeating),'repeat marker');assert(first.body.tasks.every(t=>t.url.includes('/app/#/project/'+unique+'-project/task/')),'deep links');
 const payloadPath=join(tmpdir(),unique+'-payload.json');await writeFile(payloadPath,JSON.stringify(first.body,null,2));files.push(payloadPath);
 const next=Math.ceil((Date.now()+5000)/60000)*60000;
 await append([{op:'set',entity:'task',id:unique+'-a',field:'dueAt',value:floating(next)}]);
 await waitFor(()=>dueMessages().length===2,'new due period',next-Date.now()+30000);assert(dueMessages()[1].body.tasks.length===1&&dueMessages()[1].body.tasks[0].id===unique+'-a','changed due period');
 // Fresh task due in the current minute: still after activation. Local-only retry intervals are 200/400/600 ms.
 fail=true;await append([{op:'create',entity:'task',id:unique+'-retry',fields:{name:unique+' retry',location:{kind:'inbox'},dueAt:floating(Date.now())}}]);
 await waitFor(()=>dueMessages().length>=3,'first failed attempt');fail=false;
 await waitFor(()=>dueMessages().some((r,i)=>i>=3&&r.status===202),'successful retry');assert(dueMessages()[3].body.tasks[0].id===unique+'-retry','retry batch changed');
 for(const record of received){assert(record.headers['x-sender-key']==='Token '+key,'sender header/prefix mismatch');assert(record.headers['x-gtd-signature']==='sha256='+createHmac('sha256',key).update(record.raw).digest('hex'),'invalid HMAC');}
 await page.locator('#notification-delete').click();await page.waitForFunction(()=>document.querySelector('#notification-configured')?.textContent==='尚未設定');const count=received.length;
 await append([{op:'create',entity:'task',id:unique+'-disabled',fields:{name:unique+' disabled',dueAt:floating(Date.now()),location:{kind:'inbox'}}}]);await new Promise(r=>setTimeout(r,1500));assert(received.length===count,'sent after delete');assert(!(await (await api('/v1/notifications')).json()).configured,'still configured');assert(!errors.length,errors.join('; '));
 console.log(`PASS web-notify-e2e: private settings/drafts, test, alarm merge, changed due, completed/old suppression, retry, custom header/HMAC, delete\nARTIFACTS\n${files.join('\n')}\nPAYLOAD ${JSON.stringify(first.body)}`);
}catch(error){const path=join(tmpdir(),unique+'-failure.png');await page.screenshot({path,fullPage:true}).catch(()=>{});console.error('FAILURE SCREENSHOT',path);throw error;}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
