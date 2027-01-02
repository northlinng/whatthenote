// Сайт: открывается на /about и на своём домене, не подменяется оболочкой приложения.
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
  assert.doesNotMatch(await raw('localhost'), /Дальше пишешь ты/);
  for (const [name, options] of [['desktop', { viewport: { width: 1280, height: 820 } }], ['phone', { ...devices['iPhone 13'], defaultBrowserType: undefined }], ['narrow', { viewport: { width: 340, height: 640 } }]]) {
    const ctx = await browser.newContext(options);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.stack));
    p.on('console', (m) => { if (m.type() === 'error' && !/status of 401/.test(m.text())) errors.push(m.text()); });
    // сначала приложение, чтобы встал service worker, потом сайт
    await p.goto(base); await p.waitForSelector('.auth-card'); await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await p.waitForSelector('.auth-card');
    await p.click('text=Что такое masterplan'); await p.waitForSelector('.hero h1');
    const fits = async (what) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: ${what} не шире экрана`);
    const images = async () => { for (const img of await p.locator('img').all()) { if (!await img.isVisible()) continue; await img.scrollIntoViewIfNeeded(); await img.evaluate((i) => i.decode()); } };
    await p.evaluate(() => document.fonts.ready);
    await fits('главная'); await p.screenshot({ path: `${shots}/${name}-hero.png` });
    await images();
    await p.screenshot({ path: `${shots}/${name}-full.png`, fullPage: true });
    // все ссылки подвала ведут на настоящие страницы
    const links = await p.$$eval('.foot a', (a) => [...new Set(a.map((x) => x.getAttribute('href')))]);
    for (const href of links) {
      await p.goto(base + href); await p.waitForSelector('.foot');
      await fits(href);
      assert.doesNotMatch(await p.content(), /__APP__|__CONTACT__|\{\{/);
    }
    await p.goto(`${base}/about/privacy`); await p.screenshot({ path: `${shots}/${name}-privacy.png` });
    assert.equal((await p.goto(`${base}/about/nothing`)).status(), 404);
    errors.splice(0, errors.length, ...errors.filter((e) => !/status of 404/.test(e)));
    await ctx.close();
  }
  assert.deepEqual(errors, []);
  console.log('site: всё ок');
} catch (e) {
  console.error(e); console.error(errors); process.exitCode = 1;
} finally { await browser.close(); srv.kill(); }
