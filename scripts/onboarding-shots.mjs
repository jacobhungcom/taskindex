import './local-only.mjs';
// Pictures for the first-run guide (src/web/onboarding.ts), taken from the real web app so the
// guide always shows what the user will see: the whole window, with numbered orange rings on what
// to click. Run against a fresh local server after a UI change (it types made-up tasks and tags):
//   npx wrangler dev --port 8799 --persist-to $(mktemp -d)
//   set -a; . ./.dev.vars; set +a; BASE_URL=http://127.0.0.1:8799 node scripts/onboarding-shots.mjs zh-TW light
// Then dark, then phone (add `phone` after the theme), then en, each on a fresh server.
// Writes public/app/onboarding/<lang>-<theme>[-phone]-<frame>.webp (needs cwebp).
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const [lang = 'zh-TW', theme = 'light', device = 'desktop'] = process.argv.slice(2);
const phone = device === 'phone';
if (!['desktop', 'phone'].includes(device)) throw new Error(`Unknown device ${device}`);
const base = process.env.BASE_URL ?? 'http://127.0.0.1:8787', password = process.env.WEB_PASSWORD;
if (!password) throw new Error('Set WEB_PASSWORD from .dev.vars');
const S = {
  'zh-TW': {user: '帳號', pass: '密碼', login: '登入', tasks: ['買牙膏', '搬家', '回覆房東的信'], project: '搬家', dated: '回覆房東的信', convert: '轉成專案', tagsTab: '標籤', back: '返回', tags: ['家裡', '房東', '跑腿']},
  en: {user: 'Username', pass: 'Password', login: 'Log In', tasks: ['Buy toothpaste', 'Move house', 'Reply to the landlord'], project: 'Move house', dated: 'Reply to the landlord', convert: 'To project', tagsTab: 'Tags', back: 'Back', tags: ['Home', 'Landlord', 'Errands']},
}[lang];
if (!S) throw new Error(`Unknown language ${lang}`);
const out = join(process.cwd(), 'public/app/onboarding');
await mkdir(out, {recursive: true});

const browser = await chromium.launch({headless: true});
const viewport = phone ? {width: 390, height: 844} : {width: 1100, height: 700};
const context = await browser.newContext({viewport, deviceScaleFactor: 2, colorScheme: theme, ...(phone ? {isMobile: true, hasTouch: true} : {})});
await context.addInitScript(value => localStorage.setItem('gtd-lang', value), lang);
const page = await context.newPage();
const wait = ms => page.waitForTimeout(ms);

