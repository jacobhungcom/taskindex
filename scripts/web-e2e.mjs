import './local-only.mjs';
import {setViewport} from './e2e-box.mjs';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8787';
const admin = process.env.ADMIN_TOKEN;
const password = process.env.WEB_PASSWORD;
if (!admin || !password) throw new Error('Set ADMIN_TOKEN and WEB_PASSWORD from .dev.vars');
const unique = `web-e2e-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
const request = async (path, method, token, body) => {
  const response = await fetch(`${base}${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response.json();
};
const device = await request('/admin/tokens', 'POST', admin, { kind: 'device', name: 'Web E2E device', userId: 'me' });
const ai = await request('/admin/tokens', 'POST', admin, { kind: 'ai', name: 'Claude Code', userId: 'me' });
const write = async (token, suffix, ops) => request('/v1/tx', 'POST', token, { transactions: [{ id: `${unique}-${suffix}`, hlc: `${String(Date.now()).padStart(13, '0')}.0000.${suffix}`, parents: [], payload: { v: 1, ops } }] });
const inboxName = `${unique} 收件匣任務`;
const aiName = `${unique} AI 到期任務`;
const tagId = `${unique}-tag`;
await write(device.token, 'device', [{ op: 'create', entity: 'task', id: `${unique}-inbox`, fields: { name: inboxName, location: { kind: 'inbox' }, note: '裝置建立' } }]);
const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 16);
await write(device.token, 'ai-fixture', [
  { op: 'create', entity: 'tag', id: tagId, fields: { name: `${unique} 標籤` } },
  { op: 'create', entity: 'task', id: `${unique}-ai`, fields: { name: aiName, location: { kind: 'inbox' }, note: 'AI 建立', dueAt: tomorrow, flagged: true } },
  { op: 'tagAdd', taskId: `${unique}-ai`, tagId }
]);
const mcp = new Client({name:'web-e2e',version:'1'});
await mcp.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`),{requestInit:{headers:{Authorization:`Bearer ${ai.token}`}}}));
const aiCall=async(name,args)=>{const result=await mcp.callTool({name,arguments:args});if(result.isError)throw Error(JSON.stringify(result));return JSON.parse(result.content.find(c=>c.type==='text').text);};
await aiCall('update_task',{id:`${unique}-ai`,fields:{note:'AI 建立'},idempotencyKey:`${unique}-ai-update`});
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('gtd-lang','zh-TW'));
  await page.goto(`${base}/app/`);
  await page.getByLabel('帳號',{exact:true}).fill('owner');
  await page.getByLabel('密碼',{exact:true}).fill(password);
  await page.getByRole('button', { name: '登入', exact:true }).click();
  await page.getByText(inboxName).waitFor({ timeout: 10000 });
  await page.getByText(aiName).waitFor({ timeout: 10000 });
  const aiRow = page.locator('.task-open').filter({ hasText: aiName });
  // The row stays clean; who changed the task lives in the inspector history.
  if (await aiRow.getByText('Claude Code', { exact: false }).count()) throw new Error('AI marker should not show in task rows');
  await aiRow.click();
  await page.getByRole('region', { name: '任務詳細資料' }).getByText('AI 建立').waitFor();
  const detail = page.getByRole('region', { name: '任務詳細資料' });
  if (!(await detail.textContent()).includes('Claude Code')) throw new Error('Inspector history should name the AI');
  const createdTask = await aiCall('get_task', {id:`${unique}-ai`});
  const createdTime = detail.getByLabel('建立時間', {exact:true});
  await createdTime.filter({hasText:createdTask.createdAt.replace('T',' ')}).waitFor();
  if (await createdTime.locator('input, textarea, select, [contenteditable=true]').count()) throw new Error('Created time must be read-only text');
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(await createdTime.textContent())) throw new Error('Created time format');
  await page.screenshot({path:join(tmpdir(),'gtd-created-at.png'),fullPage:true});
  await detail.getByText('到期日',{exact:true}).waitFor();
  await detail.getByText(`${unique} 標籤`).waitFor();
  const desktop = join(tmpdir(), `${unique}-1280.png`);
  await page.screenshot({ path: desktop, fullPage: true });
  await page.getByRole('button', { name: '關閉詳細資料' }).click();
  const realtimeName = `${unique} 即時任務`;
  await aiCall('create_task',{name:realtimeName,location:{kind:'inbox'},idempotencyKey:`${unique}-realtime`});
  await page.getByText(realtimeName).waitFor({ timeout: 5000 });
  await setViewport(page,{ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const sidebarTransform = await page.locator('.sidebar').evaluate(element => getComputedStyle(element).transform);
  if (sidebarTransform === 'none' || sidebarTransform === 'matrix(1, 0, 0, 1, 0, 0)') throw new Error('Mobile sidebar did not collapse');
  const mobile = join(tmpdir(), `${unique}-390.png`);
  await page.screenshot({ path: mobile, fullPage: true });
  console.log(`PASS login, initial tasks, AI in history only, detail, WebSocket (<5s)\nSCREENSHOT 1280 ${desktop}\nSCREENSHOT 390 ${mobile}`);
} finally { await browser.close(); await mcp.close(); }
