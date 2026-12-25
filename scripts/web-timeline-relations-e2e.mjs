import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Timeline relations (bar-to-bar predecessor arrows are .drop-out/.hook-out out of the predecessor and .hook-in into the successor): a sequential project draws arrows between its actions, fades the blocked ones and marks the next
// action; a parent action becomes a bracket over its children; each project has a summary bar and a done/total count;
// a due-only action is a diamond; an action that starts before the previous one ends gets a red connector.
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw Error('Timeline relations e2e requires local server');
if(!password)throw Error('Set WEB_PASSWORD');
const unique=`trel-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=n=>`${unique}-${n}`,assert=(v,m)=>{if(!v)throw Error(m);};
const day='2026-11-09',seedClock=Date.parse('2026-11-09T00:00:00+08:00'),at=(n,time='09:00')=>{const d=new Date(`${day}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)+'T'+time;};
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1500},timezoneId:'Asia/Taipei',colorScheme:'light'});
await context.clock.install({time:new Date(day+'T12:00:00+08:00')});
await context.addInitScript(()=>{if(!localStorage.getItem('gtd-lang'))localStorage.setItem('gtd-lang','zh-TW');localStorage.setItem('gtd-inspector-hidden','true');});
context.setDefaultTimeout(15000);
const page=await context.newPage(),errors=[],screenshots=[];page.on('pageerror',e=>errors.push(e.message));
const stable=async()=>{await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0,null,{timeout:15000});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));};
const shot=async n=>{const path=join(tmpdir(),`${unique}-${n}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
const row=n=>page.locator(`[data-timeline-task="${id(n)}"]`);
try{
 await page.goto(base+'/app/');await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await stable();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,n,fields={})=>({op:'create',entity,id:id(n),fields:{name:`${n} ${unique}`,...fields}});
 const inSeq=(n,rank,f)=>create('task',n,{location:{kind:'project',id:id('seq')},rank,...f}),inPar=(n,rank,f)=>create('task',n,{location:{kind:'project',id:id('par')},rank,...f});
 const ops=[create('project','seq',{kind:'sequential'}),create('project','par',{kind:'parallel'}),
  inSeq('build','A',{deferAt:at(0),dueAt:at(1,'17:00')}),inSeq('submit','B',{deferAt:at(2),dueAt:at(2,'17:00')}),inSeq('review','C',{deferAt:at(3),dueAt:at(3,'17:00')}),inSeq('launch','D',{milestone:true,dueAt:at(6,'17:00'),dependsOn:[{taskId:id('review'),type:'FS',lagDays:1}]}),
  inPar('clean','A',{deferAt:at(0),dueAt:at(4,'17:00')}),create('task','e2e',{location:{kind:'task',id:id('clean')},rank:'A',deferAt:at(0),dueAt:at(1,'17:00')}),create('task','license',{location:{kind:'task',id:id('clean')},rank:'B',deferAt:at(3),dueAt:at(4,'17:00')}),
  inPar('slow','W',{deferAt:at(0),dueAt:at(1,'17:00'),status:'completed',completedAt:at(3,'10:00')}),inPar('ping','X',{milestone:true,dueAt:at(2,'17:00'),status:'completed',completedAt:at(4,'10:00')}),
  inPar('quit','Y',{deferAt:at(0),dueAt:at(2,'17:00'),status:'dropped',droppedAt:at(1,'10:00')}),
  // Design canvas: defer day before the planned day (thin line), due flag, waiting (tag under Waiting).
  inPar('plan','P',{deferAt:at(0),plannedAt:at(2),dueAt:at(4,'17:00')}),inPar('wait','Q',{deferAt:at(1),dueAt:at(3,'17:00')}),
  create('tag','waiting',{name:'Waiting',status:'active'}),create('tag','vendor',{name:`vendor ${unique}`,status:'active',parentId:id('waiting')}),{op:'tagAdd',taskId:id('wait'),tagId:id('vendor')},
  inPar('done','Z',{deferAt:at(0),dueAt:at(1,'17:00'),status:'completed',completedAt:at(0,'10:00')}),
  // Overlap: the second action starts before the first one ends.
  create('project','clash',{kind:'sequential'}),create('task','first',{location:{kind:'project',id:id('clash')},rank:'A',deferAt:at(0),dueAt:at(4,'17:00')}),create('task','second',{location:{kind:'project',id:id('clash')},rank:'B',deferAt:at(2),dueAt:at(5,'17:00'),dependsOn:[{taskId:id('build'),type:'FS',lagDays:3}]}),
  // Two due-only subtasks on the same day, one after the other (diamonds): the arrow goes straight down between them.
  create('project','aenv',{kind:'parallel'}),create('task','deadline',{location:{kind:'project',id:id('aenv')},rank:'Z',dueAt:at(4,'17:00')}),create('task','report',{location:{kind:'project',id:id('aenv')},rank:'A'}),
  create('task','paper',{location:{kind:'task',id:id('report')},rank:'A',milestone:true,dueAt:at(3,'17:00')}),create('task','send',{location:{kind:'task',id:id('report')},rank:'B',milestone:true,dueAt:at(3,'17:00'),dependsOn:[{taskId:id('paper'),type:'SS',lagDays:0}]}),
  // Dragging bars: planned 11/10 → 11/11, due 11/13.
  create('project','drg',{kind:'parallel'}),create('task','mover',{location:{kind:'project',id:id('drg')},rank:'A',plannedAt:at(1,'08:00'),plannedEndAt:at(2,'17:00'),dueAt:at(4,'17:00')}),
  // A line never runs through a bar in a row it crosses: FS goes round on the left (room there), SS too, FS on the right.
 create('project','ycross',{kind:'parallel'}),...[['xa',1,3],['xmid',2,7],['xc',6,8,'xa','FS'],['xd',1,4],['xe',1,6],['xf',2,4,'xd','SS'],['xg',1,3],['xh',2,3],['xi',5,6,'xg','FS']].map(([n,a,b,p,type],k)=>create('task',n,{location:{kind:'project',id:id('ycross')},rank:`C${k}`,deferAt:at(a),dueAt:at(b,'17:00'),...(p?{dependsOn:[{taskId:id(p),type,lagDays:0}]}:{})})),
 // The 2026-11-12 screenshot: the line drops through the gap between xk's bar (planned end day 5) and its due flag
 // (day 8) into xl; a long run (xm day 0 → xp day 8, two rows between) goes along the gap above xp's row.
 create('project','yroute',{kind:'parallel'}),create('task','xj',{location:{kind:'project',id:id('yroute')},rank:'D0',deferAt:at(1),dueAt:at(4,'17:00')}),
 create('task','xk',{location:{kind:'project',id:id('yroute')},rank:'D1',deferAt:at(1),plannedEndAt:at(5,'17:00'),dueAt:at(8,'17:00')}),
 create('task','xl',{location:{kind:'project',id:id('yroute')},rank:'D2',deferAt:at(7),dueAt:at(9,'17:00'),dependsOn:[{taskId:id('xj'),type:'FS',lagDays:0}]}),
 create('task','xm',{location:{kind:'project',id:id('yroute')},rank:'D3',deferAt:at(0),dueAt:at(0,'17:00')}),create('task','xn',{location:{kind:'project',id:id('yroute')},rank:'D4',deferAt:at(4),dueAt:at(5,'17:00')}),create('task','xo',{location:{kind:'project',id:id('yroute')},rank:'D5',deferAt:at(5),dueAt:at(6,'17:00')}),
 create('task','xp',{location:{kind:'project',id:id('yroute')},rank:'D6',deferAt:at(8),dueAt:at(9,'17:00'),dependsOn:[{taskId:id('xm'),type:'FS',lagDays:0}]}),
 // The second 2026-11-12 screenshot: ya → yd and yc → yd share yd's last leg (one arrow); yb → yc's line and ya's
 // line past yb keep apart, ya's in the middle of the gap between yb's bar and flag.
 create('task','ya',{location:{kind:'project',id:id('yroute')},rank:'E0',deferAt:at(1),dueAt:at(3,'17:00')}),
 create('task','yb',{location:{kind:'project',id:id('yroute')},rank:'E1',deferAt:at(1),plannedEndAt:at(5,'17:00'),dueAt:at(7,'17:00')}),
 create('task','yc',{location:{kind:'project',id:id('yroute')},rank:'E2',deferAt:at(9),dueAt:at(10,'17:00'),dependsOn:[{taskId:id('yb'),type:'FS',lagDays:0}]}),
 create('task','yd',{location:{kind:'project',id:id('yroute')},rank:'E3',deferAt:at(14),dueAt:at(15,'17:00'),dependsOn:[{taskId:id('ya'),type:'FS',lagDays:0},{taskId:id('yc'),type:'FS',lagDays:0}]}),
 // Enough rows that the virtual list does not mount them all on screen (print must).
  create('project','zbulk',{kind:'parallel'}),...Array.from({length:40},(_,i)=>create('task',`bulk${i}`,{location:{kind:'project',id:id('zbulk')},rank:`B${String(i).padStart(2,'0')}`,deferAt:at(i%5),dueAt:at(i%5+1,'17:00')}))];
 // The seed's clock is the page's fake day: the page ignores clocks far ahead of its own, so a real-time seed would
 // outrank every later edit when the tree is rebuilt.
 // A second run on the same database: delete the earlier run's projects, or their rows fill the virtual list and this
 // run's first rows are not mounted (e2e-all.sh runs every case twice).
 const earlier=await (await fetch(base+'/v1/tx?after=0',{headers:{Authorization:`Bearer ${token}`}})).json();
 ops.unshift(...[...new Set(earlier.transactions.flatMap(x=>x.payload.ops).filter(o=>o.op==='create'&&o.entity==='project'&&o.id.startsWith('trel-')).map(o=>o.id))].map(id=>({op:'delete',entity:'project',id})));
 const r=await fetch(base+'/v1/tx',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${seedClock}.0000.trel`,payload:{v:1,ops}}]})});
 assert(r.ok,`seed ${r.status}`);
 await page.evaluate(()=>location.hash='#/timeline');await page.waitForFunction(()=>location.hash==='#/timeline');await stable();
 await page.locator('button[data-timeline-zoom="week"]').click();await stable();
 await row('build').waitFor();

 // Sequential: arrows out of build/submit/review, into submit/review/launch; later ones faded; build is the next action.
 for(const n of ['build','submit','review'])assert(await row(n).locator('.timeline-link.out:not(.dep)').count()===1,`[seq-out] ${n}`);
 for(const n of ['submit','review','launch'])assert(await row(n).locator('.timeline-link.in:not(.broken):not(.dep)').count()===1,`[seq-in] ${n}`);
 assert(await row('build').locator('.timeline-link.in').count()===0,'[seq-in] first action has no incoming arrow');
 assert(await row('build').locator('.timeline-name .timeline-next').count()===1,'[next] build is the next action');
 for(const n of ['submit','review','launch'])assert((await row(n).getAttribute('class')).includes('blocked'),`[blocked] ${n}`);
 assert(!(await row('build').getAttribute('class')).includes('blocked'),'[blocked] build is available');
 const outX=await row('build').locator('.timeline-link.out:not(.dep)').evaluate(el=>el.getBoundingClientRect().left),inX=await row('submit').locator('.timeline-link.in:not(.dep)').evaluate(el=>el.getBoundingClientRect().left);
 assert(Math.abs(outX-inX)<1,`[seq-align] arrow segments line up ${outX} ${inX}`);
 // Milestone diamond for a due-only action.
 assert(await row('launch').locator('.timeline-marker.milestone').count()===1,'[milestone] diamond for a task marked milestone');
 const dl=await row('deadline').locator('.timeline-bar').boundingBox(),dlFlag=await row('deadline').locator('.timeline-due-flag').boundingBox();
 assert(await row('deadline').locator('.timeline-marker').count()===0&&dl&&dlFlag&&dlFlag.x>=dl.x+dl.width,'[due-only] one-day bar with a red flag, not a diamond');
 console.log('PASS [sequential] arrows, faded blocked actions, next action, milestone');

 // Parallel: no arrows, parent bracket spans its children, summary bar and progress.
 for(const n of ['clean','e2e','license'])assert(await row(n).locator('.timeline-link:not(.dep)').count()===0,`[parallel] no arrows on ${n}`);
 assert(await row('clean').locator('.timeline-bracket').count()===1,'[bracket] parent drawn as bracket');
 const bracket=await row('clean').locator('.timeline-bracket').boundingBox(),child=await row('license').locator('.timeline-bar').boundingBox();
 assert(bracket&&child&&bracket.x+bracket.width>=child.x+child.width-1,'[bracket] covers its last child');
 const progress=await page.locator(`[data-timeline-project="${id('par')}"] .timeline-progress`).innerText();
 assert(progress==='3/8',`[progress] parallel project ${progress}`);
 assert(await page.locator(`[data-timeline-project="${id('seq')}"] .timeline-summary`).count()===1,'[summary] sequential project bar');
 assert(await page.locator(`[data-timeline-project="${id('seq')}"] .timeline-kind`).innerText()==='依序','[kind] sequential chip');
 // Planned vs actual: done early = faded rest + tick; done late = bar runs on with red hatching; a point gets a dotted line.
 assert(await row('done').locator('.timeline-unused-segment').count()===1&&await row('done').locator('.timeline-done-line').count()===1,'[actual-early] tick and faded rest');
 assert(await row('slow').locator('.timeline-late-segment').count()===1,'[actual-late] red hatching past due');
 const slow=await row('slow').locator('.timeline-bar').boundingBox(),day=await page.locator('.timeline-grid').evaluate(g=>parseFloat(getComputedStyle(g).getPropertyValue('--day-width')));
 assert(slow&&Math.abs(slow.width-(4*day-4))<2,`[actual-late] bar runs to the completion day ${slow?.width} ${day}`);
 assert(await row('ping').locator('.timeline-marker .timeline-done-mark').count()===1,'[done-diamond] ✓ on a completed diamond');
 assert(await row('ping').locator('.timeline-done-link.late').count()===1&&await row('ping').locator('.timeline-done-point').count()===1,'[actual-point] dotted line to completion day');
 assert((await row('slow').locator('.timeline-bar').getAttribute('title')).includes('比到期日晚 2 天'),'[actual-title] hover says how late');
 assert((await row('quit').getAttribute('class')).includes('dropped'),'[dropped] dropped action still drawn');
 assert((await row('done').getAttribute('class')).includes('done')&&await row('done').locator('.timeline-done-mark').count()===1,'[done] completed action drawn with a check');
 console.log('PASS [parallel] bracket, summary bar, progress');
 // Collapse: a parent action hides its subtasks but keeps its bracket; a project hides its actions; remembered on reload.
 const fold=k=>page.locator(`[data-timeline-fold="${k}"]`);
 await fold(`task:${id('clean')}`).click();await row('e2e').waitFor({state:'detached'});
 assert(await row('license').count()===0&&await row('clean').locator('.timeline-bracket').count()===1,'[fold-task] children hidden, bracket kept');
 assert(await fold(`task:${id('clean')}`).getAttribute('aria-expanded')==='false','[fold-task] aria-expanded');
 await fold(`project:${id('par')}`).click();await row('clean').waitFor({state:'detached'});
 await shot('collapsed');
 await page.reload();await stable();await page.locator(`[data-timeline-project="${id('par')}"]`).waitFor();
 assert(await row('clean').count()===0,'[fold-persist] project stays collapsed after reload');
 await fold(`project:${id('par')}`).click();await row('clean').waitFor();assert(await row('e2e').count()===0,'[fold-persist] parent stays collapsed');
 await fold(`task:${id('clean')}`).click();await row('e2e').waitFor();
 console.log('PASS [fold] collapse parent action and project, remembered');

 // Overlap: red connector on the second action.
 assert(await row('second').locator('.timeline-link.in.broken:not(.dep)').count()===1,'[broken] overlap shows a red connector');
 console.log('PASS [broken] overlapping sequential actions');
 await shot('relations');
 // CSV export: what the timeline shows, BOM for Excel, sequence and next action for the sequential project.
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#timeline-export').click()]);
 assert(download.suggestedFilename()==='TaskIndex-timeline-2026-11-09-2026-11-15.csv',`[csv-name] ${download.suggestedFilename()}`);
 const { readFile }=await import('node:fs/promises');const bytes=await readFile(await download.path());
 assert(bytes[0]===0xEF&&bytes[1]===0xBB&&bytes[2]===0xBF,'[csv-bom] UTF-8 BOM for Excel');
 const lines=bytes.toString('utf8').slice(1).trim().split('\r\n'),head=lines[0].split(','),col=(line,k)=>line.split(',')[head.indexOf(k)];
 assert(head.join(',')==='project,folder_path,project_type,task,depth,parent_task,defer,planned,planned_end,due,milestone,estimate_minutes,status,availability,sequence,next_action,predecessors,scheduled,url','[csv-header] '+lines[0]);
 const line=n=>lines.find(l=>l.split(',')[3]===`${n} ${unique}`);
 assert(col(line('build'),'sequence')==='1'&&col(line('launch'),'sequence')==='4','[csv-sequence]');
 assert(col(line('build'),'next_action')==='yes'&&col(line('submit'),'next_action')==='','[csv-next]');
 assert(col(line('license'),'parent_task')===`clean ${unique}`&&col(line('license'),'depth')==='1','[csv-parent]');
 assert(col(line('build'),'due')==='2026-11-10T17:00'&&col(line('build'),'project_type')==='sequential','[csv-dates]');
 assert(col(line('launch'),'predecessors')===`review ${unique} FS+1d`&&col(line('build'),'predecessors')==='','[csv-predecessors]');
 assert(col(line('build'),'url').endsWith(`/app/#/task/${id('build')}`),'[csv-url]');
 console.log('PASS [csv] export');

 // Dependencies on the timeline: launch waits for review (+1 day, kept); second waits for build +3 days but starts earlier
 // (red, drawn upward because build's project is listed below).
 assert(await row('launch').locator('.timeline-link.dep:is(.in,.hook-in):not(.dep-broken)').count()===1,'[dep-arrow] review → launch');
 assert((await row('launch').locator('.timeline-dep-lag').innerText())==='+1 天','[dep-lag] +1 day label');
 assert(await row('second').locator('.timeline-link.dep:is(.in,.hook-in).up.dep-broken').count()===1,'[dep-broken] upward red arrow');
 assert((await row('second').locator('.timeline-dep-note').innerText()).startsWith(`要等「build ${unique}」`),'[dep-note] says what it waits for');
 assert(await row('build').locator('.timeline-link.dep:is(.out,.hook-out,.drop-out).up').count()===1,'[dep-out] build sends the arrow up');
 for(const p of ['par','seq'])assert(await page.locator(`[data-timeline-project="${id(p)}"] .timeline-link.dep.through`).count()===1,`[dep-through] line continues across the ${p} project row`);
 const down=await row('send').locator('.timeline-link.dep.in.down:not(.dep-broken)').boundingBox(),diamond=await row('paper').locator('.timeline-marker').boundingBox();
 assert(down&&diamond&&Math.abs(down.x-(diamond.x+diamond.width/2))<3,`[dep-diamond] straight down from the diamond centre ${down?.x} ${diamond?.x}`);
 assert(await row('second').locator('.timeline-conflict-dot').count()===1,'[conflict-dot] red mark by the name');
 await page.locator(`[data-timeline-fold="project:${id('seq')}"]`).click();await row('build').waitFor({state:'detached'});
 assert((await page.locator(`[data-timeline-project="${id('seq')}"] .timeline-conflicts`).innerText())==='衝突 1','[conflict-hidden] collapsed project counts the broken link');
 await page.locator(`[data-timeline-fold="project:${id('seq')}"]`).click();await row('build').waitFor();
 const saved=await page.evaluateHandle(()=>[document.scrollingElement,...document.querySelectorAll('.timeline-scroll,main,.content,.timeline-pane')].map(e=>[e,e.scrollTop,e.scrollLeft]));
 for(const mid of ['xmid','xe','xh']){await row(mid).scrollIntoViewIfNeeded();const bar=await row(mid).locator('.timeline-bar').boundingBox(),line=await row(mid).locator('.timeline-link.dep.through').boundingBox();
  assert(bar&&line&&(line.x+line.width<bar.x||line.x>bar.x+bar.width),`[dep-around] the line misses the bar in ${mid}: line ${line?.x} bar ${bar?.x}–${bar&&bar.x+bar.width}`);}
 await saved.evaluate(list=>list.forEach(([e,t,l])=>{e.scrollTop=t;e.scrollLeft=l;}));await stable();
 console.log('PASS [dependencies] timeline arrows, lag label, broken order, diamonds, conflicts never hidden');

 // Design canvas: thin defer line up to the planned day, red due flag after the bar, waiting = hatched with a chip.
 const planBar=await row('plan').locator('.timeline-bar').boundingBox(),deferLine=await row('plan').locator('.timeline-defer-line').boundingBox(),flag=await row('plan').locator('.timeline-due-flag').boundingBox();
 assert(deferLine&&planBar&&deferLine.x<planBar.x&&Math.abs(deferLine.x+deferLine.width-planBar.x)<4,`[defer-line] runs up to the bar ${deferLine?.x} ${planBar?.x}`);
 assert(flag&&planBar&&flag.x>=planBar.x+planBar.width&&flag.x<planBar.x+planBar.width+8,'[due-flag] right after the bar');
 assert(await row('build').locator('.timeline-defer-line').count()===0,'[defer-line] none without a later planned day');
 assert((await row('wait').getAttribute('class')).includes('waiting')&&(await row('wait').locator('.timeline-waiting-chip').innerText())==='等待中','[waiting] tag under Waiting');
 assert((await row('wait').locator('.timeline-bar').evaluate(el=>getComputedStyle(el).backgroundImage)).includes('repeating-linear-gradient'),'[waiting] hatched bar');
 assert(await row('slow').locator('.timeline-due-flag').count()===0&&await row('slow').locator('.timeline-link-handle:not(.start)').count()===1&&await row('quit').locator('.timeline-link-handle').count()===0,'[closed] no flag on a completed action; it keeps the link dot, a dropped one has none');
 // Drag from build's end dot onto license: license now waits for build (finish → start).
 const dragTo=async(from,to,dot='.timeline-link-handle:not(.start)')=>{await row(from).hover();const h=await row(from).locator(dot).boundingBox(),target=await row(to).locator('.timeline-bar').boundingBox();
  await page.mouse.move(h.x+h.width/2,h.y+h.height/2);await page.mouse.down();await page.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:8});
  assert((await row(to).getAttribute('class')).includes('link-target'),`[drag] ${to} highlighted`);assert(await page.locator('.timeline-drag-line').count()===1,'[drag] line follows the pointer');
  return target;};
 const target=await dragTo('build','license');await shot('drag-link');await page.mouse.up();await stable();
 await row('license').locator('.timeline-link.dep:is(.in,.hook-in)').waitFor();
 assert(await page.locator('.timeline-drag-line').count()===0&&!(await row('license').getAttribute('class')).includes('link-target'),'[drag] cleaned up');
 // Escape cancels a drag.
 await dragTo('e2e','plan');await page.keyboard.press('Escape');await page.mouse.up();await stable();
 assert(await row('plan').locator('.timeline-link.dep:is(.in,.hook-in)').count()===0,'[drag-cancel] Escape adds nothing');
 // Click the arrow: set 2 days, then remove the link.
 await row('license').locator('.timeline-dep-hit').click();const card=page.locator('.timeline-dep-card');await card.waitFor();
 assert((await card.locator('h2').innerText())===`build ${unique} → license ${unique}`,'[dep-card] names both actions');
 await card.locator('input').fill('2');await card.locator('input').press('Enter');await stable();
 assert((await row('license').locator('.timeline-dep-lag').innerText())==='+2 天','[dep-card] lag saved');
 await row('license').locator('.timeline-dep-hit').click();await page.locator('.timeline-dep-card [data-dep-remove]').click();await stable();
 assert(await row('license').locator('.timeline-link.dep:is(.in,.hook-in)').count()===0&&await row('license').locator('.timeline-dep-hit').count()===0,'[dep-card] removed');
 // The dot before the bar: license then waits for wait to start (SS). Dropping it again adds nothing; the card removes it.
 const lastDeps=async()=>{const tx=await (await fetch(base+'/v1/tx?after=0',{headers:{Authorization:`Bearer ${token}`}})).json();return tx.transactions.flatMap(x=>x.payload.ops).filter(o=>o.op==='set'&&o.id===id('license')&&o.field==='dependsOn').at(-1).value;};
 assert(await row('wait').locator('.timeline-link-handle.start').count()===1&&await row('quit').locator('.timeline-link-handle.start').count()===0,'[start-dot] not on dropped bars');
 await dragTo('wait','license','.timeline-link-handle.start');await page.mouse.up();await stable();await row('license').locator('.timeline-link.dep:is(.in,.hook-in)').waitFor();
 {const d=await lastDeps();assert(d.length===1&&d[0].taskId===id('wait')&&d[0].type==='SS'&&d[0].lagDays===0,'[start-dot] SS link saved: '+JSON.stringify(d));}
 await dragTo('wait','license','.timeline-link-handle.start');await page.mouse.up();await stable();assert((await lastDeps()).length===1,'[start-dot] same link not added twice');
 await row('license').locator('.timeline-dep-hit').click();await page.locator('.timeline-dep-card [data-dep-remove]').click();await stable();
 assert(await row('license').locator('.timeline-link.dep:is(.in,.hook-in)').count()===0,'[start-dot] removed');
 // A completed action can be linked from too: license then waits for done (FS).
 await dragTo('done','license');await page.mouse.up();await stable();
 {const d=await lastDeps();assert(d.length===1&&d[0].taskId===id('done')&&d[0].type==='FS','[closed-link] completed action as predecessor: '+JSON.stringify(d));}
 await row('license').locator('.timeline-dep-hit').click();await page.locator('.timeline-dep-card [data-dep-remove]').click();await stable();
 console.log('PASS [canvas] defer line, due flag, waiting hatch; drag to link (end dot FS, start dot SS), arrow card');
 // Adding from a scoped timeline: the new action goes to that project and shows under 未設日期; without a scope there is no add row.
 assert(await page.locator('#new-task').count()===0,'[add] no add row without a scope');
 await page.evaluate(h=>location.hash=h,`#/timeline/scope/project/${id('drg')}`);await stable();await page.locator('#new-task').waitFor();
 assert((await page.locator('#new-task').getAttribute('placeholder')).includes(`drg ${unique}`),'[add] says where it goes: '+await page.locator('#new-task').getAttribute('placeholder'));
 await page.locator('#new-task').fill(`added ${unique}`);await page.locator('#new-task').press('Enter');await stable();
 {const tx=await (await fetch(base+'/v1/tx?after=0',{headers:{Authorization:`Bearer ${token}`}})).json(),made=tx.transactions.flatMap(x=>x.payload.ops).find(o=>o.op==='create'&&o.entity==='task'&&o.fields.name===`added ${unique}`);
  assert(made&&made.fields.location.kind==='project'&&made.fields.location.id===id('drg'),'[add] created in the scoped project: '+JSON.stringify(made?.fields.location));}
 assert(page.url().includes(`/timeline/scope/project/${id('drg')}`),'[add] stays on the timeline');assert((await page.locator('.timeline').innerText()).includes(`added ${unique}`),'[add] listed (未設日期)');
 await page.evaluate(()=>location.hash='#/timeline');await page.waitForFunction(()=>location.hash==='#/timeline');await stable();await page.locator('button[data-timeline-zoom="week"]').click();await stable();await row('build').waitFor();
 console.log('PASS [add] add row in a scoped timeline');
 // Custom range: typed from the date label, fits the width, kept per scope, pages by its own length; a zoom button leaves it.
 {const span=()=>page.locator('.timeline-scroll').evaluate(el=>`${el.dataset.timelineFrom}~${el.dataset.timelineTo}`),plus=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);};
  const openCard=async()=>{await page.locator('#timeline-range').click();await page.locator('#timeline-range-form').waitFor();};
  await page.evaluate(h=>location.hash=h,`#/timeline/scope/project/${id('seq')}`);await stable();
  await openCard();await page.locator('#timeline-range-from').fill('20260901');await page.locator('#timeline-range-to').fill('2027/2/28');await page.locator('#timeline-range-to').press('Enter');await stable();
  assert(await span()==='2026-09-01~2027-02-28','[range] applied: '+await span());
  assert(await page.locator('#timeline-range-form').count()===0&&await page.locator('[data-timeline-zoom][aria-pressed=true]').count()===0,'[range] card closed, no zoom pressed');
  assert((await page.locator('#timeline-range').innerText()).includes('2026/9/1'),'[range] label: '+await page.locator('#timeline-range').innerText());
  assert(await page.locator('.timeline-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth+2),'[range] fits the width');await shot('range');
  await page.reload();await stable();assert(await span()==='2026-09-01~2027-02-28','[range] remembered after reload');
  await page.locator('button[data-timeline-pan="1"]').click();await stable();assert(await span()===`2027-03-01~${plus('2027-03-01',180)}`,'[range] next pages by its length: '+await span());
  await page.locator('button[data-timeline-pan="-1"]').click();await stable();assert(await span()==='2026-09-01~2027-02-28','[range] previous');
  // Errors stay in the card; Escape closes it without changing anything.
  await openCard();await page.locator('#timeline-range-from').fill('20261201');await page.locator('#timeline-range-to').fill('20261101');await page.locator('#timeline-range-to').press('Enter');
  assert((await page.locator('.timeline-range-error').innerText())==='結束日在開始日之前。','[range] order error');
  await page.locator('#timeline-range-to').fill('20271231');await page.locator('#timeline-range-to').press('Enter');assert((await page.locator('.timeline-range-error').innerText())==='最長一年。','[range] too long');
  await page.locator('#timeline-range-to').fill('abc');await page.locator('#timeline-range-to').press('Enter');assert((await page.locator('.timeline-range-error').innerText()).startsWith('請輸入兩個日期'),'[range] invalid');
  await page.keyboard.press('Escape');await page.locator('#timeline-range-form').waitFor({state:'detached'});assert(await span()==='2026-09-01~2027-02-28','[range] Escape keeps the range');
  // 整個範圍: the open work of seq (11/9 to 11/15) with 3 days either side.
  await openCard();await page.locator('#timeline-range-fit').click();await stable();assert(await span()==='2026-11-06~2026-11-18','[range] whole span: '+await span());
  // Another scope does not inherit it; a zoom button leaves the range.
  await page.evaluate(h=>location.hash=h,`#/timeline/scope/project/${id('drg')}`);await stable();assert(await page.locator('[data-timeline-zoom][aria-pressed=true]').count()===1,'[range] per scope');
  await page.evaluate(h=>location.hash=h,`#/timeline/scope/project/${id('seq')}`);await stable();assert(await span()==='2026-11-06~2026-11-18','[range] back to seq');
  await page.locator('button[data-timeline-zoom="week"]').click();await stable();assert(await page.locator('button[data-timeline-zoom="week"]').getAttribute('aria-pressed')==='true'&&await span()!=='2026-11-06~2026-11-18','[range] zoom leaves it');
  await page.evaluate(()=>location.hash='#/timeline');await page.waitForFunction(()=>location.hash==='#/timeline');await stable();await page.locator('button[data-timeline-zoom="week"]').click();await stable();await row('build').waitFor();
  console.log('PASS [range] custom range: typed, fits, remembered per scope, pages, errors, whole span, zoom leaves it');}
 // Drag an action's name: onto another action = its last subtask, onto a project line = top level; not into its own subtask; Escape cancels; undo.
 {const loc=async n=>{const tx=await (await fetch(base+'/v1/tx?after=0',{headers:{Authorization:`Bearer ${token}`}})).json();const last=tx.transactions.flatMap(x=>x.payload.ops).filter(o=>o.id===id(n)&&(o.op==='create'||o.op==='set'&&o.field==='location')).at(-1);const l=last.op==='set'?last.value:last.fields.location;return `${l.kind}:${l.id??''}`;};
  const nameDrag=async(from,to,check)=>{const h=await row(from).locator('.timeline-name-text').boundingBox(),b=await to.boundingBox();await page.mouse.move(h.x+h.width/2,h.y+h.height/2);await page.mouse.down();await page.mouse.move(b.x+60,b.y+b.height/2,{steps:10});if(check)await check();await page.mouse.up();await stable();};
  const label=n=>row(n).locator('.timeline-label'),tipText=()=>page.locator('.timeline-drag-tip').innerText();
  await nameDrag('plan',label('clean'),async()=>{assert((await row('clean').getAttribute('class')).includes('move-target'),'[move] target lit');assert((await tipText())===`放進「clean ${unique}」底下`,'[move] tip: '+await tipText());await shot('move-drag');});
  assert(await loc('plan')===`task:${id('clean')}`,'[move] plan is now under clean: '+await loc('plan'));
  assert((await page.locator('.toast').innerText()).includes(`plan ${unique}`),'[move] toast');assert(await page.locator('.task-inspector').count()===0,'[move] a drag does not open the task');
  await page.locator('#toast-undo').click();await stable();assert(await loc('plan')===`project:${id('par')}`,'[move] undo puts it back');
  await nameDrag('license',page.locator(`[data-timeline-project="${id('par')}"] .timeline-label`),async()=>assert((await tipText())===`移到「par ${unique}」最上層`,'[move] project tip: '+await tipText()));
  assert(await loc('license')===`project:${id('par')}`,'[move] license to the top level');
  await nameDrag('clean',label('e2e'),async()=>{assert(await page.locator('.move-target').count()===0&&(await tipText()).startsWith('移動「'),'[move] not into its own subtask');});
  assert(await loc('clean')===`project:${id('par')}`,'[move] clean unchanged');
  await nameDrag('plan',label('clean'),async()=>{await page.keyboard.press('Escape');});assert(await loc('plan')===`project:${id('par')}`,'[move] Escape cancels');
  // Desktop: undated actions sit in the left column (docs/timeline.md, 未設日期欄). Dropped on a name = the same move.
  {await page.evaluate(h=>location.hash=h,`#/timeline/scope/project/${id('drg')}`);await stable();
   if(await page.locator('.timeline-tray-rail').count()){await page.locator('#timeline-tray-toggle').click();await stable();}
   const card=()=>page.locator('[data-tray-task]').filter({hasText:`added ${unique}`});await card().waitFor();
   assert(await page.locator('.timeline-unscheduled').count()===0,'[tray] no bottom section on desktop');
   const ops=async()=>(await (await fetch(base+'/v1/tx?after=0',{headers:{Authorization:`Bearer ${token}`}})).json()).transactions.flatMap(x=>x.payload.ops);
   const madeId=(await ops()).find(o=>o.op==='create'&&o.fields.name===`added ${unique}`).id;
   const cardDrag=async(x,y,check)=>{const h=await card().boundingBox();await page.mouse.move(h.x+h.width/2,h.y+h.height/2);await page.mouse.down();await page.mouse.move(x,y,{steps:12});if(check)await check();await page.mouse.up();await stable();};
   // The top quarter of a name = before it on the same level (a line); the middle = inside it (an indented preview row).
   {const r=await row('mover').boundingBox(),b=await label('mover').boundingBox(),count=async()=>(await ops()).filter(o=>o.op==='set'&&o.id===madeId).length,n0=await count();
    await cardDrag(b.x+60,r.y+r.height-3,async()=>{assert((await tipText())===`排在「mover ${unique}」之後（同一層）`,'[tray] after tip: '+await tipText());assert(await page.locator('.timeline-drop-line').isVisible(),'[tray] line between rows');await shot('tray-after');});
    const placed=(await ops()).filter(o=>o.op==='set'&&o.id===madeId&&o.field==='location').at(-1);
    assert(await count()>n0&&(!placed||placed.value.kind!=='task'||placed.value.id!==id('mover')),'[tray] after mover = same level, not inside: '+JSON.stringify(placed?.value));
    assert(await card().count()===1,'[tray] still undated after a move');}
   {const b=await label('mover').boundingBox();await cardDrag(b.x+60,b.y+b.height/2,async()=>{assert((await row('mover').getAttribute('class')).includes('move-target'),'[tray] name target lit');assert((await page.locator('.timeline-drop-preview').innerText()).includes(`added ${unique}`),'[tray] inside preview row');await shot('tray-inside');});}
   const moved=(await ops()).filter(o=>o.op==='set'&&o.id===madeId&&o.field==='location').at(-1);
   assert(moved?.value.kind==='task'&&moved.value.id===id('mover'),'[move] undated action into mover: '+JSON.stringify(moved?.value));
   // Dropped on a day = planned for that one day (08:00 to 17:00); any row, only the column counts. Escape cancels; undo.
   const dayCell=page.locator('.timeline-days>[data-timeline-day]').nth(2),day=await dayCell.getAttribute('data-timeline-day'),dayBox=await dayCell.boundingBox(),rowBox=await row('mover').boundingBox();
   await cardDrag(dayBox.x+dayBox.width/2,rowBox.y+rowBox.height/2,async()=>{await page.keyboard.press('Escape');});
   assert(!(await ops()).some(o=>o.op==='set'&&o.id===madeId&&o.field==='plannedAt'),'[tray] Escape cancels');
   await cardDrag(dayBox.x+dayBox.width/2,rowBox.y+rowBox.height/2,async()=>{assert(await page.locator('.timeline-day-target').isVisible(),'[tray] day column lit');assert((await page.locator('.timeline-drop-row').innerText()).includes(`＋ added ${unique}`)&&await page.locator('.timeline-drop-row-bar').isVisible(),'[tray] + row with a dashed bar on the day');assert((await tipText()).startsWith('計畫 ')&&(await tipText()).endsWith('· 1 天'),'[tray] tip: '+await tipText());await shot('tray-drag');});
   const set=f=>(await_ops=>await_ops.filter(o=>o.op==='set'&&o.id===madeId&&o.field===f).at(-1)?.value);const after=await ops();
   assert(set('plannedAt')(after)===`${day}T08:00`&&set('plannedEndAt')(after)===`${day}T17:00`,'[tray] planned that day: '+set('plannedAt')(after)+' '+set('plannedEndAt')(after));
   assert(!after.some(o=>o.op==='set'&&o.id===madeId&&['dueAt','deferAt'].includes(o.field)),'[tray] defer and due untouched');
   assert((await page.locator('.toast').innerText()).includes(`已排入「added ${unique}」`),'[tray] toast');
   assert(await card().count()===0&&await page.locator(`[data-timeline-task="${madeId}"] .timeline-bar`).count()===1,'[tray] leaves the column, drawn as a bar');await shot('tray-scheduled');
   await page.locator('#toast-undo').click();await stable();await card().waitFor();
   // Collapsed to a rail and remembered.
   await page.locator('#timeline-tray-toggle').click();await stable();assert(await page.locator('.timeline-tray-rail').isVisible()&&!await page.locator('.timeline-tray').count(),'[tray] collapses');
   await page.reload();await stable();assert(await page.locator('.timeline-tray-rail').count()===1,'[tray] collapse remembered');await page.locator('#timeline-tray-toggle').click();await stable();await card().waitFor();}
  await page.evaluate(()=>location.hash='#/timeline');await page.waitForFunction(()=>location.hash==='#/timeline');await stable();await page.locator('button[data-timeline-zoom="week"]').click();await stable();await row('build').waitFor();
  console.log('PASS [move] drag a name into an action or to a project line; from 未設日期 too; no cycles; Escape; undo');
  // A timeline scoped to a project offers Focus and stays on the timeline under the focus banner.
  {await page.evaluate(h=>location.hash=h,`#/timeline/scope/project/${id('drg')}`);await stable();await page.locator('#focus-start').click();await page.locator('.focus-banner').waitFor();
   assert(page.url().includes(`/timeline/scope/project/${id('drg')}`),'[focus] stays on the timeline: '+page.url());await shot('timeline-focus');await page.locator('#focus-exit').click();await stable();
   await page.evaluate(()=>location.hash='#/timeline');await page.waitForFunction(()=>location.hash==='#/timeline');await stable();assert(await page.locator('#focus-start').count()===0,'[focus] no Focus without a scope');
   await page.locator('button[data-timeline-zoom="week"]').click();await stable();await row('build').waitFor();}
  console.log('PASS [focus] scoped timeline: Focus button, stays on the timeline; none without a scope');
  console.log('PASS [tray] 未設日期 column: name top = before (line), name middle = inside (preview row), day = plan (+ row), Escape, undo, collapse remembered');}
 // Draft schedule (docs/timeline.md, 草稿排程): the mockup example. Only lengths (estimateMinutes) and dependencies, a
 // project start of 11/16; drafts are dashed and unsaved until applied, then written as planned dates in one undoable step.
 {const day8=n=>({estimateMinutes:n*480}),fs=(n,lagDays=0)=>({taskId:id(n),type:'FS',lagDays}),inD=(n,f)=>create('task',n,{location:{kind:'project',id:id('dft')},...f});
  const seed=[create('folder','dlanef'),create('project','dft',{kind:'parallel',folderId:id('dlanef'),plannedAt:'2026-11-16T08:00'}),inD('dsample',day8(3)),inD('dcall',day8(1)),inD('dlab',{...day8(5),dependsOn:[fs('dsample'),fs('dcall')]}),inD('dreport',{...day8(4),dependsOn:[fs('dlab')]}),inD('dapprove',{...day8(2),dueAt:'2026-12-03T17:00',dependsOn:[fs('dreport',1)]}),
   // Another project with planned work during the drafts (busy numbers, grey lane).
   create('project','dother',{kind:'parallel'}),create('task','dsite',{location:{kind:'project',id:id('dother')},plannedAt:'2026-11-17T08:00',plannedEndAt:'2026-11-18T17:00'}),create('task','dmemo',{location:{kind:'project',id:id('dother')},plannedAt:'2026-11-17T08:00'}),
   // A project in a folder: its timeline is away from a focus on dft (projects outside folders hand the focus to each other).
   create('folder','dfold'),create('project','daway',{kind:'parallel',folderId:id('dfold')}),create('task','dfar',{location:{kind:'project',id:id('daway')},plannedAt:'2027-03-02T08:00'})];
  const head=await (await fetch(base+'/v1/tx?after=0',{headers:{Authorization:`Bearer ${token}`}})).json();
  const w=await fetch(base+'/v1/tx',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[head.transactions.at(-1).id],hlc:`${Date.now()}.0000.trel`,payload:{v:1,ops:seed}}]})});assert(w.ok,'[draft] seed '+w.status);
  const allOps=async()=>(await (await fetch(base+'/v1/tx?after=0&limit=500',{headers:{Authorization:`Bearer ${token}`}})).json()).transactions.flatMap(x=>x.payload.ops);
  const last=(ops,n,f)=>ops.filter(o=>o.op==='set'&&o.id===id(n)&&o.field===f).at(-1)?.value;
  const names=['dsample','dcall','dlab','dreport','dapprove'],draftBar=n=>row(n).locator('.timeline-bar.draft');
  await page.reload();await stable();await page.evaluate(h=>location.hash=h,`#/timeline/scope/project/${id('dft')}`);await stable();await page.locator('button[data-timeline-zoom="week"]').click();await stable();
  if(await page.locator('#timeline-draft').getAttribute('aria-pressed')==='true'){await page.locator('#timeline-draft').click();await stable();}
  assert(await page.locator('.timeline-bar.draft').count()===0&&await page.locator(`[data-tray-task="${id('dlab')}"]`).count()===1,'[draft] off: undated actions wait in the column');
  const before=(await allOps()).length;await page.locator('#timeline-draft').click();await stable();
  {const r=await page.locator('.timeline-scroll').evaluate(el=>({from:el.dataset.timelineFrom,to:el.dataset.timelineTo}));assert(r.from<='2026-11-16'&&r.to>='2026-11-16','[draft] turning drafts on pages to the first one: '+JSON.stringify(r));}
  await page.locator('button[data-timeline-zoom="quarter"]').click();await stable();
  for(const n of names)assert(await draftBar(n).count()===1,`[draft] dashed bar for ${n}`);
  assert(await page.locator('.timeline-tray').count()===0,'[draft] nothing left undated in the column');
  assert((await row('dlab').locator('.timeline-draft-chip').first().innerText())==='5 天','[draft] length chip');
  assert((await row('dapprove').innerText()).includes('晚 1 天'),'[draft] late against due');
  assert(await page.locator('#timeline-draft-start').inputValue()==='2026-11-16','[draft] start shown');
  assert((await page.locator('#timeline-draft-apply').innerText()).includes('5 個'),'[draft] apply count');
  assert(await draftBar('dlab').getAttribute('data-drag-mode')==='move'&&await draftBar('dlab').getAttribute('data-draft')==='1','[draft] draft bars can be dragged (they become planned)');
  // Other projects while drafting: a number per day (red with the drafts over 2 a day), its list, the grey lane.
  await page.locator('button[data-timeline-zoom="month"]').click();await stable();
  {const busy=page.locator('[data-draft-busy="2026-11-17"]');assert(await busy.count()===1,'[draft] busy number on 11/17');
   assert(Number(await busy.innerText())>=2&&await busy.evaluate(e=>e.classList.contains('over')),'[draft] 11/17 is over the limit with the drafts');
   await busy.click();const pop=page.locator('#timeline-busy-2026-11-17');await pop.waitFor();const text=await pop.innerText();
   assert(text.includes(`dsite ${unique}`)&&text.includes(`dmemo ${unique}`),'[draft] busy list names the other work: '+text);
   await page.keyboard.press('Escape');assert(await pop.isHidden(),'[draft] Escape closes the list');
   assert(await page.locator('[data-draft-busy="2026-11-13"]').count()===0,'[draft] no number on a day without drafts');
   {const day=page.locator('[data-timeline-day="2026-11-16"]'),label=await day.evaluate(e=>{const r=document.createRange();r.selectNodeContents(e);const b=e.querySelector('[data-draft-busy]');const rects=[...e.childNodes].filter(n=>n!==b).flatMap(n=>{const rr=document.createRange();rr.selectNodeContents(n);return [...rr.getClientRects()];});const bb=b?.getBoundingClientRect();return {overlap:!!bb&&rects.some(x=>x.width>0&&x.bottom>bb.top+0.5&&x.top<bb.bottom-0.5&&x.right>bb.left&&x.left<bb.right)};});assert(!label.overlap,'[draft] the number does not cover the date');}
   await page.locator('button[data-timeline-zoom="week"]').click();await stable();await shot('draft-busy-week');await page.locator('button[data-timeline-zoom="month"]').click();await stable();
   // A one-project scope: no grey lane and no toggle (like a one-project focus); the busy numbers stay.
   assert(await page.locator('[data-timeline-other]').count()===0&&await page.locator('#timeline-others').count()===0,'[draft-scope] other projects shown in a one-project scope');
   // The grey lane, in a folder scope holding dft.
   await page.evaluate(h=>location.hash=h,`#/timeline/scope/folder/${id('dlanef')}`);await stable();
   if(await page.locator('#timeline-draft').getAttribute('aria-pressed')!=='true'){await page.locator('#timeline-draft').click();await stable();}
   await page.locator('button[data-timeline-zoom="month"]').click();await stable();
   assert(await page.locator('[data-draft-busy="2026-11-17"]').count()===1,'[draft-scope] busy number in the folder scope');
   if(await page.locator('#timeline-others').getAttribute('aria-pressed')!=='true'){await page.locator('#timeline-others').click();await stable();}
   const lane=page.locator(`[data-timeline-other="${id('dother')}"]`);assert(await lane.count()===1&&await lane.locator('.timeline-other-sum').count()===2,'[draft] grey lane: one summary row per project');
   assert(await page.locator('.timeline-other-bar').count()===0,'[draft] grey lane starts collapsed');
   await lane.locator('[data-timeline-fold]').click();await stable();assert(await page.locator('.timeline-other-bar').count()>=2,'[draft] expanded lane shows the actions');
   {const h=await page.locator('.timeline-others-task').first().evaluate(e=>e.getBoundingClientRect().height),g=await lane.evaluate(e=>e.getBoundingClientRect().height);assert(Math.abs(h-g)<1,`[draft] lane rows keep the row height: ${h} vs ${g}`);}
   await shot('draft-others');
   // Back to the one-project scope: the lane and its button step aside, the busy numbers stay; the folder scope brings them back.
   await page.evaluate(h=>location.hash=h,`#/timeline/scope/project/${id('dft')}`);await stable();await page.locator('button[data-timeline-zoom="month"]').click();await stable();
   assert(await page.locator('[data-timeline-other]').count()===0&&await page.locator('#timeline-others').count()===0,'[draft-scope] other projects shown in a one-project scope');
   assert(await page.locator('[data-draft-busy="2026-11-17"]').count()===1,'[draft-scope] busy number kept '+JSON.stringify(await page.evaluate(()=>({draft:document.querySelector('#timeline-draft')?.getAttribute('aria-pressed'),zoom:document.querySelector('[data-timeline-zoom][aria-pressed=true]')?.dataset.timelineZoom,busy:[...document.querySelectorAll('[data-draft-busy]')].map(x=>x.dataset.draftBusy),hash:location.hash}))));
   await page.evaluate(h=>location.hash=h,`#/timeline/scope/folder/${id('dlanef')}`);await stable();await page.locator('button[data-timeline-zoom="month"]').click();await stable();
   assert(await page.locator('[data-timeline-other]').count()>=1,'[draft-scope] lane back in the folder scope '+JSON.stringify(await page.evaluate(()=>({draft:document.querySelector('#timeline-draft')?.getAttribute('aria-pressed'),others:document.querySelector('#timeline-others')?.getAttribute('aria-pressed')??'none',hash:location.hash}))));
   await page.locator(`[data-timeline-other="${id('dother')}"] [data-timeline-fold]`).click();await stable();
   await page.locator('#timeline-others').click();await stable();assert(await page.locator('[data-timeline-other]').count()===0,'[draft] lane off');
   await page.locator('#timeline-others').click();await stable();await page.evaluate(h=>location.hash=h,`#/timeline/scope/project/${id('dft')}`);await stable();await page.locator('button[data-timeline-zoom="quarter"]').click();await stable();}
  assert((await allOps()).length===before,'[draft] drawing a draft writes nothing');await shot('draft');
  // Drag the end of a dashed bar: sample 3 → 5 working days (estimate 2400), lab after it moves right; Escape cancels; undo.
  {await page.locator('button[data-timeline-zoom="month"]').click();await stable();
   const handle=row('dsample').locator('[data-drag-mode="days"]'),labX=(await draftBar('dlab').boundingBox()).x;
   const w=Number(await page.locator('.timeline-scroll').getAttribute('data-timeline-cell-width'));
   const drag=async(dx,during)=>{await row('dsample').hover();const h=await handle.boundingBox();await page.mouse.move(h.x+h.width/2,h.y+h.height/2);await page.mouse.down();await page.mouse.move(h.x+h.width/2+dx/2,h.y+h.height/2,{steps:3});await page.mouse.move(h.x+h.width/2+dx,h.y+h.height/2,{steps:3});await during?.();};
   assert(await handle.count()===1,'[draft] end handle on a draft bar');
   await drag(2*w,async()=>{assert((await page.locator('.timeline-drag-tip').innerText()).startsWith('5 天'),'[draft] tip shows the new length: '+await page.locator('.timeline-drag-tip').innerText());await shot('draft-days-drag');await page.keyboard.press('Escape');await page.mouse.up();});
   await stable();assert(last(await allOps(),'dsample','estimateMinutes')===undefined&&(await row('dsample').locator('.timeline-draft-chip').first().innerText())==='3 天','[draft] Escape keeps the length');
   await drag(2*w,async()=>{await page.mouse.up();});await stable();
   assert(last(await allOps(),'dsample','estimateMinutes')===2400,'[draft] 5 days saved as estimate: '+last(await allOps(),'dsample','estimateMinutes'));
   assert((await row('dsample').locator('.timeline-draft-chip').first().innerText())==='5 天','[draft] chip follows');
   assert((await draftBar('dlab').boundingBox()).x>labX+w,'[draft] the next draft moves after it');
   assert((await page.locator('.toast').innerText()).includes('改成 5 個工作天'),'[draft] toast');await shot('draft-days');
   await page.locator('#toast-undo').click();await stable();assert(last(await allOps(),'dsample','estimateMinutes')===1440,'[draft] undo puts the length back');
   await page.locator('button[data-timeline-zoom="quarter"]').click();await stable();}
  // A later start moves every draft; it is the project's planned start.
  const x0=(await draftBar('dsample').boundingBox()).x;await page.locator('#timeline-draft-start').fill('2026-11-23');await page.locator('#timeline-draft-start').dispatchEvent('change');await stable();
  assert(last(await allOps(),'dft','plannedAt')==='2026-11-23T08:00','[draft] project start saved');assert((await draftBar('dsample').boundingBox()).x>x0,'[draft] drafts follow the start');
  // Double-click one dashed bar: only that action gets planned dates from its draft (sample 11/23-25); the rest stay drafts; undo.
  await draftBar('dsample').dblclick();await stable();{const pinned=await allOps();
   assert(last(pinned,'dsample','plannedAt')==='2026-11-23T08:00'&&last(pinned,'dsample','plannedEndAt')==='2026-11-25T17:00','[draft-dblclick] sample pinned at its draft dates: '+last(pinned,'dsample','plannedAt'));
   assert(last(pinned,'dlab','plannedAt')===undefined&&await draftBar('dsample').count()===0&&await draftBar('dlab').count()===1,'[draft-dblclick] only that bar became a plan');
   assert((await page.locator('.toast').innerText()).includes('已照草稿排入 11/23 → 11/25'),'[draft-dblclick] toast');await shot('draft-dblclick');
   assert(await page.evaluate(()=>location.hash.includes('/task/')),'[draft-dblclick] the first click still opens the action');
   await page.locator('#toast-undo').click();await stable();assert(await draftBar('dsample').count()===1,'[draft-dblclick] undo makes it a draft again');}
  // Paged away from every draft: the toolbar says where they are and goes there.
  assert(await page.locator('#timeline-draft-jump').count()===0,'[draft-away] no hint while drafts are in view');
  for(let i=0;i<8&&await page.locator('#timeline-draft-jump').count()===0;i++){await page.locator('[data-timeline-pan="1"]').click();await stable();}
  assert((await page.locator('#timeline-draft-jump').innerText()).includes('5 個草稿在 11/23'),'[draft-away] hint names the count and the first day: '+await page.locator('#timeline-draft-jump').innerText().catch(()=>'none'));
  assert(await page.locator('.timeline-bar.draft').count()===0,'[draft-away] drafts are out of view');await shot('draft-away');
  await page.locator('#timeline-draft-jump').click();await stable();
  assert(await draftBar('dsample').count()===1&&await page.locator('#timeline-draft-jump').count()===0,'[draft-away] the hint goes to the drafts');
  // Apply: planned dates from the draft (sample 11/23-25 … approve 12/10-11), one step, undo brings the drafts back.
  await page.locator('#timeline-draft-apply').click();await stable();const applied=await allOps();
  assert(last(applied,'dsample','plannedAt')==='2026-11-23T08:00'&&last(applied,'dsample','plannedEndAt')==='2026-11-25T17:00','[draft] sample applied');
  assert(last(applied,'dapprove','plannedAt')==='2026-12-10T08:00'&&last(applied,'dapprove','plannedEndAt')==='2026-12-11T17:00','[draft] approve applied: '+last(applied,'dapprove','plannedAt'));
  assert(await page.locator('.timeline-bar.draft').count()===0&&(await page.locator('.toast').innerText()).includes('已把 5 個任務排入計畫日期'),'[draft] applied bars are plans now');
  await page.locator('#toast-undo').click();await stable();assert(await draftBar('dlab').count()===1,'[draft] undo brings the draft back');
  // Away from the focus (another folder) the lane is not filtered by the focus: its toggle is there.
  await page.locator('#focus-start').click();await page.locator('.focus-sidebar').waitFor();await stable();assert(await page.locator('#timeline-others').count()===0,'[draft-away] no toggle while focused on the project');
  await page.evaluate(h=>location.hash=h,`#/timeline/scope/folder/${id('dfold')}`);await page.locator('.focus-away').waitFor();await stable();
  assert(await page.locator('#timeline-others').count()===1,'[draft-away] away from the focus the other-projects toggle is back');
  await page.locator('#focus-exit').click();await page.locator('.focus-sidebar').waitFor({state:'detached'});
  await page.evaluate(h=>location.hash=h,`#/timeline/scope/project/${id('dft')}`);await page.locator('#timeline-draft').waitFor();await stable();
  await page.locator('#timeline-draft').click();await stable();
  await page.evaluate(()=>location.hash='#/timeline');await page.waitForFunction(()=>location.hash==='#/timeline');await stable();await page.locator('button[data-timeline-zoom="week"]').click();await stable();
  console.log('PASS [draft] draft schedule: dashed drafts from lengths and dependencies, late chip, drag the end to change days, other projects (busy numbers, list, grey lane), start moves them, nothing saved until apply, apply and undo');}
 // A parent without dates of its own (report: two milestones on 11/12): marked on the timeline, its subtasks' span in the
 // list and the task detail, and one click fills the plan from it (undo puts it back).
 {assert(await row('clean').locator('.timeline-undated-chip').count()===0,'[undated] a parent with dates has no chip');
  await page.evaluate(h=>location.hash=h,`#/timeline/scope/project/${id('aenv')}`);await stable();await row('report').waitFor();
  assert(await page.title()===`時間軸：aenv ${unique} · TaskIndex`,'[tab-title] scoped timeline: '+await page.title());
  await shot('undated');assert((await row('report').locator('.timeline-undated-chip').innerText())==='未設日期'&&(await row('report').locator('.timeline-bracket').getAttribute('class')).includes('undated'),'[undated] chip and dashed bracket');
  await page.evaluate(h=>location.hash=h,`#/project/${id('aenv')}`);await stable();
  assert(await page.title()===`aenv ${unique} · TaskIndex`,'[tab-title] project: '+await page.title());
  const listRow=page.locator(`[data-row="${id('report')}"]`);assert((await listRow.locator('.subtask-span').innerText())==='子任務 11/12','[undated] list shows the span: '+await listRow.locator('.subtask-span').innerText());
  await page.evaluate(h=>location.hash=h,`#/project/${id('aenv')}/task/${id('report')}`);await stable();
  assert((await page.locator('.subtask-span-row').innerText()).includes('子任務 11/12'),'[undated] detail shows the span');
  await page.locator('#fill-planned').click();await stable();
  const vals=await page.evaluate(()=>['plannedAt','plannedEndAt'].map(f=>document.querySelector(`#edit-${f}`)?.value??''));
  assert(vals.join('|')==='2026-11-12 08:00|2026-11-12 17:00','[undated] filled: '+vals.join('|'));
  assert(await page.locator('.subtask-span-row').count()===0&&(await page.locator('.toast').innerText()).includes('計畫日期改成 11/12'),'[undated] row gone, toast');
  await page.locator('#toast-undo').click();await stable();assert(await page.locator('.subtask-span-row').count()===1,'[undated] undo');
  await page.evaluate(()=>location.hash='#/timeline');await page.waitForFunction(()=>location.hash==='#/timeline');await stable();await page.locator('button[data-timeline-zoom="week"]').click();await stable();await row('build').waitFor();
  console.log('PASS [undated] parent without dates: chip, dashed bracket, span in list and detail, fill and undo');}
 // An open action dragged under a completed one stays on the timeline, and the completed parent folds and unfolds it.
 {const h=await row('plan').locator('.timeline-name-text').boundingBox(),b=await row('slow').locator('.timeline-label').boundingBox();
  await page.mouse.move(h.x+h.width/2,h.y+h.height/2);await page.mouse.down();await page.mouse.move(b.x+60,b.y+b.height/2,{steps:10});await page.mouse.up();await stable();
  await row('plan').waitFor();const fold=page.locator(`[data-timeline-fold="task:${id('slow')}"]`);await fold.waitFor();
  await fold.click();await stable();assert(await row('plan').count()===0,'[closed-parent] folds');
  await page.locator(`[data-timeline-fold="task:${id('slow')}"]`).click();await stable();await row('plan').waitFor();
  await page.locator('#toast-undo').count()&&await page.locator('#toast-undo').click();await stable();
  console.log('PASS [closed-parent] open action under a completed parent: shown, folds and unfolds');}

 // Task detail: planned end shortens the bar (the flag stays on the due day); the milestone switch makes a diamond.
 await row('plan').locator('.timeline-name').click();await page.locator('.task-inspector').waitFor();
 await page.locator('#add-date-plannedEndAt').click();await page.locator('#edit-plannedEndAt').fill(`${at(3).slice(0,10)} 17:00`);await page.locator('#edit-plannedEndAt').press('Enter');await stable();
 const shortBar=await row('plan').locator('.timeline-bar').boundingBox(),dueMark=await row('plan').locator('.timeline-due-flag').boundingBox(),dayW=await page.locator('.timeline-grid').evaluate(g=>parseFloat(getComputedStyle(g).getPropertyValue('--day-width')));
 assert(shortBar&&dueMark&&Math.abs(shortBar.width-(2*dayW-4))<2&&dueMark.x>shortBar.x+shortBar.width+dayW-4,`[planned-end] bar ends on the planned end, flag on the due day ${shortBar?.width} ${dayW}`);
 assert((await page.locator('label[for="edit-plannedEndAt"]').innerText())==='計畫結束'&&(await page.locator('label[for="edit-plannedAt"]').innerText())==='計畫開始','[terms] planned start / planned end labels');
 await page.locator('#milestone').check();await stable();
 assert(await row('plan').locator('.timeline-marker.milestone').count()===1&&await row('plan').locator('.timeline-bar').count()===0,'[milestone-switch] diamond');
 await page.locator('#milestone').uncheck();await stable();await row('plan').locator('.timeline-bar').waitFor();
 await page.locator('#close-detail-alt').click();await page.locator('.task-inspector').waitFor({state:'detached'});
 console.log('PASS [planned-end] planned end and milestone from the task detail');

 // Drag on the timeline: the bar moves the plan (due stays), undo from the toast, the end edge resizes, the flag moves due.
 {const dayW=await page.locator('.timeline-grid').evaluate(g=>parseFloat(getComputedStyle(g).getPropertyValue('--day-width')));
  const drag=async(loc,days,check)=>{await row('mover').hover();const b=await loc.boundingBox(),x=b.x+Math.min(b.width/2,b.width-3),y=b.y+b.height/2;
   await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+days*dayW,y,{steps:6});if(check)await check();await page.mouse.up();await stable();};
  const bar=()=>row('mover').locator('.timeline-bar'),flagBox=async()=>(await row('mover').locator('.timeline-due-flag').boundingBox()).x;
  const tip=async(want,m)=>{const got=await page.locator('.timeline-drag-tip').innerText();assert(got===want,`${m}: ${got}`);};
  const before=await bar().boundingBox(),flag0=await flagBox();
  await drag(bar(),2,async()=>{await tip('11/12（四） → 11/13（五） · +2 天','[bar-drag] tip shows the new dates');await shot('bar-drag');});
  assert((await page.locator('.toast').innerText()).includes('計畫改成 11/12 → 11/13'),'[bar-drag] toast: '+await page.locator('.toast').innerText());
  const moved=await bar().boundingBox();
  assert(Math.abs(moved.x-before.x-2*dayW)<2&&Math.abs(moved.width-before.width)<2&&Math.abs(await flagBox()-flag0)<2,`[bar-drag] bar moved 2 days, flag stayed ${moved.x-before.x}`);
  assert(await page.locator('.task-inspector').count()===0,'[bar-drag] a drag does not open the task');
  await page.locator('#toast-undo').click();await stable();
  assert(Math.abs((await bar().boundingBox()).x-before.x)<2,'[bar-drag] undo puts it back');
  await drag(row('mover').locator('.timeline-resize.end'),1,()=>tip('計畫結束 11/12（四） · +1 天','[bar-resize] tip'));
  const longer=await bar().boundingBox();
  assert(Math.abs(longer.x-before.x)<2&&Math.abs(longer.width-before.width-dayW)<2,'[bar-resize] end edge adds a day');
  await drag(row('mover').locator('.timeline-due-flag'),1,()=>tip('到期日 11/14（六） · +1 天','[flag-drag] tip'));
  assert(Math.abs(await flagBox()-flag0-dayW)<2&&(await page.locator('.toast').innerText()).includes('到期日改成 11/14'),'[flag-drag] due moved a day');
  await bar().click();await page.locator('.task-inspector').waitFor();
  const vals=await page.evaluate(()=>['plannedAt','plannedEndAt','dueAt','deferAt'].map(f=>document.querySelector(`#edit-${f}`)?.value??''));
  assert(vals.join('|')==='2026-11-10 08:00|2026-11-12 17:00|2026-11-14 17:00|','[drag-fields] '+vals.join('|'));
  await page.locator('#close-detail-alt').click();await page.locator('.task-inspector').waitFor({state:'detached'});
  // A completed bar can be dragged too (fixing the plan afterwards); undo puts it back.
  {await row('done').hover();const b=await row('done').locator('.timeline-bar').boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;
   await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dayW,y,{steps:6});await page.mouse.up();await stable();
   assert((await page.locator('.toast').innerText()).includes('計畫改成 11/10 → 11/11'),'[bar-drag-done] completed bar moved: '+await page.locator('.toast').innerText());
   await page.locator('#toast-undo').click();await stable();
   assert(Math.abs((await row('done').locator('.timeline-bar').boundingBox()).x-b.x)<2,'[bar-drag-done] undo');}
  console.log('PASS [bar-drag] move with undo, resize end, drag the flag, completed bars too; plan only, due by the flag');}

 // Task detail: add build as a predecessor of submit, set lag, see the warning, loops are not offered, remove it.
 await row('submit').locator('.timeline-name').click();await page.locator('.task-inspector').waitFor();
 await page.locator('#add-predecessor').click();await page.locator('#predecessor-filter').waitFor();
 // Empty search: only this project's open tasks, under "此專案"; other projects need typing.
 assert(await page.locator('.predecessor-group').allInnerTexts().then(x=>x.join('|'))==='此專案','[picker-own] only this project');
 assert(await page.locator(`#predecessor-option-${id('build')}`).count()===1&&await page.locator(`#predecessor-option-${id('clean')}`).count()===0,'[picker-own] build offered, other projects not');
 await page.locator('#predecessor-filter').fill(`build ${unique}`);
 await page.locator(`#predecessor-option-${id('build')}`).waitFor();await page.locator('#predecessor-filter').press('Enter');await stable();
 const depRow=page.locator(`[data-dependency="${id('build')}:FS"]`);await depRow.waitFor();
 assert(!(await depRow.locator('.dependency-warning').count()),'[dep-ok] submit starts after build finishes');
 await depRow.locator('input').fill('2');await depRow.locator('input').press('Tab');await stable();
 assert((await page.locator(`[data-dependency="${id('build')}:FS"] .dependency-warning`).innerText()).startsWith(`要等「build ${unique}」：最早`),'[dep-warning] says what it waits for');
 const typeSel=page.locator(`[data-dependency="${id('build')}:FS"] select[data-predecessor-retype]`);
 assert(await typeSel.inputValue()==='FS'&&(await typeSel.locator('option').allInnerTexts()).join('|')==='FS 完成後開始|SS 開始後開始|FF 完成後完成|SF 開始後完成','[dep-type] one select: FS SS FF SF');
 // FS → SS → FS keeps the lag and the row moves to the new key.
 await typeSel.selectOption('SS');await stable();
 const ss=page.locator(`[data-dependency="${id('build')}:SS"]`);await ss.waitFor();
 assert(await ss.locator('input[data-predecessor-lag]').inputValue()==='2'&&await page.locator(`[data-dependency="${id('build')}:FS"]`).count()===0,'[dep-type] FS → SS keeps lag');
 await shot('dependency-type');
 await ss.locator('select[data-predecessor-retype]').selectOption('FS');await stable();
 await page.locator(`[data-dependency="${id('build')}:FS"]`).waitFor();
 console.log('PASS [dependency-type] one FS/SS/FF/SF select, FS ⇄ SS');
 await shot('dependency-detail');
 await row('build').locator('.timeline-name').click();await page.locator(`[data-row-edit="${id('submit')}"].dependency-name`).waitFor();
 // Successor side shows the same type select and lag, and edits the successor's link.
 const succRow=page.locator(`[data-successor="${id('submit')}:FS"]`);
 assert(await succRow.locator('select[data-predecessor-retype]').inputValue()==='FS'&&await succRow.locator('input[data-predecessor-lag]').inputValue()==='2','[dep-successor] successor row shows FS and lag');
 await succRow.locator('select[data-predecessor-retype]').selectOption('SS');await stable();
 await page.locator(`[data-successor="${id('submit')}:SS"]`).waitFor();
 assert(await page.locator(`[data-successor="${id('submit')}:SS"] input[data-predecessor-lag]`).inputValue()==='2','[dep-successor] SS from the predecessor side keeps lag');
 await shot('dependency-successor');
 await page.locator(`[data-successor="${id('submit')}:SS"] select[data-predecessor-retype]`).selectOption('FS');await stable();
 await page.locator(`[data-successor="${id('submit')}:FS"]`).waitFor();
 console.log('PASS [dependency-successor] successor rows edit the same link');
 await page.locator('#add-predecessor').click();await page.locator('#predecessor-filter').fill(unique);
 await page.locator('#predecessor-options button').first().waitFor();
 assert(await page.locator(`#predecessor-option-${id('submit')}`).count()===0,'[dep-loop] a task waiting on build is not offered');
 assert((await page.locator('.predecessor-group').allInnerTexts()).join('|')==='此專案|其他專案'&&await page.locator(`#predecessor-option-${id('clean')}`).count()===1,'[picker-search] other projects after this one');
 const firstOther=await page.locator('#predecessor-options button').evaluateAll(b=>b.findIndex(x=>x.querySelector('small'))),lastOwn=await page.locator('#predecessor-options button').evaluateAll(b=>b.map(x=>!x.querySelector('small')).lastIndexOf(true));
 assert(lastOwn<firstOther,'[picker-search] this project first');
 await shot('predecessor-picker');
 await page.locator('#predecessor-filter').press('Escape');
 await page.locator(`[data-row-edit="${id('submit')}"].dependency-name`).click();await page.locator(`[data-dependency="${id('build')}:FS"]`).waitFor();
 await page.locator(`[data-remove-predecessor="${id('build')}"]`).click();await stable();
 assert(await page.locator(`[data-dependency="${id('build')}:FS"]`).count()===0&&await page.locator('#add-predecessor').count()===1,'[dep-remove] removed');
 await page.locator('#close-detail-alt').click();await page.locator('.task-inspector').waitFor({state:'detached'});
 console.log('PASS [dependencies] detail editor: add, lag warning, no loops offered, dependents, remove');

 // Print: chrome hidden, every row mounted, grid fits the landscape page; restored afterwards.
 await page.emulateMedia({colorScheme:'dark'});
 const mounted=()=>page.locator('#timeline-dated-rows [data-timeline-task]').count(),screenRows=await mounted();
 assert(await page.locator('#timeline-print').innerText()==='列印','[print] toolbar button');
 await page.evaluate(()=>dispatchEvent(new Event('beforeprint')));await page.emulateMedia({media:'print'});
 const printRows=await mounted();
 assert(printRows>screenRows&&await row('bulk39').count()===1&&await row('bulk0').count()===1,`[print-rows] ${screenRows} on screen, ${printRows} printed`);
 assert(!(await page.locator('.sidebar').isVisible())&&!(await page.locator('#timeline-print').isVisible()),'[print-chrome] sidebar and toolbar hidden');
 const box=await page.locator('.timeline-grid').evaluate(el=>({w:el.getBoundingClientRect().width,bg:getComputedStyle(document.body).backgroundColor,label:getComputedStyle(el.querySelector('.timeline-label')).position}));
 assert(box.w<=1041&&box.bg==='rgb(255, 255, 255)'&&box.label==='static',`[print-layout] ${JSON.stringify(box)}`);
 const pdf=join(tmpdir(),`${unique}-print.pdf`);await page.pdf({path:pdf,landscape:true,format:'A4',printBackground:true});screenshots.push(pdf);
 const pages=((await (await import('node:fs/promises')).readFile(pdf)).toString('latin1').match(/\/Type\s*\/Page[^s]/g)??[]).length;
 assert(pages>=2,`[print-pages] 49 rows need more than one page, got ${pages}`);
 await shot('print');
 await page.emulateMedia({media:'screen',colorScheme:'light'});await page.evaluate(()=>dispatchEvent(new Event('afterprint')));
 await page.waitForFunction(n=>document.querySelectorAll('#timeline-dated-rows [data-timeline-task]').length<=n,screenRows);
 console.log('PASS [print] all rows, no chrome, fits A4 landscape, restored');
 await page.evaluate(p=>location.hash=`#/timeline/scope/project/${p}`,id('yroute'));await stable();await row('xk').waitFor();const reach=async n=>{await row(n).scrollIntoViewIfNeeded();};
 await reach('xk');{const bar=await row('xk').locator('.timeline-bar').boundingBox(),flag=await row('xk').locator('.timeline-due-flag').boundingBox(),line=await row('xk').locator('.timeline-link.dep.through').boundingBox();
  assert(bar&&flag&&line&&line.x>bar.x+bar.width&&line.x+line.width<flag.x,`[dep-gap] the line runs between xk's bar and its flag: line ${line?.x} bar end ${bar&&bar.x+bar.width} flag ${flag?.x}`);}
 await reach('xp');await page.screenshot({path:join(tmpdir(),'trel-route.png')});assert(await row('xp').locator('.timeline-link.dep.hook-in.gap').count()===1&&await row('xp').locator('.timeline-link.dep.hook-lane.left').count()===1,'[dep-lane] long run comes in along the gap above xp');
 assert(await row('xp').locator('.timeline-link.dep.soft').count()>0,'[dep-soft] unselected lines are quiet');
 await reach('yd');assert(await row('yd').locator('.timeline-link.dep.bus-in').count()===1&&await row('yd').locator('.timeline-link.dep.hook-in').count()===1,'[dep-join] two lines into yd share one trunk and one arrow');
 {const lanes=await page.locator('[data-timeline-task] .timeline-link.dep.bus[title]').count();assert(lanes===2,`[dep-bus] each predecessor of yd runs its own lane to the trunk: ${lanes}`);}
 {const bar=await row('yb').locator('.timeline-bar').boundingBox(),xs=(await row('yb').locator('.timeline-link.dep.through').evaluateAll(l=>l.map(e=>e.getBoundingClientRect().x))).sort((p,q)=>p-q);
  assert(bar&&xs.length===1&&xs[0]-(bar.x+bar.width)>=8,`[dep-apart] ya's line clear of yb's end: ${xs} bar end ${bar&&bar.x+bar.width}`);}
 await page.screenshot({path:join(tmpdir(),'trel-route.png')});await page.evaluate(()=>location.hash='#/timeline');await stable();
 console.log('PASS [dep-route] gap between a bar and its flag, long run along the row gap, quiet lines');

 // Dark mode and phone width still render the relations.
 await page.emulateMedia({colorScheme:'dark'});await shot('relations-dark');
 await setViewport(page,{width:390,height:844});await stable();
 // The sequential project is listed after the parallel one: scroll the timeline so build is in the virtual window.
 await page.locator('.timeline-scroll').evaluate(el=>{el.scrollTop=500;el.dispatchEvent(new Event('scroll'));});await row('build').waitFor();
 assert(await row('build').locator('.timeline-next-track').isVisible()&&!(await row('build').locator('.timeline-name .timeline-next').isVisible()),'[mobile] next action moves onto the bar');
 await shot('relations-mobile');
 console.log('PASS [mobile] relations render at 390px');
 assert(!errors.length,`page errors: ${errors.join(' | ')}`);
 console.log('PASS web-timeline-relations-e2e');console.log(screenshots.join('\n'));
}finally{await browser.close();}
