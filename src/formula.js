// Формулы баз в синтаксисе Notion: свой разбор и вычисление, никакого eval.
const UNITS = { years: 'year', year: 'year', quarters: 'quarter', quarter: 'quarter', months: 'month', month: 'month', weeks: 'week', week: 'week', days: 'day', day: 'day', hours: 'hour', hour: 'hour', minutes: 'minute', minute: 'minute' };
const MS = { week: 6048e5, day: 864e5, hour: 36e5, minute: 6e4 };
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const fail = (m) => { throw new Error(m); };
const pad = (n) => String(n).padStart(2, '0');

export function parseDate(v) {
  if (v instanceof Date) return v;
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?/.exec(String(v));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  d.timed = !!m[4];
  return d;
}
const asDate = (v) => (v instanceof Date ? v : parseDate(v) || fail('Ожидалась дата'));
const isEmpty = (v) => v === null || v === undefined || v === '' || v === 0 || v === false || (Array.isArray(v) && !v.length);
export function toText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return `${pad(v.getDate())}.${pad(v.getMonth() + 1)}.${v.getFullYear()}${v.timed ? ` ${pad(v.getHours())}:${pad(v.getMinutes())}` : ''}`;
  if (Array.isArray(v)) return v.map(toText).join(', ');
  if (typeof v === 'number') return String(Math.round(v * 1e6) / 1e6);
  return String(v);
}
const num = (v) => { if (v === null || v === '' || v === undefined) return 0; const n = v instanceof Date ? v.getTime() : Number(v); return Number.isFinite(n) ? n : fail(`«${toText(v)}» — не число`); };
const unit = (u) => UNITS[String(u).toLowerCase()] || fail(`Неизвестная единица: ${u}`);
function add(date, n, u) {
  const d = new Date(asDate(date)); d.timed = date.timed; const k = unit(u);
  if (k === 'year') d.setFullYear(d.getFullYear() + n);
  else if (k === 'month' || k === 'quarter') d.setMonth(d.getMonth() + n * (k === 'quarter' ? 3 : 1));
  else if (k === 'day' || k === 'week') d.setDate(d.getDate() + n * (k === 'week' ? 7 : 1));
  else { d.setTime(d.getTime() + n * MS[k]); d.timed = true; }
  return d;
}
function between(a, b, u) {
  a = asDate(a); b = asDate(b); const k = unit(u);
  if (MS[k]) {
    // дни считаем по календарю, чтобы переход на летнее время не съедал сутки
    const utc = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes());
    return Math.trunc((utc(a) - utc(b)) / MS[k]);
  }
  let months = (a.getFullYear() - b.getFullYear()) * 12 + a.getMonth() - b.getMonth();
  if (months > 0 && a.getDate() < b.getDate()) months--; else if (months < 0 && a.getDate() > b.getDate()) months++;
  return Math.trunc(months / (k === 'year' ? 12 : k === 'quarter' ? 3 : 1));
}
const formatDate = (d, f) => { d = asDate(d); return String(f).replace(/YYYY|YY|MMMM|MM|M|DD|D|HH|mm/g, (t) => ({ YYYY: d.getFullYear(), YY: pad(d.getFullYear() % 100), MMMM: MONTHS[d.getMonth()], MM: pad(d.getMonth() + 1), M: d.getMonth() + 1, DD: pad(d.getDate()), D: d.getDate(), HH: pad(d.getHours()), mm: pad(d.getMinutes()) }[t])); };
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const flat = (a) => a.flat(Infinity);
const list = (v) => (Array.isArray(v) ? v : isEmpty(v) ? [] : [v]);
const nums = (a) => flat(a).filter((x) => x !== null && x !== '').map(num);
const week = (d) => { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7); };
const regex = (r) => { try { return new RegExp(String(r), 'g'); } catch { return fail('Кривое регулярное выражение'); } };

