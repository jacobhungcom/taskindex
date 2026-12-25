import './local-only.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Review perspective (docs/review.md): sidebar badge, one project at a time, mark reviewed, inspector settings, phone layout.
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Review e2e requires a local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-review-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=name=>`${unique}-${name}`;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const localDay=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const plus=(n)=>{const d=new Date();d.setDate(d.getDate()+n);return localDay(d);};
const today=plus(0);
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:'light'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),screenshots=[];
const shot=async(name,target=page)=>{const path=join(tmpdir(),`${unique}-${name}.png`);await target.screenshot({path,fullPage:true});screenshots.push(path);};
const bar=()=>page.locator('.review-bar .review-meta');
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,name,fields={})=>({op:'create',entity,id:id(name),fields:{name:`${unique} ${name}`,...fields}});
 const project=(name,rank,fields={})=>create('project',name,{folderId:id('folder'),kind:'parallel',status:'active',rank,...fields});
 const task=(name,projectName,rank)=>create('task',name,{location:{kind:'project',id:id(projectName)},rank});
 const ops=[create('folder','folder'),
  project('first','A',{nextReviewAt:plus(-3),lastReviewedAt:plus(-10),reviewIntervalDays:7}),
  project('second','B',{nextReviewAt:today,reviewRule:{freq:'weekly',interval:2,weekdays:[5]}}),
  project('held','C',{status:'onHold',nextReviewAt:plus(-1)}),
  project('future','D',{nextReviewAt:plus(5)}),
  project('off','E',{reviewOff:true}),
  project('closed','F',{status:'completed'}),
  task('first-task','first','A'),task('second-task','second','A'),task('held-task','held','A')];
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.review`,payload:{v:1,ops}}]})});
 assert(response.ok,`fixture ${response.status}: ${await response.text()}`);
 await page.reload();await page.locator('.topbar').waitFor();
 await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true');
 const side=page.locator('.rail-item[data-view="review"]');
 await side.waitFor();
 const badge=Number(await side.locator('small').textContent());
 assert(badge>=3,`review badge ${badge}`);
 // Starts with the earliest next review; on-hold projects are included; future, off and completed ones are not.
 await side.click();
 await bar().waitFor();
 const total=badge;
 const order=[];
 const current=()=>page.evaluate(()=>decodeURIComponent(location.hash.split('/')[2]??''));
 assert((await bar().textContent()).startsWith(`第 1／${total} 個專案`),`bar ${await bar().textContent()}`);
 assert((await bar().textContent()).includes('每週回顧'),`rule summary missing: ${await bar().textContent()}`);
 await shot('desktop-review');
 for(let i=0;i<total;i++){order.push(await current());if(i<total-1){await page.locator('[data-review="next"]').click();await page.waitForFunction(n=>document.querySelector('.review-bar .review-meta')?.textContent?.startsWith(`第 ${n}／`),i+2);}}
 const mine=order.filter(x=>x.startsWith(unique));
 assert(JSON.stringify(mine)===JSON.stringify([id('first'),id('held'),id('second')]),`review order ${JSON.stringify(mine)}`);
 for(const skip of ['future','off','closed'])assert(!order.includes(id(skip)),`${skip} should not be reviewed`);
 assert(await page.locator('[data-review="next"]').isDisabled(),'next should be disabled at the end');
 // Back to the first of ours, check the inspector settings, then mark with the button and the shortcut.
 while((await current())!==id('first'))await page.locator('[data-review="prev"]').click();
 await page.getByRole('button',{name:'專案資訊'}).first().click();
 await page.locator('#entity-reviewOff').waitFor();
 assert(await page.locator('#entity-reviewOff').isChecked(),'review switch should be on');
 assert(await page.locator('#entity-nextReviewAt').inputValue()===plus(-3),'next review date missing');
 await shot('desktop-inspector');
 // Frequency editor: weekly → pick Friday too, then monthly on the last day; summary follows.
 const part=name=>page.locator(`[data-review-part="${name}"][data-review-project="${id('first')}"]`);
 await page.locator(`[data-review-weekday="5"][data-review-project="${id('first')}"]`).click();
 await page.waitForFunction(()=>document.querySelector('[data-review-summary]')?.textContent?.includes('週五'));
 await part('freq').selectOption('monthly');
 await page.waitForFunction(()=>document.querySelector('[data-review-summary]')?.textContent?.startsWith('每月'));
 await part('monthDay').selectOption('-1');
 await page.waitForFunction(()=>document.querySelector('[data-review-summary]')?.textContent?.includes('最後一天'));
 await shot('desktop-frequency');
 await part('freq').selectOption('weekly');
 await page.waitForFunction(()=>document.querySelector('[data-review-summary]')?.textContent==='每週的'+['週日','週一','週二','週三','週四','週五','週六'][new Date().getDay()]||document.querySelector('[data-review-summary]')?.textContent?.startsWith('每週'));
 const before=await bar().textContent();
 await page.locator('[data-review="mark"]').click();
 await page.waitForFunction(id=>!location.hash.includes(encodeURIComponent(id)),id('first'));
 assert(await current()===order[order.indexOf(id('first'))+1],'mark should go to the next project');
 assert((await bar().textContent())!==before,'bar should move on');
 await page.keyboard.press('Meta+Shift+R');
 await page.waitForFunction(id=>!location.hash.includes(encodeURIComponent(id)),order[order.indexOf(id('first'))+1]);
 // Server state: first reviewed today, next = today + 7.
 const state=async()=>{const r=await fetch(`${base}/v1/tx?after=0`,{headers:{Authorization:`Bearer ${token}`}});return r.json();};
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0,null,{timeout:10000}).catch(()=>{});
 const log=await state();
 const sets=(log.transactions??log).flatMap(tx=>tx.payload.ops).filter(op=>op.op==='set'&&op.id===id('first'));
 assert(sets.some(op=>op.field==='lastReviewedAt'&&op.value===today)&&sets.some(op=>op.field==='nextReviewAt'&&op.value===plus(7)),`mark reviewed ops ${JSON.stringify(sets)}`);
 // Turning review off removes a project from the badge; turning it back on makes it due today.
 await page.evaluate(hash=>location.hash=hash,`#/project/${id('future')}`);
 await page.getByRole('button',{name:'專案資訊'}).first().click();
 await page.locator('#entity-reviewOff').waitFor();
 await page.locator('#entity-reviewOff').uncheck();
 await page.waitForFunction(()=>!document.querySelector('#entity-nextReviewAt'));
 await page.locator('#entity-reviewOff').check();
 await page.waitForFunction(day=>document.querySelector('#entity-nextReviewAt')?.value===day,today);
 // Finish the queue: the landing page then offers to start again because 'future' is due now.
 await page.locator('.rail-item[data-view="review"]').click();
 await bar().waitFor();
 for(let guard=0;guard<200&&await page.locator('.review-bar').count();guard++){const hash=await current();await page.locator('[data-review="mark"]').click();await page.waitForFunction(h=>!location.hash.includes(encodeURIComponent(h))||!document.querySelector('.review-bar'),hash);}
 await page.locator('.review-empty').waitFor();
 assert((await page.locator('.review-empty').textContent()).includes('今天沒有要回顧的專案'),'landing should be clear');
 assert(!(await side.locator('small').count()),'badge should be gone');
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0,null,{timeout:15000});
 assert(!(await page.locator('.review-empty').textContent()).includes('項目'),'landing should not show an item count');
 await shot('desktop-done');
 // Phone layout: the bar wraps and stays inside the screen.
 const phone=await browser.newContext({viewport:{width:390,height:844},colorScheme:'dark',isMobile:true,hasTouch:true});
 await phone.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
 const mobile=await phone.newPage();
 await mobile.goto(`${base}/app/`);await mobile.getByLabel('帳號',{exact:true}).fill('owner');await mobile.getByLabel('密碼',{exact:true}).fill(password);await mobile.getByRole('button',{name:'登入',exact:true}).click();await mobile.locator('.topbar').waitFor();
 const fixture2=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0001.review`,payload:{v:1,ops:[{op:'set',entity:'project',id:id('second'),field:'nextReviewAt',value:today}]}}]})});
 assert(fixture2.ok,'phone fixture');
 await mobile.reload();await mobile.locator('.topbar').waitFor();
 await mobile.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true');
 await mobile.locator('#open-menu').click();await mobile.locator('.rail-item[data-view="review"]').click();
 await mobile.locator('.review-bar').waitFor();
 const overflow=await mobile.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
 assert(overflow<=0,`phone overflow ${overflow}px`);
 const box=await mobile.locator('[data-review="mark"]').boundingBox();
 assert(box&&box.x+box.width<=390,'mark button off screen');
 await shot('phone-review',mobile);
 await phone.close();
 console.log(`PASS web-review-e2e\n${screenshots.join('\n')}`);
}catch(error){await shot('failure').catch(()=>{});console.error(error);console.error(screenshots.join('\n'));process.exitCode=1;}
finally{await browser.close();}
