// Данные баз: типы свойств, значения, формулы, сводки, связи, фильтры, сортировки, группы.
import { uid } from './ui.js';
import { store } from './store.js';
import { fmtDate } from './calendar.js';
import { evaluate, toText, parseDate } from './formula.js';

export const TYPES = { text: ['≡', 'Текст'], number: ['#', 'Число'], select: ['◉', 'Выбор'], multi: ['☰', 'Мультивыбор'], status: ['◐', 'Статус'], date: ['📅', 'Дата'], check: ['☑', 'Чекбокс'], url: ['🔗', 'Ссылка'], email: ['@', 'Email'], phone: ['☎', 'Телефон'], person: ['👤', 'Люди'], files: ['📎', 'Файлы'], relation: ['↗', 'Связь'], rollup: ['Σ', 'Сводка'], formula: ['ƒ', 'Формула'], id: ['№', 'ID'], created: ['🕓', 'Создано'], updated: ['🕓', 'Изменено'] };
const COLORS = ['gray', 'blue', 'green', 'yellow', 'red', 'purple'];
export const option = (name, i = 0) => ({ id: uid(), name, color: COLORS[i % COLORS.length] });
export const statusOptions = () => [['Не начато', 'gray'], ['В работе', 'blue'], ['Готово', 'green']].map(([name, color]) => ({ id: uid(), name, color }));
export const members = () => window.wtnMembers || [];
const LIST = ['multi', 'relation', 'person', 'files'];
export const titleProp = { id: 'title', name: 'Название', type: 'title' };

export const ROLLUPS = { count: 'Сколько', done: '% готовых', sum: 'Сумма', avg: 'Среднее', min: 'Минимум', max: 'Максимум', list: 'Перечислить' };
export const targetOf = (props, p) => (p.back ? p.back.db : props.find((x) => x.id === p.rel)?.target);
function rollup(row, p, depth) {
  const props = store.page(row.parent)?.props || [];
  const rows = p.back
    ? store.children(p.back.db).filter((r) => (r[`p:${p.back.prop}`] || []).includes(row.id))
    : (row[`p:${p.rel}`] || []).map((id) => store.page(id)).filter((r) => r && store.alive(r));
  if (p.fn === 'count' || !p.fn) return rows.length;
  const target = store.page(targetOf(props, p))?.props || [];
  if (p.fn === 'done') {
    const status = target.find((x) => x.type === 'status'); const check = target.find((x) => x.type === 'check');
    const done = rows.filter((r) => (status ? r[`p:${status.id}`] === status.options.at(-1)?.id : check ? r[`p:${check.id}`] : false)).length;
    return rows.length ? Math.round((done / rows.length) * 100) : 0;
  }
  const of = target.find((x) => x.id === p.of);
  if (p.fn === 'list') return rows.map((r) => (of ? textValue(r, of, depth + 1) : r.title)).filter(Boolean).join(', ');
  const nums = rows.map((r) => { const v = of ? rawValue(r, of, depth + 1) : null; return v === '' || v === null ? NaN : Number(v); }).filter(Number.isFinite);
  if (!nums.length) return 0;
  const sum = nums.reduce((a, b) => a + b, 0);
  return p.fn === 'sum' ? sum : p.fn === 'avg' ? Math.round((sum / nums.length) * 100) / 100 : Math[p.fn](...nums);
}

/** Значение свойства в том виде, в каком его видят формулы. */
function forFormula(row, p, depth) {
  const v = rawValue(row, p, depth);
  if (p.type === 'date') { if (!v?.start) return null; const d = parseDate(v.start); if (v.end) d.end = parseDate(v.end); return d; }
  if (p.type === 'created' || p.type === 'updated') { const d = new Date(v); d.timed = true; return d; }
  if (p.type === 'number') return v === '' ? null : Number(v);
  if (p.type === 'check') return !!v;
  if (p.type === 'select' || p.type === 'status') return textValue(row, p, depth);
  if (p.type === 'multi' || p.type === 'relation' || p.type === 'person') return textValue(row, p, depth).split(', ').filter(Boolean);
  if (p.type === 'files') return v.map((f) => f.name);
  if (p.type === 'id') return textValue(row, p, depth);
  return v;
}
export function formulaValue(row, expr, depth = 0) {
  if (depth > 6) throw new Error('Формулы ссылаются друг на друга по кругу');
  const props = store.page(row.parent)?.props || [];
  return evaluate(expr, (name) => {
    const p = props.find((x) => x.name === name) || props.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (p) return forFormula(row, p, depth + 1);
    if (/^(название|name|title)$/i.test(name)) return row.title || '';
    throw new Error(`Нет свойства «${name}»`);
  });
}

