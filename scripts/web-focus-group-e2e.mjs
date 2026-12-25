import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Focus from group headings: a View grouped by project and a folder page show "Focus" before ⓘ on each project,
// and on folder sections; clicking it opens that project or folder already focused.
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Focus group e2e requires local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`fgroup-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=n=>`${unique}-${n}`,name=n=>`${unique} ${n}`,assert=(ok,msg)=>{if(!ok)throw new Error(msg);};
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:'light'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),errors=[],screenshots=[];page.on('pageerror',e=>errors.push(e.message));
const navigate=async hash=>{await page.evaluate(h=>location.hash=h,hash);await page.waitForFunction(h=>location.hash===h,hash);};
const shot=async n=>{const path=join(tmpdir(),`${unique}-${n}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
const focusOf=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('gtd-focus')||'null'));
const order=sel=>page.locator(sel).evaluate(h2=>[...h2.children].map(el=>el.classList.contains('focus-group')?'focus':el.classList.contains('info-button')?'info':el.className.split(' ')[0]));
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,n,fields={})=>({op:'create',entity,id:id(n),fields:{name:name(n),...fields}});
 const ops=[create('folder','root'),create('folder','sub',{parentId:id('root')}),create('project','p',{folderId:id('sub'),kind:'parallel'}),create('project','q',{folderId:id('root'),kind:'parallel'}),
  create('task','a',{location:{kind:'project',id:id('p')},rank:'A'}),create('task','b',{location:{kind:'project',id:id('q')},rank:'A'}),
  create('perspective','view',{rank:'Z',rules:{match:'all',conditions:[{type:'text',value:unique},{type:'availability',value:'remaining'}]},display:{group:'project',layout:'outline'}})];
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.fgroup`,payload:{v:1,ops}}]})});
 assert(response.ok,`seed failed ${response.status}`);
 await page.evaluate(()=>{localStorage.removeItem('gtd-focus');});

 await navigate(`#/views/${id('view')}`);
 const projectHeading=`[data-perspective-group="${id('p')}"] > h2`;
 await page.locator(`${projectHeading} [data-focus-target="project:${id('p')}"]`).waitFor();
 const seq=await order(projectHeading),fi=seq.indexOf('focus'),ii=seq.indexOf('info');
 assert(fi>=0&&ii===fi+1,`[view-order] focus should sit right before ⓘ: ${seq.join(',')}`);
 assert((await page.locator(`${projectHeading} .focus-group`).innerText()).includes('專注'),'[view-label] button text');
 assert(await page.locator(`[data-folder-section="${id('sub')}"] > .folder-group-heading [data-focus-target="folder:${id('sub')}"]`).count()===1,'[view-folder] folder section lacks focus button');
 await shot('view');
 await page.locator(`${projectHeading} .focus-group`).click();
 await page.waitForFunction(p=>location.hash.includes(`/project/${p}`),id('p'));
 let f=await focusOf();assert(f?.kind==='project'&&f.id===id('p'),`[view-click] focus not set: ${JSON.stringify(f)}`);
 await page.locator('#focus-exit').waitFor();
 assert(await page.locator('#focus-start').count()===0,'[view-click] header still offers Focus while focused');
 await shot('focused-project');
 console.log('PASS [view] project heading focus');

 await page.locator('#focus-exit').click();await page.waitForFunction(()=>!localStorage.getItem('gtd-focus'));
 await navigate(`#/views/${id('view')}`);
 await page.locator(`[data-folder-section="${id('sub')}"] [data-focus-target="folder:${id('sub')}"]`).click();
 await page.waitForFunction(p=>location.hash.includes(`/folder/${p}`),id('sub'));
 f=await focusOf();assert(f?.kind==='folder'&&f.id===id('sub'),`[view-folder-click] ${JSON.stringify(f)}`);
 console.log('PASS [view] folder heading focus');

 await page.locator('#focus-exit').click();await page.waitForFunction(()=>!localStorage.getItem('gtd-focus'));
 await navigate(`#/folder/${id('root')}`);
 const folderProject=`[data-folder-group="${id('q')}"] > h2`;
 await page.locator(`${folderProject} [data-focus-target="project:${id('q')}"]`).waitFor();
 const seq2=await order(folderProject);assert(seq2.indexOf('info')===seq2.indexOf('focus')+1,`[folder-order] ${seq2.join(',')}`);
 await page.locator(`${folderProject} .focus-group`).click();
 await page.waitForFunction(p=>location.hash.includes(`/project/${p}`),id('q'));
 f=await focusOf();assert(f?.kind==='project'&&f.id===id('q'),`[folder-click] ${JSON.stringify(f)}`);
 console.log('PASS [folder] project heading focus');

 await setViewport(page,{width:390,height:844});await page.locator('#focus-exit').click().catch(()=>{});
 await page.evaluate(()=>localStorage.removeItem('gtd-focus'));
 await navigate(`#/views/${id('view')}`);
 const box=await page.locator(`${projectHeading} .focus-group`).boundingBox();
 assert(box&&box.x+box.width<=390,`[mobile] focus button off screen: ${JSON.stringify(box)}`);
 await shot('mobile');
 console.log('PASS [mobile] focus button visible');
 assert(!errors.length,`page errors: ${errors.join(' | ')}`);
 console.log('PASS web-focus-group-e2e');console.log(screenshots.join('\n'));
}finally{await browser.close();}
