import './local-only.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// 逾期數量：檢視側欄的紅色數字、標頭「逾期 N」、點了只看逾期、沒有逾期就不顯示、手機版面。
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Overdue e2e requires a local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-overdue-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=name=>`${unique}-${name}`;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const pad=n=>String(n).padStart(2,'0');
const at=days=>{const d=new Date();d.setDate(d.getDate()+days);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T09:00`;};
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:'light'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),screenshots=[];
const shot=async(name,target=page)=>{const path=join(tmpdir(),`${unique}-${name}.png`);await target.screenshot({path,fullPage:true});screenshots.push(path);};
const rows=()=>page.locator('[data-row]').evaluateAll(els=>els.map(el=>el.dataset.row));
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,name,fields={})=>({op:'create',entity,id:id(name),fields:{name:`${unique} ${name}`,...fields}});
 const task=(name,fields={})=>create('task',name,{location:{kind:'project',id:id('project')},...fields});
 const ops=[create('project','project',{kind:'parallel',status:'active'}),create('project','calm',{kind:'parallel',status:'active'}),
  task('late-a',{rank:'A',dueAt:at(-3)}),task('late-b',{rank:'B',dueAt:at(-1)}),task('soon',{rank:'C',dueAt:at(2)}),task('plain',{rank:'D'}),
  task('late-done',{rank:'E',dueAt:at(-5),status:'completed'}),
  create('task','calm-task',{location:{kind:'project',id:id('calm')}}),
  create('perspective','due',{icon:'calendar',color:'#C9372C',rules:{match:'all',conditions:[{type:'project',id:id('project')},{type:'availability',value:'remaining'}]}}),
  create('perspective','quiet',{icon:'list',color:'#29B3C8',rules:{match:'all',conditions:[{type:'project',id:id('calm')}]}})];
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.overdue`,payload:{v:1,ops}}]})});
 assert(response.ok,`fixture ${response.status}: ${await response.text()}`);
 await page.reload();await page.locator('.topbar').waitFor();
 // 側欄：有逾期的檢視顯示紅色數字，沒有的不顯示。
 const badge=page.locator(`[data-view="perspective:${id('due')}"] .overdue-badge`);
 await badge.waitFor();
 assert(await badge.textContent()==='2',`sidebar badge ${await badge.textContent()}`);
 assert(!(await page.locator(`[data-view="perspective:${id('quiet')}"] .overdue-badge`).count()),'quiet perspective should have no badge');
 // 檢視標頭：逾期 2；點了只看逾期，再點恢復。
 await page.locator(`[data-view="perspective:${id('due')}"]`).click();
 const chip=page.locator('.list-heading .overdue-chip');
 await chip.waitFor();
 assert((await chip.textContent())==='逾期 2',`perspective chip ${await chip.textContent()}`);
 await page.locator(`[data-row="${id('plain')}"]`).waitFor();
 await shot('perspective');
 await chip.click();
 await page.waitForFunction(id=>!document.querySelector(`[data-row="${id}"]`),id('plain'));
 assert(JSON.stringify((await rows()).sort())===JSON.stringify([id('late-a'),id('late-b')].sort()),`overdue only ${JSON.stringify(await rows())}`);
 assert(await page.locator('.list-heading .overdue-chip').getAttribute('aria-pressed')==='true','chip should be pressed');
 await shot('perspective-overdue-only');
 await page.locator('.list-heading .overdue-chip').click();
 await page.locator(`[data-row="${id('plain')}"]`).waitFor();
 // 專案標頭：可行 · 剩餘 旁邊也有逾期 2；換檢視後篩選自動關掉。
 await page.evaluate(hash=>location.hash=hash,`#/project/${id('project')}`);
 const projectChip=page.locator('.topbar .overdue-chip');
 await projectChip.waitFor();
 assert((await projectChip.textContent())==='逾期 2',`project chip ${await projectChip.textContent()}`);
 await projectChip.click();
 await page.waitForFunction(id=>!document.querySelector(`[data-row="${id}"]`),id('soon'));
 await page.evaluate(hash=>location.hash=hash,`#/project/${id('calm')}`);
 await page.locator(`[data-row="${id('calm-task')}"]`).waitFor();
 assert(!(await page.locator('.topbar .overdue-chip').count()),'no chip without overdue tasks');
 await page.evaluate(hash=>location.hash=hash,`#/project/${id('project')}`);
 await page.locator(`[data-row="${id('soon')}"]`).waitFor();
 assert(await page.locator('.topbar .overdue-chip').getAttribute('aria-pressed')==='false','filter should reset after leaving the view');
 // 完成一個逾期任務，數字跟著變。
 await page.locator(`[data-row="${id('late-a')}"] .task-check, [data-row="${id('late-a')}"] [data-complete]`).first().click();
 await page.waitForFunction(()=>document.querySelector('.topbar .overdue-chip')?.textContent==='逾期 1');
 await page.waitForFunction(id=>document.querySelector(`[data-view="perspective:${id}"] .overdue-badge`)?.textContent==='1',id('due'));
 await shot('project');
 // 手機：標頭不超出畫面。
 const phone=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:'dark'});
 await phone.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
 const mobile=await phone.newPage();
 await mobile.goto(`${base}/app/`);await mobile.getByLabel('帳號',{exact:true}).fill('owner');await mobile.getByLabel('密碼',{exact:true}).fill(password);await mobile.getByRole('button',{name:'登入',exact:true}).click();await mobile.locator('.topbar').waitFor();
 await mobile.evaluate(hash=>location.hash=hash,`#/views/${id('due')}`);
 await mobile.locator('.list-heading .overdue-chip').waitFor();
 const overflow=await mobile.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
 assert(overflow<=0,`phone overflow ${overflow}px`);
 await shot('phone',mobile);
 await phone.close();
 console.log(`PASS web-overdue-e2e\n${screenshots.join('\n')}`);
}catch(error){await shot('failure').catch(()=>{});console.error(error);console.error(screenshots.join('\n'));process.exitCode=1;}
finally{await browser.close();}
