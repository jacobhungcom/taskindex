import './local-only.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Turn an action into a project: from the task detail (宣告, children move up, deeper ones stay, what is lost and the
// broken links are listed, undo), Escape cancels, and dropping an inbox action on a sidebar folder converts it there.
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw Error('Convert e2e requires local server');
if(!password)throw Error('Set WEB_PASSWORD');
const unique=`cvt-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=n=>`${unique}-${n}`,assert=(v,m)=>{if(!v)throw Error(m);};
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000},timezoneId:'Asia/Taipei'});
await context.addInitScript(()=>{if(!localStorage.getItem('gtd-lang'))localStorage.setItem('gtd-lang','zh-TW');localStorage.setItem('gtd-e2e-disable-auto-scroll','1');});
context.setDefaultTimeout(15000);
const page=await context.newPage(),errors=[],screenshots=[];page.on('pageerror',e=>errors.push(e.message));
const stable=async()=>{await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0,null,{timeout:15000});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));};
const shot=async n=>{const path=join(tmpdir(),`${unique}-${n}.png`);await page.screenshot({path});screenshots.push(path);};
const go=async h=>{await page.evaluate(x=>location.hash=x,h);await stable();};
try{
 await page.goto(base+'/app/');await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await stable();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const T=(n,loc,rank,f={})=>({op:'create',entity:'task',id:id(n),fields:{name:`${n} ${unique}`,location:loc,rank,...f}});
 const ops=[{op:'create',entity:'folder',id:id('f'),fields:{name:`ACME ${unique}`}},{op:'create',entity:'project',id:id('p'),fields:{name:`env ${unique}`,kind:'parallel',folderId:id('f')}},
  {op:'create',entity:'tag',id:id('g'),fields:{name:`office ${unique}`,status:'active'}},
  T('round',{kind:'project',id:id('p')},'A',{note:'quarterly',dueAt:'2026-12-01T17:00',plannedAt:'2026-11-01T08:00'}),T('a',{kind:'task',id:id('round')},'A'),T('b',{kind:'task',id:id('round')},'B'),T('c',{kind:'task',id:id('b')},'A'),
  T('waits',{kind:'project',id:id('p')},'C',{dependsOn:[{taskId:id('round'),type:'FS',lagDays:0}]}),T('loose',{kind:'inbox'},'A'),{op:'tagAdd',taskId:id('round'),tagId:id('g')}];
 const r=await fetch(base+'/v1/tx',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.cvt`,payload:{v:1,ops}}]})});
 assert(r.ok,`seed ${r.status}`);
 const txOps=async()=>{const all=[];let after=0;for(let i=0;i<50;i++){const x=await (await fetch(base+`/v1/tx?after=${after}`,{headers:{Authorization:`Bearer ${token}`}})).json();all.push(...x.transactions);if(!x.hasMore||!x.transactions.length)break;after=x.transactions.at(-1).seq;}return all.flatMap(t=>t.payload.ops);};
 // From the task detail.
 await go(`#/project/${id('p')}/task/${id('round')}`);await page.locator('#to-project').click();const dialog=page.locator('.convert-dialog');await dialog.waitFor();
 const text=await dialog.innerText();
 for(const want of [`「round ${unique}」會變成專案，放在「ACME ${unique}」。`,'2 個子任務會移到新專案最上層','不會帶過去：計畫開始、標籤','1 個任務把它設為前置任務'])assert(text.includes(want),`[dialog] ${want}: ${text}`);
 await shot('dialog');
 await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});assert(await page.locator('#detail-name').inputValue()===`round ${unique}`,'[escape] nothing changed');
 await page.locator('#to-project').click();await dialog.waitFor();await page.locator('#convert-confirm').click();await stable();
 const projectId=await page.evaluate(()=>decodeURIComponent(location.hash.split('/')[2]??''));
 assert(projectId&&projectId!==id('p'),'[convert] opens the new project: '+await page.evaluate(()=>location.hash));
 assert((await page.locator('.toast').innerText()).includes(`「round ${unique}」已轉成專案`),'[convert] toast');
 const ops1=await txOps(),created=ops1.find(o=>o.op==='create'&&o.entity==='project'&&o.id===projectId);
 assert(created&&created.fields.name===`round ${unique}`&&created.fields.folderId===id('f')&&created.fields.note==='quarterly'&&created.fields.dueAt==='2026-12-01T17:00','[convert] project fields: '+JSON.stringify(created?.fields));
 const lastLoc=n=>{const last=ops1.filter(o=>o.id===id(n)&&(o.op==='create'||o.op==='set'&&o.field==='location')).at(-1);return last.op==='set'?last.value:last.fields.location;};
 assert(lastLoc('a').id===projectId&&lastLoc('b').id===projectId&&lastLoc('c').id===id('b'),'[convert] children up, grandchild stays');
 assert(ops1.some(o=>o.op==='delete'&&o.entity==='task'&&o.id===id('round')),'[convert] action deleted');
 const names=(await page.locator('main [data-task]').allInnerTexts()).map(s=>s.split('\n')[0]);
 assert(names.includes(`a ${unique}`)&&names.includes(`b ${unique}`),'[convert] project lists the children: '+names.join(' | '));await shot('project');
 // Undo puts the action back with its children.
 await page.locator('#toast-undo').click();await stable();await go(`#/project/${id('p')}`);
 const back=(await page.locator('main [data-task]').allInnerTexts()).map(s=>s.split('\n')[0]);assert(back.includes(`round ${unique}`),'[undo] action back: '+back.join(' | '));
 // Drop an inbox action on a sidebar folder: asks, then it is a project in that folder.
 await go('#/inbox');const row=page.locator(`[data-row="${id('loose')}"]`),folder=page.locator(`.sidebar [data-view="folder:${id('f')}"]`);await row.waitFor();await folder.waitFor();
 const a=await row.locator('.task-open').boundingBox(),b=await folder.boundingBox();
 await page.mouse.move(a.x+a.width*.6,a.y+a.height/2);await page.mouse.down();await page.mouse.move(a.x+a.width*.6,a.y+a.height/2+8,{steps:5});await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:15});
 assert((await folder.getAttribute('class')??'').includes('drop-center'),'[drag] folder shows the drop');await page.mouse.up();
 await dialog.waitFor();assert((await dialog.innerText()).includes(`「loose ${unique}」會變成專案，放在「ACME ${unique}」。`),'[drag] dialog names the folder');
 await page.locator('#convert-confirm').click();await stable();
 const made=(await txOps()).find(o=>o.op==='create'&&o.entity==='project'&&o.fields.name===`loose ${unique}`);assert(made&&made.fields.folderId===id('f'),'[drag] project in the folder');
 assert(await page.locator(`.sidebar [data-view="project:${made.id}"]`).count()===1,'[drag] sidebar lists it');
 assert(!errors.length,`page errors: ${errors.join(' | ')}`);
 console.log('PASS web-convert-e2e: dialog lists children, lost fields and broken links; Escape; convert; children up, grandchild stays; undo; drop on a folder');console.log(screenshots.join('\n'));
}finally{await browser.close();}
