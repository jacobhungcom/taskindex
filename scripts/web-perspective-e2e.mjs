import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Perspective e2e requires a local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-perspective-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=name=>`${unique}-${name}`;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:'light',hasTouch:true});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),screenshots=[],errors=[];
page.on('pageerror',error=>errors.push(error.message));
const row=name=>page.locator(`[data-row="${id(name)}"]`);
const navigate=async hash=>{await page.evaluate(hash=>location.hash=hash,hash);await page.waitForFunction(hash=>location.hash===hash,hash);};
const shot=async name=>{let box=null;for(let attempt=0;attempt<40&&!box;attempt++){await page.locator('.topbar').waitFor({state:'visible'});box=await page.locator('.topbar').boundingBox();if(!box)await page.waitForTimeout(50);}assert(box,`missing visible topbar for ${name}`);const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
let token;
const append=async ops=>{const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.perspective`,payload:{v:1,ops}}]})});assert(response.ok,`fixture ${response.status}: ${await response.text()}`);};
const saved=async name=>{await page.locator('#perspective-name').fill(`${unique} ${name}`);await page.getByRole('button',{name:'儲存檢視',exact:true}).click();await page.waitForFunction(()=>location.hash.startsWith('#/views/'));await page.locator('.perspective-rail').getByRole('button',{name:`${unique} ${name}`,exact:true}).waitFor();return page.evaluate(()=>location.hash);};
const choose=async name=>{await page.locator('#view-options-toggle').click();await page.getByRole('radio',{name,exact:true}).click();};
const openInfo=async()=>{if(await page.locator('#entity-info').getAttribute('aria-pressed')!=='true')await page.locator('#entity-info').click();await page.locator('.entity-inspector').waitFor();};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,name,fields={})=>({op:'create',entity,id:id(name),fields:{name:`${unique} ${name}`,...fields}});
 const task=(name,location,fields={})=>create('task',name,{location,rank:name,...fields});
 const project={kind:'project',id:id('project')};
 await append([create('folder','folder'),create('folder','subfolder',{parentId:id('folder')}),create('project','project',{folderId:id('subfolder'),kind:'parallel',rank:'A'}),create('tag','tag'),create('tag','subtag',{parentId:id('tag')}),
 task('ready',project),task('future',project,{deferAt:'2099-12-31T23:59'}),task('done',project,{status:'completed'}),task('parent',project),task('child',{kind:'task',id:id('parent')}),task('inbox',{kind:'inbox'},{flagged:true}),
 {op:'tagAdd',taskId:id('ready'),tagId:id('subtag')}]);
 await page.reload();await navigate(`#/folder/${id('folder')}`);await row('ready').waitFor();await choose('可行');
 await page.locator('#view-options-toggle').click();await page.locator('#save-perspective').click();assert(await page.locator('#perspective-name').inputValue()===`${unique} folder`,'default name missing');await shot('dialog');
 const folderHash=await saved('folder saved');await row('ready').waitFor();await row('future').waitFor({state:'detached'});assert(await page.locator('#new-task-form').count()===1,'B10 perspective creation entry missing');
 assert(await page.locator('[data-perspective-group]').count()===1,'project grouping wrong');await shot('rail-results');
 // Include containers using remaining, preserving outline and folding.
 await openInfo();assert((await page.locator('.perspective-rule-summary').innerText()).includes('含子資料夾'),'folder summary missing');await page.locator('#perspective-availability').selectOption('remaining');await row('future').waitFor();await row('child').waitFor();assert(await row('child').evaluate(el=>el.style.getPropertyValue('--task-depth'))==='1','child not indented');
 await row('parent').locator('[data-task-fold]').click();await row('child').waitFor({state:'detached'});await row('parent').locator('[data-task-fold]').click();await row('child').waitFor();
 await page.locator('#entity-name').fill(`${unique} renamed`);await page.locator('#entity-name').press('Enter');await page.locator('[data-perspective-icon="flag"]').click();await page.locator('[data-perspective-color="#A855F7"]').click();
 const rail=page.locator('.perspective-rail').getByRole('button',{name:`${unique} renamed`,exact:true});await rail.waitFor();await page.waitForFunction(name=>{const button=[...document.querySelectorAll('.perspective-rail button')].find(item=>item.getAttribute('aria-label')===name);const glyph=button?.querySelector('.perspective-glyph');return glyph&&getComputedStyle(glyph).color==='rgb(168, 85, 247)';},`${unique} renamed`);await shot('info');
 await page.locator('#perspective-availability').selectOption('available');await row('future').waitFor({state:'detached'});
 // A second device appends a completion; WebSocket must remove it without navigation.
 await append([{op:'set',entity:'task',id:id('ready'),field:'status',value:'completed'}]);await row('ready').waitFor({state:'detached'});
 await navigate(`#/tag/${id('tag')}`);await choose('全部');await page.locator('#view-options-toggle').click();await page.locator('#save-perspective').click();const tagHash=await saved('tag saved');await row('ready').waitFor();assert(await page.locator('[data-row]').count()===1,'tag descendant rules mismatch');
 await openInfo();assert((await page.locator('.perspective-rule-summary').innerText()).includes('含子標籤'),'tag summary missing');
 if(!await page.locator('#new-perspective').isVisible())await page.locator('#sidebar-more').click();await page.locator('#new-perspective').click();const allHash=await saved('all available');await row('inbox').waitFor();await row('child').waitFor();await row('done').waitFor({state:'detached'});assert(await page.locator('[data-perspective-group="inbox"]').count()===1,'inbox group missing');
 // MCP-style fixture, including nested any and every condition type in summary.
 const rules={match:'all',conditions:[{type:'availability',value:'everything'},{type:'text',value:unique},{match:'any',conditions:[{type:'tag',id:id('tag')},{type:'flagged',value:true}]}]};
 await append([create('perspective','nested',{icon:'unknown-icon',color:'#0D9488',rank:'Z',rules,display:{layout:'outline',group:'project'}})]);
 await page.locator('.perspective-rail').getByRole('button',{name:`${unique} nested`,exact:true}).click();await row('ready').waitFor();await row('inbox').waitFor();assert(await page.locator('[data-row]').count()===2,'nested any results wrong');await openInfo();assert((await page.locator('.perspective-rule-summary').innerText()).includes(' 或 '),'any summary missing');
 const nestedHash=`#/views/${id('nested')}`;
 await row('ready').locator('.task-open').click();await page.waitForFunction(hash=>location.hash===hash,`${nestedHash}/task/${id('ready')}`);await page.reload();await row('ready').waitFor();assert(await page.locator('#detail-name').inputValue()===`${unique} ready`,'deep link task missing');assert(await page.locator('.list-heading h1').innerText()===`${unique} nested`,'deep link lost perspective');
 await navigate(nestedHash);await page.locator(`.perspective-nav [data-view="perspective:${id('nested')}"]`).click({button:'right'});await page.getByRole('menuitem',{name:'資訊',exact:true}).click();await page.getByRole('region',{name:'檢視資訊',exact:true}).waitFor();
 await page.locator(`[data-delete-perspective="${id('nested')}"]`).click();await page.locator(`.perspective-nav [data-view="perspective:${id('nested')}"]`).waitFor({state:'detached'});await page.locator('#toast-undo').click();await page.locator(`.perspective-nav [data-view="perspective:${id('nested')}"]`).waitFor();
 await navigate(nestedHash);await page.locator(`.perspective-nav [data-view="perspective:${id('nested')}"]`).click({button:'right'});await page.getByRole('menuitem',{name:'刪除檢視',exact:true}).click();await page.locator('#toast-undo').click();
 // Summary translates every legal condition, preserving nested grouping.
 const summaryRules={match:'all',conditions:[{type:'availability',value:'everything'},{match:'any',conditions:[{type:'inbox'},{type:'project',id:id('project')},{type:'folder',id:id('folder')},{type:'tag',id:id('tag')},{type:'tagKind',value:'general'},{type:'tagKind',value:'person'},{type:'tagKind',value:'place'},{type:'untagged'},{type:'flagged',value:false},{type:'due',withinDays:7},{type:'text',value:'text <safe>'}]}]};
 await append([{op:'set',entity:'perspective',id:id('nested'),field:'rules',value:summaryRules}]);await navigate(nestedHash);await openInfo();await page.waitForFunction(()=>document.querySelector('.perspective-rule-summary')?.textContent.includes('文字包含'));
 await switchLanguage();await page.getByRole('region',{name:'View Info',exact:true}).waitFor();const english=await page.locator('.perspective-rule-summary').innerText();for(const value of ['Inbox','Project','including subfolders','including subtags','General','Person','Place','Untagged','Unflagged','7 days','Text contains',' or '])assert(english.includes(value),`missing English summary: ${value}`);
 await shot('english');await switchLanguage();
 await page.locator('#close-entity-alt').click();await setViewport(page,{width:390,height:844});await page.locator('#open-menu').click();
 // Exercise a browser touch long press, including a pull notification while the finger is down.
 const mobileRail=page.locator(`[data-view="perspective:${id('nested')}"]`);await mobileRail.scrollIntoViewIfNeeded();const touch=await context.newCDPSession(page),box=await mobileRail.boundingBox();assert(box,'long press target missing');await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});await append([{op:'set',entity:'perspective',id:id('nested'),field:'color',value:'#2563EB'}]);await page.getByRole('menuitem',{name:'資訊',exact:true}).waitFor();await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.getByRole('menuitem',{name:'資訊',exact:true}).click();await page.getByRole('region',{name:'檢視資訊',exact:true}).waitFor();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile overflow');await shot('mobile-info');
 await page.locator('#close-entity').click();await page.locator('#open-menu').click();await shot('mobile-rail');await page.locator('#close-menu').click();await shot('mobile-results');
 // Persisted fields and saved scopes survive reload.
 await setViewport(page,{width:1440,height:1000});await navigate(folderHash);await page.reload();await row('child').waitFor();await page.locator('.perspective-rail').getByRole('button',{name:`${unique} renamed`,exact:true}).waitFor();
 assert(errors.length===0,`browser errors: ${errors.join('; ')}`);
 console.log(`PASS web-perspective-e2e: saved folder/tag scopes, new perspective, appearance, availability, outline/folding, nested rules, WebSocket completion, grouping, deep links, context/long-press menus, delete/undo, bilingual summaries, persistence, mobile\nSCREENSHOTS\n${screenshots.join('\n')}`);
}catch(error){const path=join(tmpdir(),`${unique}-failure.png`);await page.screenshot({path,fullPage:true}).catch(()=>{});console.error('FAILURE SCREENSHOT',path);throw error;}finally{await browser.close();}

// Language moved to Settings; return to the same view/task for the original assertions.
async function switchLanguage(){
 const previousHash=await page.evaluate(()=>location.hash),infoOpen=await page.locator('#entity-info').getAttribute('aria-pressed')==='true';
 await page.evaluate(()=>location.hash='#/settings');
 await page.locator('#language-switch').click();
 if(previousHash!=='#/settings'){
  await page.evaluate(hash=>location.hash=hash,previousHash);
  await page.locator('.settings-page').waitFor({state:'detached'});if(infoOpen)await openInfo();
 }
}
