// Сайт-книга: открывается на /about и на своём домене, не подменяется оболочкой приложения.
import { chromium, devices } from 'playwright';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const PORT = 3467; const base = `http://localhost:${PORT}`;
const shots = process.env.SHOTS || '/tmp/shots7'; fs.mkdirSync(shots, { recursive: true });
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'wtn-')), SITE_HOST: 'site.test', APP_URL: 'https://app.test/' }, stdio: 'inherit' });
process.on('exit', () => srv.kill());
await new Promise((r) => setTimeout(r, 900));
const raw = (host) => new Promise((resolve) => http.get({ port: PORT, path: '/', headers: { host } }, (res) => { let s = ''; res.on('data', (c) => { s += c; }); res.on('end', () => resolve(s)); }));
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
const errors = [];
try {
  assert.match(await raw('site.test'), /href="https:\/\/app\.test\/"/);
  assert.doesNotMatch(await raw('localhost'), /Оглавление/);
  for (const [name, options] of [['desktop', { viewport: { width: 1280, height: 820 } }], ['phone', { ...devices['iPhone 13'], defaultBrowserType: undefined }], ['dark', { viewport: { width: 1280, height: 820 }, colorScheme: 'dark' }]]) {
    const ctx = await browser.newContext(options);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.stack));
    p.on('console', (m) => { if (m.type() === 'error' && !/status of 401/.test(m.text())) errors.push(m.text()); });
    // сначала приложение, чтобы встал service worker, потом сайт
    await p.goto(base); await p.waitForSelector('.auth-card'); await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await p.waitForSelector('.auth-card');
    await p.click('text=Что такое masterplan'); await p.waitForSelector('.title-page h1');
    await p.evaluate(() => document.fonts.ready);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: не шире экрана`);
    await p.screenshot({ path: `${shots}/${name}-cover.png` });
    for (const img of await p.locator('img').all()) { await img.scrollIntoViewIfNeeded(); await img.evaluate((i) => i.decode()); }
    await p.locator('#links').evaluate((e) => e.scrollIntoView({ behavior: 'instant' })); await p.waitForTimeout(400);
    assert.equal(await p.textContent('.running'), 'Всё связано');
    await p.screenshot({ path: `${shots}/${name}-chapter.png` });
    if (name === 'desktop') await p.screenshot({ path: `${shots}/full.png`, fullPage: true });
    await ctx.close();
  }
  assert.deepEqual(errors, []);
  console.log('site: всё ок');
} catch (e) {
  console.error(e); console.error(errors); process.exitCode = 1;
} finally { await browser.close(); srv.kill(); }
