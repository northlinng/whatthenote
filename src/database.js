// Интерфейс базы: таблица, доска, список, галерея, календарь, таймлайн, диаграмма.
import { h, uid, menu, popover, modal, dismiss, ask, pickFile, closePopovers, toast } from './ui.js';
import { store } from './store.js';
import { icon, pIcon } from './icons.js';
import { calendarView } from './calendar.js';
import { setContent } from './io.js';
import { toText } from './formula.js';
import { TYPES, option, statusOptions, members, titleProp, ROLLUPS, targetOf, rawValue, textValue, formulaValue, setRelation, pairRelation, ops, opsFor, NO_VALUE, matches, sortsOf, sortRows, groupRows, CALCS, calc } from './dbdata.js';
import { timeline, chart, SCALES } from './dbviews.js';

export { TYPES, option, statusOptions, ROLLUPS, rawValue, textValue, ops, setRelation, pairRelation };

const viewState = new Map();
export function initDatabase(id) {
  const status = { id: uid(), name: 'Статус', type: 'status', options: statusOptions() };
  store.update(id, { props: [status, { id: uid(), name: 'Дата', type: 'date' }], views: [{ id: uid(), name: 'Таблица', type: 'table' }, { id: uid(), name: 'Доска', type: 'board', group: status.id }] });
}
const tag = (o) => h(`span.tag.c-${o.color}`, {}, o.name);
export const coverStyle = (c) => (c.startsWith('/f/') ? `background-image:url("${c.replace(/["\\]/g, '')}")` : `background-image:${/^linear-gradient\([#\w\s,%()-]+\)$/.test(c) ? c : 'none'}`);