export function rawValue(row, p, depth = 0) {
  if (p.type === 'rollup') return depth > 6 ? 0 : rollup(row, p, depth);
  if (p.type === 'formula') { try { return formulaValue(row, p.expr || '""', depth) ?? ''; } catch { return ''; } }
  if (p.type === 'created') return new Date(row.created).toISOString();
  if (p.type === 'updated') return new Date(row.updated).toISOString();
  if (p.type === 'id') return store.all().filter((r) => r.parent === row.parent).sort((a, b) => a.created - b.created || a.id.localeCompare(b.id)).findIndex((r) => r.id === row.id) + 1;
  return row[`p:${p.id}`] ?? (LIST.includes(p.type) ? [] : p.type === 'check' ? false : '');
}
export function textValue(row, p, depth = 0) {
  if (p.type === 'title') return row.title || '';
  const v = rawValue(row, p, depth);
  const opt = (x) => p.options?.find((o) => o.id === x)?.name || '';
  if (p.type === 'select' || p.type === 'status') return opt(v);
  if (p.type === 'multi') return v.map(opt).filter(Boolean).join(', ');
  if (p.type === 'relation') return v.map((x) => store.page(x)).filter((x) => x && !x.trashed).map((x) => x.title).join(', ');
  if (p.type === 'person') return v.map((x) => members().find((m) => m.id === x)?.name).filter(Boolean).join(', ');
  if (p.type === 'files') return v.map((f) => f.name).join(', ');
  if (p.type === 'check') return v ? 'да' : '';
  if (p.type === 'date') return v?.start ? `${fmtDate(v.start)}${v.end ? ` → ${fmtDate(v.end)}` : ''}` : '';
  if (p.type === 'created' || p.type === 'updated') return new Date(v).toLocaleDateString('ru');
  if (p.type === 'rollup') return p.fn === 'done' ? `${v}%` : String(v);
  if (p.type === 'formula') return typeof v === 'boolean' ? (v ? 'да' : '') : toText(v);
  if (p.type === 'id') return `${p.prefix ? `${p.prefix}-` : ''}${v}`;
  return String(v);
}

/** Связь: двусторонняя сама обновляет обратное свойство у задетых записей. */
export function setRelation(rowId, p, ids, before = store.page(rowId)?.[`p:${p.id}`] || []) {
  store.update(rowId, { [`p:${p.id}`]: ids });
  if (!p.pair) return;
  const key = `p:${p.pair}`;
  for (const id of new Set([...before, ...ids])) {
    const other = store.page(id); if (!other) continue;
    const cur = other[key] || []; const want = ids.includes(id);
    if (want !== cur.includes(rowId)) store.update(id, { [key]: want ? [...cur, rowId] : cur.filter((x) => x !== rowId) });
  }
}
/** Сделать связь двусторонней: завести обратное свойство и заполнить его. */
export function pairRelation(dbId, propId, name) {
  const db = store.page(dbId); const p = db.props.find((x) => x.id === propId);
  const pair = { id: uid(), name, type: 'relation', target: dbId, pair: p.id };
  const mine = db.props.map((x) => (x.id === p.id ? { ...x, pair: pair.id } : x));
  if (p.target === dbId) store.update(dbId, { props: [...mine, pair] });
  else { store.update(dbId, { props: mine }); store.update(p.target, { props: [...(store.page(p.target).props || []), pair] }); }
  for (const row of store.children(dbId)) for (const id of row[`p:${p.id}`] || []) {
    const cur = store.page(id)?.[`p:${pair.id}`] || [];
    if (!cur.includes(row.id)) store.update(id, { [`p:${pair.id}`]: [...cur, row.id] });
  }
}

