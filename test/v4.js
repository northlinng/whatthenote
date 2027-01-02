// E2E 2.6: режим чтения, подписи, свои шаблоны, фильтры поиска, перетаскивание в календаре.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wtn-'));
const PORT = 3464; const base = `http://localhost:${PORT}`;
const shots = process.env.SHOTS || '/tmp/shots5'; fs.mkdirSync(shots, { recursive: true });
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, DATA_DIR: data }, stdio: 'inherit' });
process.on('exit', () => srv.kill());
await new Promise((r) => setTimeout(r, 900));
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
const errors = [];
const step = (s) => console.log('✔', s);
const watch = (p) => { p.on('pageerror', (e) => errors.push(e.stack)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
const today = await (async () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; })();
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  const a = await ctx.newPage(); watch(a);
  await a.goto(base); await a.waitForSelector('.auth-card');
  await a.fill('[name=name]', 'Норт'); await a.fill('[name=email]', 'n@example.com'); await a.fill('[name=password]', 'password123');
  await a.click('text=Создать аккаунт'); await a.waitForSelector('.home');

  await a.goto(`${base}/#/new`); await a.waitForSelector('.title');
  await a.fill('.title', 'Конспект');
  await a.click('.page-body .tiptap'); await a.keyboard.type('Секретное слово ананас');
  const pageUrl = a.url();

  await a.click('.lock-btn');
  await a.waitForSelector('.page-body .tiptap[contenteditable=false]');
  assert.equal(await a.locator('.title').getAttribute('readonly'), '');
  assert.equal(await a.locator('.lock-btn.on').count(), 1);
  assert.equal(await a.locator('.head-actions').count(), 0);
  await a.waitForTimeout(700); await a.reload();
  await a.waitForSelector('.page-body .tiptap[contenteditable=false]');
  await a.screenshot({ path: `${shots}/locked.png` });
  await a.click('.lock-btn'); await a.waitForSelector('.page-body .tiptap[contenteditable=true]');
  step('режим чтения переживает перезагрузку и снимается');

  await a.click('.crumb-actions [title=Действия]'); await a.click('.menu-item:has-text("Сохранить как шаблон")');
  await a.fill('.modal input', 'Мой конспект'); await a.keyboard.press('Enter');
  await a.waitForTimeout(500);
  await a.goto(`${base}/#/home`); await a.click('.pills button:has-text("Мой конспект")');
  await a.waitForSelector('.page-body .tiptap:has-text("ананас")');
  assert.notEqual(a.url(), pageUrl);
  assert.equal(await a.locator('.title').inputValue(), 'Мой конспект');
  await a.click('.nav-link:has-text("Шаблоны")'); await a.click('.menu-item:has-text("Удалить свой шаблон")');
  await a.click('.menu-item:has-text("Мой конспект")');
  await a.goto(`${base}/#/home`); await a.waitForSelector('.home');
  assert.equal(await a.locator('.pills button:has-text("Мой конспект")').count(), 0);
  step('свой шаблон: сохранить, создать из него, удалить');

  await a.goto(`${base}/#/search`); await a.fill('.search input', 'ананас');
  await a.waitForSelector('.results a.hit');
  await a.click('.chip:has-text("Только названия")'); await a.waitForSelector('.results .blank');
  await a.click('.chip:has-text("Только названия")'); await a.waitForSelector('.results a.hit');
  await a.click('.chip:has-text("Когда угодно")'); await a.click('.menu-item:has-text("Сегодня")');
  await a.waitForSelector('.chip.on:has-text("Сегодня")'); assert.ok(await a.locator('.results a.hit').count());
  await a.keyboard.press('Control+k'); await a.waitForSelector('.palette');
  await a.click('.palette .chip:has-text("Когда угодно")'); await a.click('.menu-item:has-text("За неделю")');
  await a.waitForSelector('.palette .chip.on:has-text("За неделю")'); await a.keyboard.press('Escape'); await a.waitForSelector('.palette', { state: 'detached', timeout: 5000 });
  step('фильтры поиска');

  await a.goto(`${base}/#/calendar`); await a.waitForSelector('.cal');
  await a.selectOption('.cal-head select', 'month');
  await a.click(`.day[data-date="${today}"] .num`);
  await a.fill('.modal input', 'Созвон'); await a.keyboard.press('Enter');
  await a.waitForSelector(`.day[data-date="${today}"] .ev`);
  const days = await a.locator('.day').evaluateAll((els) => els.map((e) => e.dataset.date));
  const next = days[days.indexOf(today) + 8];
  const drag = async (from, to, toY = null) => {
    const f = await a.locator(from).boundingBox(); const t = await a.locator(to).boundingBox();
    await a.mouse.move(f.x + 10, f.y + 5); await a.mouse.down();
    await a.mouse.move(f.x + 30, f.y + 30, { steps: 3 });
    await a.mouse.move(t.x + 20, toY === null ? t.y + t.height / 2 : toY + 5, { steps: 6 }); await a.mouse.up();
  };
  const url = a.url();
  await drag(`.day[data-date="${today}"] .ev`, `.day[data-date="${next}"]`);
  await a.waitForSelector(`.day[data-date="${next}"] .ev`);
  await a.waitForTimeout(200);
  assert.equal(a.url(), url); assert.equal(await a.locator('.modal-bg').count(), 0); assert.equal(await a.locator('.drag-ghost').count(), 0);
  step('перетаскивание по месяцу');

  await drag(`.day[data-date="${next}"] .ev`, `.day[data-date="${today}"]`);
  await a.selectOption('.cal-head select', 'days');
  await a.waitForSelector('.time-col');
  await a.locator('.time-scroll').evaluate((e) => { e.scrollTop = 8 * 48; });
  await a.waitForTimeout(100);
  const sc = await a.locator('.time-scroll').boundingBox();
  await drag(`.allday [data-date="${today}"] .ev`, `.time-col[data-date="${today}"]`, sc.y + 96); // 10:00
  await a.waitForSelector(`.time-col[data-date="${today}"] .ev`);
  assert.equal(await a.locator(`.time-col[data-date="${today}"] .ev`).evaluate((e) => e.style.top), '480px');
  await a.locator('.time-scroll').evaluate((e) => { e.scrollTop = 8 * 48; });
  await a.waitForTimeout(100);
  const ev = await a.locator(`.time-col[data-date="${today}"] .ev`).boundingBox();
  await a.mouse.move(ev.x + 10, ev.y + 5); await a.mouse.down(); await a.mouse.move(ev.x + 10, ev.y + 101, { steps: 5 }); await a.mouse.up();
  await a.waitForTimeout(200);
  assert.equal(await a.locator(`.time-col[data-date="${today}"] .ev`).evaluate((e) => e.style.top), '576px');
  assert.equal(await a.locator('.modal-bg').count(), 0);
  step('перетаскивание по часам');

  // телефон: долгое нажатие тащит, обычный свайп — нет; подпись переносится
  const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const b = await phone.newPage(); watch(b);
  await b.goto(base); await b.waitForSelector('.auth-card'); await b.click('.auth-tabs >> text=Вход'); await b.click('.auth-tabs >> text=Вход').catch(() => {});
  if (await b.locator('[name=name]').count()) await b.click('.auth-tabs >> text=Вход');
  await b.fill('[name=email]', 'n@example.com'); await b.fill('[name=password]', 'password123'); await b.keyboard.press('Enter');
  await b.waitForSelector('.home');
  await b.goto(`${base}/#/calendar`); await b.waitForSelector('.cal');
  await b.selectOption('.cal-head select', 'month');
  await b.waitForSelector(`.day[data-date="${today}"] .ev`);
  const cdp = await phone.newCDPSession(b);
  const touch = async (hold) => {
    const f = await b.locator(`.day[data-date="${today}"] .ev`).boundingBox(); const t = await b.locator(`.day[data-date="${next}"]`).boundingBox();
    const at = (x, y) => ({ touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', ...at(f.x + 8, f.y + 5) });
    await b.waitForTimeout(hold);
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', ...at(f.x + 8 + (t.x + 15 - f.x - 8) * i / 8, f.y + 5 + (t.y + t.height / 2 - f.y - 5) * i / 8) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await b.waitForTimeout(300);
  };
  await touch(0);
  assert.equal(await b.locator(`.day[data-date="${today}"] .ev`).count(), 1);
  await touch(500);
  assert.equal(await b.locator(`.day[data-date="${next}"] .ev`).count(), 1, 'долгое нажатие переносит');
  step('телефон: свайп не трогает, долгое нажатие переносит');

  await b.goto(pageUrl); await b.waitForSelector('.page-body .tiptap[contenteditable=true]');
  await b.click('.page-body .tiptap'); await b.keyboard.press('End'); await b.keyboard.press('Enter');
  const chooser = b.waitForEvent('filechooser');
  await b.keyboard.type('/картинка'); await b.waitForTimeout(300); await b.keyboard.press('Enter');
  await (await chooser).setFiles({ name: 'p.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
  await b.waitForSelector('.img-block img');
  await b.locator('.img-block img').evaluate((i) => { i.style.width = '340px'; i.style.height = '160px'; });
  await b.locator('.img-block img').tap();
  await b.locator('.img-tools button[title=Подпись]').click();
  await b.locator('textarea.caption').fill('Очень длинная подпись про обложку альбома Nowhere, Ride, 1990 год, студия и прочие важные подробности'); await b.keyboard.press('Enter');
  await b.waitForTimeout(700);
  assert.ok(await b.locator('textarea.caption').evaluate((e) => e.offsetHeight > 30 && e.scrollHeight <= e.offsetHeight + 1), 'подпись переносится');
  await b.click('.lock-btn'); await b.waitForSelector('.page-body .tiptap[contenteditable=false]');
  await b.waitForTimeout(700);
  await b.locator('.img-block img').tap();
  assert.equal(await b.locator('.img-tools').count(), 0);
  assert.equal(await b.locator('textarea.caption').getAttribute('readonly'), '');
  await b.screenshot({ path: `${shots}/phone-locked.png` });
  step('подпись переносится, в режиме чтения никаких кнопок на фото');

  assert.deepEqual(errors, []);
  console.log('v4 — всё ок');
} catch (e) {
  console.error(e); console.error(errors);
  for (const [i, p] of browser.contexts().flatMap((c) => c.pages()).entries()) await p.screenshot({ path: `${shots}/fail${i}.png` }).catch(() => {});
  process.exitCode = 1;
} finally { await browser.close(); srv.kill(); }
