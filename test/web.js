// ИИ в интернете: поиск → картинки → страница с обложкой и фото из своих файлов.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wtn-'));
const PORT = 3462; const NET = 3463; const base = `http://localhost:${PORT}`; const net = `http://127.0.0.1:${NET}`;
const shots = process.env.SHOTS || '/tmp/shots4'; fs.mkdirSync(shots, { recursive: true });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const seen = []; // что прилетело модели
let replies = [];
const fake = http.createServer(async (req, res) => {
  const url = new URL(req.url, net);
  if (url.pathname === '/search') {
    const pics = url.searchParams.get('categories') === 'images';
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ results: pics ? [{ img_src: `${net}/broken.jpg`, thumbnail_src: `${net}/pic.png`, title: 'Кот на сцене', url: `${net}/cat` }] : [{ title: 'Про котов', url: `${net}/cat`, content: 'Коты <b>хорошие</b>' }] }));
  }
  if (url.pathname === '/pic.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PNG); }
  if (url.pathname === '/cat') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<script>x()</script><p>Кот спит 16 часов.</p>'); }
  if (url.pathname !== '/v1/chat/completions') { res.writeHead(404); return res.end(); }
  const chunks = []; for await (const c of req) chunks.push(c);
  seen.push(JSON.parse(Buffer.concat(chunks)).messages);
  const reply = replies.shift() || 'всё';
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: typeof reply === 'function' ? reply(seen.at(-1)) : reply } }] })}\n\ndata: [DONE]\n\n`);
}).listen(NET);

const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, DATA_DIR: data, NODE_ENV: 'test', WEB_ALLOW_LOCAL: '1', SEARXNG_URL: net }, stdio: 'inherit' });
process.on('exit', () => srv.kill());
await new Promise((r) => setTimeout(r, 900));
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
const errors = [];
const step = (s) => console.log('✔', s);
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  const a = await ctx.newPage();
  a.on('pageerror', (e) => errors.push(e.stack));
  await a.goto(base); await a.waitForSelector('.auth-card');
  await a.fill('[name=name]', 'Норт'); await a.fill('[name=email]', 'n@example.com'); await a.fill('[name=password]', 'password123');
  await a.click('text=Создать аккаунт'); await a.waitForSelector('.home');
  await a.goto(`${base}/#/settings/ai`);
  const box = a.locator('.card-box:has(h3:text-is("Подключение"))');
  await box.locator('select').selectOption('custom');
  await box.locator('input[placeholder^="Модель"]').fill('fake');
  await box.locator('input[placeholder^="Base URL"]').fill(`${net}/v1`);
  await box.locator('text=Сохранить').click(); await a.waitForSelector('.toast:has-text("Сохранено")');

  replies = [
    'Сейчас гляну.\n```web\n{"search":"коты"}\n{"images":"кот на сцене"}\n```',
    `\`\`\`web\n{"read":"${net}/cat"}\n{"read":"${net}/secret?data=notes"}\n\`\`\``,
    (messages) => {
      const id = /img:\d+/.exec(messages.slice(1).map((m) => m.content).join())[0];
      return `Готово.\n\`\`\`wtn\n${JSON.stringify({ do: 'create_page', title: 'Коты', icon: '🐈', cover: id, markdown: `## Факты\n\nКот спит 16 часов.\n\n![кот](${id} "Фото из поиска")\n\n![чужая](https://evil.example/x.png)` })}\n\`\`\``;
    },
  ];
  await a.goto(`${base}/#/ai`); await a.fill('.ai-input textarea', 'сделай страницу про котов'); await a.click('.ai-input .send');
  await a.waitForSelector('.action button.do');
  assert.equal(await a.locator('.msg-body blockquote').count() > 0, true);
  assert.ok(!(await a.textContent('.msg.assistant')).includes('"search"'));
  const results = seen[1].at(-1).content;
  assert.match(results, /img:\d+ — Кот на сцене/); assert.match(results, /Коты хорошие/);
  assert.match(seen[2].at(-1).content, /Кот спит 16 часов/);
  assert.match(seen[2].at(-1).content, /secret\?data=notes открыть нельзя/);
  assert.doesNotMatch(seen[2].at(-1).content, /x\(\)/);
  step('поиск, картинки и чтение; левый адрес не открылся');

  await a.waitForFunction(() => document.querySelector('.action-pics img')?.naturalWidth > 0);
  await a.screenshot({ path: `${shots}/chat.png` });
  await a.click('.action button.do'); await a.click('text=Готово — открыть');
  await a.waitForFunction(() => document.querySelector('.ProseMirror img[src^="/f/"]')?.naturalWidth > 0);
  assert.equal(await a.locator('.ProseMirror img').count(), 1);
  assert.match(await a.locator('.cover').getAttribute('style'), /url\("\/f\//);
  assert.equal(await a.locator('.ProseMirror textarea.caption').inputValue(), 'Фото из поиска');
  await a.waitForTimeout(800); await a.screenshot({ path: `${shots}/page.png` });
  step('обложка и фото лежат в своих файлах, чужая ссылка вырезана');
  assert.deepEqual(errors, []);
} finally { await browser.close(); srv.kill(); fake.close(); }
console.log('web: всё ок');
process.exit(0);
