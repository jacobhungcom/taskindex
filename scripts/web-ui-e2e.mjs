import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { revealLibrary, revealView, revealTarget } from './sidebar-test-helpers.mjs';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-ui-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const bundled=await build({entryPoints:['src/core/state.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {replay,taskStatus}=await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);
const assert=(yes,message)=>{if(!yes)throw new Error(message);};
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1280,height:900},colorScheme:'light'});await context.addInitScript(() => localStorage.setItem('gtd-lang','zh-TW'));const page=await context.newPage();
const files=[];
const shot=async(name,p=page)=>{const path=join(tmpdir(),`${unique}-${name}.png`);await p.screenshot({path,fullPage:true});files.push(path);return path;};
const login=async p=>{await p.goto(`${base}/app/`);await p.getByLabel('帳號',{exact:true}).fill('owner');await p.getByLabel('密碼',{exact:true}).fill(password);await p.getByRole('button',{name:'登入',exact:true}).click();await p.locator('.topbar').waitFor();};
const token=async()=>page.evaluate(()=>localStorage.getItem('gtd-web-token'));
const txLog=async()=>{let after=0,all=[];for(;;){const response=await fetch(`${base}/v1/tx?after=${after}&limit=500`,{headers:{Authorization:`Bearer ${await token()}`}});assert(response.ok,`pull ${response.status}`);const body=await response.json();all.push(...body.transactions);if(!body.hasMore)break;after=body.transactions.at(-1).seq;}return all;};
const server=async()=>replay(await txLog());
const wait=async(predicate,message)=>{for(let i=0;i<60;i++){const s=await server();if(predicate(s))return s;await page.waitForTimeout(200);}throw new Error(message);};
const find=(s,entity,name)=>Object.values(s.entities[entity]).find(x=>x.fields.name?.value===name);
const val=(s,entity,id,key)=>s.entities[entity][id]?.fields[key]?.value;
const stable=async()=>{await page.waitForFunction(()=>document.body.dataset.syncing!=='true'&&(document.querySelector('.pending-count')?.textContent??'').trim()==='');await page.waitForTimeout(150);};
const nav=async id=>{if(['completed','deleted','conflicts'].includes(id)){await page.locator('#open-settings').click();await page.locator(`.settings-page [data-view="${id}"]`).click();await page.waitForFunction(view=>location.hash===`#/${view}`,id);await stable();return;}await revealView(page,id);await stable();await page.locator(`.sidebar [data-view="${id}"]`).click();await stable();};
const scrollTo=async locator=>{for(let attempt=0;attempt<3;attempt++){await stable();try{await locator.scrollIntoViewIfNeeded();return;}catch(error){if(!String(error).includes('not attached')||attempt===2)throw error;}}};
const create=async(entity,name)=>{await revealLibrary(page,entity==='tag'?'tags':'projects');if(entity==='tag')await page.getByRole('button',{name:'建立標籤'}).click();else{await page.getByRole('button',{name:'新增專案'}).click();await page.getByRole('button',{name:entity==='folder'?'建立資料夾':'建立專案',exact:true}).click();}await page.getByLabel(`${entity==='folder'?'資料夾':entity==='project'?'專案':'標籤'}名稱`).fill(name);await page.getByLabel(`${entity==='folder'?'資料夾':entity==='project'?'專案':'標籤'}名稱`).press('Enter');const s=await wait(x=>!!find(x,entity,name),`${entity} create missing`);return find(s,entity,name).id;};
const editEntity=async(entity,id,name,value)=>{const el=page.locator(`[data-entity="${entity}"][data-id="${id}"][data-property="${name}"]`);if(!await el.count())await page.getByRole('button',{name:`${entity==='project'?'專案':entity==='folder'?'資料夾':'標籤'}資訊`}).click();if(await el.evaluate(x=>x.tagName==='SELECT'))await el.selectOption(value);else{await el.fill(value);await el.blur();}await wait(x=>JSON.stringify(val(x,entity,id,name)??null)===JSON.stringify(value===''?null:name==='reviewIntervalDays'?Number(value):value),`${entity}.${name} missing`);};
const openTask=async name=>page.locator('.task-open').filter({hasText:name}).first().click();
const setStatus=async(id,status)=>{await page.locator('#task-status').selectOption(status);return wait(x=>val(x,'task',id,'status')===status,`status ${status} missing`);};
try{
 await page.goto(`${base}/app/`);await shot('login-1280');await login(page);
 const folderName=`${unique} 資料夾`,projectName=`${unique} 專案`,tagName=`${unique} 標籤`,taskName=`${unique} 長名稱任務：確認內容換行而且保持可讀，包含第二行說明與專案名稱`;
 const folderId=await create('folder',folderName);
 const childId=await create('folder',`${unique} 子資料夾`);await editEntity('folder',childId,'parentId',folderId);
 const projectId=await create('project',projectName);await editEntity('project',projectId,'folderId',folderId);await editEntity('project',projectId,'kind','sequential');{const interval=page.locator(`[data-review-part="interval"][data-review-project="${projectId}"]`);if(!await interval.count())await page.getByRole('button',{name:'專案資訊'}).click();await interval.fill('2');await interval.blur();}
 // Review frequency uses the repeat rule shape; the default weekly rule becomes every 2 weeks.
 await wait(x=>JSON.stringify(val(x,'project',projectId,'reviewRule'))===JSON.stringify({freq:'weekly',interval:2}),'project review rule missing');
 await nav(`folder:${folderId}`);await page.getByRole('button',{name:'資料夾資訊'}).click();await page.getByRole('button',{name:'刪除資料夾'}).click();await page.getByRole('dialog',{name:'確認刪除'}).getByText('2 個資料夾、1 個專案').waitFor();await page.getByRole('button',{name:'取消',exact:true}).click();assert(!((await server()).entities.folder[folderId].deleted),'cancel deleted folder');await page.getByRole('button',{name:'刪除資料夾'}).click();await page.getByRole('dialog',{name:'確認刪除'}).getByRole('button',{name:'刪除',exact:true}).click();await wait(x=>x.entities.folder[folderId]?.deleted&&x.entities.folder[childId]?.deleted&&x.entities.project[projectId]?.deleted,'folder cascade missing');await page.getByRole('status').getByRole('button',{name:'復原'}).click();await wait(x=>!x.entities.folder[folderId]?.deleted&&!x.entities.folder[childId]?.deleted&&!x.entities.project[projectId]?.deleted,'folder cascade undo missing');
 const tagId=await create('tag',tagName);await editEntity('tag',tagId,'status','onHold');await editEntity('tag',tagId,'name',`${tagName} 改名`);
 await nav(`project:${projectId}`);await page.keyboard.press('n');await page.getByLabel('新增任務').fill(taskName);await page.getByLabel('新增任務').press('Enter');const created=await wait(x=>!!find(x,'task',taskName),'keyboard new task missing');const taskId=find(created,'task',taskName).id;assert(val(created,'task',taskId,'location')?.id===projectId,'new task location');
 await openTask(taskName);await page.locator('#add-date-dueAt').click();await page.getByRole('region',{name:'任務詳細資料'}).getByLabel('到期日',{exact:true}).fill('2026-10-18T20:00');await page.getByRole('region',{name:'任務詳細資料'}).getByLabel('到期日',{exact:true}).press('Enter');await wait(x=>val(x,'task',taskId,'dueAt')==='2026-10-18T20:00','due date missing');
 await setStatus(taskId,'onHold');assert(taskStatus((await server()).entities.task[taskId])==='onHold','held status');await nav('calendar');assert(await page.locator('.task-open').filter({hasText:taskName}).count()===0,'held task shown in calendarView');
 await nav(`project:${projectId}`);await openTask(taskName);await setStatus(taskId,'dropped');let s=await server();assert(!!val(s,'task',taskId,'droppedAt'),'droppedAt missing');await nav('completed');await page.locator('.task-row').filter({hasText:taskName}).locator('.finish-chip',{hasText:'已放棄'}).waitFor();await page.locator('.task-open').filter({hasText:taskName}).waitFor();
 await openTask(taskName);await setStatus(taskId,'completed');s=await server();assert(!!val(s,'task',taskId,'completedAt'),'completedAt missing');assert(val(s,'task',taskId,'droppedAt')===null,'droppedAt not cleared');await page.locator('.task-row').filter({hasText:taskName}).locator('.finish-chip').filter({hasNotText:'已放棄'}).waitFor();
 await setStatus(taskId,'active');s=await server();assert(val(s,'task',taskId,'completedAt')===null&&val(s,'task',taskId,'droppedAt')===null,'active timestamps not cleared');
 await page.goto(`${base}/app/#/task/${encodeURIComponent(taskId)}`);await page.getByRole('region',{name:'任務詳細資料'}).waitFor();
 await nav(`project:${projectId}`);await openTask(taskName);
 await page.keyboard.press('ControlOrMeta+k');await page.getByLabel('搜尋指令').fill(projectName);await page.getByRole('dialog',{name:'指令面板'}).getByRole('button',{name:projectName,exact:true}).click();assert(page.url().includes(`/project/${encodeURIComponent(projectId)}`),'command palette navigation');
 await openTask(taskName);await page.locator('#detail-note').fill(`${unique} 搜尋備註`);await page.locator('#detail-note').blur();await wait(x=>val(x,'task',taskId,'note')?.includes('搜尋備註'),'note missing');
 await page.getByRole('searchbox',{name:'搜尋任務',exact:true}).fill(`${unique} 搜尋備註`);await page.locator('.task-open').filter({hasText:taskName}).waitFor();await page.getByRole('searchbox',{name:'搜尋任務',exact:true}).fill('');
 await nav(`project:${projectId}`);await openTask(taskName);await page.evaluate(()=>document.activeElement?.blur());await page.keyboard.press('Space');await wait(x=>taskStatus(x.entities.task[taskId])==='completed','Space completion missing');await page.getByRole('status').getByRole('button',{name:'復原'}).click();await wait(x=>taskStatus(x.entities.task[taskId])==='active','completion undo missing');
 await openTask(taskName);await page.evaluate(()=>document.activeElement?.blur());await page.keyboard.press('Backspace');await wait(x=>x.entities.task[taskId]?.deleted,'Backspace deletion missing');await page.getByRole('searchbox',{name:'搜尋任務',exact:true}).fill(unique);await page.locator(`[data-row="${taskId}"]`).getByRole('button',{name:'復原'}).waitFor();await page.locator(`[data-row="${taskId}"]`).getByRole('button',{name:'復原'}).click();await wait(x=>!x.entities.task[taskId]?.deleted,'search restore missing');await page.getByRole('searchbox',{name:'搜尋任務',exact:true}).fill('');
 // Create a deliberate same-field branch to verify read-only conflict details.
 const conflictId=`${unique}-conflict`,rootId=crypto.randomUUID(),leftId=crypto.randomUUID(),rightId=crypto.randomUUID(),stamp=Date.now();
 const append=async(id,parents,hlc,ops)=>{const r=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${await token()}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id,parents,hlc,payload:{v:1,ops}}]})});assert(r.ok,`append conflict ${r.status} ${await r.text()}`);};
 await append(rootId,[],`${stamp}.0000.conflict`,[{op:'create',entity:'task',id:conflictId,fields:{name:`${unique} 衝突`,location:{kind:'inbox'}}}]);
 await append(leftId,[rootId],`${stamp+1}.0000.conflict`,[{op:'set',entity:'task',id:conflictId,field:'note',value:`${unique} 左側內容`}]);
 await append(rightId,[rootId],`${stamp+2}.0000.conflict`,[{op:'set',entity:'task',id:conflictId,field:'note',value:`${unique} 右側內容`}]);
 // A second conflicted task so "keep all" has more than one card to settle.
 const conflict2=`${unique}-conflict2`,root2=crypto.randomUUID(),left2=crypto.randomUUID(),right2=crypto.randomUUID();
 await append(root2,[],`${stamp+3}.0000.conflict`,[{op:'create',entity:'task',id:conflict2,fields:{name:`${unique} 衝突二`,location:{kind:'inbox'}}}]);
 await append(left2,[root2],`${stamp+4}.0000.conflict`,[{op:'set',entity:'task',id:conflict2,field:'flagged',value:true}]);
 await append(right2,[root2],`${stamp+5}.0000.conflict`,[{op:'set',entity:'task',id:conflict2,field:'flagged',value:false}]);
 await wait(x=>x.conflicts.some(c=>c.id===conflictId)&&x.conflicts.some(c=>c.id===conflict2),'conflict missing');await nav('conflicts');
 const card=page.locator('.conflict').filter({hasText:`${unique} 左側內容`});await card.waitFor();
 assert((await card.locator('.conflict-value.now').textContent()).includes(`${unique} 右側內容`),'current value is not the later write');
 await shot('1280-conflicts');
 // [conflict-other] uses the losing value; the card disappears and the note takes it.
 await card.locator('[data-conflict-other]').click();await card.waitFor({state:'detached'});
 await wait(x=>!x.conflicts.some(c=>c.id===conflictId)&&x.entities.task[conflictId].fields.note.value===`${unique} 左側內容`,'other choice not applied');
 // [conflict-all] keeps every remaining current value.
 const before=await page.locator('.conflict').count();assert(before>=1,'second conflict card missing');
 await page.locator('[data-conflict-all]').click();await wait(x=>!x.conflicts.some(c=>c.id===conflict2)&&x.entities.task[conflict2].fields.flagged.value===false,'keep all not applied');
 await page.locator('.conflict').filter({hasText:`${unique} 衝突二`}).waitFor({state:'detached'});
 // Every new shortcut runs against isolated tasks; retain the earlier fixture for visual checks.
 const keyProject=`${unique}-keys-project`,keyA=`${unique}-keys-a`,keyB=`${unique}-keys-b`;
 await append(crypto.randomUUID(),[],`${Date.now()}.0000.keys`,[{op:'create',entity:'project',id:keyProject,fields:{name:`${unique} 快捷鍵專案`,kind:'parallel'}},...[keyA,keyB].map((id,i)=>({op:'create',entity:'task',id,fields:{name:`${unique} 快捷鍵 ${i}`,location:{kind:'project',id:keyProject},rank:i?'B':'A'}}))]);
 await wait(x=>!!x.entities.task[keyB],'shortcut seed missing');await nav(`project:${keyProject}`);await page.locator(`[data-row="${keyB}"] .task-open`).click();
 const blur=async()=>{await stable();await page.evaluate(()=>document.activeElement?.blur());};
 // The previous field's save can redraw just after a shortcut; the redraw puts focus back, so poll.
 const focused=(id,message)=>page.waitForFunction(target=>document.activeElement?.id===target,id,{timeout:3000}).catch(()=>{throw new Error(message);});
 await blur();await page.keyboard.press('o');await page.getByRole('dialog',{name:'指令面板'}).waitFor();await page.keyboard.press('Escape');
 await blur();const inspectorBefore=await page.locator('#inspector-toggle').getAttribute('aria-expanded');await page.keyboard.press('Shift+I');assert(await page.locator('#inspector-toggle').getAttribute('aria-expanded')!==inspectorBefore,'Shift+I did not toggle inspector');await page.keyboard.press('Shift+I');
 const sidebarBefore=await page.locator('#sidebar-toggle').getAttribute('aria-expanded');await page.keyboard.press('Shift+S');assert(await page.locator('#sidebar-toggle').getAttribute('aria-expanded')!==sidebarBefore,'Shift+S did not toggle sidebar');await page.keyboard.press('Shift+S');
 await page.keyboard.press('e');await page.waitForFunction(()=>Boolean(document.activeElement?.dataset?.inlineTitle),null,{timeout:3000}).catch(()=>{throw new Error('e did not focus inline title');});
 await page.keyboard.press('Shift+I');await page.keyboard.press('Shift+S');assert(await page.evaluate(()=>Boolean(document.activeElement?.dataset?.inlineTitle)),'typing shortcut stole title focus');assert(await page.locator('#sidebar-toggle').getAttribute('aria-expanded')===sidebarBefore,'typing toggled sidebar');
 await blur();await page.keyboard.press("'");await focused('detail-note','note shortcut did not focus note');
 await page.keyboard.press('o');assert(await page.getByRole('dialog',{name:'指令面板'}).count()===0,'typing opened palette');await page.locator('#detail-note').fill('');await blur();
 await page.keyboard.press('t');await focused('tag-filter','t did not focus tag input');await page.locator(`[data-add-tag="${tagId}"]`).click();await wait(x=>x.entities.task[keyB].tags.includes(tagId),'keyboard tag not saved');
 await blur();await page.keyboard.press('Shift+ArrowUp');await wait(x=>val(x,'task',keyB,'rank')<val(x,'task',keyA,'rank'),'Shift+Up did not reorder');await stable();
 await page.keyboard.press('Shift+ArrowDown');await wait(x=>val(x,'task',keyB,'rank')>val(x,'task',keyA,'rank'),'Shift+Down did not reorder');await stable();
 await page.keyboard.press(']');await wait(x=>val(x,'task',keyB,'location')?.id===keyA,'bracket indent missing');await stable();await page.keyboard.press('[');await wait(x=>val(x,'task',keyB,'location')?.id===keyProject,'bracket outdent missing');
 // 注音 types 「 」 on the [ ] keys; the shortcut follows the key position (event.code).
 const zhuyin=async(key,code)=>page.evaluate(([key,code])=>(document.activeElement??document.body).dispatchEvent(new KeyboardEvent('keydown',{key,code,bubbles:true,cancelable:true})),[key,code]);
 await stable();await zhuyin('」','BracketRight');await wait(x=>val(x,'task',keyB,'location')?.id===keyA,'zhuyin bracket indent missing');await stable();await zhuyin('「','BracketLeft');await wait(x=>val(x,'task',keyB,'location')?.id===keyProject,'zhuyin bracket outdent missing');
 await stable();await blur();await page.keyboard.press('?');const help=page.getByRole('dialog',{name:'快捷鍵說明'});await help.waitFor();for(const action of ['palette','inspector','sidebar','tag','indent','outdent','moveUp','moveDown','viewOptions'])assert(await help.locator(`[data-shortcut="${action}"]`).count()===1,`help missing ${action}`);assert((await help.textContent()).includes('⇧I')&&!(await help.textContent()).includes('本 App 自訂'),'help missing keys or shows a custom note');await shot('shortcuts-help-1280');
 await setViewport(page,{width:390,height:844});await page.waitForFunction(()=>{const el=document.querySelector('.help');return el&&el.scrollHeight>el.clientHeight;});assert(await help.evaluate(el=>el.scrollHeight>el.clientHeight),'mobile help cannot scroll');await help.locator('[data-shortcut="help"]').scrollIntoViewIfNeeded();assert(await help.evaluate(el=>el.scrollTop>0),'mobile help did not scroll');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=390),'mobile help overflow');await shot('shortcuts-help-390');await page.keyboard.press('Escape');await setViewport(page,{width:1280,height:900});
 await switchLanguage();await blur();await page.keyboard.press('?');const englishHelp=page.getByRole('dialog',{name:'Keyboard Shortcuts'});await englishHelp.waitFor();assert((await englishHelp.textContent()).includes('Keyboard Shortcuts'),'English help missing translation');await shot('shortcuts-help-en');await page.keyboard.press('Escape');await switchLanguage();
 // Screenshots with a real folder, long title, and status segment visible.
 await nav(`project:${projectId}`);await scrollTo(page.locator(`.sidebar [data-view="folder:${folderId}"]`));await openTask(taskName);await shot('light-desktop-1280');await page.emulateMedia({colorScheme:'dark'});await shot('dark-desktop-1280');
 await page.locator('#close-detail-alt').click();await setViewport(page,{width:390,height:844});await page.waitForTimeout(250);await shot('dark-mobile-390');assert(await page.evaluate(()=>{const sidebar=document.querySelector('.sidebar').getBoundingClientRect(),content=document.querySelector('.content').getBoundingClientRect();return document.documentElement.scrollWidth<=390&&sidebar.right<=0&&content.left===0;}),'mobile horizontal overflow');await page.emulateMedia({colorScheme:'light'});await shot('light-mobile-390');
 await openTask(taskName);assert(await page.evaluate(()=>{const detail=document.querySelector('.detail').getBoundingClientRect();return detail.left===0&&detail.width===390;}),'resized mobile inspector not full screen');await shot('mobile-inspector-390');await page.locator('#close-detail').click();await setViewport(page,{width:1280,height:900});await nav('calendar');await shot('calendar-view-1280');await page.keyboard.press('ControlOrMeta+k');await shot('commands-1280');await page.keyboard.press('Escape');
 // Supplementary visual checks: folder tree, compact entity header, direct mobile load, opaque inspector.
 await nav(`folder:${folderId}`);await scrollTo(page.locator(`.sidebar [data-view="folder:${folderId}"]`));await shot('folder-expanded-1280');await page.locator(`[data-fold="${folderId}"]`).click();await scrollTo(page.locator(`.sidebar [data-view="folder:${folderId}"]`));await shot('folder-collapsed-1280');await page.locator(`[data-fold="${folderId}"]`).click();
 await nav(`project:${projectId}`);await page.getByRole('button',{name:'專案資訊'}).click();await shot('project-info-1280');await page.locator('#close-entity-alt').click();
 const direct=await browser.newContext({viewport:{width:390,height:844},colorScheme:'light'});await direct.addInitScript(() => localStorage.setItem('gtd-lang','zh-TW'));const directPage=await direct.newPage();await login(directPage);await directPage.goto(`${base}/app/#/project/${encodeURIComponent(projectId)}`);await directPage.locator('.task-open').filter({hasText:taskName}).waitFor();assert(await directPage.evaluate(()=>{const sidebar=document.querySelector('.sidebar').getBoundingClientRect(),content=document.querySelector('.content').getBoundingClientRect();return sidebar.right<=0&&content.left===0&&document.documentElement.scrollWidth<=390;}),'direct mobile layout overflow or sidebar visible');await shot('direct-mobile-390',directPage);
 await directPage.locator('.task-open').filter({hasText:taskName}).click();await directPage.locator('.detail').waitFor();await directPage.waitForTimeout(250);assert(await directPage.evaluate(()=>{const detail=document.querySelector('.detail'),style=getComputedStyle(detail),content=getComputedStyle(document.querySelector('.content'));return style.backgroundColor!=='rgba(0, 0, 0, 0)'&&detail.getBoundingClientRect().left===0&&detail.getBoundingClientRect().width===390&&content.overflowY==='hidden';}),'mobile inspector is transparent or does not lock content');await shot('direct-mobile-inspector-light-390',directPage);await directPage.emulateMedia({colorScheme:'dark'});await shot('direct-mobile-inspector-dark-390',directPage);await direct.close();
 const reduced=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'});await reduced.addInitScript(() => localStorage.setItem('gtd-lang','zh-TW'));const reducedPage=await reduced.newPage();await login(reducedPage);await reducedPage.locator('[data-view="inbox"]').click();await reducedPage.locator(`[data-row="${conflictId}"] .task-check`).click();assert(await reducedPage.locator(`[data-row="${conflictId}"] .task-check.done`).count()===1,'reduced motion completion missing');assert(await reducedPage.locator('.completion-pop,.completion-plus,.completion-ring').count()===0,'reduced motion animated');await reducedPage.locator('#cleanup-completed').click();await reducedPage.locator(`[data-row="${conflictId}"]`).waitFor({state:'detached'});await reduced.close();
 console.log(`PASS folder, project, tag, calendarView, status x4, search restore, conflicts, shortcuts, deep link, reduced motion, mobile overflow\nSCREENSHOTS\n${files.join('\n')}`);
}catch(error){const path=join(tmpdir(),`${unique}-failure.png`);await page.screenshot({path,fullPage:true}).catch(()=>{});const diag=await page.evaluate(()=>({hash:location.hash,rows:[...document.querySelectorAll('.task-open')].map(x=>x.textContent?.trim()).slice(0,25)})).catch(()=>null);console.error('FAILURE SCREENSHOT',path,'DIAGNOSTIC',JSON.stringify(diag));throw error;}finally{await browser.close();}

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