export const FUNCTIONS = {
  empty: (v) => isEmpty(v), length: (v) => (Array.isArray(v) ? v.length : toText(v).length),
  substring: (s, a, b) => toText(s).substring(num(a), b === undefined ? undefined : num(b)),
  contains: (s, q) => toText(s).includes(toText(q)), test: (s, r) => regex(r).test(toText(s)), match: (s, r) => toText(s).match(regex(r)) || [],
  replace: (s, r, x) => toText(s).replace(new RegExp(regex(r).source), toText(x)), replaceAll: (s, r, x) => toText(s).replace(regex(r), toText(x)),
  lower: (s) => toText(s).toLowerCase(), upper: (s) => toText(s).toUpperCase(), repeat: (s, n) => toText(s).repeat(Math.max(0, Math.min(500, num(n)))), trim: (s) => toText(s).trim(),
  link: (label) => toText(label), style: (s) => toText(s), unstyle: (s) => toText(s), format: toText,
  equal: (a, b) => toText(a) === toText(b), unequal: (a, b) => toText(a) !== toText(b),
  add: (a, b) => (typeof a === 'string' || typeof b === 'string' ? toText(a) + toText(b) : num(a) + num(b)), subtract: (a, b) => num(a) - num(b), multiply: (a, b) => num(a) * num(b), divide: (a, b) => num(a) / num(b),
  mod: (a, b) => num(a) % num(b), pow: (a, b) => num(a) ** num(b),
  min: (...a) => (nums(a).length ? Math.min(...nums(a)) : null), max: (...a) => (nums(a).length ? Math.max(...nums(a)) : null), sum: (...a) => nums(a).reduce((s, x) => s + x, 0),
  mean: (...a) => { const n = nums(a); return n.length ? n.reduce((s, x) => s + x, 0) / n.length : null; },
  median: (...a) => { const n = nums(a).sort((x, y) => x - y); const m = n.length >> 1; return !n.length ? null : n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2; },
  abs: (n) => Math.abs(num(n)), sign: (n) => Math.sign(num(n)), sqrt: (n) => Math.sqrt(num(n)), cbrt: (n) => Math.cbrt(num(n)), exp: (n) => Math.exp(num(n)), ln: (n) => Math.log(num(n)), log10: (n) => Math.log10(num(n)), log2: (n) => Math.log2(num(n)),
  round: (n, d = 0) => Math.round(num(n) * 10 ** num(d)) / 10 ** num(d), ceil: (n) => Math.ceil(num(n)), floor: (n) => Math.floor(num(n)), pi: () => Math.PI, e: () => Math.E,
  toNumber: (v) => { const n = v instanceof Date ? v.getTime() : parseFloat(toText(v).replace(',', '.')); return Number.isFinite(n) ? n : null; },
  formatNumber: (n, f, d) => num(n).toLocaleString('ru', { maximumFractionDigits: d === undefined ? 2 : num(d), ...(f === 'percent' ? { style: 'percent' } : {}) }),
  now: () => { const d = new Date(); d.timed = true; return d; }, today,
  timestamp: (d) => asDate(d).getTime(), fromTimestamp: (n) => new Date(num(n)), parseDate: (s) => parseDate(s),
  minute: (d) => asDate(d).getMinutes(), hour: (d) => asDate(d).getHours(), day: (d) => asDate(d).getDay() || 7, date: (d) => asDate(d).getDate(), week: (d) => week(asDate(d)), month: (d) => asDate(d).getMonth() + 1, year: (d) => asDate(d).getFullYear(),
  dateAdd: (d, n, u) => add(d, num(n), u), dateSubtract: (d, n, u) => add(d, -num(n), u), dateBetween: between, formatDate,
  dateRange: (a, b) => { const d = new Date(asDate(a)); d.end = asDate(b); return d; }, dateStart: (d) => asDate(d), dateEnd: (d) => asDate(d).end || asDate(d),
  name: toText, email: toText, id: () => '',
  at: (l, i) => list(l)[num(i)] ?? null, first: (l) => list(l)[0] ?? null, last: (l) => list(l).at(-1) ?? null, slice: (l, a, b) => list(l).slice(num(a), b === undefined ? undefined : num(b)),
  concat: (...a) => (a.every(Array.isArray) ? a.flat() : a.map(toText).join('')), sort: (l) => [...list(l)].sort((a, b) => (typeof a === 'number' ? a - b : toText(a).localeCompare(toText(b), 'ru'))), reverse: (l) => [...list(l)].reverse(),
  unique: (l) => [...new Set(list(l))], flat: (l) => flat(list(l)), join: (l, s) => list(l).map(toText).join(toText(s)), split: (s, sep) => toText(s).split(toText(sep)), includes: (l, v) => list(l).some((x) => toText(x) === toText(v)),
};
const LAZY = new Set(['if', 'ifs', 'prop', 'let', 'lets', 'map', 'filter', 'some', 'every', 'find', 'findIndex']);

const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|([\p{L}_][\p{L}\p{N}_]*)|(==|!=|>=|<=|&&|\|\||[-+*/%^<>!?:(),.[\]])|(\S))/uy;
function tokens(src) {
  const out = []; TOKEN.lastIndex = 0; let m;
  while (TOKEN.lastIndex < src.length && (m = TOKEN.exec(src))) {
    if (m[1]) out.push({ t: 'num', v: +m[1] });
    else if (m[2]) out.push({ t: 'str', v: m[2].slice(1, -1).replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c)) });
    else if (m[3]) out.push(['and', 'or', 'not'].includes(m[3]) ? { t: 'op', v: m[3] } : { t: 'id', v: m[3] });
    else if (m[4]) out.push({ t: 'op', v: { '&&': 'and', '||': 'or', '!': 'not' }[m[4]] || m[4] });
    else fail(`Непонятный символ «${m[5]}»`);
  }
  return out;
}
const POWER = { '?': 1, or: 2, and: 3, '==': 4, '!=': 4, '<': 5, '>': 5, '<=': 5, '>=': 5, '+': 6, '-': 6, '*': 7, '/': 7, '%': 7, '^': 8, '.': 9, '[': 9 };

