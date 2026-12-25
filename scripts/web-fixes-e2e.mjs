import './local-only.mjs';
import { chromium } from 'playwright';
const base=process.env.BASE_URL??'http://127.0.0.1:8787';
if(!['localhost','127.0.0.1'].includes(new URL(base).hostname))throw new Error('Local server required');
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1280,height:900}});
await context.addInitScript(()=>localStorage.setItem('gtd-lang','zh-TW'));
const page=await context.newPage();page.setDefaultTimeout(10000);
const unique=`fixes-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const assert=(ok,message)=>{if(!ok)throw new Error(message);};
try{
 await page.goto(`${base}/app/`);await page.getByLabel('帳號',{exact:true}).fill('owner');await page.getByLabel('密碼',{exact:true}).fill(process.env.WEB_PASSWORD);await page.getByRole('button',{name:'登入',exact:true}).click();await page.locator('.topbar').waitFor();
 // Simulate an IME session interrupted by navigation without compositionend.
 await page.locator('.quick-trigger').click();await page.locator('#new-task').fill(`${unique} draft`);
 await page.locator('#new-task').dispatchEvent('compositionstart',{data:'注'});
 await page.locator('[data-view="flagged"]').click();
 await page.locator('[data-view="inbox"]').click();await page.locator('.quick-trigger').click();
 await page.waitForFunction(()=>document.activeElement?.id==='new-task');
 assert(await page.locator('#new-task').inputValue()==='','navigation must cancel unfinished creation');
 await page.locator('#new-task').fill(`${unique} recovered`);await page.locator('#new-task').press('Enter');
 await page.locator('.task-row').filter({hasText:`${unique} recovered`}).waitFor();
 // Ordinary Latin drafts must also cancel cleanly, and opening from search must work.
 await page.locator('#new-task').fill(`${unique} latin draft`);await page.locator('[data-view="flagged"]').click();await page.locator('[data-view="inbox"]').click();
 await page.locator('.quick-trigger').click();assert(await page.locator('#new-task').inputValue()==='','Latin draft leaked across views');
 await page.locator('#search').fill(unique);await page.locator('#search').blur();await page.keyboard.press('n');
 await page.waitForFunction(()=>document.activeElement?.id==='new-task');
 console.log('PASS web-fixes-e2e: interrupted IME, navigation cancellation, reopening New Action from search');
 await page.keyboard.press('Escape');
 const token=await page.evaluate(()=>localStorage.getItem('gtd-web-token'));
 const project=`${unique}-project`,parent=`${unique}-parent`,child=`${unique}-child`,next=`${unique}-next`;
 const response=await fetch(`${base}/v1/tx`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({transactions:[{id:crypto.randomUUID(),parents:[],hlc:`${Date.now()}.0000.fixes`,payload:{v:1,ops:[
  {op:'create',entity:'project',id:project,fields:{name:project,kind:'parallel',status:'active'}},
  ...[[parent,{kind:'project',id:project}],[child,{kind:'task',id:parent}],[next,{kind:'task',id:parent}]].map(([id,location])=>({op:'create',entity:'task',id,fields:{name:id,location}}))
 ]}}]})});assert(response.ok,'sibling fixture failed');
 await page.goto(`${base}/app/#/project/${project}`);
 const row=id=>page.locator(`[data-row="${id}"]`);
 await row(child).waitFor();await row(child).locator('.task-open').click();await page.keyboard.press('Enter');
 await page.waitForFunction(()=>document.activeElement?.id==='new-task');
 assert(await page.locator('#new-task-form').evaluate((el,id)=>el.previousElementSibling?.dataset.row===id,child),'sibling editor must appear below selected row');
 await page.locator('#new-task').fill(`${unique} sibling`);await page.locator('#new-task').press('Enter');
 const added=page.locator('.task-row').filter({hasText:`${unique} sibling`});await added.waitFor();const addedId=await added.getAttribute('data-row');
 assert(JSON.stringify(await page.locator('.task-row').evaluateAll(els=>els.map(el=>el.dataset.row)))===JSON.stringify([parent,child,addedId,next]),'sibling must be inserted between existing children, including legacy ranks');
 assert(await added.evaluate(el=>el.style.getPropertyValue('--task-depth'))==='1','new task must have sibling depth');
 await added.locator('.task-open').click();await page.keyboard.press('Enter');await page.locator('#new-task').fill('cancel me');await page.keyboard.press('Escape');
 assert(await page.locator('.task-row').count()===4,'cancel must not create an empty task');
 await row(next).locator('.task-open').click();await page.keyboard.press('Enter');await page.locator('#new-task').fill(`${unique} last`);await page.locator('#new-task').press('Enter');
 await page.locator('.task-row').filter({hasText:`${unique} last`}).waitFor();
 assert((await page.locator('.task-row').allTextContents()).at(-1).includes(`${unique} last`),'last sibling appended');
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('gtd-web-pending')||'[]').length===0&&document.body.dataset.syncing!=='true');
 await page.reload();await added.waitFor();assert(await page.locator('.task-row').count()===5,'sibling persistence');
 // Native Enter on other row buttons still activates the button.
 await added.locator('[data-row-flag]').focus();await page.keyboard.press('Enter');
 await page.waitForFunction(id=>document.querySelector(`[data-row-flag="${id}"]`)?.getAttribute('aria-pressed')==='true',addedId);
 await added.locator('[data-row-edit]').click();await page.locator('#detail-name').fill(`${unique} renamed`);await page.locator('#detail-name').press('Enter');await page.locator('#detail-name').blur();
 await row(addedId).locator('strong').filter({hasText:`${unique} renamed`}).waitFor();assert(await page.locator('.task-row').count()===5,'Enter while editing name must not create a sibling');
 await page.keyboard.press('?');await page.locator('[data-shortcut="newSibling"]').waitFor();await page.keyboard.press('Escape');
 console.log('PASS web-fixes-e2e: Enter inserts nested siblings in order, legacy ranks, cancel, last sibling, persistence, native buttons and help');

}finally{await browser.close();}
