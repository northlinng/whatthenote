// Главная: записать, продолжить, что сегодня, избранное и недавнее. Блоки настраиваются.
import { store } from './store.js';
import { h, modal, toast, dismiss } from './ui.js';
import { icon, pIcon } from './icons.js';
import { app, go, name, guard, canEdit, pages, events, reminders, today, plainText } from './state.js';
import { prefs, setPrefs, avatar } from './look.js';
import { fmtDate, ymd, addDays } from './calendar.js';
import { coverStyle } from './database.js';
import { setContent } from './io.js';
import { allTemplates, tasksDb } from './templates.js';
import { mdToHtml } from './editor.js';

const SECTIONS = [['capture', 'Быстрая запись'], ['today', 'Сегодня'], ['continue', 'Продолжить'], ['favorites', 'Избранное'], ['recent', 'Недавнее'], ['templates', 'Шаблоны']];
const layout = () => {
  const saved = prefs().home || {};
  const order = [...new Set([...(saved.order || []), ...SECTIONS.map(([k]) => k)])].filter((k) => SECTIONS.some(([s]) => s === k));
  return { order, hidden: saved.hidden || [] };
};
let mode = 'note';

const ago = (t) => {
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} мин назад`;
  if (min < 1440) return `${Math.round(min / 60)} ч назад`;
  return new Date(t).toLocaleDateString('ru', { day: 'numeric', month: 'short' });
};

async function capture(text) {
  const [first, ...rest] = text.split('\n');
  if (mode === 'ai') { sessionStorage.setItem('wtn-q', text); return go('#/ai'); }
  if (mode === 'task') {
    const db = store.all().find((p) => p.type === 'database' && p.title === 'Задачи' && store.alive(p))?.id || tasksDb({});
    const { props } = store.page(db);
    const date = props.find((p) => p.type === 'date'); const status = props.find((p) => p.type === 'status');
    const tomorrow = /(^|\s)завтра(\s|$)/i.test(first);
    const id = store.create({ parent: db, title: first.replace(/(^|\s)(сегодня|завтра)(?=\s|$)/gi, ' ').trim() || first, ...(date ? { [`p:${date.id}`]: { start: ymd(addDays(new Date(), tomorrow ? 1 : 0)) } } : {}), ...(status ? { [`p:${status.id}`]: status.options[0].id } : {}) });
    return toast(tomorrow ? 'Задача на завтра' : 'Задача на сегодня', ['Открыть', () => go(`#/p/${id}`)]);
  }
  const id = store.create({ title: first.slice(0, 200) });
  if (rest.join('').trim()) await setContent(id, mdToHtml(rest.join('\n')));
  toast('Записал', ['Открыть', () => go(`#/p/${id}`)]);
}

function captureBox() {
  const input = h('textarea', { rows: 1, 'aria-label': 'Быстрая запись' });
  const hints = { note: 'Мысль, идея, заголовок заметки…', task: 'Что сделать? Можно «… завтра»', ai: 'Спроси или попроси собрать что-нибудь' };
  const modes = [['note', 'page', 'Заметка'], ['task', 'check', 'Задача'], ['ai', 'ai', 'ИИ']].map(([v, ic, label]) => h('button', { type: 'button', 'data-mode': v, onclick: () => { mode = v; paint(); input.focus(); } }, icon(ic), label));
  const paint = () => { input.placeholder = hints[mode]; modes.forEach((b) => b.classList.toggle('on', b.dataset.mode === mode)); };
  const grow = () => { input.style.height = 'auto'; input.style.height = `${input.scrollHeight}px`; };
  const submit = () => { const text = input.value.trim(); if (!text) return input.focus(); input.value = ''; grow(); guard(() => capture(text)); };
  input.oninput = grow;
  input.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } };
  paint();
  return h('form.capture', { onsubmit: (e) => { e.preventDefault(); submit(); } }, input,
    h('div.capture-bar', {}, h('div.seg', {}, modes), h('button.send', { title: 'Записать' }, icon('send'))));
}

const row = (p, meta) => h('a.list-row', { href: `#/p/${p.id}`, 'data-page': p.id }, h('span.tile', {}, pIcon(p)), h('span.row-text', {}, h('b.ell', {}, name(p)), meta ? h('small.ell', {}, meta) : null));
const section = (title, link, ...kids) => h('section', {}, h('div.sec', {}, h('h2', {}, title), link || ''), ...kids);

function customize(redraw) {
  const body = h('div.sortable');
  const paint = () => {
    const { order, hidden } = layout();
    const save = (patch) => { setPrefs({ home: { order, hidden, ...patch } }); paint(); redraw(); };
    body.replaceChildren(...order.map((k, i) => h('div.sort-row', {},
      h('label', {}, h('input', { type: 'checkbox', checked: !hidden.includes(k), onchange: () => save({ hidden: hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k] }) }), SECTIONS.find(([s]) => s === k)[1]),
      h('button.icon-btn', { title: 'Выше', disabled: !i, onclick: () => { const next = [...order]; next.splice(i - 1, 0, ...next.splice(i, 1)); save({ order: next }); } }, icon('up')),
      h('button.icon-btn', { title: 'Ниже', disabled: i === order.length - 1, onclick: () => { const next = [...order]; next.splice(i + 1, 0, ...next.splice(i, 1)); save({ order: next }); } }, icon('arrowDown')))));
  };
  paint();
  const bg = modal('Что показывать на главной', [body, h('div.row.end', {}, h('button.btn.primary', { onclick: () => dismiss(bg) }, 'Готово'))]);
}

