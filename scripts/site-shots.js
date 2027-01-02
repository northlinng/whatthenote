// Скриншоты для сайта /about: поднимает сервер с демо-данными и снимает настоящее приложение.
// Запуск: npm run build && node scripts/site-shots.js
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wtn-shots-'));
const PORT = 3490; const AI = 3491; const base = `http://localhost:${PORT}`; const out = 'public/about/img';
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

let reply = '';
const fake = http.createServer(async (req, res) => {
  for await (const _ of req) { /* тело не нужно */ }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\ndata: [DONE]\n\n`);
}).listen(AI);
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, DATA_DIR: data, AI_PROVIDER: 'custom', AI_BASE_URL: `http://127.0.0.1:${AI}/v1`, AI_MODEL: 'demo', AI_API_KEY: 'x' }, stdio: 'inherit' });
process.on('exit', () => srv.kill());
await new Promise((r) => setTimeout(r, 900));

const page = (title, icon, markdown, extra = {}) => ({ title, icon, markdown, ...extra });
const demo = [
  page('Сейчас', '🏠', '> 💡 Одна мысль на сегодня: **меньше вкладок, больше заметок.**\n\n## В фокусе\n\n- [x] Разобрать входящие\n- [ ] Дописать конспект про [[Сети]]\n- [ ] Вечером переслушать [[Полка пластинок]]\n\n## Рядом\n\n[[Проекты]] · [[Мозг]] · [[Дневник]]', { favorite: true, cover: 'linen' }),
  page('Мозг', '🧠', 'Всё, что жалко забыть.', { favorite: true, cover: 'mist', subpages: 'cards', children: [
    page('Сети', '🌐', '## Коротко\n\nDNS переводит имя в адрес, а [[Nginx]] решает, кому отдать запрос.\n\n- A — имя в IPv4\n- AAAA — имя в IPv6\n- CNAME — имя в другое имя\n\n> Сначала проверь DNS. Почти всегда это DNS.', { cover: 'night', font: 'serif' }),
    page('Nginx', '🚦', 'Обратный прокси перед [[Домашний сервер]]. Основы: [[Сети]] и [[Линукс]].'),
    page('Линукс', '🐧', 'Шпаргалка по командам. См. [[Домашний сервер]].'),
    page('Идеи', '💡', 'Сайт-книга, [[Полка пластинок]], [[Проекты]].'),
  ] }),
  { type: 'database', title: 'Проекты', icon: '🚀', props: [{ name: 'Статус', type: 'status', options: ['В планах', 'В работе', 'Готово'] }, { name: 'Срок', type: 'date' }], views: [{ type: 'board', name: 'Доска' }, { type: 'table', name: 'Таблица' }], rows: [
    { title: 'Домашний сервер', icon: '🖥', values: { Статус: 'В работе', Срок: day(2) }, markdown: 'Держится на [[Линукс]] и [[Nginx]].' },
    { title: 'Сайт-портфолио', icon: '🌿', values: { Статус: 'В работе', Срок: day(5) } },
    { title: 'Выучить Docker', icon: '🐳', values: { Статус: 'В планах', Срок: day(9) } },
    { title: 'Фотоархив', icon: '📷', values: { Статус: 'В планах', Срок: day(14) } },
    { title: 'Резервные копии', icon: '🗄', values: { Статус: 'Готово', Срок: day(-3) } },
  ] },
  page('Полка пластинок', '🎧', '## Крутится\n\n- Утренние альбомы\n- Ночные альбомы\n\nЗаписи о них живут в [[Дневник]].', { cover: 'graphite' }),
  page('Дневник', '📓', 'Про [[Сети]], [[Идеи]] и погоду.'),
];

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/opt/pw-browsers/chromium' });
try {
  const ctx = await browser.newContext({ viewport: { width: 1240, height: 780 }, deviceScaleFactor: 1.5, colorScheme: 'light' });
  const a = await ctx.newPage();
  await a.goto(base); await a.waitForSelector('.auth-card');
  await a.fill('[name=name]', 'Алиса'); await a.fill('[name=email]', 'alisa@example.com'); await a.fill('[name=password]', 'password123');
  await a.click('text=Создать аккаунт'); await a.waitForSelector('.home');
  reply = `Собираю.\n\n\`\`\`wtn\n${JSON.stringify({ do: 'create_workspace', name: 'Мой мозг', icon: '🧠', pages: demo })}\n\`\`\``;
  await a.goto(`${base}/#/ai`); await a.fill('.composer textarea', 'Собери мне воркспейс под жизнь и проекты'); await a.click('.send');
  await a.click('.action .do'); await a.waitForSelector('.action .btn:has-text("Готово")', { timeout: 60000 });
  await a.waitForTimeout(2500);

  const shot = async (p, name) => { await p.waitForTimeout(900); await p.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove())); await p.screenshot({ path: `${out}/${name}.jpg`, quality: 82, type: 'jpeg' }); };
  const nav = (title) => a.click(`.nav-scroll a:has-text("${title}") >> nth=0`);
  await nav('Сейчас'); await shot(a, 'home');
  await nav('Проекты'); await shot(a, 'board');
  await a.goto(`${base}/#/graph`); await a.waitForTimeout(3500); await shot(a, 'graph');
  await a.goto(`${base}/#/calendar`); await a.selectOption('.cal-head select', 'month'); await shot(a, 'calendar');

  const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: 'light', storageState: await ctx.storageState() });
  const b = await phone.newPage();
  await b.goto(`${base}/#/home`); await b.waitForSelector('.home');
  // выбрать демо-воркспейс на втором устройстве
  const ws = await b.evaluate(async () => (await (await fetch('/api/me')).json()).workspaces.find((w) => w.name === 'Мой мозг').id);
  await b.evaluate((id) => localStorage.setItem('wtn-ws', JSON.stringify(id)), ws);
  await b.reload(); await b.waitForSelector('.home'); await b.waitForTimeout(1500);
  const open = async (title) => { await b.goto(`${base}/#/search`); await b.fill('.search input', title); await b.click(`.results a.hit:has-text("${title}") >> nth=0`); await b.waitForSelector(`.here:has-text("${title}")`); };
  await open('Сейчас'); await shot(b, 'phone-now');
  await open('Сети'); await shot(b, 'phone-note');
  await b.goto(`${base}/#/ai`); await b.waitForSelector('.composer textarea');
  reply = `Вижу, что горит: **Домашний сервер** через два дня. Поставлю на завтра вечер, чтобы не подгорело.\n\n\`\`\`wtn\n${JSON.stringify({ do: 'add_event', title: 'Добить домашний сервер', start: `${day(1)}T19:00` })}\n\`\`\``;
  await b.click('.chats-btn button[title="Новый чат"]'); await b.fill('.composer textarea', 'Что у меня горит?'); await b.click('.send');
  await b.waitForSelector('.action', { timeout: 20000 }); await b.evaluate(() => document.activeElement.blur()); await shot(b, 'phone-ai');
} finally { await browser.close(); srv.kill(); fake.close(); }
