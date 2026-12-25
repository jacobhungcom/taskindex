import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost'].includes(new URL(base).hostname))throw new Error('Cleanup e2e requires localhost');
if(!password)throw new Error('Set WEB_PASSWORD');
const unique=`cleanup-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=name=>`${unique}-${name}`;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'no-preference',colorScheme:'light'});
await context.addInitScript(()=>{if(!localStorage.getItem('gtd-lang'))localStorage.setItem('gtd-lang','zh-TW');});
const page=await context.newPage(),shots=[],errors=[];page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
let token;
const settled=()=>page.waitForFunction(()=>document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);
const txs=async()=>{const r=await fetch(`${base}/v1/tx?after=0&limit=500`,{headers:{Authorization:`Bearer ${token}`}});assert(r.ok,'pull');const b=await r.json();assert(!b.hasMore,'fixture pagination');return b.transactions;};
const append=async ops=>{await settled();const all=await txs();const r=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:all.length?[all.at(-1).id]:[],hlc:`${Date.now()}.0000.cleanup`,payload:{v:1,ops}}]})});assert(r.ok,`fixture ${r.status}`);};
const task=(name,fields={})=>({op:'create',entity:'task',id:id(name),fields:{name:`${unique} ${name}`,location:{kind:'inbox'},...fields}});
const row=name=>page.locator(`[data-row="${id(name)}"]`);
const nav=async hash=>{await page.evaluate(hash=>location.hash=hash,hash);await page.waitForFunction(hash=>location.hash===hash,hash);await settled();};
const done=async name=>{await row(name).locator('.task-check').click();await row(name).locator('.task-check.done').waitFor();};
const count=async n=>page.waitForFunction(n=>document.querySelector('#cleanup-completed')?.textContent===`✓ 清除 ${n} 件已完成`,n);
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true,animations:'allow'});shots.push(path);};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));await settled();
 const today=await page.evaluate(()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;});
 await append([task('one'),task('two'),task('three'),task('repeat',{repeat:{series:id('repeat'),occurrence:0,rule:{freq:'daily',interval:1},method:'fixed'}}),{op:'create',entity:'folder',id:id('folder'),fields:{name:`${unique} folder`}},{op:'create',entity:'project',id:id('project'),fields:{name:`${unique} project`,folderId:id('folder')}},{op:'create',entity:'tag',id:id('tag'),fields:{name:`${unique} tag`}},{op:'create',entity:'perspective',id:id('perspective'),fields:{name:`${unique} perspective`,rules:{match:'all',conditions:[{type:'text',value:unique},{type:'availability',value:'remaining'}]},display:{group:'project'}}},task('project-before',{location:{kind:'project',id:id('project')},rank:'A'}),task('project-after',{location:{kind:'project',id:id('project')},rank:'z'}),task('project',{rank:'M',location:{kind:'project',id:id('project')},flagged:true,dueAt:`${today}T17:00`}),{op:'tagAdd',taskId:id('project'),tagId:id('tag')}]);
 await row('one').waitFor();const originalOrder=await page.locator('[data-row]').evaluateAll(els=>els.map(e=>e.dataset.row));
 await done('one');await count(1);await done('two');await count(2);assert(await page.locator('.completion-pop,.completion-ring,.completion-plus,.cleanup-tick').count()===0,'completion effects remain');await shot('two-completed');
 assert(await page.locator('[data-row]').evaluateAll(els=>els.map(e=>e.dataset.row).join(','))===originalOrder.join(','),'completion changed order');
 // Redraw keeps completion and cleanup count without adding effects.
 await row('two').locator('.task-open').click();await row('two').locator('.task-check.done').waitFor();await count(2);
 assert(await page.locator('.completion-pop,.completion-ring,.completion-plus,.cleanup-tick').count()===0,'redraw added effects');
 await settled();const before=JSON.stringify(await txs());await page.locator('#cleanup-completed').click();await row('one').waitFor({state:'detached'});await row('two').waitFor({state:'detached'});await page.getByRole('status').getByText('已清除 2 件',{exact:true}).waitFor();await shot('cleared-toast');assert(JSON.stringify(await txs())===before,'cleanup wrote data');
 await page.locator('#toast-undo').click();await row('one').waitFor();await count(2);assert(JSON.stringify(await txs())===before,'cleanup undo wrote data');await row('one').locator('.task-check').click();await row('one').locator('.task-check:not(.done)').waitFor();await count(1);assert(await page.locator('.completion-pop,.completion-plus').count()===0,'uncomplete animated');
 await page.locator('#detail-name').blur().catch(()=>{});await page.keyboard.press('Control+Shift+K');await row('two').waitFor({state:'detached'});await row('one').waitFor();
 await done('three');await count(1);await nav('#/flagged');await nav('#/inbox');await row('one').waitFor();assert(await row('three').count()===0,'navigate did not auto cleanup');
 // Repetition still creates its next occurrence while the finished occurrence stays.
 await done('repeat');await count(1);await row('repeat~1').waitFor();await row('repeat').waitFor();await page.locator('#cleanup-completed').click();await row('repeat').waitFor({state:'detached'});await row('repeat~1').waitFor();
 // Shared completion path: inspector drop, folder/project/tag/flagged/calendar/perspective.
 for(const hash of [`#/project/${id('project')}`,`#/folder/${id('folder')}`,`#/tag/${id('tag')}`,'#/flagged','#/calendar',`#/views/${id('perspective')}`]){
  await nav(hash);await row('project').waitFor();const orderBefore=await page.locator('[data-row]').evaluateAll(els=>els.map(e=>e.dataset.row));await done('project');await count(1);const orderAfter=await page.locator('[data-row]').evaluateAll(els=>els.map(e=>e.dataset.row));assert(orderBefore.join(',')===orderAfter.join(','),`completion moved rows in ${hash}`);
  if(hash.includes('/views/')){await nav(`${hash}/scope/project/${id('project')}`);await count(1);await row('project').waitFor();await page.locator('#clear-perspective-scope').click();await count(1);await page.waitForTimeout(1000);await settled();await append([{op:'set',entity:'task',id:id('project'),field:'note',value:'remote cleanup retention'}]);await row('project').locator('.task-open').click();await page.waitForFunction(()=>document.querySelector('#detail-note')?.value==='remote cleanup retention');await count(1);assert(await page.locator('.completion-pop,.completion-plus').count()===0,'remote redraw replayed completion');}
  await settled();await page.waitForTimeout(950);await row('project').waitFor();await page.locator('#cleanup-completed').click();await row('project').waitFor({state:'detached'});await page.locator('#toast-undo').click();await row('project').waitFor();await row('project').locator('.task-check').click();await row('project').locator('.task-check:not(.done)').waitFor();await settled();
 }
 await nav(`#/project/${id('project')}/task/${id('project')}`);await page.locator('#task-status').selectOption('dropped');await count(1);await row('project').locator('.task-check.done').waitFor();await row('project').locator('.task-check').click();await row('project').locator('.task-check:not(.done)').waitFor();
 // Everything keeps historical completions and has no cleanup control.
 await page.locator('#view-options-toggle').click();await page.getByRole('radio',{name:'全部',exact:true}).click();await done('project');assert(await page.locator('#cleanup-completed').count()===0,'everything exposes cleanup');await row('project').locator('.task-check').click();await page.locator('#view-options-toggle').click();await page.getByRole('radio',{name:'剩餘',exact:true}).click();
 await nav('#/inbox');await page.emulateMedia({reducedMotion:'reduce'});await done('one');await count(1);assert(await page.locator('.completion-pop,.completion-ring,.completion-plus,.cleanup-tick').count()===0,'reduced motion effects');await row('one').waitFor();await page.keyboard.press('Control+k');await page.locator('[data-command="cleanup"]').click();await row('one').waitFor({state:'detached'});
 await page.keyboard.press('?');await page.getByText('⇧⌘K / Ctrl+Shift+K',{exact:true}).waitFor();await page.keyboard.press('Escape');
 await setViewport(page,{width:390,height:844});await page.emulateMedia({reducedMotion:'no-preference'});await done('repeat~1');await count(1);await shot('mobile-390');await page.emulateMedia({colorScheme:'dark'});await shot('mobile-390-dark');await page.emulateMedia({colorScheme:'light'});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=390),'mobile overflow');await page.locator('#cleanup-completed').click();await row('repeat~1').waitFor({state:'detached'});
 await page.evaluate(()=>localStorage.setItem('gtd-lang','en'));await page.reload();await row('repeat~2').waitFor();await done('repeat~2');await page.getByRole('button',{name:'✓ Clean Up 1 Completed',exact:true}).waitFor();await page.locator('#cleanup-completed').click();await page.getByText('Cleared 1 tasks',{exact:true}).waitFor();
 assert(!errors.length,`browser errors: ${errors.join('; ')}`);console.log(`PASS web-cleanup-e2e: retention, order, no completion effects, cleanup/undo without writes, keyboard/palette/help, navigation, cancel, drop, all list views/order, scope and remote redraw retention, repeat, everything, reduced motion, mobile light/dark, English\nSCREENSHOTS\n${shots.join('\n')}`);
}catch(error){await shot('failure').catch(()=>{});console.error('SCREENSHOTS',shots);throw error;}finally{await browser.close();}
