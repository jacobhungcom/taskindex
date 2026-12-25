import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787';
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Localhost only');
assert(process.env.WEB_PASSWORD,'Set WEB_PASSWORD');
const unique=`inline-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=`${unique}-task`,other=`${unique}-other`;
const browser=await chromium.launch({headless:true}),errors=[],shots=[];
const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
await context.addInitScript(()=>{if(!localStorage.getItem('gtd-lang'))localStorage.setItem('gtd-lang','zh-TW');});
const page=await context.newPage();
const watch=p=>{p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});};watch(page);
const row=()=>page.locator(`[data-row="${id}"]`),title=()=>row().locator('.task-copy strong'),input=()=>page.locator(`[data-inline-title="${id}"]`);
const waitTitle=value=>page.waitForFunction(({id,value})=>document.querySelector(`[data-row="${id}"] .task-copy strong`)?.textContent===value,{id,value});
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});shots.push(path);};
let token;
const ops=async operations=>{
 const pull=await fetch(`${base}/v1/tx?after=0&limit=500`,{headers:{Authorization:`Bearer ${token}`}});assert(pull.ok);
 const txs=(await pull.json()).transactions;
 const r=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:txs.length?[txs.at(-1).id]:[],hlc:`${Date.now()}.0000.inline`,payload:{v:1,ops:operations}}]})});assert(r.ok,`write ${r.status}`);
};
// A sync redraw swaps the element for a new one: wait briefly for focus to settle instead of comparing the old node.
const focused=async locator=>{for(let i=0;i<40;i++){if(await locator.evaluate(el=>el===document.activeElement))return;await page.waitForTimeout(50);}assert.fail(`Focus is not on ${locator}`);};
const settled=()=>page.waitForFunction(()=>localStorage.getItem('gtd-web-pending')==='[]');
try{
 // Authenticate through the local API, then use the actual web UI for all edits.
 const response=await context.request.post(`${base}/v1/login`,{data:{username:'owner',password:process.env.WEB_PASSWORD}});assert(response.ok());const auth=await response.json();token=auth.token;
 await context.addInitScript(auth=>{localStorage.setItem('gtd-web-token',auth.token);localStorage.setItem('gtd-web-device',auth.id);},auth);
 await ops([id,other].map((task,i)=>({op:'create',entity:'task',id:task,fields:{name:i?`${unique} other`:`${unique} original`,location:{kind:'inbox'}}})));
 await page.goto(`${base}/app/`);await title().waitFor();await title().click();await page.locator('#detail-name').waitFor();assert.equal(await input().count(),0,'First click selects');await shot('desktop-selected');
 await title().click();await input().waitFor();await shot('desktop-editing');assert.equal(await row().getAttribute('draggable'),'false');
 const count=await page.locator('[data-row]').count(),details=await page.locator('.detail').count(),newVisible=await page.locator('#new-task').isVisible();
 let saved=`${unique} saved`;await input().fill(saved);await input().press('Enter');await waitTitle(saved);assert.equal(await page.locator('#detail-name').inputValue(),saved);assert.equal(await page.locator('[data-row]').count(),count);assert.equal(await page.locator('.detail').count(),details);assert.equal(await page.locator('#new-task').isVisible(),newVisible);
 await settled();await page.reload();await waitTitle(saved);
 // An unselected row can enter via an actual double-click.
 await page.locator(`[data-row="${other}"] .task-open`).click();await title().dblclick();await input().waitFor();await input().fill(`${unique} canceled`);await input().press('Escape');await waitTitle(saved);await focused(row().locator('.task-open'));
 await page.keyboard.press('e');await input().fill(`${unique} blur`);await input().blur();saved=`${unique} blur`;await waitTitle(saved);
 await row().locator('.task-open').focus();await page.keyboard.press('e');await input().fill('   ');await input().blur();await waitTitle(saved);await settled();
 // Body Enter retains the existing sibling behavior.
 await page.evaluate(()=>document.activeElement?.blur());await page.keyboard.press('Enter');await page.locator('#new-task').waitFor();assert.equal(await page.locator('[data-row]').count(),count);await page.keyboard.press('Escape');
 // List-button Enter retains its existing inspector action.
 await row().locator('.task-open').focus();await page.keyboard.press('Enter');await page.locator('#detail-name').waitFor();
 await row().locator('.task-open').focus();await page.keyboard.press("'");await focused(page.locator('#detail-note'));
 // Multiple selected rows collapse to a single selection without editing.
 await page.locator('#detail-note').blur();await page.waitForTimeout(100);
 await page.locator(`[data-row="${other}"] .task-copy strong`).click({modifiers:['ControlOrMeta']});
 assert.equal(await page.locator('.task-row.selected').count(),2);
 await title().click();assert.equal(await input().count(),0);assert.equal(await page.locator('.task-row.selected').count(),1);
 // Closing detail retains a single highlighted row. One title click edits without reopening detail or changing hash.
 await page.locator('#close-detail-alt').click();await page.locator('.detail').waitFor({state:'detached'});
 assert(await row().evaluate(el=>el.classList.contains('selected')));
 const closedHash=await page.evaluate(()=>location.hash);
 await title().click();await input().waitFor();assert.equal(await page.locator('.detail').count(),0);assert.equal(await page.evaluate(()=>location.hash),closedHash);
 await input().fill(`${unique} hidden save`);await input().press('Enter');saved=`${unique} hidden save`;await waitTitle(saved);
 assert.equal(await page.locator('.detail').count(),0);assert.equal(await page.evaluate(()=>location.hash),closedHash);
 await row().locator('.task-open').focus();await page.keyboard.press('e');await input().fill(`${unique} hidden canceled`);await input().press('Escape');await waitTitle(saved);
 assert.equal(await page.locator('.detail').count(),0);assert.equal(await page.evaluate(()=>location.hash),closedHash);
 // Second browser context changes another field through UI; WebSocket redraw must preserve draft/caret.
 const second=await browser.newContext({viewport:{width:1440,height:1000}});await second.addInitScript(auth=>{localStorage.setItem('gtd-lang','zh-TW');localStorage.setItem('gtd-web-token',auth.token);localStorage.setItem('gtd-web-device',auth.id);},auth);
 const peer=await second.newPage();watch(peer);await peer.goto(`${base}/app/`);await peer.locator(`[data-row="${id}"] .task-open`).waitFor();
 await row().locator('.task-open').focus();await page.keyboard.press('e');const draft=`${unique} websocket draft`;await input().fill(draft);await input().evaluate(el=>el.setSelectionRange(3,8));
 await peer.locator(`[data-row-flag="${id}"]`).click();await row().locator('[data-row-flag][aria-pressed="true"]').waitFor();assert.equal(await input().inputValue(),draft);assert.deepEqual(await input().evaluate(el=>[el.selectionStart,el.selectionEnd,el===document.activeElement]),[3,8,true]);await input().press('Escape');await second.close();
 // A composition Enter is consumed without saving or opening another task.
 await row().locator('.task-open').focus();await page.keyboard.press('e');await input().dispatchEvent('compositionstart');await page.keyboard.insertText(`${unique} 中文`);await input().press('Enter');assert.equal(await input().count(),1);assert.equal(await page.locator('[data-row]').count(),count);
 await input().dispatchEvent('compositionend');await input().press('Enter');saved=`${unique} 中文`;await waitTitle(saved);await settled();
 // Both translations exist in the actual rendered editor.
 await page.evaluate(()=>{localStorage.setItem('gtd-lang','en');});await page.reload();await waitTitle(saved);await title().click();await row().locator('.task-open').focus();await page.keyboard.press('e');assert.equal(await row().locator('.inline-title-line small').textContent(),'Enter to save · Esc to cancel');await input().press('Escape');
 await setViewport(page,{width:390,height:844});await page.evaluate(()=>location.hash='#/inbox');await title().waitFor();await title().click();await page.locator('#detail-name').waitFor();assert.equal(await input().count(),0);await page.locator('#detail-name').blur();await page.keyboard.press('e');assert.equal(await input().count(),0);await focused(page.locator('#detail-name'));await shot('mobile');
 assert.deepEqual(errors,[],'Browser errors');console.log(`PASS web-inline-title-e2e\nSCREENSHOTS\n${shots.join('\n')}`);
}catch(error){await shot('failure').catch(()=>{});console.error(shots.join('\n'));throw error;}finally{await browser.close();}
