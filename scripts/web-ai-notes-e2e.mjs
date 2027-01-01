import './local-only.mjs';
// Settings › Notes for AI (docs/ai-notes.md). Local server only. You write rules, an AI writes notes over MCP,
// the page shows them, refuses a password, keeps a draft through a sync, warns about a newer version, restores and deletes one.
import { chromium } from 'playwright';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD,admin=process.env.ADMIN_TOKEN;
if(!['127.0.0.1','localhost'].includes(new URL(base).hostname))throw Error('AI notes e2e requires a local server');
if(!password||!admin)throw Error('Set WEB_PASSWORD and ADMIN_TOKEN from .dev.vars');
const unique=`ainotes-${Date.now()}`,assert=(v,m)=>{if(!v)throw Error(m);},files=[];
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1280,height:1000}});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));context.setDefaultTimeout(15000);
const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});files.push(path);};
const act=(action,scope=page)=>scope.locator(`[data-ai-notes="${action}"]`);
try{
 await page.goto(`${base}/app/#/inbox`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 const ai=await (await fetch(`${base}/admin/tokens`,{method:'POST',headers:{Authorization:`Bearer ${admin}`,'Content-Type':'application/json'},body:JSON.stringify({kind:'ai',scope:'full',name:`Claude ${unique.slice(-6)}`,userId:'me'})})).json();
 const client=new Client({name:'ai-notes-e2e',version:'0.1.0'});await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`),{requestInit:{headers:{Authorization:`Bearer ${ai.token}`}}}));
 assert(client.getInstructions().includes('get_ai_notes'),'instructions name get_ai_notes');
 const call=async(name,args={})=>{const r=await client.callTool({name,arguments:args}),text=r.content.find(x=>x.type==='text').text;return r.isError?{error:text}:JSON.parse(text);};
 const write=async(content,summary)=>call('update_ai_notes',{content,summary,version:(await call('get_ai_notes')).version});
 // [rules] reached from the first Settings page; saved by you, read by the AI.
 await page.evaluate(()=>location.hash='#/settings');await page.locator('.settings-home [data-view="settings/ai-notes"]').click();await page.waitForFunction(()=>location.hash==='#/settings/ai-notes');
 const rules=page.locator('[data-notes-section="rules"]'),notes=page.locator('[data-notes-section="notes"]'),text=page.locator('#ai-notes-text');
 await act('edit',rules).click();await text.fill(`- ${unique} 搬移或刪除任務前，先問我`);await act('save').click();await rules.locator('pre').filter({hasText:unique}).waitFor();
 assert((await call('get_ai_notes')).rules.includes(unique),'AI reads the rules');
 // [secret] refused for you and for the AI; your text stays in the box.
 await act('edit',rules).click();await text.fill('密碼：abc12345');await act('save').click();await page.locator('#ai-notes-error').filter({hasText:'密碼或金鑰'}).waitFor();assert(await text.inputValue()==='密碼：abc12345','draft kept after refusal');await act('cancel').click();
 assert((await write('token: a1b2c3d4e5','x')).error?.includes('Not saved'),'AI secret refused');
 // [notes] the AI writes twice; opening the page again shows its name, and the first text is an earlier version.
 await write(`## ${unique} 搬家\n- 正在比較搬家公司`,'新增搬家');await write(`## ${unique} 搬家\n- 12/28 等屋主回覆，先不要排時程`,'更新搬家');
 await page.evaluate(()=>location.hash='#/settings/devices');await page.locator('.ai-notes-link').click();
 await notes.locator('pre').filter({hasText:'等屋主回覆'}).waitFor();assert((await notes.locator('.by-ai').textContent()).includes(unique.slice(-6)),'AI named');await shot('1280');
 // [draft] a sync redraws the page while you type: text stays; a newer AI version is not overwritten silently.
 await act('edit',notes).click();await text.fill(`${unique} 我手動改的`);
 await call('create_task',{name:`${unique} 同步用`});await page.waitForTimeout(800);assert(await text.inputValue()===`${unique} 我手動改的`,'draft lost on sync');
 await write(`## ${unique} 搬家\n- AI 又改了一次`,'再改一次');await act('save').click();await page.locator('#ai-notes-error').filter({hasText:'被改過'}).waitFor();
 assert(await text.inputValue()===`${unique} 我手動改的`,'draft lost on conflict');await act('cancel').click();await notes.locator('pre').filter({hasText:'AI 又改了一次'}).waitFor();
 // [restore] and [delete] an earlier version.
 const row=page.locator('#ai-notes-history li').filter({hasText:'新增搬家'}).first();await act('toggle',row).click();await row.locator('pre').filter({hasText:'正在比較'}).waitFor();await act('restore',row).click();
 await notes.locator('pre').filter({hasText:'正在比較'}).waitFor();assert((await call('get_ai_notes')).notes.includes('正在比較'),'restore reached the AI');
 const top=page.locator('#ai-notes-history li').first(),before=await page.locator('#ai-notes-history li').count();await act('toggle',top).click();await act('delete',top).click();await act('delete-confirm',top).click();
 await page.waitForFunction(n=>document.querySelectorAll('#ai-notes-history li').length===n,before-1);
 // [phone] nothing runs off the side.
 await page.setViewportSize({width:390,height:844});await page.waitForTimeout(300);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'phone overflow');await shot('390');
 await act('edit',notes).click();await shot('390-edit');await act('cancel').click();
 await client.close();assert(!errors.length,errors.join('\n'));console.log('PASS web-ai-notes-e2e');for(const f of files)console.log(f);
}catch(error){await shot('failure').catch(()=>{});console.error(files.join('\n'));throw error;}finally{await browser.close();}
