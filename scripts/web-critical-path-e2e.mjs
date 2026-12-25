import './local-only.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Critical path on the timeline (docs/timeline.md 要徑): the toggle only shows with a scope; on, critical bars get a red
// ring, the others say how many days they can slip (dotted line to the latest finish), a missed due day says "N days
// late", tasks without a length are marked, the project row shows the earliest finish, busy days get a red count.
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw Error('Critical path e2e requires local server');
if(!password)throw Error('Set WEB_PASSWORD');
const unique=`crit-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=n=>`${unique}-${n}`,assert=(v,m)=>{if(!v)throw Error(m);};
const day='2026-11-02',seedClock=Date.parse('2026-11-02T00:00:00+08:00'),at=(n,time='09:00')=>{const d=new Date(`${day}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)+'T'+time;};
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:900},timezoneId:'Asia/Taipei',colorScheme:'light'});
await context.clock.install({time:new Date(day+'T12:00:00+08:00')});
await context.addInitScript(()=>{if(!localStorage.getItem('gtd-lang'))localStorage.setItem('gtd-lang','zh-TW');localStorage.setItem('gtd-inspector-hidden','true');});
context.setDefaultTimeout(15000);
const page=await context.newPage(),errors=[],screenshots=[];page.on('pageerror',e=>errors.push(e.message));
const stable=async()=>{await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0,null,{timeout:15000});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));};
const shot=async n=>{const path=join(tmpdir(),`${unique}-${n}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
const row=n=>page.locator(`[data-timeline-task="${id(n)}"]`);
const cls=async n=>await row(n).getAttribute('class')??'';
try{
 await page.goto(base+'/app/');await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await stable();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,n,fields={})=>({op:'create',entity,id:id(n),fields:{name:`${n} ${unique}`,...fields}});
 const t=(n,rank,f)=>create('task',n,{location:{kind:'project',id:id('rel')},rank,...f}),fs=n=>[{taskId:id(n),type:'FS',lagDays:0}];
 const ops=[create('project','rel',{kind:'parallel'}),
  t('build','A',{plannedAt:at(0),plannedEndAt:at(2,'17:00')}),
  t('submit','B',{plannedAt:at(3),plannedEndAt:at(3,'17:00'),dependsOn:fs('build')}),
  t('review','C',{plannedAt:at(4),plannedEndAt:at(8,'17:00'),dependsOn:fs('submit')}),
  t('launch','D',{milestone:true,dueAt:at(6,'17:00'),dependsOn:fs('review')}),
  t('site','E',{plannedAt:at(0),plannedEndAt:at(1,'17:00')}),
  t('pages','F',{plannedAt:at(2),plannedEndAt:at(3,'17:00'),dependsOn:fs('site')}),
  // Planned dates are lengths only (PMP); the defer date is what holds policy back past its due day.
  t('policy','G',{deferAt:at(1),plannedAt:at(1),plannedEndAt:at(3,'17:00'),dueAt:at(2,'17:00')}),
  t('bare','H',{deferAt:at(1)}),
  // Planned 11/6–11/10 but due 11/7 (Sat → 11/6): the plan ends 2 working days after the latest finish.
  t('tight','I',{plannedAt:at(4),plannedEndAt:at(8,'17:00'),dueAt:at(5,'17:00')}),
  create('tag','waiting',{name:'Waiting',status:'active'}),{op:'tagAdd',taskId:id('review'),tagId:id('waiting')}];
 const r=await fetch(base+'/v1/tx',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${seedClock}.0000.crit`,payload:{v:1,ops}}]})});
 assert(r.ok,`seed ${r.status}`);

 // No scope: no toggle.
 await page.evaluate(()=>{localStorage.removeItem('gtd-timeline-critical');location.hash='#/timeline';});await stable();
 assert(await page.locator('#timeline-critical').count()===0,'[toggle] hidden without a scope');
 await page.evaluate(p=>location.hash=`#/timeline/scope/project/${p}`,id('rel'));await stable();
 await page.locator('button[data-timeline-zoom="week"]').click();await stable();
 await row('build').waitFor();
 assert(await page.locator('#timeline-critical[aria-pressed="false"]').count()===1,'[toggle] shown with a scope, off by default');
 assert(!(await cls('build')).includes('critical'),'[off] no ring while off');
 await page.locator('#timeline-critical').click();await stable();
 assert(await page.locator('#timeline-critical[aria-pressed="true"]').count()===1,'[toggle] on');

 // Working-day FS (next working day): build → submit → review → launch finishes 11/11 (the longest path); the launch deadline gives the chain float -3.
 for(const n of ['build','submit','review','launch'])assert((await cls(n)).includes('critical'),`[critical] ${n}`);
 for(const n of ['site','pages'])assert(!(await cls(n)).includes('critical'),`[not critical] ${n}`);
 const pagesNote=await row('pages').locator('.timeline-float').textContent();
 assert(pagesNote.includes('總浮時 4 工作日'),`[float] pages: ${pagesNote}`);
 assert(await row('pages').locator('.timeline-slack').count()===1,'[slack] dotted line after pages');
 const late=await row('policy').locator('.timeline-float.late').textContent();
 assert(late.includes('超過期限 1 工作日'),`[late] policy: ${late}`);
 const planLate=await row('tight').locator('.timeline-float.late.plan').textContent();
 assert(planLate.includes('計畫比最晚完成 11/6 晚 2 工作日'),`[plan late] tight: ${planLate}`);
 assert(await row('tight').locator('.timeline-slack').count()===0,'[plan late] no dotted line');
 // Schedule checks: pages feeds nothing (未接後續); build feeds submit and launch ends the chain, so no chip.
 assert(await row('pages').locator('.timeline-check[data-check="noSuccessor"]').textContent()==='未接後續','[check] pages has no successor');
 for(const n of ['build','site','launch'])assert(await row(n).locator('.timeline-check').count()===0,`[check] ${n} has no chip`);
 assert((await row('bare').locator('.timeline-name').textContent()).includes('缺工期'),'[no length] bare is marked');
 const finish=await page.locator(`[data-timeline-project="${id('rel')}"] .timeline-finish`).textContent();
 assert(finish.includes('11/11'),`[finish] project row: ${finish}`);
 // Busy days follow the planned dates: 11/3 has build, site, policy planned (3 > 2); 11/9 only review (waiting, not counted) and tight.
 assert(await page.locator('[data-timeline-day="2026-11-03"] .timeline-load').count()===1,'[load] busy day counted');
 assert(await page.locator('[data-timeline-day="2026-11-09"] .timeline-load').count()===0,'[load] 11/9 not busy by plan');
 await shot('critical-desktop');
 console.log('PASS [critical] ring, float, late, plan late, checks, no length, finish, busy day');

 // Remembered across reloads; off again removes the marks.
 await page.reload();await stable();await row('build').waitFor();
 assert((await cls('build')).includes('critical'),'[remember] still on after reload');
 await page.locator('#timeline-critical').click();await stable();
 assert(!(await cls('build')).includes('critical')&&await page.locator('.timeline-float').count()===0&&await page.locator('.timeline-check').count()===0,'[off] marks removed');
 console.log('PASS [toggle] remembered and turns off');

 await page.locator('#timeline-critical').click();await stable();
 await page.emulateMedia({colorScheme:'dark'});await shot('critical-dark');
 assert(!errors.length,errors.join('\n'));
 console.log('PASS web-critical-path-e2e');
 console.log(screenshots.join('\n'));
}finally{await browser.close();}
