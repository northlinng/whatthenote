import { h, uid, menu, popover, ask, closePopovers, toast, download } from './ui.js';
import { store } from './store.js';
import { icon, pIcon } from './icons.js';
import { calendarView, fmtDate } from './calendar.js';

export const TYPES = { text: ['≡', 'Текст'], number: ['#', 'Число'], select: ['◉', 'Выбор'], multi: ['☰', 'Мультивыбор'], status: ['◐', 'Статус'], date: ['📅', 'Дата'], check: ['☑', 'Чекбокс'], url: ['🔗', 'Ссылка'], email: ['@', 'Email'], phone: ['☎', 'Телефон'], person: ['👤', 'Люди'], relation: ['↗', 'Связь'], created: ['🕓', 'Создано'], updated: ['🕓', 'Изменено'] };
const COLORS = ['gray', 'blue', 'green', 'yellow', 'red', 'purple'];
export const option = (name, i = 0) => ({ id: uid(), name, color: COLORS[i % COLORS.length] });
export const statusOptions = () => [['Не начато', 'gray'], ['В работе', 'blue'], ['Готово', 'green']].map(([name, color]) => ({ id: uid(), name, color }));
const members = () => window.wtnMembers || [];
const viewState = new Map();

export function initDatabase(id) {
  const status = { id: uid(), name: 'Статус', type: 'status', options: statusOptions() };
  store.update(id, { props: [status, { id: uid(), name: 'Дата', type: 'date' }], views: [{ id: uid(), name: 'Таблица', type: 'table' }, { id: uid(), name: 'Доска', type: 'board', group: status.id }] });
}

