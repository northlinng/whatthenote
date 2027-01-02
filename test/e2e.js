// E2E: регистрация → редактор → база → офлайн → синк на второе устройство.
import { chromium, devices } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wtn-'));
const PORT = 3456; const base = `http://localhost:${PORT}`;
const shots = process.env.SHOTS || path.join(data, 'shots'); fs.mkdirSync(shots, { recursive: true });
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, DATA_DIR: data }, stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 800));
const executablePath = process.env.CHROME || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
process.on('exit', () => srv.kill());
const browser = await chromium.launch({ executablePath });
const errors = [];
const watch = (page, tag) => { page.on('pageerror', (e) => errors.push(`${tag}: ${e.stack}`)); page.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET|Failed to load resource/.test(m.text())) errors.push(`${tag}: ${m.text()}`); }); };
const step = (s) => console.log('✔', s);
const synced = (page) => page.waitForFunction(() => document.getElementById('sync')?.textContent.includes('Синхронизировано'));
try {
  const desk = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const a = await desk.newPage(); watch(a, 'desk');
  a.on('filechooser', () => {}); // перехват выбора файлов включаем заранее, иначе гонка на слэш-меню
  await a.goto(base);
  await a.fill('[name=name]', 'Норт'); await a.fill('[name=email]', 'n@example.com'); await a.fill('[name=password]', 'password123');
  await a.click('text=Создать аккаунт');
  await a.waitForSelector('.home'); await a.waitForSelector('.nav-item:has-text("Старт")'); step('регистрация и стартовые страницы');
  await a.screenshot({ path: `${shots}/desk-home.png` });

  await a.click('.nav-scroll >> text=Новая страница');
  await a.fill('.title', 'Тестовая');
  await a.click('.ProseMirror');
  await a.keyboard.type('Привет из редактора'); await a.keyboard.press('Enter');
  await a.keyboard.type('/чек'); await a.waitForSelector('.slash'); await a.keyboard.press('Enter');
  await a.keyboard.type('сделать дело'); await a.keyboard.press('Enter'); await a.keyboard.press('Enter');
  await a.keyboard.type('/табл'); await a.keyboard.press('Enter'); await a.keyboard.type('ячейка');
  await a.waitForSelector('.ProseMirror table'); await a.waitForSelector('ul[data-type=taskList]'); step('слэш-меню: чек-лист и таблица');
  await synced(a);
  const pageUrl = a.url();
  await a.waitForTimeout(700); await a.screenshot({ path: `${shots}/desk-page.png` });

  await a.click('.nav-item:has-text("Задачи") a');
  await a.waitForSelector('.db-bar');
  await a.click('.lane >> nth=0 >> button.add');
  await a.click('.lane .card >> nth=0');
  await a.waitForSelector('.props .prop');
  await a.fill('.title', 'Купить молоко');
  await a.click('.prop:has-text("Срок") button');
  const d = new Date(); const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await a.fill('.popover input[type=date] >> nth=0', today); await a.click('.popover button:has-text("Ок")');
  await a.click('.crumbs a:has-text("Задачи")');
  await a.waitForSelector('.card:has-text("Купить молоко")'); step('база: доска, свойства, дата');
  await a.waitForTimeout(700); await a.screenshot({ path: `${shots}/desk-board.png` });
  for (const v of ['Таблица', 'Календарь']) { await a.click(`.tab:has-text("${v}")`); await a.waitForSelector(v === 'Таблица' ? 'table.db >> text=Купить молоко' : '.month >> text=Купить молоко'); }
  step('виды таблица и календарь');
  await a.click('.nav-link:has-text("Календарь")'); await a.waitForSelector('.cal-page .ev:has-text("Купить молоко")');
  await a.screenshot({ path: `${shots}/desk-calendar.png` }); step('общий календарь');
  await synced(a);

  // телефон: второе устройство, тот же аккаунт
  const phone = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined });
  const b = await phone.newPage(); watch(b, 'phone');
  await b.goto(base);
  await b.click('.auth-tabs >> text=Вход').catch(() => {});
  if (await b.locator('[name=name]').count()) await b.click('.link');
  await b.fill('[name=email]', 'n@example.com'); await b.fill('[name=password]', 'password123'); await b.click('text=Войти');
  await b.waitForSelector('.home'); await b.waitForSelector('.recent-card:has-text("Тестовая")'); step('второе устройство получило данные');
  await b.waitForSelector('.event-card:has-text("Купить молоко")');
  const fits = () => b.evaluate(() => document.querySelector('.content').offsetWidth === innerWidth && document.documentElement.scrollWidth <= innerWidth);
  assert.ok(await fits(), 'главная не влезает в телефон');
  await b.waitForTimeout(700); await b.screenshot({ path: `${shots}/phone-home.png` });
  await b.goto(pageUrl); await b.waitForSelector('.ProseMirror >> text=Привет из редактора');
  assert.ok(await fits(), 'страница не влезает в телефон');
  await b.screenshot({ path: `${shots}/phone-page.png` });
  await b.click('.burger'); await b.waitForTimeout(450); await b.screenshot({ path: `${shots}/phone-drawer.png` }); await b.mouse.click(370, 400);
  await b.click('.crumb-actions [title=Действия]'); await b.waitForSelector('.popover.sheet'); await b.waitForTimeout(400); await b.screenshot({ path: `${shots}/phone-sheet.png` });
  await b.keyboard.press('Escape'); await b.waitForSelector('.popover', { state: 'detached' }); step('меню и нижняя шторка на телефоне');
  await b.evaluate(() => navigator.serviceWorker.ready);
  await b.waitForTimeout(1000);

  // офлайн: правим, перезагружаем, потом возвращаем сеть
  await phone.setOffline(true);
  await b.click('.ProseMirror p >> nth=0'); await b.keyboard.press('End'); await b.keyboard.type(' ОФФЛАЙН-ПРАВКА');
  await b.waitForTimeout(700);
  await b.reload();
  await b.waitForSelector('.ProseMirror >> text=ОФФЛАЙН-ПРАВКА'); step('офлайн: перезагрузка без сети, правка на месте');
  await b.click('.pill a[title="Календарь"]'); await b.waitForSelector('.cal-page .time-grid');
  await b.waitForTimeout(700); await b.screenshot({ path: `${shots}/phone-calendar.png` });
  await b.click('.pill a[title="ИИ"]'); await b.waitForSelector('.ai-empty'); await b.screenshot({ path: `${shots}/phone-ai.png` });
  await phone.setOffline(false);
  await b.evaluate(() => dispatchEvent(new Event('online')));
  await a.goto(pageUrl); await a.waitForSelector('.ProseMirror >> text=ОФФЛАЙН-ПРАВКА', { timeout: 40000 }); step('после сети правка доехала до компа');

  // живой синк без перезагрузки
  await a.fill('.title', 'Переименовано');
  await b.goto(pageUrl); await b.waitForFunction(() => document.querySelector('.title')?.value === 'Переименовано'); step('живой синк');

  // импорт, картинка, поиск, экспорт
  await a.goto(`${base}/#/settings/data`);
  let chooser = a.waitForEvent('filechooser'); await a.click('text=Выбрать файлы');
  await (await chooser).setFiles([{ name: 'Импорт.md', mimeType: 'text/markdown', buffer: Buffer.from('# Из маркдауна\n\n- [x] готово\n\n<img src=x onerror="window.pwned=1">\n\nуникальноеслово') }, { name: 'Таблица.csv', mimeType: 'text/csv', buffer: Buffer.from('Name,Цена,Дата\nА,10,2026-01-05\nБ,20,2026-02-06') }]);
  await a.waitForSelector('.toast:has-text("Импортировано: 2")');
  assert.equal(await a.evaluate(() => window.pwned), undefined);
  await a.click('.nav-item:has-text("Таблица") a'); await a.waitForSelector('table.db tfoot >> text=Сумма: 30'); step('импорт md и csv');
  await a.goto(`${base}/#/search`); await a.fill('.field.big', 'уникальноеслово'); await a.waitForSelector('.list-row:has-text("Из маркдауна")'); step('полнотекстовый поиск');
  await a.goto(pageUrl); await a.click('.ProseMirror p >> nth=0'); await a.keyboard.press('End'); await a.keyboard.press('Enter');
  await a.keyboard.type('/карт'); await a.waitForSelector('.slash .menu-item.on:has-text("Картинка")'); chooser = a.waitForEvent('filechooser'); await a.keyboard.press('Enter');
  await (await chooser).setFiles('public/icons/icon-192.png');
  await a.waitForFunction(() => document.querySelector('.ProseMirror img[src^="/f/"]')?.naturalWidth > 0); await synced(a); step('загрузка картинки');
  await a.goto(`${base}/#/settings/data`);
  for (const [label, file] of [['Полный бэкап', 'backup.json'], ['Markdown + CSV', 'export.zip']]) {
    const dl = a.waitForEvent('download'); await a.click(`text=${label}`); await (await dl).saveAs(path.join(data, file));
  }
  const backup = JSON.parse(fs.readFileSync(path.join(data, 'backup.json')));
  assert.ok(backup.pages.length >= 5 && Object.keys(backup.files).length === 1); step('экспорт: бэкап и zip');
  const before = await a.locator('.nav-item').count();
  chooser = a.waitForEvent('filechooser'); await a.click('text=Выбрать файлы'); await (await chooser).setFiles(path.join(data, 'export.zip'));
  await a.waitForFunction((n) => document.querySelectorAll('.nav-item').length > n, before);
  chooser = a.waitForEvent('filechooser'); await a.click('text=Выбрать файлы'); await (await chooser).setFiles(path.join(data, 'backup.json'));
  await a.waitForSelector(`.toast:has-text("Импортировано: ${backup.pages.length}")`); step('повторный импорт своих же экспортов');
  await a.goto(`${base}/#/settings/look`); await a.click('text=Тёмная'); await a.goto(pageUrl); await a.waitForSelector('.ProseMirror'); await a.screenshot({ path: `${shots}/desk-dark.png` });

  // ИИ через фейковый OpenAI-совместимый провайдер
  const http = await import('node:http');
  const fake = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.end('data: {"choices":[{"delta":{"content":"Ответ "}}]}\n\ndata: {"choices":[{"delta":{"content":"нейронки"}}]}\n\ndata: [DONE]\n\n'); }).listen(3457);
  await a.goto(`${base}/#/settings/ai`);
  const aiBox = a.locator('.card-box:has(h3:text-is("Подключение"))');
  await aiBox.locator('select').selectOption('custom');
  await aiBox.locator('input[placeholder^="Модель"]').fill('fake');
  await aiBox.locator('input[placeholder^="Base URL"]').fill('http://localhost:3457/v1');
  await aiBox.locator('text=Сохранить').click(); await a.waitForSelector('.toast:has-text("Сохранено")');
  await a.goto(`${base}/#/ai`); await a.fill('.ai-input textarea', 'что по задачам?'); await a.click('.ai-input .send');
  await a.waitForSelector('.msg.assistant:has-text("Ответ нейронки")'); fake.close(); step('ИИ: стрим доходит до чата');

  // чужие не пролезут
  const stranger = await (await browser.newContext()).newPage(); await stranger.goto(base);
  const codes = await stranger.evaluate(async () => [
    (await fetch('/api/me')).status,
    (await fetch('/api/register', { method: 'POST', headers: { 'X-WTN': '1' }, body: JSON.stringify({ email: 'x@y.zz', password: 'password123' }) })).status,
    (await fetch('/api/login', { method: 'POST', body: '{}' })).status,
  ]);
  assert.deepEqual(codes, [401, 403, 403]); step('доступ закрыт без инвайта');
  assert.deepEqual(errors, []);
  console.log('ВСЁ ЗЕЛЁНОЕ, скрины:', shots);
} catch (e) {
  console.error(errors.join('\n'));
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${shots}/fail-${i}.png` }).catch(() => {});
  console.error('скрины:', shots);
  throw e;
} finally { await browser.close(); srv.kill(); }
