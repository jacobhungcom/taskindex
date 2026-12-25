import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { revealLibrary, revealView, revealTarget } from './sidebar-test-helpers.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base=process.env.BASE_URL??'http://127.0.0.1:8787';
if(!['localhost','127.0.0.1'].includes(new URL(base).hostname))throw new Error('Inspector e2e requires localhost');
const password=process.env.WEB_PASSWORD;if(!password)throw new Error('Set WEB_PASSWORD');
const unique=`inspector-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:'light',reducedMotion:'reduce'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','en'));
const page=await context.newPage(),shots=[];
const assert=(value,message)=>{if(!value)throw new Error(message);};
const waitValue=(selector,value)=>page.waitForFunction(({selector,value})=>document.querySelector(selector)?.value.replace(' ','T')===value,{selector,value});
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});shots.push(path);};
try{
 await page.goto(`${base}/app/`);await shot('login');await page.getByLabel('Username',{exact:true}).fill('owner');await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Log In',exact:true}).click();await page.locator('.topbar').waitFor();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const ids=Object.fromEntries(['folder','project','tag','child','task'].map(k=>[k,`${unique}-${k}`]));
 const create=(entity,id,fields)=>({op:'create',entity,id,fields});
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.inspector`,payload:{v:1,ops:[create('folder',ids.folder,{name:'Personal Projects'}),create('project',ids.project,{name:'GTD Interface Review',folderId:ids.folder}),create('tag',ids.tag,{name:'Locations'}),create('tag',ids.child,{name:'Library',parentId:ids.tag}),create('task',ids.task,{name:'Review the next release',location:{kind:'project',id:ids.project},note:'Review the calendar and keyboard navigation.\nApp: things:///show?id=demo-task'}),{op:'tagAdd',taskId:ids.task,tagId:ids.child}]}}]})});assert(response.ok,`Seed ${response.status}`);
 await page.reload();await page.locator(`[data-view="project:${ids.project}"]`).waitFor();await page.locator(`[data-view="project:${ids.project}"]`).click();await page.locator(`[data-row="${ids.task}"] .task-open`).click();
 await page.locator('#add-estimate').click();await page.locator('#duration-15').click();await waitValue('#estimate','15');
 assert(await page.locator('.note-link').getAttribute('href')==='things:///show?id=demo-task','app link missing');
 await revealLibrary(page,'tags');
 await page.waitForFunction(({tag,child})=>{const parent=document.querySelector(`[data-view="tag:${tag}"] svg`),nested=document.querySelector(`[data-view="tag:${child}"] svg`);return parent&&nested&&Math.round(nested.getBoundingClientRect().x-parent.getBoundingClientRect().x)===16;},ids);
 await page.waitForFunction(()=>document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);await page.locator('#add-date-dueAt').click();await page.locator('#edit-dueAt').fill('2027-02-30 0900');await page.locator('#edit-dueAt').press('Enter');await page.locator('#error-dueAt').waitFor({state:'visible'});assert(await page.locator('#edit-dueAt').isVisible(),'Invalid empty date must not collapse');await page.locator('#edit-dueAt').fill('');await page.locator('#edit-dueAt').press('Enter');await page.locator('#add-date-dueAt').waitFor({state:'visible'});await page.locator('#add-date-dueAt').click();await page.locator('#open-calendar-dueAt').click();await page.getByRole('dialog',{name:'Choose Date & Time'}).waitFor();
 const chosen=await page.locator('.calendar-grid .chosen').getAttribute('data-calendar-day');
 await page.locator('#calendar-hour').fill('9');await page.locator('#calendar-minute').fill('45');await shot('calendar');
 await page.locator('#calendar-done').click();await waitValue('#edit-dueAt',`${chosen}T09:45`);
 await page.locator('#open-calendar-dueAt').click();await page.locator('#calendar-next').click();await page.locator('#calendar-cancel').click();await waitValue('#edit-dueAt',`${chosen}T09:45`);
 await page.locator('#edit-dueAt').fill('2027-02-30 09:00');await page.locator('#edit-dueAt').press('Enter');await page.locator('#error-dueAt').waitFor();assert(await page.locator('#edit-dueAt').getAttribute('aria-invalid')==='true','Invalid date needs inline error');
 await page.locator('#edit-dueAt').focus();await page.locator('#date-dueAt-clear').click();await waitValue('#edit-dueAt','');assert(await page.locator('#error-dueAt').count()===0,'Clear must remove invalid draft');
 if(await page.locator('#add-date-dueAt').isVisible())await page.locator('#add-date-dueAt').click();await page.locator('#edit-dueAt').fill('2028/02/29 09:45');await page.locator('#edit-dueAt').press('Enter');await waitValue('#edit-dueAt','2028-02-29T09:45');
 await page.locator('#open-calendar-dueAt').click();await page.locator('#calendar-day-2028-02-29').focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');await page.locator('#calendar-done').click();await waitValue('#edit-dueAt','2028-03-01T09:45');
 await page.locator('#open-calendar-dueAt').click();await page.locator('#detail-name').click();assert(await page.locator('.calendar-popover').count()===0,'Outside click must dismiss');await page.locator('#estimate').blur();
 // Completion/drop dates share the validated date editor and preserve explicit status.
 const waitField=async(name,value)=>{for(let i=0;i<60;i++){const r=await fetch(`${base}/v1/tx?after=0&limit=500`,{headers:{Authorization:`Bearer ${token}`}});assert(r.ok,'pull date verification');const transactions=(await r.json()).transactions;const writes=transactions.flatMap(tx=>tx.payload.ops).filter(op=>op.entity==='task'&&op.id===ids.task&&op.op==='set'&&op.field===name);if(writes.at(-1)?.value===value){await page.waitForFunction(()=>document.body.dataset.syncing!=='true'&&(document.querySelector('.pending-count')?.textContent??'').trim()==='');await page.waitForTimeout(150);return;}await page.waitForTimeout(100);}throw new Error(`server ${name} != ${value}`);};
 const dateValue=async name=>(await page.locator(`#edit-${name}`).inputValue()).replace(' ','T');
 assert(await page.locator('#edit-completedAt,#edit-droppedAt').count()===0,'active status should hide completion/drop dates');
 assert(await page.locator('[data-date-owner] [data-date-field="completedAt"],[data-date-owner] [data-date-field="droppedAt"]').count()===0,'completion dates should omit date shortcuts');
 await page.evaluate(()=>document.activeElement?.blur());await page.keyboard.press('Space');await page.waitForFunction(()=>!!document.querySelector('#edit-completedAt')?.value);const completed=await dateValue('completedAt');await waitField('completedAt',completed);await waitField('status','completed');
 await page.locator('#edit-completedAt').fill('2026/10/17 14:25');await page.locator('#edit-completedAt').press('Enter');await waitField('completedAt','2026-10-17T14:25');await waitValue('#edit-completedAt','2026-10-17T14:25');
 await page.locator('#edit-completedAt').fill('2027-02-30 14:25');await page.locator('#edit-completedAt').press('Enter');await page.locator('#error-completedAt').waitFor();await waitField('completedAt','2026-10-17T14:25');
 await page.locator('#date-completedAt-clear').click();await waitField('completedAt',null);await waitValue('#edit-completedAt','');assert(await page.locator('#error-completedAt').count()===0,'completed error not cleared');assert(await page.locator('#task-status').inputValue()==='completed','clearing date changed status');
 await page.locator('#open-calendar-completedAt').click();await page.getByRole('dialog',{name:'Choose Date & Time'}).waitFor();const completedDay=await page.locator('.calendar-grid .chosen').getAttribute('data-calendar-day');await page.locator('#calendar-hour').fill('15');await page.locator('#calendar-minute').fill('20');await page.locator('#calendar-done').click();await waitField('completedAt',`${completedDay}T15:20`);
 await page.locator('#task-status').selectOption('active');await waitField('completedAt',null);await page.locator(`[data-row="${ids.task}"] .task-check`).click();await page.waitForFunction(()=>!!document.querySelector('#edit-completedAt')?.value);await waitField('completedAt',await dateValue('completedAt'));
 await page.locator('#task-status').selectOption('dropped');await page.waitForFunction(()=>!!document.querySelector('#edit-droppedAt')?.value);await waitField('droppedAt',await dateValue('droppedAt'));await waitField('completedAt',null);assert(await page.locator('#edit-completedAt').count()===0,'dropped status must hide completed date');
 await page.locator('#edit-droppedAt').fill('2026-10-16 08:10');await page.locator('#edit-droppedAt').press('Enter');await waitField('droppedAt','2026-10-16T08:10');
 await page.locator('#open-calendar-droppedAt').click();await page.locator('#calendar-hour').fill('8');await page.locator('#calendar-minute').fill('30');await page.locator('#calendar-done').click();await waitField('droppedAt','2026-10-16T08:30');
 await page.locator('#edit-droppedAt').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await shot('completed-dropped-dates');
 await page.locator('#edit-droppedAt').fill('');await page.locator('#edit-droppedAt').press('Enter');await waitField('droppedAt',null);assert(await page.locator('#task-status').inputValue()==='dropped','clearing drop date changed status');
 await page.locator('#edit-droppedAt').fill('2026-10-16 09:00');await page.locator('#edit-droppedAt').press('Enter');await waitField('droppedAt','2026-10-16T09:00');await page.locator('#task-status').selectOption('active');await waitField('droppedAt',null);await waitField('completedAt',null);
 // Exercise the real MCP tool and verify its update arrives through normal web synchronization.
 assert(process.env.ADMIN_TOKEN,'Set ADMIN_TOKEN for completion MCP verification');
 const aiResponse=await fetch(`${base}/admin/tokens`,{method:'POST',headers:{Authorization:`Bearer ${process.env.ADMIN_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify({kind:'ai',name:`${unique}-ai`,userId:'me'})});assert(aiResponse.ok,`AI token ${aiResponse.status}`);const ai=await aiResponse.json();
 const mcp=new Client({name:'inspector-e2e',version:'0.1.0'});
 try{await mcp.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`),{requestInit:{headers:{Authorization:`Bearer ${ai.token}`}}}));const result=await mcp.callTool({name:'complete_task',arguments:{id:ids.task,completedAt:'2026-10-18T18:30',idempotencyKey:`${unique}-complete`}});assert(!result.isError,'MCP complete_task failed');await waitValue('#edit-completedAt','2026-10-18T18:30');await waitField('completedAt','2026-10-18T18:30');}finally{await mcp.close();}
 await switchLanguage();await page.getByLabel('完成日',{exact:true}).waitFor();assert(await page.getByLabel('放棄日',{exact:true}).count()===0,'completed status must hide dropped date');await page.locator('#edit-completedAt').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await shot('completed-dropped-dates-zh');await switchLanguage();
 await page.locator('#task-status').selectOption('active');await waitField('completedAt',null);
 await page.locator('#detail-note').scrollIntoViewIfNeeded();await shot('properties-note');
 await page.emulateMedia({colorScheme:'dark'});await shot('properties-dark');
 await page.locator('#close-detail-alt').click();await page.locator('#entity-info').click();await page.locator('.entity-inspector').waitFor();
 await page.locator('#open-calendar-dueAt').click();await page.locator('#calendar-done').click();
 await page.waitForFunction(()=>Boolean(document.querySelector('#entity-dueAt')?.value));
 await page.getByRole('button',{name:'Close Info',exact:true}).click();await page.locator(`[data-row="${ids.task}"] [data-row-edit]`).click();
 await waitValue('#edit-dueAt','2028-03-01T09:45');

 // Let the breakpoint change finish its redraw before clicking the recreated control.
 await setViewport(page,{width:390,height:844});
 await page.locator('#close-detail').waitFor({state:'visible'});
 await page.waitForFunction(()=>document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 await page.locator('#open-calendar-dueAt').click();
 await page.locator('.calendar-popover').waitFor({state:'visible'});await shot('mobile-calendar');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile overflow');
 const popup=await page.evaluate(()=>{const element=document.querySelector('.calendar-popover');if(!element||!element.getClientRects().length)return null;const rect=element.getBoundingClientRect();return {x:rect.x,width:rect.width};});assert(popup&&popup.x>=0&&popup.x+popup.width<=390,'Calendar must fit mobile');
 await page.keyboard.press('Escape');assert(await page.locator('.calendar-popover').count()===0,'Escape must dismiss calendar');
 for(const name of ['deferAt','plannedAt','completedAt','droppedAt']){if(name==='completedAt'||name==='droppedAt')await page.locator('#task-status').selectOption(name==='completedAt'?'completed':'dropped');else if(await page.locator(`#add-date-${name}`).isVisible())await page.locator(`#add-date-${name}`).click();await page.locator(`#open-calendar-${name}`).click();await page.waitForFunction(()=>{const r=document.querySelector('.calendar-popover')?.getBoundingClientRect();return r&&r.top>=50&&r.bottom<=innerHeight;});await page.keyboard.press('Escape');}
 await page.locator('#close-detail').click();await page.locator('#open-menu').click();await shot('mobile-sidebar');
 console.log(`PASS web-inspector-e2e: completion/drop dates, Space/check/MCP completion, manual date/calendar/clear, active reset, bilingual, date validation, project date isolation, calendar keyboard, cancel, duration, note links, sidebar hierarchy, mobile\nSCREENSHOTS\n${shots.join('\n')}`);
}catch(error){await shot('failure').catch(()=>{});console.error(shots.join('\n'));throw error;}finally{await browser.close();}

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