// ---- фильтры ----
const has = (a, b) => a.toLowerCase().includes(String(b).toLowerCase());
const eq = (a, b) => a.toLowerCase() === String(b).toLowerCase();
const day = (s) => String(s || '').slice(0, 10);
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shift = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const dateOf = (row, p) => (p.type === 'date' ? day(rawValue(row, p)?.start) : p.type === 'created' || p.type === 'updated' ? iso(new Date(rawValue(row, p))) : (() => { const v = rawValue(row, p); return v instanceof Date ? iso(v) : ''; })());
const numOf = (row, p) => { const v = rawValue(row, p); return v === '' || v === null || Array.isArray(v) ? NaN : Number(v); };
export const ops = {
  is: ['равно', (r, p, v) => eq(textValue(r, p), v)], isnt: ['не равно', (r, p, v) => !eq(textValue(r, p), v)],
  contains: ['содержит', (r, p, v) => has(textValue(r, p), v)], not: ['не содержит', (r, p, v) => !has(textValue(r, p), v)],
  starts: ['начинается с', (r, p, v) => textValue(r, p).toLowerCase().startsWith(String(v).toLowerCase())],
  gt: ['больше', (r, p, v) => numOf(r, p) > Number(v)], lt: ['меньше', (r, p, v) => numOf(r, p) < Number(v)],
  gte: ['не меньше', (r, p, v) => numOf(r, p) >= Number(v)], lte: ['не больше', (r, p, v) => numOf(r, p) <= Number(v)],
  before: ['раньше', (r, p, v) => !!dateOf(r, p) && dateOf(r, p) < day(v)], after: ['позже', (r, p, v) => dateOf(r, p) > day(v)],
  on: ['в день', (r, p, v) => dateOf(r, p) === day(v)], today: ['сегодня', (r, p) => dateOf(r, p) === shift(0)],
  week: ['на этой неделе', (r, p) => { const from = shift(-((new Date().getDay() + 6) % 7)); const to = shift(6 - ((new Date().getDay() + 6) % 7)); const d = dateOf(r, p); return d >= from && d <= to; }],
  next7: ['в ближайшие 7 дней', (r, p) => dateOf(r, p) >= shift(0) && dateOf(r, p) <= shift(7)],
  overdue: ['просрочено', (r, p) => !!dateOf(r, p) && dateOf(r, p) < shift(0)],
  checked: ['отмечено', (r, p) => !!rawValue(r, p)], unchecked: ['не отмечено', (r, p) => !rawValue(r, p)],
  empty: ['пусто', (r, p) => !textValue(r, p)], filled: ['заполнено', (r, p) => !!textValue(r, p)],
};
export const NO_VALUE = ['today', 'week', 'next7', 'overdue', 'checked', 'unchecked', 'empty', 'filled'];
export function opsFor(p) {
  const t = p.type;
  if (t === 'check') return ['checked', 'unchecked'];
  if (t === 'number' || t === 'rollup' || t === 'id') return ['is', 'isnt', 'gt', 'lt', 'gte', 'lte', 'empty', 'filled'];
  if (t === 'date' || t === 'created' || t === 'updated') return ['on', 'before', 'after', 'today', 'week', 'next7', 'overdue', 'empty', 'filled'];
  if (t === 'select' || t === 'status') return ['is', 'isnt', 'empty', 'filled'];
  if (t === 'multi' || t === 'relation' || t === 'person' || t === 'files') return ['contains', 'not', 'empty', 'filled'];
  if (t === 'formula') return ['contains', 'not', 'is', 'isnt', 'gt', 'lt', 'empty', 'filled'];
  return ['contains', 'not', 'is', 'isnt', 'starts', 'empty', 'filled'];
}
export function matches(row, props, view) {
  const rules = (view.filters || []).map((f) => ({ f, p: f.prop === 'title' ? titleProp : props.find((x) => x.id === f.prop) })).filter((x) => x.p && ops[x.f.op]);
  if (!rules.length) return true;
  const test = ({ f, p }) => ops[f.op][1](row, p, f.value ?? '');
  return view.any ? rules.some(test) : rules.every(test);
}

