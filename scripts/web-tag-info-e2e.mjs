import './local-only.mjs';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname))throw new Error('Tag info e2e requires a local server');
if(!password)throw new Error('WEB_PASSWORD required');
const unique=`tag-info-${Date.now()}-${crypto.randomUUID().slice(0,4)}`,id=n=>`${unique}-${n}`;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const bundle=await build({entryPoints:['src/core/state.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {replay}=await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const browser=await chromium.launch({headless:true}),files=[];
const context=await browser.newContext({viewport:{width:1440,height:1000},permissions:['geolocation'],geolocation:{latitude:25.0375,longitude:121.5637},reducedMotion:'reduce'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage();// Field editing only: keep the real OpenStreetMap geocoder out (web-place-kind-e2e covers geocoding with stubs).
await context.route('**/v1/geocode**',route=>route.fulfill({status:404,contentType:'application/json',body:'{"error":"Not found"}'}));let token;
const stable=async()=>{await page.waitForFunction(()=>document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);};
const server=async()=>{let after=0,all=[];for(;;){const r=await fetch(`${base}/v1/tx?after=${after}&limit=500`,{headers:{Authorization:`Bearer ${token}`}});assert(r.ok,'server pull');const b=await r.json();all.push(...b.transactions);if(!b.hasMore)return replay(all);after=b.transactions.at(-1).seq;}};
const value=async(key)=>(await server()).entities.tag[id('child')].fields[key]?.value;
const waitValue=async(key,expected)=>{for(let i=0;i<80;i++){if(JSON.stringify(await value(key))===JSON.stringify(expected))return;await page.waitForTimeout(100);}throw new Error(`${key}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(await value(key))}`);};
const shot=async name=>{const inspector=page.locator('.entity-inspector');if(await inspector.count())assert(await inspector.boundingBox(),'inspector must be visible before screenshot');const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});files.push(path);};
const edit=async(selector,text)=>{if(!await page.locator(selector).isVisible()&&await page.locator('.tag-extra').count())await page.locator('.tag-extra>summary').click();await page.locator(selector).fill(text);await page.locator(selector).press('Tab');await stable();};
const task=async()=>{await page.goto(`${base}/app/#/inbox/task/${id('task')}`);await page.locator(`.inspector-tags [data-tag-chip="${id('child')}"]`).waitFor();};
const chip=()=>page.locator(`.inspector-tags [data-tag-chip="${id('child')}"]`);
const menu=()=>page.locator('.tag-context-menu');
const sideInfo=async(entity,name,p=page)=>{if((await p.viewportSize()).width<1024){if(await p.locator('.entity-inspector').count())await p.locator('#close-entity').click();await p.locator('#open-menu').click();}await p.locator(`[data-library="${entity==='tag'?'tags':'projects'}"]`).click();await p.locator(`[data-sidebar-more="${entity}:${id(name)}"]`).click();const choices=p.locator('.sidebar-actions [role="menuitem"]');assert(await choices.first().textContent()==='資訊','info must be first');assert(await choices.count()===(entity==='project'?5:4),'sidebar menu choices');assert(await choices.nth(1).getAttribute('data-open-view')===`${entity}:${id(name)}`,'direct page command must follow Info');assert(await choices.nth(1).textContent()===(entity==='project'?'打開專案頁':entity==='folder'?'打開資料夾':'打開標籤'),'direct page command label');assert(await p.locator('.sidebar-actions [data-copy-link]').count()===1,'sidebar copy link missing');await p.locator(`.sidebar-actions [data-sidebar-info="${entity}:${id(name)}"]`).click();await p.locator('.entity-inspector').waitFor();assert((await p.evaluate(()=>location.hash)).includes(`/${entity}/${id(name)}`),'info must navigate');};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,name,fields={})=>({op:'create',entity,id:id(name),fields:{name:`${unique} ${name}`,...fields}});
 const ops=[create('folder','folder'),create('project','project',{folderId:id('folder')}),create('tag','parent',{kind:'person'}),create('tag','child',{parentId:id('parent')}),create('task','task',{location:{kind:'inbox'}}),{op:'tagAdd',taskId:id('task'),tagId:id('child')}];
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.tag-info`,payload:{v:1,ops}}]})});assert(response.ok,`fixture: ${await response.text()}`);await page.reload();await page.locator('.topbar').waitFor();
 for(const [entity,name] of [['folder','folder'],['project','project'],['tag','child']])await sideInfo(entity,name);
 console.log('PASS sidebar info entry for folder/project/tag');
 await edit('#tag-note','第一行備註\n第二行');await waitValue('note','第一行備註\n第二行');assert(await page.locator(`[data-view="tag:${id('child')}"] span[title]`).getAttribute('title')==='第一行備註','sidebar note tooltip');
 await edit('#tag-address','台北市信義區');await waitValue('place',{address:'台北市信義區'});assert((await page.locator('#tag-map').getAttribute('href')).endsWith(encodeURIComponent('台北市信義區')),'address map');
 await edit('#tag-coordinates','25.0375, 121.5637');await waitValue('place',{address:'台北市信義區',lat:25.0375,lng:121.5637});
 for(const [url,lat,lng] of [['https://www.google.com/maps/@24.1,120.2,15z',24.1,120.2],['https://maps.google.com/?q=23.5,121.5',23.5,121.5],['https://maps.google.com/?ll=22.5,120.5',22.5,120.5]]){await edit('#tag-coordinates',url);await waitValue('place',{address:'台北市信義區',lat,lng});}
 const previous=await value('place');for(const text of ['bad','91, 120','25,181']){await edit('#tag-coordinates',text);await page.locator('#tag-coordinate-error').waitFor();assert(await page.locator('#tag-coordinates').getAttribute('aria-invalid')==='true','invalid state');assert(JSON.stringify(await value('place'))===JSON.stringify(previous),'invalid coordinates wrote data');}
 await page.locator('[data-tag-locate]').click();await waitValue('place',{address:'台北市信義區',lat:25.0375,lng:121.5637});await page.locator('#tag-coordinate-error').waitFor({state:'detached'});
 // The address is the source of truth (17fb535), so the map link searches it even when coordinates exist.
assert(decodeURIComponent(await page.locator('#tag-map').getAttribute('href'))==='https://maps.google.com/?q=台北市信義區','address wins over coordinates in map link');assert(await page.locator('#tag-map').getAttribute('rel')==='noopener noreferrer','safe map link');
 await shot('info-light');await page.emulateMedia({colorScheme:'dark'});await shot('info-dark');await page.emulateMedia({colorScheme:'light'});
 await task();assert((await chip().getAttribute('title')).includes('台北市信義區'),'chip address tooltip');await chip().click({button:'right'});await menu().waitFor();await shot('chip-menu');assert(await menu().locator('[aria-checked="true"]').textContent()==='✓人物','current type checked');await menu().getByRole('menuitemradio',{name:'地點'}).click();await waitValue('kind','place');await chip().click({button:'right'});await menu().getByRole('menuitem',{name:'沿用上層'}).click();await waitValue('kind',null);
 await chip().focus();await page.keyboard.press('Shift+F10');await menu().waitFor();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await waitValue('kind','person');
 await chip().focus();await page.keyboard.press('ContextMenu');await menu().waitFor();await page.keyboard.press('Escape');assert(await menu().count()===0,'Escape closes');await chip().click({button:'right'});await page.locator('.topbar').click({position:{x:10,y:10}});assert(await menu().count()===0,'outside closes');
 await page.locator(`.task-row [data-tag-chip="${id('child')}"]`).click({button:'right'});await menu().getByRole('menuitemradio',{name:'一般'}).click();await waitValue('kind','general');
 await chip().click({button:'right'});await menu().getByRole('menuitem',{name:'標籤資訊'}).click();await page.locator('#tag-note').waitFor();
 await edit('#tag-address','');await waitValue('place',{lat:25.0375,lng:121.5637});await edit('#tag-coordinates','');await waitValue('place',null);await page.locator('#tag-map').waitFor({state:'detached'});
 await edit('#tag-address','only address');await page.locator('[data-tag-clear-place]').click();await waitValue('place',null);
 // Denied geolocation produces a visible message and does not write.
 await context.clearPermissions();// Chromium defaults to prompt, denied by the injected API below.
 await page.evaluate(()=>navigator.geolocation.getCurrentPosition=(_ok,fail)=>fail({code:1}));await page.locator('[data-tag-locate]').click();await page.getByText('無法取得目前位置，請確認位置權限後重試',{exact:true}).waitFor();assert(await value('place')===null,'denied geolocation wrote');
 await switchLanguage();await page.getByLabel('Coordinates',{exact:true}).waitFor();await page.getByRole('button',{name:'Use Current Location',exact:true}).waitFor();await page.getByLabel('Note',{exact:true}).waitFor();await switchLanguage();
 console.log('PASS notes, address/coordinates/maps, invalid inputs, geolocation, clear, chip and keyboard menus, English');
 const mobile=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});await mobile.addInitScript(({token,device})=>{localStorage.setItem('gtd-lang','zh-TW');localStorage.setItem('gtd-web-token',token);localStorage.setItem('gtd-web-device',device);},{token,device:await page.evaluate(()=>localStorage.getItem('gtd-web-device'))});const phone=await mobile.newPage();await phone.goto(`${base}/app/#/inbox/task/${id('task')}`);const phoneChip=()=>phone.locator(`.inspector-tags [data-tag-chip="${id('child')}"]`);await phoneChip().waitFor();
 const longPress=async locator=>{await phone.waitForFunction(()=>document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);for(let i=0;;i++){try{await locator.scrollIntoViewIfNeeded({timeout:2000});break;}catch(error){if(i>=5)throw error;await phone.waitForTimeout(150);}}await locator.evaluate(el=>{const touch=new Touch({identifier:17,target:el,clientX:100,clientY:300});el.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,cancelable:true,touches:[touch],changedTouches:[touch]}));});await phone.waitForTimeout(650);await phone.locator('.tag-context-menu').waitFor();};
 await longPress(phoneChip());await phone.locator('.tag-context-menu').getByRole('menuitemradio',{name:'地點'}).tap();await waitValue('kind','place');assert(await phone.locator('.is-swiping').count()===0,'long press triggered swipe');
 await phone.locator('#close-detail').click();const rowChip=phone.locator(`.task-row [data-tag-chip="${id('child')}"]`);await longPress(rowChip);await phone.locator('.tag-context-menu').getByRole('menuitemradio',{name:'一般'}).tap();await waitValue('kind','general');assert(await phone.locator('.is-swiping').count()===0,'row chip long press swiped');assert(!(await server()).entities.task[id('task')].deleted,'long press deleted task');
 for(const [entity,name] of [['folder','folder'],['project','project'],['tag','child']]){await sideInfo(entity,name,phone);assert(await phone.locator('.entity-inspector').isVisible(),'mobile info invisible');assert(await phone.locator('.sidebar.open').count()===0,'mobile sidebar remained open');}
 const mobilePath=join(tmpdir(),`${unique}-mobile.png`);assert(await phone.locator('.entity-inspector').boundingBox(),'mobile inspector bounds');await phone.screenshot({path:mobilePath,fullPage:true});files.push(mobilePath);await mobile.close();
 console.log('PASS mobile long press and sidebar info');console.log('PASS web-tag-info-e2e');console.log(files.join('\n'));
}finally{await browser.close();}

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
