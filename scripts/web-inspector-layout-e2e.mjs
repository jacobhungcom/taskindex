import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787';
if(!['localhost','127.0.0.1'].includes(new URL(base).hostname))throw Error('Localhost only');
const unique=`inspector-layout-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const assert=(v,m)=>{if(!v)throw Error(m);};
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:'light',reducedMotion:'reduce'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),shots=[];
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});shots.push(path);};
const stable=()=>page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);
// A sync redraw swaps the button for a new one, so one look can compare the old node: wait briefly for focus to settle.
const focused=async(locator,message)=>{for(let i=0;i<40;i++){if(await locator.evaluate(e=>e===document.activeElement))return;await page.waitForTimeout(50);}throw Error(message);};
const field=async(name,value)=>{await page.locator(`#edit-${name}`).fill(value);await page.locator(`#edit-${name}`).press('Enter');await stable();};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(process.env.WEB_PASSWORD);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();await stable();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const write=async ops=>{const r=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.layout`,payload:{v:1,ops}}]})});assert(r.ok,`Seed ${r.status}`);};
 await write([{op:'create',entity:'task',id:unique,fields:{name:unique,location:{kind:'inbox'},note:'續約前先比價，確認今年的授權價格。\n帳號記在密碼管理器。',dueAt:'2029-08-25T17:00',repeat:{series:unique,rule:{freq:'yearly',interval:1},method:'fixed',occurrence:0}}}]);
 await page.reload();await page.locator(`[data-row="${unique}"] .task-open`).click();await stable();
 assert(await page.locator('#add-date-deferAt').isVisible()&&await page.locator('#add-date-plannedAt').isVisible(),'Empty dates must collapse');
 assert(await page.locator('#edit-dueAt').isVisible(),'Valued date must expand');
 assert(await page.locator('#edit-completedAt,#edit-droppedAt').count()===0,'Active status dates hidden');
 const order=await page.evaluate(()=>['#detail-name','#task-status','#location','#add-tag','#dates-section','#note-section','.task-properties','#repeat-section','.detail-actions'].map(s=>document.querySelector(s).getBoundingClientRect().top));
 assert(order.every((n,i)=>!i||n>=order[i-1]),'Inspector order');
 assert(!await page.locator('#date-dueAt-today').isVisible(),'Shortcuts initially hidden');await shot('desktop');
 await page.locator('#edit-dueAt').focus();assert(await page.locator('#date-dueAt-today').isVisible(),'Focused shortcuts visible');await shot('date-focused');
 await page.locator('#detail-name').focus();assert(!await page.locator('#date-dueAt-today').isVisible(),'Shortcuts hidden on blur');
 await page.locator('#add-date-plannedAt').click();assert(await page.locator('#edit-plannedAt').evaluate(e=>e===document.activeElement),'Expanded field focus');
 // A remote transaction forces full rendering while the empty field is focused.
 await write([{op:'set',entity:'task',id:unique,field:'flagged',value:true}]);await page.waitForFunction(()=>document.querySelector('#flagged')?.checked);
 assert(await page.locator('#edit-plannedAt').isVisible()&&await page.locator('#edit-plannedAt').evaluate(e=>e===document.activeElement),'Redraw preserves empty date and focus');
 await page.locator('#detail-name').focus();await page.locator('#add-date-plannedAt').waitFor({state:'visible'});
 await page.locator('#add-estimate').click();await page.locator('#estimate').focus();assert(await page.locator('#duration-120').isVisible(),'Duration choices appear while editing');await page.locator('#duration-120').click();await stable();assert(await page.locator('#estimate').inputValue()==='120','Two hours duration');
 await page.locator('#detail-name').focus();assert(!await page.locator('#duration-120').isVisible(),'Duration choices hide outside editing');
 await page.locator('#expand-detail').click();await page.locator('.focus-inspector').waitFor();assert((await page.evaluate(()=>location.hash)).endsWith('/focus'),'Focus URL');
 assert(await page.locator('#detail-name').evaluate(e=>e===document.activeElement),'Initial editor focus');assert(await page.locator('#main>.focus-inspector').count()===1&&await page.locator('.focus-scrim').count()===0,'Expanded form must replace the main list');
 await page.locator('#collapse-detail').focus();await page.keyboard.press('ArrowDown');assert((await page.evaluate(()=>location.hash)).includes(unique),'Modal arrows must retain selected task');
 // A preceding task from run 1 makes indent available in run 2, after the delete action.
 const indentTail=page.locator('.expanded-indent button:not(:disabled)').last();
 const focusTail=await indentTail.count()?indentTail:page.locator('.detail-actions button').last();
 await page.locator('#collapse-detail').focus();await page.keyboard.press('Shift+Tab');await focused(focusTail,'Reverse focus trap');await page.keyboard.press('Tab');await focused(page.locator('#collapse-detail'),'Forward focus trap');
 // A sync redraw keeps keyboard focus on buttons that have no id.
 for(const [i,selector] of ['[data-task-status="onHold"]','.detail-actions [data-delete]'].entries()){
  await page.locator(`.focus-inspector ${selector}`).focus();
  await write([{op:'set',entity:'task',id:unique,field:'estimateMinutes',value:200+i}]);await page.waitForFunction(value=>document.querySelector('#estimate')?.value===value,String(200+i));
  await focused(page.locator(`.focus-inspector ${selector}`),`Redraw keeps focus on ${selector}`);
 }
 await page.locator('#detail-note').fill('大視窗備註\n第二行');await page.locator('#detail-note').blur();await stable();
 await field('plannedAt','2029-08-20 09:00');await page.locator('.focus-inspector').evaluate(e=>e.scrollTop=0);await shot('focus');
 await page.reload();await stable();assert(await page.locator('.focus-inspector').count()===1,'Refresh retains focus');
 await page.keyboard.press('Escape');await page.locator('#expand-detail').waitFor();assert(await page.locator('#expand-detail').evaluate(e=>e===document.activeElement),'Close restores expand focus');
 assert(await page.locator('#detail-note').inputValue()==='大視窗備註\n第二行','Modal note saved');assert(await page.locator('#edit-plannedAt').inputValue()==='2029-08-20 09:00','Modal date saved');
 await page.keyboard.press('Control+Shift+E');await page.locator('.focus-inspector').waitFor();await page.locator('#collapse-detail').click();
 await page.keyboard.press('Control+k');await page.locator('#palette-search').fill('展開編輯');await page.locator('[data-command="focusEdit"]').click();await page.locator('.focus-inspector').waitFor();await page.keyboard.press('Escape');
 await page.locator('#detail-name').focus();await page.emulateMedia({colorScheme:'dark'});await shot('dark');
 await setViewport(page,{width:390,height:844});await page.emulateMedia({colorScheme:'light'});await page.locator('#expand-detail').waitFor();await page.locator('#expand-detail').click();await page.locator('#main>.focus-inspector').waitFor();assert(await page.locator('#edit-deferAt').isVisible(),'Mobile editor exposes empty dates');await page.locator('#collapse-detail').click();await shot('mobile-390');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No mobile overflow');
 // Both terminal statuses show only their matching date directly below status.
 await page.locator('#task-status').selectOption('completed');assert(await page.locator('#edit-completedAt').isVisible()&&await page.locator('#edit-droppedAt').count()===0,'Completed date condition');
 await page.locator('#task-status').selectOption('dropped');assert(await page.locator('#edit-droppedAt').isVisible()&&await page.locator('#edit-completedAt').count()===0,'Dropped date condition');
 await stable();await setViewport(page,{width:1440,height:1000});await page.evaluate(()=>location.hash='#/settings');await page.locator('#language-switch').click();await page.evaluate(id=>location.hash=`#/inbox/task/${id}/focus`,unique);await page.getByRole('button',{name:'Return to Inspector',exact:true}).waitFor();assert(await page.locator('#duration-120').textContent()==='2 hours (120 min)','English duration');await page.keyboard.press('Escape');await page.locator('#expand-detail').focus();await page.keyboard.press('?');assert((await page.locator('[data-shortcut="focusEdit"]').textContent()).includes('Expand Editor'),'Shortcut help');await page.keyboard.press('Escape');
 console.log(`PASS web-inspector-layout-e2e\nSCREENSHOTS\n${shots.join('\n')}`);
}catch(error){await shot('failure').catch(()=>{});console.error(shots.join('\n'));throw error;}finally{await browser.close();}