export function home(main, cleanup) {
  const host = h('div.home');
  main.append(host);
  const box = canEdit() ? captureBox() : null;
  const excerpts = new Map();
  const draw = () => {
    const now = new Date(); const hour = now.getHours();
    const hello = hour < 5 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
    const day = today();
    const all = [...events(), ...reminders()].sort((a, b) => a.start.localeCompare(b.start));
    const late = all.filter((e) => e.todo && !e.done && (e.end || e.start).slice(0, 10) < day);
    const todays = all.filter((e) => e.start.slice(0, 10) <= day && (e.end || e.start).slice(0, 10) >= day);
    const next = all.filter((e) => e.start.slice(0, 10) > day && e.start.slice(0, 10) <= ymd(addDays(now, 14)) && !e.done).slice(0, 4);
    const recent = pages().sort((a, b) => b.updated - a.updated);
    const favs = pages().filter((p) => p.fav);
    const last = recent.find((p) => p.type !== 'database');
    const agenda = (e, late_) => h(`div.agenda${e.done ? '.done' : ''}${late_ ? '.late' : ''}`, {},
      e.todo ? h('button.tick', { title: e.done ? 'Вернуть' : 'Сделано', disabled: !canEdit(), onclick: e.toggle }, e.done ? icon('check') : '') : h('span.tick.event', {}, icon(e.remind ? 'clock' : 'calendar')),
      h('a.event-card', { href: `#/p/${e.id}`, 'data-page': e.id }, h('b.ell', {}, e.title || 'Без названия'), h('small', {}, late_ || e.start.slice(0, 10) !== day ? fmtDate(e.start) : e.start.includes('T') ? e.start.slice(11, 16) : 'весь день')));
    const parts = {
      capture: () => box,
      today: () => section('Сегодня', h('a', { href: '#/calendar' }, 'Календарь'),
        late.length || todays.length ? h('div.panel', {}, late.slice(0, 5).map((e) => agenda(e, true)), todays.map((e) => agenda(e))) : h('p.blank', {}, 'На сегодня ничего. Редкая удача.'),
        next.length ? [h('h3', {}, 'Дальше'), h('div.panel', {}, next.map((e) => agenda(e)))] : null),
      continue: () => last && section('Продолжить', null, h('a.resume', { href: `#/p/${last.id}`, 'data-page': last.id },
        last.cover ? h('span.resume-cover', { style: coverStyle(last.cover) }) : null,
        h('span.resume-text', {}, h('b.ell', {}, name(last)), h('span.excerpt', {}, excerpts.get(last.id) || 'Пустая страница, ждёт тебя'), h('small', {}, `Изменена ${ago(last.updated)}`)))),
      favorites: () => favs.length && section('Избранное', null, h('div.shelf', {}, favs.map((p) => h('a.shelf-item', { href: `#/p/${p.id}`, 'data-page': p.id }, h('span.tile', {}, pIcon(p)), h('b', {}, name(p)))))),
      recent: () => section('Недавнее', h('a', { href: '#/search' }, 'Всё'), h('div.panel', {}, recent.slice(0, 7).map((p) => h('a.list-row.recent-card', { href: `#/p/${p.id}`, 'data-page': p.id }, h('span.tile', {}, pIcon(p)), h('span.row-text', {}, h('b.ell', {}, name(p)), h('small', {}, ago(p.updated))))))),
      templates: () => canEdit() && section('Начать с шаблона', null, h('div.pills', {}, allTemplates().map(([i, l, make]) => h('button', { onclick: () => guard(async () => go(`#/p/${await make()}`)) }, `${i} ${l}`)))),
    };
    const { order, hidden } = layout();
    const focused = document.activeElement;
    host.replaceChildren(h('header.hello', {},
      h('a', { href: '#/settings/profile', title: 'Профиль' }, avatar(app.me.user)),
      h('div', {}, h('h1', {}, `${hello}, ${app.me.user.name}`), h('p', {}, now.toLocaleDateString('ru', { weekday: 'long', day: 'numeric', month: 'long' }))),
      h('button.icon-btn', { title: 'Настроить главную', onclick: () => customize(draw) }, icon('settings'))),
      ...order.filter((k) => !hidden.includes(k)).map((k) => parts[k]()).filter(Boolean));
    if (box?.contains(focused)) focused.focus();
    if (last && !excerpts.has(last.id)) { excerpts.set(last.id, ''); plainText(last.id).then((t) => { excerpts.set(last.id, t.slice(0, 180)); if (t) draw(); }); }
  };
  draw();
  let timer;
  cleanup.push(store.on(() => { clearTimeout(timer); timer = setTimeout(draw, 80); }), () => clearTimeout(timer));
}
export { row };
