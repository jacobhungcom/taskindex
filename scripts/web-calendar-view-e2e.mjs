import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('CalendarView e2e requires a local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`calendar-view-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=name=>`${unique}-${name}`;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const bundled=await build({entryPoints:['src/core/state.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {replay}=await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1280,height:1000},colorScheme:'light',timezoneId:'Asia/Taipei'});
await context.addInitScript(()=>{localStorage.setItem('gtd-lang','zh-TW');if(!localStorage.getItem('gtd-mobile-pinned'))localStorage.setItem('gtd-mobile-pinned','forecast');for(const key of ['gtd-sidebar-hidden','gtd-inspector-hidden'])if(localStorage.getItem(key)===null)localStorage.setItem(key,'false');});
const page=await context.newPage(),files=[],errors=[];page.on('pageerror',error=>errors.push(error.message));
const strip=key=>page.locator(`.calendar-view-strip [data-calendar-view-filter="${key}"]`),row=name=>page.locator(`[data-row="${id(name)}"]`);
const ownRows=()=>page.locator(`.calendar-view-results [data-row^="${unique}-"]`);
const count=async key=>Number(await strip(key).locator('small').textContent()||0);
const goto=async hash=>{await page.evaluate(hash=>location.hash=hash,hash);await page.waitForFunction(hash=>location.hash===hash,hash);await page.locator('.calendar-view-strip').waitFor();};
const showCalendar=async()=>{if(!await page.locator('.calendar-view-month').isVisible())await page.locator('#calendar-view-month-toggle').click();await page.locator('.calendar-view-month').waitFor({state:'visible'});};
const showDay=async day=>{
 await showCalendar();
 for(let step=0;step<24;step++){
  // Adjacent month dates are also real, selectable dates.
  if(await page.locator(`[data-calendar-view-day="${day}"]`).count())return;
  const shown=await page.locator('[data-calendar-view-day]:not(.outside)').first().getAttribute('data-calendar-view-day');
  await page.locator(`[data-calendar-view-month="${shown.slice(0,7)<day.slice(0,7)?1:-1}"]`).click();
 }
 throw new Error(`calendar did not reach ${day}`);
};
const shot=async name=>{if(await page.locator('#toast-close').isVisible())await page.locator('#toast-close').click();const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});files.push(path);};
const only=async name=>{await row(name).waitFor();assert(await ownRows().count()===1,`filter contains other fixture tasks: ${name}`);};
// Match by exact task text rather than a stale DOM handle after a full redraw.
const addedRow=name=>page.locator('.task-row').filter({has:page.locator('.task-open strong').filter({hasText:`${unique} ${name}`})});
const add=async(name,entry='list')=>{
 if(entry==='keyboard'){await page.evaluate(()=>document.activeElement?.blur());await page.keyboard.press('n');}
 else if(entry==='mobile')await page.locator('[data-mobile-action="new"]').click();
 else if(entry==='inbox'){await page.locator('[data-mobile-action="new"]').click();await page.locator('#capture-target').click();await page.locator('[data-capture-target="inbox"]').click();}
 else if(!await page.locator('#new-task').isVisible())await page.locator('[data-quick]').click();
 await page.locator('#new-task').fill(`${unique} ${name}`);await page.locator('#new-task').press('Enter');await page.evaluate(()=>document.activeElement?.blur());if(entry==='inbox'){await page.evaluate(()=>location.hash='#/inbox');await page.waitForFunction(()=>location.hash==='#/inbox');}await addedRow(name).waitFor();return await addedRow(name).getAttribute('data-row');
};
let token;
const state=async()=>{let after=0,all=[];for(;;){const response=await fetch(`${base}/v1/tx?after=${after}&limit=500`,{headers:{Authorization:`Bearer ${token}`}});assert(response.ok,'read transactions failed');const body=await response.json();all.push(...body.transactions);if(!body.hasMore)break;after=body.transactions.at(-1).seq;}return replay(all);};
const due=async(taskId,expected)=>{for(let n=0;n<80;n++){const item=(await state()).entities.task[taskId];if(item&&item.fields.dueAt?.value===expected)return;await page.waitForTimeout(50);}throw Error(`due date not persisted: ${taskId} -> ${expected}`);};
try{
 await page.goto(`${base}/app/#/calendar`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.calendar-view-strip').waitFor();
 assert(await page.evaluate(()=>localStorage.getItem('gtd-mobile-pinned'))==='calendar','legacy mobile pin did not migrate');
 for(const [oldHash,newHash] of [['#/forecast','#/calendar'],['#/forecast/past','#/calendar/past'],['#/forecast/past/task/legacy-id','#/calendar/past/task/legacy-id']]){await page.evaluate(hash=>location.hash=hash,oldHash);await page.waitForFunction(hash=>location.hash===hash,newHash);await page.locator('.calendar-view-strip').waitFor();}
 await goto('#/calendar');
 token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const dates=await page.evaluate(()=>Object.fromEntries([-1,0,1,3,6,7,20].map(offset=>{const date=new Date();date.setDate(date.getDate()+offset);return [offset,`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`];})));
 const before=Object.fromEntries(await Promise.all(['past',dates[0],dates[1],dates[3],'future'].map(async key=>[key,await count(key)])));
 const task=(name,fields)=>({op:'create',entity:'task',id:id(name),fields:{name:`${unique} ${name}`,location:{kind:'inbox'},...fields}});
 const ops=[task('today',{dueAt:`${dates[0]}T17:00`}),task('tomorrow',{dueAt:`${dates[1]}T17:00`}),task('three',{plannedAt:`${dates[3]}T09:00`}),task('twenty',{dueAt:`${dates[20]}T17:00`}),task('past',{dueAt:`${dates[-1]}T17:00`}),task('carried',{plannedAt:`${dates[-1]}T09:00`})];
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.calendarView`,payload:{v:1,ops}}]})});assert(response.ok,`fixture ${response.status}: ${await response.text()}`);
 await row('carried').waitFor();
 for(const [key,increment] of [['past',1],[dates[0],2],[dates[1],1],[dates[3],1],['future',1]])assert(await count(key)===before[key]+increment,`date strip count wrong: ${key}`);
 assert(await strip('').count()===0,'All still occupies the date track');assert(await page.locator('#calendar-view-show-all').isVisible(),'Show All not in page heading');
 assert(await strip(dates[0]).evaluate(el=>getComputedStyle(el).borderWidth)==='0px','date strip still has button borders');
 // The default sidebar is now 252px: 1280px leaves >=600px for the calendarView container.
 // Use a genuinely narrow desktop content area to exercise the collapsed-calendar branch.
 await setViewport(page,{width:1240,height:1000});
 assert(await page.locator('#calendar-view-month-toggle').isVisible(),'narrow content with both panes should offer collapsed calendar');assert(!await page.locator('.calendar-view-month').isVisible(),'narrow content should not squeeze in calendar');
 await strip(dates[1]).click();await only('tomorrow');await shot('1240-both-panes');
 assert((await page.locator('.calendar-view-selection h2').textContent()).includes(`${Number(dates[1].slice(8))} 日`),'selected date title missing');
 await setViewport(page,{width:1280,height:1000});
 await page.locator('#inspector-toggle').click();await page.waitForFunction(()=>!document.querySelector('.detail'));assert(!await page.locator('.calendar-view-month').isVisible(),'wide calendar must start collapsed');await showCalendar();
 const cal=await page.locator('.calendar-view-month').boundingBox(),results=await page.locator('.calendar-view-results').boundingBox();assert(cal&&results&&cal.width<=340&&cal.x>=results.x,'month should be an anchored popover');
 assert(await page.locator('.calendar-view-day').count()===42,'adjacent month cells missing');assert(await page.locator('.calendar-view-day.outside').count()>0,'adjacent dates not styled');assert(await page.locator('.calendar-view-month i.due,.calendar-view-day small').count()===0,'old dots/counts still in calendar');
 assert(await page.locator('.calendar-view-legend').count()===0,'density legend must not occupy the month card');assert(await page.locator('.calendar-view-dot').count()>0,'task dates need month dots');
 await showDay(dates[0]);const today=page.locator(`[data-calendar-view-day="${dates[0]}"]`);assert(await today.getAttribute('aria-current')==='date','today marker missing');assert((await today.getAttribute('aria-label')).includes('計畫'),'calendar count aria-label missing');assert((await today.locator('span').evaluate(el=>getComputedStyle(el).boxShadow))!=='none','today thin circle missing');
 const expectedLoad=n=>n<=0?'0':n===1?'1':n<=3?'2':'3';assert(await today.getAttribute('data-load')===expectedLoad(before[dates[0]]+2),'fixed load scale wrong');
 await showDay(dates[1]);await shot('1280-inspector-closed');
 await page.reload();await only('tomorrow');assert(await strip(dates[1]).getAttribute('aria-pressed')==='true','reload lost date selection');assert(await page.locator('.rail-item[data-view="calendar"]').getAttribute('aria-current')==='page','rail lost calendarView highlight');
 await strip(dates[1]).click();await row('carried').waitFor();assert(await ownRows().count()===6,'second click did not clear filter');
 await strip('past').click();await only('past');assert(await page.locator('.calendar-view-selection h2').textContent()==='過去','range title wrong');
 await showDay(dates[-1]);await page.locator(`[data-calendar-view-day="${dates[-1]}"]`).click();await only('past');assert(await page.evaluate(()=>location.hash)===`#/calendar/${dates[-1]}`,'past original date lost');
 await strip('future').click();await only('twenty');assert(await page.locator('.calendar-view-selection h2').textContent()==='未來','future title wrong');
 await showDay(dates[20]);await page.locator(`[data-calendar-view-day="${dates[20]}"]`).click();await only('twenty');
 await row('twenty').locator('.task-open').click();await page.waitForFunction(hash=>location.hash===hash,`#/calendar/${dates[20]}/task/${id('twenty')}`);await page.reload();await only('twenty');await page.locator('#detail-name').waitFor();assert(await page.locator('#detail-name').inputValue()===`${unique} twenty`,'open task did not survive reload');
 await goto('#/calendar');await strip(dates[0]).click();await row('carried').waitFor();assert(await ownRows().count()===2,'today missing carried plan');
 // English date/range titles, actions, quantities and year-first month label.
 await switchLanguage();await page.getByRole('navigation',{name:'Calendar Dates',exact:true}).waitFor();assert(await page.locator('.calendar-view-month-heading strong').textContent()===new Intl.DateTimeFormat('en-US',{year:'numeric'}).format(new Date(`${dates[0]}T12:00`))+' '+new Intl.DateTimeFormat('en-US',{month:'long'}).format(new Date(`${dates[0]}T12:00`)),'English month must have year first');assert((await strip('past').textContent()).startsWith('Past'),'English past missing');assert(await page.locator('.calendar-view-legend').count()===0,'English month must also omit density legend');await page.getByRole('button',{name:'Show All',exact:true}).waitFor();assert((await page.locator('.calendar-view-selection h2').textContent()).includes('('),'English selected date missing');await switchLanguage();
 // All creation entry points go through the same form and persist dueAt.
 await goto(`#/calendar/${dates[20]}`);const selectedId=await add('new-selected');await due(selectedId,`${dates[20]}T17:00`);assert(await page.evaluate(()=>location.hash)===`#/calendar/${dates[20]}`,'new action lost selected date');
 await page.keyboard.press('z');await addedRow('new-selected').waitFor({state:'detached'});await page.keyboard.press('Shift+Z');await addedRow('new-selected').waitFor();await due(selectedId,`${dates[20]}T17:00`);
 await goto(`#/calendar/${dates[0]}`);const todayId=await add('new-today','keyboard');await due(todayId,`${dates[0]}T17:00`);
 await goto('#/calendar/future');const futureId=await add('new-future');await due(futureId,`${dates[7]}T17:00`);assert(await page.evaluate(()=>location.hash)==='#/calendar/future','future creation lost range');
 await goto('#/calendar');const allId=await add('new-all');await due(allId,`${dates[0]}T17:00`);
 await goto('#/calendar/past');const pastId=await add('new-from-past');await due(pastId,`${dates[0]}T17:00`);assert(await page.evaluate(()=>location.hash)===`#/calendar/${dates[0]}`,'past creation did not switch to today');
 // Mobile rail auto-reveals selected date; full redraws preserve a manual horizontal position.
 if(await page.locator('#calendar-view-month-toggle').isVisible()&&await page.locator('#calendar-view-month-toggle').getAttribute('aria-expanded')==='true')await page.locator('#calendar-view-month-toggle').click();
 await goto(`#/calendar/${dates[6]}`);await setViewport(page,{width:390,height:844});await page.locator('.mobile-bar').waitFor();
 assert(!await page.locator('.calendar-view-month').isVisible(),'mobile calendar starts expanded');assert(await page.locator('[data-mobile-tab="calendar"]').getAttribute('aria-current')==='page','mobile tab lost calendarView highlight');
 await page.waitForFunction(day=>{const el=document.querySelector(`.calendar-view-strip [data-calendar-view-filter="${day}"]`),r=el?.getBoundingClientRect(),p=el?.parentElement.getBoundingClientRect();return r&&p&&r.left>=p.left&&r.right<=p.right;},dates[6]);
 await page.locator('.calendar-view-strip').evaluate(el=>el.scrollLeft=0);const scroll=await page.locator('.calendar-view-strip').evaluate(el=>el.scrollLeft);await page.locator('#calendar-view-month-toggle').click();assert(Math.abs(await page.locator('.calendar-view-strip').evaluate(el=>el.scrollLeft)-scroll)<2,'redraw lost track scroll');
 await page.locator('.calendar-view-month').waitFor();assert(await page.locator('.calendar-view-day').first().evaluate(el=>el.getBoundingClientRect().height)>=44,'mobile day target too small');
 await page.locator('.calendar-view-month').scrollIntoViewIfNeeded();const calendar=await page.locator('.calendar-view-month').boundingBox(),toolbar=await page.locator('.mobile-bar').boundingBox();assert(calendar&&toolbar&&calendar.y+calendar.height<=toolbar.y,'calendar hidden behind mobile toolbar');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile horizontal overflow');
 await page.locator('#calendar-view-month-toggle').click();await goto(`#/calendar/${dates[1]}`);const mobileId=await add('new-mobile','mobile');await due(mobileId,`${dates[1]}T17:00`);
 await page.locator('.content').evaluate(el=>el.scrollTop=0);await shot('390');
 const inboxId=await add('new-inbox','inbox');assert(await page.evaluate(()=>location.hash)==='#/inbox','forced inbox did not navigate');for(let n=0;n<80;n++){const item=(await state()).entities.task[inboxId];if(item){assert(item.fields.dueAt===undefined,'forced inbox inherited calendarView due date');break;}if(n===79)throw Error('forced inbox did not persist');await page.waitForTimeout(50);}
 await goto('#/calendar/past');await page.reload();await row('past').waitFor();assert(!await page.locator('.calendar-view-month').isVisible(),'mobile reload should collapse calendar');
 await goto('#/calendar/2099-01-01');assert(await page.locator('.calendar-view-results [data-row]').count()===0,'empty date contains tasks');await page.locator('.calendar-view-results .empty').waitFor();
 assert(errors.length===0,`browser errors: ${errors.join('; ')}`);
 console.log(`PASS web-calendar-view-e2e: B track/calendar, fixed quantity scale, content width, dates/ranges/reload/task URL, English, creation due dates (day/today/future/all/past/mobile), undo/redo, forced Inbox, mobile scroll/targets/clearance\nSCREENSHOTS\n${files.join('\n')}`);
}catch(error){const path=join(tmpdir(),`${unique}-failure.png`);await page.screenshot({path,fullPage:true}).catch(()=>{});console.error('FAILURE SCREENSHOT',path);throw error;}finally{await browser.close();}

// Language moved to Settings; return to the same view/task for the original assertions.
async function switchLanguage(){
 const previousHash=await page.evaluate(()=>location.hash),infoOpen=await page.locator('#entity-info[aria-pressed="true"]').count()>0;
 await page.evaluate(()=>location.hash='#/settings');
 await page.locator('#language-switch').click();
 if(previousHash!=='#/settings'){
  await page.evaluate(hash=>location.hash=hash,previousHash);
  await page.locator('.settings-page').waitFor({state:'detached'});if(infoOpen)await page.locator('#entity-info').click();
 }
}
