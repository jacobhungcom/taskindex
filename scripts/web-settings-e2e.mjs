import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
const shotDir=join(tmpdir(),'gtd-settings-shots');await mkdir(shotDir,{recursive:true});
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw Error('Settings e2e requires a local server');
if(!password)throw Error('Set WEB_PASSWORD from .dev.vars');
const unique=`settings-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=name=>`${unique}-${name}`,assert=(value,message)=>{if(!value)throw Error(message);};
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1280,height:1000},colorScheme:'light'});
await context.addInitScript(()=>{if(!localStorage.getItem('gtd-lang'))localStorage.setItem('gtd-lang','zh-TW');});
context.setDefaultTimeout(30000);const page=await context.newPage(),files=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
const stable=async()=>{
 await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
};
const goto=async hash=>{await page.evaluate(hash=>location.hash=hash,hash);await page.waitForFunction(hash=>location.hash===hash,hash);await stable();};
const settings=async()=>{await goto('#/settings');await page.locator('.settings-page').waitFor();};
const shot=async name=>{if(await page.locator('#toast-close').isVisible())await page.locator('#toast-close').click();const path=join(shotDir,`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});files.push(path);};
try{
 await page.goto(`${base}/app/#/settings`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.settings-page').waitFor();await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);assert(!await page.locator('.sidebar-bottom .sync-line').count(),'healthy sync shows a sidebar line');assert((await page.locator('.settings-sync .sync-line').innerText()).includes('沒有待送'),'settings home sync line');
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token')),baseline=Number(await page.locator('.settings-conflict-count').textContent());
 await page.waitForFunction(()=>document.querySelector('[data-view="settings/account"]')?.textContent.includes('Passkey'));
 assert(await page.locator('.settings-section').count()===6,'home sections');assert(!await page.locator('#account-username,#device-settings,#ical-add-form,#notification-form').count(),'advanced forms exposed on home');
 for(const [sub,selector] of [['account','#account-username'],['devices','#security-events'],['calendars','#ical-add-form'],['notifications','#notification-form']]){
  await page.locator(`[data-view="settings/${sub}"]`).click();await page.locator(selector).waitFor();await page.reload();await page.locator(selector).waitFor();assert(new URL(page.url()).hash===`#/settings/${sub}`,'subpage reload');await shot(`1280-${sub}`);
  await page.locator('.breadcrumb [data-view="settings"]').click();await page.locator('.settings-home').waitFor();
  await page.locator(`[data-view="settings/${sub}"]`).click();await page.locator(selector).waitFor();await page.goBack();await page.locator('.settings-home').waitFor();
 }
 // Keep password drafts through asynchronous account refresh and redraw.
 await goto('#/settings/account');await page.locator('details summary').filter({hasText:'修改密碼'}).click();await page.locator('#new-password').fill('local-draft-12345');await page.locator('#confirm-password').fill('local-draft-12345');await setViewport(page,{width:1279,height:1000});await page.waitForTimeout(100);assert(await page.locator('#new-password').inputValue()==='local-draft-12345','password draft lost');await setViewport(page,{width:1280,height:1000});await settings();
 assert(!await page.locator('.detail').count(),'settings should not waste space on empty inspector');assert(!await page.locator('#new-task-form').count(),'settings exposes task form');
 assert(!await page.locator('.perspective-rail [data-view="settings"]').count(),'settings added to rail');assert(!await page.locator('.sidebar #logout,.sidebar #language-switch,.sidebar [data-view="completed"],.sidebar [data-view="deleted"]').count(),'infrequent controls remain in sidebar');
 await shot('1280-settings');await goto('#/inbox');await page.locator('#open-settings').waitFor();
 if(baseline===0){assert(!await page.locator('.sidebar-more').count(),'Other appears without conflict');assert(!await page.locator('.sidebar [data-view="conflicts"]').count(),'conflicts appear at zero');await shot('1280-sidebar-no-conflicts');}
 // On the suite's second run the first run's append-only conflict history remains; preserve it.
 await page.locator('#open-settings').click();await page.locator('.settings-page').waitFor();
 for(const view of ['completed','deleted','conflicts']){
  await page.locator(`.settings-page [data-view="${view}"]`).click();await page.locator('.breadcrumb [data-view="settings"]').waitFor();assert(!await page.locator('.sidebar .active').count(),'data view highlights sidebar');
  await page.locator('.breadcrumb [data-view="settings"]').click();await page.locator('.settings-page').waitFor();
  await goto(`#/${view}`);await page.locator('.breadcrumb [data-view="settings"]').waitFor();await settings();
 }
 await page.reload();await page.locator('.settings-page').waitFor();assert(await page.evaluate(()=>location.hash)==='#/settings','settings reload route');
 await page.locator('#settings-help').click();await page.getByRole('dialog',{name:'快捷鍵說明',exact:true}).waitFor();await page.keyboard.press('Escape');
 assert((await page.locator('.settings-row:has(#language-switch)').innerText()).includes('繁體中文')&&await page.locator('#language-switch').innerText()==='切換為英文','[language] row names the current language');
 await page.locator('#language-switch').click();await page.getByRole('heading',{name:'Settings',exact:true}).waitFor();assert((await page.locator('.settings-row:has(#language-switch)').innerText()).includes('English')&&await page.locator('#language-switch').innerText()==='Switch to Chinese','[language] English row');for(const heading of ['Data','General','Advanced'])await page.getByRole('heading',{name:heading,exact:true}).waitFor();
 await page.locator('#settings-help').click();await page.getByRole('dialog',{name:'Keyboard Shortcuts',exact:true}).waitFor();await page.keyboard.press('Escape');await page.reload();await page.getByRole('heading',{name:'Settings',exact:true}).waitFor();await page.locator('#language-switch').click();await page.getByRole('heading',{name:'設定',exact:true}).waitFor();
 await page.locator('#refresh').click();await page.locator('.settings-page').waitFor();await page.locator('#logout').click();await page.locator('#cancel-logout').click();assert(await page.evaluate(()=>localStorage.getItem('gtd-web-token'))===token,'cancel revoked token');
 // Command palette adds Settings while preserving all three data destinations.
 await goto('#/inbox');await page.keyboard.press('ControlOrMeta+k');await page.locator('#palette-search').fill('設定');await page.locator('[data-command="view:settings"]').click();await page.locator('.settings-page').waitFor();
 for(const view of ['completed','deleted','conflicts']){await page.keyboard.press('ControlOrMeta+k');await page.locator('#palette-search').fill('');await page.locator(`[data-command="view:${view}"]`).waitFor();await page.keyboard.press('Escape');}
 // Shortcut New from Settings falls back to Inbox and still creates a normal undated task.
 await page.evaluate(()=>document.activeElement?.blur());await page.keyboard.press('n');await page.waitForFunction(()=>location.hash==='#/inbox'&&document.activeElement?.id==='new-task');await page.locator('#new-task').fill(`${unique} desktop-new`);await page.locator('#new-task').press('Enter');await page.locator('.task-row').filter({hasText:`${unique} desktop-new`}).waitFor();await page.evaluate(()=>document.activeElement?.blur());
 // Real same-parent concurrent writes produce a conflict and a live count update.
 const stamp=Date.now(),root=crypto.randomUUID(),left=crypto.randomUUID(),right=crypto.randomUUID();
 const append=async(tx,parents,hlc,ops)=>{const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:tx,parents,hlc,payload:{v:1,ops}}]})});assert(response.ok,`fixture ${response.status}: ${await response.text()}`);};
 await append(root,[],`${stamp}.0000.settings`,[{op:'create',entity:'task',id:id('conflict'),fields:{name:`${unique} conflict`,location:{kind:'inbox'}}}]);
 await append(left,[root],`${stamp+1}.0000.settings`,[{op:'set',entity:'task',id:id('conflict'),field:'note',value:`${unique} left`}]);
 await append(right,[root],`${stamp+2}.0000.settings`,[{op:'set',entity:'task',id:id('conflict'),field:'note',value:`${unique} right`}]);
 await page.waitForFunction(n=>Number(document.querySelector('.sidebar .conflict-link small')?.textContent)===n,baseline+1);await shot('1280-sidebar-conflicts');
 await page.locator('.sidebar .conflict-link').click();await page.getByText(`${unique} left`,{exact:false}).waitFor();await page.locator('.breadcrumb [data-view="settings"]').click();assert(Number(await page.locator('.settings-conflict-count').textContent())===baseline+1,'settings/sidebar conflict counts differ');
 await setViewport(page,{width:390,height:844});await page.locator('.mobile-bar').waitFor();assert(await page.locator('[data-mobile-tab="more"]').getAttribute('aria-current')==='page','settings should highlight More tab');
 await goto('#/inbox');await page.locator('[data-mobile-tab="more"]').click();await page.locator('.mobile-sheet').waitFor();for(const selector of ['[data-mobile-destination="completed"]','[data-mobile-destination="deleted"]','[data-mobile-destination="conflicts"]','#mobile-language','#mobile-logout'])assert(!await page.locator(`.mobile-sheet ${selector}`).count(),`old More entry remains: ${selector}`);
 assert(await page.locator('.mobile-sheet [data-undo-redo]').count()===2,'history actions removed');await page.locator('[data-mobile-destination="settings"]').click();await page.locator('.settings-page').waitFor();await stable();
 for(const [sub,selector] of [['account','#account-username'],['devices','#device-settings'],['calendars','#ical-add-form'],['notifications','#notification-form']]){await page.locator(`[data-view="settings/${sub}"]`).click();await page.locator(selector).waitFor();assert(await page.locator('[data-mobile-tab="more"]').getAttribute('aria-current')==='page','subpage mobile tab');await page.locator('.breadcrumb [data-view="settings"]').click();await page.locator('.settings-home').waitFor();}
 console.log('CHECK mobile logout clearance');assert(await page.locator('.content').evaluate(el=>el.scrollHeight<=el.clientHeight+1),'home requires mobile scroll');await page.locator('#logout').scrollIntoViewIfNeeded();await page.waitForFunction(()=>{const logout=document.querySelector('#logout')?.getBoundingClientRect(),bar=document.querySelector('.mobile-bar')?.getBoundingClientRect();return logout&&bar&&logout.top>=48&&logout.bottom<=bar.top;});
 await page.locator('.content').evaluate(el=>el.scrollTop=el.scrollHeight);await page.waitForFunction(()=>{const logout=document.querySelector('#logout')?.getBoundingClientRect(),bar=document.querySelector('.mobile-bar')?.getBoundingClientRect();return logout&&bar&&logout.bottom<=bar.top;});const logout=await page.locator('#logout').boundingBox(),bar=await page.locator('.mobile-bar').boundingBox();assert(logout&&bar&&logout.y+logout.height<=bar.y,'logout covered by mobile bar');await page.locator('.content').evaluate(el=>el.scrollTop=0);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile overflow');await shot('390-settings');
 await page.locator('#language-switch').click();await page.getByRole('heading',{name:'Settings',exact:true}).waitFor();await page.locator('#language-switch').click();
 for(const action of ['new']){await settings();await page.locator(`[data-mobile-action="${action}"]`).click();await page.waitForFunction(()=>location.hash==='#/inbox'&&document.activeElement?.id==='new-task');await page.locator('#new-task').fill(`${unique} mobile-${action}`);await page.locator('#new-task').press('Enter');await page.locator('.task-row').filter({hasText:`${unique} mobile-${action}`}).waitFor();await page.evaluate(()=>document.activeElement?.blur());}
 await settings();await page.locator('#logout').click();await page.locator('#cancel-logout').click();await page.locator('#logout').click();await page.locator('#confirm-logout').click();await page.getByLabel('密碼',{exact:true}).waitFor();assert(!await page.evaluate(()=>localStorage.getItem('gtd-web-token')),'confirmed logout retained token');
 assert(!errors.length,`browser errors: ${errors.join('; ')}`);console.log(`PASS web-settings-e2e: desktop/mobile/palette entry, data deep links and back, conditional live conflict counts, language/persistence, shortcuts, sync, cancel/confirm logout, Inbox creation, mobile clearance\nSCREENSHOTS\n${files.join('\n')}`);
}catch(error){console.error('FIXTURE TRANSACTIONS',await page.evaluate(async unique=>{const r=await fetch('/v1/tx?after=0&limit=500',{headers:{Authorization:'Bearer '+localStorage.getItem('gtd-web-token')}});const data=await r.json();return data.transactions?.filter(tx=>tx.payload?.ops?.some(op=>op.id?.startsWith(unique))).map(tx=>({seq:tx.seq,id:tx.id,parents:tx.parents,ops:tx.payload.ops}));},unique).catch(()=>null));console.error('DIAGNOSTICS',await page.evaluate(()=>({hash:location.hash,active:document.activeElement?.id,syncing:document.body.dataset.syncing,sync:document.querySelector('.sync-line')?.textContent,scroll:document.querySelector('.content')?.scrollTop,logout:document.querySelector('#logout')?.getBoundingClientRect().toJSON(),bar:document.querySelector('.mobile-bar')?.getBoundingClientRect().toJSON()})).catch(()=>null));const path=join(tmpdir(),`${unique}-failure.png`);await page.screenshot({path,fullPage:true}).catch(()=>{});console.error('FAILURE SCREENSHOT',path);throw error;}finally{await browser.close();}
