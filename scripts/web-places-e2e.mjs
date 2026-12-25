import './local-only.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// 網頁版附近（docs/places.md）：瀏覽器定位、依距離分組、半徑切換記住、連鎖店連結、沒有位置的地點、點任務開檢閱器、拒絕定位時的說明。
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Places e2e requires a local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-places-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=name=>`${unique}-${name}`;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const here={latitude:25.0478,longitude:121.5170};
const browser=await chromium.launch({headless:true}),screenshots=[];
const open=async(options)=>{const context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:'light',...options});await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));const page=await context.newPage();await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();return {context,page};};
const shot=async(page,name)=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
try{
 const {context,page}=await open({geolocation:here,permissions:['geolocation']});
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const tag=(name,rank,place)=>({op:'create',entity:'tag',id:id(name),fields:{name:`${unique} ${name}`,kind:'place',status:'active',rank,...(place?{place}:{})}});
 const ops=[tag('near','A',{lat:25.0490,lng:121.5170,address:'承德路一段'}),tag('far','B',{lat:25.0928,lng:121.5170}),tag('none','C'),tag('chain','D',{chain:true,query:'全聯'}),tag('idle','E',{lat:25.0479,lng:121.5170})];
 for(const [tagName,n] of [['near',0],['near',1],['far',2],['none',3],['chain',4]]){ops.push({op:'create',entity:'task',id:id(`t${n}`),fields:{name:`${unique} 任務${n}`,location:{kind:'inbox'},rank:`Z${n}`}});ops.push({op:'tagAdd',taskId:id(`t${n}`),tagId:id(tagName)});}
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.places`,payload:{v:1,ops}}]})});
 assert(response.ok,`fixture ${response.status}`);
 await page.reload();await page.locator('.topbar').waitFor();
 // 側欄：有地點標籤才出現；數字＝定位後半徑內（含連鎖店）有可做任務的地點數，圈外與沒位置的不算。
 const entry=page.locator('[data-view="places"]');await entry.waitFor();
 // 已允許定位：還沒進地點頁，側欄就有數字（載入後自己定位一次）。
 await page.waitForFunction(()=>Number(document.querySelector('[data-view="places"] small')?.textContent||0)>0,null,{timeout:20000}).catch(async()=>{await shot(page,'badge-missing');throw new Error(`[badge-before-open] ${await entry.innerText()}`);});
 assert(!(await page.evaluate(()=>location.hash)).includes('places'),'badge counted without opening Places');
 console.log('PASS [badge-before-open]');
 await entry.click();
 await page.locator('#places-status').filter({hasText:'精確度'}).waitFor();
 const order=async()=>page.locator('[data-places-entry]').evaluateAll(els=>els.map(el=>el.dataset.placesEntry));
 const mine=async()=>(await order()).filter(x=>x.startsWith(unique));
 assert(JSON.stringify(await mine())===JSON.stringify([id('near'),id('chain'),id('none')]),`order ${JSON.stringify(await mine())}`);
 assert((await page.locator(`[data-places-entry="${id('near')}"] .places-distance`).textContent())==='130 公尺','near distance');
 assert(await page.locator('.places-group',{hasText:'外'}).count()===0&&!(await order()).includes(id('far')),'places beyond the radius are hidden');
 assert(await page.locator('.places-group',{hasText:'沒有位置的地點'}).count()===1,'missing group');
 const chainLink=await page.locator(`[data-places-entry="${id('chain')}"] a.places-map-link`).getAttribute('href');
 assert(chainLink.includes(encodeURIComponent('全聯'))&&chainLink.includes('@25.0478,121.517'),`chain link ${chainLink}`);
 assert((await page.locator(`[data-places-entry="${id('near')}"] a.places-map-link`).getAttribute('href')).includes('query=25.049,121.517'),'single map link');
 await shot(page,'places');
 const badge=async()=>Number(await page.locator('[data-view="places"] small').textContent()??0);
 const badgeNear=await badge();
 // 半徑 10 公里：遠的進圈內才出現；重新整理後記住。
 await page.locator('[data-places-radius="10000"]').click();
 await page.locator(`[data-places-entry="${id('far')}"]`).waitFor();
 assert(await badge()>badgeNear,'badge counts only places inside the radius');
 await page.reload();await page.locator('.topbar').waitFor();await page.evaluate(()=>location.hash='#/places');
 await page.locator('[data-places-radius="10000"][aria-checked="true"]').waitFor();
 await page.locator('[data-places-radius="1000"]').click();
 // Nearby was renamed Places (2026-11-06): an old link lands on the same page, titled 地點.
 await page.evaluate(()=>location.hash='#/nearby');await page.waitForFunction(()=>location.hash==='#/places');
 if(await page.locator('.list-heading h1').innerText()!=='地點')throw new Error('places title');
 // 點任務開檢閱器；沒有位置的地點按「設定位置」打開標籤資訊。
 await page.locator(`[data-row="${id('t0')}"] .task-title, [data-row="${id('t0')}"]`).first().click();
 await page.locator('#detail-name').waitFor();
 await page.evaluate(()=>location.hash='#/places');await page.locator(`#places-set-${id('none')}`).waitFor();
 await page.locator(`#places-set-${id('none')}`).click();
 await page.locator('#place-kind').waitFor();
 await context.close();
 // 拒絕定位：顯示說明，照標籤順序列、沒有距離。
 const denied=await open({permissions:[]});
 await denied.page.evaluate(()=>location.hash='#/places');
 await denied.page.locator('#places-status').filter({hasText:'擋下'}).waitFor({timeout:20000});
 assert(!(await denied.page.locator(`[data-places-entry="${id('near')}"] .places-distance`).count()),'no distance when denied');
 await shot(denied.page,'denied');
 await denied.context.close();
 // 手機版面不超出畫面。
 const phone=await open({viewport:{width:390,height:844},isMobile:true,hasTouch:true,geolocation:here,permissions:['geolocation'],colorScheme:'dark'});
 await phone.page.evaluate(()=>location.hash='#/places');await phone.page.locator('#places-status').filter({hasText:'精確度'}).waitFor();
 const overflow=await phone.page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
 assert(overflow<=0,`phone overflow ${overflow}px`);
 await shot(phone.page,'phone');
 console.log(`PASS web-places-e2e\n${screenshots.join('\n')}`);
}catch(error){console.error(error);console.error(screenshots.join('\n'));process.exitCode=1;}
finally{await browser.close();}
