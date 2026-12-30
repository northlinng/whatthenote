// «[[Название]]», «[Название]» и «{{база:Название}}» из текста превращаются в живые ссылки и виды баз.
import { store } from './store.js';
import { headless } from './editor.js';

export const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function findPage(title, type) {
  const want = norm(title);
  if (!want) return null;
  const list = store.all().filter((p) => store.alive(p) && (!type || p.type === type) && store.page(p.parent)?.type !== 'database');
  return list.find((p) => norm(p.title) === want) || list.find((p) => norm(p.title) === norm(String(title).replace(/\(.*?\)/g, ''))) || null;
}

const VIEW_NAMES = { table: 'table', board: 'board', list: 'list', gallery: 'gallery', calendar: 'calendar', таблица: 'table', доска: 'board', список: 'list', галерея: 'gallery', карточки: 'gallery', календарь: 'calendar' };
export const propByName = (db, name) => (/^(название|name|title)$/i.test(String(name).trim()) ? { id: 'title' } : (db.props || []).find((p) => norm(p.name) === norm(name)));

/** Описание вида по именам свойств → настройки вида по их id. */
export function viewConfig(db, { type, filters = [], sort, group } = {}) {
  const out = {};
  if (VIEW_NAMES[String(type).toLowerCase()]) out.type = VIEW_NAMES[String(type).toLowerCase()];
  const rules = [].concat(filters || []).map((f) => { const p = f && propByName(db, f.prop); return p && { prop: p.id, op: ['is', 'isnt', 'contains', 'not', 'empty', 'filled'].includes(f.op) ? f.op : 'is', value: String(f.value ?? '') }; }).filter(Boolean);
  if (rules.length) out.filters = rules;
  const s = sort && propByName(db, sort.prop);
  if (s) out.sort = { prop: s.id, dir: sort.dir === 'desc' || sort.dir === -1 ? -1 : 1 };
  const g = group && propByName(db, group);
  if (g) out.group = g.id;
  return out;
}
function parseOptions(db, text) {
  const spec = { filters: [] };
  for (const part of String(text || '').split(';')) {
    const m = /^\s*(вид|view|фильтр|filter|сорт|sort|группа|group)\s*(!?=)\s*(.+?)\s*$/i.exec(part);
    if (!m) continue;
    const key = m[1].toLowerCase(); const v = m[3];
    if (key === 'вид' || key === 'view') spec.type = v;
    else if (key === 'сорт' || key === 'sort') spec.sort = { prop: v.replace(/^-/, ''), dir: v.startsWith('-') ? 'desc' : 'asc' };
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
