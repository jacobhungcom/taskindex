import './local-only.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const base=process.env.BASE_URL??'http://127.0.0.1:8787';assert(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Local e2e only');assert(process.env.WEB_PASSWORD&&process.env.ADMIN_TOKEN);
const browser=await chromium.launch({headless:true}),context=await browser.newContext({acceptDownloads:true,viewport:{width:1280,height:1000}});
await context.addInitScript(()=>{localStorage.setItem('gtd-lang','zh-TW');if(window.PublicKeyCredential)PublicKeyCredential.isConditionalMediationAvailable=async()=>false;});
const page=await context.newPage(),errors=[],downloads=[];page.on('pageerror',e=>errors.push(e.message));page.on('download',d=>downloads.push(d));page.on('dialog',d=>d.accept());
const api=async(path,token,body)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json()};};
const settings=async()=>{await page.evaluate(()=>location.hash='#/settings/devices');await page.locator('#backup-settings').waitFor();await page.waitForFunction(()=>document.body.dataset.syncing!=='true');};
try{
 await page.goto(base+'/app/');await page.locator('#username').fill('owner');await page.locator('#password').fill(process.env.WEB_PASSWORD);await page.locator('[data-auth-form=login] button[type=submit]').click();await page.locator('.topbar').waitFor();await settings();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token')),unique=Date.now(),name=`中文,"換\n行-${unique}`;
 const tx={id:`backup-e2e-${unique}`,hlc:`${unique}.0000.e2e`,parents:[],payload:{v:1,ops:[{op:'create',entity:'task',id:`export-${unique}`,fields:{name,note:'備註,"換\n行',location:{kind:'inbox'},estimateMinutes:25}}]}};
 assert.equal((await api('/v1/tx',token,{transactions:[tx]})).status,200);
 const saved=await fetch(base+'/v1/ai-notes',{headers:{Authorization:`Bearer ${token}`}}).then(r=>r.json());
 assert.equal((await fetch(base+'/v1/ai-notes',{method:'PUT',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({section:'rules',content:`規則 ${unique}`,baseVersion:saved.rules.version})})).status,200);
 assert.equal((await api('/admin/backup/run',process.env.ADMIN_TOKEN,{})).status,200);
 await page.reload();await settings();await page.waitForFunction(()=>document.querySelector('#backup-r2')?.textContent!=='—');assert.notEqual(await page.locator('#backup-r2').textContent(),'—');
 await page.locator('#backup-name').fill(`Backup ${unique}`);await page.locator('[data-auth-form=backup-create] button[type=submit]').click();await page.locator('#backup-secret code').waitFor();const secret=await page.locator('#backup-secret code').textContent();assert.equal((await api('/v1/tx',secret)).status,200);
 const row=page.locator('#device-settings li').filter({hasText:`Backup ${unique}`});await row.waitFor();assert((await row.textContent()).includes('備份'));assert.equal(await row.locator('[data-auth-action=device-never]').count(),0);
 await page.locator('[data-auth-action=close-backup]').click();await page.locator('#backup-secret').waitFor({state:'detached'});await page.reload();await settings();assert.equal(await page.locator('#backup-secret').count(),0);
 const path=join(tmpdir(),`gtd-s4-backup-${unique}.png`);await page.locator('#backup-settings').scrollIntoViewIfNeeded();await page.screenshot({path,fullPage:true});console.log('SCREENSHOT '+path);
 await page.locator('[data-auth-action=export-all]').click();await page.waitForFunction(()=>document.querySelector('[data-auth-action=export-all]')?.disabled===false);
 for(let i=0;i<100&&downloads.length<5;i++)await new Promise(r=>setTimeout(r,100));assert.equal(downloads.length,5);assert((await readFile(await downloads.find(d=>d.suggestedFilename().endsWith('ai-notes.md')).path(),'utf8')).includes(`規則 ${unique}`));
 for(const download of downloads){const text=await readFile(await download.path(),'utf8');if(download.suggestedFilename().endsWith('tasks.csv')){assert(text.startsWith('\ufeff'));assert(text.includes('"'+name.replaceAll('"','""')+'"'));assert(text.includes('25'));}if(download.suggestedFilename().endsWith('transactions.jsonl'))assert(text.includes(`backup-e2e-${unique}`));}
 await row.locator('[data-auth-action=device-revoke]').click();await row.waitFor({state:'detached'});assert.equal((await api('/v1/tx',secret)).status,401);assert.deepEqual(errors,[]);
 console.log('PASS web-backup-e2e: one-time token, status, 5 exports, CSV special characters, revocation');
}catch(error){const file=join(tmpdir(),`gtd-s4-backup-failure-${Date.now()}.png`);await page.screenshot({path:file,fullPage:true}).catch(()=>{});console.error('FAILURE_SCREENSHOT '+file);throw error;}finally{await browser.close();}
