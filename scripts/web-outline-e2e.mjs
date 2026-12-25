import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base=process.env.BASE_URL??'http://127.0.0.1:8787';
if(!['localhost','127.0.0.1'].includes(new URL(base).hostname))throw new Error('Outline e2e requires a local server');
const password=process.env.WEB_PASSWORD;
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`outline-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:960},locale:'zh-TW',reducedMotion:'reduce'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),screenshots=[];
const assert=(value,message)=>{if(!value)throw new Error(message);};
// A row can appear before the initial pull and WebSocket catch-up redraw finish.
const stable=async()=>{
 await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
};
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
try{
 await page.goto(`${base}/app/`);
 await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);
 await page.getByRole('button',{name:'登入',exact:true}).click();
 await page.locator('.topbar').waitFor();
 await page.locator('.quick-trigger').click();
 await page.locator('#new-task').fill(`${unique} 整理下一輪產品驗收項目與操作說明`);
 await page.locator('#new-task').press('Enter');
 const row=page.locator('.task-row').filter({hasText:unique});
 await row.waitFor();
 const id=await row.getAttribute('data-row');
 assert(await row.locator('.task-location').count()===0,'Inbox repeats redundant location');
 await row.locator('[data-row-flag]').focus();
 await page.keyboard.press('Enter');
 await page.waitForFunction(id=>document.querySelector(`[data-row-flag="${id}"]`)?.getAttribute('aria-pressed')==='true',id);
 await row.locator('[data-row-edit]').click();
 await page.waitForFunction(()=>document.activeElement?.id==='detail-name');
 assert(await page.locator('#flagged').isChecked(),'List flag must match inspector');
 await page.locator('#detail-name').fill(`${unique} 確認本機驗收結果`);
 await page.locator('#detail-name').blur();
 await row.getByText(`${unique} 確認本機驗收結果`,{exact:true}).waitFor();
 await page.locator('#add-date-dueAt').click();
 await page.locator('#edit-dueAt').fill('2020-01-02T09:00');
 await page.locator('#edit-dueAt').blur();
 await row.locator('.date-chip.overdue').waitFor();
 assert(await page.locator('#edit-dueAt').getAttribute('aria-describedby')==='hint-dueAt','Date needs purpose description');
 assert(await page.locator('#hint-dueAt').textContent()==='最晚必須完成的時間。','Chinese date purpose');
 await page.locator('#edit-dueAt').fill('2028-01-31T09:30');
 await page.locator('#edit-dueAt').blur();
 await page.locator('#edit-dueAt').focus();await page.locator('#date-dueAt-month').click();
 await page.waitForFunction(()=>document.querySelector('#edit-dueAt')?.value.replace(' ','T')==='2028-02-29T09:30');
 await page.locator('#edit-dueAt').focus();await page.locator('#date-dueAt-week').click();
 await page.waitForFunction(()=>document.querySelector('#edit-dueAt')?.value.replace(' ','T')==='2028-03-07T09:30');
 await page.locator('#add-date-deferAt').click();await page.locator('#date-deferAt-today').click();
 await page.waitForFunction(()=>document.querySelector('#edit-deferAt')?.value.replace(' ','T').endsWith('T08:00'));
 await page.locator('#edit-deferAt').focus();await page.locator('#date-deferAt-clear').click();
 await page.waitForFunction(()=>document.querySelector('#edit-deferAt')?.value==='');
 await page.locator('#edit-deferAt').blur();await stable();await page.locator('#add-date-deferAt').waitFor({state:'visible'});
 const datePreview=join(tmpdir(),`${unique}-dates-panel.png`);
 await page.waitForFunction(()=>localStorage.getItem('gtd-web-pending')==='[]'&&document.body.dataset.syncing!=='true');
 const dateBox=await page.locator('.detail-section').filter({has:page.locator('.date-field')}).boundingBox();
 assert(dateBox,'Date panel is missing');await page.screenshot({path:datePreview,clip:dateBox});screenshots.push(datePreview);
 await shot('desktop');
 await page.locator('#flagged').uncheck();
 await page.waitForFunction(id=>document.querySelector(`[data-row-flag="${id}"]`)?.getAttribute('aria-pressed')==='false',id);
 await page.waitForFunction(()=>!localStorage.getItem('gtd-web-pending')||localStorage.getItem('gtd-web-pending')==='[]');
 await page.reload();await stable();await row.waitFor();
 assert(await row.locator('[data-row-flag]').getAttribute('aria-pressed')==='false','Flag change did not persist');
 await row.locator('[data-row-flag]').focus();
 await stable();
 await page.waitForFunction(id=>document.activeElement?.getAttribute('data-row-flag')===id,id);
 await page.keyboard.press('Space');
 await page.waitForFunction(id=>document.querySelector(`[data-row-flag="${id}"]`)?.getAttribute('aria-pressed')==='true',id);
 await stable();
 await page.waitForFunction(id=>document.activeElement?.getAttribute('data-row-flag')===id,id);
 await page.keyboard.press('Space');
 await page.waitForFunction(id=>document.querySelector(`[data-row-flag="${id}"]`)?.getAttribute('aria-pressed')==='false',id);
 await switchLanguage();
 assert(await page.locator('#hint-dueAt').textContent()==='The deadline for completing this action.','English date purpose');
 await page.emulateMedia({colorScheme:'dark'});await shot('dark');
 await page.locator('#close-detail-alt').click();
 await setViewport(page,{width:390,height:844});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile outline overflows');
 await row.locator('[data-row-edit]').click();
 await page.waitForFunction(()=>document.activeElement?.id==='detail-name');
 await shot('mobile');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile inspector overflows');
 console.log(`PASS web-outline-e2e\nSCREENSHOTS\n${screenshots.join('\n')}`);
}catch(error){await shot('failure').catch(()=>{});console.error(screenshots.join('\n'));throw error;}
finally{await browser.close();}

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
