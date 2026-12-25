import './local-only.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Dragging a bar that already has planned dates (docs/timeline.md, 拖長條改日期), in the situations the user works in:
// a scoped timeline, with draft mode on, and in focus. 2026-11-14 the user reported only undated actions could be moved.
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Bar drag e2e requires local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`bdrag-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=n=>`${unique}-${n}`,name=n=>`${unique} ${n}`,assert=(ok,msg)=>{if(!ok)throw new Error(msg);};
// The seed uses fixed dates around the week of 11/16 and the timeline opens on today's week, so the browser's clock is pinned to that week.
const day='2026-11-17';
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000},timezoneId:'Asia/Taipei',colorScheme:'light'});
await context.clock.install({time:new Date(day+'T12:00:00+08:00')});
await context.addInitScript(()=>{localStorage.setItem('gtd-lang','zh-TW');localStorage.setItem('gtd-e2e-disable-auto-scroll','1');});
const page=await context.newPage(),errors=[],screenshots=[];page.on('pageerror',e=>errors.push(e.message));
const navigate=async hash=>{await page.evaluate(h=>location.hash=h,hash);await page.waitForFunction(h=>location.hash===h,hash);};
const shot=async n=>{const path=join(tmpdir(),`${unique}-${n}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
const stable=async()=>{
 await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
};
let token='';
const ops=async()=>(await (await fetch(`${base}/v1/tx?after=0&limit=500`,{headers:{Authorization:`Bearer ${token}`}})).json()).transactions.flatMap(tx=>tx.payload.ops);
const last=async(n,f)=>(await ops()).filter(o=>o.op==='set'&&o.id===id(n)&&o.field===f).at(-1)?.value;
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const soon=(d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`)(new Date(Date.parse(day+'T12:00:00+08:00')+2*864e5)); // deferred: not available yet, still in this month's view mostly
 const create=(entity,n,fields={})=>({op:'create',entity,id:id(n),fields:{name:name(n),...fields}}),inP=(n,f)=>create('task',n,{location:{kind:'project',id:id('p')},estimateMinutes:480,...f});
 // A project start, actions with planned dates and FS links, one undated (a draft).
 const seed=[create('folder','f'),create('project','p',{folderId:id('f'),kind:'parallel',plannedAt:'2026-11-16T08:00'}),
  inP('a',{plannedAt:'2026-11-17T08:00',plannedEndAt:'2026-11-17T17:00'}),
  inP('b',{plannedAt:'2026-11-18T08:00',plannedEndAt:'2026-11-20T17:00',estimateMinutes:1440,dependsOn:[{taskId:id('a'),type:'FS',lagDays:0}]}),
  inP('c',{}),
  inP('later',{deferAt:`${soon}T08:00`,plannedAt:`${soon}T08:00`,plannedEndAt:`${soon}T17:00`}), // remaining, not available
  // A single-actions list: done items, one with a defer and a due date only.
  create('project','shop',{folderId:id('f'),kind:'singleActions'}),
  create('task','s1',{location:{kind:'project',id:id('shop')},rank:'A',status:'completed',completedAt:'2026-11-10T12:00',dueAt:'2026-11-12T17:00'}),
  create('task','s2',{location:{kind:'project',id:id('shop')},rank:'B',deferAt:'2026-11-01T08:00',dueAt:'2026-11-27T17:00'}),
  create('task','s3',{location:{kind:'project',id:id('shop')},rank:'C',status:'completed',completedAt:'2026-11-11T12:00',plannedAt:'2026-11-11T08:00',plannedEndAt:'2026-11-11T17:00'})];
 const head=await (await fetch(`${base}/v1/tx?after=0`,{headers:{Authorization:`Bearer ${token}`}})).json();
 const w=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:head.transactions.length?[head.transactions.at(-1).id]:[],hlc:`${Date.now()}.0000.bdrag`,payload:{v:1,ops:seed}}]})});
 assert(w.ok,'seed '+w.status);
 await page.reload();await stable();
 await navigate(`#/timeline/scope/project/${id('p')}`);await stable();
 await page.locator('button[data-timeline-zoom="month"]').click();await stable();
 const bar=n=>page.locator(`[data-timeline-task="${id(n)}"] [data-drag-mode="move"]`);
 const cell=Number(await page.locator('.timeline-scroll').getAttribute('data-timeline-cell-width'));
 const drag=async(n,days)=>{const b=await bar(n).boundingBox();assert(b,`no draggable bar for ${n}`);const x=b.x+b.width/2,y=b.y+b.height/2;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+days*cell/2,y,{steps:4});await page.mouse.move(x+days*cell,y,{steps:4});await page.mouse.up();await stable();};
 const cases=[['plain',async()=>{}],
  ['draft',async()=>{if(await page.locator('#timeline-draft').getAttribute('aria-pressed')!=='true'){await page.locator('#timeline-draft').click();await stable();}}],
  ['focus',async()=>{await page.locator('#focus-start').click();await page.locator('.focus-banner').waitFor();await stable();}]];
 let start='2026-11-18';
 for(const [label,setup] of cases){await setup();await shot(label);
  assert(await bar('b').count()===1,`[${label}] planned bar is not draggable`);
  await drag('b',1);const got=await last('b','plannedAt');
  const next=`2026-11-${String(Number(start.slice(8))+1).padStart(2,'0')}`;
  assert(got===`${next}T08:00`,`[${label}] dragging the planned bar did not move it: ${got}`);start=next;
  console.log(`PASS [${label}] planned bar moves`);}
 await page.locator('#focus-exit').click();await stable();
 // A change synced from elsewhere in the middle of a drag: the drag carries on, the screen catches up after the drop.
 {const b=await bar('b').boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2,p0=await last('b','plannedAt'),head2=await (await fetch(`${base}/v1/tx?after=0&limit=500`,{headers:{Authorization:`Bearer ${token}`}})).json();
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+cell/2,y,{steps:3});
  const r=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[head2.transactions.at(-1).id],hlc:`${Date.now()}.0000.bdrag2`,payload:{v:1,ops:[{op:'set',entity:'task',id:id('c'),field:'name',value:name('c-synced')}]}}]})});assert(r.ok,'remote write '+r.status);
  await page.waitForFunction(()=>document.body.dataset.syncing!=='true');await page.waitForTimeout(1500);
  assert(await page.locator('.timeline-drag-tip').count()===1,'[sync] the drag was cancelled by the synced change');
  await page.mouse.move(x+cell,y,{steps:3});await page.mouse.up();await stable();
  const p1=await last('b','plannedAt');assert(p1&&p1!==p0,`[sync] the drag did not save: ${p0} → ${p1}`);
  await page.locator(`[data-timeline-task="${id('c')}"]`).filter({hasText:name('c-synced')}).first().waitFor({timeout:5000});
  console.log('PASS [sync] a synced change mid-drag does not cancel it; the screen catches up after');}
 // The whole timeline (no scope), a single-actions list, draft mode still on (it is remembered):
 // an item with only defer and due is a dashed draft. 2026-11-14: dragging it gives it planned dates where it is dropped.
 {await navigate('#/timeline');await stable();await page.locator('button[data-timeline-zoom="month"]').click();await stable();
  const nameOf=n=>page.locator(`[data-timeline-task="${id(n)}"] .timeline-label [data-row-edit]`),draftOf=n=>page.locator(`[data-timeline-task="${id(n)}"] .timeline-bar.draft`);
  assert(await page.locator('#timeline-draft').getAttribute('aria-pressed')==='true'&&await draftOf('s2').count()===1,'[draft-move] s2 is a draft');
  await nameOf('s2').scrollIntoViewIfNeeded();
  // Hover: a ring around what can be dragged, a grip on the name.
  await bar('s2').hover();assert((await bar('s2').evaluate(e=>getComputedStyle(e).boxShadow))!=='none','[hover] no ring on a draggable bar');
  await nameOf('s2').hover();assert((await nameOf('s2').evaluate(e=>getComputedStyle(e,'::before').content))!=='none','[hover] no grip on the name');
  assert((await nameOf('s2').evaluate(e=>getComputedStyle(e).cursor))==='grab','[hover] name cursor');await shot('hover-name');
  // s2 has no length (no estimate): a small wiggle of its end handle that stays inside the day keeps it without a length.
  {const hd=page.locator(`[data-timeline-task="${id('s2')}"] [data-drag-mode="days"]`);await bar('s2').hover();const h=await hd.boundingBox();assert(h,'[draft-days] no end handle on s2');
   const hx=h.x+h.width/2,hy=h.y+h.height/2;await page.mouse.move(hx,hy);await page.mouse.down();await page.mouse.move(hx+cell/3,hy,{steps:3});await page.mouse.move(hx+2,hy,{steps:2});await page.mouse.up();await stable();
   assert(await last('s2','estimateMinutes')===undefined,'[draft-days] a wiggle inside the day wrote a length');}
  await drag('s2',2);const p=await last('s2','plannedAt'),e=await last('s2','plannedEndAt');
  assert(p&&e&&p<=e,`[draft-move] dragged draft got no planned dates: ${p} ${e}`);
  assert(await draftOf('s2').count()===0&&await bar('s2').count()===1,'[draft-move] still a draft after the drag');
  assert(await last('s2','dueAt')===undefined&&await last('s2','deferAt')===undefined,'[draft-move] due or defer touched');
  assert((await page.locator('.toast').innerText()).includes('計畫改成'),'[draft-move] toast');await shot('draft-moved');
  await page.locator('#toast-undo').click();await stable();assert(await draftOf('s2').count()===1,'[draft-move] undo makes it a draft again');
  // Done items can still be dragged.
  const d0=await last('s3','plannedAt');await drag('s3',1);assert(await last('s3','plannedAt')!==d0,'[done] done bar did not move');
  await page.locator('#timeline-draft').click();await stable();
  console.log('PASS [draft-move] a dashed draft dragged becomes planned there; hover ring and grip; undo; done bars move');}
 // Moving its place: drag the name of a planned action above another one (before, same level).
 {const name0=page.locator(`[data-timeline-task="${id('b')}"] .timeline-label [data-row-edit]`),target=await page.locator(`[data-timeline-task="${id('a')}"] .timeline-label`).boundingBox(),from=await name0.boundingBox();
  assert(from&&target,'name or target missing');const rank0=(await ops()).filter(o=>o.op==='set'&&o.id===id('b')&&o.field==='rank').length;
  await page.mouse.move(from.x+30,from.y+from.height/2);await page.mouse.down();await page.mouse.move(from.x+30,target.y+4,{steps:6});await page.mouse.move(target.x+40,target.y+3,{steps:4});
  await shot('name-drag');const tip=await page.locator('.timeline-drag-tip').innerText().catch(()=>'');await page.mouse.up();await stable();
  const after=(await ops()).filter(o=>o.op==='set'&&o.id===id('b')&&o.field==='rank').length;
  assert(after>rank0,`[name] dragging a planned action's name did not move it (tip: ${tip})`);
  console.log('PASS [name] planned action moves before another');}
 // Drag a name onto the sidebar (2026-11-14): a project = move there, dates stay; a folder = the convert dialog.
 {const side=n=>page.locator(`.sidebar [data-view="${n}"]`).first(),dragTo=async(n,to,during)=>{const from=await page.locator(`[data-timeline-task="${id(n)}"] .timeline-label [data-row-edit]`).boundingBox();await to.scrollIntoViewIfNeeded();const box=await to.boundingBox();assert(from&&box,`[sidebar] ${n} or target missing`);
   await page.mouse.move(from.x+30,from.y+from.height/2);await page.mouse.down();await page.mouse.move(from.x+60,from.y+from.height/2,{steps:4});await page.mouse.move(box.x+box.width/2,box.y+box.height/2,{steps:8});await during?.();await page.mouse.up();await stable();};
  const p0=await last('b','plannedAt');
  await dragTo('b',side(`project:${id('shop')}`),async()=>{assert((await page.locator('.timeline-drag-tip').innerText()).includes(name('shop')),'[sidebar] tip names the project');assert(await side(`project:${id('shop')}`).evaluate(e=>e.classList.contains('drop-center')),'[sidebar] project not highlighted');await shot('sidebar-drop');});
  const loc=(await ops()).filter(o=>o.op==='set'&&o.id===id('b')&&o.field==='location').at(-1)?.value;
  assert(loc?.kind==='project'&&loc.id===id('shop'),'[sidebar] not moved to the project: '+JSON.stringify(loc));assert(await last('b','plannedAt')===p0,'[sidebar] dates changed');
  await dragTo('a',side(`folder:${id('f')}`));await page.locator('.convert-dialog').waitFor();await page.keyboard.press('Escape');await page.locator('.convert-dialog').waitFor({state:'detached'});
  console.log('PASS [sidebar] a name dropped on a sidebar project moves it there; on a folder asks to convert');}
 // Show menu (2026-11-14): 全部 draws done ones too (default), 剩餘 only open ones, 可行 only what can be done now.
 {const shown=async n=>await page.locator(`[data-timeline-task="${id(n)}"]`).count()>0,pick=async v=>{const label={everything:'全部',remaining:'剩餘',available:'可行'}[v];await page.locator('#view-options-toggle').click();await page.locator('.view-options-panel').getByRole('radio',{name:label,exact:true}).click();await page.locator('.view-options-panel').waitFor({state:'detached'});await stable();};
  await page.locator('#view-options-toggle').waitFor();assert(await page.locator('#view-options-toggle').innerText().then(x=>x.includes('全部')),'[show] timeline starts on everything');
  assert(await shown('s3')&&await shown('later')&&await shown('a'),'[show] everything: '+[await shown('s3'),await shown('later'),await shown('a')]);
  await pick('remaining');assert(!await shown('s3')&&await shown('later')&&await shown('a'),'[show] remaining hides done, keeps deferred: '+[await shown('s3'),await shown('later'),await shown('a'),await page.locator('#view-options-toggle').innerText()]);
  await pick('available');assert(!await shown('s3')&&!await shown('later')&&await shown('a'),'[show] available hides deferred');await shot('show-available');
  assert(await page.locator('#save-perspective').count()===0,'[show] no save-as-perspective on the timeline');
  await page.reload();await stable();// A reload opens on this week; s3 (done, 11/11-12) sits in an earlier week, so look at the quarter.
  await page.locator('button[data-timeline-zoom="quarter"]').click();await stable();assert(!await shown('later'),'[show] the choice is remembered');
  await pick('everything');assert(await shown('s3'),'[show] back to everything');
  console.log('PASS [show] timeline show menu: everything, remaining, available; remembered');}
 // Task details: a later planned start carries the planned end along (same length); undo puts both back.
 {await navigate(`#/project/${id('p')}/task/${id('a')}`);await page.locator('#edit-plannedAt').waitFor();
  const s0='2026-11-17T08:00',e0='2026-11-17T17:00'; // seeded (a create, not a set)
  await page.locator('#edit-plannedAt').fill('2026-11-24 08:00');await page.locator('#edit-plannedAt').press('Enter');await stable();
  assert(await last('a','plannedAt')==='2026-11-24T08:00','[start] start not saved: '+await last('a','plannedAt'));
  const e1=await last('a','plannedEndAt');assert(e1==='2026-11-24T17:00',`[start] end did not follow (one day, 17:00): ${e0} → ${e1}`);
  await page.evaluate(()=>document.activeElement?.blur());await page.keyboard.press('ControlOrMeta+z');await stable();
  {const u=[await last('a','plannedAt'),await last('a','plannedEndAt')];assert(u[0]===s0&&u[1]===e0,'[start] one undo puts both back: '+u.join(' ')+' toast='+(await page.locator('.toast').innerText().catch(()=>'-')));}
  // The calendar picker takes the same path; and an end picked before the start pulls the start back (no end before start).
  await page.locator('#open-calendar-plannedAt').click();await page.locator('.calendar-popover').waitFor();
  const day=page.locator('.calendar-grid [data-calendar-day]').nth(20),picked=await day.getAttribute('data-calendar-day');await day.click();await page.locator('#calendar-done').click();await stable();
  const ps=await last('a','plannedAt'),pe=await last('a','plannedEndAt');assert(ps?.startsWith(picked)&&pe?.startsWith(picked),`[start] picker: end did not follow: ${ps} ${pe} (picked ${picked})`);
  await page.locator('#edit-plannedEndAt').fill('2026-11-02 17:00');await page.locator('#edit-plannedEndAt').press('Enter');await stable();
  assert(await last('a','plannedEndAt')==='2026-11-02T17:00'&&(await last('a','plannedAt'))?.startsWith('2026-11-02'),'[start] an end before the start did not pull the start: '+await last('a','plannedAt'));
  console.log('PASS [start] a new planned start moves the end too (typed and picker); one undo; an end before the start pulls the start');}
 assert(!errors.length,`page errors: ${errors.join('; ')}`);
 console.log('PASS web-timeline-bar-drag-e2e');console.log(screenshots.join('\n'));
}finally{await browser.close();}
