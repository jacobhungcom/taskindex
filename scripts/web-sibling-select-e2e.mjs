import './local-only.mjs';
// An action added after a selected one (Enter on the row) becomes the selection, so ] indents the new one;
// Escape out of the input, then Escape again, leaves no row selected (and ] does nothing).
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8787';
const password = process.env.WEB_PASSWORD;
if (!password) throw new Error('Set WEB_PASSWORD from .dev.vars');
const unique = `sibling-${Date.now()}-${crypto.randomUUID().slice(0,6)}`;
const bundled = await build({ entryPoints:['src/core/state.ts'], bundle:true, platform:'node', format:'esm', write:false });
const { replay } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString('base64')}`);
const check = (condition, message) => { if (!condition) throw new Error(message); };
const browser = await chromium.launch({ headless:true });
const context = await browser.newContext({ viewport:{width:1280,height:900},colorScheme:'light' });
await context.addInitScript(() => localStorage.setItem('gtd-lang','zh-TW'));
const page = await context.newPage();
const serverState = async () => { const token = await page.evaluate(()=>localStorage.getItem('gtd-web-token')); let after=0, all=[]; for (;;) { const response=await fetch(`${base}/v1/tx?after=${after}&limit=500`,{headers:{Authorization:`Bearer ${token}`}}); check(response.ok,`pull ${response.status}`); const body=await response.json(); all.push(...body.transactions); if(!body.hasMore)break; after=body.transactions.at(-1).seq; } return replay(all); };
const waitState = async (predicate,message) => { for(let i=0;i<40;i++){const s=await serverState();if(predicate(s))return s;await page.waitForTimeout(250);}throw new Error(message); };
const byName = (s,name) => Object.values(s.entities.task).find(x=>x.fields.name?.value===name);
const loc = (s,name) => byName(s,name)?.fields.location?.value;
const selectedRows = () => page.locator('[data-row].selected').count();
try {
 await page.goto(`${base}/app/`); await page.getByLabel('帳號',{exact:true}).fill('owner'); await page.getByLabel('密碼',{exact:true}).fill(password); await page.getByRole('button',{name:'登入',exact:true}).click(); await page.locator('#open-settings').waitFor();
 const a=`${unique} A`, b=`${unique} B`, c=`${unique} C`;
 for (const name of [c,a]) { await page.locator('#new-task-form [data-quick]').click(); await page.getByLabel('新增任務').fill(name); await page.locator('#new-task').press('Enter'); await page.keyboard.press('Escape'); }
 await waitState(s=>byName(s,a)&&byName(s,c),'A/C not created');
 // Select A, Enter opens the sibling input below it, add B.
 await page.locator('.task-open').filter({hasText:a}).click(); await page.keyboard.press('Escape'); await page.locator('.task-open').filter({hasText:a}).click();
 await page.keyboard.press('Enter'); await page.locator('#new-task').fill(b); await page.locator('#new-task').press('Enter');
 await waitState(s=>byName(s,b),'B not created');
 check(await page.locator('[data-row].selected').filter({hasText:b}).count()===1,'B is not the selection after adding it');
 check(await selectedRows()===1,'more than one row selected after adding B');
 // Leave the input, then ] indents B (under A, the row above it), not A.
 await page.keyboard.press('Escape'); await page.keyboard.press(']');
 let s=await waitState(x=>loc(x,b)?.kind==='task','] did not indent B');
 check(loc(s,b).id===byName(s,a).id,'B was not indented under A');
 check(loc(s,a)?.kind==='inbox','A moved: ] acted on the previous action');
 // Escape clears the selection completely; ] then changes nothing.
 await page.keyboard.press('Escape'); await page.waitForTimeout(200);
 check(await selectedRows()===0,`Escape left ${await selectedRows()} row(s) selected`);
 await page.keyboard.press(']'); await page.waitForTimeout(800); s=await serverState();
 check(loc(s,a)?.kind==='inbox'&&loc(s,c)?.kind==='inbox'&&loc(s,b)?.id===byName(s,a).id,'] changed something with nothing selected');
 const shot=join(tmpdir(),`${unique}.png`); await page.screenshot({path:shot}); console.log(`PASS new sibling becomes the selection, ] indents it, Escape clears selection\nSCREENSHOT ${shot}`);
} catch(error) { const path=join(tmpdir(),`${unique}-failure.png`);await page.screenshot({path,fullPage:true}).catch(()=>{});console.error('FAILURE SCREENSHOT',path);throw error; } finally { await browser.close(); }
