import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Editor e2e requires a local server');
if(!password)throw new Error('Set WEB_PASSWORD');
const unique=`perspective-editor-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=name=>`${unique}-${name}`;
const assert=(ok,msg)=>{if(!ok)throw new Error(msg);};
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1100},colorScheme:'light'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
context.setDefaultTimeout(30000);const page=await context.newPage(),errors=[],screenshots=[];page.on('pageerror',e=>errors.push(e.message));
const stable=async()=>{
 await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
};
const dialog=page.locator('.perspective-rule-dialog'),preview=dialog.locator('.perspective-preview');
let token,perspectiveId;
const append=async ops=>{const r=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.editor`,payload:{v:1,ops}}]})});assert(r.ok,`fixture ${r.status}: ${await r.text()}`);};
const transactions=async()=>{const r=await fetch(`${base}/v1/tx?after=0&limit=500`,{headers:{Authorization:`Bearer ${token}`}});assert(r.ok,`pull ${r.status}`);const body=await r.json();return body.transactions;};
const perspectiveOps=async()=> (await transactions()).flatMap(tx=>tx.payload.ops).filter(op=>op.entity==='perspective'&&op.id===perspectiveId);
const shot=async name=>{const target=await dialog.count()?dialog:page.locator('.topbar');let box=null;for(let attempt=0;attempt<40&&!box;attempt++){await target.waitFor({state:'visible'});box=await target.boundingBox();if(!box)await page.waitForTimeout(50);}assert(box,`missing screenshot target ${name}`);const path=join(tmpdir(),`${unique}-${name}.png`);if(await dialog.count())await dialog.evaluate(el=>el.scrollTop=0);await page.screenshot({path,fullPage:true});screenshots.push(path);};
const select=async(path,type)=>dialog.locator(`[data-pe-condition="${path}"]`).selectOption(type);
const add=async(path,type)=>{await dialog.locator(`[data-pe-add="${path}"]`).click();await dialog.locator(`[data-pe-type="${type}"][data-pe-path="${path}"]`).click();};
const pick=async(path,name)=>{await dialog.locator(`[data-pe-entity="${path}"]`).click();await dialog.locator(`[data-pe-search="${path}"]`).fill(unique);if(name==='ACME')await dialog.locator(`[data-pe-search="${path}"]`).press('Enter');else await dialog.locator(`[data-pe-pick="${id(name)}"]`).click();};
const group=async path=>dialog.locator(`[data-pe-group="${path}"]`).click();
const match=async(path,value)=>dialog.locator(`[data-pe-match="${path}"]`).selectOption(value);
const value=path=>dialog.locator(`[data-pe-value="${path}"]`);
const count=async n=>{await page.waitForFunction(n=>{const button=document.querySelector('#pe-preview-toggle');return button?.textContent===`預覽 ${n} 個任務`;},n);};
const open=async()=>{if(await page.locator('#entity-info').getAttribute('aria-pressed')!=='true')await page.locator('#entity-info').click();await page.locator(`[data-edit-perspective="${perspectiveId}"]`).click();await dialog.waitFor();};
const save=async()=>{await dialog.locator('#perspective-save').click();await dialog.waitFor({state:'detached'});};
const waitSaved=async predicate=>{for(let i=0;i<80;i++){const ops=await perspectiveOps();if(predicate(ops))return ops;await page.waitForTimeout(75);}throw new Error('saved transaction not observed');};
const localDay=offset=>{const d=new Date();d.setDate(d.getDate()+offset);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}T12:00`;};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,name,fields={})=>({op:'create',entity,id:id(name),fields:{name:`${unique} ${name}`,...fields}}),project={kind:'project',id:id('project')};
 const task=(name,fields={})=>create('task',name,{location:project,rank:name.replaceAll('-',''),...fields});
 await append([create('folder','ACME'),create('folder','sub',{parentId:id('ACME')}),create('project','project',{folderId:id('sub'),kind:'parallel',rank:'A'}),create('tag','excluded'),create('tag','person',{kind:'person'}),create('tag','place',{kind:'place',parentId:id('person')}),
 task('A-due',{dueAt:localDay(3),plannedAt:localDay(0),estimateMinutes:15}),task('B-flag',{flagged:true}),task('C-excluded',{flagged:true}),task('D-future',{deferAt:'2099-01-01T00:00',flagged:true}),task('E-later',{dueAt:localDay(40)}),task('F-parent'),task('G-child',{location:{kind:'task',id:id('F-parent')}}),task('H-done',{status:'completed',completedAt:localDay(0)}),task('I-overdue',{dueAt:localDay(-1)}),task('J-today',{dueAt:localDay(0)}),task('K-tomorrow',{dueAt:localDay(1)}),
 {op:'tagAdd',taskId:id('C-excluded'),tagId:id('excluded')},{op:'tagAdd',taskId:id('A-due'),tagId:id('person')},{op:'tagAdd',taskId:id('A-due'),tagId:id('place')}]);
 await page.reload();await stable();if(!await page.locator('#new-perspective').isVisible())await page.locator('#sidebar-more').click();await page.locator('#new-perspective').click();await dialog.locator('#perspective-name').fill(`${unique} ACME 本週`);await stable();await dialog.locator('#perspective-save').waitFor({state:'visible'});await page.waitForFunction(()=>!document.querySelector('#perspective-save')?.disabled);await dialog.locator('#perspective-name').focus();await page.waitForFunction(()=>document.activeElement?.id==='perspective-name');await page.keyboard.press('Shift+Tab');await page.waitForFunction(()=>document.activeElement?.id==='perspective-save');assert(await dialog.locator('#perspective-save').evaluate(el=>el===document.activeElement),'modal reverse Tab escaped');await page.keyboard.press('Tab');await page.waitForFunction(()=>document.activeElement?.id==='perspective-name');assert(await dialog.locator('#perspective-name').evaluate(el=>el===document.activeElement),'modal Tab escaped');await dialog.locator('#pe-availability').selectOption('available');
 await dialog.locator('[data-pe-add=""]').click();assert(!await dialog.locator('[data-pe-type="availability"]').count(),'availability in general menu');for(const label of ['位置','時間','狀態','標籤','其他'])assert((await dialog.locator('.rule-add-menu').innerText()).includes(label),`missing category ${label}`);await shot('add-menu');await page.keyboard.press('Escape');assert(await dialog.count()===1&&!await dialog.locator('.rule-add-menu').count(),'Escape did not close only menu');
 await add('','folder');assert(await dialog.locator('#perspective-save').isDisabled(),'missing folder accepted');await pick('1','ACME');assert((await dialog.locator('[data-pe-entity="1"]').innerText()).includes('ACME'),'folder picker failed');
 await group('');await add('2','due');await dialog.locator('[data-pe-preset="2.0"]').selectOption('7');await add('2','flagged');
 await group('');await match('3','none');await add('3','tag');await pick('3.0','excluded');await count(5);await shot('desktop-preview');
 // Unsaved preview must exclude nonmatches and does not write transactions.
 assert(!await preview.locator(`[data-preview-row="${id('C-excluded')}"]`).count(),'none group excluded task leaked');assert(!await preview.locator(`[data-preview-row="${id('D-future')}"]`).count(),'deferred task leaked');await save();await page.waitForFunction(()=>location.hash.startsWith('#/views/'));perspectiveId=await page.evaluate(()=>decodeURIComponent(location.hash.split('/')[2]));
 await waitSaved(ops=>ops.some(op=>op.op==='create'));const initialOps=await perspectiveOps(),initial=initialOps[0].fields;assert(initial.rules.conditions[2].match==='any'&&initial.rules.conditions[3].match==='none','nested groups not persisted');await page.waitForFunction(()=>document.querySelectorAll('.content [data-row]').length===5);
 // Invalid rows, cancellation, and every value control type.
 await open();await add('','text');await value('4').fill('');assert(await dialog.locator('#perspective-save').isDisabled(),'empty text accepted');await value('4').fill(unique);await value('4').click();await count(5);
 const textInput=value('4');await textInput.focus();await textInput.evaluate(el=>el.setSelectionRange(3,8));await append([{op:'set',entity:'task',id:id('A-due'),field:'name',value:`${unique} A-due remote update`}]);await page.waitForFunction(()=>document.querySelector('.perspective-preview-body')?.textContent.includes('A-due remote update'));await page.waitForTimeout(150);assert(await textInput.inputValue()===unique,'remote pull lost draft');assert(await textInput.evaluate(el=>el===document.activeElement&&el.selectionStart===3&&el.selectionEnd===8),'remote pull lost focus/caret');
 await select('4','project');await pick('4','project');assert((await dialog.locator('[data-pe-entity="4"]').innerText()).includes('ACME / '+unique+' sub / '),'project path missing');
 await select('4','tag');await pick('4','person');assert((await dialog.locator('[data-pe-entity="4"]').innerText()).startsWith('♙'),'tag type icon missing');
 for(const [type,val] of [['tagKind','place'],['flagged','false'],['deferred','false'],['status','completed']]){await select('4',type);await value('4').selectOption(val);assert(await value('4').inputValue()===val,`${type} control failed`);}
 for(const type of ['due','planned','completed']){await select('4',type);await dialog.locator('[data-pe-preset="4"]').selectOption('0');assert(await value('4').inputValue()==='0',`${type} today failed`);await value('4').fill('367');assert(await dialog.locator('#perspective-save').isDisabled(),`${type} invalid accepted`);await value('4').fill('30');await page.waitForFunction(()=>!document.querySelector('#perspective-save').disabled);}
 await select('4','estimate');await dialog.locator('[data-pe-preset="4"]').selectOption('60');await value('4').fill('25');await page.waitForFunction(()=>!document.querySelector('#perspective-save').disabled);
 for(const type of ['inbox','untagged','noDue']){await select('4',type);assert(!await value('4').count(),`${type} unexpectedly has value`);}
 await dialog.locator('[data-pe-remove="4"]').click();await group('2');await group('2.2');assert(await dialog.locator('[data-pe-group="2.2.0"]').isDisabled(),'depth limit not disabled');await match('2.2.0','all');await match('2.2','none');await dialog.locator('[data-pe-remove="2.2"]').click();
 await dialog.locator('#cancel-perspective').click();assert((await perspectiveOps()).length===initialOps.length,'cancel wrote changes');await open();assert(await dialog.locator('[data-rule-group]').count()===3,'cancel retained draft group');await page.keyboard.press('Escape');
 // Broader scope exposes parents, all date buckets, and duplicate-tag membership.
 await open();await dialog.locator('[data-pe-remove="3"]').click();await dialog.locator('[data-pe-remove="2"]').click();await dialog.locator('#pe-availability').selectOption('remaining');await dialog.locator('#pe-group').selectOption('tag');await count(10);await shot('tag-preview');await save();
 await page.locator('[data-perspective-group="untagged"]').waitFor();assert(await page.locator(`.content [data-row="${id('A-due')}"]`).count()===2,'multi-tag duplicate absent');await shot('tag-groups');
 await open();await dialog.locator('#pe-group').selectOption('due');await shot('due-preview');await save();await page.locator('[data-perspective-group="overdue"]').waitFor();for(const key of ['overdue','today','tomorrow','later','noDue'])assert(await page.locator(`.content [data-perspective-group="${key}"]`).count()===1,`due group missing ${key}`);await shot('due-groups');
 // A single transaction should carry only changed display, leaving rules untouched.
 let before=(await perspectiveOps()).length;
 await open();await dialog.locator('#pe-group').selectOption('none');await dialog.locator('#pe-sort').selectOption('name');await dialog.locator('#pe-layout').selectOption('flat');await save();const onlyDisplay=await waitSaved(ops=>ops.length>before);assert(onlyDisplay.length===before+1&&onlyDisplay.at(-1).field==='display','unchanged fields were sent');
 const names=await page.locator('.content [data-row] strong').allTextContents();assert(JSON.stringify(names)===JSON.stringify([...names].sort((a,b)=>a.localeCompare(b))),'name sort wrong');assert(await page.locator('.content [data-row]').evaluateAll(els=>els.every(el=>el.style.getPropertyValue('--task-depth')==='0')),'flat indents');assert(!await page.locator(`.content [data-row="${id('F-parent')}"]`).count(),'flat shows parent task');assert(!await page.locator('.content [data-task-fold]').count(),'flat shows fold affordances');
 await open();await dialog.locator('#pe-sort').selectOption('due');await save();const dueRows=await page.locator('.content [data-row]').evaluateAll(els=>els.map(el=>el.dataset.row));assert(dueRows[0]===id('I-overdue'),'due sort wrong');assert(dueRows.indexOf(id('E-later'))<dueRows.indexOf(id('B-flag')),'no due not last');
 await open();await dialog.locator('#pe-group').selectOption('project');await dialog.locator('#pe-sort').selectOption('outline');await dialog.locator('#pe-layout').selectOption('outline');await save();await page.locator(`.content [data-row="${id('G-child')}"]`).waitFor();assert(await page.locator(`.content [data-row="${id('G-child')}"]`).evaluate(el=>el.style.getPropertyValue('--task-depth'))==='1','outline child not indented');
 // Open a saved perspective directly in English, then mobile full-screen editor.
 await switchLanguage();await open();assert((await dialog.innerText()).includes('Live')||await dialog.locator('#pe-preview-toggle').innerText()==='Preview 10 tasks','English preview missing');await dialog.locator('[data-pe-add=""]').click();for(const label of ['Location','Time','Status','Tags','Other'])assert((await dialog.locator('.rule-add-menu').innerText()).includes(label),`English category missing ${label}`);assert(!/editor\./.test(await dialog.innerText()),'untranslated editor key');await page.keyboard.press('Escape');await shot('english');await page.keyboard.press('Escape');await switchLanguage();
 if(await page.locator('#close-entity-alt').isVisible())await page.locator('#close-entity-alt').click();await setViewport(page,{width:390,height:844});await open();assert(await dialog.evaluate(el=>el.getBoundingClientRect().height>=innerHeight-2),'mobile editor not full screen');assert(!await preview.locator('.perspective-preview-body').isVisible(),'mobile preview not collapsed');await dialog.locator('#pe-preview-toggle').click();await preview.locator('.perspective-preview-body').waitFor({state:'visible'});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile overflow');await shot('mobile-editor');await page.keyboard.press('Escape');
 // Creation from a scoped view also enters the full editor without a write until save.
 await setViewport(page,{width:1440,height:1100});await page.evaluate(hash=>location.hash=hash,`#/project/${id('project')}`);await page.locator('#view-options-toggle').click();await page.locator('#save-perspective').click();await dialog.locator('[data-rule-group=""]').waitFor();await dialog.locator('#cancel-perspective').click();
 assert(errors.length===0,errors.join('; '));console.log(`PASS web-perspective-editor-e2e: ACME rules + preview, all controls, limits, invalid values, cancellation, remote redraw focus, field-only save, display modes, English, mobile\nSCREENSHOTS\n${screenshots.join('\n')}`);
}catch(error){console.error('DIAGNOSTICS',await page.evaluate(()=>({hash:location.hash,active:document.activeElement?.id,syncing:document.body.dataset.syncing,sync:document.querySelector('.sync-line')?.textContent,scroll:document.querySelector('.content')?.scrollTop,logout:document.querySelector('#logout')?.getBoundingClientRect().toJSON(),bar:document.querySelector('.mobile-bar')?.getBoundingClientRect().toJSON()})).catch(()=>null));const path=join(tmpdir(),`${unique}-failure.png`);await page.screenshot({path,fullPage:true}).catch(()=>{});console.error('FAILURE SCREENSHOT',path);throw error;}finally{await browser.close();}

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
