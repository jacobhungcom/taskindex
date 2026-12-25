import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Focus: the title's button narrows the app to one project (or one action in it); the sidebar keeps only
// those levels, new actions land inside, the choice survives a reload, another project in the same folder takes it over, elsewhere shows a way back, ✕ ends it.
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Focus e2e requires local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`focus-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=n=>`${unique}-${n}`,name=n=>`${unique} ${n}`,assert=(ok,msg)=>{if(!ok)throw new Error(msg);};
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:'light'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),errors=[],screenshots=[];page.on('pageerror',e=>errors.push(e.message));
const row=n=>page.locator(`[data-row="${id(n)}"]`),sub=n=>page.locator(`.focus-sidebar [data-focus-sub="${n===''?'':id(n)}"]`);
const navigate=async hash=>{await page.evaluate(h=>location.hash=h,hash);await page.waitForFunction(h=>location.hash===h,hash);};
const shot=async n=>{const path=join(tmpdir(),`${unique}-${n}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
const stable=async()=>{
 await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
};
const rows=async()=>page.locator('.task-list [data-row]').evaluateAll(els=>els.map(el=>el.getAttribute('data-row')));
const heading=()=>page.locator('.list-heading h1').innerText();
let token='';
const txs=async()=>{const r=await fetch(`${base}/v1/tx?after=0&limit=500`,{headers:{Authorization:`Bearer ${token}`}});return (await r.json()).transactions;};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,n,fields={})=>({op:'create',entity,id:id(n),fields:{name:name(n),...fields}}),task=(n,kind,parent,rank)=>create('task',n,{location:{kind,id:id(parent)},rank});
 const ops=[create('folder','root'),create('project','p',{folderId:id('root'),kind:'parallel'}),create('project','q',{folderId:id('root'),kind:'parallel'}),
  task('a','project','p','A'),task('g1','project','p','B'),task('c1','task','g1','A'),task('g2','task','g1','B'),task('d1','task','g2','A'),task('other','project','q','A'),create('folder','sub',{parentId:id('root')}),create('project','s',{folderId:id('sub'),kind:'parallel'}),create('folder','outside'),create('project','r',{folderId:id('outside'),kind:'parallel'}),
  create('project','top1',{kind:'parallel'}),create('project','top2',{kind:'parallel'}),task('top1a','project','top1','A'),task('top2a','project','top2','A')];
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.focus`,payload:{v:1,ops}}]})});
 assert(response.ok,`seed ${response.status}`);
 await page.reload();await stable();
 // Before: the title offers focus, the sidebar is the usual one.
 await navigate(`#/project/${id('p')}`);await row('d1').waitFor();
 assert(await page.locator('#focus-start').isVisible(),'focus button missing beside the title');
 await shot('before');
 // Focus the project: the sidebar keeps only its levels; other projects and the fixed entries step aside.
 await page.locator('#focus-start').click();await page.locator('.focus-sidebar').waitFor();
 assert(await page.locator('.focus-banner').innerText()==='專注中','banner text');
 assert(await page.locator('.sidebar [data-view="inbox"]').count()===0,'inbox entry still in sidebar');
 assert(await page.locator(`.sidebar [data-view="project:${id('q')}"]`).count()===0,'other project still in sidebar');
 assert((await page.locator('.focus-crumb').innerText()).includes(name('root')),'crumb lacks folder');
 assert(await sub('').count()===1&&await sub('g1').count()===1&&await sub('g2').count()===1,'focus levels missing');
 assert(await sub('a').count()===0&&await sub('c1').count()===0,'leaf actions listed as levels');
 assert(await page.locator('#focus-start').count()===0,'focus button stays while focused on this level');
 assert(JSON.stringify(await rows())===JSON.stringify(['a','g1','c1','g2','d1'].map(id)),`project rows ${await rows()}`);
 await shot('focused-project');
 // A level in the sidebar narrows the list; the title follows and offers focusing deeper.
 await sub('g1').click();await row('a').waitFor({state:'detached'});
 assert(await heading()===name('g1'),'title does not follow the level');
 assert(JSON.stringify(await rows())===JSON.stringify(['c1','g2','d1'].map(id)),`level rows ${await rows()}`);
 assert(await page.locator('#focus-start').isVisible(),'focus button missing on a level');
 // A new action lands inside the level being shown.
 assert((await page.locator('#new-task').getAttribute('placeholder')).includes(name('g1')),'placeholder names the project, not the level');
 const fresh=`${unique} fresh`;await page.locator('#new-task').fill(fresh);await page.locator('#new-task').press('Enter');await stable();
 const created=(await txs()).flatMap(tx=>tx.payload.ops).find(op=>op.op==='create'&&op.entity==='task'&&op.fields?.name===fresh);
 assert(created?.fields.location?.kind==='task'&&created.fields.location.id===id('g1'),`new action location ${JSON.stringify(created?.fields.location)}`);
 // Focus deeper, then reload: the focus is remembered on this device.
 await page.locator('#focus-start').click();await page.locator('#focus-start').waitFor({state:'detached'});
 assert((await page.locator('.focus-crumb').innerText()).includes(name('p')),'crumb lacks project');
 assert(await sub('').count()===0&&await sub('g1').count()===1,'deeper focus keeps the project row');
 await page.reload();await stable();await page.locator('.focus-sidebar').waitFor();
 assert(await heading()===name('g1'),'focus not kept after reload');
 assert(!(await rows()).includes(id('a')),'reload shows the whole project');
 await shot('focused-action');
 // The breadcrumb moves the focus up: the project (whole project back), then its folder; the view stays the list.
 await page.locator(`.focus-crumb [data-focus-crumb="project:${id('p')}"]`).click();await row('a').waitFor();
 {const f=JSON.parse(await page.evaluate(()=>localStorage.getItem('gtd-focus')));assert(f.kind==='project'&&f.id===id('p')&&!f.task&&await heading()===name('p'),'[crumb] project level: '+JSON.stringify(f));}
 await page.locator(`.focus-crumb [data-focus-crumb="folder:${id('root')}"]`).click();await page.waitForFunction(r=>location.hash===`#/folder/${r}`,id('root'));
 {const f=JSON.parse(await page.evaluate(()=>localStorage.getItem('gtd-focus')));assert(f.kind==='folder'&&f.id===id('root')&&await page.locator('.focus-away').count()===0,'[crumb] folder level: '+JSON.stringify(f));}
 await shot('crumb-folder');console.log('PASS [crumb] the focus breadcrumb moves the focus up to the project and the folder');
 await navigate(`#/project/${id('p')}`);await page.locator('#focus-start').click();await sub('g1').click();await row('a').waitFor({state:'detached'});await page.locator('#focus-start').click();await page.locator('#focus-start').waitFor({state:'detached'});
 // Leave: everything comes back.
 await page.locator('#focus-exit').click();await page.locator('.focus-sidebar').waitFor({state:'detached'});
 await page.locator('.sidebar [data-view="inbox"]').waitFor();await row('a').waitFor();
 assert(await heading()===name('p'),'title after leaving');
 // Another project in the same folder (⌘K, a link): the focus moves to it. 2026-11-14 the user found focus silently ending.
 await page.locator('#focus-start').click();await page.locator('.focus-sidebar').waitFor();
 await navigate(`#/project/${id('q')}`);await row('other').waitFor();
 assert(await page.locator('.focus-sidebar').count()===1&&await page.locator('.focus-away').count()===0,'focus did not follow to a project in the same folder');
 assert(JSON.parse(await page.evaluate(()=>localStorage.getItem('gtd-focus'))).id===id('q'),'stored focus is not the new project');
 assert(await page.locator('.focus-sidebar [data-focus-sub=""]').innerText().then(x=>x.includes(name('q'))),'focus sidebar does not show the new project');
 // Somewhere outside: focus stays on, the sidebar says so and leads back.
 await navigate('#/inbox');await page.locator('.focus-away').waitFor();
 assert(await page.locator('.focus-sidebar').count()===1&&await page.locator('.sidebar [data-view="inbox"]').count()===0,'focus ended outside');
 assert((await page.locator('.focus-away').innerText()).includes('已離開專注範圍'),'away notice text');
 assert(await page.locator('[data-focus-view][aria-pressed="true"]').count()===0,'a focus view looks current while away');
 await shot('focus-away');
 await page.locator('#focus-back').click();await row('other').waitFor();
 assert(await page.locator('.focus-away').count()===0&&await heading()===name('q'),'back to focus');
 await page.locator('#focus-exit').click();await page.locator('.focus-sidebar').waitFor({state:'detached'});
 assert(!await page.evaluate(()=>localStorage.getItem('gtd-focus')),'focus still stored');
 // Two projects outside any folder are one place too: the focus follows between them.
 await navigate(`#/project/${id('top1')}`);await row('top1a').waitFor();await page.locator('#focus-start').click();await page.locator('.focus-sidebar').waitFor();
 await navigate(`#/project/${id('top2')}`);await row('top2a').waitFor();
 assert(await page.locator('.focus-away').count()===0&&JSON.parse(await page.evaluate(()=>localStorage.getItem('gtd-focus'))).id===id('top2'),'focus did not follow between projects outside any folder');
 await page.locator('#focus-exit').click();await page.locator('.focus-sidebar').waitFor({state:'detached'});
 // Views in focus (list, timeline, calendar, places): switching keeps focus; calendar and places show only the focused project.
 {const d=new Date();d.setDate(d.getDate()+1);const tomorrow=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}T17:00`;
  const extra=[create('task','due-p',{location:{kind:'project',id:id('p')},rank:'Z',dueAt:tomorrow}),create('task','due-q',{location:{kind:'project',id:id('q')},rank:'Z',dueAt:tomorrow}),create('task','due-g',{location:{kind:'task',id:id('g1')},rank:'Z',dueAt:tomorrow}),create('tag','spot',{kind:'place',status:'active'}),{op:'tagAdd',taskId:id('due-p'),tagId:id('spot')},{op:'tagAdd',taskId:id('due-q'),tagId:id('spot')}];
  const r=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0001.focus`,payload:{v:1,ops:extra}}]})});assert(r.ok,`extra ${r.status}`);await stable();
  await navigate(`#/project/${id('p')}`);await row('a').waitFor();await page.locator('#focus-start').click();await page.locator('.focus-sidebar').waitFor();
  const views=page.locator('.focus-views'),pressed=()=>views.locator('[aria-pressed="true"]').getAttribute('data-focus-view');
  assert(await pressed()==='list','[views] list pressed');
  await views.locator('[data-focus-view="timeline"]').click();await page.waitForFunction(p=>location.hash===`#/timeline/scope/project/${p}`,id('p'));await stable();
  assert(await page.locator('.focus-sidebar').count()===1&&await pressed()==='timeline','[views] timeline keeps focus');await shot('focus-timeline');
  assert(await page.locator('#clear-perspective-scope').count()===0&&await page.locator('.scope-chip').count()===1,'[views] the scope chip on the focus scope is a label, nothing to clear');
  // A parent action picked in the focus sidebar narrows the timeline to it and what is under it.
  {const main=page.locator('main');await page.waitForFunction(n=>document.querySelector('main')?.innerText.includes(n),name('due-p'));
   await sub('g1').click();await page.waitForFunction(([p,g])=>location.hash===`#/timeline/scope/project/${p}/in/${g}`,[id('p'),id('g1')]);await stable();
   await page.waitForFunction(n=>document.querySelector('main')?.innerText.includes(n),name('due-g'));
   assert(!(await main.innerText()).includes(name('due-p')),'[views] a focused parent action keeps the rest of the project off the timeline');
   assert((await page.locator('#new-task').getAttribute('placeholder')).includes(name('g1')),'[views] the add row names the parent action');
   assert(await page.locator('.focus-sidebar').count()===1&&await pressed()==='timeline','[views] picking a level keeps focus on the timeline');await shot('focus-timeline-parent');
   await sub('').click();await page.waitForFunction(p=>location.hash===`#/timeline/scope/project/${p}`,id('p'));await stable();}
  await views.locator('[data-focus-view="calendar"]').click();await page.waitForFunction(()=>location.hash.startsWith('#/calendar'));await stable();
  assert(await page.locator('.focus-sidebar').count()===1&&await pressed()==='calendar','[views] calendar keeps focus');
  await page.locator(`[data-row="${id('due-p')}"]`).waitFor();assert(await page.locator(`[data-row="${id('due-q')}"]`).count()===0,'[views] calendar shows only the focused project');
  {const where=await page.locator(`[data-row="${id('due-g')}"] .task-location`).allInnerTexts();assert(where[0]?.trim()===name('p')&&where[1]?.trim()===name('g1'),'[row-project] a subtask row names its project, then its parent: '+JSON.stringify(where));}
  await shot('focus-calendar');
  // The project name on a row goes to the project; the parent's name opens the parent there.
  {const where=page.locator(`[data-row="${id('due-g')}"] .task-location`);await where.nth(0).click();await page.waitForFunction(p=>location.hash===`#/project/${p}`,id('p'));
   await views.locator('[data-focus-view="calendar"]').click();await where.nth(1).waitFor();await where.nth(1).click();
   await page.waitForFunction(([p,g])=>location.hash===`#/project/${p}/task/${g}`,[id('p'),id('g1')]);
   console.log('PASS [row-goto] a row\'s project name opens the project, its parent name opens the parent in the project');
   await views.locator('[data-focus-view="calendar"]').click();await page.waitForFunction(()=>location.hash.startsWith('#/calendar'));await stable();}
  await views.locator('[data-focus-view="places"]').click();await page.waitForFunction(()=>location.hash.startsWith('#/places'));await stable();
  const placesText=await page.locator('main').innerText();assert(placesText.includes(name('due-p'))&&!placesText.includes(name('due-q')),'[views] places show only the focused project');
  // Breadcrumb from the calendar with an action open: the focus widens, the calendar stays, the address drops the action.
  await navigate(`#/calendar/task/${id('due-p')}`);await stable();await page.locator(`.focus-crumb [data-focus-crumb="folder:${id('root')}"]`).click();
  await page.waitForFunction(()=>location.hash==='#/calendar');await page.locator(`[data-row="${id('due-q')}"]`).waitFor();
  assert(JSON.parse(await page.evaluate(()=>localStorage.getItem('gtd-focus'))).kind==='folder','[crumb-calendar] focus moved to the folder');
  // Breadcrumb when the timeline is already on that scope (no address change): the sidebar still follows.
  await navigate(`#/project/${id('p')}`);await row('a').waitFor();await page.locator('#focus-start').click();await page.locator('#focus-start').waitFor({state:'detached'});
  await navigate(`#/timeline/scope/folder/${id('root')}`);await page.locator('.focus-away').waitFor();
  await page.locator(`.focus-crumb [data-focus-crumb="folder:${id('root')}"]`).click();await page.locator('.focus-away').waitFor({state:'detached'});
  assert(await page.locator(`.focus-sidebar [data-view="project:${id('q')}"]`).count()===1,'[crumb-same] sidebar did not follow the new focus');
  console.log('PASS [crumb-views] breadcrumb from the calendar clears the open action; on an unchanged timeline address the sidebar still follows');
  await navigate(`#/project/${id('p')}`);await row('a').waitFor();await page.locator('#focus-start').click();await page.locator('#focus-start').waitFor({state:'detached'});
  await views.locator('[data-focus-view="list"]').click();await row('a').waitFor();assert(await heading()===name('p')&&await page.locator('.focus-sidebar').count()===1,'[views] back to the list, still focused');
  await page.locator('#focus-exit').click();await page.locator('.focus-sidebar').waitFor({state:'detached'});
  console.log('PASS [focus-views] list, timeline, calendar and places stay in focus, filtered to it');}
 // A folder focuses too: its subfolders and projects stay in reach, everything else steps aside.
 await navigate(`#/folder/${id('root')}`);await row('a').waitFor();await page.locator('#focus-start').click();await page.locator('.focus-sidebar').waitFor();
 for(const key of [`folder:${id('root')}`,`folder:${id('sub')}`,`project:${id('p')}`,`project:${id('q')}`,`project:${id('s')}`])assert(await page.locator(`.focus-sidebar [data-view="${key}"]`).count()===1,`folder focus lacks ${key}`);
 assert(await page.locator(`.sidebar [data-view="project:${id('r')}"]`).count()===0&&await page.locator(`.sidebar [data-view="folder:${id('outside')}"]`).count()===0,'outside folder still in sidebar');
 assert(await page.locator('.sidebar [data-view="inbox"]').count()===0,'inbox entry during folder focus');
 await shot('focused-folder');
 // The timeline scoped to a project inside the folder keeps the folder focus.
 await navigate(`#/timeline/scope/project/${id('s')}`);await stable();
 assert(await page.locator('.focus-sidebar').count()===1&&await page.locator('.focus-away').count()===0,'folder focus lost on a timeline inside the folder');
 // Clicking the scoped project again in the sidebar goes back to the folder scope, not to everything.
 await page.locator(`.focus-sidebar [data-view="project:${id('s')}"]`).click();
 await page.waitForFunction(f=>location.hash===`#/timeline/scope/folder/${f}`,id('root'));await stable();
 assert(await page.locator('.focus-away').count()===0,'[timeline-unscope] toggling the project off left the focus');
 const cells=(await page.locator('main').innerText()).split(/\n|›/).map(x=>x.trim());
 assert(!cells.includes(name('r'))&&cells.includes(name('p')),'[timeline-unscope] timeline should keep the focused folder and leave out the rest: '+cells.filter(x=>x.includes(unique)).join(' | '));await shot('timeline-unscope');
 console.log('PASS [timeline-unscope] clicking the scoped project again keeps the timeline in the focused folder');
 await navigate(`#/folder/${id('root')}`);await row('a').waitFor();
 // Opening a project inside keeps the folder focus and offers focusing on that project.
 await page.locator(`.focus-sidebar [data-view="project:${id('p')}"]`).click();await row('d1').waitFor();
 assert(await page.locator('.focus-sidebar').count()===1,'folder focus ended inside the folder');
 await page.locator('#focus-start').click();await sub('g1').waitFor();
 assert(await page.locator(`.focus-sidebar [data-view="project:${id('q')}"]`).count()===0,'project focus still lists the folder');
 await page.locator('#focus-exit').click();await page.locator('.focus-sidebar').waitFor({state:'detached'});
 // Phone width: the drawer shows the same focused sidebar.
 await navigate(`#/project/${id('p')}`);await row('a').waitFor();await page.locator('#focus-start').click();await page.locator('.focus-sidebar').waitFor();
 await setViewport(page,{width:390,height:844});await page.locator('#open-menu').click();await page.locator('.focus-banner').waitFor();await shot('mobile-drawer');
 const exit=await page.locator('#focus-exit').boundingBox();assert(exit&&exit.width>=32&&exit.height>=32,`exit target ${JSON.stringify(exit)}`);
 assert(!errors.length,`page errors: ${errors.join('; ')}`);
 console.log(JSON.stringify({ok:true,screenshots},null,1));
}finally{await browser.close();}