export function rawValue(row, p) {
  if (p.type === 'created') return new Date(row.created).toISOString();
  if (p.type === 'updated') return new Date(row.updated).toISOString();
  return row[`p:${p.id}`] ?? (p.type === 'multi' || p.type === 'relation' || p.type === 'person' ? [] : p.type === 'check' ? false : '');
}
export function textValue(row, p) {
  const v = rawValue(row, p);
  const opt = (x) => p.options?.find((o) => o.id === x)?.name || '';
  if (p.type === 'select' || p.type === 'status') return opt(v);
  if (p.type === 'multi') return v.map(opt).filter(Boolean).join(', ');
  if (p.type === 'relation') return v.map((x) => store.page(x)?.title).filter(Boolean).join(', ');
  if (p.type === 'person') return v.map((x) => members().find((m) => m.id === x)?.name).filter(Boolean).join(', ');
  if (p.type === 'check') return v ? 'да' : '';
  if (p.type === 'date') return fmtDate(v?.start);
  if (p.type === 'created' || p.type === 'updated') return new Date(v).toLocaleDateString('ru');
  return String(v);
}
const tag = (o) => h(`span.tag.c-${o.color}`, {}, o.name);
export function display(row, p) {
  const v = rawValue(row, p);
  if (p.type === 'select' || p.type === 'status') { const o = p.options?.find((x) => x.id === v); return o ? tag(o) : ''; }
  if (p.type === 'multi') return h('span', {}, v.map((id) => p.options?.find((x) => x.id === id)).filter(Boolean).map(tag));
  if (p.type === 'check') return h('span.check', {}, v ? '☑' : '☐');
  if (p.type === 'url' && /^https?:\/\//i.test(v)) return h('a', { href: v, target: '_blank', rel: 'noopener', onclick: (e) => e.stopPropagation() }, v);
  if (p.type === 'date') return `${fmtDate(v?.start)}${v?.end ? ` → ${fmtDate(v.end)}` : ''}`;
  return textValue(row, p);
}

export function editValue(anchor, rowId, p, dbId) {
  if (store.role === 'viewer') return;
  const row = store.page(rowId); const v = rawValue(row, p);
  const set = (x) => store.update(rowId, { [`p:${p.id}`]: x });
  if (p.type === 'check') return set(!v);
  if (p.type === 'created' || p.type === 'updated') return;
  const checklist = (entries, selected, multi, extra) => popover(anchor, [
    entries.map(([key, label]) => h('button.menu-item', { onclick: () => { const has = selected.includes(key); set(multi ? (has ? selected.filter((x) => x !== key) : [...selected, key]) : has ? '' : key); closePopovers(); } }, h('span.mi', {}, selected.includes(key) ? '✓' : ''), label)),
    extra,
  ]);
  if (['select', 'status', 'multi'].includes(p.type)) {
    const multi = p.type === 'multi';
    const input = h('input.field', { placeholder: 'Новый вариант + Enter', onkeydown: (e) => {
      if (e.key !== 'Enter' || !input.value.trim()) return;
      const o = option(input.value.trim(), (p.options || []).length + 1);
      store.update(dbId, { props: store.page(dbId).props.map((x) => (x.id === p.id ? { ...x, options: [...(x.options || []), o] } : x)) });
      set(multi ? [...v, o.id] : o.id); closePopovers();
    } });
    return checklist((p.options || []).map((o) => [o.id, tag(o)]), multi ? v : [v], multi, input);
  }
  if (p.type === 'person') return checklist(members().map((m) => [m.id, m.name]), v, true);
  if (p.type === 'relation') return checklist(store.children(p.target).map((r) => [r.id, r.title || 'Без названия']), v, true, store.children(p.target).length ? null : h('div.menu-title', {}, 'В связанной базе пусто'));
  if (p.type === 'date') {
    const timed = v?.start?.includes('T');
    const make = (type) => {
      const start = h('input.field', { type, value: v?.start ? (type === 'date' ? v.start.slice(0, 10) : timed ? v.start : `${v.start}T12:00`) : '' });
      const end = h('input.field', { type, value: v?.end ? (type === 'date' ? v.end.slice(0, 10) : v.end.includes('T') ? v.end : `${v.end}T13:00`) : '' });
      return [start, end];
    };
    let [start, end] = make(timed ? 'datetime-local' : 'date');
    const withTime = h('input', { type: 'checkbox', checked: timed, onchange: () => { const [a, b] = make(withTime.checked ? 'datetime-local' : 'date'); start.replaceWith(a); end.replaceWith(b); start = a; end = b; } });
    return popover(anchor, h('form.pad', { onsubmit: (e) => { e.preventDefault(); set(start.value ? { start: start.value, ...(end.value > start.value ? { end: end.value } : {}) } : ''); closePopovers(); } },
      'Начало', start, 'Конец (необязательно)', end, h('label.row', {}, withTime, 'Со временем'),
      h('div.row', {}, h('button.btn.primary', {}, 'Ок'), h('button.btn', { type: 'button', onclick: () => { set(''); closePopovers(); } }, 'Очистить'))));
  }
  const input = h('input.field', { type: p.type === 'number' ? 'number' : p.type === 'url' ? 'url' : p.type === 'email' ? 'email' : p.type === 'phone' ? 'tel' : 'text', value: v, step: 'any' });
  const commit = () => { const x = input.value; if (String(v) !== x) set(p.type === 'number' && x !== '' ? Number(x) : x); };
  input.onchange = commit;
  popover(anchor, h('form', { onsubmit: (e) => { e.preventDefault(); commit(); closePopovers(); } }, input, h('button.btn.primary', {}, 'Ок')));
  input.focus();
}

const ops = { contains: ['содержит', (a, b) => a.toLowerCase().includes(b.toLowerCase())], not: ['не содержит', (a, b) => !a.toLowerCase().includes(b.toLowerCase())], empty: ['пусто', (a) => !a], filled: ['заполнено', (a) => !!a] };
const titleProp = { id: 'title', name: 'Название', type: 'title' };

export function renderDatabase(host, dbId) {
  if (!viewState.has(dbId)) viewState.set(dbId, { view: 0, search: '', cal: { mode: 'month', cursor: new Date() } });
  const st = viewState.get(dbId);
  const draw = () => {
    const db = store.page(dbId); if (!db) return;
    if (!db.views) return;
    const props = db.props || []; const views = db.views;
    const view = views[st.view] || views[0];
    const saveView = (patch) => store.update(dbId, { views: views.map((x) => (x.id === view.id ? { ...x, ...patch } : x)) });
    const saveProps = (p) => store.update(dbId, { props: p });
    const value = (r, pid) => (pid === 'title' ? r.title : textValue(r, props.find((p) => p.id === pid) || { type: 'text', id: pid }));
    let rows = store.children(dbId).filter((r) => !st.search || [r.title, ...props.map((p) => textValue(r, p))].join(' ').toLowerCase().includes(st.search.toLowerCase()));
    for (const f of view.filters || []) rows = rows.filter((r) => ops[f.op][1](value(r, f.prop), f.value || ''));
    if (view.sort) {
      const p = props.find((x) => x.id === view.sort.prop);
      const key = (r) => (!p ? r.title : p.type === 'number' ? Number(rawValue(r, p)) : p.type === 'date' ? rawValue(r, p)?.start || '' : textValue(r, p));
      rows.sort((a, b) => view.sort.dir * (typeof key(a) === 'number' ? key(a) - key(b) : String(key(a)).localeCompare(String(key(b)), 'ru')));
    }
    const newRow = (data = {}) => { const id = store.create({ parent: dbId, ...data }); return id; };
    const open = (id) => { location.hash = `#/p/${id}`; };

    const propMenu = (anchor, p) => menu(anchor, [
      p.name,
      ['✎', 'Переименовать', async () => { const name = await ask('Название свойства', p.name); if (name) saveProps(props.map((x) => (x.id === p.id ? { ...x, name } : x))); }],
      ['↑', 'Сортировать А→Я', () => saveView({ sort: { prop: p.id, dir: 1 } })], ['↓', 'Сортировать Я→А', () => saveView({ sort: { prop: p.id, dir: -1 } })],
      p.id !== 'title' ? ['🗑', 'Удалить свойство', () => saveProps(props.filter((x) => x.id !== p.id))] : null,
    ]);
    const addProp = (anchor) => menu(anchor, ['Тип свойства', ...Object.entries(TYPES).map(([type, [icon, label]]) => [icon, label, async () => {
      const finish = async (extra = {}) => { const name = await ask('Название свойства', label); if (name) saveProps([...store.page(dbId).props, { id: uid(), name, type, ...(type === 'status' ? { options: statusOptions() } : {}), ...extra }]); };
      if (type !== 'relation') return finish();
      menu(anchor, ['Связать с базой', ...store.all().filter((x) => x.type === 'database' && store.alive(x)).map((x) => [x.icon || '🗂', x.title || 'Без названия', () => finish({ target: x.id })])]);
    }])]);

    const card = (r) => h('div.card', { onclick: () => open(r.id), draggable: true, ondragstart: (e) => e.dataTransfer.setData('wtn-row', r.id) },
      view.type === 'gallery' ? h('div.card-cover', { style: r.cover ? coverStyle(r.cover) : '' }, r.cover ? '' : r.icon || '📄') : null,
      h('b', {}, `${r.icon ? `${r.icon} ` : ''}${r.title || 'Без названия'}`),
      props.filter((p) => p.id !== view.group && textValue(r, p)).map((p) => h('div.card-prop', {}, display(r, p))));

    let body;
    if (view.type === 'table') {
      body = h('div.table-scroll', {}, h('table.db', {},
        h('thead', {}, h('tr', {}, [titleProp, ...props].map((p) => h('th', {}, h('button', { onclick: (e) => propMenu(e.currentTarget, p) }, `${TYPES[p.type]?.[0] || 'Aa'} ${p.name}`))), h('th', {}, h('button', { onclick: (e) => addProp(e.currentTarget) }, '＋')))),
        h('tbody', {}, rows.map((r) => h('tr', {},
          h('td.title-cell', {}, h('span', { onclick: async () => { const t = await ask('Название', r.title); if (t !== null) store.update(r.id, { title: t }); } }, `${r.icon ? `${r.icon} ` : ''}${r.title || 'Без названия'}`), h('button.open', { onclick: () => open(r.id) }, 'Открыть')),
          props.map((p) => h('td', { onclick: (e) => editValue(e.currentTarget, r.id, p, dbId) }, display(r, p))), h('td')))),
        h('tfoot', {}, h('tr', {}, h('td', {}, `Всего: ${rows.length}`), props.map((p) => h('td', {}, p.type === 'number' ? `Σ ${rows.reduce((s, r) => s + (Number(rawValue(r, p)) || 0), 0)}` : p.type === 'check' ? `✓ ${rows.filter((r) => rawValue(r, p)).length}` : ''))))));
    } else if (view.type === 'board') {
      const group = props.find((p) => p.id === view.group && ['select', 'status'].includes(p.type)) || props.find((p) => ['select', 'status'].includes(p.type));
      body = !group ? h('div.empty', {}, 'Добавь свойство «Статус» или «Выбор», чтобы была доска.') : h('div.board', {}, [...(group.options || []), { id: '', name: 'Без значения', color: 'gray' }].map((o) => {
        const list = rows.filter((r) => (rawValue(r, group) || '') === o.id);
        return h('div.lane', { ondragover: (e) => e.preventDefault(), ondrop: (e) => { const id = e.dataTransfer.getData('wtn-row'); if (id) store.update(id, { [`p:${group.id}`]: o.id }); } },
          h('div.lane-head', {}, tag(o), h('span.muted', {}, list.length)),
          list.map((r) => { const c = card(r); c.append(h('button.move', { title: 'Переместить', onclick: (e) => { e.stopPropagation(); menu(e.currentTarget, ['Переместить в', ...(group.options || []).map((x) => ['→', x.name, () => store.update(r.id, { [`p:${group.id}`]: x.id })])]); } }, '⇄')); return c; }),
          h('button.add', { onclick: () => newRow({ [`p:${group.id}`]: o.id }) }, icon('plus'), 'Создать'));
      }));
    } else if (view.type === 'list') {
      body = h('div.list', {}, rows.map((r) => h('div.list-row', { onclick: () => open(r.id) }, h('span.with-ic', {}, pIcon(r), r.title || 'Без названия'), h('span.list-props', {}, props.map((p) => (textValue(r, p) ? display(r, p) : null))))));
    } else if (view.type === 'gallery') {
      body = h('div.gallery', {}, rows.map(card));
    } else {
      const dp = props.find((p) => p.type === 'date');
      body = !dp ? h('div.empty', {}, 'Добавь свойство «Дата» для календаря.') : calendarView(
        rows.filter((r) => rawValue(r, dp)?.start).map((r) => ({ id: r.id, title: r.title, ...rawValue(r, dp) })), st.cal,
        { onOpen: open, rerender: draw, onCreate: (start) => open(newRow({ [`p:${dp.id}`]: { start } })) });
    }

    const viewTypes = [['table', '▦', 'Таблица'], ['board', '▥', 'Доска'], ['list', '≡', 'Список'], ['gallery', '▣', 'Галерея'], ['calendar', '📅', 'Календарь']];
    const bar = h('div.db-bar', {},
      h('div.tabs', {}, views.map((v, i) => h(`button.tab${v.id === view.id ? '.on' : ''}`, { onclick: (e) => {
        if (v.id !== view.id) { st.view = i; draw(); return; }
        menu(e.currentTarget, [['✎', 'Переименовать', async () => { const name = await ask('Название вида', v.name); if (name) saveView({ name }); }], views.length > 1 ? ['🗑', 'Удалить вид', () => { st.view = 0; store.update(dbId, { views: views.filter((x) => x.id !== v.id) }); }] : null]);
      } }, v.name)), h('button.tab', { onclick: (e) => menu(e.currentTarget, ['Новый вид', ...viewTypes.map(([type, icon, name]) => [icon, name, () => { st.view = views.length; store.update(dbId, { views: [...views, { id: uid(), name, type }] }); }])]) }, '＋')),
      h('div.row', {},
        h('button.btn', { class: view.filters?.length ? 'active' : '', onclick: (e) => filterPanel(e.currentTarget, [titleProp, ...props], view, saveView) }, 'Фильтр'),
        h('button.btn', { class: view.sort ? 'active' : '', onclick: (e) => menu(e.currentTarget, [...[titleProp, ...props].flatMap((p) => [['↑', p.name, () => saveView({ sort: { prop: p.id, dir: 1 } })], ['↓', p.name, () => saveView({ sort: { prop: p.id, dir: -1 } })]]), ['✕', 'Без сортировки', () => saveView({ sort: null })]]) }, 'Сортировка'),
        view.type === 'board' ? h('button.btn', { onclick: (e) => menu(e.currentTarget, props.filter((p) => ['select', 'status'].includes(p.type)).map((p) => ['◉', p.name, () => saveView({ group: p.id })])) }, 'Группы') : null,
        h('input.field.small', { placeholder: 'Поиск…', value: st.search, oninput: (e) => { st.search = e.target.value; clearTimeout(st.t); st.t = setTimeout(() => { draw(); const s = host.querySelector('.db-bar input'); s?.focus(); s?.setSelectionRange(99, 99); }, 250); } }),
        h('button.btn', { onclick: (e) => addProp(e.currentTarget) }, '＋ Свойство'),
        h('button.btn.primary', { onclick: () => open(newRow()) }, 'Создать')));
    host.replaceChildren(bar, body);
  };
  draw();
  return store.on(() => { if (!(host.contains(document.activeElement) && document.activeElement.tagName === 'INPUT')) draw(); });
}

function filterPanel(anchor, props, view, saveView) {
  const filters = view.filters || [];
  const prop = h('select.field', {}, props.map((p) => h('option', { value: p.id }, p.name)));
  const op = h('select.field', {}, Object.entries(ops).map(([k, [l]]) => h('option', { value: k }, l)));
  const val = h('input.field', { placeholder: 'Значение' });
  popover(anchor, h('div.pad', {},
    filters.map((f, i) => h('div.row', {}, `${props.find((p) => p.id === f.prop)?.name} ${ops[f.op][0]} ${f.value}`, h('button.icon-btn', { onclick: () => { closePopovers(); saveView({ filters: filters.filter((_, n) => n !== i) }); } }, '✕'))),
    prop, op, val, h('button.btn.primary', { onclick: () => { closePopovers(); saveView({ filters: [...filters, { prop: prop.value, op: op.value, value: val.value }] }); } }, 'Добавить фильтр')));
}

export const coverStyle = (c) => (c.startsWith('/f/') ? `background-image:url("${c.replace(/["\\]/g, '')}")` : `background-image:${/^linear-gradient\([#\w\s,%()-]+\)$/.test(c) ? c : 'none'}`);
