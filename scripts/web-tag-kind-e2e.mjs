import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base=process.env.BASE_URL??'http://127.0.0.1:8787',password=process.env.WEB_PASSWORD;
if(!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname))throw new Error('Tag kind e2e requires a local server');
if(!password)throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique=`tag-kind-${Date.now().toString(36)}-${crypto.randomUUID().slice(0,4)}`,id=name=>`${unique}-${name}`;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:'light',reducedMotion:'reduce'});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage(),screenshots=[];
const symbol=(scope,name)=>scope.locator(`.tag-symbol[data-tag-id="${id(name)}"]`);
const side=name=>symbol(page.locator('.sidebar'),name);
const row=()=>page.locator(`[data-row="${id('task')}"]`);
const editor=()=>page.locator('.entity-inspector');
const nav=async(name,info=false)=>{await page.evaluate(hash=>location.hash=hash,name==='inbox'?'#/inbox':`#/tag/${id(name)}`);await page.locator('.topbar').waitFor();if(info){if(await page.locator('#entity-info').getAttribute('aria-pressed')!=='true')await page.locator('#entity-info').click();await editor().waitFor();}};
// render() replaces the DOM after each pull, so re-query each poll instead of marking one element.
const kind=async(scope,name,value,glyph)=>{for(let i=0;i<100;i++){const got=await symbol(scope,name).first().evaluate(el=>[el.dataset.tagKind,el.dataset.tagIcon]).catch(()=>null);if(got&&got[0]===value&&(!glyph||got[1]===glyph))return;await page.waitForTimeout(100);}throw new Error(`tag ${name} kind is not ${value}/${glyph}`);};
const set=async value=>{await editor().locator('#tag-kind-select').selectOption(value);await page.waitForFunction(v=>document.querySelector('#tag-kind-select')?.value===v,value);};
const stable=async()=>page.waitForFunction(()=>JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0);
const shot=async name=>{const path=join(tmpdir(),`${unique}-${name}.png`);await page.screenshot({path,fullPage:true});screenshots.push(path);};
// Check actual rendered icon colours against their opaque surface in both themes.
const contrast=async()=>assert(await page.locator('.tag-symbol').evaluateAll(els=>{
 const rgb=text=>text.match(/[\d.]+/g).slice(0,3).map(Number);
 const luminance=rgb=>rgb.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
 return els.filter(el=>el.getBoundingClientRect().width).every(el=>{let p=el,bg;while(p){bg=getComputedStyle(p).backgroundColor;if(bg!=='rgba(0, 0, 0, 0)'&&!bg.startsWith('rgba('))break;p=p.parentElement;}const a=luminance(rgb(getComputedStyle(el.querySelector('svg')).color)),b=luminance(rgb(bg||'rgb(255,255,255)'));return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=3;});
}),'tag icon contrast below 3:1');
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(password);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const create=(entity,name,fields={})=>({op:'create',entity,id:id(name),fields:{name:`${unique} ${name}`,...fields}});
 const ops=[create('tag','People',{kind:'person'}),create('tag','ACME',{parentId:id('People')}),create('tag','個人',{parentId:id('ACME')}),
 create('tag','Locations',{kind:'place'}),create('tag','住家',{parentId:id('Locations')}),create('tag','一般'),
 create('task','task',{location:{kind:'inbox'}}),...['個人','住家','一般'].map(name=>({op:'tagAdd',taskId:id('task'),tagId:id(name)}))];
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.tag-kind`,payload:{v:1,ops}}]})});
 assert(response.ok,`fixture ${response.status}: ${await response.text()}`);
 await page.reload();await page.locator('.topbar').waitFor();await page.locator('[data-library="tags"]').click();
 for(const [name,value,glyph] of [['People','person','people'],['ACME','person','people'],['個人','person','person'],['Locations','place','pin'],['住家','place','pin'],['一般','general','tag']])await kind(page.locator('.sidebar'),name,value,glyph);
 await nav('個人',true);await editor().getByText(`沿用上層「${unique} ACME」（人物）`,{exact:true}).waitFor();
 await kind(editor(),'個人','person','person');
 await set('place');await editor().getByText('個別設定',{exact:true}).waitFor();await kind(page.locator('.sidebar'),'個人','place','pin');await stable();
 await page.reload();await page.locator('#entity-info').click();await page.waitForFunction(()=>document.querySelector('#tag-kind-select')?.value==='place');
 await editor().getByRole('button',{name:'沿用上層',exact:true}).click();await kind(editor(),'個人','person','person');assert(await editor().locator('[data-tag-inherit]').count()===0,'inherited tag shows reset');await stable();
 const log=await fetch(`${base}/v1/tx?after=0&limit=500`,{headers:{Authorization:`Bearer ${token}`}}).then(r=>r.json());
 assert(log.transactions.some(tx=>tx.payload.ops.some(op=>op.op==='set'&&op.id===id('個人')&&op.field==='kind'&&op.value===null)),'inherit did not persist kind:null');
 await nav('ACME',true);await set('place');await kind(page.locator('.sidebar'),'個人','place','pin');await editor().getByRole('button',{name:'沿用上層',exact:true}).click();await kind(page.locator('.sidebar'),'個人','person','person');
 await nav('People',true);assert(await editor().locator('[data-tag-inherit]').count()===0,'root offers parent inheritance');
 await nav('一般',true);await editor().locator('.tag-kind-note').filter({hasText:'預設：一般'}).waitFor();assert(await editor().locator('[data-tag-inherit]').count()===0,'default root offers reset');await set('general');await editor().getByText('個別設定',{exact:true}).waitFor();
 await nav('inbox');await row().waitFor();
 for(const [name,value,glyph] of [['個人','person','person'],['住家','place','pin'],['一般','general','tag']])await kind(row(),name,value,glyph);
 await row().locator('[data-row-edit]').click();
 for(const [name,value,glyph] of [['個人','person','person'],['住家','place','pin'],['一般','general','tag']])await kind(page.locator('.inspector-tags'),name,value,glyph);
 await contrast();await shot('light-chips');
 await nav('個人',true);await contrast();await shot('light-editor');
 await page.emulateMedia({colorScheme:'dark'});await contrast();await shot('dark-editor');
 await switchLanguage();await editor().getByRole('group',{name:'Type',exact:true}).waitFor();
 for(const label of ['General','Person','Place'])await editor().getByRole('option',{name:label,exact:true}).waitFor({state:'attached'});
 await editor().getByText(`Inheriting from “${unique} ACME”（Person）`,{exact:true}).waitFor();
 await set('general');await editor().getByText('Individually set',{exact:true}).waitFor();await editor().getByRole('button',{name:'Use parent type',exact:true}).click();await kind(editor(),'個人','person','person');
 await switchLanguage();
 await setViewport(page,{width:390,height:844});await page.waitForTimeout(200);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile page overflows');
 assert(await editor().locator('.tag-kind-choice').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth;}),'mobile segments overflow');
 await shot('mobile-dark');await page.emulateMedia({colorScheme:'light'});await shot('mobile-light');
 console.log(`PASS web-tag-kind-e2e: sidebar, group/person/pin icons, inheritance, override, reset null, root defaults, chips, inspector, persistence, contrast, translations, dark/mobile\nSCREENSHOTS\n${screenshots.join('\n')}`);
}catch(error){const path=join(tmpdir(),`${unique}-failure.png`);await page.screenshot({path,fullPage:true}).catch(()=>{});console.error('FAILURE SCREENSHOT',path);throw error;}finally{await browser.close();}

// Language moved to Settings; return to the same view/task for the original assertions.
async function switchLanguage(){
 const previousHash=await page.evaluate(()=>location.hash),infoOpen=await page.locator('#entity-info[aria-pressed="true"]').count()>0;
 await page.evaluate(()=>location.hash='#/settings');
 await page.locator('#language-switch').click();
 if(previousHash!=='#/settings'){
  await page.evaluate(hash=>location.hash=hash,previousHash);
  await page.locator('.settings-page').waitFor({state:'detached'});if(infoOpen)await page.locator('#entity-info').click();
 }
}
