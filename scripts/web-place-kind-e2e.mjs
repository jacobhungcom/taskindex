import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// 地點類型（docs/places.md）：地點標籤的資訊裡選「單一地點／連鎖店」、填搜尋字，寫到 place 欄位；一般標籤不顯示這個選項。
// 地址換座標：/v1/geocode 用 page.route 假造（不打 OpenStreetMap），改地址就寫入座標；找不到時座標不變並提示；地圖連結先用地址。
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Place kind e2e requires a local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-place-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=name=>`${unique}-${name}`;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:'light'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),screenshots=[];
// No OpenStreetMap tile traffic from tests.
await context.route('https://tile.openstreetmap.org/**',route=>route.abort());
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const ops=[{op:'create',entity:'tag',id:id('px'),fields:{name:`${unique} 全聯`,kind:'place',status:'active'}},{op:'create',entity:'tag',id:id('plain'),fields:{name:`${unique} 一般`,status:'active'}}];
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.place`,payload:{v:1,ops}}]})});
 assert(response.ok,`fixture ${response.status}`);
 const lastPlace=async()=>{const r=await fetch(`${base}/v1/tx?after=0&limit=500`,{headers:{Authorization:`Bearer ${token}`}});const data=await r.json();return data.transactions.flatMap(t=>t.payload.ops).filter(o=>o.id===id('px')&&o.field==='place').at(-1)?.value;};
 const until=async(check,message)=>{for(let i=0;i<40;i++){if(await check())return;await new Promise(r=>setTimeout(r,250));}throw new Error(message);};
 const openInfo=async tag=>{await page.reload();await page.locator('.topbar').waitFor();await page.evaluate(hash=>location.hash=hash,`#/tag/${tag}`);await page.locator('#entity-info').click();const extra=page.locator('details.tag-extra');await extra.waitFor();if(!(await extra.getAttribute('open')!==null))await extra.locator('summary').click();};
 await openInfo(id('plain'));
 assert(!(await page.locator('#place-kind').count()),'general tag must not show place type');
 await openInfo(id('px'));
 await page.locator('#place-kind').waitFor();
 assert(await page.locator('#place-kind-single').isChecked(),'single is the default');
 assert(!(await page.locator('#tag-place-query').count()),'query hidden for single places');
 await page.locator('label:has(#place-kind-chain)').click();
 await until(async()=>(await lastPlace())?.chain===true,'chain must reach the server');
 const query=page.locator('#tag-place-query');await query.waitFor();
 await query.fill('全聯福利中心');await query.press('Tab');
 await until(async()=>(await lastPlace())?.query==='全聯福利中心','query must reach the server');
 await shot('chain');
 await page.locator('label:has(#place-kind-single)').click();
 await until(async()=>{const v=await lastPlace();return v===null||(v&&!v.chain&&!v.query);},'switching back clears chain and query');
 // Address → coordinates (the Worker asks OpenStreetMap; here the route is faked).
 const geocodeBodies=[];let geocodeReply={status:200,body:{lat:25.0477943,lng:121.5170762,precision:'address'}};
 await page.route('**/v1/geocode',async route=>{geocodeBodies.push(route.request().postDataJSON());await route.fulfill({status:geocodeReply.status,contentType:'application/json',body:JSON.stringify(geocodeReply.body)});});
 const address=page.locator('#tag-address');await address.fill('100台北市中正區北平西路3號');await address.press('Tab');
 await until(async()=>{const v=await lastPlace();return v?.address==='100台北市中正區北平西路3號'&&v.lat===25.047794&&v.lng===121.517076;},'address must fill coordinates');
 assert(geocodeBodies.at(-1)?.address==='100台北市中正區北平西路3號','geocode request body');
 await page.locator('#tag-coordinates').evaluate(el=>el.value).then(v=>assert(v==='25.047794, 121.517076',`coordinates field ${v}`));
 assert((await page.locator('#tag-map').getAttribute('href')).includes(encodeURIComponent('100台北市中正區北平西路3號')),'map link must prefer the address');
 assert(!(await page.locator('#tag-geocode-status').count()),'no status after an exact match');
 geocodeReply={status:200,body:{lat:25.05,lng:121.55,precision:'street'}};
 await address.fill('臺北市中正區忠孝西路一段12巷99號');await address.press('Tab');
 await page.locator('#tag-geocode-status[data-geocode="street"]').waitFor();
 await until(async()=>(await lastPlace())?.lat===25.05,'street match still writes coordinates');
 geocodeReply={status:404,body:{error:'Not found'}};
 await address.fill('不存在的地址');await address.press('Tab');
 await page.locator('#tag-geocode-status[data-geocode="failed"]').waitFor();
 await until(async()=>{const v=await lastPlace();return v?.address==='不存在的地址'&&v.lat===25.05;},'failed lookup keeps the old coordinates');
 await shot('geocode-failed');
 const sent=geocodeBodies.length;await address.focus();await address.press('Tab');await page.waitForTimeout(300);
 assert(geocodeBodies.length===sent,'unchanged address must not geocode again');
 // Map: click or drag the pin; the address follows the point. Tiles are blocked (no OpenStreetMap traffic in tests).
 const reverseBodies=[];let reverseReply={status:200,body:{address:'10654臺北市大安區忠孝東路三段300號'}};
 await page.route('**/v1/geocode/reverse',async route=>{reverseBodies.push(route.request().postDataJSON());await route.fulfill({status:reverseReply.status,contentType:'application/json',body:JSON.stringify(reverseReply.body)});});
 const canvas=page.locator('#place-map-canvas');await canvas.waitFor();
 assert(await page.locator('.place-map .place-pin').count()===1,'pin shown for a place with coordinates');
 assert((await page.locator('.place-map-hint').innerText())==='點地圖或拖大頭針設定位置','map hint');
 assert((await page.locator('.leaflet-control-attribution').innerText()).includes('OpenStreetMap'),'OSM attribution');
 await canvas.evaluate(el=>{el.dataset.marker='same';});
 const before=await lastPlace();
 const box=await canvas.boundingBox();await page.mouse.click(box.x+box.width*0.25,box.y+box.height*0.3);
 await until(async()=>{const v=await lastPlace();return v?.address==='10654臺北市大安區忠孝東路三段300號'&&v.lat!==before.lat&&v.lng!==before.lng;},'clicking the map must move the point and fill the address');
 assert(reverseBodies.length===1&&typeof reverseBodies[0].lat==='number','reverse request body');
 await page.locator('#tag-geocode-status[data-geocode="moved"]').waitFor();
 assert((await page.locator('#tag-address').inputValue())==='10654臺北市大安區忠孝東路三段300號','address field follows the pin');
 assert(await canvas.evaluate(el=>el.dataset.marker)==='same','map element must survive re-renders');
 {const at=await page.locator('.place-map .place-pin').boundingBox();assert(Math.abs(at.x+at.width/2-(box.x+box.width*0.25))<12&&Math.abs(at.y+at.height-(box.y+box.height*0.3))<12,`own pick must not re-zoom or re-center the map (${JSON.stringify(at)})`);}
 const clicked=await lastPlace();
 reverseReply={status:404,body:{error:'Not found'}};
 const pin=page.locator('.place-map .place-pin');const pinBox=await pin.boundingBox();
 await page.mouse.move(pinBox.x+pinBox.width/2,pinBox.y+pinBox.height-4);await page.mouse.down();await page.mouse.move(pinBox.x+pinBox.width/2+60,pinBox.y+pinBox.height+30,{steps:8});await page.mouse.up();
 await until(async()=>{const v=await lastPlace();return v&&v.lng>clicked.lng&&v.address===clicked.address;},'dragging the pin moves the point and keeps the address when no street is found');
 await page.locator('#tag-geocode-status[data-geocode="reverseFailed"]').waitFor();
 await shot('map');
 await setViewport(page,{width:390,height:844});await page.waitForTimeout(300);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile page overflows with the map');
 await shot('map-phone');
 await setViewport(page,{width:1440,height:1000});
 await page.locator('label:has(#place-kind-chain)').click();await page.locator('#tag-place-query').waitFor();
 assert(!(await page.locator('[data-place-map]').count()),'chains have no map');
 // A task on a place picks when its reminder fires and how close counts; a task without a place does not see it.
 const reminderOps=[{op:'create',entity:'task',id:id('milk'),fields:{name:`${unique} 買牛奶`,location:{kind:'inbox'}}},{op:'create',entity:'task',id:id('note'),fields:{name:`${unique} 寫筆記`,location:{kind:'inbox'}}},{op:'tagAdd',taskId:id('milk'),tagId:id('px')}];
 assert((await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0001.place`,payload:{v:1,ops:reminderOps}}]})})).ok,'reminder fixture');
 const lastRule=async()=>{const r=await fetch(`${base}/v1/tx?after=0&limit=500`,{headers:{Authorization:`Bearer ${token}`}});const data=await r.json();return data.transactions.flatMap(t=>t.payload.ops).filter(o=>o.id===id('milk')&&o.field==='placeReminder').at(-1)?.value;};
 await page.reload();await page.locator('.topbar').waitFor();await page.evaluate(hash=>location.hash=hash,`#/inbox/task/${id('note')}`);await page.locator('#estimate').waitFor({state:'attached'});
 assert(!(await page.locator('#place-when').count()),'no place reminder without a place tag');
 await page.evaluate(hash=>location.hash=hash,`#/inbox/task/${id('milk')}`);await page.locator('#place-when').waitFor();
 assert(await page.locator('#place-when').inputValue()==='arrive'&&await page.locator('#place-meters').inputValue()==='250','defaults: arrive, 250 m');
 await page.locator('#place-when').selectOption('leave');
 await until(async()=>{const v=await lastRule();return v?.when==='leave'&&v?.meters===250;},'leaving must reach the server');
 await page.locator('#place-meters').selectOption('100');
 await until(async()=>{const v=await lastRule();return v?.when==='leave'&&v?.meters===100;},'distance must reach the server');
 await shot('place-reminder');
 console.log(`PASS web-place-kind-e2e\n${screenshots.join('\n')}`);
}catch(error){await shot('failure').catch(()=>{});console.error(error);console.error(screenshots.join('\n'));process.exitCode=1;}
finally{await browser.close();}
