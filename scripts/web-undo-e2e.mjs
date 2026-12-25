import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Undo e2e requires a local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-undo-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1280,height:900}});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
// Redraws replace rows, so every check re-queries and polls.
const names=()=>page.locator('.task-open strong').allInnerTexts();
const until=async(check,message)=>{for(let i=0;i<50;i++){if(check(await names()))return;await page.waitForTimeout(100);}throw new Error(`${message}: ${JSON.stringify(await names())}`);};
const toast=async text=>page.locator('.toast').filter({hasText:text}).waitFor();
try{
 await page.goto(`${base}/app/`);await page.locator('#username').fill(process.env.DEFAULT_USERNAME??'owner');await page.locator('input[type=password]').fill(password);await page.locator('input[type=password]').press('Enter');await page.locator('.topbar').waitFor();
 // IME: no redraw while composing, and the committed text searches.
 await page.locator('#search').click();const cdp=await context.newCDPSession(page);
 await page.evaluate(()=>{window.__redraws=0;new MutationObserver(()=>window.__redraws++).observe(document.querySelector('#app'),{childList:true});});
 for(const text of ['ㄓ','ㄓㄨ','ㄓㄨㄥ'])await cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
 assert(await page.evaluate(()=>window.__redraws)===0,'redraw during IME composition');
 assert(await page.locator('#search').inputValue()==='ㄓㄨㄥ'&&await page.evaluate(()=>document.activeElement?.id)==='search','composition lost');
 await cdp.send('Input.insertText',{text:'中'});await page.waitForFunction(()=>document.querySelector('#search')?.value==='中'&&document.activeElement?.id==='search');
 await page.locator('#search').fill('');await page.evaluate(()=>document.activeElement?.blur());
 console.log('PASS IME composition');
 const first=`${unique} 原名`,second=`${unique} 改名`;
 await page.locator('.quick-trigger').click();await page.locator('#new-task').fill(first);await page.locator('#new-task').press('Enter');await until(n=>n.includes(first),'create missing');
 await page.evaluate(()=>document.activeElement?.blur());await page.locator('.task-open').filter({hasText:first}).click();
 await page.locator('#detail-name').fill(second);await page.evaluate(()=>document.activeElement?.blur());await until(n=>n.includes(second),'rename missing');
 await page.keyboard.press('ControlOrMeta+z');await until(n=>n.includes(first)&&!n.includes(second),'undo rename');await toast('已復原：修改名稱');
 await page.keyboard.press('ControlOrMeta+z');await until(n=>!n.includes(first),'undo create');
 await page.keyboard.press('ControlOrMeta+Shift+z');await until(n=>n.includes(first),'redo create');
 await page.keyboard.press('ControlOrMeta+Shift+z');await until(n=>n.includes(second),'redo rename');
 await page.keyboard.press('z');await until(n=>n.includes(first),'z undo');
 await page.keyboard.press('Shift+Z');await until(n=>n.includes(second),'Shift+Z redo');
 // Undo is an ordinary transaction: it survives a reload.
 await page.keyboard.press('z');await until(n=>n.includes(first),'undo before reload');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);
 await page.reload();await until(n=>n.includes(first)&&!n.includes(second),'undo not synced');
 // Phone: undo and redo live in the More sheet.
 await setViewport(page,{width:390,height:844});await page.evaluate(()=>location.hash='#/inbox');await page.locator('[data-mobile-tab="more"]').click();
 assert(await page.locator('[data-undo-redo="undo"]').isDisabled(),'history should reset after reload');
 await page.keyboard.press('Escape');
 assert(!errors.length,errors.join('\n'));
 console.log('PASS web-undo-e2e: IME, undo/redo by ⌘Z/⇧⌘Z and z/⇧Z, create and rename, sync across reload, phone sheet');
}catch(error){console.log(`FAILURE SCREENSHOT ${await page.screenshot({path:`/tmp/${unique}-failure.png`}).then(()=>`/tmp/${unique}-failure.png`).catch(()=>'')}`);throw error;}finally{await browser.close();}
