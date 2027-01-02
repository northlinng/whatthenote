// E2E редактора: все блоки, перетаскивание, превью ссылок, защита от SSRF.
import { chromium, devices } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { isPublic, checkUrl, parseMeta } from '../server/unfurl.js';

for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.1', '169.254.169.254', '172.20.0.1', '0.0.0.0', '::1', '::ffff:127.0.0.1', 'fe80::1', 'fd00::1', '64:ff9b::7f00:1', '2002:7f00:1::']) assert.equal(isPublic(ip), false, ip);
for (const ip of ['1.1.1.1', '93.184.216.34', '2606:4700:4700::1111']) assert.equal(isPublic(ip), true, ip);
for (const u of ['http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'file:///etc/passwd', 'http://example.com:8080/', 'http://a:b@example.com/']) assert.throws(() => checkUrl(u), u);
assert.deepEqual(parseMeta('<title>T &amp; U</title><meta name="description" content="d"><meta property="og:image" content="/i.png">', 'https://x.dev/a'), { title: 'T & U', desc: 'd', image: 'https://x.dev/i.png' });
console.log('✔ защита превью ссылок');

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wtn-ed-'));
const PORT = 3458; const base = `http://localhost:${PORT}`;
const shots = process.env.SHOTS || path.join(data, 'shots'); fs.mkdirSync(shots, { recursive: true });
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, DATA_DIR: data }, stdio: 'ignore' });
process.on('exit', () => srv.kill());
await new Promise((r) => setTimeout(r, 900));
const executablePath = process.env.CHROME || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch({ executablePath });
const errors = [];
const step = (s) => console.log('✔', s);
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const a = await ctx.newPage();
a.on('pageerror', (e) => errors.push(e.stack));
a.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
const end = async () => { await a.evaluate(() => document.querySelector('.ProseMirror').editor.commands.focus('end')); await a.waitForTimeout(150); };
const slash = async (q) => { await a.keyboard.type(`/${q}`); await a.waitForSelector('.slash .menu-item.on'); await a.keyboard.press('Enter'); };
const newPage = async (title) => { await a.click('.nav-scroll >> text=Новая страница'); await a.waitForFunction(() => document.querySelector('.title')?.value === ''); await a.fill('.title', title); await a.click('.ProseMirror'); };
const texts = () => a.$$eval('.ProseMirror > *', (l) => l.map((e) => e.textContent.trim()).filter(Boolean));
try {
  await a.goto(base);
  await a.fill('[name=name]', 'Норт'); await a.fill('[name=email]', 'n@example.com'); await a.fill('[name=password]', 'password123');
  await a.screenshot({ path: `${shots}/auth.png` });
  await a.click('text=Создать аккаунт'); await a.waitForSelector('.home'); await a.waitForSelector('.account');
  await a.waitForTimeout(900); await a.screenshot({ path: `${shots}/home.png` });

  await newPage('Все блоки');
  await a.keyboard.type('## Раздел'); await a.keyboard.press('Enter');
  await slash('оглав'); await a.waitForSelector('.toc button:has-text("Раздел")'); step('оглавление');
  await end(); await slash('выноск'); await a.keyboard.type('важное'); await a.click('button.callout-icon'); await a.click('.emoji-grid button:has-text("🔥")'); await a.waitForSelector('[data-callout] >> text=🔥'); step('иконка выноски');
  await end(); await a.keyboard.type('/тоггл-заг'); await a.waitForSelector('.slash .menu-item.on'); await a.keyboard.press('ArrowDown'); await a.keyboard.press('Enter'); await a.keyboard.type('Свёрнутое'); await a.waitForSelector('summary[data-level="2"]:has-text("Свёрнутое")'); await a.waitForSelector('.toc button:has-text("Свёрнутое")'); step('тоггл-заголовок');
  await newPage('Блоки 2');
  await slash('код'); await a.keyboard.type('const a = 1;'); await a.selectOption('.code-bar select', 'javascript'); await a.waitForSelector('.code-block .hljs-keyword'); step('язык кода');
  await newPage('Блоки 3');
  await slash('latex'); await a.fill('.modal textarea', 'E = mc^2'); await a.click('.modal .btn.primary'); await a.waitForSelector('.math .katex'); step('формула');
  await end(); await a.keyboard.type('тут $$x^2$$'); await a.waitForSelector('span.math .katex'); step('формула в строке');
  await a.keyboard.press('Enter'); await a.keyboard.type('@Нор'); await a.waitForSelector('.slash .menu-item:has-text("Норт")'); await a.keyboard.press('Enter'); await a.waitForSelector('.mention.m-user');
  await a.keyboard.type('@Завт'); await a.waitForSelector('.slash .menu-item:has-text("Завтра")'); await a.keyboard.press('Enter'); await a.waitForSelector('.mention.m-date');
  await a.keyboard.type('[[Все бл'); await a.waitForSelector('.slash .menu-item:has-text("Все блоки")'); await a.keyboard.press('Enter'); await a.waitForSelector('a.mention.m-page:has-text("Все блоки")'); step('упоминания @ и [[');
  await a.keyboard.press('Enter'); await slash('кнопка'); await a.click('.block-btn'); await a.waitForSelector('text=Новая задача'); step('кнопка');
  await end(); await a.keyboard.press('Enter'); await slash('крошки'); await a.waitForSelector('.crumbs-block a:has-text("Блоки 3")'); step('крошки');
  await end(); await slash('встроить'); await a.fill('.modal input', 'https://youtu.be/dQw4w9WgXcQ'); await a.click('.modal .btn.primary'); await a.waitForSelector('.embed iframe[src^="https://www.youtube-nocookie.com/embed/"]'); step('встраивание');
  await end(); await slash('закладк'); await a.fill('.modal input', 'http://127.0.0.1/secret'); await a.click('.modal .btn.primary'); await a.waitForSelector('.bookmark'); step('закладка');

  await newPage('Синхро');
  await slash('синхронный'); await a.waitForSelector('.synced .ProseMirror'); await a.click('.synced .ProseMirror'); await a.keyboard.type('общий текст');
  await newPage('Копия');
  await slash('copy'); await a.click('.popover .menu-item:has-text("общий текст")'); await a.waitForSelector('.synced >> text=общий текст');
  await a.click('.synced .ProseMirror'); await a.keyboard.press('End'); await a.keyboard.type(' плюс');
  await a.click('.nav-item:has-text("Синхро") a'); await a.waitForSelector('.synced >> text=общий текст плюс'); step('синхронный блок');

  await newPage('Плюс');
  await a.keyboard.type('первая');
  await a.hover('.ProseMirror p:has-text("первая")'); await a.click('.plus'); await a.waitForSelector('.slash'); await a.click('.slash .menu-item:has-text("Чек-лист")'); await a.keyboard.type('мышкой');
  await a.waitForSelector('ul[data-type=taskList] >> text=мышкой'); step('кнопка «+»');

  await newPage('Драг');
  for (const t of ['один', 'два']) { await a.keyboard.type(t); await a.keyboard.press('Enter'); }
  await a.keyboard.type('три');
  const drag = async (fromText, x, y) => {
    await a.hover(`.ProseMirror p:has-text("${fromText}")`);
    const g = await a.locator('.handle').boundingBox();
    await a.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await a.mouse.down(); await a.mouse.move(g.x + 20, g.y + 20, { steps: 3 }); await a.mouse.move(x, y, { steps: 8 }); await a.waitForTimeout(100); await a.mouse.up();
  };
  const box = (t) => a.locator(`.ProseMirror p:has-text("${t}")`).boundingBox();
  let b = await box('один'); await drag('три', b.x + b.width / 2, b.y + 2);
  assert.deepEqual(await texts(), ['три', 'один', 'два']); step('перетаскивание блока');
  b = await box('один'); await drag('два', b.x + b.width - 10, b.y + b.height / 2);
  await a.waitForSelector('[data-columns]');
  assert.equal(await a.locator('[data-column]').count(), 2); step('колонки перетаскиванием');
  b = await box('три'); await drag('два', b.x + b.width / 2, b.y + 2);
  assert.equal(await a.locator('[data-columns]').count(), 0); assert.deepEqual(await texts(), ['два', 'три', 'один']); step('колонки разбираются обратно');

  await newPage('Таблица драг');
  await slash('таблица'); for (const t of ['A', 'B', 'C', 'r1']) { await a.keyboard.type(t); await a.keyboard.press('Tab'); }
  const rowText = () => a.$$eval('.ProseMirror tr', (l) => l.map((r) => r.textContent));
  await a.hover('.ProseMirror tr:nth-child(2) td >> nth=0');
  const grip = await a.locator('.grip-row').boundingBox(); const last = await a.locator('.ProseMirror tr:nth-child(3)').boundingBox();
  await a.mouse.move(grip.x + 9, grip.y + 11); await a.mouse.down(); await a.mouse.move(grip.x + 9, last.y + last.height - 4, { steps: 8 }); await a.waitForTimeout(100); await a.mouse.up();
  assert.deepEqual(await rowText(), ['ABC', '', 'r1']); step('перетаскивание строки таблицы');

  await a.click('.crumb-actions [title=Действия]'); await a.click('.menu-item:has-text("Шрифт")'); await a.click('.menu-item:has-text("С засечками")'); await a.waitForSelector('.page[data-font=serif]'); assert.match(await a.locator('.page .ProseMirror').evaluate((e) => getComputedStyle(e).fontFamily), /Literata/, 'засечки реально применяются');
  await a.click('.crumb-actions [title=Действия]'); await a.click('.menu-item:has-text("Счётчик")'); await a.waitForSelector('.modal >> text=Слов'); await a.keyboard.press('Escape'); step('шрифт и счётчик слов');

  // ссылка на блок и цвет
  await a.click('.nav-item:has-text("Все блоки") a'); await a.waitForSelector('.toc button');
  await a.hover('.ProseMirror h2'); await a.click('.handle'); await a.click('.menu-item:has-text("Цвет блока")'); await a.click('.menu-item:has-text("Синий") >> nth=0'); await a.waitForSelector('h2[data-bg=blue]'); step('цвет блока');
  await a.waitForTimeout(500); await a.screenshot({ path: `${shots}/blocks.png` });
  await a.click('.account'); await a.waitForTimeout(300); await a.screenshot({ path: `${shots}/account.png` }); await a.click('.menu-item:has-text("Тёмная")'); await a.click('.account'); await a.click('.menu-item:has-text("Обои")'); await a.click('.wall-card:has-text("Искры")'); await a.goBack(); await a.waitForSelector('.toc button');
  await a.waitForTimeout(600); await a.screenshot({ path: `${shots}/blocks-dark.png` });
  await a.click('.nav-link:has-text("Главная")'); await a.waitForTimeout(800); await a.screenshot({ path: `${shots}/home-dark.png` });

  // ИИ: предлагает действие, а выполняется оно только по кнопке
  const http = await import('node:http');
  let seen = '';
  const reply = 'Держи.\n```wtn\n' + JSON.stringify({ do: 'create_database', title: 'От ИИ', icon: '🤖', props: [{ name: 'Статус', type: 'status' }], rows: [{ title: 'задача раз', values: { 'Статус': 'В работе' } }] }) + '\n```';
  const fake = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { seen = b; res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\ndata: [DONE]\n\n`); }); }).listen(3459);
  await a.evaluate(() => fetch('/api/ai/settings', { method: 'POST', headers: { 'X-WTN': '1' }, body: JSON.stringify({ provider: 'custom', model: 'fake', baseUrl: 'http://localhost:3459/v1' }) }));
  await a.click('.nav-link:has-text("ИИ")'); await a.fill('.ai-input textarea', 'создай базу'); await a.click('.ai-input .send');
  await a.waitForSelector('.action >> text=Создать базу «От ИИ»');
  assert.equal(await a.locator('.nav-item:has-text("От ИИ")').count(), 0, 'без кнопки ничего не создаётся');
  assert.ok(seen.includes('create_workspace') && seen.includes('Все блоки'), 'ИИ должен знать приложение и страницы');
  await a.click('.action .btn.primary'); await a.click('.action .btn:has-text("Готово")'); await a.waitForSelector('table.db >> text=задача раз'); fake.close(); step('ИИ создаёт базу по кнопке');

  // бэкап и восстановление с новыми блоками
  await a.goto(`${base}/#/settings/data`);
  const dl = a.waitForEvent('download'); await a.click('text=Полный бэкап'); await (await dl).saveAs(path.join(data, 'b.json'));
  const backup = JSON.parse(fs.readFileSync(path.join(data, 'b.json')));
  assert.ok(JSON.stringify(backup.synced).includes('общий текст плюс'), 'синхронный блок в бэкапе');
  const md = a.waitForEvent('download'); await a.click('text=Markdown + CSV'); await (await md).saveAs(path.join(data, 'x.zip'));
  const { unzipSync, strFromU8 } = await import('fflate');
  const all = Object.values(unzipSync(fs.readFileSync(path.join(data, 'x.zip')))).map((x) => strFromU8(x)).join('\n');
  for (const piece of ['общий текст плюс', '$$\nE = mc^2', '$x^2$', '@Норт', '## ▸ Свёрнутое', '```javascript']) assert.ok(all.includes(piece), `нет в markdown: ${piece}`);
  const chooser = a.waitForEvent('filechooser'); await a.click('text=Выбрать файлы'); await (await chooser).setFiles(path.join(data, 'b.json'));
  await a.waitForSelector(`.toast:has-text("Импортировано: ${backup.pages.length}")`);
  await a.click('.nav-item:has-text("Копия") >> nth=-1'); await a.waitForSelector('.synced >> text=общий текст плюс'); step('бэкап, markdown и восстановление');

  const state = await ctx.storageState();
  const phone = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, storageState: state });
  const p = await phone.newPage(); p.on('pageerror', (e) => errors.push(e.stack));
  await p.goto(base); await p.waitForSelector('.recent-card:has-text("Драг")');
  await p.waitForTimeout(800); await p.screenshot({ path: `${shots}/phone-home.png` });
  await p.tap('.recent-card:has-text("Таблица драг")'); await p.waitForSelector('.ProseMirror table'); await p.tap('.ProseMirror p >> nth=-1'); await p.waitForTimeout(400);
  await p.screenshot({ path: `${shots}/phone-editor.png` });
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.tap('.burger'); await p.waitForTimeout(500); await p.screenshot({ path: `${shots}/phone-drawer.png` }); step('телефон');

  assert.deepEqual(errors, []);
  console.log('РЕДАКТОР ЗЕЛЁНЫЙ, скрины:', shots);
} catch (e) {
  console.error(errors.join('\n'));
  await a.screenshot({ path: `${shots}/fail.png` }); console.error('скрины:', shots);
  throw e;
} finally { await browser.close(); srv.kill(); }
