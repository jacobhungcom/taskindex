import './local-only.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Duplicate a task with its subtasks (task detail → 複製): months remembered (first time 3), the name counts the round
// up and moves its year/month, every date moves, done subtasks start again, links inside point to the copies, undo.
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw Error('Duplicate e2e requires local server');
if(!password)throw Error('Set WEB_PASSWORD');
const unique=`dup-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=n=>`${unique}-${n}`,assert=(v,m)=>{if(!v)throw Error(m);};
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000},timezoneId:'Asia/Taipei'});
await context.addInitScript(()=>{if(!localStorage.getItem('gtd-lang'))localStorage.setItem('gtd-lang','zh-TW');});
context.setDefaultTimeout(15000);
const page=await context.newPage(),errors=[],screenshots=[];page.on('pageerror',e=>errors.push(e.message));
const stable=async()=>{await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0,null,{timeout:15000});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));};
const shot=async n=>{const path=join(tmpdir(),`${unique}-${n}.png`);await page.screenshot({path});screenshots.push(path);};
try{
 await page.goto(base+'/app/');await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await stable();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const round=`第九次 ${unique} 2026/11-2027/01`;
 const ops=[{op:'create',entity:'project',id:id('p'),fields:{name:`環境 ${unique}`,kind:'parallel'}},
  {op:'create',entity:'task',id:id('r9'),fields:{name:round,location:{kind:'project',id:id('p')},rank:'B',plannedAt:'2026-11-09T08:00',dueAt:'2027-01-09T17:00'}},
  {op:'create',entity:'task',id:id('plan'),fields:{name:`安排監測 ${unique}`,location:{kind:'task',id:id('r9')},rank:'A',dueAt:'2026-10-27T17:00',status:'completed',completedAt:'2026-10-26T10:00'}},
  {op:'create',entity:'task',id:id('send'),fields:{name:`報告初稿 ${unique}`,location:{kind:'task',id:id('r9')},rank:'B',plannedAt:'2027-02-09T08:00',dueAt:'2027-02-23T17:00',dependsOn:[{taskId:id('plan'),type:'FS',lagDays:0}]}}];
 const r=await fetch(base+'/v1/tx',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.dup`,payload:{v:1,ops}}]})});
 assert(r.ok,`seed ${r.status}`);
 await page.evaluate(h=>location.hash=h,`#/project/${id('p')}/task/${id('r9')}`);await stable();await page.locator('#duplicate-task').waitFor();
 await page.locator('#duplicate-task').click();const dialog=page.locator('.duplicate-dialog');await dialog.waitFor();
 assert(await page.locator('#duplicate-count').inputValue()==='3','[months] first time 3');
 assert(await page.locator('#duplicate-name').inputValue()===`第十次 ${unique} 2027/02-2027/04`,'[name] counts up and moves months: '+await page.locator('#duplicate-name').inputValue());
 const preview=await dialog.locator('.duplicate-preview li').allInnerTexts();
 assert(preview.length===2&&preview[0].includes('10/27 → 1/27')&&preview[1].includes('2/9 → 5/9'),'[preview] '+preview.join(' | '));
 assert((await dialog.locator('p:not(.duplicate-hint)').innerText())==='會一起複製 2 個子任務：','[preview] count');
 await page.locator('#duplicate-count').fill('2');
 assert(await page.locator('#duplicate-name').inputValue()===`第十次 ${unique} 2027/01-2027/03`,'[name] follows the months');
 assert((await dialog.locator('.duplicate-preview li').first().innerText()).includes('10/27 → 12/27'),'[preview] follows the months');
 await page.locator('#duplicate-count').fill('3');await shot('dialog');
 await page.locator('#duplicate-confirm').click();await stable();
 assert(await dialog.count()===0,'[confirm] dialog closed');
 assert((await page.locator('.toast').innerText()).includes(`已複製「第十次 ${unique} 2027/02-2027/04」`),'[confirm] toast');
 assert((await page.locator('#detail-name').inputValue())===`第十次 ${unique} 2027/02-2027/04`,'[confirm] the copy is selected');
 // Read back through the outline: the copy sits right after the original, with both subtasks, active.
 const names=(await page.locator('main [data-task]').allInnerTexts()).map(s=>s.split('\n')[0]);
 const i9=names.findIndex(n=>n.startsWith(`第九次 ${unique}`)),i10=names.findIndex(n=>n.startsWith(`第十次 ${unique}`));
 assert(i9>=0&&i10>i9,'[place] copy after the original: '+names.join(' | '));
 // The original 安排監測 is completed (hidden under 顯示：未完成); its copy is active, so it shows.
 assert(names.filter(n=>n.startsWith(`安排監測 ${unique}`)).length===1&&names.filter(n=>n.startsWith(`報告初稿 ${unique}`)).length===2,'[subtasks] copied: '+names.join(' | '));
 await shot('copied');
 // Subtask of the copy: done one starts again, dates moved, link points to the copied 安排監測.
 const copyId=await page.evaluate(()=>location.hash.split('/task/')[1]);
 const tx=await (await fetch(base+'/v1/tx?after=0',{headers:{Authorization:`Bearer ${token}`}})).json();
 const created=tx.transactions.flatMap(x=>x.payload.ops).filter(o=>o.op==='create'&&o.entity==='task');
 const kids=created.filter(o=>o.fields.location?.id===copyId),plan=kids.find(o=>o.fields.name.startsWith('安排監測')),send=kids.find(o=>o.fields.name.startsWith('報告初稿'));
 assert(plan&&send&&plan.fields.status==='active'&&!plan.fields.completedAt&&plan.fields.dueAt==='2027-01-27T17:00','[subtasks] plan active, due moved');
 assert(send.fields.dueAt==='2027-05-23T17:00'&&send.fields.dependsOn[0].taskId===plan.id,'[links] send waits for the copied plan');
 assert(await page.evaluate(()=>localStorage.getItem('gtd-duplicate-months'))==='3','[months] remembered');
 // Undo from the toast removes the copy.
 await page.locator('#toast-undo').click();await stable();
 const after=(await page.locator('main [data-task]').allInnerTexts()).map(s=>s.split('\n')[0]);
 assert(!after.some(n=>n.startsWith(`第十次 ${unique}`)),'[undo] copy removed');
 // Entering the project's timeline picks the zoom that shows its open work (Nov to Feb: quarter); the user's own zoom then stays.
 await page.evaluate(h=>location.hash=h,`#/timeline/scope/project/${id('p')}`);await stable();const zoomOn=z=>page.locator(`button[data-timeline-zoom="${z}"]`);
 assert(await zoomOn('quarter').getAttribute('aria-pressed')==='true','[fit] quarter for a round longer than a month');
 await zoomOn('month').click();await page.locator('#timeline-today').click();assert(await zoomOn('month').getAttribute('aria-pressed')==='true','[fit] own zoom stays');
 // Escape cancels; English labels.
 await page.evaluate(h=>location.hash=h,`#/project/${id('p')}/task/${id('r9')}`);await stable();
 await page.locator('#duplicate-task').click();await dialog.waitFor();await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
 // Whole project: ⓘ → 複製專案…, weeks keep the weekday, done tasks start again, one undo removes it.
 await page.keyboard.press('Escape');await page.evaluate(h=>location.hash=h,`#/project/${id('p')}`);await stable();
 const projectName=`第九次專案 ${unique} 2026/11-2027/01`,patch=[{op:'set',entity:'project',id:id('p'),field:'name',value:projectName},{op:'set',entity:'project',id:id('p'),field:'dueAt',value:'2027-01-09T17:00'}];
 const head=(await (await fetch(base+'/v1/tx?after=0',{headers:{Authorization:`Bearer ${token}`}})).json()).transactions.at(-1).id;
 assert((await fetch(base+'/v1/tx',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[head],hlc:`${Date.now()}.0000.dup`,payload:{v:1,ops:patch}}]})})).ok,'[project] rename');
 await page.waitForFunction(n=>document.querySelector('main')?.innerText.includes(n),projectName);
 if(!await page.locator('#duplicate-project').isVisible())await page.locator('#entity-info').click();
 await page.locator('#duplicate-project').scrollIntoViewIfNeeded();await shot('project-info');
 await page.locator('#duplicate-project').click();await dialog.waitFor();
 assert(await dialog.locator('h2').innerText()==='複製專案','[project] title');
 await page.locator('#duplicate-unit').selectOption('weeks');
 assert(await page.locator('#duplicate-count').inputValue()==='13','[project] 3 months = 13 weeks');
 const copyName=`第十次專案 ${unique} 2027/02-2027/04`;
 assert(await page.locator('#duplicate-name').inputValue()===copyName,'[project] name: '+await page.locator('#duplicate-name').inputValue());
 const rows=await dialog.locator('.duplicate-preview li').allInnerTexts();
 assert(rows.length===4&&rows[0].includes('1/9 → 4/10')&&rows[1].includes('11/9 → 2/8')&&rows[2].includes('10/27 → 1/26')&&rows[3].includes('2/9 → 5/11'),'[project] preview '+rows.join(' | '));
 assert(await page.locator('#duplicate-hint').isVisible(),'[project] weekday hint');await shot('project-dialog');
 await page.locator('#duplicate-confirm').click();await stable();
 assert((await page.locator('.toast').innerText()).includes(`已複製「${copyName}」`),'[project] toast');
 const newId=await page.evaluate(()=>location.hash.match(/^#\/project\/([^/]+)/)?.[1]);assert(newId&&newId!==id('p'),'[project] opens the copy');
 const shown=(await page.locator('main [data-task]').allInnerTexts()).map(x=>x.split('\n')[0]);assert(shown.length===3,'[project] all three tasks open: '+shown.join(' | '));await shot('project-copied');
 const log=(await (await fetch(base+'/v1/tx?after=0',{headers:{Authorization:`Bearer ${token}`}})).json()).transactions.flatMap(x=>x.payload.ops);
 const made=log.find(o=>o.op==='create'&&o.id===newId);assert(made.fields.dueAt==='2027-04-10T17:00'&&made.fields.status==='active','[project] due moved');
 assert(log.some(o=>o.op==='set'&&o.id===newId&&o.field==='nextReviewAt'&&o.value),'[project] next review set');
 assert(await page.evaluate(()=>localStorage.getItem('gtd-duplicate-unit')+localStorage.getItem('gtd-duplicate-weeks'))==='weeks13','[project] unit remembered');
 await page.locator('#toast-undo').click();await stable();
 await shot('project-undone');assert((await page.evaluate(()=>location.hash)).startsWith(`#/project/${id('p')}`),'[project] undo returns to the original');
 assert(!(await page.locator('main,.sidebar').allInnerTexts()).join().includes(copyName),'[project] one undo removes the copy');
 // The command palette opens the same dialog.
 await page.evaluate(h=>location.hash=h,`#/project/${id('p')}`);await stable();await page.keyboard.press('ControlOrMeta+k');await page.locator('#palette-search').fill('複製專案');await page.keyboard.press('Enter');await dialog.waitFor();await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
 assert(!errors.length,`page errors: ${errors.join(' | ')}`);
 console.log('PASS web-duplicate-e2e: dialog, months default and remembered, name and dates follow, subtasks reset, links remapped, undo, Escape; whole project by weeks, undo, command palette');console.log(screenshots.join('\n'));
}finally{await browser.close();}
