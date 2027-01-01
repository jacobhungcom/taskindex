import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
// Chromium requires a domain RP ID; localhost is the secure-context development name.
const base=(process.env.BASE_URL??'http://localhost:8799').replace('127.0.0.1','localhost');
if(!/^http:\/\/(127\.0\.0\.1|localhost):/.test(base))throw Error('Local only');
const password=process.env.WEB_PASSWORD,admin=process.env.ADMIN_TOKEN;
const bundle=await build({entryPoints:['src/auth/crypto.ts'],bundle:true,write:false,platform:'neutral',format:'esm'});
const {totp}=await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1280,height:1000}}),page=await context.newPage();
await context.addInitScript(()=>{
 localStorage.setItem('gtd-lang','zh-TW');
 // Test explicit buttons first; CDP otherwise automatically satisfies conditional autofill on logout.
 window.__authConditional=PublicKeyCredential.isConditionalMediationAvailable?.bind(PublicKeyCredential);
 PublicKeyCredential.isConditionalMediationAvailable=async()=>false;
});
const cdp=await context.newCDPSession(page);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
const browserErrors=[];page.on('pageerror',error=>browserErrors.push(error.message));page.on('console',msg=>{if(msg.type()==='error'&&!/Failed to load resource: the server responded with a status of (401|403|409|429)/.test(msg.text()))browserErrors.push(msg.text());});
const screenshots=[],prefix=join(tmpdir(),`gtd-auth-${Date.now()}`);
const shot=async(name)=>{const path=`${prefix}-${name}.png`;await page.screenshot({path,fullPage:true});screenshots.push(path);};
const request=async(path,body,token)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,body:await r.json()};};
const token=()=>page.evaluate(()=>localStorage.getItem('gtd-web-token'));
const settings=async()=>{await page.evaluate(()=>location.hash='#/settings/account');await page.locator('#account-username').waitFor();};
// Let an authenticated session finish its initial ticket handshake before deliberately revoking it.
const logout=async()=>{if((await request('/v1/tx',undefined,await token())).status===200)await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true');await page.evaluate(()=>location.hash='#/settings');await page.locator('#logout').waitFor();await page.locator('#logout').click();await page.locator('#confirm-logout').click();await page.locator('#username').waitFor();};
const login=async()=>{await page.locator('#username').fill('owner');await page.locator('#password').fill(password);await page.locator('[data-auth-form=login] button[type=submit]').click();};
try{
 await page.goto(base+'/app/');await page.locator('#username').waitFor();await shot('login-desktop');await setViewport(page,{width:390,height:844});await shot('login-mobile');await setViewport(page,{width:1280,height:1000});
 if(process.env.AUTH_SETUP==='1'){
  await page.getByText('首次設定',{exact:true}).waitFor();await page.locator('#username').fill('selfhost');await page.locator('#password').fill('selfhost-password-123');await page.locator('#setup-confirm').fill('selfhost-password-123');await page.locator('#setup-code').fill('local-e2e-setup-code');await page.locator('[data-auth-form=setup] button[type=submit]').click();await page.locator('.topbar').waitFor();assert.equal((await request('/v1/auth/setup',{username:'other',password:'other-password',confirmPassword:'other-password'})).status,409);await settings();assert.equal(await page.locator('#account-username').inputValue(),'selfhost');await logout();await page.locator('[data-auth-form=login]').waitFor();await page.locator('#username').fill('selfhost');await page.locator('#password').fill('selfhost-password-123');await page.locator('[data-auth-form=login] button[type=submit]').click();await page.locator('.topbar').waitFor();assert.deepEqual(browserErrors,[]);console.log('PASS web-auth-setup-e2e: setup code, closed setup, logout and normal login');
 }else{
  await login();await page.locator('.topbar').waitFor();await settings();assert.equal(await page.locator('#account-username').inputValue(),'owner');assert.equal(await page.locator('#account-username').getAttribute('autocomplete'),'username');await shot('account');
  await page.getByRole('button',{name:'新增 passkey',exact:true}).click();await page.locator('#recovery-codes').waitFor();
  {const [file]=await Promise.all([page.waitForEvent('download'),page.locator('[data-auth-action=download-codes]').click()]);assert.equal(file.suggestedFilename(),'TaskIndex-recovery-codes.txt');assert.match(await readFile(await file.path(),'utf8'),/^TaskIndex recovery codes\n/);}
  let codes=(await page.locator('#recovery-codes').textContent()).trim().split('\n');assert.equal(codes.length,10);await shot('recovery-codes');assert((await request('/v1/account/events',undefined,await token())).body.some(event=>event.type==='passkey_added'));
  await page.locator('[data-passkey-name]').fill('Test security key');await page.locator('[data-auth-form=rename] button[type=submit]').click();await page.locator('.auth-passkeys strong').filter({hasText:'Test security key'}).waitFor();
  for(const name of ['owner-test','owner']){await page.locator('#account-username').fill(name);await page.locator('[data-auth-form=username] button[type=submit]').click();await page.waitForFunction(name=>document.querySelector('#account-username')?.getAttribute('value')===name&&document.querySelector('.auth-message')?.textContent==='已儲存',name);}

  const originalToken=await token();assert(originalToken);await logout();await page.getByRole('button',{name:'用 passkey 登入',exact:true}).click();await page.locator('.topbar').waitFor();
  await logout();await login();await page.locator('#second-factor').waitFor();await page.locator('#second-factor').fill(codes[0]);await page.locator('[data-auth-form=login] button[type=submit]').click();await page.locator('.topbar').waitFor();
  assert.equal((await request('/v1/login',{username:'owner',password,recoveryCode:codes[0]})).status,401);
  for(const code of codes.slice(1))assert.equal((await request('/v1/login',{username:'owner',password,recoveryCode:code})).status,201);
  await settings();await page.locator('[data-auth-delete]').click();await page.getByRole('status').filter({hasText:'刪除最後一把 passkey 前'}).waitFor();
  await page.getByRole('button',{name:'重新產生 10 組救援碼',exact:true}).click();await page.locator('#recovery-codes').waitFor();
  await settings();await page.getByRole('button',{name:'設定驗證碼',exact:true}).click();await page.locator('#totp-secret').waitFor();assert.equal(await page.locator('#enable-code').getAttribute('autocomplete'),'one-time-code');const secret=await page.locator('#totp-secret').textContent();await shot('totp-setup');
  const enabledCode=await totp(secret,Date.now());await page.locator('#enable-code').fill(enabledCode);await page.locator('[data-auth-form=enable-totp] button[type=submit]').click();await page.getByText('已啟用',{exact:true}).waitFor();
  // A distinct next-window code avoids a 30-second sleep; the server permits ±1 window.
  const nextCode=await totp(secret,Date.now()+30000);await logout();await login();await page.locator('#second-factor').waitFor();await page.locator('#second-factor').fill(nextCode);await page.locator('[data-auth-form=login] button[type=submit]').click();await page.locator('.topbar').waitFor();
  assert.equal((await request('/v1/login',{username:'owner',password,totp:nextCode})).status,401);
  await settings();await page.getByRole('button',{name:'重新產生 10 組救援碼',exact:true}).click();await page.locator('#recovery-codes').waitFor();codes=(await page.locator('#recovery-codes').textContent()).trim().split('\n');
  const other=await request('/v1/login',{username:'owner',password,recoveryCode:codes[0]});assert.equal(other.status,201);
  const otherContext=await browser.newContext();await otherContext.addInitScript(({token,id})=>{localStorage.setItem('gtd-web-token',token);localStorage.setItem('gtd-web-device',id);localStorage.setItem('gtd-lang','zh-TW');},{token:other.body.token,id:other.body.id});const otherPage=await otherContext.newPage();await otherPage.goto(base+'/app/');await otherPage.locator('.topbar').waitFor();
  const current=await token();await page.locator('details summary').filter({hasText:'修改密碼'}).click();await page.locator('#old-password').fill(password);await page.locator('#new-password').fill('S2-replacement-password-123');await page.locator('#confirm-password').fill('S2-replacement-password-123');await page.locator('#logout-others').check();await page.locator('[data-auth-form=password] button[type=submit]').click();await page.getByRole('status').filter({hasText:'已儲存'}).waitFor();
  assert.equal((await request('/v1/tx',undefined,other.body.token)).status,401);assert.equal((await request('/v1/tx',undefined,current)).status,200);
  await otherPage.reload();await otherPage.locator('#username').waitFor();await otherContext.close();
  const issued=await request('/admin/recovery',{},admin);assert.equal(issued.status,201);await logout();await page.getByRole('button',{name:'使用重設碼',exact:true}).click();await page.locator('#reset-code').fill(issued.body.resetCode);await page.locator('[data-auth-form=reset] button[type=submit]').click();await page.locator('#new-password').waitFor();assert.equal(new URL(page.url()).hash,'#/settings/account');assert.equal((await request('/v1/tx',undefined,await token())).status,403);
  await page.locator('#new-password').fill('S2-reset-password-123');await page.locator('#confirm-password').fill('S2-reset-password-123');await page.locator('[data-auth-form=password] button[type=submit]').click();await page.getByRole('status').filter({hasText:'已儲存'}).waitFor();assert.equal((await request('/v1/tx',undefined,await token())).status,200);await page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);assert.equal((await request('/v1/auth/reset',{resetCode:issued.body.resetCode})).status,401);
  for(let i=0;i<5;i++){const result=await request('/v1/login',{username:'wrong',password:'wrong'});if(result.status===429)break;assert.equal(result.status,401);}
  assert.equal((await request('/v1/login',{username:'owner',password:'S2-replacement-password-123'})).status,429);
  await logout();await page.getByRole('button',{name:'用 passkey 登入',exact:true}).click();await page.locator('.topbar').waitFor();
  await logout();await page.locator('#language-switch').click();await page.getByRole('button',{name:'Log In',exact:true}).waitFor();await shot('login-english');
  await page.evaluate(()=>{PublicKeyCredential.isConditionalMediationAvailable=window.__authConditional;});await page.locator('#language-switch').click();await page.locator('.topbar').waitFor();
  assert.deepEqual(browserErrors,[]);console.log('PASS web-auth-e2e\nSCREENSHOTS\n'+screenshots.join('\n'));
 }
}catch(error){await shot('failure').catch(()=>{});console.error('AUTH FAILURE',screenshots.at(-1));throw error;}finally{await browser.close();}
