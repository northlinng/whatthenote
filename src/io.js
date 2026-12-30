import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import * as Y from 'yjs';
import { store } from './store.js';
import { headless, mdToHtml } from './editor.js';
import { textValue, rawValue, option, statusOptions } from './database.js';
import { uid, download } from './ui.js';

const safe = (s) => (s || 'Без названия').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);

async function withEditor(pageId, fn) {
  const e = headless(await store.doc(`p:${pageId}`));
  try { return fn(e); } finally { e.destroy(); }
}
export const getRaw = (id) => withEditor(id, (e) => e.getJSON());
export const setContent = (id, content) => withEditor(id, (e) => e.commands.setContent(content, { emitUpdate: false }));

async function synced(sid) {
  const e = headless(await store.doc(`s:${sid}`));
  try { return e.getJSON(); } finally { e.destroy(); }
}
async function expand(node) {
  if (!node.content) return node;
  const content = [];
  for (const c of node.content) {
    if (c.type === 'synced') content.push(...(await synced(c.attrs.sid)).content);
    else content.push(await expand(c));
  }
  return { ...node, content };
}
/** Для выгрузки наружу: синхронные блоки подставлены обычным содержимым. */
export async function getContent(id) {
  const json = await expand(await getRaw(id));
  const e = headless(new Y.Doc());
  try { e.commands.setContent(json, { emitUpdate: false }); return { json, html: e.getHTML(), text: e.getText({ blockSeparator: '\n' }) }; } finally { e.destroy(); }
}
const sidsIn = (json) => [...JSON.stringify(json || {}).matchAll(/"sid":"([\w-]+)"/g)].map((m) => m[1]);

export function toMarkdown(node, ctx = {}) {
  const kids = (sep = '') => (node.content || []).map((c, i) => toMarkdown(c, { ...ctx, parent: node.type, i })).join(sep);
  const a = node.attrs || {};
  const quote = (s) => s.split('\n').map((l) => `> ${l}`).join('\n');
  switch (node.type) {
    case 'doc': return kids('\n\n');
    case 'text': {
      let t = node.text;
      for (const m of node.marks || []) {
        if (m.type === 'bold') t = `**${t}**`; else if (m.type === 'italic') t = `*${t}*`; else if (m.type === 'strike') t = `~~${t}~~`;
        else if (m.type === 'code') t = `\`${t}\``; else if (m.type === 'link') t = `[${t}](${m.attrs.href})`;
      }
      return t;
    }
    case 'hardBreak': return '\n';
    case 'heading': return `${'#'.repeat(a.level)} ${kids()}`;
    case 'bulletList': case 'orderedList': case 'taskList': return kids('\n');
    case 'listItem': case 'taskItem': {
      const mark = node.type === 'taskItem' ? `- [${a.checked ? 'x' : ' '}] ` : ctx.parent === 'orderedList' ? `${ctx.i + 1}. ` : '- ';
      return mark + kids('\n').replace(/\n/g, `\n${' '.repeat(mark.startsWith('- [') ? 2 : mark.length)}`);
    }
    case 'blockquote': return quote(kids('\n\n'));
    case 'dbView': return `{{база:${store.page(a.id)?.title || 'База'}}}`;
    case 'callout': return quote(`${a.icon} ${kids('\n\n')}`);
    case 'codeBlock': return `\`\`\`${a.language || ''}\n${kids()}\n\`\`\``;
    case 'horizontalRule': return '---';
    case 'image': return `![${a.alt || ''}](${a.src})`;
    case 'fileBlock': return `[${a.name}](${a.src})`;
    case 'pageLink': return `[${store.page(a.id)?.title || 'Страница'}](#/p/${a.id})`;
    case 'table': {
      const rows = node.content.map((r) => `| ${r.content.map((c) => (c.content || []).map((x) => toMarkdown(x)).join(' ').replace(/\|/g, '\\|').replace(/\n/g, ' ')).join(' | ')} |`);
      rows.splice(1, 0, `|${' --- |'.repeat(node.content[0].content.length)}`);
      return rows.join('\n');
    }
    case 'detailsSummary': return a.level ? `${'#'.repeat(+a.level)} ▸ ${kids()}` : `**▸ ${kids()}**`;
    case 'mention': return a.kind === 'page' ? `[${store.page(a.ref)?.title || a.label}](#/p/${a.ref})` : a.kind === 'date' ? `@${a.ref.replace('T', ' ')}` : `@${a.label}`;
    case 'mathBlock': return `$$\n${a.tex}\n$$`;
    case 'mathInline': return `$${a.tex}$`;
    case 'bookmark': return `[${a.title || a.url}](${a.url})`;
    case 'embed': return `[${a.url}](${a.url})`;
    case 'toc': case 'crumbs': case 'buttonBlock': return '';
    default: return kids('\n\n');
  }
}

