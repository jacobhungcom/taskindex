import './local-only.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=new URL(process.env.BASE_URL??'http://127.0.0.1:8787');
assert(['localhost','127.0.0.1'].includes(base.hostname));
const r=await fetch(new URL('/admin/tokens',base),{method:'POST',headers:{Authorization:`Bearer ${process.env.ADMIN_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify({kind:'device',name:'ime-e2e',userId:'me'})});assert(r.ok);const device=await r.json();
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage();
 await page.addInitScript(d=>{localStorage.setItem('gtd-web-token',d.token);localStorage.setItem('gtd-web-device',d.id);localStorage.setItem('gtd-lang','zh-TW');},device);
 await page.goto(new URL('/app/',base).href);await page.waitForFunction(()=>document.body.dataset.sync==='live');
 await page.locator('#search').focus();
 await page.evaluate(()=>{const input=document.querySelector('#search');window.addEventListener('focusout',e=>e.stopImmediatePropagation(),{capture:true,once:true});input.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:'ㄅ'}));input.remove();location.hash='#/flagged';});
 await page.waitForTimeout(200);
 await page.keyboard.press('n');
 await page.waitForFunction(()=>document.activeElement?.id==='new-task',null,{timeout:3000});
 await page.keyboard.press('Escape');await page.evaluate(()=>document.activeElement?.blur());
 await page.evaluate(()=>document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Process',code:'KeyN',keyCode:229,isComposing:true,bubbles:true})));
 await page.waitForFunction(()=>document.activeElement?.id==='new-task');
 await page.keyboard.press('Escape');await page.evaluate(()=>document.activeElement?.blur());
 await page.keyboard.press('?');await page.locator('.help').waitFor();await page.keyboard.press('Escape');
 await page.keyboard.press('n');
 await page.locator('#new-task').fill('IME draft');
 await page.evaluate(()=>{const input=document.querySelector('#new-task');input.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));for(const [key,code] of [['n','KeyN'],['Enter','Enter']])input.dispatchEvent(new KeyboardEvent('keydown',{key,code,isComposing:true,bubbles:true}));});
 assert.equal(await page.locator('#new-task').inputValue(),'IME draft');assert.equal(await page.locator('[data-row]').count(),0);
 await page.evaluate(()=>document.querySelector('#new-task').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));
 console.log('PASS web-ime-e2e: detached owner, Process/KeyN, composition letters and Enter');
}finally{await browser.close();}
