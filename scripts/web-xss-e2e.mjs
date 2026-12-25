import './local-only.mjs';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost'].includes(new URL(base).hostname)||!password)throw Error('Local server and WEB_PASSWORD required');
const unique=`xss-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,short=unique.slice(-6);
const payloads=['<img src=x onerror=window.__xss=1>','"><svg onload=window.__xss=1>','javascript:window.__xss=1','</textarea><script>window.__xss=1</script>'];
const assert=(v,m)=>{if(!v)throw Error(m);},id=(kind,i=0)=>`${unique}-${kind}-${i}`,name=i=>`X${short}-${i} ${payloads[i]}`;
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date()),compact=day.replaceAll('-','');
const icalEscape=s=>s.replaceAll('\\','\\\\').replaceAll(';','\\;').replaceAll(',','\\,');
const feed=`BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${payloads.map((p,i)=>`BEGIN:VEVENT\r\nUID:${id('event',i)}\r\nDTSTART;TZID=Asia/Taipei:${compact}T090000\r\nDURATION:PT1H\r\nSUMMARY:${icalEscape(name(i))}\r\nLOCATION:${icalEscape(p)}\r\nEND:VEVENT`).join('\r\n')}\r\nEND:VCALENDAR`;
let webhook=payloads[0];
const server=createServer((req,res)=>{res.writeHead(200,{'Content-Type':req.url.startsWith('/feed')?'text/calendar':'text/plain'});res.end(req.url.startsWith('/feed')?feed:webhook);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1000},timezoneId:'Asia/Taipei'});
const evidence={unique,views:[],checks:[],csp:[],consoleErrors:[],pageErrors:[],websockets:[],manifest:null,headers:null};
await context.exposeBinding('__reportSecurity',(_source,kind,value)=>{evidence[kind].push(value);});
await context.addInitScript(()=>{
 localStorage.setItem('gtd-lang','zh-TW');
 document.addEventListener('securitypolicyviolation',e=>window.__reportSecurity('csp',{directive:e.effectiveDirective,blocked:e.blockedURI}));
 const scan=node=>{if(!(node instanceof Element))return;for(const el of [node,...node.querySelectorAll('*')]){
  if([...el.attributes].some(a=>/^on/i.test(a.name))||el.matches('script:not([src])')||el.matches('a[href^="javascript:"],a[href^="data:"],a[href^="vbscript:"]'))window.__reportSecurity('checks',{unsafe:el.outerHTML.slice(0,500)});
 }};
 new MutationObserver(changes=>{for(const c of changes){if(c.type==='attributes')scan(c.target);for(const node of c.addedNodes)scan(node);}}).observe(document,{subtree:true,childList:true,attributes:true});
});
const page=await context.newPage();page.on('console',m=>{if(m.type()==='error')evidence.consoleErrors.push(m.text());});page.on('pageerror',e=>evidence.pageErrors.push(e.message));page.on('websocket',ws=>evidence.websockets.push(ws.url().replace(/ticket=.*/,'ticket=[redacted]')));
let token;
const api=async(path,method='GET',body)=>{const r=await fetch(base+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});assert(r.ok,`${method} ${path}: ${r.status} ${await (!r.ok?r.text():Promise.resolve(''))}`);return r;};
const stable=()=>page.waitForFunction(()=>document.body.dataset.sync==='live'&&document.body.dataset.syncing!=='true'&&JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);
const safe=async(label)=>{
 assert(await page.evaluate(()=>typeof window.__xss==='undefined'),`${label}: script executed`);
 assert(await page.locator('[onerror],[onload],script:not([src]),a[href^="javascript:"],a[href^="data:"],a[href^="vbscript:"]').count()===0,`${label}: active DOM injection`);
 evidence.checks.push({label,safe:true});
};
const text=async(selector,value,label=selector)=>{await page.waitForFunction(({selector,value})=>[...document.querySelectorAll(selector)].some(e=>(e.matches('input,textarea,select')?e.value:e.textContent).includes(value)),{selector,value});await safe(label);};
const goto=async(hash,selector='.topbar')=>{await page.evaluate(h=>location.hash=h,hash);await page.locator(selector).first().waitFor();await stable();evidence.views.push(hash);await safe(hash);};
// Calendar rows are virtual too; search the scroll viewport without assuming all rows exist.
const seekTimeline=async selector=>{
 await page.locator('.timeline-scroll').evaluate(el=>{el.scrollTop=0;});
 for(let step=0;step<200;step++){
  const result=await page.evaluate(async selector=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const scroll=document.querySelector('.timeline-scroll'),found=document.querySelector(selector);if(found)return 'found';if(scroll.scrollTop+scroll.clientHeight>=scroll.scrollHeight-1)return 'end';scroll.scrollTop+=Math.max(36,scroll.clientHeight-100);return 'next';},selector);
  if(result==='found')return;if(result==='end')break;
 }
 throw Error('Virtual timeline row not found: '+selector);
};
const append=async(ops,parents=[],suffix=crypto.randomUUID(),offset=0)=>{const tx=id(suffix);await api('/v1/tx','POST',{transactions:[{id:tx,parents,hlc:`${Date.now()+offset}.0000.xss`,payload:{v:1,ops}}]});return tx;};
try{
 const initial=await page.goto(base+'/app/');evidence.headers=await initial.allHeaders();assert(evidence.headers['content-security-policy']?.includes("script-src 'self'"),'CSP missing');
 await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();await stable();token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const ops=[];
 for(let i=0;i<payloads.length;i++){
  const p=payloads[i];ops.push(
   {op:'create',entity:'folder',id:id('folder',i),fields:{name:name(i)}},
   {op:'create',entity:'project',id:id('project',i),fields:{name:name(i),note:p,folderId:id('folder',i)}},
   {op:'create',entity:'tag',id:id('tag',i),fields:{name:name(i),note:p,place:{address:p}}},
   {op:'create',entity:'perspective',id:id('perspective',i),fields:{name:name(i),icon:'list',color:'#29B3C8',rules:{match:'all',conditions:[{type:'text',value:short},{type:'availability',value:'remaining'}]},display:{group:'project',layout:'outline'}}});
  for(const kind of ['inbox','dated','unscheduled','deleted']){
   const taskId=id(kind,i);ops.push({op:'create',entity:'task',id:taskId,fields:{name:name(i),note:p,location:kind==='inbox'||kind==='deleted'?{kind:'inbox'}:{kind:'project',id:id('project',i)},...(kind==='dated'?{dueAt:day+'T17:00',plannedAt:day+'T08:00'}:{})}},{op:'tagAdd',taskId,tagId:id('tag',i)});
   if(kind==='deleted')ops.push({op:'delete',entity:'task',id:taskId});
  }
 }
 // The conflict sits on its own task: editing a conflicted field later settles the conflict (state.ts settle).
 ops.push({op:'create',entity:'task',id:id('conflict'),fields:{name:name(0),location:{kind:'inbox'}}});
 const root=await append(ops);await append([{op:'set',entity:'task',id:id('conflict'),field:'note',value:payloads.join('\n')}],[root],'conflict-a',1000);await append([{op:'set',entity:'task',id:id('conflict'),field:'note',value:payloads.slice().reverse().join('\n')}],[root],'conflict-b',2000);
 for(let i=0;i<payloads.length;i++)await api('/v1/calendars','POST',{name:name(i),url:origin+'/feed/'+i,color:'#29B3C8'});
 await api('/v1/notifications','PUT',{url:origin+'/webhook',key:'xss-local-key',enabled:false,quiet:{enabled:false,start:'23:00',end:'07:00'}});
 await page.reload();await stable();
 for(let i=0;i<payloads.length;i++){
  const p=payloads[i];
  await goto(`#/inbox/task/${id('inbox',i)}`);await text(`[data-row="${id('inbox',i)}"] strong`,name(i),'inbox task');await text('#detail-name',name(i),'inspector name');await text('#detail-note',p,'inspector note');
  if(i===0){for(const scheme of ['javascript:window.__xss=1','data:text/html,<script>window.__xss=1</script>','vbscript:window.__xss=1']){await page.locator('#detail-note').fill(scheme);await page.locator('#detail-note').blur();await stable();assert(await page.locator('.note-link').count()===0,`unsafe note scheme ${scheme}`);await safe('note URL scheme');}}
  await page.locator('#expand-detail').click();await page.locator('.focus-inspector').waitFor();await text('#detail-name',name(i),'focus inspector');await safe('focus note');await page.locator('#collapse-detail').click();
  await goto(`#/project/${id('project',i)}`);await text('.breadcrumb',name(i),'project breadcrumb');await text('.task-row strong',name(i),'project tasks');await page.locator('#entity-info').click();await text('#entity-name',name(i),'project name attribute');
  await goto(`#/folder/${id('folder',i)}`);await text('.breadcrumb',name(i),'folder breadcrumb');await text('.folder-task-group',name(i),'folder group');await page.locator('#entity-info').click();await text('#entity-name',name(i),'folder name attribute');
  await goto(`#/tag/${id('tag',i)}`);await text('.breadcrumb',name(i),'tag breadcrumb');await page.locator('#entity-info').click();await text('#entity-name',name(i),'tag name');await text('#tag-note',p,'tag note');await text('#tag-address',p,'tag address');
  await goto(`#/views/${id('perspective',i)}`);await text('.breadcrumb',name(i),'perspective name');await text('.task-row strong',name(i),'perspective tasks');await page.locator('#entity-info').click();await text('#entity-name',name(i),'perspective name attribute');await page.locator(`[data-edit-perspective="${id('perspective',i)}"]`).click();await text('#perspective-name',name(i),'perspective editor');await page.locator('#cancel-perspective').click();
  await goto('#/inbox');await page.locator('#search').fill(p);await text('#search',p,'search query');await text('.task-row strong',name(i),'search results');await page.locator('#search').fill('');
  await goto(`#/inbox/task/${id('inbox',i)}`);await page.locator(`[data-delete="${id('inbox',i)}"]`).click();await text('.toast',name(i),'delete toast');await safe('toast');
 }
 await goto('#/calendar/'+day);for(let i=0;i<payloads.length;i++){await text('.ical-event',name(i),'iCal title');await text('.ical-event small',payloads[i],'iCal location');await text('.task-row strong',name(i),'calendarView task');}
 const calendars=await (await api('/v1/calendars')).json();
 await goto('#/timeline');for(let i=0;i<payloads.length;i++){
  const taskSelector=`[data-timeline-task="${id('dated',i)}"]`;
  await goto(`#/timeline/task/${id('dated',i)}`,taskSelector);
  await text(taskSelector+' .timeline-name',name(i),'timeline task');
  const calendar=calendars.find(c=>c.name===name(i));assert(calendar,'XSS calendar missing');
  const calendarSelector=`[data-timeline-ical="${calendar.id}"]`;await seekTimeline(calendarSelector);
  await text(calendarSelector+' .timeline-event',name(i),'timeline iCal');
 }
 if(await page.locator('.timeline-tray-rail').count())await page.locator('#timeline-tray-toggle').click();for(let i=0;i<payloads.length;i++)await text(`[data-tray-task="${id('unscheduled',i)}"]`,name(i),'unscheduled task');
 await goto('#/settings/calendars');for(let i=0;i<payloads.length;i++)await text('.ical-config strong',name(i),'calendar settings');await goto('#/settings/notifications');for(let i=0;i<payloads.length;i++){webhook=payloads[i];await page.locator('#notification-test').click();await text('#notification-result',payloads[i],'webhook response');}
 await goto('#/deleted');for(let i=0;i<payloads.length;i++)await text(`[data-row="${id('deleted',i)}"]`,name(i),'deleted task');
 await goto('#/conflicts');for(const p of payloads)await text('.conflict',p,'conflict values');
 // Real WebSocket notification must update an open view under the enforced CSP.
 await goto('#/inbox');const liveName=unique+' live';await append([{op:'create',entity:'task',id:id('live'),fields:{name:liveName,location:{kind:'inbox'}}}]);await text(`[data-row="${id('live')}"]`,liveName,'WebSocket update');assert(evidence.websockets.length>0,'no WebSocket opened');
 evidence.manifest=await page.evaluate(async()=>{const link=document.querySelector('link[rel="manifest"]');const r=await fetch(link.href);return {status:r.status,type:r.headers.get('Content-Type'),body:await r.json()};});assert(evidence.manifest.status===200&&evidence.manifest.body.icons.length>0,'manifest failed');
 await page.evaluate(async()=>{for(const src of ['data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>'),URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'],{type:'image/svg+xml'}))]){await new Promise((resolve,reject)=>{const img=new Image();img.onload=resolve;img.onerror=reject;img.src=src;});}});
 await safe('final');assert(!evidence.csp.length,JSON.stringify(evidence.csp));assert(!evidence.consoleErrors.length,JSON.stringify(evidence.consoleErrors));assert(!evidence.pageErrors.length,JSON.stringify(evidence.pageErrors));assert(!evidence.checks.some(c=>c.unsafe),JSON.stringify(evidence.checks.filter(c=>c.unsafe)));
 const path=join(tmpdir(),unique+'-evidence.json');await writeFile(path,JSON.stringify(evidence,null,2));console.log(`PASS web-xss-e2e: ${evidence.checks.length} checks, ${evidence.views.length} views, 4 payloads; CSP violations=0 console errors=0; WebSocket, manifest, data/blob images\nEVIDENCE ${path}`);
}catch(error){const path=join(tmpdir(),unique+'-failure.json');await writeFile(path,JSON.stringify(evidence,null,2));await page.screenshot({path:join(tmpdir(),unique+'-failure.png'),fullPage:true}).catch(()=>{});console.error('XSS FAILURE EVIDENCE',path);throw error;}finally{await browser.close();await new Promise(r=>server.close(r));}
