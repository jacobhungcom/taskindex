import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Folder e2e requires a local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-folder-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=name=>`${unique}-${name}`;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:'light'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),screenshots=[];
const row=name=>page.locator(`[data-row="${id(name)}"]`);
const group=name=>page.locator(`[data-folder-group="${id(name)}"]`);
const folder=async()=>{await page.evaluate(hash=>location.hash=hash,`#/folder/${id('root')}`);await group('first').waitFor();};
const choose=async name=>{await page.locator('#view-options-toggle').click();await page.getByRole('radio',{name,exact:true}).click();};
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,name,fields={})=>({op:'create',entity,id:id(name),fields:{name:`${unique} ${name}`,...fields}});
 const project=(name,folder,rank,status='active')=>create('project',name,{folderId:id(folder),kind:'parallel',rank,status});
 const task=(name,project,rank,fields={})=>create('task',name,{location:{kind:'project',id:id(project)},rank,...fields});
 const ops=[create('folder','root'),create('folder','later',{parentId:id('root'),rank:'Z'}),create('folder','earlier',{parentId:id('root'),rank:'A'}),
 create('folder','deep',{parentId:id('earlier'),rank:'A'}),
 project('second','root','Z'),project('first','root','A'),project('held','earlier','A','onHold'),project('deep-project','deep','A'),project('last','later','A'),
 project('closed','root','B','completed'),project('dropped','root','C','dropped'),project('empty','root','Y'),
 task('parent','first','A'),task('child','first','A',{location:{kind:'task',id:id('parent')}}),task('future','first','B',{deferAt:'2099-12-31T23:59'}),
 task('done','first','C',{status:'completed'}),task('other','second','A'),task('held-task','held','A'),task('deep-task','deep-project','A'),task('last-task','last','A'),
 task('closed-task','closed','A'),task('dropped-task','dropped','A')];
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.folder`,payload:{v:1,ops}}]})});
 assert(response.ok,`fixture ${response.status}: ${await response.text()}`);
 await page.reload();await page.locator('.topbar').waitFor();await folder();await row('child').waitFor();
 assert(JSON.stringify(await page.locator('[data-folder-group]').evaluateAll(els=>els.map(el=>el.dataset.folderGroup)))===JSON.stringify(['deep-project','held','first','empty','last','second'].map(id)),'folder/project rank order mismatch');
 assert(await group('held').locator('xpath=ancestor::section[@data-folder-section]').count()===1,'child folder hierarchy missing');
 assert(await group('deep-project').locator('xpath=ancestor::section[@data-folder-section]').count()===2,'deep folder hierarchy missing');
 assert((await group('held').locator('h2 .entity-status').innerText())==='暫停','held project status missing');
 assert(await group('empty').getByText('沒有任務',{exact:true}).count()===1,'empty project missing');
 assert(await row('child').evaluate(el=>el.style.getPropertyValue('--task-depth'))==='1','child indentation missing');
 assert(await page.locator('.list-heading .item-count').innerText()==='可行 4 · 剩餘 6','heading must count available and remaining leaves (future/held excluded from available)');
 assert(await page.locator('#new-task-form').count()===1&&await page.locator('#scope-destination').count()===1&&await page.locator('.project-new-task').count()===0,'folder uses one add row with a project picker, like perspectives');
 assert(await page.locator('.foldall.inlist > span').count()===0,'no Projects label above the outline');
 for(const name of ['closed','dropped'])assert(await group(name).count()===0,'closed project shown');
 await row('parent').locator('[data-task-fold]').click();await row('child').waitFor({state:'detached'});
 await row('parent').locator('[data-task-fold]').click();await row('child').waitFor();
 await choose('可行');await row('future').waitFor({state:'detached'});await row('held-task').waitFor({state:'detached'});
 assert(await group('held').getByText('沒有任務',{exact:true}).count()===1,'filtered empty group missing');
 await choose('第一個可行');await row('child').waitFor();
 await choose('全部');await row('done').waitFor();
 await page.reload();await row('done').waitFor();
 assert(await page.evaluate(()=>JSON.parse(localStorage.getItem('gtd-view-options')).folder)==='everything','folder option not persisted');
 await page.keyboard.press('v');await page.getByRole('group',{name:'顯示範圍',exact:true}).waitFor();await page.keyboard.press('Escape');
 await row('other').locator('[data-row-flag]').click();assert(await row('other').locator('[data-row-flag]').getAttribute('aria-pressed')==='true','flag failed');
 await row('other').locator('[data-complete]').click();await page.waitForFunction(taskId=>document.querySelector(`[data-row="${taskId}"] .task-check`)?.classList.contains('done'),id('other'));
 assert(await group('first').locator(`h2 .kind-mark + .focus-group + [data-sidebar-info="project:${id('first')}"]`).count()===1&&await group('first').locator('[data-folder-project]').count()===0,'project heading uses the same kind + focus + info buttons as perspectives');
 await folder();await choose('剩餘');await shot('desktop');
 await switchLanguage();await group('empty').getByText('No tasks',{exact:true}).waitFor();assert(await group('held').locator('h2 .entity-status').innerText()==='On Hold','English status missing');
 await switchLanguage();
 await setViewport(page,{width:390,height:844});await page.waitForTimeout(250);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile page overflows');
 assert(await group('deep-project').locator('h2').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;}),'mobile group heading overflows');
 await shot('mobile');
 console.log(`PASS web-folder-e2e: recursive rank order, paths, status, empty groups, tree, filters, persistence, actions, navigation, translations, mobile\nSCREENSHOTS\n${screenshots.join('\n')}`);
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
