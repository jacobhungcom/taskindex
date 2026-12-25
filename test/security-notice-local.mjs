// Local-only curl acceptance check. Starts and stops its own Worker and webhook.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { randomBytes } from 'node:crypto';
const exec=promisify(execFile),base='http://127.0.0.1:8792';
const vars=Object.fromEntries(fs.readFileSync('.dev.vars','utf8').split('\n').filter(l=>l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i),l.slice(i+1).replace(/^['"]|['"]$/g,'')]}));
const received=[],results=[];
const webhook=http.createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;received.push(JSON.parse(raw));res.end('{"ok":true}');});
await new Promise(resolve=>webhook.listen(0,'127.0.0.1',resolve));
const state=fs.mkdtempSync(path.join(os.tmpdir(),'gtd-security-proof-')),log=fs.openSync(path.join(state,'wrangler.log'),'w');
const worker=spawn('./node_modules/.bin/wrangler',['dev','--local','--ip','127.0.0.1','--port','8792','--inspector-port','18792','--persist-to',state,'--var','ALLOW_HTTP_NOTIFY:1','--show-interactive-dev-session=false'],{stdio:['ignore',log,log]});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function call(route,body,token,ip='1.2.3.4'){
 const args=['--fail-with-body','--silent','--show-error','--max-time','10',base+route,'-H','Content-Type: application/json','-H','User-Agent: Chrome/1 Mac','-H','CF-Connecting-IP: '+ip];
 if(token)args.push('-H','Authorization: Bearer '+token);
 if(body!==undefined)args.push('-X',route==='/v1/notifications'?'PUT':'POST','--data-binary','@-');
 const child=execFile('curl',args,{maxBuffer:1024*1024},()=>{});
 child.stdin.end(body===undefined?'':JSON.stringify(body));
 const stdout=await new Promise((resolve,reject)=>{let out='',err='';child.stdout.on('data',c=>out+=c);child.stderr.on('data',c=>err+=c);child.on('exit',code=>code===0?resolve(out):reject(new Error(err+out)));child.on('error',reject);});
 return JSON.parse(stdout);
}
try{
 let ready=false;for(let i=0;i<100;i++){try{await exec('curl',['-sf',base+'/health']);ready=true;break;}catch{await pause(250);}}
 assert(ready,'local Worker ready');
 const seed=await call('/admin/tokens',{userId:'me',kind:'device',name:'setup'},vars.ADMIN_TOKEN);
 await call('/v1/notifications',{url:`http://127.0.0.1:${webhook.address().port}/webhook`,key:'local-test-key',enabled:true,quiet:{enabled:true,start:'00:00',end:'23:59'}},seed.token);
 const key=randomBytes(32).toString('base64url');
 async function scenario(name,actions,expected){
  const before=received.length;let token=seed.token;
  for(const action of actions){const reply=await action();if(reply.token)token=reply.token;}
  await pause(500);const notices=received.slice(before);assert.equal(notices.length,expected,name);
  const events=await call('/v1/account/events',undefined,token);
  results.push({scenario:name,webhookCount:notices.length,webhooks:notices,events:events.map(({seq,type,method,ip,country,region,city,network,description})=>({seq,type,method,ip,country,region,city,network,description}))});
 }
 const login=deviceKey=>call('/v1/login',{username:'owner',password:vars.WEB_PASSWORD,name:'proof browser',...(deviceKey?{deviceKey}:{})});
 await scenario('a new marker',[()=>login(key)],1);
 await scenario('b same marker',[()=>login(key)],0);
 await scenario('c no marker twice',[()=>login(),()=>login()],1);
 await scenario('d admin device',[()=>call('/admin/tokens',{userId:'me',kind:'device',name:'temporary proof'},vars.ADMIN_TOKEN)],1);
 const admin=received.at(-1);assert.equal(admin.event.type,'admin_token_created');assert(admin.text.includes('管理員建立：temporary proof'));
 const browser=await chromium.launch({headless:true});
 let webDeviceKey;
 try{
  const context=await browser.newContext();await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
  const page=await context.newPage(),loginBodies=[];
  page.on('request',r=>{if(r.url()===base+'/v1/login')loginBodies.push(r.postDataJSON());});
  async function webLogin(){await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(vars.WEB_PASSWORD);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();}
  await page.goto(base+'/app/');await webLogin();
  const key=await page.evaluate(()=>localStorage.getItem('gtd-device-key'));assert.equal(Buffer.from(key,'base64url').length,32);assert.equal(key.length,43);
  await page.reload();await page.locator('.topbar').waitFor();assert.equal(await page.evaluate(()=>localStorage.getItem('gtd-device-key')),key);
  await page.evaluate(()=>location.hash='#/settings');await page.locator('#logout').click();await page.locator('#confirm-logout').click();await page.getByLabel('密碼',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('gtd-device-key')),key);await webLogin();
  assert.equal(loginBodies.length,2);assert(loginBodies.every(b=>b.deviceKey===key));
  webDeviceKey={bytes:32,stableAcrossReload:true,stableAcrossLogout:true,loginBodyStable:true};
 }finally{await browser.close();}
 fs.writeFileSync(path.join(os.tmpdir(),'gtd-security-proof.json'),JSON.stringify({state,results,webDeviceKey},null,2));
 console.log(JSON.stringify({state,counts:results.map(r=>[r.scenario,r.webhookCount]),proof:path.join(os.tmpdir(),'gtd-security-proof.json')}));
}finally{
 worker.kill('SIGTERM');await new Promise(resolve=>worker.once('exit',resolve));webhook.close();fs.closeSync(log);
}
