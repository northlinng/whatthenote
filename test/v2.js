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
  { title: 'Командный центр', icon: '🧭', favorite: true, markdown: '> [!💡] Статус: живой\n\n## Навигация\n\n- [[Задачи проектов]]\n- [Музыка]\n\n## В фокусе\n\n{{база:Задачи проектов}}\n\n## Инбокс\n\n- [ ] первое', children: [{ title: 'Музыка', icon: '🎵', markdown: 'Oasis и компания' }] },
  { title: 'Дневник', icon: '📓', subpages: 'cards', markdown: ':::columns\nЛевая колонка\n\n- [ ] дело\n+++\nПравая колонка\n:::\n\n{{база:Задачи проектов | вид=доска; фильтр=Статус:В работе}}', children: [{ title: 'Понедельник', icon: '🌧', markdown: 'Шёл дождь, кодил весь день' }, { title: 'Вторник с очень длинным названием, чтобы проверить обрезку', markdown: 'Ничего' }, { title: 'Среда' }] },
  { type: 'database', title: 'Проекты', icon: '🚀', props: [{ name: 'Прогресс', type: 'rollup', backlink: 'Задачи проектов.Проект', fn: 'done' }, { name: 'Задач', type: 'rollup', backlink: 'Задачи проектов.Проект', fn: 'count' }], rows: [{ title: 'masterplan' }], templates: [{ name: 'Новый проект', icon: '🚀', markdown: '## Зачем\n\nпотому что' }] },
  { type: 'database', title: 'Задачи проектов', icon: '🗂', props: [{ name: 'Статус', type: 'status', options: ['В планах', 'В работе', 'Готово'] }, { name: 'Срок', type: 'date' }, { name: 'Проект', type: 'relation', target: 'Проекты' }], views: [{ type: 'table', name: 'Таблица' }], rows: [{ title: 'Добить релиз', values: { 'Статус': 'В работе', 'Проект': 'masterplan' } }, { title: 'Старое дело', values: { 'Статус': 'Готово', 'Проект': 'masterplan' } }] },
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
  await a.goto(base); await a.waitForSelector('.auth-card'); await shot(a, 'desk-auth');
  await a.fill('[name=name]', 'Норт'); await a.fill('[name=email]', 'n@example.com'); await a.fill('[name=password]', 'password123');
  await a.click('text=Создать аккаунт'); await a.waitForSelector('.home'); await a.waitForSelector('.nav-item:has-text("Задачи")');
  await a.fill('.capture textarea', 'купить гитарные струны'); await a.click('.capture .send'); await shot(a, 'desk-home'); step('главная и быстрый захват');

  await a.keyboard.press('Control+k'); await a.fill('.palette .field.big', 'струн'); await a.waitForSelector('.palette .hit'); await shot(a, 'desk-palette'); await a.keyboard.press('Escape');
  await a.goto(`${base}/#/search`); await a.fill('.search .field.big', 'стар'); await a.waitForSelector('.results .hit'); await shot(a, 'desk-search'); step('поиск и палитра');

  await a.goto(`${base}/#/settings/profile`); await a.waitForSelector('.card-box'); await shot(a, 'desk-profile');
  const api = (method, url, body) => a.evaluate(async ([method, url, body]) => { const r = await fetch(url, { method, headers: { 'X-WTN': '1', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); if (!r.ok) console.log(url, r.status, await r.text()); return r.status; }, [method, url, body]);
  assert.equal(await api('PATCH', '/api/me', { username: 'northling', profile: { job: 'вайбкодер', company: 'masterplan' } }), 200);
  assert.equal(await api('PATCH', '/api/me', { username: 'A B' }), 400);
  assert.equal(await api('POST', '/api/me/password', { current: 'nope', next: 'password456' }), 403);
  assert.equal(await api('POST', '/api/me/password', { current: 'password123', next: 'password456' }), 200);
  await a.reload(); await a.waitForSelector('.card-box');
  let chooser = a.waitForEvent('filechooser'); await a.click('.avatar-edit'); await (await chooser).setFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await a.waitForSelector('.avatar.huge img'); step('профиль, юзернейм, пароль, аватарка');
  await a.goto(`${base}/#/settings/security`); await a.waitForSelector('.card-box'); await shot(a, 'desk-security');

  await a.goto(`${base}/#/settings/look`); await a.click('.wall-card:has-text("Топо")').catch(async () => a.click('.wall-card >> nth=9'));
  await shot(a, 'desk-look');
  await a.goto(`${base}/#/home`); await shot(a, 'desk-home-wall');

  await a.goto(`${base}/#/settings/ai`); const box = a.locator('.card-box:has(h3:text-is("Подключение"))');
  await box.locator('select').selectOption('custom'); await box.locator('input[placeholder^="Модель"]').fill('fake'); await box.locator('input[placeholder^="Base URL"]').fill('http://localhost:3459/v1');
  await box.locator('text=Сохранить').click(); await a.waitForSelector('.toast:has-text("Сохранено")');
  await a.goto(`${base}/#/ai`); await a.waitForSelector('.ai-empty'); await shot(a, 'desk-ai-empty');
  slow = true;
  await a.fill('.composer textarea', 'собери мне командный центр'); await a.click('.composer .send');
  await a.waitForTimeout(500); await a.reload(); // ушли посреди ответа
  await a.waitForSelector('.action button.do', { timeout: 20000 }); step('ответ дописался на сервере после перезагрузки');
  slow = false; await shot(a, 'desk-ai-card');
  await a.click('.action button.do'); await a.waitForSelector('.action button:has-text("Готово")', { timeout: 20000 }); await a.click('.action button:has-text("Готово")');
  await a.waitForSelector('.ProseMirror .dbview table >> text=Добить релиз');
  assert.ok(await a.locator('.ProseMirror .mention').count() >= 2, 'скобки не ожили');
  assert.ok(!(await a.locator('.ProseMirror').innerText()).includes('[['), 'остались скобки');
  await shot(a, 'desk-built'); step('сборка структуры: ссылки, виджет базы, чек-лист');
  // ---- багфиксы ----
  const row = (t) => a.locator('.tree .nav-item', { hasText: t }).first();
  await row('Дневник').locator('a').click(); await a.waitForSelector('.sub-card >> text=Понедельник');
  assert.equal(await a.locator('.ProseMirror [data-columns], .ProseMirror div[data-column]').count() >= 2, true, 'нет колонок');
  await a.waitForSelector('.ProseMirror .dbview .board'); 
  assert.ok((await a.locator('.ProseMirror .dbview').innerText()).includes('Добить релиз'));
  assert.ok(!(await a.locator('.ProseMirror .dbview').innerText()).includes('Старое дело'), 'фильтр вида не сработал');
  await a.locator('.subpages').scrollIntoViewIfNeeded(); await shot(a, 'fix-diary'); step('колонки, свой вид с фильтром, подстраницы карточками');
  await a.click('.sub-head button:has-text("Список")'); await a.waitForSelector('.sub-list >> text=Среда'); await a.click('.sub-head button:has-text("Карточки")');

  // мышью: внутрь, потом обратно перед
  const dragTo = async (from, to, k) => { const s = await row(from).boundingBox(); const t = await row(to).boundingBox(); await a.mouse.move(s.x + 60, s.y + s.height / 2); await a.mouse.down(); await a.mouse.move(s.x + 70, s.y + s.height / 2 + 12); await a.mouse.move(t.x + 60, t.y + t.height * k, { steps: 6 }); await a.mouse.up(); await a.waitForTimeout(400); };
  const level = (t) => row(t).evaluate((e) => +e.style.getPropertyValue('--depth'));
  await dragTo('Задачи проектов', 'Дневник', 0.5); assert.equal(await level('Задачи проектов'), 1, 'не стала подстраницей'); step('перетащил в подстраницы');
  await dragTo('Задачи проектов', 'Дневник', 0.1); assert.equal(await level('Задачи проектов'), 0, 'не вытащилась'); step('перетащил обратно');
  // путь до открытой страницы раскрывается сам
  await row('Дневник').locator('.twist').click(); await a.waitForTimeout(300);
  const tueHref = await a.locator('.sub-card', { hasText: 'Вторник' }).getAttribute('href');
  await a.goto(`${base}/#/home`); await a.goto(base + '/' + tueHref); await a.waitForSelector('.tree .nav-item.on:has-text("Вторник")'); step('дерево раскрывается до открытой страницы');
  assert.equal(await row('Среда').locator('button.twist').count(), 0, 'у пустой страницы не должно быть стрелки');
  // плашка умирает сама
  await row('Среда').click({ button: 'right' }); await a.click('.menu-item:has-text("В корзину")'); await a.waitForSelector('.toast'); await shot(a, 'fix-toast');
  await a.waitForSelector('.toast', { state: 'detached', timeout: 9000 }); step('плашка исчезает');

  await a.locator('.tree .nav-item a', { hasText: /^.{0,3}Проекты$/ }).click(); await a.waitForSelector('table.db .progress >> text=50%'); step('сводка: прогресс проекта');
  await shot(a, 'fix-rollup');
  await a.click('.db-bar .btn[title="Настройки вида"]'); await a.click('.menu-item:has-text("Шаблон «Новый проект»")'); await a.waitForSelector('.ProseMirror h2:has-text("Зачем")'); step('шаблон записи');

  await a.goto(`${base}/#/ai`); await a.waitForSelector('.chat-item'); await a.click('.chats > .btn'); await a.waitForSelector('.ai-empty'); step('несколько чатов');

  await a.goto(`${base}/#/settings/look`); await a.click('text=Тёмная'); await shot(a, 'dark-look');
  await a.goto(`${base}/#/home`); await shot(a, 'dark-home');
  await a.click('.nav-item:has-text("Командный центр") a'); await shot(a, 'dark-built');

  const phone = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined });
  const b = await phone.newPage(); watch(b, 'phone');
  await b.goto(base); await b.waitForSelector('.auth-card'); if (await b.locator('[name=name]').count()) await b.click('.auth-card .link');
  await b.fill('[name=email]', 'northling'); await b.fill('[name=password]', 'password456'); await b.click('text=Войти');
  await b.waitForSelector('.home'); step('вход по юзернейму');
  for (const [hash, n] of [['home', 'home'], ['search', 'search'], ['ai', 'ai'], ['settings/profile', 'profile'], ['settings/look', 'look'], ['calendar', 'calendar']]) {
    await b.goto(`${base}/#/${hash}`); await shot(b, `phone-${n}`);
    const wide = await b.evaluate(() => [...document.querySelectorAll('.content *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.table-scroll,.board,.shelf,.filters,.month,.db-bar,.tabs,.wall')).slice(0, 3).map((e) => e.className));
    if (wide.length) console.log('шире экрана:', n, wide);
  }
  // пальцем: долгий тап и перенос
  await b.goto(`${base}/#/home`); await b.waitForSelector('.home'); await b.click('.burger'); await b.waitForTimeout(600); await shot(b, 'phone-drawer');
  const cdp = await phone.newCDPSession(b);
  const prow = (t) => b.locator('.tree .nav-item', { hasText: t }).first();
  // цель должна быть не у самого края списка, иначе под пальцем включится автопрокрутка
  await b.locator('.nav-scroll').evaluate((e) => { e.scrollTop = e.scrollHeight; });
  const s1 = await prow('Задачи проектов').boundingBox(); const t1 = await prow('Дневник').boundingBox();
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', s1.x + 70, s1.y + 15); await b.waitForTimeout(550);
  for (let i = 1; i <= 8; i++) await touch('touchMove', s1.x + 70, s1.y + 15 + ((t1.y + t1.height / 2 - s1.y - 15) * i) / 8);
  await shot(b, 'phone-drag');
  await touch('touchEnd'); await b.waitForTimeout(600);
  assert.equal(await prow('Задачи проектов').evaluate((e) => +e.style.getPropertyValue('--depth')), 1, 'пальцем не переносится');
  step('перенос пальцем');
  await b.click('.tree .nav-item a:has-text("Дневник")'); await b.waitForSelector('.sub-card'); await shot(b, 'phone-diary');
  await b.locator('.subpages').scrollIntoViewIfNeeded(); await shot(b, 'phone-subs');
  assert.ok(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log('ВСЁ ЗЕЛЁНОЕ');
} catch (e) {
  console.error(errors.join('\n'));
  for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${shots}/fail-${i}.png` }).catch(() => {});
  throw e;
} finally { await browser.close(); srv.kill(); fake.close(); }
