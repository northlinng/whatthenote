// E2E 2.0: главная, поиск, профиль, обои, чаты ИИ, сборка структуры, [ссылки], телефон.
import { chromium, devices } from 'playwright';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wtn-'));
const PORT = 3458; const base = `http://localhost:${PORT}`;
const shots = process.env.SHOTS || '/tmp/shots2'; fs.mkdirSync(shots, { recursive: true });
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, DATA_DIR: data }, stdio: 'ignore' });
process.on('exit', () => srv.kill());
await new Promise((r) => setTimeout(r, 900));

const build = { do: 'build', pages: [
  { type: 'database', title: 'Проекты', icon: '📦', props: [{ name: 'Статус', type: 'status' }], rows: [{ title: 'Альбом' }, { title: 'Сайт' }] },
  { type: 'database', title: 'Дела', icon: '🧨', subitems: true,
    props: [{ name: 'Статус', type: 'status' }, { name: 'Срок', type: 'date' }, { name: 'Часы', type: 'number' }, { name: 'Ставка', type: 'number' },
      { name: 'Сумма', type: 'formula', expr: 'prop("Часы") * prop("Ставка")' }, { name: 'Проект', type: 'relation', target: 'Проекты', back: 'Задачи проекта' }, { name: 'Код', type: 'id', prefix: 'T' }, { name: 'Вложения', type: 'files' }],
    views: [{ type: 'table', name: 'Таблица' }, { type: 'timeline', name: 'Таймлайн', date: 'Срок' }, { type: 'chart', name: 'Диаграмма', chart: { x: 'Статус', y: 'Часы', fn: 'sum' } }, { type: 'board', name: 'Доска' }, { type: 'list', name: 'По проектам', by: 'Проект' }],
    rows: [
      { title: 'Записать демо', values: { Статус: 'В работе', Срок: new Date().toISOString().slice(0, 10), Часы: 4, Ставка: 10, Проект: ['Альбом'] } },
      { title: 'Свести', parent: 'Записать демо', values: { Статус: 'Не начато', Срок: new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10), Часы: 6, Ставка: 10, Проект: ['Альбом'] } },
      { title: 'Сверстать', values: { Статус: 'Готово', Часы: 2, Ставка: 20, Проект: ['Сайт'] } },
    ] },
] };
const reply = `Собрал.\n\n\`\`\`wtn\n${JSON.stringify(build)}\n\`\`\``;
let slow = false;
const fake = http.createServer(async (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  for (let i = 0; i < reply.length; i += 40) { res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply.slice(i, i + 40) } }] })}\n\n`); if (slow) await new Promise((r) => setTimeout(r, 90)); }
  res.end('data: [DONE]\n\n');
}).listen(3459);

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
const errors = [];
const watch = (p, tag) => { p.on('pageerror', (e) => errors.push(`${tag}: ${e.stack}`)); p.on('console', (m) => { if (/api\//.test(m.text())) console.log(m.text()); if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${tag}: ${m.text()}`); }); };
const step = (s) => console.log('✔', s);
const shot = async (p, n) => { await p.waitForTimeout(800); await p.screenshot({ path: `${shots}/${n}.png` }); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
try {
  const desk = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  const a = await desk.newPage(); watch(a, 'desk');
  await a.goto(base); await a.waitForSelector('.auth-card');
  await a.fill('[name=name]', 'Норт'); await a.fill('[name=email]', 'n@example.com'); await a.fill('[name=password]', 'password123');
  await a.click('text=Создать аккаунт'); await a.waitForSelector('.home');
  await a.goto(`${base}/#/settings/ai`); const box = a.locator('.card-box:has(h3:text-is("Подключение"))');
  await box.locator('select').selectOption('custom'); await box.locator('input[placeholder^="Модель"]').fill('fake'); await box.locator('input[placeholder^="Base URL"]').fill('http://localhost:3459/v1');
  await box.locator('text=Сохранить').click(); await a.waitForSelector('.toast:has-text("Сохранено")');
  await a.goto(`${base}/#/ai`); await a.fill('.composer textarea', 'собери'); await a.click('.composer .send');
  await a.click('.action button.do'); await a.waitForSelector('.nav-item:has-text("Дела")');
  await a.click('.tree .nav-item:has-text("Дела") a'); await a.waitForSelector('table.db');
  const tr = (t) => a.locator('table.db tbody tr', { hasText: t }).first();
  const table = await a.locator('table.db').innerText();
  for (const s of ['40', '60', 'T-1', 'T-3', 'Альбом']) assert.ok(table.includes(s), `в таблице нет ${s}`);
  assert.equal(await a.locator('table.db .twist:not(.leaf)').count(), 1, 'нет подзадач');
  await shot(a, 'db-table'); step('формулы, ID, подзадачи');
  await a.locator('table.db .twist:not(.leaf)').click(); assert.equal(await a.locator('table.db tbody tr').count(), 2);
  await a.locator('table.db .twist:not(.leaf)').click(); step('сворачивание');

  // ширина, порядок, скрытие, подсчёты
  const th = a.locator('th', { hasText: 'Часы' }); const w = (await th.boundingBox()).width;
  const grip = await th.locator('.col-grip').boundingBox();
  await a.mouse.move(grip.x + 4, grip.y + 8); await a.mouse.down(); await a.mouse.move(grip.x + 94, grip.y + 8, { steps: 4 }); await a.mouse.up(); await a.waitForTimeout(400);
  assert.ok((await th.boundingBox()).width > w + 40, 'колонка не тянется');
  await a.click('th button:has-text("Ставка")'); await a.click('.menu-item:has-text("Скрыть")'); await a.waitForTimeout(300);
  assert.equal(await a.locator('th:has-text("Ставка")').count(), 0);
  await a.locator('tfoot .calc').nth(3).click(); await a.click('.menu-item:has-text("Заполнено")'); step('колонки и подсчёты');

  // фильтр «или» и две сортировки
  const addFilter = async (prop, op, value) => { await a.click('.db-bar .btn[title="Фильтр"]'); const p = a.locator('.popover'); await p.locator('select').nth(0).selectOption({ label: prop }); await p.locator('select').nth(1).selectOption(op); if (value !== undefined) await p.locator('input.field, select.field >> nth=2').first().fill(value); await p.locator('text=Добавить фильтр').click(); await a.waitForTimeout(250); };
  await addFilter('Часы', 'gt', '3'); assert.equal(await a.locator('table.db tbody tr').count(), 2);
  await addFilter('Название', 'contains', 'Сверст'); assert.equal(await a.locator('table.db tbody tr').count(), 0);
  await a.click('.db-bar .btn[title="Фильтр"]'); await a.click('.popover button:has-text("Любое")'); await a.waitForTimeout(250); assert.equal(await a.locator('table.db tbody tr').count(), 3);
  for (let i = 0; i < 2; i++) { await a.click('.db-bar .btn[title="Фильтр"]'); await a.locator('.popover .rule button').first().click(); await a.waitForTimeout(250); }
  await a.click('.db-bar .btn[title="Сортировка"]'); await a.locator('.popover select').first().selectOption({ label: 'Часы' }); await a.locator('.popover select').nth(1).selectOption('-1'); await a.click('.popover >> text=Добавить сортировку'); await a.waitForTimeout(250);
  step('фильтры и сортировки');

  // редактор формул
  await a.click('th button:has-text("Сумма")'); await a.click('.menu-item:has-text("Изменить формулу")');
  await a.fill('.modal textarea', 'prop("Нет такого")'); assert.ok((await a.locator('.formula-out.bad').innerText()).includes('Нет свойства'));
  await a.fill('.modal textarea', 'prop("Часы") * prop("Ставка") + 1'); await shot(a, 'db-formula'); await a.click('.modal >> text=Сохранить'); await a.waitForSelector('table.db >> text=61'); step('редактор формул');

  // файлы
  const chooser = a.waitForEvent('filechooser');
  await tr('Сверстать').locator('td').nth(await a.locator('thead th').allInnerTexts().then((t) => t.findIndex((x) => x.includes('Вложения')))).click();
  await a.click('.popover >> text=Добавить файл'); await (await chooser).setFiles({ name: 'макет.png', mimeType: 'image/png', buffer: PNG });
  await a.waitForSelector('table.db .files >> text=макет.png'); step('файлы');

  await a.click('.tab:has-text("Таймлайн")'); await a.waitForSelector('.tl-bar'); await shot(a, 'db-timeline');
  const bar = a.locator('.tl-bar', { hasText: 'Записать' }); const bb = await bar.boundingBox();
  await a.mouse.move(bb.x + 15, bb.y + 10); await a.mouse.down(); await a.mouse.move(bb.x + 15 + 72, bb.y + 10, { steps: 5 }); await a.mouse.up(); await a.waitForTimeout(500);
  assert.ok(Math.abs((await bar.boundingBox()).x - bb.x - 72) < 40, 'полоса не переехала'); step('таймлайн');
  await a.click('.tab:has-text("Диаграмма")'); await a.waitForSelector('.bar-row'); await shot(a, 'db-chart');
  await a.click('.db-bar .btn[title="Настройки вида"]'); await a.click('.menu-item:has-text("Настроить диаграмму")'); await a.locator('.popover select').first().selectOption('donut'); await a.waitForSelector('.donut .ring'); await shot(a, 'db-donut'); step('диаграммы');
  await a.click('.tab:has-text("Доска")'); await a.waitForSelector('.lane'); await shot(a, 'db-board');
  await a.click('.tab:has-text("По проектам")'); await a.waitForSelector('.group-head'); await shot(a, 'db-groups'); step('доска и группы');

  // обратная связь появилась у проектов
  await a.click('.tree .nav-item:has-text("Проекты") a'); await a.waitForSelector('table.db >> text=Задачи проекта');
  const projects = await a.locator('table.db').innerText(); assert.ok(projects.includes('Записать демо') && projects.includes('Сверстать'), 'нет обратной связи');
  const col = await a.locator('thead th').allInnerTexts().then((t) => t.findIndex((x) => x.includes('Задачи проекта')));
  await tr('Сайт').locator('td').nth(col).click(); await a.click('.popover .menu-item:has-text("Свести")'); await a.waitForTimeout(400);
  await a.click('.tree .nav-item:has-text("Дела") a'); await a.click('.tab:has-text("Таблица")'); await a.waitForSelector('table.db');
  assert.ok((await tr('Свести').innerText()).includes('Сайт'), 'двусторонняя связь не синхронит'); step('двусторонняя связь');

  const phone = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined });
  const b = await phone.newPage(); watch(b, 'phone');
  await b.goto(base); await b.waitForSelector('.auth-card'); if (await b.locator('[name=name]').count()) await b.click('.auth-tabs >> text=Вход');
  await b.fill('[name=email]', 'n@example.com'); await b.fill('[name=password]', 'password123'); await b.click('text=Войти'); await b.waitForSelector('.home');
  await b.goto(a.url()); await b.waitForSelector('table.db'); await shot(b, 'dbp-table');
  for (const [tab, sel, n] of [['Таймлайн', '.tl-bar', 'timeline'], ['Диаграмма', '.chart', 'chart'], ['По проектам', '.group-head', 'groups']]) {
    await b.click(`.tab:has-text("${tab}")`); await b.waitForSelector(sel); await shot(b, `dbp-${n}`);
    assert.ok(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n} шире экрана`);
  }
  assert.deepEqual(errors, []);
  console.log('БАЗЫ ЗЕЛЁНЫЕ');
} catch (e) {
  console.error(errors.join('\n'));
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${shots}/fail-${i}.png` }).catch(() => {});
  throw e;
} finally { await browser.close(); srv.kill(); fake.close(); }