export function display(row, p) {
  const v = rawValue(row, p);
  if (p.type === 'rollup' && p.fn === 'done') return h('span.progress', {}, h('span.bar', {}, h('span', { style: `width:${v}%` })), `${v}%`);
  if (p.type === 'select' || p.type === 'status') { const o = p.options?.find((x) => x.id === v); return o ? tag(o) : ''; }
  if (p.type === 'multi') return h('span', {}, v.map((id) => p.options?.find((x) => x.id === id)).filter(Boolean).map(tag));
  if (p.type === 'check') return h('span.check', {}, v ? '☑' : '☐');
  if (p.type === 'url' && /^https?:\/\//i.test(v)) return h('a', { href: v, target: '_blank', rel: 'noopener', onclick: (e) => e.stopPropagation() }, v);
  if (p.type === 'files') return h('span.files', {}, v.map((f) => h('a.tag.c-gray', { href: f.url, target: '_blank', rel: 'noopener', onclick: (e) => e.stopPropagation() }, f.name)));
  if (p.type === 'formula') { try { const x = formulaValue(row, p.expr || '""'); return typeof x === 'boolean' ? h('span.check', {}, x ? '☑' : '☐') : toText(x); } catch (e) { return h('span.formula-err', { title: e.message }, '⚠'); } }
  return textValue(row, p);
}

export function editValue(anchor, rowId, p, dbId) {
  if (store.role === 'viewer') return;
  const row = store.page(rowId); const v = rawValue(row, p);
  const set = (x) => store.update(rowId, { [`p:${p.id}`]: x });
  if (p.type === 'check') return set(!v);
  if (['created', 'updated', 'rollup', 'formula', 'id'].includes(p.type)) return;
  if (p.type === 'files') {
    return popover(anchor, h('div.pad', {},
      v.map((f, i) => h('div.row.rule', {}, h('a.grow.ell', { href: f.url, target: '_blank', rel: 'noopener' }, f.name), h('button.icon-btn', { onclick: () => { closePopovers(); set(v.filter((_, n) => n !== i)); } }, '✕'))),
      h('button.btn.primary', { onclick: async () => { closePopovers(); const files = await pickFile('', true); const added = []; for (const f of files) added.push({ url: await store.addFile(f), name: f.name }); if (added.length) set([...v, ...added]); } }, 'Добавить файл')));
  }
  const checklist = (entries, selected, multi, extra, save = set) => popover(anchor, [
    entries.map(([key, label]) => h('button.menu-item', { onclick: () => { const has = selected.includes(key); save(multi ? (has ? selected.filter((x) => x !== key) : [...selected, key]) : has ? '' : key); closePopovers(); } }, h('span.mi', {}, selected.includes(key) ? '✓' : ''), label)),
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
  if (p.type === 'relation') return checklist(store.children(p.target).filter((r) => r.id !== rowId).map((r) => [r.id, r.title || 'Без названия']), v, true, store.children(p.target).length ? null : h('div.menu-title', {}, 'В связанной базе пусто'), (ids) => setRelation(rowId, p, ids));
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


const VIEW_TYPES = [['table', '▦', 'Таблица'], ['board', '▥', 'Доска'], ['timeline', '▬', 'Таймлайн'], ['calendar', '📅', 'Календарь'], ['list', '≡', 'Список'], ['gallery', '▣', 'Галерея'], ['chart', '◔', 'Диаграмма']];
const freshState = () => ({ view: 0, search: '', searching: false, closed: new Set(), cal: { mode: 'month', cursor: new Date() } });

export async function fromTemplate(dbId, t) {
  const id = store.create({ parent: dbId, icon: t.icon || '', ...(t.values || {}) });
  if (t.content) await setContent(id, t.content);
  return id;
}

/** embed — свой вид у базы, вставленной в страницу: { get(), set(patch), state } */
export function renderDatabase(host, dbId, embed) {
  if (!viewState.has(dbId)) viewState.set(dbId, freshState());
  const st = embed ? (embed.state ||= freshState()) : viewState.get(dbId);
  const draw = () => {
    const db = store.page(dbId); if (!db?.views) return;
    const props = db.props || []; const views = db.views;
    const view = embed ? { type: views[0].type, group: views.find((v) => v.group)?.group, ...embed.get() } : views[st.view] || views[0];
    const editable = store.role !== 'viewer';
    const saveView = (patch) => (embed ? embed.set(patch) : store.update(dbId, { views: views.map((x) => (x.id === view.id ? { ...x, ...patch } : x)) }));
    const saveProps = (p) => store.update(dbId, { props: p });
    const byId = (id) => (id === 'title' ? titleProp : props.find((p) => p.id === id));
    const order = view.order || [];
    const ordered = [...props].sort((a, b) => (order.indexOf(a.id) + 1 || 999) - (order.indexOf(b.id) + 1 || 999));
    const shown = ordered.filter((p) => !(view.hidden || []).includes(p.id));

    let rows = store.children(dbId).filter((r) => !st.search || [r.title, ...props.map((p) => textValue(r, p))].join(' ').toLowerCase().includes(st.search.toLowerCase()));
    rows = sortRows(rows.filter((r) => matches(r, props, view)), props, view);

    const open = (id) => { location.hash = `#/p/${id}`; };
    const newRow = (data = {}) => {
      // новая запись сразу подходит под фильтры «равно», чтобы не пропасть из вида
      const preset = {};
      if (!view.any) for (const f of view.filters || []) {
        const p = byId(f.prop); if (!p || f.op !== 'is' && f.op !== 'checked') continue;
        if (p.type === 'check') preset[`p:${p.id}`] = true;
        else if (p.options) { const o = p.options.find((x) => x.name === f.value); if (o) preset[`p:${p.id}`] = o.id; }
      }
      return store.create({ parent: dbId, ...preset, ...data });
    };
    const rowTitle = (r) => `${r.icon ? `${r.icon} ` : ''}${r.title || 'Без названия'}`;
    const rename = async (r) => { if (!editable) return open(r.id); const t = await ask('Название', r.title); if (t !== null) store.update(r.id, { title: t }); };

    // ---- свойства ----
    const patchProp = (id, patch) => saveProps(store.page(dbId).props.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    const moveProp = (p, d) => { const ids = ordered.map((x) => x.id); const i = ids.indexOf(p.id); const j = i + d; if (j < 0 || j >= ids.length) return; ids.splice(j, 0, ids.splice(i, 1)[0]); saveView({ order: ids }); };
    const propMenu = (anchor, p) => menu(anchor, [
      p.name,
      !editable || p.id === 'title' ? null : ['✎', 'Переименовать', async () => { const name = await ask('Название свойства', p.name); if (name) patchProp(p.id, { name }); }],
      !editable || p.type !== 'formula' ? null : ['ƒ', 'Изменить формулу', () => formulaEditor(dbId, p, (expr) => patchProp(p.id, { expr }))],
      !editable || p.type !== 'id' ? null : ['№', 'Префикс', async () => { const prefix = await ask('Префикс, например TASK', p.prefix || ''); if (prefix !== null) patchProp(p.id, { prefix }); }],
      !editable || p.type !== 'relation' || p.pair ? null : ['⇄', 'Сделать двусторонней', async () => { const name = await ask('Название обратного свойства', db.title || 'Связь'); if (name) pairRelation(dbId, p.id, name); }],
      ['↑', 'Сортировать А→Я', () => saveView({ sorts: [{ prop: p.id, dir: 1 }], sort: null })], ['↓', 'Сортировать Я→А', () => saveView({ sorts: [{ prop: p.id, dir: -1 }], sort: null })],
      ['⌕', 'Фильтровать', () => filterPanel(anchor, [titleProp, ...props], view, saveView, p.id)],
      p.id === 'title' ? null : ['◀', 'Левее', () => moveProp(p, -1)], p.id === 'title' ? null : ['▶', 'Правее', () => moveProp(p, 1)],
      p.id === 'title' ? null : ['⊘', 'Скрыть в этом виде', () => saveView({ hidden: [...(view.hidden || []), p.id] })],
      !editable || p.id === 'title' ? null : ['🗑', 'Удалить свойство', () => {
        saveProps(props.filter((x) => x.id !== p.id));
        if (p.pair) { const other = store.page(p.target); store.update(p.target, { props: (other?.props || []).map((x) => (x.id === p.pair ? { ...x, pair: null } : x)) }); }
      }],
    ]);
    const addProp = (anchor) => menu(anchor, ['Тип свойства', ...Object.entries(TYPES).map(([type, [ic, label]]) => [ic, label, async () => {
      const finish = async (extra = {}, after) => { const name = await ask('Название свойства', label); if (!name) return; const id = uid(); saveProps([...store.page(dbId).props, { id, name, type, ...(type === 'status' ? { options: statusOptions() } : {}), ...extra }]); after?.(id); };
      if (type === 'rollup') return rollupMenu(anchor, dbId, finish);
      if (type === 'formula') return finish({ expr: '' }, (id) => formulaEditor(dbId, store.page(dbId).props.find((x) => x.id === id), (expr) => patchProp(id, { expr })));
      if (type !== 'relation') return finish();
      menu(anchor, ['Связать с базой', ...store.all().filter((x) => x.type === 'database' && store.alive(x)).map((x) => [x.icon || '🗂', x.title || 'Без названия', () => finish({ target: x.id }, async (id) => {
        const back = await ask(`Показывать связь и в «${x.title}»? Название там (пусто — не надо)`, db.title || '');
        if (back) pairRelation(dbId, id, back);
      })])]);
    }])]);
    const propsPanel = (anchor) => popover(anchor, h('div.pad.props-panel', {},
      h('div.menu-title', {}, 'Свойства в этом виде'),
      ordered.map((p) => h('div.sort-row', {},
        h('label', {}, h('input', { type: 'checkbox', checked: !(view.hidden || []).includes(p.id), onchange: (e) => saveView({ hidden: e.target.checked ? (view.hidden || []).filter((x) => x !== p.id) : [...new Set([...(view.hidden || []), p.id])] }) }), p.name),
        h('button.icon-btn', { title: 'Выше', onclick: () => { closePopovers(); moveProp(p, -1); } }, '↑'))),
      editable ? h('button.menu-item', { onclick: () => addProp(anchor) }, h('span.mi', {}, '＋'), 'Новое свойство') : null));

    const prop = (r, p) => h('div.card-prop', {}, p.type === 'title' ? '' : display(r, p));
    const cardProps = (r, skip) => shown.filter((p) => p.id !== skip && textValue(r, p)).map((p) => prop(r, p));
    const card = (r, group) => h('div.card', { 'data-page': r.id, onclick: () => open(r.id), draggable: editable, ondragstart: (e) => e.dataTransfer.setData('wtn-row', r.id) },
      view.type === 'gallery' ? h('div.card-cover', { style: r.cover ? coverStyle(r.cover) : '' }, r.cover ? '' : r.icon || '📄') : null,
      h('b', {}, rowTitle(r)), cardProps(r, group?.id));

    // ---- подзадачи ----
    const ids = new Set(rows.map((r) => r.id));
    const kidsOf = (id) => rows.filter((r) => r.up === id);
    const nest = (list) => {
      if (!db.subitems) return list.map((r) => ({ r, depth: 0 }));
      const out = [];
      const walk = (r, depth) => { if (depth > 10) return; const kids = kidsOf(r.id); out.push({ r, depth, kids: kids.length }); if (!st.closed.has(r.id)) kids.forEach((k) => walk(k, depth + 1)); };
      list.filter((r) => !r.up || !ids.has(r.up)).forEach((r) => walk(r, 0));
      return out;
    };
    const subTools = ({ r, depth, kids }) => (db.subitems ? [
      h('span', { style: `display:inline-block;width:${depth * 20}px` }),
      h(`button.twist${kids ? '' : '.leaf'}`, { onclick: (e) => { e.stopPropagation(); if (!st.closed.delete(r.id)) st.closed.add(r.id); draw(); } }, icon('chevron', st.closed.has(r.id) ? '' : 'turn'))] : null);
    const addSub = (r) => (db.subitems && editable ? h('button.open.add-sub', { title: 'Подзадача', onclick: (e) => { e.stopPropagation(); st.closed.delete(r.id); store.create({ parent: dbId, up: r.id }); } }, '＋') : null);

    // ---- группы ----
    const groupProp = byId(view.by);
    const sections = (render) => {
      if (!groupProp) return render(rows);
      return h('div.groups', {}, groupRows(rows, groupProp).filter((g) => g.rows.length).map((g) => {
        const key = `g:${g.key}`;
        return h('section.group', {}, h('button.group-head', { onclick: () => { if (!st.closed.delete(key)) st.closed.add(key); draw(); } }, icon('chevron', st.closed.has(key) ? '' : 'turn'), h(`span.tag.c-${g.color}`, {}, g.name), h('span.muted', {}, g.rows.length)),
          st.closed.has(key) ? null : [render(g.rows), editable && g.value !== undefined ? h('button.add', { onclick: () => newRow({ [`p:${groupProp.id}`]: g.value }) }, icon('plus'), 'Создать') : null]);
      }));
    };

    // ---- таблица ----
    const widths = view.widths || {};
    const resize = (e, p, th) => {
      e.preventDefault(); e.stopPropagation();
      const x = e.clientX; const w = th.offsetWidth; let now = w;
      const move = (ev) => { now = Math.max(70, Math.min(700, w + ev.clientX - x)); th.style.width = th.style.minWidth = th.style.maxWidth = `${now}px`; };
      const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); saveView({ widths: { ...widths, [p.id]: now } }); };
      addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    };
    const sized = (p) => (widths[p.id] ? `width:${widths[p.id]}px;min-width:${widths[p.id]}px;max-width:${widths[p.id]}px` : '');
    const head = (p) => {
      const th = h('th', { style: sized(p), draggable: p.id !== 'title' && editable, ondragstart: (e) => e.dataTransfer.setData('wtn-col', p.id), ondragover: (e) => e.preventDefault(),
        ondrop: (e) => { const from = e.dataTransfer.getData('wtn-col'); if (!from || from === p.id || p.id === 'title') return; const list = ordered.map((x) => x.id).filter((x) => x !== from); list.splice(list.indexOf(p.id), 0, from); saveView({ order: list }); } },
      h('button', { onclick: (e) => propMenu(e.currentTarget, p) }, `${TYPES[p.type]?.[0] || 'Aa'} ${p.name}`));
      th.append(h('span.col-grip', { onpointerdown: (e) => resize(e, p, th) }));
      return th;
    };
    const calcOf = (p) => view.calc?.[p.id] || (p.type === 'number' ? 'sum' : p.type === 'check' ? 'filled' : 'none');
    const footCell = (list, p) => h('td', {}, h('button.calc', { onclick: (e) => menu(e.currentTarget, ['Посчитать', ...Object.entries(CALCS).filter(([k]) => !['sum', 'avg', 'min', 'max'].includes(k) || ['number', 'rollup', 'formula', 'id'].includes(p.type)).map(([k, l]) => ['Σ', l, () => saveView({ calc: { ...(view.calc || {}), [p.id]: k } })])]) },
      calcOf(p) === 'none' ? h('span.ghost', {}, 'Посчитать') : [h('span.muted', {}, `${CALCS[calcOf(p)]}: `), String(calc(list, p, calcOf(p)))]));
    const table = (list) => h('div.table-scroll', {}, h('table.db', {},
      h('thead', {}, h('tr', {}, [titleProp, ...shown].map(head), h('th', {}, h('button', { onclick: (e) => addProp(e.currentTarget) }, '＋')))),
      h('tbody', {}, nest(list).map((x) => h('tr', { 'data-page': x.r.id },
        h('td.title-cell', { style: sized(titleProp) }, subTools(x), h('span', { onclick: () => rename(x.r) }, rowTitle(x.r)), h('button.open', { onclick: () => open(x.r.id) }, 'Открыть'), addSub(x.r)),
        shown.map((p) => h('td', { style: sized(p), onclick: (e) => editValue(e.currentTarget, x.r.id, p, dbId) }, display(x.r, p))), h('td')))),
      h('tfoot', {}, h('tr', {}, h('td', {}, `Всего: ${list.length}`), shown.map((p) => footCell(list, p))))));

    // ---- сам вид ----
    let body;
    const dates = props.filter((p) => p.type === 'date');
    const dp = dates.find((p) => p.id === view.date) || dates[0];
    if (view.type === 'table') body = sections(table);
    else if (view.type === 'board') {
      const group = props.find((p) => p.id === view.group && ['select', 'status'].includes(p.type)) || props.find((p) => ['select', 'status'].includes(p.type));
      body = !group ? h('div.empty', {}, 'Добавь свойство «Статус» или «Выбор», чтобы была доска.') : h('div.board', {}, groupRows(rows, group).map((g) => h('div.lane', { ondragover: (e) => e.preventDefault(), ondrop: (e) => { const id = e.dataTransfer.getData('wtn-row'); if (id) store.update(id, { [`p:${group.id}`]: g.value }); } },
        h('div.lane-head', {}, h(`span.tag.c-${g.color}`, {}, g.name), h('span.muted', {}, g.rows.length)),
        g.rows.map((r) => { const c = card(r, group); if (editable) c.append(h('button.move', { title: 'Переместить', onclick: (e) => { e.stopPropagation(); menu(e.currentTarget, ['Переместить в', ...(group.options || []).map((x) => ['→', x.name, () => store.update(r.id, { [`p:${group.id}`]: x.id })])]); } }, '⇄')); return c; }),
        editable ? h('button.add', { onclick: () => newRow({ [`p:${group.id}`]: g.value }) }, icon('plus'), 'Создать') : null)));
    } else if (view.type === 'list') body = sections((list) => h('div.list', {}, nest(list).map((x) => h('div.list-row', { 'data-page': x.r.id, onclick: () => open(x.r.id) }, h('span.with-ic', {}, subTools(x), pIcon(x.r), x.r.title || 'Без названия', addSub(x.r)), h('span.list-props', {}, shown.map((p) => (textValue(x.r, p) ? display(x.r, p) : null)))))));
    else if (view.type === 'gallery') body = sections((list) => h('div.gallery', {}, list.map((r) => card(r))));
    else if (view.type === 'chart') body = chart({ rows, props, view });
    else if (!dp) body = h('div.empty', {}, 'Добавь свойство «Дата», и тут появится вид по времени.', editable ? h('button.btn', { onclick: () => saveProps([...props, { id: uid(), name: 'Дата', type: 'date' }]) }, 'Добавить «Дату»') : null);
    else if (view.type === 'timeline') body = timeline({ rows, dateProp: dp, depsProp: props.find((p) => p.type === 'relation' && p.target === dbId && p.id === view.deps) || props.find((p) => p.type === 'relation' && p.target === dbId && p.pair), view, open, editable, redraw: draw });
    else body = calendarView(rows.filter((r) => rawValue(r, dp)?.start).map((r) => ({ id: r.id, title: r.title, ...rawValue(r, dp) })), st.cal, { onOpen: open, rerender: draw, onCreate: (start) => open(newRow({ [`p:${dp.id}`]: { start } })) });

    // ---- панель ----
    const addView = (e) => menu(e.currentTarget, ['Новый вид', ...VIEW_TYPES.map(([type, ic, label]) => [ic, label, () => { st.view = views.length; store.update(dbId, { views: [...views, { id: uid(), name: label, type }] }); }])]);
    const tabs = embed
      ? [h('button.tab.on', { onclick: (e) => menu(e.currentTarget, ['Как показывать', ...VIEW_TYPES.map(([type, ic, label]) => [ic, `${label}${type === view.type ? ' ✓' : ''}`, () => saveView({ type })])]) }, VIEW_TYPES.find((v) => v[0] === view.type)?.[2] || 'Вид', icon('down'))]
      : [views.map((v, i) => h(`button.tab${v.id === view.id ? '.on' : ''}`, { onclick: (e) => {
        if (v.id !== view.id) { st.view = i; draw(); return; }
        menu(e.currentTarget, [['✎', 'Переименовать', async () => { const name = await ask('Название вида', v.name); if (name) saveView({ name }); }], 'Вид', ...VIEW_TYPES.map(([type, ic, label]) => [ic, `${label}${type === v.type ? ' ✓' : ''}`, () => saveView({ type })]), '-',
          ['⧉', 'Дублировать', () => { st.view = views.length; store.update(dbId, { views: [...views, { ...v, id: uid(), name: `${v.name} 2` }] }); }], views.length > 1 ? ['🗑', 'Удалить вид', () => { st.view = 0; store.update(dbId, { views: views.filter((x) => x.id !== v.id) }); }] : null]);
      } }, v.name)), editable ? h('button.tab', { onclick: addView }, '＋') : null];
    const templates = db.templates || [];
    const pickProp = (anchor, title, list, current, apply, none) => menu(anchor, [title, ...(none ? [['✕', none, () => apply(null)]] : []), ...list.map((p) => [TYPES[p.type]?.[0] || 'Aa', `${p.name}${p.id === current ? ' ✓' : ''}`, () => apply(p.id)])]);
    const tool = (ic, label, on, onclick) => h('button.btn.tool', { class: on ? 'active' : '', title: label, 'aria-label': label, onclick }, icon(ic), on && typeof on === 'number' ? h('small', {}, on) : null);
    const grouped = ['table', 'list', 'gallery'].includes(view.type);
    const settings = (e) => {
      const at = e.currentTarget;
      menu(at, ['Настройки вида',
        grouped ? ['▤', groupProp ? `Группы: ${groupProp.name}` : 'Группировать', () => pickProp(at, 'Группировать по', props.filter((p) => !['files', 'formula', 'rollup'].includes(p.type)), view.by, (by) => saveView({ by }), 'Без групп')] : null,
        view.type === 'board' ? ['▥', 'Колонки доски', () => pickProp(at, 'Колонки доски', props.filter((p) => ['select', 'status'].includes(p.type)), view.group, (group) => saveView({ group }))] : null,
        ['timeline', 'calendar'].includes(view.type) && dates.length > 1 ? ['📅', `Дата: ${dp.name}`, () => pickProp(at, 'По какой дате', dates, dp.id, (date) => saveView({ date }))] : null,
        view.type === 'timeline' ? ['◷', `Масштаб: ${SCALES[view.scale || 'day'][0]}`, () => menu(at, ['Масштаб', ...Object.entries(SCALES).map(([k, [l]]) => ['◷', l, () => saveView({ scale: k })])])] : null,
        view.type === 'chart' ? ['◔', 'Настроить диаграмму', () => chartPanel(at, props, view, saveView)] : null,
        ['table', 'board', 'list', 'gallery'].includes(view.type) ? ['👁', 'Свойства', () => propsPanel(at)] : null,
        !embed && editable ? ['↳', db.subitems ? 'Подзадачи ✓' : 'Подзадачи', () => store.update(dbId, { subitems: !db.subitems })] : null,
        ...(editable && templates.length ? ['-', ...templates.map((t) => [t.icon || '📄', `Шаблон «${t.name}»`, async () => open(await fromTemplate(dbId, t))]), ['🗑', 'Удалить шаблон…', () => menu(at, ['Удалить шаблон', ...templates.map((t) => ['🗑', t.name, () => store.update(dbId, { templates: templates.filter((x) => x.id !== t.id) })])])]] : []),
      ]);
    };
    const tools = [
      tool('filter', 'Фильтр', view.filters?.length || false, (e) => filterPanel(e.currentTarget, [titleProp, ...props], view, saveView)),
      tool('sort', 'Сортировка', sortsOf(view).length || false, (e) => sortPanel(e.currentTarget, [titleProp, ...props], view, saveView)),
      embed ? null : st.searching || st.search
        ? h('input.field.small', { placeholder: 'Поиск…', value: st.search, oninput: (e) => { st.search = e.target.value; clearTimeout(st.t); st.t = setTimeout(() => { draw(); const s = host.querySelector('.db-bar input'); s?.focus(); s?.setSelectionRange(99, 99); }, 250); } })
        : tool('search', 'Поиск', false, () => { st.searching = true; draw(); host.querySelector('.db-bar input')?.focus(); }),
      tool('sliders', 'Настройки вида', false, settings),
      editable ? h('button.btn.primary.new', { onclick: () => open(newRow()) }, icon('plus'), h('span', {}, 'Создать')) : null,
    ];
    const scrollers = [...host.querySelectorAll('.table-scroll,.board,.tabs,.tools')].map((x) => x.scrollLeft);
    host.replaceChildren(h('div.db-bar', {}, h('div.tabs', {}, tabs), h('div.row.tools', {}, tools)), body);
    host.querySelectorAll('.table-scroll,.board,.tabs,.tools').forEach((x, i) => { x.scrollLeft = scrollers[i] || 0; });
  };
  draw();
  if (embed) embed.draw = draw;
  return store.on(() => { if (!(host.contains(document.activeElement) && document.activeElement.tagName === 'INPUT')) draw(); });
}

function filterPanel(anchor, props, view, saveView, preset) {
  const filters = view.filters || [];
  const prop = h('select.field', {}, props.map((p) => h('option', { value: p.id }, p.name)));
  if (preset) prop.value = preset;
  const opBox = h('div'); const valBox = h('div');
  let op; let val;
  const pickVal = () => {
    const p = props.find((x) => x.id === prop.value);
    val = NO_VALUE.includes(op.value) ? h('input', { type: 'hidden' }) : p.options ? h('select.field', {}, p.options.map((o) => h('option', { value: o.name }, o.name))) : h('input.field', { type: ['before', 'after', 'on'].includes(op.value) ? 'date' : p.type === 'number' ? 'number' : 'text', placeholder: 'Значение' });
    valBox.replaceChildren(val);
  };
  const pickOp = () => {
    op = h('select.field', { onchange: pickVal }, opsFor(props.find((x) => x.id === prop.value)).map((k) => h('option', { value: k }, ops[k][0])));
    opBox.replaceChildren(op); pickVal();
  };
  prop.onchange = pickOp; pickOp();
  const apply = (patch) => { closePopovers(); saveView(patch); };
  popover(anchor, h('div.pad', {},
    filters.length > 1 ? h('div.seg.wide', {}, [[false, 'Все условия'], [true, 'Любое']].map(([v, l]) => h(`button${!!view.any === v ? '.on' : ''}`, { onclick: () => apply({ any: v }) }, l))) : null,
    filters.map((f, i) => h('div.row.rule', {}, h('span.grow', {}, `${props.find((p) => p.id === f.prop)?.name || '?'} ${ops[f.op]?.[0] || f.op} ${NO_VALUE.includes(f.op) ? '' : f.value}`), h('button.icon-btn', { onclick: () => apply({ filters: filters.filter((_, n) => n !== i) }) }, '✕'))),
    prop, opBox, valBox, h('button.btn.primary', { onclick: () => apply({ filters: [...filters, { prop: prop.value, op: op.value, value: val.value }] }) }, 'Добавить фильтр')));
}

function sortPanel(anchor, props, view, saveView) {
  const sorts = sortsOf(view);
  const apply = (next) => { closePopovers(); saveView({ sorts: next, sort: null }); };
  const prop = h('select.field', {}, props.map((p) => h('option', { value: p.id }, p.name)));
  const dir = h('select.field', {}, h('option', { value: 1 }, 'По возрастанию'), h('option', { value: -1 }, 'По убыванию'));
  popover(anchor, h('div.pad', {},
    sorts.map((s, i) => h('div.row.rule', {}, h('span.grow', {}, `${i + 1}. ${props.find((p) => p.id === s.prop)?.name || '?'} ${s.dir > 0 ? '↑' : '↓'}`), h('button.icon-btn', { onclick: () => apply(sorts.filter((_, n) => n !== i)) }, '✕'))),
    prop, dir, h('button.btn.primary', { onclick: () => apply([...sorts.filter((s) => s.prop !== prop.value), { prop: prop.value, dir: Number(dir.value) }]) }, 'Добавить сортировку')));
}

function chartPanel(anchor, props, view, saveView) {
  const c = view.chart || {};
  const set = (patch) => { closePopovers(); saveView({ chart: { ...c, ...patch } }); };
  const select = (value, options, apply) => { const s = h('select.field', { onchange: () => apply(s.value) }, options.map(([v, l]) => h('option', { value: v }, l))); s.value = value ?? ''; return s; };
  const numeric = props.filter((p) => ['number', 'rollup', 'formula'].includes(p.type));
  popover(anchor, h('div.pad', {},
    'Вид', select(c.kind || 'bar', [['bar', 'Столбики'], ['donut', 'Кольцо']], (kind) => set({ kind })),
    'Группировать по', select(c.x || props.find((p) => ['status', 'select'].includes(p.type))?.id, props.map((p) => [p.id, p.name]), (x) => set({ x })),
    'Что считать', select(c.y ? `${c.fn || 'sum'}:${c.y}` : '', [['', 'Количество записей'], ...numeric.flatMap((p) => [[`sum:${p.id}`, `Сумма «${p.name}»`], [`avg:${p.id}`, `Среднее «${p.name}»`]])], (v) => { const [fn, y] = v.split(':'); set({ fn: y ? fn : 'count', y: y || null }); })));
}

const HELP = ['prop("Цена") * prop("Кол-во")', 'if(prop("Готово"), "✅", "⏳")', 'dateBetween(prop("Срок"), today(), "days")', 'ifs(prop("Балл") > 80, "топ", prop("Балл") > 50, "норм", "так себе")', 'formatDate(dateAdd(prop("Дата"), 1, "weeks"), "DD.MM")'];
export function formulaEditor(dbId, p, save) {
  if (!p) return;
  const area = h('textarea.field.code', { rows: 4, value: p.expr || '', placeholder: 'prop("…")', spellcheck: false, autocapitalize: 'off' });
  const out = h('div.formula-out');
  const props = () => (store.page(dbId).props || []).filter((x) => x.id !== p.id);
  const sample = store.children(dbId)[0];
  const check = () => {
    if (!area.value.trim()) { out.textContent = 'Напиши формулу. Названия свойств — через prop("…").'; out.classList.remove('bad'); return; }
    try {
      const v = formulaValue(sample || { id: '', parent: dbId, title: '', created: Date.now(), updated: Date.now() }, area.value);
      out.textContent = sample ? `На первой записи: ${typeof v === 'boolean' ? (v ? 'да' : 'нет') : toText(v) || '—'}` : 'Синтаксис в порядке';
      out.classList.remove('bad');
    } catch (e) { out.textContent = e.message; out.classList.add('bad'); }
  };
  const insert = (text) => { area.setRangeText(text, area.selectionStart, area.selectionEnd, 'end'); area.focus(); check(); };
  area.oninput = check;
  const bg = modal(`Формула · ${p.name}`, h('form', { onsubmit: (e) => { e.preventDefault(); save(area.value.trim()); dismiss(bg); } },
    area, out,
    h('div.pills', {}, ['Название', ...props().map((x) => x.name)].map((n) => h('button.chip', { type: 'button', onclick: () => insert(`prop(${JSON.stringify(n)})`) }, n))),
    h('details', {}, h('summary', {}, 'Примеры'), HELP.map((x) => h('button.menu-item.mono', { type: 'button', onclick: () => { area.value = x; check(); } }, x))),
    h('button.btn.primary.wide', {}, 'Сохранить')));
  check(); area.focus();
}

/** Сводка: сначала по какой связи считать (своей или той, что ссылается сюда), потом что. */
function rollupMenu(anchor, dbId, finish) {
  const db = store.page(dbId);
  const own = (db.props || []).filter((p) => p.type === 'relation').map((p) => [`${p.name} → ${store.page(p.target)?.title || '?'}`, { rel: p.id }, p.target]);
  const back = store.all().filter((x) => x.type === 'database' && store.alive(x)).flatMap((x) => (x.props || []).filter((p) => p.type === 'relation' && p.target === dbId && !p.pair).map((p) => [`${x.title} (где «${p.name}» — эта запись)`, { back: { db: x.id, prop: p.id } }, x.id]));
  const links = [...own, ...back];
  if (!links.length) return toast('Сначала нужна связь между базами');
  menu(anchor, ['По какой связи', ...links.map(([label, via, target]) => ['↗', label, () => menu(anchor, ['Что посчитать', ...Object.entries(ROLLUPS).map(([fn, l]) => ['Σ', l, () => {
    if (!['sum', 'avg', 'min', 'max', 'list'].includes(fn)) return finish({ ...via, fn });
    const fields = (store.page(target).props || []).filter((p) => (fn === 'list' ? p.type !== 'rollup' : ['number', 'formula', 'rollup'].includes(p.type)));
    if (!fields.length && fn !== 'list') return toast('В той базе нет числовых свойств');
    menu(anchor, ['Какое поле', ...(fn === 'list' ? [['Aa', 'Название', () => finish({ ...via, fn })]] : []), ...fields.map((p) => ['#', p.name, () => finish({ ...via, fn, of: p.id })])]);
  }])])])]);
}
