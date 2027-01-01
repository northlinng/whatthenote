// E2E 2.4: импорт из Notion с картинками, история версий, офлайн-файлы.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wtn-'));
const PORT = 3461; const base = `http://localhost:${PORT}`;
const shots = process.env.SHOTS || '/tmp/shots3'; fs.mkdirSync(shots, { recursive: true });
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, DATA_DIR: data, VERSION_GAP_MS: '600000' }, stdio: 'inherit' });
process.on('exit', () => srv.kill());
await new Promise((r) => setTimeout(r, 900));

const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
const id = (c) => c.repeat(32);
const inner = zipSync({
  [`Дом ${id('a')}.md`]: strToU8(`# Дом\n\n<aside>\n💡 Важная **мысль**\n\n</aside>\n\n![фото](%D0%94%D0%BE%D0%BC/pic%20(1).png)\n\n[doc.pdf](%D0%94%D0%BE%D0%BC/doc.pdf)\n\n[Кухня](%D0%94%D0%BE%D0%BC/%D0%9A%D1%83%D1%85%D0%BD%D1%8F%20${id('b')}.md)\n\nСм. [кухню](%D0%94%D0%BE%D0%BC/%D0%9A%D1%83%D1%85%D0%BD%D1%8F%20${id('b')}.md) потом. [сайт](https://example.com)\n\n![нет](%D0%94%D0%BE%D0%BC/gone.png)\n`),
  'Дом/pic (1).png': PNG,
  'Дом/doc.pdf': strToU8('%PDF-1.4 test'),
  [`Дом/Кухня ${id('b')}.md`]: strToU8('# Кухня\n\nплита'),
  [`Дом/Дела ${id('c')}.csv`]: strToU8('Name,Статус,Скан\nПолка,Готово,%D0%94%D0%B5%D0%BB%D0%B0/%D0%9F%D0%BE%D0%BB%D0%BA%D0%B0/a.png\nКран,Ждёт,\n'),
  [`Дом/Дела ${id('c')}_all.csv`]: strToU8('Name,Статус,Скан\nПолка,Готово,%D0%9F%D0%BE%D0%BB%D0%BA%D0%B0/a.png\nКран,Ждёт,\n'),
  [`Дом/Дела/Полка ${id('d')}.md`]: strToU8('# Полка\n\nСтатус: Готово\n\nПовесил криво'),
  'Дом/Дела/Полка/a.png': PNG,
  'Дом/Полка/a.png': PNG,
});
const zip = path.join(data, 'export.zip');
fs.writeFileSync(zip, zipSync({ 'Export-1-Part-1.zip': inner }));

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
const errors = [];
const step = (s) => console.log('✔', s);
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  const a = await ctx.newPage();
  a.on('pageerror', (e) => errors.push(e.stack));
  a.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await a.goto(base); await a.waitForSelector('.auth-card');
  await a.fill('[name=name]', 'Норт'); await a.fill('[name=email]', 'n@example.com'); await a.fill('[name=password]', 'password123');
  await a.click('text=Создать аккаунт'); await a.waitForSelector('.home');
  await a.evaluate(() => navigator.serviceWorker.ready);

  await a.goto(`${base}/#/settings/data`);
  const chooser = a.waitForEvent('filechooser');
  await a.click('text=Выбрать файлы'); await (await chooser).setFiles(zip);
  await a.waitForSelector('.modal:has-text("Не всё доехало")'); assert.match(await a.textContent('.modal'), /gone\.png/);
  await a.keyboard.press('Escape');
  await a.click('.nav-item:has-text("Дом")');
  const ed = a.locator('.editor-wrap .tiptap, .page .tiptap').first();
  await a.waitForSelector('.tiptap img[src^="/f/"]');
  assert.equal(await a.locator('.tiptap [data-callout]').count(), 1);
  await a.waitForSelector('.tiptap a.page-link:has-text("Кухня")');
  await a.waitForSelector('.tiptap a.mention:has-text("Кухня")');
  assert.ok(await a.locator('.tiptap [data-file], .tiptap iframe.pdf').count());
  assert.ok(await a.locator('.tiptap a[href="https://example.com"]').count());
  await a.screenshot({ path: `${shots}/import.png` });
  step('страница с картинкой, файлом, выноской и ссылками');

  await a.click('.tiptap a.page-link:has-text("Кухня")'); await a.waitForSelector('.tiptap:has-text("плита")');
  const imported = await a.evaluate(async () => {
    const r = await fetch('/api/me', { headers: { 'X-WTN': '1' } }); return (await r.json()).workspaces[0].id;
  });
  await a.waitForTimeout(2500);
  const files = await (await ctx.request.get(`${base}/api/w/${imported}/files`)).json();
  assert.equal(files.length, 3, JSON.stringify(files));
  step('вложения уехали на сервер');

  await a.goto(`${base}/#/home`);
  if (!await a.locator('.nav-item:has-text("Дела")').count()) await a.click('.nav-item:has-text("Дом") button.twist');
  await a.screenshot({ path: `${shots}/tree.png` });
  await a.click('.nav-item:has-text("Дела")');
  await a.click('tr:has-text("Полка") >> text=Открыть'); await a.waitForSelector('.tiptap:has-text("Повесил криво")');
  assert.ok(!(await a.locator('.tiptap', { hasText: 'Статус:' }).count()));
  step('база: строка со своим содержимым и без дубля свойств');

  // история версий: снимок вручную, порча, откат
  await a.goto(`${base}/#/home`);
  await a.click('.nav-item:has-text("Кухня")'); await a.waitForSelector('.tiptap:has-text("плита")');
  await a.click('button[title="Действия"]'); await a.click('.menu-item:has-text("История версий")');
  await a.click('.history button:has-text("Сохранить сейчас")'); await a.waitForSelector('.ver-item');
  await a.click('.history .modal-head .icon-btn'); await a.waitForSelector('.history', { state: 'detached' });
  await a.click('.tiptap'); await a.keyboard.press('Control+a'); await a.keyboard.type('всё снесено'); await a.waitForTimeout(1500);
  await a.click('button[title="Действия"]'); await a.click('.menu-item:has-text("История версий")');
  await a.locator('.ver-item').last().click(); await a.waitForSelector('.ver-doc:has-text("плита")');
  await a.screenshot({ path: `${shots}/history.png` });
  await a.click('.ver-head button:has-text("Восстановить")'); await a.waitForSelector('.tiptap:has-text("плита")');
  await a.click('button[title="Действия"]'); await a.click('.menu-item:has-text("История версий")');
  await a.waitForSelector('.ver-item:has-text("Перед откатом")');
  await a.keyboard.press('Escape');
  step('версии: снимок, откат, страховочная копия');

  // офлайн: чистый кэш → предзагрузка → без сети всё на месте
  await a.evaluate(() => caches.delete('wtn-files'));
  await a.goto(`${base}/#/settings/data`);
  await a.waitForSelector('text=3 из 3');
  await ctx.setOffline(true);
  const got = await a.evaluate(async (ws) => {
    const out = [];
    for (const f of await caches.open('wtn-files').then((c) => c.keys())) {
      const full = await fetch(f.url); const part = await fetch(f.url, { headers: { Range: 'bytes=0-3' } });
      out.push([full.status, part.status, (await part.blob()).size]);
    }
    return out;
  }, imported);
  assert.deepEqual(got, [[200, 206, 4], [200, 206, 4], [200, 206, 4]]);
  await a.screenshot({ path: `${shots}/offline.png` });
  step('офлайн: файлы скачаны заранее и отдаются кусками');

  await ctx.setOffline(false);
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const b = await phone.newPage(); b.on('pageerror', (e) => errors.push(e.stack));
  await b.goto(base); await b.fill('[name=email]', 'n@example.com'); await b.fill('[name=password]', 'password123');
  await b.press('[name=password]', 'Enter'); await b.waitForSelector('.home');
  const kitchen = await a.evaluate(() => 1) && await b.waitForSelector('text=Кухня', { state: 'attached' });
  assert.ok(kitchen);
  const href = await a.evaluate(() => [...document.querySelectorAll('.nav-item')].find((x) => x.textContent.includes('Кухня'))?.closest('a')?.getAttribute('href') || [...document.querySelectorAll('a[href^="#/p/"]')].find((x) => x.textContent.includes('Кухня'))?.getAttribute('href'));
  await b.goto(`${base}/${href}`); await b.waitForSelector('.tiptap:has-text("плита")');
  await b.click('button[title="Действия"]'); await b.click('.menu-item:has-text("История версий")');
  await b.locator('.ver-item').first().click(); await b.waitForSelector('.ver-doc');
  await b.waitForTimeout(600); await b.screenshot({ path: `${shots}/phone-history.png` });
  step('история на телефоне');

  assert.deepEqual(errors, []);
} finally { await browser.close(); srv.kill(); }
console.log('v3: всё ок');
process.exit(0);
