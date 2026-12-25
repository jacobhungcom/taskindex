import './local-only.mjs';
// 標籤選單：輸入 , 或 ， 會把目前反白的標籤掛上（或建立輸入的新標籤），選單保持開著繼續搜尋下一個。
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`tag-comma-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const bundled=await build({entryPoints:['src/core/state.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {replay}=await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);
const assert=(yes,message)=>{if(!yes)throw new Error(message);};
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1280,height:900}});await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage();
const token=()=>page.evaluate(()=>localStorage.getItem('gtd-web-token'));
const txLog=async()=>{let after=0,all=[];for(;;){const r=await fetch(`${base}/v1/tx?after=${after}&limit=500`,{headers:{Authorization:`Bearer ${await token()}`}});assert(r.ok,`pull ${r.status}`);const body=await r.json();all=all.concat(body.transactions);if(!body.hasMore)return all;after=body.cursor;}};
const server=async()=>replay(await txLog());
const wait=async(predicate,message)=>{for(let i=0;i<60;i++){const s=await server();if(predicate(s))return s;await page.waitForTimeout(200);}throw new Error(message);};
let stamp=Date.now();
const append=async ops=>{const r=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${await token()}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${stamp++}.0000.e2e`,payload:{v:1,ops}}]})});assert(r.ok,`append ${r.status}`);};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 const taskId=`${unique}-task`,alpha=`${unique}-alpha`,beta=`${unique}-beta`,gamma=`${unique}-gamma`;
 await append([{op:'create',entity:'tag',id:alpha,fields:{name:`${unique} 甲`,status:'active'}},{op:'create',entity:'tag',id:beta,fields:{name:`${unique} 乙`,status:'active'}},{op:'create',entity:'tag',id:gamma,fields:{name:`${unique} 丙`,status:'active'}},{op:'create',entity:'task',id:taskId,fields:{name:`${unique} 任務`,location:{kind:'inbox'}}}]);
 await page.goto(`${base}/app/#/inbox/task/${encodeURIComponent(taskId)}`);await page.reload();await page.getByRole('region',{name:'任務詳細資料'}).waitFor();
 await page.locator('#add-tag').click();const filter=page.locator('#tag-filter');await filter.waitFor();
 // 半形逗號：鍵盤輸入。
 await filter.pressSequentially(`${unique} 甲,`);
 await wait(x=>x.entities.task[taskId].tags.includes(alpha),'comma did not add 甲');
 assert(await filter.isVisible(),'picker closed after comma');assert(await filter.inputValue()==='','query not cleared');
 assert(await page.evaluate(()=>document.activeElement?.id)==='tag-filter','focus left the tag search');
 // 全形逗號（輸入法送出的是 insertText）。用方向鍵改選第二個符合的再按，確認尊重反白。
 await filter.pressSequentially(unique);await page.keyboard.press('ArrowDown');
 const active=await filter.getAttribute('aria-activedescendant');
 await page.keyboard.insertText('，');
 const expected=active==='tag-option-'+beta?beta:gamma;
 await wait(x=>x.entities.task[taskId].tags.includes(expected),'full-width comma did not add the highlighted tag');
 assert(await filter.inputValue()==='','query not cleared after ，');
 // 不存在的名稱＋逗號＝建立新標籤並掛上。
 await filter.pressSequentially(`${unique} 新標籤,`);
 const s=await wait(x=>Object.values(x.entities.tag).some(tag=>tag.fields.name?.value===`${unique} 新標籤`),'new tag not created');
 const created=Object.values(s.entities.tag).find(tag=>tag.fields.name?.value===`${unique} 新標籤`);
 await wait(x=>x.entities.task[taskId].tags.includes(created.id),'new tag not attached');
 // 空白＋逗號不做事。
 await filter.pressSequentially(',');assert(await filter.inputValue()==='','lone comma left text');
 const shot=join(tmpdir(),`${unique}.png`);for(let i=0;;i++){try{await page.locator('.inspector-tag-section').screenshot({path:shot,timeout:3000});break;}catch(e){if(i>=4)throw e;await page.waitForTimeout(300);}} // a sync re-render can detach the section mid-shot
 console.log('PASS',shot);
}finally{await browser.close();}
