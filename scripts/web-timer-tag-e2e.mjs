import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Timer tags: the web sets the Stepwise link and offers no start button for the tag;
// a Stepwise link typed on a task or in its note reads "開始計時" and carries project:task.
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Timer tag e2e requires a local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`timer-tag-${Date.now().toString(36)}-${crypto.randomUUID().slice(0,4)}`,id=name=>`${unique}-${name}`;
const link='stepwise://start?id=0EC76524-9F83-426F-9C00-5978E531CDCA';
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1280,height:800},colorScheme:'light',reducedMotion:'reduce'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
context.setDefaultTimeout(8000);
const page=await context.newPage(),screenshots=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path});screenshots.push(path);};
const editor=page.locator('.entity-inspector'),field=page.locator('#tag-timer-url');
// Leaving the previous control redraws right after focus moves, so focus first and type like a person does.
const type=async text=>{await field.click();await page.waitForTimeout(100);await page.keyboard.press('ControlOrMeta+A');await page.keyboard.insertText(text);await page.keyboard.press('Tab');};
const stable=()=>page.waitForFunction(()=>JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);
const go=async(hash,info=false)=>{await page.evaluate(h=>location.hash=h,hash);await page.locator('.topbar').waitFor();if(info){if(await page.locator('#entity-info').getAttribute('aria-pressed')!=='true')await page.locator('#entity-info').click();await editor.waitFor();}};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token')),headers={Authorization:`Bearer ${token}`,'Content-Type':'application/json'};
 const create=(entity,name,fields={})=>({op:'create',entity,id:id(name),fields:{name:`${unique} ${name}`,...fields}}),inProject={location:{kind:'project',id:id('P')}};
 const ops=[create('project','P'),create('tag','開發',{status:'active'}),create('tag','子',{status:'active',parentId:id('開發')}),
  create('task','tagged',{...inProject,url:'https://example.com/issue/12'}),{op:'tagAdd',taskId:id('tagged'),tagId:id('開發')},create('task','linked',{...inProject,url:link,note:`看 ${link}&note=mine 與 https://example.com/log`})];
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers,body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.timer-tag`,payload:{v:1,ops}}]})});
 assert(response.ok,`fixture ${response.status}: ${await response.text()}`);
 await page.reload();await page.locator('.topbar').waitFor();
 // Set the kind, then the link.
 await go(`#/tag/${id('開發')}`,true);assert(await field.count()===0,'general tag shows the timer field');
 await editor.locator('#tag-kind-select').selectOption({label:'計時'});await field.waitFor();
 await page.locator(`.tag-symbol[data-tag-id="${id('開發')}"][data-tag-icon="timer"]`).first().waitFor();
 await type('example.com');await page.locator('#tag-timer-error').waitFor();assert(await field.inputValue()==='example.com','typed text lost');
 await type(` ${link} `);await page.locator('#tag-timer-error').waitFor({state:'detached'});await page.waitForFunction(v=>document.querySelector('#tag-timer-url')?.value===v,link);await stable();
 await shot('tag');
 const log=async()=>(await fetch(`${base}/v1/tx?after=0&limit=500`,{headers}).then(r=>r.json())).transactions.flatMap(tx=>tx.payload.ops).filter(op=>op.id===id('開發')&&op.field==='timerUrl');
 let saved=await log();assert(saved.length===1&&saved[0].value===link,`timerUrl writes ${JSON.stringify(saved)}`);
 await page.reload();await go(`#/tag/${id('開發')}`,true);await field.waitFor();assert(await field.inputValue()===link,'link not kept after reload');
 await go(`#/tag/${id('子')}`,true);await field.waitFor();await editor.getByText('沿用上層標籤的連結',{exact:false}).waitFor();
 // Rows: the web link stays, no start button comes from the tag; a Stepwise link reads 開始計時 with project:task.
 await go(`#/project/${id('P')}`);
 const row=name=>page.locator(`[data-row="${id(name)}"]`);await row('tagged').waitFor();
 assert(await row('tagged').locator('.timer-link').count()===0,'the computer offers a start button');await row('tagged').locator('.task-url',{hasText:'example.com'}).waitFor();
 const start=row('linked').locator('.timer-link');assert((await start.innerText()).trim()==='開始計時','row label');
 const want=`${link}&note=${encodeURIComponent(`${unique} P:${unique} linked`)}`;assert(await start.getAttribute('href')===want,`href ${await start.getAttribute('href')}`);
 await row('linked').locator('[data-row-edit]').click();await page.locator('#open-url').waitFor();assert(await page.locator('#open-url').getAttribute('href')===want,'detail href');
 await page.locator('.url-row label').filter({hasText:/^連結$/}).waitFor();
 const notes=page.locator('.note-links a');assert(await notes.count()===2,'note links');assert(await notes.nth(0).getAttribute('href')===`${link}&note=mine`,'typed note replaced');
 await shot('project');
 await page.emulateMedia({colorScheme:'dark'});await go(`#/tag/${id('開發')}`,true);await shot('tag-dark');
 await setViewport(page,{width:390,height:844});await page.waitForTimeout(200);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile page overflows');await shot('tag-mobile');
 assert(!errors.length,`page errors ${errors.join('; ')}`);
 console.log(`PASS web-timer-tag-e2e: kind, icon, link validation, one write, reload, inheritance, no start button for tags, project:task on links, note links, dark/mobile\nSCREENSHOTS\n${screenshots.join('\n')}`);
}catch(error){const path=join(tmpdir(),`${unique}-failure.png`);await page.screenshot({path,fullPage:true}).catch(()=>{});console.error('FAILURE SCREENSHOT',path);throw error;}finally{await browser.close();}
