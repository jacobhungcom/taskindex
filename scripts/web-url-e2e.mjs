import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base=process.env.BASE_URL??'http://127.0.0.1:8787', password=process.env.WEB_PASSWORD;
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-url-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const bundled=await build({entryPoints:['src/core/state.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {replay}=await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1280,height:900}});await context.addInitScript(() => localStorage.setItem('gtd-lang','zh-TW'));const page=await context.newPage();
const screenshots=[];
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const token=()=>page.evaluate(()=>localStorage.getItem('gtd-web-token'));
const state=async()=>{const response=await fetch(`${base}/v1/tx?after=0&limit=500`,{headers:{Authorization:`Bearer ${await token()}`}});assert(response.ok,`pull ${response.status}`);return replay((await response.json()).transactions);};
const wait=async(predicate,message)=>{for(let i=0;i<70;i++){const s=await state();if(predicate(s))return s;await page.waitForTimeout(200);}throw new Error(message);};
const url=(s,id)=>s.entities.task[id]?.fields.url?.value;
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 const name=`${unique} task`;await page.getByLabel('新增任務').click();await page.getByLabel('新增任務').fill(name);await page.getByLabel('新增任務').press('Enter');
 const id=Object.values((await wait(s=>Object.values(s.entities.task).some(x=>x.fields.name?.value===name),'task created')).entities.task).find(x=>x.fields.name?.value===name).id;
 await page.locator('.task-open').filter({hasText:name}).click();const add=page.locator('#add-url');await add.waitFor();assert((await add.textContent()).includes('連結'),'add link label');
 // Another scheme is refused in the page and never reaches the log.
 await add.click();const input=page.locator('#task-url');await input.fill('javascript:alert(1)');await input.press('Tab');
 await page.locator('.url-section .field-error').waitFor();assert(await input.getAttribute('aria-invalid')==='true','invalid URL not marked');await page.waitForTimeout(600);assert(url(await state(),id)===undefined,'invalid URL was written');await shot('invalid');
 await input.fill('example.com/move');await input.press('Tab');await wait(s=>url(s,id)==='https://example.com/move','normalized URL');
 const open=page.locator('#open-url');await open.waitFor();assert(await open.getAttribute('href')==='https://example.com/move'&&await open.getAttribute('target')==='_blank'&&(await open.getAttribute('rel')).includes('noopener'),'inspector open link');
 const rowLink=page.locator(`[data-row="${id}"] a.task-url`);await rowLink.waitFor();assert(await rowLink.getAttribute('href')==='https://example.com/move','row link href');assert((await rowLink.textContent()).includes('example.com'),'row shows host');
 assert(await page.locator(`[data-row="${id}"] .task-open a`).count()===0,'link nested inside the open button');await shot('desktop');
 await setViewport(page,{width:390,height:844});await shot('mobile-inspector');await page.locator('#close-detail').click();await page.locator('.task-inspector').waitFor({state:'detached'});const box=await rowLink.boundingBox();assert(box&&box.width>=36&&box.height>=44&&box.x+box.width<=390,`mobile row link size ${JSON.stringify(box)}`);await shot('mobile');await setViewport(page,{width:1280,height:900});
 // The task is still selected, so a second click on its title would start inline renaming; use the row's open button.
 await page.locator(`[data-row-edit="${id}"]`).click();// App links are kept as typed and shown as typed.
 const app='things:///show?id=lW2FYS4u9lb';await page.locator('#task-url').fill(app);await page.locator('#task-url').press('Tab');await wait(s=>url(s,id)===app,'app link saved');assert(await page.locator(`[data-row="${id}"] a.task-url`).getAttribute('href')===app,'app link href');
 await page.locator('#task-url').fill('');await page.locator('#task-url').press('Tab');await wait(s=>url(s,id)===null,'URL cleared');await page.locator('#add-url').waitFor();
 console.log(`PASS web-url-e2e\nSCREENSHOTS\n${screenshots.join('\n')}`);
}catch(error){const path=join(tmpdir(),`${unique}-failure.png`);await page.screenshot({path,fullPage:true}).catch(()=>{});console.error('FAILURE SCREENSHOT',path);throw error;}finally{await browser.close();}