export const sortsOf = (view) => view.sorts || (view.sort ? [view.sort] : []);
export function sortRows(rows, props, view) {
  const sorts = sortsOf(view).map((s) => ({ ...s, p: s.prop === 'title' ? titleProp : props.find((x) => x.id === s.prop) })).filter((s) => s.p);
  if (!sorts.length) return rows;
  const key = (r, p) => {
    if (p.type === 'date') return rawValue(r, p)?.start || '';
    if (p.type === 'created' || p.type === 'updated') return rawValue(r, p);
    if (p.type === 'select' || p.type === 'status') { const i = (p.options || []).findIndex((o) => o.id === rawValue(r, p)); return i < 0 ? '' : i; }
    if (['number', 'rollup', 'id', 'formula'].includes(p.type)) { const v = rawValue(r, p); return typeof v === 'number' ? v : v === '' ? '' : textValue(r, p); }
    return textValue(r, p);
  };
  const cmp = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'ru', { numeric: true }));
  return [...rows].sort((a, b) => { for (const s of sorts) { const x = key(a, s.p); const y = key(b, s.p); if (x === y) continue; if (x === '') return 1; if (y === '') return -1; const d = cmp(x, y); if (d) return d * s.dir; } return 0; });
}

/** Разложить записи по группам свойства: [{ key, name, color, rows, value }] */
export function groupRows(rows, p) {
  if (p.type === 'select' || p.type === 'status' || p.type === 'multi') {
    const groups = (p.options || []).map((o) => ({ key: o.id, name: o.name, color: o.color, value: p.type === 'multi' ? [o.id] : o.id, rows: rows.filter((r) => [].concat(rawValue(r, p)).includes(o.id)) }));
    return [...groups, { key: '', name: 'Без значения', color: 'gray', value: p.type === 'multi' ? [] : '', rows: rows.filter((r) => ![].concat(rawValue(r, p)).filter(Boolean).length) }];
  }
  if (p.type === 'check') return [false, true].map((v) => ({ key: String(v), name: v ? 'Отмечено' : 'Не отмечено', color: v ? 'green' : 'gray', value: v, rows: rows.filter((r) => !!rawValue(r, p) === v) }));
  const label = (r) => (p.type === 'date' ? (rawValue(r, p)?.start ? new Date(`${rawValue(r, p).start.slice(0, 7)}-01T12:00`).toLocaleDateString('ru', { month: 'long', year: 'numeric' }) : '') : textValue(r, p));
  const map = new Map();
  for (const r of rows) { const k = label(r); if (!map.has(k)) map.set(k, []); map.get(k).push(r); }
  return [...map].map(([k, list]) => ({ key: k, name: k || 'Без значения', color: 'gray', rows: list }));
}

export const CALCS = { none: 'Нет', count: 'Сколько', filled: 'Заполнено', empty: 'Пустых', percent: '% заполнено', sum: 'Сумма', avg: 'Среднее', min: 'Минимум', max: 'Максимум' };
export function calc(rows, p, kind) {
  const filled = rows.filter((r) => (p.type === 'check' ? rawValue(r, p) : textValue(r, p))).length;
  if (kind === 'count') return rows.length;
  if (kind === 'filled') return filled;
  if (kind === 'empty') return rows.length - filled;
  if (kind === 'percent') return `${rows.length ? Math.round((filled / rows.length) * 100) : 0}%`;
  const n = rows.map((r) => numOf(r, p)).filter(Number.isFinite);
  if (!n.length) return '—';
  const sum = n.reduce((a, b) => a + b, 0);
  return Math.round((kind === 'sum' ? sum : kind === 'avg' ? sum / n.length : Math[kind](...n)) * 100) / 100;
}
