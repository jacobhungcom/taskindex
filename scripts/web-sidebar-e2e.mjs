import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base=process.env.BASE_URL??'http://127.0.0.1:8787';
if(!['localhost','127.0.0.1'].includes(new URL(base).hostname))throw new Error('Sidebar e2e requires localhost');
const password=process.env.WEB_PASSWORD;if(!password)throw new Error('Set WEB_PASSWORD');
const unique=`sidebar-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const ids=Object.fromEntries(['folder','project','project2','task','tag','child','waiting'].map(k=>[k,`${unique}-${k}`]));
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:960},colorScheme:'light',reducedMotion:'reduce'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),shots=[];
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
// render() swaps the whole tree after a pull, so retry until the sidebar box is stable.
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);for(let i=0;;i++){await page.waitForTimeout(150);const box=await page.locator('.sidebar').boundingBox();if(box){await page.screenshot({path,clip:box});break;}if(i>=20)throw new Error(`sidebar not stable for ${name}`);}shots.push(path);};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,key,fields)=>({op:'create',entity,id:ids[key],fields});
 const ops=[create('folder','folder',{name:'個人專案'}),create('project','project',{name:'GTD App',folderId:ids.folder}),create('project','project2',{name:'閱讀與學習',folderId:ids.folder}),create('tag','waiting',{name:'Waiting'}),create('tag','tag',{name:'Locations'}),create('tag','child',{name:'圖書館',parentId:ids.tag}),create('task','task',{name:'確認側欄與圖示',location:{kind:'project',id:ids.project}}),{op:'tagAdd',taskId:ids.task,tagId:ids.child},...['公司','朋友','System','家裡'].map((name,i)=>({op:'create',entity:'tag',id:`${unique}-tag-${i}`,fields:{name}}))];
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.sidebar`,payload:{v:1,ops}}]})});assert(response.ok,`Seed ${response.status}`);
 await page.reload();await page.locator(`[data-view="project:${ids.project}"]`).waitFor();await page.locator(`[data-view="project:${ids.project}"]`).click();await page.locator(`[data-row="${ids.task}"] .task-open`).click();
 await shot('projects-light');const route=page.url();await page.locator('[data-library="tags"]').click();assert(page.url()===route,'Browsing tags must preserve current task route');
 await page.locator(`[data-row="${ids.task}"] .task-open`).click();assert(await page.locator('[data-library="tags"]').getAttribute('aria-pressed')==='true','Selecting a task must not switch away from the tag tree');
 await page.locator(`[data-view="tag:${ids.tag}"]`).waitFor();assert(!await page.locator(`[data-view="project:${ids.project}"]`).isVisible(),'Project tree should be hidden in tag mode');
 await page.locator(`[data-view="tag:${ids.child}"]`).click();assert(page.url().includes(`/tag/${ids.child}`),'Tag navigation');await shot('tags-light');
 await page.locator(`[data-fold="${ids.tag}"]`).click();assert(await page.locator(`[data-view="tag:${ids.child}"]`).count()===0,'Tag group must collapse');await page.reload();await page.locator(`[data-fold="${ids.tag}"]`).waitFor();assert(await page.locator(`[data-fold="${ids.tag}"]`).getAttribute('aria-expanded')==='false','Group collapse must persist');
 await page.locator(`[data-fold="${ids.tag}"]`).click();await page.locator('[data-library="projects"]').focus();await page.keyboard.press('Enter');assert(await page.locator('[data-library="projects"]').getAttribute('aria-pressed')==='true','Keyboard library switch');
 await page.locator('[data-library="tags"]').click();await page.emulateMedia({colorScheme:'dark'});await shot('tags-dark');
 await setViewport(page,{width:390,height:844});await page.locator('#open-menu').click();assert(await page.locator('[data-library="tags"]').isVisible(),'Mobile rail missing');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile sidebar overflow');await shot('tags-mobile');
 console.log(`PASS web-sidebar-e2e: rail, project/tag browsing, route preservation, collapse persistence, keyboard, mobile\nSCREENSHOTS\n${shots.join('\n')}`);
}catch(error){const path=join(tmpdir(),`${unique}-failure.png`);await page.screenshot({path,fullPage:true}).catch(()=>{});console.error('FAILURE SCREENSHOT',path);throw error;}finally{await browser.close();}
