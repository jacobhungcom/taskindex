import './local-only.mjs';
import { revealLibrary, revealView, revealTarget } from './sidebar-test-helpers.mjs';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { settledBox,setViewport} from './e2e-box.mjs';

const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-drag-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const bundled=await build({entryPoints:['src/core/state.ts','src/core/rank.ts'],bundle:true,platform:'node',format:'esm',outdir:tmpdir(),write:false});
const load=async name=>import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles.find(x=>x.path.endsWith(`/${name}.js`)).contents).toString('base64')}`);
const {replay}=await load('state'),{sortSiblings}=await load('rank');
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1280,height:1600}});await context.addInitScript(() => localStorage.setItem('gtd-lang','zh-TW'));const page=await context.newPage();
const files=[];
const shot=async(name,p=page)=>{const path=join(tmpdir(),`${unique}-${name}.png`);await p.screenshot({path,fullPage:true});files.push(path);};
const login=async p=>{await p.goto(`${base}/app/`);await p.getByLabel('帳號',{exact:true}).fill('owner');await p.getByLabel('密碼',{exact:true}).fill(password);await p.getByRole('button',{name:'登入',exact:true}).click();await p.locator('.topbar').waitFor();};
const token=async()=>page.evaluate(()=>localStorage.getItem('gtd-web-token'));
const txLog=async()=>{let after=0,all=[];for(;;){const response=await fetch(`${base}/v1/tx?after=${after}&limit=500`,{headers:{Authorization:`Bearer ${await token()}`}});assert(response.ok,`pull ${response.status}`);const body=await response.json();all.push(...body.transactions);if(!body.hasMore)break;after=body.transactions.at(-1).seq;}return all;};
const server=async()=>replay(await txLog());
const field=(s,kind,id,name)=>s.entities[kind][id]?.fields[name]?.value;
const wait=async(predicate,message)=>{for(let i=0;i<80;i++){const s=await server();if(predicate(s))return s;await page.waitForTimeout(150);}throw new Error(message);};
const siblings=(s,kind,fieldName,parent)=>sortSiblings(Object.values(s.entities[kind]).filter(x=>!x.deleted&&(x.fields[fieldName]?.value??null)===parent));
const row=id=>page.locator(`[data-row="${id}"]`);
const nav=async id=>{if(['completed','deleted','conflicts'].includes(id)){await page.locator('#open-settings').click();await page.locator(`.settings-page [data-view="${id}"]`).click();await page.waitForFunction(view=>location.hash===`#/${view}`,id);return;}await revealView(page,id);await page.locator(`.sidebar [data-view="${id}"]`).click();};
const stable=async()=>{await page.waitForFunction(()=>document.body.dataset.syncing!=='true'&&(document.querySelector('.pending-count')?.textContent??'').trim()==='');await page.waitForTimeout(150);};
const drag=async(source,target,position='center',during=false,step='drag',testAutoScroll=false)=>{try{
  await revealTarget(page,source);await revealTarget(page,target);
  await stable();
  if(!testAutoScroll){await target.scrollIntoViewIfNeeded();await source.scrollIntoViewIfNeeded();}
  await source.scrollIntoViewIfNeeded();
  // A re-render between measuring and pressing can put another row under the pointer; re-measure until
  // the press point really hits the source, otherwise the drag silently starts on the wrong item.
  let a;for(let i=0;i<20;i++){await stable();a=await settledBox(source);assert(a,'drag source missing');if(await source.evaluate((el,[x,y])=>el.contains(document.elementFromPoint(x,y)),[a.x+a.width*.65,a.y+a.height/2]))break;await page.waitForTimeout(100);}
  assert(await source.evaluate((el,[x,y])=>el.contains(document.elementFromPoint(x,y)),[a.x+a.width*.65,a.y+a.height/2]),'press point does not hit the drag source');
  await page.mouse.move(a.x+a.width*.65,a.y+a.height/2);await page.mouse.down();
  await page.mouse.move(a.x+a.width*.65,a.y+a.height/2+8,{steps:5});
  const sidebar=await target.evaluate(el=>!!el.closest('.sidebar nav'));
  const region=page.locator(sidebar?'.sidebar nav':'.content');
  const area=await settledBox(region);assert(area,'scroll region missing');
  let b;
  if(!testAutoScroll){b=await settledBox(target);assert(b&&b.y>=area.y&&b.y+b.height<=area.y+area.height,`source and target must both be visible: ${step}`);}
  if(testAutoScroll){
  for(let i=0;i<80;i++){
    b=await settledBox(target);assert(b,'drop target detached');
    // Auto-scroll keeps running while the pointer is inside its edge zone, which is wider than a few px,
    // so only stop once the target sits in the middle of the region, away from both zones.
    if(b.y>=area.y+area.height*.3&&b.y+b.height<=area.y+area.height*.7)break;
    // Near the end of the list the target can never reach the middle; accept it once fully visible
    // and the region cannot scroll any further toward it.
    const visible=b.y>=area.y&&b.y+b.height<=area.y+area.height;
    const atEnd=await region.evaluate((el,down)=>down?el.scrollTop+el.clientHeight>=el.scrollHeight-1:el.scrollTop<=0,b.y>area.y+area.height/2);
    if(visible&&atEnd)break;
    const down=b.y>area.y+area.height/2;
    await page.mouse.move(area.x+area.width*.5,down?area.y+area.height-12:area.y+12,{steps:3});
    await page.waitForTimeout(100);
  }
  }
  b=await settledBox(target);assert(b&&b.y>=area.y&&b.y+b.height<=area.y+area.height,'drop target stayed outside scroll region');
  const y=b.y+b.height*(position==='top'?.08:position==='bottom'?.92:.5);
  await page.mouse.move(b.x+b.width*.65,y,{steps:12});await page.waitForTimeout(100);
  const latest=await settledBox(target);assert(latest,'drop target detached');
  await page.mouse.move(latest.x+latest.width*.65,latest.y+latest.height*(position==='top'?.08:position==='bottom'?.92:.5),{steps:4});
  await page.waitForTimeout(250);
  const ratio=position==='top'?.08:position==='bottom'?.92:.5;
  const pointOf=box=>[box.x+box.width*.65,box.y+box.height*ratio];
  const hitAt=async(x,y)=>page.evaluate(([px,py])=>{const el=document.elementFromPoint(px,py)?.closest('[data-view],[data-row],[data-tree-inbox]');return el?.hasAttribute('data-tree-inbox')?'inbox':el?.getAttribute('data-view')??el?.getAttribute('data-row')??null;},[x,y]);
  const expected=await target.getAttribute('data-tree-inbox')?'inbox':await target.getAttribute('data-view')??await target.getAttribute('data-row');
  let [px,py]=pointOf(latest),hit=await hitAt(px,py);
  // Auto-scroll can move the row during the settle wait. Put the pointer back on the current box before release.
  for(let i=0;hit!==expected&&i<5;i++){
    const box=await settledBox(target);assert(box,'drop target detached');
    [px,py]=pointOf(box);
    await page.mouse.move(px,py);
    await page.waitForTimeout(80);
    const fresh=await target.boundingBox();
    const covered=fresh&&px>=fresh.x&&px<=fresh.x+fresh.width&&py>=fresh.y&&py<=fresh.y+fresh.height;
    hit=covered?await hitAt(px,py):null;
  }
  // Auto-scroll can keep moving a short tree after the initial 250ms settle. Re-measure
  // and verify both the real hit target and its indicator before releasing the native drag.
  if(testAutoScroll&&position!=='none'){
    for(let i=0;i<12;i++){
      const box=await settledBox(target);assert(box,'drop target detached');
      [px,py]=pointOf(box);await page.mouse.move(px,py);await page.waitForTimeout(32);
      hit=await hitAt(px,py);
      if(hit===expected&&await target.evaluate((el,edge)=>el.classList.contains(`drop-${edge}`),position))break;
    }
  }
  assert(hit===expected,`pointer left drop target: ${hit} !== ${expected}`);
  // position 'none' = an illegal drop (e.g. a cycle): no indicator may appear on the target.
  if(position==='none')assert(!await target.evaluate(element=>/drop-(top|bottom|center)/.test(element.className)),'illegal drop shows an indicator');
  else assert(await target.evaluate((element,edge)=>element.classList.contains(`drop-${edge}`),position),`indicator does not match ${position} edge`);
  // A full-page screenshot scrolls the sidebar while the native drag is active.
  // Capture the visible viewport so the pointer stays on the drop target.
  if(during){const path=join(tmpdir(),`${unique}-${typeof during==='string'?during:'drop-indicator'}.png`);await page.screenshot({path});files.push(path);}

  const scrolledTo=await region.evaluate(el=>el.scrollTop);
  await page.mouse.up();
  return scrolledTo;
}catch(error){await page.mouse.up().catch(()=>{});throw new Error(`[${step}] ${error.message}`,{cause:error});}};
try{
  await login(page);
  await page.evaluate(()=>localStorage.setItem('gtd-e2e-disable-auto-scroll','1'));
  await page.reload();await page.locator('.topbar').waitFor();
  const p1=`${unique}-project-a`,p2=`${unique}-project-b`,f1=`${unique}-folder-a`,f2=`${unique}-folder-b`,tag=`${unique}-tag`,tag2=`${unique}-tag-parent`;
  const a=`${unique}-task-a`,b=`${unique}-task-b`,c=`${unique}-task-c`,d=`${unique}-task-d`,e=`${unique}-task-e`;
  const create=(entity,id,fields)=>({op:'create',entity,id,fields});
  const ops=[create('folder',f1,{name:`${unique} 資料夾 A`}),create('folder',f2,{name:`${unique} 資料夾 B`}),create('project',p1,{name:`${unique} 專案 A`}),create('project',p2,{name:`${unique} 專案 B`}),...Array.from({length:20},(_,i)=>create('tag',`${unique}-filler-${i}`,{name:`${unique} 外出 ${i}`,rank:`A${String(i).padStart(3,'0')}`})),create('tag',tag,{name:`${unique} 標籤`,rank:'z'}),create('tag',tag2,{name:`${unique} 母標籤`}),...[[a,'A'],[b,'B'],[c,'C'],[d,'D'],[e,'E']].map(([id,n])=>create('task',id,{name:`${unique} 任務 ${n}`,location:{kind:'project',id:p1}}))];
  const seed=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${await token()}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.seed`,payload:{v:1,ops}}]})});assert(seed.ok,`seed ${seed.status} ${await seed.text()}`);
  await page.reload();await nav(`project:${p1}`);await row(c).waitFor();
  await drag(row(c),row(a),'top',true,'task-reorder');
  let s=await wait(x=>field(x,'task',c,'rank')!==undefined,'task reorder missing');
  assert(siblings(s,'task','location',null).length>=0,'state replay');
  const order=sortSiblings([a,b,c,d,e].map(id=>s.entities.task[id])).map(x=>x.id);assert(order.join(',')===[c,a,b,d,e].join(','),`task order ${order}`);
  assert([a,b,c,d,e].every(id=>typeof field(s,'task',id,'rank')==='string'),'legacy ranks not backfilled');
  await page.reload();await row(c).waitFor();await stable();
  const visible=await page.locator('.task-row').evaluateAll(els=>els.map(el=>el.getAttribute('data-row')).filter(Boolean));assert(visible.indexOf(c)<visible.indexOf(a),'order lost after reload');
  await drag(row(b),row(a),'center',false,'subtask');await wait(x=>field(x,'task',b,'location')?.kind==='task'&&field(x,'task',b,'location')?.id===a,'subtask missing');
  await shot('subtask-tree');await row(b).locator('.task-open').click();await page.keyboard.press('Alt+ArrowLeft');await wait(x=>field(x,'task',b,'location')?.kind==='project','outdent missing');
  await drag(row(d),page.locator(`.sidebar [data-view="project:${p2}"]`),'center',false,'task-to-project');await wait(x=>field(x,'task',d,'location')?.id===p2,'sidebar project drop missing');
  // Switch the library during an actual native drag, without pre-revealing its target.
  const hoverRail=async(mode,ms)=>{const box=await settledBox(page.locator(`[data-library="${mode}"]`));assert(box,'rail missing');await page.mouse.move(box.x+box.width/2,box.y+box.height/2,{steps:8});await page.waitForTimeout(ms);};
  const startHoverDrag=async()=>{await stable();const box=await settledBox(row(e));assert(box,'hover source missing');await page.mouse.move(box.x+box.width*.65,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width*.65,box.y+box.height/2+10,{steps:5});};
  const assertLibrary=async mode=>{assert(await page.locator(`[data-library="${mode}"]`).getAttribute('aria-pressed')==='true',`library ${mode} not pressed`);assert(await page.locator(mode==='tags'?'.library-create[data-create="tag"]':'.library-create#create-menu').count()===1,'library create button mismatch');assert((await page.locator('.library-create').getAttribute('aria-label'))===(mode==='tags'?'建立標籤':'新增專案'),'library create label mismatch');assert(await page.locator('.library-create').getAttribute('title')===await page.locator('.library-create').getAttribute('aria-label'),'B13 drag tooltip mismatch');assert(await page.locator('.library-create span').count()===0,'B13 drag restored visible label');};
  await revealLibrary(page,'projects');await startHoverDrag();await hoverRail('tags',100);await hoverRail('projects',600);await assertLibrary('projects');
  await hoverRail('tags',650);await assertLibrary('tags');await hoverRail('projects',650);await assertLibrary('projects');await hoverRail('tags',650);await assertLibrary('tags');
  const hoverTarget=page.locator(`.sidebar [data-view="tag:${tag2}"]`);await hoverTarget.scrollIntoViewIfNeeded();const hoverBox=await settledBox(hoverTarget);assert(hoverBox,'revealed tag missing');await page.mouse.move(hoverBox.x+hoverBox.width*.65,hoverBox.y+hoverBox.height/2,{steps:12});await page.waitForTimeout(150);assert(await hoverTarget.evaluate(el=>el.classList.contains('drop-center')),'hover switch interrupted native drag');await page.mouse.up();
  await wait(x=>x.entities.task[e].tags.includes(tag2),'hover switch tag drop missing');await assertLibrary('tags');assert(await page.evaluate(()=>localStorage.getItem('gtd-sidebar-library'))==='tags','hover library not saved');
  await revealLibrary(page,'projects');await startHoverDrag();await hoverRail('tags',650);await page.keyboard.press('Escape');await page.mouse.up();await stable();await assertLibrary('tags');
  await revealLibrary(page,'projects');await startHoverDrag();await hoverRail('tags',100);await page.keyboard.press('Escape');await page.mouse.up();await page.waitForTimeout(650);await assertLibrary('projects');
  // Exercise real auto-scroll with a target below the short sidebar viewport.
  await setViewport(page,{width:1280,height:450});
  await page.evaluate(()=>localStorage.removeItem('gtd-e2e-disable-auto-scroll'));
  await page.reload();await row(e).waitFor();await stable();
  await revealLibrary(page,'tags');await page.locator('.sidebar nav').evaluate(el=>{el.scrollTop=0;});
  const autoTarget=page.locator(`.sidebar [data-view="tag:${tag}"]`),autoArea=await settledBox(page.locator('.sidebar nav')),autoBox=await settledBox(autoTarget);
  assert(autoBox&&autoArea&&autoBox.y>=autoArea.y+autoArea.height,'auto-scroll target must start below viewport');
  const scrollBefore=await page.locator('.sidebar nav').evaluate(el=>el.scrollTop);
  const scrollAfter=await drag(row(e),autoTarget,'center',false,'sidebar-auto-scroll',true);
  assert(scrollAfter>scrollBefore,'auto-scroll did not move sidebar');
  await wait(x=>x.entities.task[e].tags.includes(tag),'sidebar tag drop missing');
  await page.evaluate(()=>localStorage.setItem('gtd-e2e-disable-auto-scroll','1'));
  await setViewport(page,{width:1280,height:1600});await page.reload();await row(e).waitFor();await stable();
  await row(a).locator('.task-open').click({modifiers:['ControlOrMeta']});await row(b).locator('.task-open').click({modifiers:['ControlOrMeta']});await row(c).locator('.task-open').click({modifiers:['ControlOrMeta']});
  const ranksBefore={};
  const preMove=await server();for(const id of [a,b,c])ranksBefore[id]=field(preMove,'task',id,'rank');
  const before=(await txLog()).length;await drag(row(c),page.locator(`.sidebar [data-view="project:${p2}"]`),'center',false,'multi-move');
  s=await wait(x=>[a,b,c].every(id=>field(x,'task',id,'location')?.id===p2),'multi move missing');assert((await txLog()).length===before+1,'multi move did not use one transaction');
  assert(sortSiblings([a,b,c].map(id=>s.entities.task[id])).map(x=>x.id).join(',')===[c,a,b].join(','),'multi relative order lost');
  await page.getByRole('status').getByRole('button',{name:'復原'}).click();await wait(x=>[a,b,c].every(id=>field(x,'task',id,'location')?.id===p1&&field(x,'task',id,'rank')===ranksBefore[id]),'undo location or rank missing');
  await nav(`project:${p1}`);await row(c).locator('.task-open').click();await page.keyboard.press('Alt+ArrowDown');await wait(x=>sortSiblings([a,b,c].map(id=>x.entities.task[id]))[0]?.id!==c,'Alt+Down missing');
  await page.keyboard.press('Alt+ArrowUp');await wait(x=>sortSiblings([a,b,c].map(id=>x.entities.task[id]))[0]?.id===c,'Alt+Up missing');
  await page.keyboard.press('ControlOrMeta+k');await page.getByLabel('搜尋指令').fill('移到');await page.getByRole('dialog',{name:'指令面板'}).getByRole('button',{name:'移到…'}).click();await page.getByRole('dialog',{name:'移到'}).getByRole('button',{name:`${unique} 專案 B`}).click();await wait(x=>field(x,'task',c,'location')?.id===p2,'command move missing');
  await drag(page.locator(`.sidebar [data-view="project:${p2}"]`),page.locator(`.sidebar [data-view="folder:${f1}"]`),'center',false,'project-to-folder');await wait(x=>field(x,'project',p2,'folderId')===f1,'project folder drop missing');
  await drag(page.locator(`.sidebar [data-view="folder:${f1}"]`),page.locator(`.sidebar [data-view="folder:${f2}"]`),'center',false,'folder-nesting');await wait(x=>field(x,'folder',f1,'parentId')===f2,'folder nesting missing');
  const head=(await txLog()).length;await drag(page.locator(`.sidebar [data-view="folder:${f2}"]`),page.locator(`.sidebar [data-view="folder:${f1}"]`),'none',false,'folder-cycle');await page.waitForTimeout(300);assert((await txLog()).length===head,'cycle drop changed server state');
  await drag(page.locator(`.sidebar [data-view="tag:${tag}"]`),page.locator(`.sidebar [data-view="tag:${tag2}"]`),'center','tag-target','tag-nesting');await wait(x=>field(x,'tag',tag,'parentId')===tag2,'tag nesting missing');
  // A tag dropped on a task tags it; on a selected task it tags every selected task (option A); never twice.
  const t0=`${unique}-filler-0`,t1=`${unique}-filler-1`,tagRow=id=>page.locator(`.sidebar [data-view="tag:${id}"]`);
  await nav(`project:${p1}`);await revealLibrary(page,'tags');await row(a).locator('.task-open').click();await stable();
  let mark=(await txLog()).length;await drag(tagRow(t0),row(b),'center','tag-on-task','tag-on-unselected');
  s=await wait(x=>x.entities.task[b].tags.includes(t0),'tag on unselected task missing');assert(!s.entities.task[a].tags.includes(t0),'unselected drop tagged the selected task');assert((await txLog()).length===mark+1,'tag drop used more than one transaction');
  for(const id of [a,e])await row(id).locator('.task-open').click({modifiers:['ControlOrMeta']});await stable();
  assert(await page.locator('.task-row.selected').evaluateAll(els=>els.map(el=>el.dataset.row)).then(ids=>ids.length===2&&ids.includes(a)&&ids.includes(e)),'A and E not both selected');
  mark=(await txLog()).length;await drag(tagRow(t1),row(e),'center',false,'tag-on-selection');
  s=await wait(x=>[a,e].every(id=>x.entities.task[id].tags.includes(t1)),'tag on selection missing');assert(!s.entities.task[b].tags.includes(t1),'selection drop tagged an unselected task');assert((await txLog()).length===mark+1,'selection tag drop used more than one transaction');
  assert((await page.getByRole('status').textContent()).includes('已幫 2 個任務加上標籤'),'tag drop toast wording');
  await page.getByRole('status').getByRole('button',{name:'復原'}).click();await wait(x=>[a,e].every(id=>!x.entities.task[id].tags.includes(t1)),'tag drop undo missing');
  await row(a).locator('.task-open').click();await stable();mark=(await txLog()).length;await drag(tagRow(t0),row(b),'none',false,'tag-already-on-task');await page.waitForTimeout(300);assert((await txLog()).length===mark,'tag dropped twice on a task');
  await nav(`folder:${f1}`);await shot('folder-projects');assert(await page.locator('#new-task-form').count()===1&&await page.locator('.project-new-task').count()===0,'folder creation entry should be the single top row');assert(await page.locator('.entity-summary .entity-status').count()===0,'folder has status label');
  await nav(`project:${p1}`);const other=await browser.newContext({viewport:{width:1280,height:900}});await other.addInitScript(() => localStorage.setItem('gtd-lang','zh-TW'));const pageB=await other.newPage();await login(pageB);await pageB.goto(`${base}/app/#/project/${p1}`);await row(a).waitFor();await drag(row(a),row(b),'bottom',false,'two-window-order');await pageB.locator(`[data-row="${a}"]`).waitFor();await pageB.waitForFunction(([first,second])=>{const ids=[...document.querySelectorAll('.task-row')].map(x=>x.getAttribute('data-row'));return ids.indexOf(first)>ids.indexOf(second);},[a,b],{timeout:5000});await other.close();
  await drag(row(e),page.locator('[data-tree-inbox]'),'center',false,'tree-inbox');await wait(x=>field(x,'task',e,'location')?.kind==='inbox','tree inbox drop missing');
  await setViewport(page,{width:390,height:844});await row(b).locator('.task-open').click();await page.getByRole('button',{name:'移到…'}).click();await shot('mobile-move');
  console.log(`PASS drag order and edge indicators, legacy rank repair, tree, keyboard, sidebar, multi-select, undo, project/folder/tag nesting, tag onto task (single, selection, undo, no duplicate), cycle, two-window sync, folder page, mobile move\nSCREENSHOTS\n${files.join('\n')}`);
}catch(error){await shot('failure').catch(()=>{});const state=await server().catch(()=>null);const log=await txLog().catch(()=>[]);console.error('FAILURE SCREENSHOT',files.at(-1),'DIAGNOSTIC',JSON.stringify(await page.evaluate(()=>({hash:location.hash,rows:[...document.querySelectorAll('.task-row')].map(x=>x.textContent?.trim()).slice(0,25)})).catch(()=>null)),'TAGS',JSON.stringify(state?Object.values(state.entities.tag).filter(x=>x.id.startsWith(unique)).map(x=>({id:x.id,parentId:x.fields.parentId?.value,rank:x.fields.rank?.value})):null),'LAST_OPS',JSON.stringify(log.at(-1)?.payload?.ops));throw error;}finally{await browser.close();}
