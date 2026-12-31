// Таймлайн и диаграммы.
import { store } from './store.js';
import { h } from './ui.js';
import { pIcon } from './icons.js';
import { rawValue, textValue, groupRows } from './dbdata.js';

const DAY = 864e5;
const at = (s) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };
const iso = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const SCALES = { day: ['Дни', 36], week: ['Недели', 14], month: ['Месяцы', 5] };

export function timeline({ rows, dateProp, depsProp, view, open, editable, redraw }) {
  const px = SCALES[view.scale || 'day'][1];
  const now = at(new Date().toLocaleDateString('sv'));
  const span = rows.map((r) => ({ r, v: rawValue(r, dateProp) })).map((x) => ({ ...x, from: x.v?.start ? at(x.v.start) : null, to: x.v?.start ? at(x.v.end || x.v.start) : null }));
  const dated = span.filter((x) => x.from !== null);
  const first = Math.min(now - 7, ...dated.map((x) => x.from - 3));
  const last = Math.min(first + 1500, Math.max(now + 45, ...dated.map((x) => x.to + 14)));
  const width = (last - first + 1) * px;
  const marks = [];
  for (let n = first; n <= last; n++) {
    const d = new Date(n * DAY);
    if (d.getUTCDate() === 1 || n === first) marks.push(h('span.tl-month', { style: `left:${(n - first) * px}px` }, d.toLocaleDateString('ru', { month: 'short', year: '2-digit', timeZone: 'UTC' })));
    const show = px >= 30 || (px >= 10 && d.getUTCDay() === 1);
    if (show) marks.push(h('span.tl-day', { style: `left:${(n - first) * px}px` }, String(d.getUTCDate())));
  }
  const save = (r, from, to) => store.update(r.id, { [`p:${dateProp.id}`]: { start: iso(from), ...(to > from ? { end: iso(to) } : {}) } });
  const handle = (e, x, el, mode) => {
    if (!editable || e.button > 0) return;
    e.preventDefault(); e.stopPropagation();
    const startX = e.clientX; let shift = 0; let moved = false;
    const move = (ev) => {
      shift = Math.round((ev.clientX - startX) / px);
      if (Math.abs(ev.clientX - startX) > 4) moved = true;
      if (mode === 'move') el.style.left = `${(x.from - first + shift) * px}px`;
      else el.style.width = `${Math.max(1, x.to - x.from + 1 + shift) * px}px`;
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      if (!moved) return open(x.r.id);
      if (mode === 'move') save(x.r, x.from + shift, x.to + shift); else save(x.r, x.from, Math.max(x.from, x.to + shift));
      redraw();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  };
  const bars = span.map((x, i) => {
    if (x.from === null) return h('div.tl-row', { onclick: (e) => { if (!editable) return; const n = first + Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / px); save(x.r, n, n); redraw(); } });
    const bar = h(`div.tl-bar${(x.to - x.from + 1) * px < 110 ? '.short' : ''}`, { title: textValue(x.r, dateProp), style: `left:${(x.from - first) * px}px;width:${(x.to - x.from + 1) * px}px` });
    bar.append(h('span.tl-label', {}, x.r.title || 'Без названия'), h('span.tl-grip', { onpointerdown: (e) => handle(e, x, bar, 'size') }));
    bar.addEventListener('pointerdown', (e) => handle(e, x, bar, 'move'));
    return h('div.tl-row', {}, bar);
  });
  // стрелки зависимостей: от конца той, что блокирует, к началу зависимой
  const lines = [];
  if (depsProp) span.forEach((x, i) => {
    for (const id of x.r[`p:${depsProp.id}`] || []) {
      const j = span.findIndex((y) => y.r.id === id);
      if (j < 0 || x.from === null || span[j].from === null) continue;
      const x1 = (x.to - first + 1) * px; const y1 = i * 36 + 18; const x2 = (span[j].from - first) * px; const y2 = j * 36 + 18;
      lines.push(`<path class="${span[j].from <= x.to ? 'bad' : ''}" d="M${x1} ${y1}C${x1 + 24} ${y1} ${x2 - 24} ${y2} ${x2} ${y2}"/>`);
    }
  });
  const svg = h('div.tl-deps');
  svg.innerHTML = `<svg width="${width}" height="${rows.length * 36}">${lines.join('')}</svg>`;
  const scroll = h('div.tl-scroll', {}, h('div.tl-track', { style: `width:${width}px;--px:${px}px` },
    h('div.tl-head', {}, marks), h('div.tl-body', {}, svg, bars, h('span.tl-now', { style: `left:${(now - first) * px + px / 2}px` }))));
  requestAnimationFrame(() => { scroll.scrollLeft = Math.max(0, (now - first) * px - 80); });
  return h('div.timeline', {}, h('div.tl-names', {}, h('div.tl-corner'), rows.map((r) => h('button', { 'data-page': r.id, onclick: () => open(r.id) }, pIcon(r), h('span.ell', {}, r.title || 'Без названия')))), scroll);
}

export function chart({ rows, props, view }) {
  const x = props.find((p) => p.id === view.chart?.x) || props.find((p) => ['status', 'select'].includes(p.type)) || props[0];
  if (!x) return h('div.empty', {}, 'Для диаграммы нужно хотя бы одно свойство.');
  const y = props.find((p) => p.id === view.chart?.y);
  const fn = y ? view.chart?.fn || 'sum' : 'count';
  const value = (list) => {
    if (fn === 'count') return list.length;
    const n = list.map((r) => Number(rawValue(r, y))).filter(Number.isFinite);
    const sum = n.reduce((a, b) => a + b, 0);
    return Math.round((fn === 'avg' ? sum / (n.length || 1) : sum) * 100) / 100;
  };
  const data = groupRows(rows, x).map((g) => ({ name: g.name, color: g.color, v: value(g.rows) })).filter((d) => d.v > 0);
  if (!data.length) return h('div.empty', {}, 'Пока нечего рисовать.');
  const total = data.reduce((a, d) => a + d.v, 0);
  const shade = (i) => `color-mix(in srgb,var(--text) ${Math.max(18, 100 - i * (82 / Math.max(1, data.length - 1)))}%,var(--card))`;
  if (view.chart?.kind === 'donut') {
    let from = 0;
    const stops = data.map((d, i) => { const to = from + (d.v / total) * 100; const s = `${shade(i)} ${from}% ${to}%`; from = to; return s; });
    return h('div.chart.donut', {}, h('div.ring', { style: `background:conic-gradient(${stops.join(',')})` }, h('b', {}, String(Math.round(total * 100) / 100))),
      h('div.legend', {}, data.map((d, i) => h('div', {}, h('i', { style: `background:${shade(i)}` }), h('span.ell', {}, d.name), h('b', {}, String(d.v))))));
  }
  const max = Math.max(...data.map((d) => d.v));
  return h('div.chart', {}, data.map((d) => h('div.bar-row', {}, h('span.ell', {}, d.name), h('span.track', {}, h('span', { style: `width:${(d.v / max) * 100}%` })), h('b', {}, String(d.v)))));
}
