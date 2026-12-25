import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Link e2e requires a local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-link-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=name=>`${unique}-${name}`,origin=new URL(base).origin;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000},hasTouch:true,permissions:['clipboard-read','clipboard-write']});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),screenshots=[],errors=[];page.on('pageerror',error=>errors.push(error.message));
const row=name=>page.locator(`[data-row="${id(name)}"]`);
const url=(entity,name)=>`${origin}/app/#/${entity}/${id(name)}`;
const taskUrl=name=>name==='inbox'?url('task',name):`${url('project','project')}/task/${id(name)}`;
const goto=async hash=>{await page.evaluate(hash=>location.hash=hash,hash);await page.waitForFunction(hash=>location.hash===hash,hash);};
const clipboard=async expected=>{await page.waitForFunction(async expected=>await navigator.clipboard.readText()===expected,expected);};
const shot=async name=>{let box=null;for(let attempt=0;attempt<40&&!box;attempt++){await page.locator('.topbar').waitFor({state:'visible'});box=await page.locator('.topbar').boundingBox();if(!box)await page.waitForTimeout(50);}assert(box,'screenshot has no topbar');const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,name,fields={})=>({op:'create',entity,id:id(name),fields:{name:`${unique} ${name}`,...fields}});
 const append=async ops=>{const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.link`,payload:{v:1,ops}}]})});assert(response.ok,`fixture ${response.status}: ${await response.text()}`);};
 await append([create('folder','folder'),create('project','project',{folderId:id('folder'),kind:'parallel'}),create('tag','tag'),create('perspective','perspective',{icon:'flag',color:'#2563EB',rules:{match:'all',conditions:[{type:'text',value:unique}]},display:{group:'project',layout:'outline'}}),
 create('task','parent',{location:{kind:'project',id:id('project')}}),create('task','child',{location:{kind:'task',id:id('parent')}}),create('task','inbox',{location:{kind:'inbox'}})]);
 await page.reload();await goto(`#/project/${id('project')}/task/${id('child')}`);await page.locator('#copy-task-link').click();await clipboard(taskUrl('child'));await page.getByRole('status').getByText('已複製連結',{exact:true}).waitFor();await shot('inspector');
 // Task links always reflect ownership, even if copied from a perspective or tag view.
 await goto(`#/views/${id('perspective')}`);await row('child').click({button:'right'});await page.getByRole('menuitem',{name:'複製連結',exact:true}).click();await clipboard(taskUrl('child'));
 await goto(`#/inbox/task/${id('inbox')}`);await page.locator('#copy-task-link').click();await clipboard(taskUrl('inbox'));
 // Every sidebar ellipsis menu, and the perspective rail context menu.
 for(const entity of ['project','folder','tag','perspective']){
  if(entity==='tag')await page.locator('[data-library="tags"]').click();else if(entity!=='perspective')await page.locator('[data-library="projects"]').click();
  if(entity==='project'){const toggle=page.locator(`[data-fold="${id('folder')}"]`);if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();}
  const target=page.locator(`[data-view="${entity}:${id(entity)}"]`);
  if(entity==='perspective')await target.click({button:'right'});else await page.locator(`[data-sidebar-more="${entity}:${id(entity)}"]`).click();
  await page.getByRole('menuitem',{name:'複製連結',exact:true}).click();await clipboard(url(entity,entity));
 }
 // Command palette uses the selected task, otherwise the current view.
 await goto(`#/project/${id('project')}/task/${id('child')}`);await page.keyboard.press('Meta+k');await page.locator('#palette-search').fill('複製目前項目的連結');await page.locator('[data-command="copyLink"]').click();await clipboard(taskUrl('child'));
 await goto(`#/folder/${id('folder')}`);await page.keyboard.press('Meta+k');await page.locator('#palette-search').fill('複製目前項目的連結');await page.locator('[data-command="copyLink"]').click();await clipboard(url('folder','folder'));
 // Open links in fresh tabs, even with the inspector preference hidden.
 await page.evaluate(()=>localStorage.setItem('gtd-inspector-hidden','true'));
 for(const name of ['child','inbox']){
  const tab=await context.newPage();await tab.goto(taskUrl(name));await tab.locator('#detail-name').waitFor();assert(await tab.locator('#detail-name').inputValue()===`${unique} ${name}`,'new tab selected wrong task');assert(await tab.locator(`[data-row="${id(name)}"]`).count()===1,'new tab list mismatch');await tab.close();
 }
 const legacy=await context.newPage();await legacy.goto(url('task','child'));await legacy.waitForURL(taskUrl('child'));await legacy.locator('#detail-name').waitFor();assert(await legacy.locator('#detail-name').inputValue()===`${unique} child`,'short link task missing');assert(await legacy.locator('.list-heading h1').innerText()===`${unique} project`,'short link project missing');await legacy.close();
 for(const entity of ['project','folder','tag','perspective']){const tab=await context.newPage();await tab.goto(url(entity,entity));await tab.locator('.list-heading h1').waitFor();await tab.waitForFunction(name=>document.querySelector('.list-heading h1')?.textContent===name,`${unique} ${entity}`);await tab.close();}
 // Clipboard denial and missing API both expose a selected, readonly textbox.
 await goto(`#/project/${id('project')}/task/${id('child')}`);await page.locator('#copy-task-link').waitFor();
 for(const mode of ['denied','missing']){
  await page.evaluate(mode=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:mode==='missing'?undefined:{writeText:async()=>{throw new DOMException('Denied','NotAllowedError');}}}),mode);
  await page.locator('#copy-task-link').click();await page.getByRole('dialog',{name:'複製連結',exact:true}).waitFor();assert(await page.locator('#manual-link').inputValue()===taskUrl('child'),'fallback URL wrong');assert(await page.locator('#manual-link').evaluate(el=>el.readOnly&&el.selectionStart===0&&el.selectionEnd===el.value.length),'fallback not selected');await shot(`fallback-${mode}`);await page.locator('#close-manual-link').click();
 }
 await page.reload();await page.locator('#copy-task-link').waitFor();await switchLanguage();await page.getByRole('button',{name:'Copy Link',exact:true}).click();await clipboard(taskUrl('child'));await page.getByRole('status').getByText('Link copied',{exact:true}).waitFor();await page.keyboard.press('Meta+k');await page.locator('#palette-search').fill('Copy Link to Current Item');await page.locator('[data-command="copyLink"]').waitFor();await shot('english');await page.keyboard.press('Escape');await switchLanguage();
 // A real touch long press freezes redraw and does not flag, move, delete, or open the row.
 await goto(`#/project/${id('project')}`);await setViewport(page,{width:390,height:844});await row('child').waitFor();const touch=await context.newCDPSession(page);let box=null;for(let i=0;i<20&&!box;i++){box=await row('child').boundingBox();if(!box)await page.waitForTimeout(100);}assert(box,'touch row missing');
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width*.6,y:box.y+box.height/2}]});
 await append([{op:'set',entity:'task',id:id('child'),field:'note',value:'remote update during hold'}]);await page.getByRole('menu',{name:'任務動作',exact:true}).waitFor();await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await shot('mobile-menu');await page.getByRole('menuitem',{name:'複製連結',exact:true}).click();await clipboard(taskUrl('child'));
 assert(await page.evaluate(()=>!location.hash.includes('/task/')),'long press opened task');assert(await row('child').locator('[data-row-flag]').getAttribute('aria-pressed')==='false','long press flagged task');assert(await row('child').evaluate(el=>!el.classList.contains('is-swiping')),'long press triggered swipe');assert(await row('child').evaluate(el=>el.style.getPropertyValue('--task-depth'))==='1','long press moved task');
 // Normal swipes still reach the existing recognizer after the hold timer is canceled by movement.
 let swipeBox=null;for(let i=0;i<20&&!swipeBox;i++){swipeBox=await row('child').boundingBox();if(!swipeBox)await page.waitForTimeout(100);}assert(swipeBox,'swipe row missing');const x=swipeBox.x+swipeBox.width*.15,y=swipeBox.y+swipeBox.height/2;
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(const fraction of [.15,.3,.5,.7])await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+swipeBox.width*fraction,y}]});await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForFunction(id=>document.querySelector(`[data-row="${id}"] .task-check`)?.classList.contains('done'),id('child'));
 assert(await row('child').locator('[data-row-flag]').getAttribute('aria-pressed')==='false','normal swipe changed flag');
 assert(errors.length===0,`browser errors: ${errors.join('; ')}`);console.log(`PASS web-link-e2e: nested/inbox task URLs, all sidebar entities, palette, new tabs, legacy task routing, hidden inspector, clipboard denial/missing fallback, English, mobile long press with remote update, normal swipe completion without flag change\nSCREENSHOTS\n${screenshots.join('\n')}`);
}catch(error){const path=join(tmpdir(),`${unique}-failure.png`);await page.screenshot({path,fullPage:true}).catch(()=>{});console.error('FAILURE SCREENSHOT',path);throw error;}finally{await browser.close();}

// Language moved to Settings; return to the same view/task for the original assertions.
async function switchLanguage(){
 const previousHash=await page.evaluate(()=>location.hash),infoOpen=await page.locator('#entity-info[aria-pressed="true"]').count()>0;
 await page.evaluate(()=>location.hash='#/settings');
 await page.locator('#language-switch').click();
 if(previousHash!=='#/settings'){
  await page.evaluate(hash=>location.hash=hash,previousHash);
  await page.locator('.settings-page').waitFor({state:'detached'});if(infoOpen)await page.locator('#entity-info').click();
 }
}
