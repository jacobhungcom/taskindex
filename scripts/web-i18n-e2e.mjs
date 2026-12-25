import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { revealLibrary, revealView, revealTarget } from './sidebar-test-helpers.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-i18n-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage();
const screenshots=[];
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
const scan=async label=>{const result=await page.evaluate(()=>{const button=document.querySelector('#language-switch');const text=document.body.innerText.replace(button?.innerText??'','');const attrs=[...document.querySelectorAll('[aria-label],[placeholder],[title]')].flatMap(el=>['aria-label','placeholder','title'].map(a=>el.getAttribute(a)??''));return {text,attrs,lang:document.documentElement.lang};});const value=[result.text,...result.attrs].join('\n');const found=value.match(/[㐀-鿿＀-￯　-〿]/u);if(found)throw new Error(`${label}: CJK ${JSON.stringify(value.slice(Math.max(0,found.index-70),found.index+100))}`);if(result.lang!=='en')throw new Error(`${label}: lang=${result.lang}`);};
const nav=async id=>{if(['completed','deleted','conflicts'].includes(id)){await page.locator('#open-settings').click();await page.locator(`.settings-page [data-view="${id}"]`).click();await page.waitForFunction(view=>location.hash===`#/${view}`,id);await scan(id);return;}await revealView(page,id);await page.locator(`.sidebar [data-view="${id}"]`).click();await scan(id);};
const create=async(entity,name)=>{await revealLibrary(page,entity==='tag'?'tags':'projects');if(entity==='tag')await page.getByRole('button',{name:'Create Tag'}).click();else{await page.getByRole('button',{name:'New Project'}).click();await page.getByRole('button',{name:entity==='folder'?'Create Folder':'Create Project',exact:true}).click();}await page.getByLabel(entity==='folder'?'Folder Name':entity==='project'?'Project Name':'Tag Name').fill(name);await page.getByLabel(entity==='folder'?'Folder Name':entity==='project'?'Project Name':'Tag Name').press('Enter');await page.getByRole('heading',{name,exact:true}).waitFor();const raw=page.url().split('/');await scan(`${entity} page`);return decodeURIComponent(raw.at(-1));};
try{
 await page.goto(`${base}/app/`);await page.getByRole('heading',{name:'TaskIndex'}).waitFor();await scan('login');await page.getByLabel('Username',{exact:true}).fill('owner');await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Log In',exact:true}).click();await page.locator('.topbar').waitFor();
 // Device names are stored data. Use an English fixture name before scanning the now-visible origin summary.
 await page.evaluate(async()=>{const response=await fetch('/v1/account/devices/update',{method:'POST',headers:{Authorization:`Bearer ${localStorage.getItem('gtd-web-token')}`,'Content-Type':'application/json'},body:JSON.stringify({id:localStorage.getItem('gtd-web-device'),name:'Web i18n test device'})});if(!response.ok)throw new Error(`device fixture: ${response.status}`);});
 await page.reload();await page.locator('.topbar').waitFor();await scan('Inbox');await shot('inbox');
 for(const id of ['calendar','flagged','deleted','completed','conflicts'])await nav(id);
 const folder=await create('folder',`${unique} folder`);await page.getByRole('button',{name:'Folder Info'}).click();await scan('Folder Info');await page.getByRole('button',{name:'Close Info'}).click();
 const project=await create('project',`${unique} project`);await page.getByRole('button',{name:'Project Info'}).click();await scan('Project Info');await page.getByRole('button',{name:'Close Info'}).click();await shot('project');
 const tag=await create('tag',`${unique} tag`);await page.getByRole('button',{name:'Tag Info'}).click();await scan('Tag Info');await page.getByRole('button',{name:'Close Info'}).click();
 await nav(`project:${project}`);await page.getByLabel('New Action').click();await page.getByLabel('New Action').fill(`${unique} action`);await page.getByLabel('New Action').press('Enter');await page.locator('.task-open').filter({hasText:`${unique} action`}).waitFor();await scan('project action');await page.locator('#inspector-toggle').click();await page.locator('.task-open').filter({hasText:`${unique} action`}).click();await page.getByRole('region',{name:'Task Details'}).waitFor();await scan('Action Details');await page.getByLabel('Created At',{exact:true}).filter({hasText:/^\d{4}-\d\d-\d\d \d\d:\d\d$/}).waitFor();await shot('action-details');
 await page.getByRole('region',{name:'Task Details'}).getByRole('button',{name:'Delete',exact:true}).click();if(await page.getByRole('dialog',{name:'Confirm Delete'}).count())throw new Error('single action opened confirmation');await page.getByRole('status').getByRole('button',{name:'Undo'}).click();await page.locator('.task-open').filter({hasText:`${unique} action`}).waitFor();await scan('action Undo');
 await page.getByRole('button',{name:`${unique} project’s actions`}).click().catch(async()=>page.locator(`[data-sidebar-more="project:${project}"]`).click());await scan('sidebar menu');await page.getByRole('menuitem',{name:'Delete Project'}).click();await page.getByRole('dialog',{name:'Confirm Delete'}).waitFor();await scan('delete confirmation');await page.getByRole('dialog',{name:'Confirm Delete'}).getByRole('button',{name:'Cancel'}).click();
 await page.keyboard.press('ControlOrMeta+k');await page.getByRole('dialog',{name:'Quick Open'}).waitFor();await scan('Quick Open');await page.keyboard.press('Escape');await page.keyboard.press('?');await page.getByRole('dialog',{name:'Keyboard Shortcuts'}).waitFor();await scan('Keyboard Shortcuts');await page.keyboard.press('Escape');
 await setViewport(page,{width:390,height:844});await page.getByRole('button',{name:'Open Menu'}).click();await scan('mobile menu');await page.evaluate(()=>location.hash='#/settings');await switchLanguage();if((await page.locator('#language-switch').textContent())?.trim()!=='切換為英文')throw new Error('language button did not switch');if(!await page.getByRole('heading',{name:'設定',exact:true}).count())throw new Error('Chinese switch failed');if(await page.locator('html').getAttribute('lang')!=='zh-TW')throw new Error('Chinese lang failed');await page.reload();await page.locator('.topbar').waitFor();if((await page.locator('#language-switch').textContent())?.trim()!=='切換為英文')throw new Error('language button did not persist');if(!await page.getByRole('heading',{name:'設定',exact:true}).count())throw new Error('Chinese did not persist');
 console.log(`PASS web-i18n-e2e\nSCREENSHOTS\n${screenshots.join('\n')}`);
}catch(error){const path=join(tmpdir(),`${unique}-failure.png`);await page.screenshot({path,fullPage:true}).catch(()=>{});console.error('FAILURE SCREENSHOT',path);throw error;}finally{await browser.close();}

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