// An orange ring with a step number around a box, drawn on top so the layout does not move.
const mark = (box, n, side) => page.evaluate(([box, n, side]) => {
  const el = document.createElement('div');
  el.className = 'onboarding-shot-ring';
  Object.assign(el.style, {position: 'fixed', left: `${box.x - 4}px`, top: `${box.y - 4}px`, width: `${box.width + 8}px`, height: `${box.height + 8}px`, border: '3px solid #f08c00', borderRadius: '10px', pointerEvents: 'none', zIndex: 99999});
  const badge = document.createElement('span');
  badge.textContent = n;
  // Keep the number on screen when the ring touches the window's edge.
  const room = side === 'left' ? box.x - 4 : innerWidth - (box.x + box.width + 4);
  Object.assign(badge.style, {position: 'absolute', [side]: `${Math.max(-15, 2 - room)}px`, top: '-15px', width: '26px', height: '26px', borderRadius: '50%', background: '#f08c00', color: '#fff', font: '700 15px/26px -apple-system, system-ui, sans-serif', textAlign: 'center', boxShadow: '0 1px 3px rgba(0,0,0,.35)'});
  el.appendChild(badge);
  document.body.appendChild(el);
}, [box, String(n), side]);
const ring = async (locator, n, side = 'left') => mark(await locator.boundingBox(), n, side);
const ringAll = async (locators, n, side = 'left') => {
  const boxes = await Promise.all(locators.map(l => l.boundingBox()));
  const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
  await mark({x, y, width: Math.max(...boxes.map(b => b.x + b.width)) - x, height: Math.max(...boxes.map(b => b.y + b.height)) - y}, n, side);
};
const shot = async name => {
  const png = join(out, `${lang}-${theme}${phone ? '-phone' : ''}-${name}.png`);
  let clip;
  if (phone) {
    // A phone screen is tall and would show small in the guide, so keep the part around the rings.
    const rings = await page.evaluate(() => [...document.querySelectorAll('.onboarding-shot-ring')].map(el => { const b = el.getBoundingClientRect(); return [b.top, b.bottom]; }));
    const top = Math.min(...rings.map(r => r[0])) - 24, bottom = Math.max(...rings.map(r => r[1])) + 24;
    const height = Math.min(viewport.height, Math.max(520, bottom - top));
    const y = Math.max(0, Math.min(viewport.height - height, (top + bottom) / 2 - height / 2));
    clip = {x: 0, y, width: viewport.width, height};
  } else await page.mouse.move(1095, 695);
  await page.screenshot({path: png, ...(clip ? {clip} : {})});
  execFileSync('cwebp', ['-quiet', '-q', '82', png, '-o', png.replace(/\.png$/, '.webp')]);
  await rm(png);
  await page.evaluate(() => document.querySelectorAll('.onboarding-shot-ring').forEach(el => el.remove()));
};
const row = name => page.locator('.list [data-row], main [data-row]').filter({hasText: name}).first();
const openTask = async name => {
  // Going back to a view can reopen the task that was open there.
  if (await page.locator('.task-inspector').isVisible()) return;
  // Clicking a row that is already selected starts renaming it, so open the task by its link.
  const id = await row(name).getAttribute('data-row');
  await page.evaluate(() => { location.hash = '#/inbox'; }); await wait(300);
  await page.evaluate(id => { location.hash = `#/inbox/task/${id}`; }, id);
  await page.locator('.task-inspector').waitFor(); await wait(400);
};
const sidebar = page.locator('.sidebar').first();
const sidebarItem = locator => locator.locator('xpath=ancestor-or-self::*[self::a or self::button or @data-row][1]');
// On a phone the details cover the screen and the views are in a tab bar at the bottom.
const leaveDetails = async () => { const back = page.getByRole('button', {name: S.back, exact: true}); if (phone && await back.isVisible()) { await back.click(); await wait(400); } };
const viewButton = view => phone ? page.locator(`[data-mobile-tab="${view}"]`) : sidebar.locator(`[data-view="${view}"]`).first();
const goInbox = async () => { await leaveDetails(); await viewButton('inbox').click(); await wait(500); };
const openDrawer = async () => { if (phone) { await leaveDetails(); await page.locator('[data-mobile-tab="projects"]').click(); await wait(500); } };

