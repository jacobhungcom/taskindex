import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw Error('Calendar e2e requires local server');
if(!password)throw Error('Set WEB_PASSWORD');
const unique=`calendar-${Date.now()}-${crypto.randomUUID().slice(0,6)}`,assert=(v,m)=>{if(!v)throw Error(m);};
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date()),compact=day.replaceAll('-',''),shift=n=>{const d=new Date(`${day}T12:00:00+08:00`);d.setUTCDate(d.getUTCDate()+n);return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(d).replaceAll('-','');};
const ev=(uid,lines)=>`BEGIN:VEVENT\r\nUID:${unique}-${uid}\r\nSUMMARY:${unique} ${uid}\r\n${lines.replaceAll('\n','\r\n')}\r\nEND:VEVENT`;
const ics=`BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${[
 ev('all-day',`DTSTART;VALUE=DATE:${compact}\nDTEND;VALUE=DATE:${shift(1)}`),
 ev('normal',`DTSTART;TZID=Asia/Taipei:${compact}T090000\nDURATION:PT1H\nLOCATION:Room A`),
 ev('utc',`DTSTART:${compact}T020000Z\nDURATION:PT1H`),
 ev('new-york',`DTSTART;TZID=America/New_York:${compact}T090000\nDURATION:PT1H`),
 ev('weekly',`DTSTART;TZID=Asia/Taipei:${compact}T130000\nDURATION:PT1H\nRRULE:FREQ=WEEKLY;COUNT=3\nEXDATE;TZID=Asia/Taipei:${shift(7)}T130000`),
 ev('weekly',`RECURRENCE-ID;TZID=Asia/Taipei:${shift(14)}T130000\nDTSTART;TZID=Asia/Taipei:${shift(2)}T140000\nDURATION:PT1H`),
 ev('cancelled',`DTSTART:${compact}T090000\nSTATUS:CANCELLED`),
 ev('multi-all-day',`DTSTART;VALUE=DATE:${shift(-1)}\nDTEND;VALUE=DATE:${shift(2)}`),
 ev('next-day',`DTSTART;TZID=Asia/Taipei:${compact}T230000\nDTEND;TZID=Asia/Taipei:${shift(1)}T010000`),
 ev('cross-day',`DTSTART;TZID=Asia/Taipei:${shift(-1)}T230000\nDTEND;TZID=Asia/Taipei:${compact}T010000`),
].join('\r\n')}\r\nEND:VCALENDAR`;
const benchmark=`BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${Array.from({length:1600},(_,i)=>ev(`bench-${i}`,`DTSTART;TZID=America/New_York:${compact}T090000\nDURATION:PT1H\nDESCRIPTION:${'fake '.repeat(35)}`)).join('\r\n')}\r\nEND:VCALENDAR`;
let requests=0;
const server=createServer((req,res)=>{requests++;res.writeHead(200,{'Content-Type':'text/calendar'});res.end(req.url.includes('benchmark')?benchmark:ics);});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const secretUrl=`http://127.0.0.1:${server.address().port}/${unique}-private.ics`;
const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1280,height:1000},timezoneId:'Asia/Taipei',colorScheme:'light'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang',localStorage.getItem('gtd-lang')??'zh-TW'));
const page=await context.newPage(),errors=[],files=[];page.on('pageerror',e=>errors.push(e.message));
const goto=async hash=>{await page.evaluate(hash=>location.hash=hash,hash);await page.waitForFunction(hash=>location.hash===hash,hash);};
const dateAt=n=>{const raw=shift(n);return `${raw.slice(0,4)}-${raw.slice(4,6)}-${raw.slice(6,8)}`;};
const shortDate=n=>dateAt(n).slice(5).split('-').map(Number).join('/');
const eventTime=name=>page.locator('.ical-event').filter({hasText:`${unique} ${name}`}).first().locator('time');
const checkTimes=async english=>{
 assert(await eventTime('cross-day').textContent()===(english?'Yesterday 23:00 – 01:00':'昨天 23:00 – 01:00'),'previous-day short time');
 assert(await eventTime('next-day').textContent()===(english?'23:00 – Next day 01:00':'23:00 – 隔天 01:00'),'next-day short time');
 assert(await eventTime('multi-all-day').textContent()===(english?`All Day (${shortDate(-1)}–${shortDate(1)})`:`全天（${shortDate(-1)}–${shortDate(1)}）`),'multi-day all-day inclusive dates');
 if((await page.viewportSize()).width>=1000)assert(await page.locator('.ical-event time').evaluateAll(times=>times.every(el=>{const css=getComputedStyle(el);return css.whiteSpace==='nowrap'&&el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().height<parseFloat(css.fontSize)*2;})),'desktop event time wraps or overflows');
};
const checkHeadings=async english=>{
 for(const n of [2,3]){const d=new Date(`${dateAt(n)}T12:00:00+08:00`),expected=english?`${new Intl.DateTimeFormat('en-US',{month:'short',timeZone:'Asia/Taipei'}).format(d)} ${d.getUTCDate()} (${new Intl.DateTimeFormat('en-US',{weekday:'short',timeZone:'Asia/Taipei'}).format(d)})`:`${Number(dateAt(n).slice(5,7))} 月 ${Number(dateAt(n).slice(8))} 日（${'日一二三四五六'[d.getUTCDay()]}）`;await page.locator('.calendar-view-group > h2').filter({hasText:expected}).waitFor();}
 assert(!await page.locator('.calendar-view-group > h2').allTextContents().then(headings=>headings.some(h=>/^\d{4}-\d{2}-\d{2}$/.test(h))),'raw ISO daily heading');
};
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});files.push(path);};
try{
 await page.goto(base+'/app/#/settings/calendars');await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('#ical-add-form').waitFor();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const api=async(path,method='GET',body)=>{const r=await fetch(base+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});assert(r.ok,`API ${method} ${path}: ${r.status}`);return r;};
 for(const [name,color] of [['Personal','#29B3C8'],['Career','#DC4735']]){
  await page.locator('#ical-name').fill(`${unique} ${name}`);await page.locator('#ical-url').fill(secretUrl);await page.locator('#ical-color').selectOption(color);await page.locator('#ical-add-form button[type=submit]').click();await page.locator('.ical-config').filter({hasText:`${unique} ${name}`}).waitFor();
 }
 let calendars=await (await api('/v1/calendars')).json();assert(calendars.length===2,'two calendars');assert(!JSON.stringify(calendars).includes(secretUrl)&&!JSON.stringify(calendars).includes('url'),'metadata exposes URL');assert(!(await page.content()).includes(secretUrl),'HTML exposes stored URL');assert(await page.getByText('已設定',{exact:true}).count()===2,'configured status missing');
 // Replace by pasting a new URL; the stored value must still never be returned.
 await page.locator(`[data-ical-replace="${calendars[0].id}"]`).click();await page.locator('.ical-replace-form input').fill(secretUrl+'?replaced=1');await page.locator('.ical-replace-form button[type=submit]').click();await page.locator('.ical-replace-form').waitFor({state:'detached'});
 await page.locator(`[data-ical-up="${calendars[1].id}"]`).click();await page.waitForFunction(id=>document.querySelector('.ical-config')?.getAttribute('data-calendar-id')===id,calendars[1].id);
 await page.locator(`[data-ical-up="${calendars[0].id}"]`).click();await page.waitForFunction(id=>document.querySelector('.ical-config')?.getAttribute('data-calendar-id')===id,calendars[0].id);await shot('1280-settings');
 // Seed a real task so the screenshot demonstrates events and tasks together.
 await api('/v1/tx','POST',{transactions:[{id:crypto.randomUUID(),hlc:`${Date.now()}.0000.calendar`,parents:[],payload:{v:1,ops:[{op:'create',entity:'task',id:unique,fields:{name:`${unique} task`,location:{kind:'inbox'},dueAt:day+'T16:00'}},{op:'create',entity:'task',id:unique+'-future',fields:{name:`${unique} future task`,location:{kind:'inbox'},dueAt:dateAt(3)+'T16:00'}}]}}]});
 await goto('#/calendar/'+day);await page.locator('.ical-event').filter({hasText:`${unique} normal`}).first().waitFor();await page.locator('.task-row').filter({hasText:`${unique} task`}).waitFor();
 const events=page.locator('.ical-event');assert((await events.first().innerText()).includes('全天'),'all-day first');assert(await page.locator('.ical-event').filter({hasText:`${unique} cancelled`}).count()===0,'cancelled visible');
 assert(await events.count()===16,'expected eight events per calendar');assert((await page.locator('.ical-event').filter({hasText:`${unique} utc`}).first().innerText()).includes('10:00'),'UTC conversion');assert(await page.locator('.ical-event').filter({hasText:'Room A'}).count()===2,'location');assert((await events.first().locator('.ical-dot').getAttribute('style')).includes('#29B3C8'),'calendar color/order');
 await events.filter({hasText:`${unique} normal`}).first().click();assert(!await page.locator('.detail-name').count(),'event opened inspector');await setViewport(page,{width:1280,height:1600});await checkTimes(false);await shot('1280-selected');
 await goto('#/calendar');await page.locator('.calendar-view-group .ical-event').first().waitFor();assert(await page.locator('.ical-events').count()===3,'events-only daily group missing');await setViewport(page,{width:1280,height:1800});await checkTimes(false);await checkHeadings(false);await shot('1280-all');
 await goto('#/calendar/'+day);await setViewport(page,{width:390,height:844});await page.locator('.ical-event').first().waitFor();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile overflow');await checkTimes(false);await shot('390-selected');await setViewport(page,{width:1280,height:1000});
 // Selecting a different month also fetches the required range, never blocks tasks.
 await goto('#/calendar/2027-01-15');await page.locator('.calendar-view-selection').waitFor();await goto('#/calendar/'+day);await page.locator('.ical-event').first().waitFor();
 // Change a calendar's color after adding it; the dot in settings follows.
 await goto('#/settings/calendars');await page.locator(`[data-ical-color="${calendars[1].id}"]`).selectOption('#DB2777');await page.waitForFunction(id=>getComputedStyle(document.querySelector(`[data-calendar-id="${id}"] .ical-dot`)).getPropertyValue('--ical-color').trim().toUpperCase()==='#DB2777'&&document.querySelector(`[data-ical-color="${id}"]`)?.value==='#DB2777',calendars[1].id);console.log('PASS [color] calendar color changed in settings');
 await goto('#/settings/calendars');await page.locator(`[data-ical-toggle="${calendars[1].id}"]`).uncheck();await page.waitForFunction(id=>document.querySelector(`[data-ical-toggle="${id}"]`)?.checked===false,calendars[1].id);await goto('#/calendar/'+day);await page.waitForFunction(()=>document.querySelectorAll('.ical-event').length===8);assert(!await page.locator(`[data-event-ical="${calendars[1].id}"]`).count(),'disabled events visible');
 await goto('#/settings/calendars');await page.evaluate(()=>location.hash='#/settings');await page.locator('#language-switch').click();await page.evaluate(()=>location.hash='#/settings/calendars');await page.getByRole('heading',{name:'Calendars',exact:true}).first().waitFor();await goto('#/calendar/'+day);await page.getByRole('heading',{name:'Events',exact:true}).waitFor();assert((await page.locator('.ical-event').first().innerText()).includes('All Day'),'English all-day');
 await checkTimes(true);await goto('#/calendar');await checkHeadings(true);await checkTimes(true);await goto('#/calendar/'+day);
 assert(requests===2,'15-minute backend feed cache failed');
 for(const c of calendars){await goto('#/settings/calendars');await page.locator(`[data-ical-delete="${c.id}"]`).click();await page.locator('[data-ical-cancel]').click();assert(await page.locator(`[data-calendar-id="${c.id}"]`).count()===1,'cancel deleted calendar');await page.locator(`[data-ical-delete="${c.id}"]`).click();await page.locator(`[data-ical-confirm="${c.id}"]`).click();await page.locator(`[data-calendar-id="${c.id}"]`).waitFor({state:'detached'});}
 await goto('#/calendar/'+day);assert(!await page.locator('.ical-events,.ical-warning').count(),'calendar UI without calendars');assert(!errors.length,errors.join('; '));
 await api('/v1/calendars','POST',{name:`${unique} benchmark`,url:secretUrl+'?benchmark',color:'#29B3C8'});
 const benchCalendar=(await (await api('/v1/calendars')).json())[0],benchResponse=await api(`/v1/calendar-events?from=${day}&to=${day}`),benchEvents=await benchResponse.json();assert(benchEvents.length===1600,'benchmark event count');
 console.log(`CALENDAR DO PERF: ${Buffer.byteLength(benchmark)} bytes, 1600 VEVENT, ${benchResponse.headers.get('Server-Timing')}`);await api('/v1/calendars/'+benchCalendar.id,'DELETE');
 console.log(`PASS web-ical-e2e: private URL CRUD, replacement, rank, cache, calendarView events/tasks, UTC, exceptions, cancelled, enable/delete, English/mobile, short cross-day/all-day times, desktop no-wrap, localized daily headings\nSCREENSHOTS\n${files.join('\n')}`);
}catch(error){const path=join(tmpdir(),`${unique}-failure.png`);await page.screenshot({path,fullPage:true}).catch(()=>{});console.error('FAILURE SCREENSHOT',path);throw error;}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