export function parse(src) {
  const t = tokens(String(src)); let i = 0; let depth = 0;
  const next = () => t[i++] || fail('Формула оборвалась');
  const eat = (v) => { const x = next(); if (x.v !== v || x.t !== 'op') fail(`Ожидалось «${v}»`); };
  const is = (v) => t[i]?.t === 'op' && t[i].v === v;
  const args = () => { const a = []; eat('('); if (!is(')')) do { a.push(expr(0)); } while (is(',') && next()); eat(')'); return a; };
  function expr(min) {
    if (++depth > 200) fail('Слишком глубокая формула');
    const x = next(); let left;
    if (x.t === 'num' || x.t === 'str') left = ['lit', x.v];
    else if (x.t === 'id') left = x.v === 'true' || x.v === 'false' ? ['lit', x.v === 'true'] : is('(') ? ['call', x.v, args()] : ['var', x.v];
    else if (x.v === '(') { left = expr(0); eat(')'); }
    else if (x.v === '[') { const a = []; if (!is(']')) do { a.push(expr(0)); } while (is(',') && next()); eat(']'); left = ['list', a]; }
    else if (x.v === '-') left = ['neg', expr(8)];
    else if (x.v === 'not') left = ['not', expr(3)];
    else fail(`Неожиданное «${x.v}»`);
    while (t[i]?.t === 'op' && POWER[t[i].v] > min) {
      const op = next().v;
      if (op === '?') { const a = expr(0); eat(':'); left = ['call', 'if', [left, a, expr(0)]]; }
      else if (op === '.') { const n = next(); if (n.t !== 'id') fail('После точки нужно имя функции'); left = ['call', n.v, [left, ...args()]]; }
      else if (op === '[') { const k = expr(0); eat(']'); left = ['call', 'at', [left, k]]; }
      else left = ['bin', op, left, expr(op === '^' ? POWER[op] - 1 : POWER[op])];
    }
    depth--;
    return left;
  }
  if (!t.length) fail('Пустая формула');
  const tree = expr(0);
  if (i < t.length) fail(`Лишнее в конце: «${t[i].v}»`);
  return tree;
}

function run(node, get, vars, budget) {
  if (--budget.n < 0) fail('Формула считается слишком долго');
  const [k, a, b, c] = node;
  const go = (n, v = vars) => run(n, get, v, budget);
  if (k === 'lit') return a;
  if (k === 'list') return a.map((n) => go(n));
  if (k === 'var') return a in vars ? vars[a] : fail(`Неизвестное имя «${a}»`);
  if (k === 'neg') return -num(go(a));
  if (k === 'not') return isEmpty(go(a));
  if (k === 'bin') {
    if (a === 'and') return !isEmpty(go(b)) && !isEmpty(go(c));
    if (a === 'or') return !isEmpty(go(b)) || !isEmpty(go(c));
    const x = go(b); const y = go(c);
    if (a === '==') return toText(x) === toText(y);
    if (a === '!=') return toText(x) !== toText(y);
    if (a === '+') return FUNCTIONS.add(x, y);
    const n = num(x); const m = num(y);
    return { '-': () => n - m, '*': () => n * m, '/': () => n / m, '%': () => n % m, '^': () => n ** m, '<': () => n < m, '>': () => n > m, '<=': () => n <= m, '>=': () => n >= m }[a]();
  }
  // вызов функции
  if (LAZY.has(a)) {
    if (a === 'prop') return get(toText(go(b[0])));
    if (a === 'if') return isEmpty(go(b[0])) ? (b[2] ? go(b[2]) : null) : go(b[1]);
    if (a === 'ifs') { for (let i = 0; i + 1 < b.length; i += 2) if (!isEmpty(go(b[i]))) return go(b[i + 1]); return b.length % 2 ? go(b.at(-1)) : null; }
    if (a === 'let' || a === 'lets') { let v = vars; for (let i = 0; i + 1 < b.length; i += 2) v = { ...v, [b[i][1]]: go(b[i + 1], v) }; return go(b.at(-1), v); }
    const items = list(go(b[0]));
    const each = (x, i) => go(b[1], { ...vars, current: x, index: i });
    if (a === 'map') return items.map(each);
    const hit = (x, i) => !isEmpty(each(x, i));
    return a === 'filter' ? items.filter(hit) : a === 'some' ? items.some(hit) : a === 'every' ? items.every(hit) : a === 'find' ? items.find(hit) ?? null : items.findIndex(hit);
  }
  const fn = Object.hasOwn(FUNCTIONS, a) ? FUNCTIONS[a] : fail(`Нет функции «${a}»`);
  return fn(...b.map((n) => go(n)));
}

const cache = new Map();
/** get(имя свойства) → значение. Бросает Error с понятным текстом. */
export function evaluate(src, get = () => null) {
  let tree = cache.get(src);
  if (!tree) { tree = parse(src); if (cache.size > 500) cache.clear(); cache.set(src, tree); }
  const out = run(tree, get, {}, { n: 20000 });
  if (typeof out === 'number' && !Number.isFinite(out)) return null;
  return out;
}