export function toCSV(dbId) {
  const db = store.page(dbId);
  const cell = (s) => { const t = /^[=+\-@]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const lines = [['Name', ...db.props.map((p) => p.name)], ...store.children(dbId).map((r) => [r.title, ...db.props.map((p) => (p.type === 'date' ? rawValue(r, p)?.start || '' : textValue(r, p)))])];
  return `\uFEFF${lines.map((l) => l.map((c) => cell(String(c))).join(',')).join('\n')}`;
}
export function parseCSV(text) {
  const rows = [[]]; let cell = ''; let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  const sep = (s.split('\n')[0].match(/;/g)?.length || 0) > (s.split('\n')[0].match(/,/g)?.length || 0) ? ';' : ',';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell.replace(/\r$/, ''));
  return rows.filter((r) => r.length);
}

const pageHtml = (title, html) => `<!doctype html><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title><body style="max-width:720px;margin:40px auto;font-family:system-ui"><h1>${title.replace(/</g, '&lt;')}</h1>${html}`;
export async function exportPage(id, format) {
  const p = store.page(id); const name = safe(p.title);
  if (p.type === 'database') return download(`${name}.csv`, toCSV(id), 'text/csv');
  const c = await getContent(id);
  if (format === 'html') return download(`${name}.html`, pageHtml(p.title, c.html), 'text/html');
  download(`${name}.md`, `# ${p.title}\n\n${toMarkdown(c.json)}\n`, 'text/markdown');
}

export async function exportZip() {
  const files = {};
  const used = new Set();
  const walk = async (parent, dir) => {
    for (const p of store.children(parent)) {
      let name = safe(p.title); let n = 2;
      while (used.has(dir + name)) name = `${safe(p.title)} ${n++}`;
      used.add(dir + name);
      if (p.type === 'database') files[`${dir}${name}.csv`] = strToU8(toCSV(p.id));
      else files[`${dir}${name}.md`] = strToU8(`# ${p.title}\n\n${toMarkdown((await getContent(p.id)).json)}\n`);
      await walk(p.id, `${dir}${name}/`);
    }
  };
  await walk(null, '');
  download('masterplan-markdown.zip', zipSync(files), 'application/zip');
}

