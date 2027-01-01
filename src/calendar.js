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
export function calendarView(items, state, { onOpen, onCreate, onMove, rerender }) {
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
  const chip = (i, extra = {}) => {
    const el = h(`button.ev.c-${i.color || 'blue'}`, { onclick: (e) => { e.stopPropagation(); onOpen(i.id); }, ...extra }, i.title || 'Без названия');
    if (onMove && i.move) draggable(el, i, onMove);
    return el;
  };
  const today = ymd(new Date());

  if (state.mode === 'month') {
    const first = monday(new Date(state.cursor.getFullYear(), state.cursor.getMonth(), 1));
    const days = Array.from({ length: 42 }, (_, n) => addDays(first, n));
    return h('div.cal', {}, head, h('div.month', {},
      ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => h('div.dow', {}, d)),
      days.map((d) => h(`div.day${d.getMonth() === state.cursor.getMonth() ? '' : '.dim'}${ymd(d) === today ? '.today' : ''}`, { 'data-date': ymd(d), onclick: () => onCreate(ymd(d)) },
        h('span.num', {}, d.getDate()), on(ymd(d)).map((i) => chip(i))))));
  }

  const start = state.mode === 'week' ? monday(state.cursor) : new Date(state.cursor);
  const days = Array.from({ length: span }, (_, n) => addDays(start, n));
  const cols = `grid-template-columns:52px repeat(${span},minmax(0,1fr))`;
  const timed = (i) => i.start.includes('T');
  const now = new Date();
  const grid = h('div.time-grid', { style: cols },
    h('div.hours', {}, Array.from({ length: 24 }, (_, n) => h('div.hour', {}, `${pad(n)}:00`))),
    days.map((d) => h('div.time-col', { 'data-date': ymd(d), onclick: (e) => { const y = e.clientY - e.currentTarget.getBoundingClientRect().top; const half = Math.floor(y / (HOUR / 2)); onCreate(`${ymd(d)}T${pad(Math.floor(half / 2))}:${half % 2 ? '30' : '00'}`); } },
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
    h('div.allday', { style: cols }, h('div.hours', {}, 'весь день'), days.map((d) => h('div', { 'data-date': ymd(d), onclick: () => onCreate(ymd(d)) }, on(ymd(d)).filter((i) => !timed(i)).map((i) => chip(i))))),
    scroller);
}

const stamp = (d) => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayNo = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;
const shiftDay = (s, n) => ymd(addDays(parseDate(s.slice(0, 10)), n)) + s.slice(10);

/** Новые start/end после переноса: с клетки from на клетку to; minutes — только для временной сетки. */
export function moved(item, from, to, { minutes = null, allDay = false } = {}) {
  if (minutes !== null) {
    const start = parseDate(`${to}T00:00`); start.setMinutes(minutes);
    const len = item.start.includes('T') && item.end?.includes('T') ? parseDate(item.end) - parseDate(item.start) : 0;
    return { start: stamp(start), end: len ? stamp(new Date(+start + len)) : '' };
  }
  const delta = dayNo(to) - dayNo(from);
  const fit = (s) => (s ? shiftDay(allDay ? s.slice(0, 10) : s, delta) : '');
  return { start: fit(item.start), end: fit(item.end) };
}

// Мышью тянем сразу, пальцем — после долгого нажатия, чтобы сетка нормально скроллилась
function draggable(el, item, onMove) {
  let armed = false;
  el.addEventListener('touchmove', (e) => { if (armed) e.preventDefault(); }, { passive: false });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const touch = e.pointerType !== 'mouse';
    const x0 = e.clientX; const y0 = e.clientY;
    const box = el.getBoundingClientRect();
    const origin = el.closest('[data-date]');
    let ghost; let over; let timer; let lastY = y0;
    const cell = (x, y) => document.elementFromPoint(x, y)?.closest('.cal [data-date]');
    const place = (x, y) => {
      ghost.style.left = `${x - (x0 - box.left)}px`; ghost.style.top = `${y - (y0 - box.top)}px`;
      const next = cell(x, y);
      if (next !== over) { over?.classList.remove('drop'); over = next; over?.classList.add('drop'); }
      const scroll = document.querySelector('.time-scroll');
      const r = scroll?.getBoundingClientRect();
      // крутим сетку, только когда тащат именно к краю, а не проезжают мимо
      if (r && y > r.top && y < r.bottom) scroll.scrollTop += y < r.top + 44 && y < lastY ? -12 : y > r.bottom - 44 && y > lastY ? 12 : 0;
      lastY = y;
    };
    const arm = (x, y) => {
      armed = true;
      ghost = el.cloneNode(true); ghost.classList.add('drag-ghost');
      Object.assign(ghost.style, { width: `${box.width}px`, height: `${box.height}px` });
      document.body.append(ghost); el.classList.add('dragging');
      if (touch) navigator.vibrate?.(10);
      place(x, y);
    };
    const done = (ev) => {
      clearTimeout(timer);
      removeEventListener('pointermove', move); removeEventListener('pointerup', done); removeEventListener('pointercancel', done);
      if (!armed) return;
      armed = false; ghost.remove(); over?.classList.remove('drop'); el.classList.remove('dragging');
      // клик, который прилетит следом, не должен открыть событие или создать новое
      const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
      addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', eat, true), 60);
      const to = ev.type === 'pointerup' && cell(ev.clientX, ev.clientY);
      if (!to || !origin) return;
      let opts = {};
      if (to.classList.contains('time-col')) {
        const grab = origin.classList.contains('time-col') ? y0 - box.top : 0;
        const raw = (ev.clientY - grab - to.getBoundingClientRect().top) / HOUR * 60;
        opts = { minutes: Math.min(1425, Math.max(0, Math.round(raw / 15) * 15)) };
      } else if (to.parentElement.classList.contains('allday')) opts = { allDay: true };
      const when = moved(item, origin.dataset.date, to.dataset.date, opts);
      if (when.start !== item.start || when.end !== (item.end || '')) onMove(item, when);
    };
    const move = (ev) => {
      const far = Math.hypot(ev.clientX - x0, ev.clientY - y0) > (touch ? 8 : 5);
      if (armed) return place(ev.clientX, ev.clientY);
      if (!far) return;
      if (touch) done(ev); else arm(ev.clientX, ev.clientY);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', done); addEventListener('pointercancel', done);
    if (touch) timer = setTimeout(() => arm(x0, y0), 320);
  });
}
