import './local-only.mjs';
// First-run guide: shows once per account, keys work and stay inside the dialog, Settings and the
// palette reopen it, and phones get a full-screen version. Prints screenshot paths.
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`web-onboarding-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1280,height:800}});
await context.addInitScript(()=>{localStorage.setItem('gtd-lang','zh-TW');localStorage.setItem('gtd-e2e-onboarding','1');});
const page=await context.newPage(),shots=[];
const shot=async(p,name)=>{const path=join(tmpdir(),`${unique}-${name}.png`);await p.screenshot({path});shots.push(path);};
const dialog=p=>p.getByRole('dialog',{name:/./}).filter({has:p.locator('#onboarding-title')});
const title=async(p,text)=>{await p.locator('#onboarding-title').filter({hasText:text}).waitFor();};
const seen=p=>p.evaluate(async()=>(await (await fetch('/v1/onboarding',{headers:{Authorization:`Bearer ${localStorage.getItem('gtd-web-token')}`}})).json()).seen);
const setSeen=(p,value)=>p.evaluate(async value=>{const r=await fetch('/v1/onboarding',{method:'PUT',headers:{Authorization:`Bearer ${localStorage.getItem('gtd-web-token')}`,'Content-Type':'application/json'},body:JSON.stringify({seen:value})});if(!r.ok)throw new Error('reset '+r.status);},value);
// The step's picture is the expected file and has loaded.
const pictureOk=async(page,name)=>{await page.waitForFunction(name=>{const img=document.querySelector('.onboarding-shot');return img&&img.getAttribute('src').endsWith(`/${name}.webp`)&&img.complete&&img.naturalWidth>0;},name,{timeout:5000}).catch(async()=>{throw new Error(`guide picture ${name} missing: ${await page.locator('.onboarding-shot').getAttribute('src')}`);});};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 await setSeen(page,false);await page.reload();
 await title(page,'建立任務');await shot(page,'step1');
 if(await page.locator('.onboarding-back').count())throw new Error('step 1 should have no back button');
 await pictureOk(page,'zh-TW-light-1');
 await page.keyboard.press('ArrowRight');await title(page,'把任務轉成專案');await pictureOk(page,'zh-TW-light-2a');
 // App shortcuts stay quiet while the guide is open.
 const before=await page.evaluate(()=>({hash:location.hash,expanded:document.querySelectorAll('.new-task.expanded').length}));
 await page.keyboard.press('n');await page.keyboard.press('/');await page.keyboard.press('Control+k');
 const after=await page.evaluate(()=>({hash:location.hash,expanded:document.querySelectorAll('.new-task.expanded').length,palette:!!document.querySelector('.palette'),focus:!!document.activeElement?.closest('#onboarding')}));
 if(after.hash!==before.hash||after.expanded!==before.expanded||after.palette||!after.focus)throw new Error(`app shortcut fired under the guide: ${JSON.stringify({before,after})}`);
 // Next walks through a step's screens first, then moves on; Back returns to the last screen.
 await page.getByRole('button',{name:'下一步',exact:true}).click();await title(page,'把任務轉成專案');await pictureOk(page,'zh-TW-light-2b');
 await page.getByRole('button',{name:'下一步',exact:true}).click();await title(page,'到期日與預估時間');await pictureOk(page,'zh-TW-light-3a');
 await page.getByRole('button',{name:'畫面 3',exact:true}).click();await pictureOk(page,'zh-TW-light-3c');
 await page.getByRole('button',{name:'畫面 1',exact:true}).click();await page.keyboard.press('ArrowLeft');await title(page,'把任務轉成專案');await pictureOk(page,'zh-TW-light-2b');
 for(let i=0;i<5;i++)await page.keyboard.press('Tab');
 if(!await page.evaluate(()=>!!document.activeElement?.closest('#onboarding')))throw new Error('focus left the guide');
 for(const [name,step] of [['3a','到期日與預估時間'],['3b','到期日與預估時間'],['3c','到期日與預估時間'],['4a','建立標籤'],['4b','建立標籤'],['5a','標籤的種類：一般、人物、地點'],['5b','標籤的種類：一般、人物、地點']]){await page.keyboard.press('ArrowRight');await title(page,step);await pictureOk(page,`zh-TW-light-${name}`);}
 if(await page.locator('.onboarding-skip').count())throw new Error('last step should not offer skip');
 await page.getByText('之後可以在 設定 › 使用說明 再看一次').waitFor();await shot(page,'step5');
 await page.getByRole('button',{name:'開始使用',exact:true}).click();await page.locator('#onboarding').waitFor({state:'detached'});
 await page.waitForFunction(async()=>(await (await fetch('/v1/onboarding',{headers:{Authorization:`Bearer ${localStorage.getItem('gtd-web-token')}`}})).json()).seen===true);
 await page.reload();await page.locator('.topbar').waitFor();await page.waitForTimeout(1500);
 if(await page.locator('#onboarding').count())throw new Error('guide came back after it was finished');
 // Settings › Guide reopens from step 1; Esc closes it.
 await page.locator('#open-settings').click();await page.locator('#settings-guide').waitFor();await shot(page,'settings');
 await page.locator('#settings-guide').click();await title(page,'建立任務');
 await page.keyboard.press('Escape');await page.locator('#onboarding').waitFor({state:'detached'});
 if(!await page.locator('.settings-page').count())throw new Error('Esc on the guide also left Settings');
 // Command palette.
 await page.keyboard.press('Control+k');await page.locator('.palette-input input').fill('使用說明');await page.keyboard.press('Enter');await title(page,'建立任務');
 await page.getByRole('button',{name:'略過',exact:true}).click();await page.locator('#onboarding').waitFor({state:'detached'});
 if(!await seen(page))throw new Error('seen flag lost');
 // Phone: full screen, no keyboard hints.
 const phone=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 await phone.addInitScript(()=>{localStorage.setItem('gtd-lang','zh-TW');localStorage.setItem('gtd-e2e-onboarding','1');});
 await phone.addInitScript(({token,device})=>{localStorage.setItem('gtd-web-token',token);localStorage.setItem('gtd-web-device',device);},await page.evaluate(()=>({token:localStorage.getItem('gtd-web-token'),device:localStorage.getItem('gtd-web-device')})));
 const mobile=await phone.newPage();await mobile.goto(`${base}/app/`);await mobile.locator('.topbar, .mobile-bar').first().waitFor();
 await setSeen(mobile,false);await mobile.reload();await title(mobile,'建立任務');
 const box=await mobile.locator('.onboarding').boundingBox();if(!box||box.width<389||box.height<843)throw new Error(`phone guide not full screen: ${JSON.stringify(box)}`);
 if(await mobile.locator('.onboarding-keys').isVisible())throw new Error('keyboard hint shown on phone');
 await pictureOk(mobile,'zh-TW-light-phone-1');await shot(mobile,'phone-step1');
 await mobile.getByRole('button',{name:'下一步',exact:true}).click();await mobile.getByRole('button',{name:'下一步',exact:true}).click();await mobile.getByRole('button',{name:'下一步',exact:true}).click();await pictureOk(mobile,'zh-TW-light-phone-2c');
 await mobile.getByText('點下方的「專案」',{exact:false}).first().waitFor();
 await mobile.getByRole('button',{name:'略過',exact:true}).click();await mobile.locator('#onboarding').waitFor({state:'detached'});
 await phone.close();
 console.log('web-onboarding-e2e ok');for(const s of shots)console.log(s);
}finally{await browser.close();}
