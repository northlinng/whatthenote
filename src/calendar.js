import { h } from './ui.js';
import { icon } from './icons.js';

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDate = (s) => new Date(s.includes('T') ? s : `${s}T00:00`);
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const fmtDate = (s) => (s ? parseDate(s).toLocaleString('ru', { day: 'numeric', month: 'short', ...(s.includes('T') ? { hour: '2-digit', minute: '2-digit' } : {}) }) : '');
const monday = (d) => addDays(d, -((d.getDay() + 6) % 7));
const HOUR = 48;

/** items: {id,title,start,end?,color}; state: {mode:'month'|'week'|'days', cursor:Date} */
export function calendarView(items, state, { onOpen, onCreate, rerender }) {
  const narrow = innerWidth < 700;
  const span = state.mode === 'week' ? 7 : narrow ? 3 : 5;
  const shift = (dir) => {
    state.cursor = dir === 0 ? new Date() : state.mode === 'month' ? new Date(state.cursor.getFullYear(), state.cursor.getMonth() + dir, 1) : addDays(state.cursor, dir * span);
    rerender();
  };
  const title = state.cursor.toLocaleString('ru', { month: 'long', year: 'numeric' }).replace(' г.', '');
  const head = h('div.cal-head', {},
    h('h2', {}, title[0].toUpperCase() + title.slice(1)),
    h('select.field.small', { onchange: (e) => { state.mode = e.target.value; rerender(); } },
      [['days', narrow ? '3 дня' : '5 дней'], ['week', 'Неделя'], ['month', 'Месяц']].map(([v, l]) => h('option', { value: v, selected: state.mode === v }, l))),
    h('button.btn', { onclick: () => shift(0) }, 'Сегодня'),
    h('button.icon-btn', { onclick: () => shift(-1), title: 'Назад' }, icon('left')), h('button.icon-btn', { onclick: () => shift(1), title: 'Вперёд' }, icon('chevron')));
  const on = (day) => items.filter((i) => i.start.slice(0, 10) <= day && (i.end || i.start).slice(0, 10) >= day).sort((a, b) => a.start.localeCompare(b.start));
  const chip = (i, extra = {}) => h(`button.ev.c-${i.color || 'blue'}`, { onclick: (e) => { e.stopPropagation(); onOpen(i.id); }, ...extra }, i.title || 'Без названия');
  const today = ymd(new Date());

  if (state.mode === 'month') {
    const first = monday(new Date(state.cursor.getFullYear(), state.cursor.getMonth(), 1));
    const days = Array.from({ length: 42 }, (_, n) => addDays(first, n));
    return h('div.cal', {}, head, h('div.month', {},
      ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => h('div.dow', {}, d)),
      days.map((d) => h(`div.day${d.getMonth() === state.cursor.getMonth() ? '' : '.dim'}${ymd(d) === today ? '.today' : ''}`, { onclick: () => onCreate(ymd(d)) },
        h('span.num', {}, d.getDate()), on(ymd(d)).map((i) => chip(i))))));
  }

  const start = state.mode === 'week' ? monday(state.cursor) : new Date(state.cursor);
  const days = Array.from({ length: span }, (_, n) => addDays(start, n));
  const cols = `grid-template-columns:52px repeat(${span},minmax(0,1fr))`;
  const timed = (i) => i.start.includes('T');
  const now = new Date();
  const grid = h('div.time-grid', { style: cols },
    h('div.hours', {}, Array.from({ length: 24 }, (_, n) => h('div.hour', {}, `${pad(n)}:00`))),
    days.map((d) => h('div.time-col', { onclick: (e) => { const y = e.clientY - e.currentTarget.getBoundingClientRect().top; const half = Math.floor(y / (HOUR / 2)); onCreate(`${ymd(d)}T${pad(Math.floor(half / 2))}:${half % 2 ? '30' : '00'}`); } },
      on(ymd(d)).filter(timed).map((i, n, all) => {
        const a = parseDate(i.start); const mins = a.getHours() * 60 + a.getMinutes();
        const len = i.end?.includes('T') ? Math.max(30, (parseDate(i.end) - a) / 60000) : 60;
        const overlap = all.slice(0, n).filter((o) => parseDate(o.end || o.start).getTime() + (o.end ? 0 : 3600000) > a.getTime()).length;
        return chip(i, { style: `top:${mins / 60 * HOUR}px;height:${Math.min(len, 1440 - mins) / 60 * HOUR - 2}px;left:${2 + overlap * 14}px` });
      }),
      ymd(d) === today ? h('div.now', { style: `top:${(now.getHours() * 60 + now.getMinutes()) / 60 * HOUR}px` }) : null)));
  const scroller = h('div.time-scroll', {}, grid);
  requestAnimationFrame(() => { scroller.scrollTop = state.scroll ?? 8 * HOUR; scroller.onscroll = () => { state.scroll = scroller.scrollTop; }; });
  return h('div.cal', {}, head,
    h('div.time-head', { style: cols }, h('div'), days.map((d) => h(`div.th${ymd(d) === today ? '.today' : ''}`, {}, d.toLocaleString('ru', { weekday: 'short' }), ' ', h('b', {}, d.getDate())))),
    h('div.allday', { style: cols }, h('div.hours', {}, 'весь день'), days.map((d) => h('div', { onclick: () => onCreate(ymd(d)) }, on(ymd(d)).filter((i) => !timed(i)).map((i) => chip(i))))),
    scroller);
}