const toDataUrl = (blob) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
export async function exportBackup() {
  const pages = []; const files = {}; const blocks = {};
  const grab = async (json) => {
    for (const url of JSON.stringify(json).match(/\/f\/[\w-]+\/[\w-]+/g) || []) {
      if (files[url]) continue;
      const r = await fetch(url).catch(() => null);
      if (!r?.ok) throw new Error('Не все файлы доступны — подключись к сети и повтори бэкап');
      files[url] = await toDataUrl(await r.blob());
    }
  };
  for (const p of store.all()) {
    const content = p.type === 'database' ? null : await getRaw(p.id);
    for (const sid of sidsIn(content)) if (!blocks[sid]) { blocks[sid] = await synced(sid); await grab(blocks[sid]); }
    const comments = (await store.doc(`p:${p.id}`)).getArray('comments').toArray();
    pages.push({ ...p, content, comments });
    await grab([content, p.cover]);
  }
  download(`masterplan-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'masterplan', version: 1, pages, files, synced: blocks }), 'application/json');
}

async function restore(data, parent) {
  if (!['masterplan', 'whatthenote'].includes(data.app)) throw new Error('Это не бэкап masterplan');
  const ids = new Map(data.pages.map((p) => [p.id, uid()]));
  const urls = new Map();
  for (const [old, dataUrl] of Object.entries(data.files || {})) urls.set(old, await store.addFile(new File([await (await fetchData(dataUrl))], old.split('/').pop(), { type: dataUrl.slice(5, dataUrl.indexOf(';')) })));
  const remap = (x) => {
    let s = JSON.stringify(x);
    for (const [a, b] of urls) s = s.replaceAll(a, b);
    for (const [a, b] of ids) s = s.replaceAll(a, b);
    return JSON.parse(s);
  };
  const sids = new Map(Object.keys(data.synced || {}).map((s) => [s, uid()]));
  for (const [a, b] of sids) ids.set(a, b);
  for (const [old, json] of Object.entries(data.synced || {})) {
    const sid = sids.get(old);
    store.root.getMap('synced').set(sid, { created: Date.now() });
    const e = headless(await store.doc(`s:${sid}`));
    try { e.commands.setContent(remap(json), { emitUpdate: false }); } finally { e.destroy(); }
  }
  for (const raw of data.pages) {
    const { id, content, comments, ...meta } = remap(raw);
    meta.parent = data.pages.some((p) => ids.get(p.id) === meta.parent) ? meta.parent : parent;
    const m = new Y.Map(Object.entries(meta));
    store.pages.set(id, m);
    if (content) await setContent(id, content);
    if (comments?.length) (await store.doc(`p:${id}`)).getArray('comments').push(comments);
  }
  return data.pages.length;
}
// data: URL разбираем руками — CSP не даёт fetch() по data:
const fetchData = async (url) => new Blob([Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0))]);

const isDate = (v) => /^\d{4}-\d\d-\d\d|^[A-Z][a-z]+ \d{1,2}, \d{4}/.test(v) && !Number.isNaN(Date.parse(v));
const isoDate = (v) => { if (/^\d{4}-\d\d-\d\d(T\d\d:\d\d)?/.test(v)) return v.slice(0, v[10] === 'T' ? 16 : 10); const d = new Date(v); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function importCSV(title, text, parent) {
  const [head, ...rows] = parseCSV(text);
  if (!head) return null;
  const props = head.slice(1).map((name, n) => {
    const values = rows.map((r) => r[n + 1] || '').filter(Boolean);
    const unique = [...new Set(values)];
    const all = (f) => values.length && values.every(f);
    if (all((v) => !Number.isNaN(Number(v)))) return { id: uid(), name, type: 'number' };
    if (all(isDate)) return { id: uid(), name, type: 'date' };
    if (all((v) => /^(yes|no|да|нет|true|false)$/i.test(v))) return { id: uid(), name, type: 'check' };
    if (unique.length <= 12 && unique.length < values.length) return { id: uid(), name, type: 'select', options: unique.map((v, i) => option(v, i)) };
    return { id: uid(), name, type: 'text' };
  });
  const db = store.create({ title, parent, type: 'database', props, views: [{ id: uid(), name: 'Таблица', type: 'table' }] });
  const byTitle = new Map();
  rows.forEach((r, i) => {
    const values = {};
    props.forEach((p, n) => {
      const v = r[n + 1] || ''; if (!v) return;
      values[`p:${p.id}`] = p.type === 'number' ? Number(v) : p.type === 'date' ? { start: isoDate(v) } : p.type === 'check' ? /^(yes|да|true)$/i.test(v) : p.type === 'select' ? p.options.find((o) => o.name === v)?.id : v;
    });
    byTitle.set(safe(r[0]), store.create({ parent: db, title: r[0] || '', order: Date.now() + i, ...values }));
  });
  return { db, byTitle };
}

async function importPage(name, text, parent, format) {
  let title = name; let html = text;
  if (format === 'md' || format === 'txt') {
    const m = /^\s*# (.+)\r?\n/.exec(text);
    if (m) { title = m[1].trim(); text = text.slice(m[0].length); }
    html = mdToHtml(text);
  }
  // чужой HTML: выкидываем всё исполняемое ещё до разбора схемой редактора
  const dom = new DOMParser().parseFromString(html, 'text/html');
  dom.querySelectorAll('script,style,iframe,object,embed').forEach((x) => x.remove());
  if (format === 'html') { title = dom.title || title; }
  const id = store.create({ title, parent });
  await setContent(id, dom.body.innerHTML);
  return id;
}

// Экспорт Notion: "Название <32 hex>.md", подстраницы лежат в одноимённой папке, базы — csv.
const strip = (s) => s.replace(/ [0-9a-f]{32}(_all)?$/i, '');
async function importZip(bytes, parent) {
  let entries = unzipSync(bytes);
  for (const [name, data] of Object.entries(entries)) if (name.endsWith('.zip')) { delete entries[name]; Object.assign(entries, unzipSync(data)); }
  const nodes = new Map();
  for (const [path, data] of Object.entries(entries)) {
    const m = /^(.*?)\.(md|csv|html|txt)$/i.exec(path);
    if (!m || /(^|\/)(__MACOSX|\.)/.test(path)) continue;
    const key = m[1].replace(/_all$/, '');
    if (nodes.has(key) && !/_all\.csv$/i.test(path)) continue;
    nodes.set(key, { format: m[2].toLowerCase(), data, path });
  }
  const made = new Map(); const rowsByDir = new Map(); let count = 0;
  for (const [key, n] of [...nodes].sort((a, b) => a[0].split('/').length - b[0].split('/').length)) {
    const parts = key.split('/'); const name = strip(parts.pop()); const dir = parts.join('/');
    let up = parent;
    for (let i = parts.length; i > 0; i--) {
      const k = parts.slice(0, i).join('/');
      if (made.has(k)) { up = made.get(k); break; }
    }
    const row = rowsByDir.get(dir)?.get(safe(name));
    if (row && n.format === 'md') {
      await setContent(row, mdToHtml(strFromU8(n.data).replace(/^\s*# .+\n+/, '')));
      made.set(key, row);
    } else if (n.format === 'csv') {
      const res = importCSV(name, strFromU8(n.data), up);
      if (res) { made.set(key, res.db); rowsByDir.set(key, res.byTitle); }
    } else made.set(key, await importPage(name, strFromU8(n.data), up, n.format));
    count++;
  }
  return count;
}

export async function importFiles(files, parent = null) {
  let count = 0;
  for (const f of files) {
    const name = strip(f.name.replace(/\.[^.]+$/, ''));
    const ext = f.name.split('.').pop().toLowerCase();
    if (ext === 'zip') count += await importZip(new Uint8Array(await f.arrayBuffer()), parent);
    else if (ext === 'json') count += await restore(JSON.parse(await f.text()), parent);
    else if (ext === 'csv') { importCSV(name, await f.text(), parent); count++; }
    else if (['md', 'markdown', 'txt', 'html', 'htm'].includes(ext)) { await importPage(name, await f.text(), parent, ext === 'htm' ? 'html' : ext === 'markdown' ? 'md' : ext); count++; }
    else throw new Error(`Не умею импортировать .${ext}`);
  }
  return count;
}
