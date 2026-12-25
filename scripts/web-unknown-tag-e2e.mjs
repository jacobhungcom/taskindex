import './local-only.mjs';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { chromium } from 'playwright';
const base=process.env.BASE_URL??'http://127.0.0.1:8793';
if(!['localhost','127.0.0.1','[::1]'].includes(new URL(base).hostname))throw Error('Local server required');
const unique=`unknown-tag-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,id=n=>`${unique}-${n}`;
const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
const request=async(path,method,token,body)=>{const r=await fetch(base+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});assert(r.ok,`${path}: ${r.status}`);return r.json();};
const device=await request('/admin/tokens','POST',process.env.ADMIN_TOKEN,{kind:'device',name:unique,userId:'me'});
const ai=await request('/admin/tokens','POST',process.env.ADMIN_TOKEN,{kind:'ai',name:unique,userId:'me'});
const log=()=>request('/v1/tx?after=0&limit=500','GET',device.token);
const client=new Client({name:unique,version:'1'});
let browser;
try{
 await client.connect(new StreamableHTTPClientTransport(new URL(base+'/mcp'),{requestInit:{headers:{Authorization:`Bearer ${ai.token}`}}}));
 const before=await log();
 const bad=await client.callTool({name:'create_task',arguments:{name:unique,tags:['Agent']}});
 assert(bad.isError&&JSON.stringify(bad).includes('Unknown tag id: Agent'),'MCP did not reject tag name');
 assert((await log()).head===before.head,'Rejected MCP write appended a transaction');
 console.log('PASS live local MCP rejects Agent without adding a transaction');
 await request('/v1/tx','POST',device.token,{transactions:[{id:id('tx'),parents:[],hlc:`${Date.now()}.0000.unknown-tag`,payload:{v:1,ops:[
  {op:'create',entity:'task',id:id('task'),fields:{name:unique,location:{kind:'inbox'}}},
  {op:'create',entity:'tag',id:id('valid'),fields:{name:id('valid')}},
  {op:'create',entity:'tag',id:id('deleted'),fields:{name:id('deleted')}},
  {op:'delete',entity:'tag',id:id('deleted')},
  ...['missing','deleted','valid'].map(n=>({op:'tagAdd',taskId:id('task'),tagId:id(n)}))
 ]}}]});
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage();const errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
 await page.goto(base+'/app/');await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(process.env.WEB_PASSWORD);await page.getByRole('button',{name:'登入',exact:true}).click();
 const row=page.locator(`[data-row="${id('task')}"]`);await row.waitFor();
 await row.locator('[data-row-edit]').click();
  await page.locator('#detail-name').waitFor();
  for(const scope of [row,page.locator('.inspector-tags')]){
   assert(await scope.locator('[data-tag-chip]').count()===1,'Unknown/deleted tag was rendered');
   assert((await scope.textContent()).includes(id('valid')),'Valid tag missing');
   assert(!(await scope.textContent()).includes('Untitled'),'Untitled chip rendered');
  }
  await page.locator('#detail-name').fill(unique+' edited');await page.locator('#detail-note').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);
  await page.locator(`[data-remove-tag="${id('valid')}"]`).click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);
  await page.reload();await page.locator('#detail-name').waitFor();
  assert(await page.locator('#detail-name').inputValue()===unique+' edited','Edit not persisted');
  assert(await page.locator('.inspector-tags [data-tag-chip]').count()===0,'Tag removal not persisted');
  assert(errors.length===0,`Console errors: ${JSON.stringify(errors)}`);
  console.log('PASS web-unknown-tag-e2e: missing/deleted tags hidden, inspector opens, edit/removal persisted, no console errors');
}finally{await browser?.close();await client.close();}
