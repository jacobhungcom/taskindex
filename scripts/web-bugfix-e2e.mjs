import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const shotDir=join(tmpdir(),'gtd-bugfix-shots');
import { createServer } from 'node:http';
const base=process.env.BASE_URL??'http://127.0.0.1:8797',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw Error('Local only');
if(!password)throw Error('Set WEB_PASSWORD');
const unique=`bugs-${Date.now()}`,id=n=>unique+'-'+n,assert=(v,m)=>{if(!v)throw Error(m);};
await mkdir(shotDir,{recursive:true});
const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date()),compact=date.replaceAll('-','');
const server=createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/calendar'});res.end(`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:${unique}\r\nSUMMARY:Calendar team meeting\r\nDTSTART;TZID=Asia/Taipei:${compact}T090000\r\nDURATION:PT1H\r\nEND:VEVENT\r\nEND:VCALENDAR`);});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1880,height:1000},timezoneId:'Asia/Taipei',colorScheme:'light'});
await context.addInitScript(()=>{if(!localStorage.getItem('gtd-lang'))localStorage.setItem('gtd-lang','en');});
const page=await context.newPage();page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
const stable=async()=>{await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));};
const go=async hash=>{await page.evaluate(h=>location.hash=h,hash);await stable();};
const shot=async(name)=>{await page.screenshot({path:join(shotDir,`${name}.png`)});};
try{
 await page.goto(base+'/app/');await page.locator('#username').fill('owner');await page.locator('#password').fill(password);await page.locator('form button[type=submit]').click();await stable();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const api=async(path,method='GET',body)=>{const r=await fetch(base+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});assert(r.ok,`${path} ${r.status}`);return r;};
 const create=(entity,n,fields={})=>({op:'create',entity,id:id(n),fields:{name:`${n} ${unique}`,...fields}});
 const task=(n,p,rank)=>create('task',n,{location:{kind:'project',id:id(p)},rank,dueAt:date+'T17:00'});
 await api('/v1/tx','POST',{transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.bugs`,payload:{v:1,ops:[
 create('folder','Root',{rank:'A'}),create('folder','Personal',{parentId:id('Root'),rank:'A'}),create('folder','Studio',{parentId:id('Personal'),rank:'B'}),create('folder','Life',{parentId:id('Root'),rank:'B'}),
 create('project','P1',{folderId:id('Personal'),rank:'A'}),create('project','P2',{folderId:id('Personal'),rank:'Z'}),create('project','P3',{folderId:id('Studio'),rank:'A'}),create('project','P4',{folderId:id('Life'),rank:'B'}),
 task('One','P1','A'),task('Two','P2','B'),task('Three','P3','C'),task('Four','P4','D'),create('tag','Home'),
 create('perspective','Focus',{rules:{match:'all',conditions:[{type:'folder',id:id('Root')}]},display:{group:'project',sort:'outline'}}),
 create('perspective','FlagFocus',{rules:{match:'all',conditions:[{type:'flagged',value:true},{type:'tag',id:id('Home')}]},display:{group:'project'}}),
 ]}}]});
 await api('/v1/calendars','POST',{name:unique,url:`http://127.0.0.1:${server.address().port}/events.ics`,color:'#64748B'});
 await page.reload();await stable();
 // B14: grouping stops one level below the scoped folder, with nested subtree headings.
 await go(`#/views/${id('Focus')}`);await page.reload();await stable();await page.locator(`[data-perspective-group="${id('P4')}"]`).waitFor();
 const headings=page.locator('.task-list .folder-group-heading');
 const titles=await headings.allTextContents();assert(titles.filter(s=>s.includes('Personal')).length===1,'B14 duplicate Personal heading');assert(!titles.some(s=>s.includes('Root')),'B14 scope root repeated');
 assert((await page.locator('.task-list [data-perspective-group]').evaluateAll(els=>els.map(e=>e.dataset.perspectiveGroup))).join(',')===[id('P1'),id('P3'),id('P2'),id('P4')].join(','),'B14 wrong preorder');
 await shot('B14-tree-groups-1880');const perspectiveAdd=page.locator('#new-task');await perspectiveAdd.fill(unique+' folder-perspective');await perspectiveAdd.press('Enter');await stable();assert(await page.locator('[data-row]').filter({hasText:unique+' folder-perspective'}).count()===1,'B10 folder perspective create disappeared');
 assert(!(await page.locator('.foldall.inlist').textContent()).includes('Subtasks'),'B8 perspective says subtasks');await shot('B8-perspective-groups-1880');
 // B15: scope and current page are distinguishable, even after selecting a tree scope.
 await page.locator(`[data-view="folder:${id('Personal')}"]`).click();await stable();assert(await page.locator('.sidebar .active').count()===1,'B15 two active pages');assert(await page.locator('.sidebar .scope-mark').count()===1,'B15 missing distinct scope');await shot('B15-single-current-1880');
 await go(`#/folder/${id('Root')}`);
 assert(!(await page.locator('.foldall.inlist').textContent()).includes('Subtasks'),'B8 folder says subtasks');await shot('B8-folder-groups-1880');
 // B7: the top input names where a new task goes. A folder with several projects shows the destination as
 // "Add to: <project>" (the first project, changeable) since 9b706cd; it used to fall back to the inbox.
 {const destination=await page.locator('#scope-destination').textContent();assert(destination.includes('Add to:')&&destination.includes('P1'),`B7 top destination not explicit: ${destination}`);}
 // Picking another project in the destination sends the new task there (groups no longer have their own inputs).
 const group=page.locator(`[data-folder-group="${id('P3')}"]`);await page.locator('#scope-destination').click();await page.locator(`[data-scope-destination="${id('P3')}"]`).click();await page.locator('#new-task').fill(unique+' project-add');await page.locator('#new-task').press('Enter');await stable();assert((await group.textContent()).includes(unique+' project-add'),'B7 task did not remain in project');await shot('B7-project-add-1880');
 await page.locator(`[data-task="${id('Three')}"]`).click();await stable();assert(!(await page.locator('.sub-row').textContent()).includes('Studio'),'B9 header followed selected task');await shot('B9-folder-header-1880');
 // B11 all four entity info buttons toggle and Escape closes.
 for(const [kind,n] of [['project','P1'],['folder','Root'],['tag','Home'],['perspective','Focus']]){
  await go(`#/${kind}/${id(n)}`);const button=page.locator('#entity-info');await button.click();assert(await button.getAttribute('aria-pressed')==='true','B11 not pressed '+kind);await button.click();assert(await button.getAttribute('aria-pressed')==='false','B11 not toggled '+kind);await button.click();await page.keyboard.press('Escape');assert(await button.getAttribute('aria-pressed')==='false','B11 Escape '+kind);
 }
 await page.locator('#entity-info').click();await shot('B11-info-toggle-1880');await page.keyboard.press('ControlOrMeta+k');await page.locator('#palette-search').waitFor();await page.keyboard.press('Escape');assert(await page.locator('#entity-info').getAttribute('aria-pressed')==='true','B11 Escape closed info behind command palette');await page.keyboard.press('Escape');
 // B13 + resides next to the tree fold controls and has no visible text.
 const plus=page.locator('.tree-tools #create-menu');assert(await plus.count()===1&&!(await plus.textContent()).trim(),'B13 plus not icon only');assert(await plus.getAttribute('title')==='New Project','B13 tooltip');await plus.click();assert(await page.locator('[data-create="folder"]').isVisible(),'B13 folder menu missing');await shot('B13-tree-add-1880');await plus.click();
 // B10 desktop and mobile use the same defaults; inspect transaction effects too.
 const log=async()=>{const data=await(await api('/v1/tx?after=0&limit=500')).json();return data.transactions.flatMap(tx=>tx.payload.ops??[]);};
 for(const [hash,n] of [['#/flagged','flagged'],[`#/tag/${id('Home')}`,'tag'],[`#/views/${id('FlagFocus')}`,'perspective'],['#/calendar','calendar']]){
  await go(hash);if(n==='calendar')await page.locator('.calendar-view-add').click();const input=page.locator('#new-task');await input.fill(unique+' '+n);await input.press('Enter');await stable();assert(await page.locator('[data-row]').filter({hasText:unique+' '+n}).count()===1,'B10 missing '+n);const ops=await log(),op=ops.find(o=>o.op==='create'&&o.fields?.name===unique+' '+n);assert(op,'B10 persisted '+n);
  if(n==='flagged'||n==='perspective')assert(op.fields.flagged===true,'B10 flag');if(n==='calendar')assert(op.fields.dueAt===date+'T17:00','B10 due');if(n==='tag'||n==='perspective')assert(ops.some(o=>o.op==='tagAdd'&&o.taskId===op.id&&o.tagId===id('Home')),'B10 tag');
  await shot('B10-'+n+'-1880');
 }
 await go(`#/tag/${id('Home')}`);await page.reload();await stable();assert((await page.locator('#new-task').getAttribute('placeholder')).includes('Home'),'B10 tag deep-link reload lost creation context');
 // B1–B6: English editor at reported desktop size, with a nonempty preview.
 await go(`#/views/${id('Focus')}`);await page.locator('#entity-info').click();await page.locator(`[data-edit-perspective="${id('Focus')}"]`).click();
 const dialog=page.locator('.perspective-rule-dialog');await dialog.waitFor();
 assert(await dialog.evaluate(el=>el.getBoundingClientRect().right<=innerWidth&&el.scrollWidth<=el.clientWidth),'B1 editor overflow');assert(await page.locator('#perspective-save').evaluate(el=>el.getBoundingClientRect().right<=innerWidth),'B1 save clipped');
 assert(await page.locator('#perspective-name').evaluate(el=>el.getBoundingClientRect().width>=el.parentElement.clientWidth-8),'B2 name narrow');
 assert(await page.locator('#perspective-name').getAttribute('autocomplete')==='off'&&await page.locator('#perspective-name').getAttribute('data-lpignore')==='true'&&await page.locator('#perspective-name').getAttribute('data-1p-ignore')!==null,'B3 password managers');
 assert(await page.locator('[data-perspective-icon] small').count()===0,'B4 truncated labels');assert(await page.locator('[data-perspective-icon]').first().getAttribute('title'),'B4 tooltip absent');
 const height=await page.locator('.perspective-preview .task-row').first().evaluate(el=>el.getBoundingClientRect().height);assert(height<=54,'B5 loose preview '+height);
 for(const n of [1,2,3,4,5])await shot(`B${n}-perspective-editor-1880`);
 await page.locator('[data-pe-remove="0"]').click();assert(await page.locator('.rule-group-header').count()===1,'B6 missing internal header');assert(await page.locator('.rule-group').evaluate(el=>el.getBoundingClientRect().height)<130,'B6 empty group too tall');await shot('B6-empty-conditions-1880');await page.locator('#cancel-perspective').click();
 // B0/B12 calendar label width and tick separation across all zooms.
 await go('#/timeline');await page.locator('.timeline-event').first().waitFor();
 for(const z of ['day','week','month','quarter']){
  await page.locator(`[data-timeline-zoom="${z}"]`).click();await stable();await page.locator('#timeline-today').click();await page.waitForFunction(()=>!document.querySelector('.timeline-toolbar')?.textContent.includes('Loading'));await page.locator('.timeline-event-label').first().waitFor();
  const ticks=await page.locator('.timeline-days>span').evaluateAll(els=>els.filter(e=>e.textContent.trim()).map(e=>e.getBoundingClientRect().x));assert(ticks.every((x,i)=>!i||x-ticks[i-1]>=55),'B12 overlapping ticks '+z);
  const label=page.locator('.timeline-event-label').first();assert(await label.evaluate(el=>el.getBoundingClientRect().width)>=100,'B0 narrow event');await shot('B12-'+z+'-1880');if(z==='month')await shot('B0-month-event-1880');
 }
 await setViewport(page,{width:390,height:844});await page.locator('[data-timeline-zoom="day"]').click();await stable();await page.locator('#timeline-today').click();await shot('B12-day-390');
 await go('#/flagged');await page.locator('[data-mobile-action="new"]').click();await page.locator('#new-task').fill(unique+' mobile');await page.locator('#new-task').press('Enter');await stable();await page.evaluate(()=>document.activeElement?.blur());assert(await page.locator('[data-row]').filter({hasText:unique+' mobile'}).count()===1,'B10 mobile defaults');await shot('B10-flagged-390');
 await page.evaluate(()=>localStorage.setItem('gtd-lang','zh-TW'));await page.reload();await stable();await go(`#/folder/${id('Root')}`);assert((await page.locator('#scope-destination').textContent()).includes('加到：'),'Chinese locale did not persist');await shot('B7-folder-390-zh');
 assert(!errors.length,errors.join('; '));console.log('PASS web-bugfix-e2e B0–B15; screenshots '+shotDir);
}finally{await browser.close();await new Promise(r=>server.close(r));}
