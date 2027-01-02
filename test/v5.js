// E2E 2.7: шапка на телефоне, граф, вложения в ИИ, новые действия ИИ.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wtn-'));
const PORT = 3465; const AI = 3466; const base = `http://localhost:${PORT}`;
const shots = process.env.SHOTS || '/tmp/shots6'; fs.mkdirSync(shots, { recursive: true });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const seen = []; let replies = [];
const fake = http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  seen.push(JSON.parse(Buffer.concat(chunks)).messages);
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: replies.shift() || 'всё' } }] })}\n\ndata: [DONE]\n\n`);
}).listen(AI);
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, DATA_DIR: data, AI_PROVIDER: 'custom', AI_BASE_URL: `http://127.0.0.1:${AI}/v1`, AI_MODEL: 'fake', AI_API_KEY: 'x' }, stdio: 'inherit' });
process.on('exit', () => srv.kill());
await new Promise((r) => setTimeout(r, 900));
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
const errors = [];
const step = (s) => console.log('✔', s);
const watch = (p) => { p.on('pageerror', (e) => errors.push(e.stack)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); };
const act = (o) => `\`\`\`wtn\n${JSON.stringify(o)}\n\`\`\``;
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  const a = await ctx.newPage(); watch(a);
  await a.goto(base); await a.waitForSelector('.auth-card');
  await a.fill('[name=name]', 'Норт'); await a.fill('[name=email]', 'n@example.com'); await a.fill('[name=password]', 'password123');
  await a.click('text=Создать аккаунт'); await a.waitForSelector('.home');

  const make = async (title, text) => {
    await a.goto(`${base}/#/new`); await a.waitForSelector('.title'); await a.fill('.title', title);
    await a.click('.page-body .tiptap'); await a.keyboard.type(text); await a.waitForTimeout(300);
    return a.url().split('/').pop();
  };
  const linux = await make('Линукс', 'заметки про арч');
  const vps = await make('Сервер', 'nginx и докер');

  const ask = async (text, reply, file) => {
    await a.goto(`${base}/#/ai`); await a.waitForSelector('.composer textarea');
    await a.click('.chats-btn button[title="Новый чат"]').catch(() => {});
    await a.click('aside.chats .btn.primary').catch(() => {});
    replies = [reply];
    if (file) { const ch = a.waitForEvent('filechooser'); await a.click('.composer .clip'); await (await ch).setFiles(file); await a.waitForSelector('.attach .file'); }
    await a.fill('.composer textarea', text); await a.click('.send');
  };

  // связи: ИИ связывает две страницы, граф это видит
  await ask('свяжи линукс и сервер', `Связываю.\n\n${act({ do: 'link', from: linux, to: [vps] })}`);
  await a.click('.action .do'); await a.waitForSelector('.action .btn:has-text("Готово")');
  await a.goto(`${base}/#/graph`); await a.waitForSelector('.graph canvas');
  await a.waitForFunction(() => document.querySelector('.graph-bar .quiet')?.textContent.includes('связей'));
  const edges = await a.evaluate(async () => { for (let i = 0; i < 50; i++) await new Promise((r) => requestAnimationFrame(r)); return null; });
  await a.waitForTimeout(2500);
  await a.screenshot({ path: `${shots}/graph.png` });
  // в структуре у каждой страницы своя строка — подписи не накладываются
  await a.click('.graph-modes >> text=Паутина'); await a.waitForTimeout(800); await a.click('.graph-modes >> text=Структура'); await a.waitForTimeout(1500);
  assert.match(await a.textContent('.graph-bar .quiet'), /связей: [1-9]/);
  await a.goto(`${base}/#/graph/${linux}`); await a.waitForSelector('.graph-card.on:has-text("Линукс")');
  assert.match(await a.textContent('.graph-card'), /Связей: 1/);
  await a.screenshot({ path: `${shots}/graph-focus.png` });
  await a.click('.graph-card .btn'); await a.waitForSelector(`.page-body .tiptap .mention:has-text("Сервер")`);
  step('ИИ связывает страницы, граф показывает связи и открывает страницу');

  // действия: замок, комментарий, напоминание, дубль, корзина и возврат, открыть граф
  await ask('сделай всякое', [act({ do: 'edit_page', page: vps, locked: true }), act({ do: 'comment', page: vps, text: 'проверено' }), act({ do: 'remind', page: vps, at: '2030-01-01T10:00' }), act({ do: 'duplicate', page: vps }), act({ do: 'save_template', page: vps, name: 'Шаблон сервера' }), act({ do: 'trash', page: linux }), act({ do: 'restore', page: 'Линукс' }), act({ do: 'rename_workspace', name: 'Мозг' }), act({ do: 'open', view: 'graph' })].join('\n'));
  await a.click('.do-all'); await a.waitForFunction(() => document.querySelectorAll('.action .do').length === 0);
  await a.waitForSelector('.ws-switch:has-text("Мозг")');
  await a.goto(`${base}/#/p/${vps}`); await a.waitForSelector('.page-body .tiptap[contenteditable=false]');
  await a.waitForSelector('.comment:has-text("проверено")');
  await a.waitForSelector('.nav-scroll :text("Сервер (копия)")'); await a.waitForSelector('.nav-scroll :text("Линукс")');
  step('новые действия ИИ: замок, комментарий, напоминание, дубль, шаблон, корзина, воркспейс');

  // вложения: картинка, docx, текст
  await ask('что тут?', 'Вижу картинку.', { name: 'фото.png', mimeType: 'image/png', buffer: PNG });
  await a.waitForSelector('.msg.assistant:has-text("Вижу картинку")');
  let last = seen.at(-1).at(-1).content;
  assert.ok(Array.isArray(last) && last[0].type === 'image_url' && last[0].image_url.url.startsWith('data:image/png;base64,'));
  const url = /\/f\/[\w-]+\/[\w-]+/.exec(last.at(-1).text)[0];
  await a.waitForSelector('.msg-files .file img');
  await a.screenshot({ path: `${shots}/ai-file.png` });
  replies = [`Кладу.\n\n${act({ do: 'append', page: linux, markdown: `![фото](${url})` })}`];
  await a.fill('.composer textarea', 'поставь на страницу'); await a.click('.send');
  await a.click('.action .do'); await a.waitForSelector('.action .btn:has-text("Готово")');
  await a.goto(`${base}/#/p/${linux}`); await a.waitForSelector('.page-body .img-block img[src^="/f/"]');
  const docx = Buffer.from(zipSync({ 'word/document.xml': strToU8('<w:document><w:body><w:p><w:r><w:t>Тайна из ворда</w:t></w:r></w:p></w:body></w:document>') }));
  await ask('прочитай', 'ок', { name: 'док.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: docx });
  await a.waitForSelector('.msg.assistant:has-text("ок")');
  assert.match(JSON.stringify(seen.at(-1).at(-1).content), /Тайна из ворда/);
  await ask('и это', 'принял', { name: 'nginx.conf', mimeType: '', buffer: Buffer.from('server_name wtn.example;') });
  await a.waitForSelector('.msg.assistant:has-text("принял")');
  assert.match(JSON.stringify(seen.at(-1).at(-1).content), /server_name wtn\.example/);
  step('вложения: картинка доезжает и ставится на страницу, docx и конфиг читаются');

  // телефон: в шапке только текущая страница, по тапу — выше
  await a.goto(`${base}/#/p/${vps}`); await a.waitForSelector('.page-body');
  await a.evaluate(() => 0);
  const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const b = await phone.newPage(); watch(b);
  await b.goto(base); await b.waitForSelector('.auth-card');
  if (await b.locator('[name=name]').count()) await b.click('.auth-tabs >> text=Вход');
  await b.fill('[name=email]', 'n@example.com'); await b.fill('[name=password]', 'password123'); await b.keyboard.press('Enter');
  await b.waitForSelector('.home');
  await b.goto(`${base}/#/p/${vps}`); await b.waitForSelector('.here');
  await b.click('.crumb-actions [title=Действия]'); await b.click('.menu-item:has-text("Добавить подстраницу")');
  await b.waitForSelector('.here b:has-text("Без названия")'); await b.fill('.title', 'Очень длинное название подстраницы про nginx');
  await b.waitForSelector('.here b:has-text("nginx")');
  assert.equal(await b.locator('.path.full').isVisible(), false);
  assert.ok(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await b.screenshot({ path: `${shots}/phone-head.png` });
  await b.tap('.here'); await b.waitForSelector('.menu-item:has-text("Сервер")'); await b.screenshot({ path: `${shots}/phone-up.png` });
  await b.tap('.menu-item:has-text("Сервер")'); await b.waitForSelector('.here b:has-text("Сервер")');
  step('шапка на телефоне');
  await b.goto(`${base}/#/graph`); await b.waitForSelector('.graph canvas'); await b.waitForTimeout(3000);
  await b.screenshot({ path: `${shots}/phone-graph.png` });
  assert.ok(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.graph').clientHeight > 500));
  step('граф на телефоне');
  await b.goto(`${base}/#/ai`); await b.waitForSelector('.composer textarea');
  await b.click('.chats-btn button[title="Новый чат"]');
  replies = ['с первого тапа'];
  await b.tap('.composer textarea'); await b.fill('.composer textarea', 'привет'); await b.tap('.send');
  await b.waitForSelector('.msg.assistant:has-text("с первого тапа")', { timeout: 10000 });
  step('на телефоне сообщение уходит с первого тапа при открытой клавиатуре');

  assert.deepEqual(errors, []);
  console.log('v5 — всё ок');
} catch (e) {
  console.error(e); console.error(errors);
  for (const [i, p] of browser.contexts().flatMap((c) => c.pages()).entries()) await p.screenshot({ path: `${shots}/fail${i}.png` }).catch(() => {});
  process.exitCode = 1;
} finally { await browser.close(); srv.kill(); fake.close(); }
