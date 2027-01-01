// Поиск: и отдельный экран, и палитра по ⌘K.
import { store } from './store.js';
import { h, dismiss, closePopovers, menu } from './ui.js';
import { icon, pIcon } from './icons.js';
import { inside } from './pageops.js';
import { app, local, go, name, canEdit, plainText } from './state.js';

const mark = (text, needle) => {
  const at = needle ? text.toLowerCase().indexOf(needle) : -1;
  return at < 0 ? text : [text.slice(0, at), h('mark', {}, text.slice(at, at + needle.length)), text.slice(at + needle.length)];
};
const path = (p) => { const out = []; for (let x = p.parent && store.page(p.parent), i = 0; x && i < 5; x = x.parent && store.page(x.parent), i++) out.unshift(name(x)); return out.join(' / '); };
const bucket = (t) => {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  if (t >= start) return 'Сегодня';
  if (t >= start - 864e5) return 'Вчера';
  if (t >= start - 6 * 864e5) return 'На этой неделе';
  return 'Раньше';
};
const remember = (q) => { if (q.trim().length > 1) local.set('wtn-queries', [q.trim(), ...(local.get('wtn-queries') || []).filter((x) => x !== q.trim())].slice(0, 6)); };

const PERIODS = [[0, 'Когда угодно'], [1, 'Сегодня'], [7, 'За неделю'], [30, 'За месяц']];
const startOf = (days) => { const d = new Date(); d.setHours(0, 0, 0, 0); return d - (days - 1) * 864e5; };

export function searchBox(onPick = () => {}) {
  let q = ''; let type = 'all'; let sort = 'recent'; let titles = false; let since = 0; let within = ''; let index = 0; let texts = new Map();
  const input = h('input.field.big', { placeholder: 'Страницы, задачи, любой текст…', enterKeyHint: 'search', autocomplete: 'off', oninput: () => { q = input.value; index = 0; draw(); } });
  const filters = h('div.filters');
  const results = h('div.results');
  const pick = (fn) => () => { remember(q); onPick(); fn(); };
  const action = (ic, label, fn) => h('button.list-row.hit', { onclick: pick(fn) }, h('span.tile', {}, icon(ic)), h('span.row-text', {}, h('b.ell', {}, label)));
  const active = () => [...results.querySelectorAll('.hit')];
  const highlight = () => active().forEach((el, i) => el.classList.toggle('on', i === index));

  const draw = () => {
    const needle = q.trim().toLowerCase();
    filters.replaceChildren(...[['all', 'Всё'], ['page', 'Страницы'], ['database', 'Базы']].map(([v, l]) => h(`button.chip${type === v ? '.on' : ''}`, { onclick: () => { type = v; index = 0; draw(); } }, l)),
      h(`button.chip${titles ? '.on' : ''}`, { onclick: () => { titles = !titles; index = 0; draw(); } }, 'Только названия'),
      h(`button.chip${since ? '.on' : ''}`, { onclick: (e) => menu(e.currentTarget, ['Изменялись', ...PERIODS.map(([v, l]) => [v === since ? 'check' : 'clock', l, () => { since = v; index = 0; draw(); }])]) }, icon('clock'), PERIODS.find(([v]) => v === since)[1]),
      h(`button.chip${within ? '.on' : ''}`, { onclick: (e) => menu(e.currentTarget, ['Где искать', ['home', 'Везде', () => { within = ''; index = 0; draw(); }], ...store.all().filter((p) => store.alive(p) && store.children(p.id).length).slice(0, 60).map((p) => [pIcon(p), name(p), () => { within = p.id; index = 0; draw(); }])]) }, icon('page'), h('span.ell', {}, within ? `В «${name(store.page(within))}»` : 'Везде')),
      h('span.grow'), h('button.chip', { onclick: () => { sort = sort === 'recent' ? 'title' : 'recent'; draw(); } }, icon('filter'), sort === 'recent' ? 'Сначала новые' : 'По названию'));
    const found = store.all().filter((p) => store.alive(p) && (type === 'all' || p.type === type)
      && (!since || p.updated >= startOf(since)) && (!within || (p.id !== within && inside(p, within)))).map((p) => {
      const text = titles ? '' : texts.get(p.id) || '';
      const at = needle ? text.toLowerCase().indexOf(needle) : -1;
      const title = name(p).toLowerCase().includes(needle);
      if (needle && !title && at < 0) return null;
      return { p, title, snippet: at >= 0 ? `${at > 40 ? '…' : ''}${text.slice(Math.max(0, at - 40), at + 90)}` : '' };
    }).filter(Boolean).sort((a, b) => (needle && a.title !== b.title ? (a.title ? -1 : 1) : sort === 'title' ? name(a.p).localeCompare(name(b.p), 'ru') : b.p.updated - a.p.updated)).slice(0, 60);
    let group = '';
    const queries = local.get('wtn-queries') || [];
    results.replaceChildren(...[
      !needle && queries.length ? h('div.pills', {}, queries.map((x) => h('button', { onclick: () => { input.value = x; q = x; draw(); input.focus(); } }, icon('clock'), x))) : null,
      ...found.map(({ p, snippet }) => {
        const label = needle ? (found.length && group !== 'Найдено' ? (group = 'Найдено') : '') : sort === 'recent' && bucket(p.updated) !== group ? (group = bucket(p.updated)) : '';
        const where = path(p);
        return [label ? h('h3', {}, label) : null, h('a.list-row.hit', { href: `#/p/${p.id}`, 'data-page': p.id, onclick: () => { remember(q); onPick(); } },
          h('span.tile', {}, pIcon(p)), h('span.row-text', {}, h('b.ell', {}, mark(name(p), needle)), snippet ? h('small.snippet', {}, mark(snippet, needle)) : where ? h('small.ell', {}, where) : null))];
      }),
      !found.length && (needle || since || within) ? h('p.blank', {}, 'Ничего не нашлось') : null,
      needle ? h('h3', {}, 'Действия') : null,
      needle && canEdit() ? action('plus', `Создать страницу «${q.trim()}»`, () => go(`#/p/${store.create({ title: q.trim() })}`)) : null,
      needle ? action('ai', `Спросить ИИ: ${q.trim()}`, () => { sessionStorage.setItem('wtn-q', q.trim()); go('#/ai'); }) : null,
    ].flat().filter(Boolean));
    highlight();
  };
  input.onkeydown = (e) => {
    const list = active();
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && list.length) { e.preventDefault(); index = (index + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length; highlight(); list[index].scrollIntoView({ block: 'nearest' }); }
    if (e.key === 'Enter') { e.preventDefault(); list[index]?.click(); }
  };
  draw();
  (async () => {
    const map = new Map();
    for (const p of store.all()) if (p.type !== 'database') map.set(p.id, await plainText(p.id));
    texts = map; draw();
  })();
  return { el: h('div.search', {}, input, filters, results), input };
}

export function palette() {
  if (document.querySelector('.palette')) return;
  closePopovers();
  const bg = h('div.modal-bg.palette', { onclick: (e) => { if (e.target === bg) dismiss(bg); } });
  const box = searchBox(() => dismiss(bg));
  bg.append(h('div.modal', {}, box.el));
  document.body.append(bg);
  box.input.focus();
}
app.palette = palette;
