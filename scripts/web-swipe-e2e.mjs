import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['localhost','127.0.0.1'].includes(new URL(base).hostname))throw new Error('Swipe e2e requires local server');
if(!password)throw new Error('WEB_PASSWORD required');
const unique=`swipe-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const bundled=await build({entryPoints:['src/core/state.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {replay}=await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
await context.addInitScript(()=>{if(!localStorage.getItem('gtd-lang'))localStorage.setItem('gtd-lang','zh-TW');window.swipeVibrations=[];Object.defineProperty(navigator,'vibrate',{value:ms=>{window.swipeVibrations.push(ms);return true;},configurable:true});});
const page=await context.newPage(),files=[];
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const login=async p=>{await p.goto(`${base}/app/`);await p.getByLabel('帳號',{exact:true}).fill('owner');await p.getByLabel('密碼',{exact:true}).fill(password);await p.getByRole('button',{name:'登入',exact:true}).click();await p.locator('.topbar').waitFor();};
const stable=async()=>{await page.waitForFunction(()=>document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);await page.waitForTimeout(100);};
const row=id=>page.locator(`[data-row="${id}"]`);
// Register before navigation: cached rows can render before the initial pull starts.
const reloadSynced=async()=>{
 const pulled=page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/tx'&&r.request().method()==='GET'&&r.ok());
 await page.reload();await pulled;
 await page.waitForFunction(()=>document.body.dataset.sync==='live');await stable();
};
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path});files.push(path);};
const server=async()=>{
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));let after=0,all=[];
 for(;;){const r=await fetch(`${base}/v1/tx?after=${after}&limit=500`,{headers:{Authorization:`Bearer ${token}`}});assert(r.ok,'pull failed');const b=await r.json();all.push(...b.transactions);if(!b.hasMore)return replay(all);after=b.transactions.at(-1).seq;}
};
const append=async ops=>{
 await stable();const state=await server(),token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const result=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:Object.keys(state.tips),hlc:`${Date.now()}.0000.swipe`,payload:{v:1,ops}}]})});assert(result.ok,'append fixture');
};
const wait=async(fn,message)=>{for(let i=0;i<60;i++){if(fn(await server()))return;await page.waitForTimeout(100);}throw new Error(message);};
const field=(s,id,key)=>s.entities.task[id]?.fields[key]?.value;
// Synthetic touch dispatch checks the DOM gesture path; CDP below also checks native scrolling.
const touch=async(id,type,x,y)=>row(id).evaluate((el,{type,x,y})=>{
 const t=new Touch({identifier:7,target:el.querySelector('.task-open'),clientX:x,clientY:y});
 el.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,touches:type==='touchend'||type==='touchcancel'?[]:[t],changedTouches:[t]}));
},{type,x,y});
const prepareRow=async(id,gesture=null)=>{
 for(let retry=0;;retry++){
  await stable();
  try{
   // Resolve, scroll, measure and claim the gesture in one browser turn so a
   // render cannot replace the row during Playwright's scroll stability wait.
   return await page.evaluate(({id,gesture})=>{
    const el=document.querySelector(`[data-row="${CSS.escape(id)}"]`);
    if(!el)throw new Error('Swipe row missing');
    el.scrollIntoView({block:'center',behavior:'instant'});
    const {x,y,width,height}=el.getBoundingClientRect(),box={x,y,width,height};
    if(!gesture)return box;
    const {ratio,dy}=gesture,startX=ratio>0?x+15:x+width-15,startY=y+height/2;
    for(const [type,cx,cy] of [['touchstart',startX,startY],['touchmove',startX+width*ratio,startY+dy]]){
     const t=new Touch({identifier:7,target:el.querySelector('.task-open'),clientX:cx,clientY:cy});
     el.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,touches:[t],changedTouches:[t]}));
    }
    return {x:startX+width*ratio,y:startY+dy};
   },{id,gesture});
  }catch(error){
   if(retry>=3||!/Swipe row missing|not attached|detached/i.test(error.message))throw error;
  }
 }
};
const begin=(id,ratio,dy=0)=>prepareRow(id,{ratio,dy});
const end=async(id,pos,cancel=false)=>{await touch(id,cancel?'touchcancel':'touchend',pos.x,pos.y);await stable();await page.waitForTimeout(510);};
const swipe=async(id,ratio)=>end(id,await begin(id,ratio));
try{
 await login(page);
 await page.locator('#open-menu').click();await page.locator('[data-library="projects"]').click();
 await page.locator('#create-menu').click();await page.locator('[data-create="project"]').click();
 await page.locator('#create-name').fill(`${unique} project`);await page.locator('#create-name').press('Enter');await stable();
 const projectId=(await page.evaluate(()=>location.hash)).split('/project/')[1].split('/')[0];
 const ids=[];await page.locator('.quick-trigger').click();
 for(let i=0;i<20;i++){
  await page.locator('#new-task').fill(`${unique} task ${i}`);await page.locator('#new-task').press('Enter');
  const r=page.locator('.task-row').filter({hasText:`${unique} task ${i}`});await r.waitFor();ids.push(await r.getAttribute('data-row'));await stable();
 }
 await page.locator('#new-task').blur();console.log('PASS seed isolated project');
 // New top-level tasks are inserted first, so screen order is the reverse of creation order.
 ids.reverse();
 const [first,second,third]=ids;
 // Ensure gestures target the swiped row rather than the selected row.
 let pos=await begin(second,.4);assert(await row(second).getAttribute('data-swipe-action')==='indent','half action');await shot('half');await end(second,pos);
 await wait(s=>field(s,second,'location')?.id===first,'indent missing');assert(field(await server(),first,'location')?.kind==='project','wrong task indented');
 await swipe(second,-.4);await wait(s=>field(s,second,'location')?.kind==='project','outdent missing');
 const originalOrder=await page.locator('.task-row').evaluateAll(els=>els.map(el=>el.dataset.row).join(','));
 const vibrations=await page.evaluate(()=>window.swipeVibrations.length);
 pos=await begin(second,.75);assert(await row(second).getAttribute('data-swipe-action')==='complete','full action');
 assert(await row(second).locator('.swipe-complete svg').count()===1&&await row(second).locator('.swipe-back').innerText()==='完成','completion affordance');
 assert(await page.evaluate(()=>window.swipeVibrations.length)===vibrations+1,'full threshold vibration missing');
 await touch(second,'touchmove',pos.x+2,pos.y);assert(await page.evaluate(()=>window.swipeVibrations.length)===vibrations+1,'vibration repeated within threshold');
 await end(second,pos);
 await wait(s=>field(s,second,'status')==='completed','completion missing');await row(second).locator('.task-check.done').waitFor();
 assert(await page.locator('.task-row').evaluateAll(els=>els.map(el=>el.dataset.row).join(','))===originalOrder,'completion moved row');
 await page.getByRole('button',{name:'✓ 清除 1 件已完成',exact:true}).waitFor();
 assert(await row(second).locator('.task-copy strong').evaluate(el=>getComputedStyle(el).textDecorationLine.includes('line-through')),'completion strike missing');
 assert(await page.locator('.completion-pop,.completion-ring,.completion-plus,.cleanup-tick').count()===0,'completion effects remain');
 assert(!field(await server(),second,'flagged')&&!field(await server(),first,'flagged'),'swipe changed flag');
 await swipe(second,.75);await wait(s=>field(s,second,'status')==='active','uncomplete missing');assert(await page.locator('#cleanup-completed').count()===0,'uncomplete cleanup count');
 await swipe(second,.75);await page.locator('#toast-undo').click();await wait(s=>field(s,second,'status')==='active','toast completion undo missing');
 await swipe(second,.75);await page.keyboard.press('Control+z');await wait(s=>field(s,second,'status')==='active','keyboard completion undo missing');
 await swipe(third,-.75);await wait(s=>s.entities.task[third]?.deleted,'delete missing');
 await page.locator('#toast-undo').click();await wait(s=>!s.entities.task[third]?.deleted,'undo missing');
 const unmoved=JSON.stringify((await server()).entities.task[first]);await swipe(first,.4);await swipe(third,-.4);await page.waitForTimeout(400);
 assert(JSON.stringify((await server()).entities.task[first])===unmoved&&field(await server(),third,'location')?.kind==='project','unavailable half swipe moved a task');
 if(await page.locator('#toast-close').count())await page.locator('#toast-close').click();await page.locator('.content').evaluate(el=>el.scrollTop=0);
 pos=await begin(first,.75);await shot('full-green-check');await end(first,pos);await wait(s=>field(s,first,'status')==='completed','first full completion missing');
 if(await page.locator('#toast-close').count())await page.locator('#toast-close').click();await page.locator('.content').evaluate(el=>el.scrollTop=0);await shot('completed-retained');
 console.log('PASS four gesture actions, undo and unavailable fallbacks');
 const before=JSON.stringify((await server()).entities.task[first]);
 await swipe(first,.1);pos=await begin(first,.4);await end(first,pos,true);
 pos=await begin(first,.05,100);await end(first,pos);assert(JSON.stringify((await server()).entities.task[first])===before,'small/cancel/vertical wrote state');
 // A second browser window writes while the first retains its translated row through a WebSocket pull.
 const other=await browser.newContext({viewport:{width:1280,height:900}});await other.addInitScript(()=>{if(!localStorage.getItem('gtd-lang'))localStorage.setItem('gtd-lang','zh-TW');});const pageB=await other.newPage();await login(pageB);await pageB.goto(`${base}/app/#/project/${projectId}`);await pageB.locator('.quick-trigger').waitFor();
 // Prepare the writer before swiping: interacting with another page can blur the
 // swiping window, which intentionally cancels the gesture in setupSwipe().
 await pageB.locator('.quick-trigger').click();await pageB.locator('#new-task').fill(`${unique} remote`);
 await page.bringToFront();
 pos=await begin(first,.75);await row(first).evaluate(el=>el.dataset.swipeRetained='yes');
 assert(await row(first).locator('.swipe-content').count()===1,'remote fixture did not start swipe');
 const remotePull=page.waitForResponse(async r=>r.url().includes('/v1/tx?')&&r.ok()&&(await r.json()).transactions.some(tx=>tx.payload?.ops?.some(op=>op.fields?.name===`${unique} remote`)));
 await pageB.locator('#new-task-form').evaluate(form=>form.requestSubmit());
 await remotePull;await page.waitForFunction(()=>document.body.dataset.syncing!=='true');
 assert(await row(first).getAttribute('data-swipe-retained')==='yes','remote redraw replaced row');
 assert(await row(first).locator('.swipe-content').count()===1,'remote update canceled swipe');
 await end(first,pos);await page.locator('.task-row').filter({hasText:`${unique} remote`}).waitFor();await wait(s=>field(s,first,'status')==='active','remote swipe lost');await other.close();
 console.log('PASS remote pull during retained swipe');
 // Real Chromium touch scrolling retains native pan and produces no write.
 const box=await prepareRow(first);const cdp=await context.newCDPSession(page),start=await page.locator('.content').evaluate(el=>el.scrollTop);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+120,y:box.y+25}]});
 for(let i=1;i<=5;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:box.x+121,y:box.y+25-i*20}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(500);
 assert(await page.locator('.content').evaluate(el=>el.scrollTop)>start,'native vertical scrolling blocked');assert(field(await server(),first,'status')==='active','native scroll triggered action');
 // A real horizontal touch must claim the gesture, prevent native drag, then restore it.
 const h=await prepareRow(first);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:h.x+15,y:h.y+25}]});
 for(let i=1;i<=5;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:h.x+15+h.width*.7*i/5,y:h.y+25}]});
 assert(await row(first).getAttribute('draggable')==='false','native drag not suppressed');
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await stable();await page.waitForTimeout(510);
 await wait(s=>field(s,first,'status')==='completed','real horizontal touch failed');assert(await row(first).getAttribute('draggable')==='true','native drag not restored');await swipe(first,.75);await wait(s=>field(s,first,'status')==='active','real touch cancel completion');
 // The remote task above was inserted first, so check the actual top row for disabled indent/outdent.
 const top=await page.locator('.task-row').first().getAttribute('data-row');
 await prepareRow(top);await row(top).locator('.task-open').tap();await page.locator('#detail-name').waitFor();assert((await page.locator('#detail-name').inputValue()).includes(unique),'tap failed');
 assert(await page.locator('#inspector-indent').isDisabled()&&await page.locator('#inspector-outdent').isDisabled(),'mobile inspector invalid actions enabled');
 await page.locator('#close-detail').click();
 await page.keyboard.press('Control+k');await page.locator('[data-command="indent"]').waitFor();await page.locator('[data-command="outdent"]').waitFor();await page.keyboard.press('Escape');
 await page.keyboard.press('?');await page.getByRole('heading',{name:'手機手勢'}).waitFor();await page.keyboard.press('Escape');
 // English strings and reduced-motion return handling.
 await page.evaluate(()=>localStorage.setItem('gtd-lang','en'));await reloadSynced();await row(first).waitFor();pos=await begin(first,.75);assert(await row(first).locator('.swipe-back').innerText()==='Complete','English complete label');await end(first,pos);await wait(s=>field(s,first,'status')==='completed','English completion');pos=await begin(first,.75);assert(await row(first).locator('.swipe-back').innerText()==='Undo Completion','English uncomplete label');await end(first,pos);await wait(s=>field(s,first,'status')==='active','English uncomplete');
 await page.emulateMedia({reducedMotion:'no-preference'});pos=await begin(first,.4);await touch(first,'touchcancel',pos.x,pos.y);
 assert(await row(first).locator('.swipe-content').count()===1,'return animation missing');await page.waitForTimeout(200);assert(await row(first).locator('.swipe-content').count()===0,'return animation did not finish');
 console.log('PASS real touch, scrolling, tap, palette/help, motion');
 await setViewport(page,{width:1440,height:960});await switchLanguage();await reloadSynced();await row(first).waitFor();
 assert(await page.locator('#toolbar-indent').count()===0&&await page.locator('#toolbar-outdent').count()===0,'desktop indent buttons remain');
 await row(top).locator('.task-open').click();const firstBefore=JSON.stringify(field(await server(),top,'location')??null);await page.keyboard.press(']');await page.waitForTimeout(400);assert(JSON.stringify(field(await server(),top,'location')??null)===firstBefore,'top-level indent changed location');
 const moving=ids[4],parent=ids[3];await row(moving).locator('.task-open').click();
 await page.keyboard.press(']');await wait(s=>field(s,moving,'location')?.id===parent,'shortcut indent');await stable();
 await page.keyboard.press('[');await wait(s=>field(s,moving,'location')?.id===projectId,'shortcut outdent');await stable();
 await page.locator('#inspector-indent').click();await wait(s=>field(s,moving,'location')?.kind==='task','inspector indent');await stable();
 await page.locator('#inspector-outdent').click();await wait(s=>field(s,moving,'location')?.id===projectId,'inspector outdent');await stable();await shot('desktop-buttons');
 // Shared completion still creates a repeat, and toast undo removes that occurrence.
 await setViewport(page,{width:390,height:844});
 const repeating=ids[6];await append([{op:'set',entity:'task',id:repeating,field:'repeat',value:{series:repeating,occurrence:0,rule:{freq:'daily',interval:1},method:'fixed'}},{op:'set',entity:'task',id:repeating,field:'flagged',value:true}]);
 await row(repeating).locator('.repeat-dots').waitFor();
 await page.evaluate(()=>Object.defineProperty(navigator,'vibrate',{value:undefined,configurable:true}));
 await swipe(repeating,.75);await wait(s=>field(s,repeating,'status')==='completed'&&!!s.entities.task[`${repeating}~1`],'swipe repeat missing');
 assert(field(await server(),repeating,'flagged')===true,'swipe cleared existing flag');await row(repeating).locator('.task-check.done').waitFor();
 assert(await page.locator('.completion-pop,.completion-ring,.completion-plus,.cleanup-tick').count()===0,'normal-motion swipe effects remain');
 await page.locator('#toast-undo').click();await wait(s=>field(s,repeating,'status')==='active'&&s.entities.task[`${repeating}~1`]?.deleted,'swipe repeat undo missing');
 // Deleted history cannot complete or restore through a full right swipe.
 await swipe(third,-.75);await wait(s=>s.entities.task[third]?.deleted,'deleted fixture missing');
 await page.evaluate(()=>location.hash='#/deleted');await row(third).waitFor();const deletedBefore=JSON.stringify((await server()).entities.task[third]);
 await swipe(third,.75);assert(JSON.stringify((await server()).entities.task[third])===deletedBefore,'deleted swipe wrote state');
 console.log('PASS swipe repeat/undo, existing flag retained, vibration unavailable, normal-motion no effects, deleted history blocked');
 console.log(`PASS desktop toolbar/inspector indent/outdent and disabled states; swipe complete/uncomplete, retention/count/undo, no flag changes or effects, haptics, delete/undo, indent/outdent, unavailable fallbacks, small/canceled/vertical gestures, native scroll, tap, remote redraw, palette/help, English, reduced motion\nSCREENSHOTS\n${files.join('\n')}`);
}catch(error){await shot('failure').catch(()=>{});console.error(files);throw error;}finally{await browser.close();}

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
