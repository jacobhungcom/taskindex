import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { revealLibrary, revealView, revealTarget } from './sidebar-test-helpers.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('View options e2e requires a local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-view-options-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const id=name=>`${unique}-${name}`;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1280,height:900},colorScheme:'light'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),screenshots=[];
const row=name=>page.locator(`[data-row="${id(name)}"]`);
const visible=async(name,yes=true)=>row(name).waitFor({state:yes?'visible':'detached'});
const nav=async view=>{if(['completed','deleted','conflicts'].includes(view)){await page.locator('#open-settings').click();await page.locator(`.settings-page [data-view="${view}"]`).click();await page.waitForFunction(view=>location.hash===`#/${view}`,view);return;}await revealView(page,view);await page.locator(`[data-view="${view}"]`).click();await page.waitForFunction(expected=>location.hash===expected,`#/${view.replace(':','/')}`);};
const panel=()=>page.getByRole('group',{name:'顯示範圍',exact:true});
const open=async()=>{if(!await panel().count())await page.getByRole('button',{name:'顯示範圍',exact:true}).click();await panel().waitFor();};
const choose=async name=>{await open();await panel().getByRole('radio',{name,exact:true}).click();await panel().waitFor({state:'detached'});};
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 // Login can show an empty projection before the initial sync finishes.
 await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true');
 const initialFlagged=Number(await page.locator('.rail-item[data-view="flagged"] small').count()?await page.locator('.rail-item[data-view="flagged"] small').innerText():0);
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,name,fields={})=>({op:'create',entity,id:id(name),fields:{name:`${unique} ${name}`,...fields}});
 const task=(name,project,rank,fields={})=>create('task',name,{location:project?{kind:'project',id:id(project)}:{kind:'inbox'},rank,flagged:true,...fields});
 const ops=[create('project','sequential',{kind:'sequential',status:'active'}),create('project','parallel',{kind:'parallel',status:'active'}),create('project','single',{kind:'singleActions',status:'active'}),create('folder','folder'),create('tag','tag'),
  task('seq1','sequential','A'),task('seq2','sequential','B'),task('seq3','sequential','C'),
  task('future','parallel','A',{deferAt:'2099-12-31T23:59'}),task('group','parallel','B'),task('parallel2','parallel','C'),
  task('leaf',null,'A',{location:{kind:'task',id:id('group')}}),
  task('completed','parallel','D',{status:'completed'}),task('completed-child',null,'A',{location:{kind:'task',id:id('completed')}}),
  task('dropped','parallel','E',{status:'dropped'}),task('dropped-child',null,'A',{location:{kind:'task',id:id('dropped')}}),
  task('deleted','parallel','F'),{op:'delete',entity:'task',id:id('deleted')},
  task('single1','single','A'),task('single2','single','B'),task('inbox',null,'A'),task('inbox-future',null,'B',{deferAt:'2099-12-31T23:59'})];
 for(const name of ['seq1','seq2','seq3','future','leaf','parallel2','completed','dropped'])ops.push({op:'tagAdd',taskId:id(name),tagId:id('tag')});
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.view-options`,payload:{v:1,ops}}]})});
 assert(response.ok,`fixture ${response.status}: ${await response.text()}`);
 await page.reload();await page.locator(`[data-view="project:${id('sequential')}"]`).waitFor();
 await nav(`project:${id('sequential')}`);
 for(const name of ['seq1','seq2','seq3'])await visible(name);
 for(const name of ['seq2','seq3'])assert(await row(name).evaluate(el=>el.classList.contains('is-unavailable')),`${name} should be blocked`);
 assert(!await row('seq1').evaluate(el=>el.classList.contains('is-unavailable')),'seq1 should be available');
 await choose('可行');await visible('seq1');await visible('seq2',false);await visible('seq3',false);
 await choose('第一個可行');await visible('seq1');assert(await page.locator('.task-list [data-row]').count()===1,'sequential first available should show one task');
 // Project options have global scope across projects. The leaf retains its group ancestor.
 await nav(`project:${id('parallel')}`);await visible('group');await visible('leaf');await visible('future',false);await visible('parallel2',false);
 await choose('剩餘');await visible('future');assert(await row('future').evaluate(el=>el.classList.contains('is-unavailable')),'future should be unavailable');
 await visible('completed',false);await visible('dropped',false);await visible('completed-child',false);await visible('dropped-child',false);
 await choose('可行');await visible('future',false);await visible('parallel2');await visible('group');await visible('leaf');
 await choose('全部');for(const name of ['completed','dropped','completed-child','dropped-child'])await visible(name);
 assert(await row('completed').locator('.task-check.done').count()===1,'completed status should display a check without relying on completedAt');
 assert(await row('dropped').evaluate(el=>el.classList.contains('is-dropped')),'dropped class missing');await visible('deleted',false);
 await page.reload();await visible('completed');await open();assert(await panel().getByRole('radio',{name:'全部',exact:true}).isChecked(),'option did not survive reload');
 await page.keyboard.press('Escape');await panel().waitFor({state:'detached'});
 await page.keyboard.press('v');await panel().waitFor();await page.keyboard.press('v');await panel().waitFor({state:'detached'});
 await page.keyboard.press('v');await panel().waitFor();await shot('desktop-1280-panel');await page.keyboard.press('Escape');
 await nav(`project:${id('single')}`);await choose('第一個可行');await visible('single1');await visible('single2');
 await nav(`tag:${id('tag')}`);await open();assert(await panel().getByRole('radio',{name:'剩餘',exact:true}).isChecked(),'tag option should have its own default');await page.keyboard.press('Escape');
 await choose('可行');await visible('seq1');await visible('leaf');await visible('seq2',false);await visible('future',false);await visible('completed',false);
 await choose('第一個可行');await visible('leaf');await visible('parallel2',false);assert(await row('group').count()===0,'flat tag view should not add an untagged ancestor');
 await choose('全部');await visible('completed');await visible('dropped');
 await nav('flagged');await open();assert(await panel().getByRole('radio',{name:'剩餘',exact:true}).isChecked(),'flagged option should have its own default');await page.keyboard.press('Escape');
 const badge=()=>page.locator('.rail-item[data-view="flagged"] small');
 assert(Number(await badge().innerText())===initialFlagged+13,'flagged remaining badge excludes completed, dropped and deleted');
 await choose('可行');await visible('seq1');await visible('seq2',false);await visible('future',false);
 assert(Number(await badge().innerText())===await page.locator('.task-row').count(),'flagged available badge follows filter');
 await choose('第一個可行');await visible('seq1');await visible('leaf');await visible('parallel2',false);
 assert(Number(await badge().innerText())===await page.locator('.task-row').count(),'flagged first available badge follows filter');
 await choose('全部');await visible('completed');await visible('dropped');
 assert(Number(await badge().innerText())===initialFlagged+13,'flagged everything badge counts remaining only');
 await nav('inbox');await open();assert(await panel().getByRole('radio').count()===3,'inbox should have exactly three options');assert(await panel().getByRole('radio',{name:'第一個可行',exact:true}).count()===0,'inbox includes First Available');await page.keyboard.press('Escape');
 await choose('可行');await visible('inbox');await visible('inbox-future',false);
 await page.getByRole('searchbox',{name:'搜尋任務',exact:true}).fill('v');assert(await panel().count()===0,'typing v should not open the panel');await page.getByRole('searchbox',{name:'搜尋任務',exact:true}).fill('');await page.getByRole('searchbox',{name:'搜尋任務',exact:true}).blur();
 for(const view of ['calendar','completed','deleted','conflicts']){await nav(view);assert(await page.locator('#view-options-toggle').count()===0,`${view} exposes view options`);await page.keyboard.press('v');assert(await panel().count()===0,`${view} responds to v`);}
 await nav(`project:${id('parallel')}`);await choose('剩餘');await switchLanguage();await page.getByRole('button',{name:'Show',exact:true}).click();for(const name of ['First Available','Available','Remaining','Everything'])await page.getByRole('radio',{name,exact:true}).waitFor();await page.keyboard.press('Escape');await switchLanguage();
 await setViewport(page,{width:390,height:844});await page.waitForTimeout(250);await open();
 assert(await panel().evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth;}),'mobile panel overflows viewport');await shot('mobile-390-panel');
 console.log(`PASS web-view-options-e2e: filters, dimming, ancestors, all statuses, per-view persistence, keyboard, translations, mobile\nSCREENSHOTS\n${screenshots.join('\n')}`);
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
