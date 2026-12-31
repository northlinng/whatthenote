// «[[Название]]», «[Название]» и «{{база:Название}}» из текста превращаются в живые ссылки и виды баз.
import { store } from './store.js';
import { headless } from './editor.js';
import { ops } from './dbdata.js';

export const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function findPage(title, type) {
  const want = norm(title);
  if (!want) return null;
  const list = store.all().filter((p) => store.alive(p) && (!type || p.type === type) && store.page(p.parent)?.type !== 'database');
  return list.find((p) => norm(p.title) === want) || list.find((p) => norm(p.title) === norm(String(title).replace(/\(.*?\)/g, ''))) || null;
}

const VIEW_NAMES = { table: 'table', board: 'board', list: 'list', gallery: 'gallery', calendar: 'calendar', timeline: 'timeline', chart: 'chart', таймлайн: 'timeline', диаграмма: 'chart', таблица: 'table', доска: 'board', список: 'list', галерея: 'gallery', карточки: 'gallery', календарь: 'calendar' };
export const propByName = (db, name) => (/^(название|name|title)$/i.test(String(name).trim()) ? { id: 'title' } : (db.props || []).find((p) => norm(p.name) === norm(name)));

/** Описание вида по именам свойств → настройки вида по их id. */
export function viewConfig(db, { type, filters = [], sort, sorts, group, any, by, date, scale, chart } = {}) {
  const out = {};
  const find = (name) => (name ? propByName(db, name) : null);
  if (VIEW_NAMES[String(type).toLowerCase()]) out.type = VIEW_NAMES[String(type).toLowerCase()];
  const rules = [].concat(filters || []).map((f) => { const p = f && find(f.prop); return p && { prop: p.id, op: Object.hasOwn(ops, f.op) ? f.op : 'is', value: String(f.value ?? '') }; }).filter(Boolean);
  if (rules.length) out.filters = rules;
  if (any) out.any = true;
  const order = [].concat(sorts || sort || []).map((x) => { const p = x && find(x.prop); return p && { prop: p.id, dir: x.dir === 'desc' || x.dir === -1 ? -1 : 1 }; }).filter(Boolean);
  if (order.length) out.sorts = order;
  if (find(group)) out.group = find(group).id;
  if (find(by)) out.by = find(by).id;
  if (find(date)) out.date = find(date).id;
  if (['day', 'week', 'month'].includes(scale)) out.scale = scale;
  if (chart) {
    const y = find(chart.y);
    out.chart = { kind: chart.kind === 'donut' ? 'donut' : 'bar', ...(find(chart.x) ? { x: find(chart.x).id } : {}), ...(y ? { y: y.id, fn: chart.fn === 'avg' ? 'avg' : 'sum' } : { fn: 'count' }) };
  }
  return out;
}
function parseOptions(db, text) {
  const spec = { filters: [] };
  for (const part of String(text || '').split(';')) {
    const m = /^\s*(вид|view|фильтр|filter|сорт|sort|группа|group)\s*(!?=)\s*(.+?)\s*$/i.exec(part);
    if (!m) continue;
    const key = m[1].toLowerCase(); const v = m[3];
    if (key === 'вид' || key === 'view') spec.type = v;
    else if (key === 'сорт' || key === 'sort') (spec.sorts ||= []).push({ prop: v.replace(/^-/, ''), dir: v.startsWith('-') ? 'desc' : 'asc' });
    else if (key === 'группа' || key === 'group') spec.group = v;
    else { const at = v.indexOf(':'); if (at > 0) spec.filters.push({ prop: v.slice(0, at).trim(), op: m[2] === '!=' ? 'isnt' : 'is', value: v.slice(at + 1).trim() }); }
  }
  const out = viewConfig(db, spec);
  return Object.keys(out).length ? out : null;
}

const TOKEN = /\{\{\s*(?:(?:база|вид|db)\s*:)?\s*([^{}]+?)\s*\}\}|\[\[([^[\]]+)\]\]|\[([^[\]]{2,80})\](?!\()/g;

/** Возвращает, сколько ссылок ожило. */
export async function linkify(pageId) {
  const editor = headless(await store.doc(`p:${pageId}`));
  try {
    const { schema, doc } = editor.state;
    const edits = [];
    doc.descendants((node, pos, parent) => {
      // абзац из одного {{…}} — это виджет базы
      if (node.type.name === 'paragraph') {
        const m = /^\s*\{\{\s*(?:(?:база|вид|db)\s*:)?\s*([^{}|]+?)\s*(?:\|([^{}]*))?\}\}\s*$/.exec(node.textContent);
        const db = m && findPage(m[1], 'database');
        if (db && parent.canReplaceWith(0, parent.childCount, schema.nodes.dbView)) { edits.push([pos, pos + node.nodeSize, schema.nodes.dbView.create({ id: db.id, view: parseOptions(db, m[2]) })]); return false; }
      }
      // строка из одной ссылки — блок-ссылка, как в Notion
      if (node.type.name === 'paragraph') {
        const m = /^\s*(?:\p{Extended_Pictographic}\uFE0F?\s*)?\[\[([^[\]]+)\]\]\s*$/u.exec(node.textContent);
        const p = m && findPage(m[1]);
        const index = p && doc.resolve(pos).index();
        if (p && p.id !== pageId && parent.canReplaceWith(index, index + 1, schema.nodes.pageLink)) { edits.push([pos, pos + node.nodeSize, schema.nodes.pageLink.create({ id: p.id })]); return false; }
      }
      if (node.type.name === 'codeBlock') return false;
      if (!node.isText || node.marks.some((m) => m.type.name === 'code')) return true;
      const mention = (p, from, to) => edits.push([from, to, schema.nodes.mention.create({ kind: 'page', ref: p.id, label: p.title })]);
      const link = node.marks.find((m) => m.type.name === 'link');
      if (link) {
        // ссылка «в никуда», которую ИИ выдумал вместо ссылки на страницу
        const p = !/^(https?:|mailto:|#\/)/i.test(link.attrs.href) && findPage(node.text);
        if (p && p.id !== pageId) mention(p, pos, pos + node.nodeSize);
        return true;
      }
      for (const m of node.text.matchAll(TOKEN)) {
        const p = findPage(m[1] || m[2] || m[3]);
        if (p && p.id !== pageId) mention(p, pos + m.index, pos + m.index + m[0].length);
      }
      return true;
    });
    if (!edits.length) return 0;
    const tr = editor.state.tr;
    edits.sort((a, b) => b[0] - a[0]).forEach(([from, to, node]) => tr.replaceWith(from, to, node));
    editor.view.dispatch(tr);
    return edits.length;
  } finally { editor.destroy(); }
}
export async function linkifyAll(ids) {
  let count = 0;
  for (const id of ids || store.all().filter((p) => p.type !== 'database' && store.alive(p)).map((p) => p.id)) if (store.page(id) && store.page(id).type !== 'database') count += await linkify(id);
  return count;
}
