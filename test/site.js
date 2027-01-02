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
      assert.doesNotMatch(await p.content(), /__APP__|\{\{|твоём сервере|администратор/);
    }
    // живые демки и сцены по прокрутке
    await p.goto(`${base}/about`); await p.waitForSelector('html.js');
    const to = async (sel, part = 0) => { await p.evaluate(([s2, k]) => { const e = document.querySelector(s2); scrollTo({ top: e.getBoundingClientRect().top + scrollY + (e.offsetHeight - innerHeight) * k, behavior: 'instant' }); }, [sel, part]); await p.waitForTimeout(900); };
    await to('.statement', 0.5); await p.screenshot({ path: `${shots}/${name}-statement.png` });
    assert.ok(await p.locator('.statement .lit').count() > 5);
    for (const [k, step] of [[0.3, '1'], [0.98, '3']]) { await to('.story', k); assert.equal(await p.getAttribute('.story', 'data-step'), step); await p.screenshot({ path: `${shots}/${name}-story${step}.png` }); }
    await to('.stage', 0.5);
    for (const [i, view] of ['Доска', 'Таблица', 'Календарь'].entries()) { await p.click(`.tabs >> text=${view}`); await p.waitForTimeout(900); assert.equal(await p.getAttribute('.stage', 'data-view'), String(i)); await p.screenshot({ path: `${shots}/${name}-view${i}.png` }); }
    await to('.graph', 0.5); await p.screenshot({ path: `${shots}/${name}-graph.png` });
    await to('.chat', 0.5); await p.waitForSelector('.chat[data-at="6"]', { timeout: 15000 }); await p.screenshot({ path: `${shots}/${name}-chat.png` });
    await to('.device', 0.5); await p.click('.switch'); await p.waitForSelector('.device li.waiting'); await p.waitForTimeout(700); await p.screenshot({ path: `${shots}/${name}-offline.png` });
    await p.click('.switch'); assert.equal(await p.textContent('.state'), 'Синхронизировано');
    await to('.phones', 0.5); await p.screenshot({ path: `${shots}/${name}-phones.png` });
    if (name !== 'desktop') { await p.click('.menu summary'); await p.waitForTimeout(600); await p.screenshot({ path: `${shots}/${name}-menu.png` }); await p.click('.menu summary'); }
    await to('.typed', 0.5); await p.waitForTimeout(1800); await p.screenshot({ path: `${shots}/${name}-last.png` });
    await fits('после прокрутки');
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
