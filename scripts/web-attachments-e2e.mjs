import './local-only.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
// 任務附件：上傳圖片與檔案、縮圖、任務列迴紋針、下載、移除、超過 25 MB 擋下、交易內容、手機版面。
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Attachments e2e requires a local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-attach-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=name=>`${unique}-${name}`;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
// 1x1 PNG
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
const text=Buffer.from(`報價 ${unique}\n`),sha=b=>createHash('sha256').update(b).digest('hex');
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:'light',acceptDownloads:true});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),screenshots=[];
const trace=[];page.on('pageerror',e=>trace.push(`pageerror ${e.message}`));page.on('request',r=>{if(r.url().includes('/v1/attachments/'))trace.push(`req ${r.method()}`);});page.on('requestfailed',r=>trace.push(`failed ${r.url().slice(-30)} ${r.failure()?.errorText}`));page.on('response',r=>{if(r.url().includes('/v1/attachments/'))trace.push(`${r.request().method()} ${r.status()}`);});page.on('console',m=>{if(m.type()==='error')trace.push(`console ${m.text()}`);});
const shot=async(name,target=page)=>{const path=join(tmpdir(),`${unique}-${name}.png`);await target.screenshot({path,fullPage:true});screenshots.push(path);};
const login=async p=>{await p.goto(`${base}/app/`);await p.getByLabel('帳號',{exact:true}).fill('owner');await p.getByLabel('密碼',{exact:true}).fill(password);await p.getByRole('button',{name:'登入',exact:true}).click();await p.locator('.topbar').waitFor();};
try{
 await login(page);
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const ops=[{op:'create',entity:'project',id:id('project'),fields:{name:`${unique} project`,kind:'parallel',status:'active'}},{op:'create',entity:'task',id:id('task'),fields:{name:`${unique} 寄報價單`,location:{kind:'project',id:id('project')},rank:'A'}}];
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.attach`,payload:{v:1,ops}}]})});
 assert(response.ok,`fixture ${response.status}`);
 const lastAttachments=async()=>{const all=[];let after=0;for(;;){const r=await fetch(`${base}/v1/tx?after=${after}&limit=500`,{headers:{Authorization:`Bearer ${token}`}});const pageData=await r.json();all.push(...pageData.transactions);if(!pageData.hasMore)break;after=pageData.cursor??pageData.transactions.at(-1).seq;}return all.flatMap(t=>t.payload.ops).filter(o=>o.id===id('task')&&o.field==='attachments').at(-1)?.value;};
 await page.reload();await page.locator('.topbar').waitFor();
 await page.evaluate(hash=>location.hash=hash,`#/project/${id('project')}/task/${id('task')}`);
 const section=page.locator('#attachments-section');await section.waitFor();
 assert(await section.locator('h2').textContent()==='附件',`empty heading ${await section.locator('h2').textContent()}`);
 // 模擬系統選擇器開著時收到同步更新：保留原 input，等重畫把它拔掉再選檔。
 const pickerInput=await page.locator('#attachment-input').elementHandle();
 assert(pickerInput,'picker input exists');
 const redraw=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.attach`,payload:{v:1,ops:[{op:'set',entity:'task',id:id('task'),field:'note',value:`${unique} redraw while picking`}]}}]})});
 assert(redraw.ok,`redraw fixture ${redraw.status}`);
 await page.waitForFunction(input=>!input.isConnected,pickerInput);
 console.log('PASS picker input detached by WebSocket redraw');
 // 在原節點完成選檔，事件仍應送到原任務。其他上傳維持 locator.setInputFiles。
 await pickerInput.setInputFiles([{name:'photo.png',mimeType:'image/png',buffer:png},{name:'報價單.txt',mimeType:'text/plain',buffer:text}]);
 await page.waitForFunction(()=>document.querySelector('#attachments-section h2')?.textContent==='附件 · 2');
 await page.locator('.attachment-thumb img').waitFor();
 await page.waitForFunction(()=>{const img=document.querySelector('.attachment-thumb img');return img?.naturalWidth===1&&img.naturalHeight===1;});
 assert(await page.locator('.attachment-files .attachment-name').first().textContent()==='報價單.txt','file row name');
 await page.waitForFunction(id=>document.querySelector(`[data-row="${id}"] .attachment-meta`)?.textContent?.trim()==='2',id('task'));
 const stored=await (async()=>{for(let i=0;i<20;i++){const v=await lastAttachments();if(v?.length===2)return v;await new Promise(r=>setTimeout(r,250));}return null;})();
 assert(stored&&stored[0].sha256===sha(png)&&stored[1].sha256===sha(text)&&stored[1].size===text.length&&stored[0].type==='image/png',`stored ${JSON.stringify(stored)}`);
 await shot('inspector');
 // 大張照片：長邊超過 2048 一律縮小、轉 JPEG，檔名改 .jpg。
 const bigPng=Buffer.from((await page.evaluate(()=>{const c=document.createElement('canvas');c.width=3000;c.height=1500;const x=c.getContext('2d');for(let i=0;i<4000;i++){x.fillStyle=`hsl(${i%360},70%,50%)`;x.fillRect((i*37)%3000,(i*53)%1500,40,40);}return c.toDataURL('image/png');})).split(',')[1],'base64');
 await page.locator('#attachment-input').setInputFiles([{name:'scan.png',mimeType:'image/png',buffer:bigPng}]);
 await page.waitForFunction(()=>document.querySelector('#attachments-section h2')?.textContent==='附件 · 3');
 const big=await (async()=>{for(let i=0;i<20;i++){const v=await lastAttachments();if(v?.length===3)return v[2];await new Promise(r=>setTimeout(r,250));}return null;})();
 assert(big&&big.name==='scan.jpg'&&big.type==='image/jpeg',`compressed ${JSON.stringify(big)} from ${bigPng.length}`);
 const dims=await page.evaluate(async sha=>{const token=localStorage.getItem('gtd-web-token');const r=await fetch(`/v1/attachments/${sha}`,{headers:{Authorization:`Bearer ${token}`}});const b=await createImageBitmap(await r.blob());return [b.width,b.height];},big.sha256);
 assert(dims[0]===2048&&dims[1]===1024,`compressed dims ${dims}`);
 // 移除鈕只在 hover/focus 時顯示；等真實可互動狀態，讓 Playwright 重試重畫。
 const scanThumb=page.locator('.attachment-thumb').filter({has:page.getByRole('button',{name:'scan.jpg',exact:true})});
 await scanThumb.hover();
 await scanThumb.getByRole('button',{name:'移除附件 scan.jpg',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#attachments-section h2')?.textContent==='附件 · 2');
 // 下載非圖片檔：內容跟上傳的一樣。
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('.attachment-files .attachment-file').first().click()]);
 assert(download.suggestedFilename()==='報價單.txt',`download name ${download.suggestedFilename()}`);
 const path=join(tmpdir(),`${unique}-download.txt`);await download.saveAs(path);
 const {readFileSync}=await import('node:fs');assert(readFileSync(path).equals(text),'download bytes');
 // 超過 25 MB：前端擋下，不上傳。
 await page.locator('#attachment-input').setInputFiles([{name:'big.bin',mimeType:'application/octet-stream',buffer:Buffer.alloc(25*1024*1024+1)}]);
 await page.locator('.error-toast').filter({hasText:'big.bin'}).waitFor();
 assert(await page.locator('#attachments-section h2').textContent()==='附件 · 2','big file must not be added');
 // 移除圖片：剩一個，伺服器跟著變。
 await page.locator('.attachment-thumb').hover();
 await page.locator('.attachment-thumb .attachment-remove').click();
 await page.waitForFunction(()=>document.querySelector('#attachments-section h2')?.textContent==='附件 · 1');
 await page.waitForFunction(id=>document.querySelector(`[data-row="${id}"] .attachment-meta`)?.textContent?.trim()==='1',id('task'));
 const after=await (async()=>{for(let i=0;i<20;i++){const v=await lastAttachments();if(v?.length===1)return v;await new Promise(r=>setTimeout(r,250));}return null;})();
 assert(after?.[0].sha256===sha(text),`after remove ${JSON.stringify(after)}`);
 await shot('after-remove');
 // 手機：檢閱器裡的附件區塊不超出畫面。
 const phone=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:'dark'});
 await phone.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
 const mobile=await phone.newPage();await login(mobile);
 await mobile.evaluate(hash=>location.hash=hash,`#/project/${id('project')}/task/${id('task')}`);
 await mobile.locator('#attachments-section .attachment-name').waitFor();
 const overflow=await mobile.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
 assert(overflow<=0,`phone overflow ${overflow}px`);
 await shot('phone',mobile);await phone.close();
 console.log(`PASS web-attachments-e2e\n${screenshots.join('\n')}`);
}catch(error){await shot('failure').catch(()=>{});console.error(error);console.error(trace.join('\n'));console.error(await page.locator('.toast').allInnerTexts().catch(()=>[]));console.error(screenshots.join('\n'));process.exitCode=1;}
finally{await browser.close();}