try {
  await page.goto(`${base}/app/`);
  await page.getByLabel(S.user, {exact: true}).fill('owner');
  await page.getByLabel(S.pass, {exact: true}).fill(password);
  await page.getByRole('button', {name: S.login, exact: true}).click();
  await page.locator('.new-task').first().waitFor(); await wait(600);

  // 1. A new account has only the inbox: type into "Add to: Inbox" (1).
  const input = page.locator('.new-task input, .new-task textarea').first();
  await ring(page.locator('.new-task').first(), 1);
  await shot('1');
  for (const name of S.tasks) { await input.fill(name); await input.press('Enter'); await wait(300); }
  await input.blur(); await wait(300);

  // 2. Click the task (1) and Convert to project (2); the project shows in the sidebar (3).
  await openTask(S.project);
  const convert = page.locator('.task-inspector').getByRole('button', {name: S.convert, exact: true});
  if (phone) {
    await leaveDetails(); await ring(row(S.project), 1); await shot('2a');
    await openTask(S.project); await convert.scrollIntoViewIfNeeded(); await ring(convert, 2); await shot('2b');
  } else {
    await convert.scrollIntoViewIfNeeded();
    await ring(row(S.project), 1); await ring(convert, 2);
    await shot('2a');
  }
  await convert.click(); await wait(400);
  if (await page.locator('#convert-confirm').isVisible()) { await page.locator('#convert-confirm').click(); await wait(600); }
  // Close the "converted" notice so it does not cover the next pictures (on a desktop it stays in this one).
  if (phone) { await page.locator('.toast button').last().click().catch(() => {}); await wait(300); await openDrawer(); }
  const projectItem = sidebar.getByText(S.project, {exact: true}).first();
  await projectItem.waitFor(); await wait(300);
  await ring(sidebarItem(projectItem), 3, 'right');
  await shot(phone ? '2c' : '2b');
  if (phone) { await page.locator('#close-menu').click(); await wait(400); }
  else { await page.locator('.toast button').last().click().catch(() => {}); await wait(300); }

  // 3. + Date (1) and + Estimate (2); the due date (3) and minutes (4); the task in Calendar (5, 6).
  await goInbox(); await openTask(S.dated);
  await ring(page.locator('#add-date-dueAt'), 1); await ring(page.locator('#add-estimate'), 2);
  await shot('3a');
  await page.locator('#add-date-dueAt').click(); await wait(400);
  const dates = page.locator('#dates-section');
  const due = dates.locator('input:visible').first(); await due.fill('20261224 1700'); await due.press('Tab'); await wait(400);
  // The first click can land while the date field's blur redraws the panel, so try again.
  for (let i = 0; i < 3 && !(await page.locator('#estimate').isVisible()); i++) { await page.locator('#add-estimate').scrollIntoViewIfNeeded(); await page.locator('#add-estimate').click(); await wait(400); }
  const estimate = page.locator('#estimate'); await estimate.fill('30'); await estimate.press('Tab'); await wait(400);
  // Scroll so both the due date and the estimate are in view, with room above for the number.
  await due.evaluate(el => { el.scrollIntoView({block: 'start', behavior: 'instant'}); let box = el.parentElement; while (box && box.scrollHeight <= box.clientHeight) box = box.parentElement; box?.scrollBy({top: -90, behavior: 'instant'}); }); await wait(800);
  await ring(due, 3); await ring(page.locator('.estimate-editor .duration-row'), 4);
  await shot('3b');
  await leaveDetails(); await viewButton('calendar').click(); await wait(800);
  await ring(viewButton('calendar'), 5, phone ? 'left' : 'right');
  await ring(page.locator('main').getByText(S.dated, {exact: true}).first(), 6);
  await shot('3c');

  // 4. + Add tag (1), type a new name and choose Create tag (2); the tag is on the task (3).
  await goInbox(); await openTask(S.dated);
  const addTag = page.locator('#add-tag');
  await addTag.scrollIntoViewIfNeeded(); await addTag.click(); await wait(300);
  await page.keyboard.type(S.tags[0]); await wait(400);
  const picker = page.locator('.tag-picker').first();
  await ring(addTag, 1, 'right'); await ring(picker.locator('[role="option"]').last(), 2);
  await shot('4a');
  await page.keyboard.press('Enter'); await wait(500);
  if (await picker.isVisible()) { await page.keyboard.press('Escape'); await wait(200); }
  await ring(page.locator('.inspector-tags [data-tag-chip]').first(), 3);
  await shot('4b');

  // 5. Right-click a tag (1) and choose its kind (2); the sidebar's Tags tab (3) shows each kind's icon (4).
  for (const name of S.tags.slice(1)) {
    await addTag.click(); await wait(300); await page.keyboard.type(name); await wait(300);
    await page.keyboard.press('Enter'); await wait(400);
    if (await picker.isVisible()) { await page.keyboard.press('Escape'); await wait(200); }
  }
  const chip = name => page.locator('.inspector-tags [data-tag-chip]').filter({hasText: name}).first();
  const menu = page.locator('.tag-context-menu');
  const openMenu = async name => { const box = await chip(name).boundingBox(); await chip(name).click({button: 'right', position: {x: 6, y: box.height - 2}}); await wait(300); };
  await openMenu(S.tags[1]); await menu.locator('[data-tag-kind-value="person"]').click(); await wait(400);
  await openMenu(S.tags[0]);
  await ring(chip(S.tags[0]), 1); await ring(menu.locator('[data-tag-kind-value="place"]'), 2, 'right');
  await shot('5a');
  await menu.locator('[data-tag-kind-value="place"]').click(); await wait(400);
  const tagsTab = sidebar.getByText(S.tagsTab, {exact: true}).first();
  await openDrawer(); await tagsTab.click(); await wait(500);
  await ring(sidebarItem(tagsTab), 3, 'right');
  await ringAll(S.tags.map(name => sidebarItem(sidebar.getByText(name, {exact: true}).first())), 4, 'left');
  await shot('5b');
  console.log(`Wrote ${out}/${lang}-${theme}-*.webp`);
} finally {
  await browser.close();
}
