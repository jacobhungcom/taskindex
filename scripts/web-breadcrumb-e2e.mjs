import './local-only.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Breadcrumb e2e requires localhost');
if(!password)throw new Error('Set WEB_PASSWORD');
const unique=`crumb-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=name=>`${unique}-${name}`;
const assert=(value,message)=>{if(!value)throw new Error(message);};
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce',colorScheme:'light'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),shots=[],errors=[];page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
const goto=async hash=>{await page.evaluate(next=>location.hash=next,hash);await page.waitForFunction(next=>location.hash===next,hash);};
const crumb=()=>page.locator('nav.breadcrumb');
const shot=async name=>{await page.locator('nav.breadcrumb').waitFor();const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});shots.push(path);};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,name,fields={})=>({op:'create',entity,id:id(name),fields:{name:`${unique} ${name}`,...fields}});
 const append=async ops=>{const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.crumb`,payload:{v:1,ops}}]})});assert(response.ok,`fixture ${response.status}`);};
 await append([
  create('folder','top'),
  create('folder','sub',{parentId:id('top')}),
  create('folder','other-folder'),
  create('project','proj',{folderId:id('sub'),status:'active',kind:'parallel'}),
  create('project','other',{status:'active',kind:'parallel'}),
  create('task','parent',{location:{kind:'project',id:id('proj')}}),
  create('task','child',{location:{kind:'task',id:id('parent')}}),
  create('tag','parent-tag',{status:'active'}),
  create('tag','child-tag',{status:'active',parentId:id('parent-tag')}),
  create('tag','other-tag',{status:'active'}),
  create('perspective','folder-view',{icon:'folder',color:'#2563EB',rules:{match:'all',conditions:[{type:'folder',id:id('sub')}]}}),
  create('perspective','tag-view',{icon:'tag',color:'#A855F7',rules:{match:'all',conditions:[{type:'tag',id:id('parent-tag')}]}}),
 ]);
 await page.reload();await page.locator('.topbar').waitFor();
 await goto(`#/project/${id('proj')}`);
 const labels=[`${unique} top`,`${unique} sub`,`${unique} proj`];
 await page.waitForFunction(expected=>expected.every(name=>document.querySelector('nav.breadcrumb')?.textContent?.includes(name)),labels);
 const text=await crumb().innerText();
 assert(text.includes('›'),'breadcrumb separator');
 assert(await page.locator(`nav.breadcrumb [data-view="folder:${id('top')}"]`).count()===1,'top folder link');
 assert(await page.locator(`nav.breadcrumb [data-view="folder:${id('sub')}"]`).count()===1,'sub folder link');
 assert(await page.locator(`nav.breadcrumb [data-view="project:${id('proj')}"]`).count()===0,'current project should not be a link');
 assert(await crumb().locator('[aria-current="location"]').innerText()===`${unique} proj`,'current project label');
 await shot('breadcrumb');
 await page.locator(`nav.breadcrumb [data-view="folder:${id('sub')}"]`).click();
 await page.waitForFunction(hash=>location.hash===hash,`#/folder/${id('sub')}`);
 await goto(`#/project/${id('proj')}`);
 await page.locator(`nav.breadcrumb [data-view="folder:${id('top')}"]`).click();
 await page.waitForFunction(hash=>location.hash===hash,`#/folder/${id('top')}`);
 await goto(`#/project/${id('proj')}/task/${id('child')}`);
 await page.locator('#detail-name').waitFor();
 const taskCrumb=await crumb().innerText();
 for(const name of [...labels,`${unique} parent`])assert(taskCrumb.includes(name),`task breadcrumb missing ${name}`);
 assert(!taskCrumb.includes(`${unique} child`),'selected task name is not part of the breadcrumb');
 await goto(`#/views/${id('folder-view')}`);
 await page.locator(`[data-view="folder:${id('sub')}"]`).waitFor();
 await page.locator(`[data-view="project:${id('proj')}"]`).waitFor();
 assert(await page.locator(`[data-view="folder:${id('top')}"]`).count()===0,'scoped sidebar shows the top folder');
 assert(await page.locator(`[data-view="project:${id('other')}"]`).count()===0,'scoped sidebar shows the other project');
 assert(await page.locator(`[data-view="folder:${id('other-folder')}"]`).count()===0,'scoped sidebar shows the other folder');
 assert(await page.locator('#open-settings').count()===1,'settings entry stays');
 await shot('perspective-sidebar');
 await page.locator('[data-library="projects"]').click();
 await page.locator(`[data-view="project:${id('other')}"]`).waitFor();
 await page.locator(`[data-view="folder:${id('top')}"]`).waitFor();
 await goto(`#/views/${id('tag-view')}`);
 await page.locator(`[data-view="tag:${id('parent-tag')}"]`).waitFor();
 await page.locator(`[data-view="tag:${id('child-tag')}"]`).waitFor();
 assert(await page.locator(`[data-view="tag:${id('other-tag')}"]`).count()===0,'scoped tag sidebar shows the other tag');
 await page.locator('[data-library="tags"]').click();
 await page.locator(`[data-view="tag:${id('other-tag')}"]`).waitFor();
 assert(!errors.length,errors.join('; '));
 console.log(`PASS web-breadcrumb-e2e: project breadcrumb, task location, folder scope, tag scope\nSCREENSHOTS\n${shots.join('\n')}`);
}catch(error){const path=join(tmpdir(),`${unique}-failure.png`);await page.screenshot({path,fullPage:true}).catch(()=>{});console.error('FAILURE SCREENSHOT',path);throw error;}finally{await browser.close();}
