// Импорт zip из Notion («Markdown & CSV» или HTML): страницы, базы, картинки, вложения и ссылки между ними.
import { unzipSync, strFromU8 } from 'fflate';
import { store } from './store.js';
import { mdToHtml } from './richmd.js';
import { setContent, importCSV, parseCSV } from './io.js';

const MAX = 50 * 1024 * 1024;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', heic: 'image/heic', avif: 'image/avif', pdf: 'application/pdf', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg' };
const ID = / [0-9a-f]{32}(?=(_all)?$)/i;
const bare = (segment) => segment.replace(ID, '').replace(/_all$/i, '');
const extOf = (p) => /\.([^./]+)$/.exec(p)?.[1].toLowerCase() || '';
const dirOf = (p) => p.split('/').slice(0, -1).join('/');

function unpack(bytes, out = {}) {
  for (const [name, data] of Object.entries(unzipSync(bytes))) {
    if (name.endsWith('/') || /(^|\/)(__MACOSX|\.)/.test(name)) continue;
    // большие выгрузки Notion — это zip с zip'ами внутри
    if (/\.zip$/i.test(name) && /(part-\d+|export)/i.test(name)) unpack(data, out); else out[name] = data;
  }
  return out;
}

/** Путь из ссылки внутри документа → имя файла в архиве (или null для внешних ссылок). */
function resolve(href, from) {
  if (!href || /^([a-z][\w+.-]*:|#|\/)/i.test(href)) return null;
  let path = href.split('#')[0];
  try { path = decodeURIComponent(path); } catch { /* в имени голый % */ }
  const parts = from ? from.split('/') : [];
  for (const s of path.split('/')) { if (s === '..') parts.pop(); else if (s && s !== '.') parts.push(s); }
  return parts.join('/');
}

// <aside> — это выноски Notion
const asides = (md) => md.replace(/<aside>\s*([\s\S]*?)\s*<\/aside>/g, (_, body) => {
  const clean = body.replace(/<img[^>]*>\s*/g, '');
  const icon = /^(\p{Extended_Pictographic}️?)\s*/u.exec(clean);
  return `:::callout ${icon?.[1] || '💡'}\n${clean.slice(icon?.[0].length || 0)}\n:::`;
});

/** У строк баз Notion пишет свойства под заголовком — они уже есть в таблице. */
function dropProps(md, names) {
  const lines = md.replace(/^\s+/, '').split('\n');
  let i = 0;
  while (i < lines.length && names.some((n) => lines[i].startsWith(`${n}: `))) i++;
  return lines.slice(i).join('\n');
}

export async function importNotion(bytes, parent) {
  const entries = unpack(bytes);
  const names = Object.keys(entries);
  const notion = names.some((n) => ID.test(n.replace(/\.[^./]+$/, '')));
  const isDoc = (n) => {
    if (!/\.(md|csv|html|txt)$/i.test(n)) return false;
    if (notion && /(^|\/)index\.html$/i.test(n) && !dirOf(n)) return false; // оглавление выгрузки
    return !(notion && /\.txt$/i.test(n) && !ID.test(n.slice(0, -4))); // приложенный к странице .txt
  };

  // документы по «чистому» пути: у файлов есть 32-значный id, у папок его может не быть
  const docs = new Map();
  for (const path of names.filter(isDoc)) {
    let key = path.replace(/\.[^./]+$/, '').split('/').map(bare).join('/');
    const all = /_all\.csv$/i.test(path);
    const same = docs.get(key);
    if (same && same.format === 'csv' && extOf(path) === 'csv' && same.path.replace(/_all(?=\.csv$)/i, '') === path.replace(/_all(?=\.csv$)/i, '')) { if (all) docs.set(key, { key, path, format: 'csv' }); continue; }
    for (let n = 2; docs.has(key); n++) key = `${key.replace(/~\d+$/, '')}~${n}`;
    docs.set(key, { key, path, format: extOf(path) });
  }

  const warnings = [];
  const uploaded = new Map();
  const upload = async (path) => {
    if (uploaded.has(path)) return uploaded.get(path);
    const data = entries[path];
    const name = path.split('/').pop();
    let url = null;
    if (data.length > MAX) warnings.push(`«${name}» больше 50 МБ, пропущен`);
    else url = await store.addFile(new File([data], name, { type: MIME[extOf(name)] || 'application/octet-stream' }));
    uploaded.set(path, url);
    return url;
  };

  // проход 1: создаём все страницы и базы, чтобы ссылкам было куда вести
  const pageOf = new Map(); // путь в архиве → id страницы
  const idOfKey = new Map();
  const rowsOfDir = new Map(); // папка базы → строки по названию
  const bodies = [];
  const fileCells = [];
  let count = 0;
  for (const doc of [...docs.values()].sort((a, b) => a.key.split('/').length - b.key.split('/').length || (a.format === 'csv') - (b.format === 'csv'))) {
    const parts = doc.key.replace(/~\d+$/, '').split('/');
    const name = parts.pop(); const dir = parts.join('/');
    let up = parent;
    for (let i = parts.length; i > 0; i--) { const k = parts.slice(0, i).join('/'); if (idOfKey.has(k)) { up = idOfKey.get(k); break; } }
    let text = strFromU8(entries[doc.path]);
    let id;
    if (doc.format === 'csv') {
      // «Название (Папка/Страница%20id.md)» — так Notion выгружает связи
      text = text.replace(/ \([^()\n",]*\.md\)/g, '');
      const isFile = (v) => v.split(', ').every((x) => entries[resolve(x, dirOf(doc.path))]);
      const res = importCSV(name, text, up, isFile);
      if (!res) continue;
      id = res.db;
      rowsOfDir.set(doc.key, { rows: res.byTitle, props: parseCSV(text)[0].slice(1) });
      for (const cell of res.files) fileCells.push({ ...cell, from: dirOf(doc.path) });
    } else {
      let title = name; let body = text;
      if (doc.format !== 'html') {
        const m = /^\uFEFF?\s*# (.+?)\r?(\n|$)/.exec(text);
        if (m) { title = m[1].trim(); body = text.slice(m[0].length); }
      }
      const table = rowsOfDir.get(dir);
      const row = table?.rows.get(title)?.shift() || table?.rows.get(name)?.shift();
      if (row) { id = row; body = dropProps(body, table.props); } else id = store.create({ title, parent: up });
      bodies.push({ id, body, doc });
      pageOf.set(doc.path, id);
    }
    if (doc.format === 'csv') pageOf.set(doc.path, id);
    idOfKey.set(doc.key, id);
    count++;
  }

  // проход 2: содержимое, картинки, вложения, ссылки
  for (const { id, body, doc } of bodies) {
    const from = dirOf(doc.path);
    const html = doc.format === 'html' ? body : mdToHtml(asides(body));
    const dom = new DOMParser().parseFromString(html, 'text/html');
    dom.querySelectorAll('script,style,iframe,object,embed').forEach((x) => x.remove());
    if (doc.format === 'html') {
      dom.querySelector('header')?.remove();
      if (dom.title) store.update(id, { title: dom.title });
    }
    for (const img of dom.querySelectorAll('img[src]')) {
      const path = resolve(img.getAttribute('src'), from);
      if (path === null) continue;
      const url = entries[path] ? await upload(path) : null;
      if (url) img.setAttribute('src', url);
      else { if (!entries[path] && notion) warnings.push(`Нет картинки «${path.split('/').pop()}» в архиве`); img.replaceWith(dom.createTextNode(img.getAttribute('alt') || '')); }
    }
    for (const a of dom.querySelectorAll('a[href]')) {
      const path = resolve(a.getAttribute('href'), from);
      if (path === null || !entries[path]) continue;
      const alone = a.parentElement.tagName === 'P' && a.parentElement.textContent.trim() === a.textContent.trim() && a.parentElement.children.length === 1;
      const target = pageOf.get(path) || pageOf.get(path.replace(/(?=\.csv$)/i, '_all'));
      if (target) {
        const el = dom.createElement(alone ? 'div' : 'span');
        if (alone) { el.setAttribute('data-page', ''); el.setAttribute('data-id', target); }
        else { el.setAttribute('data-mention', ''); el.setAttribute('data-kind', 'page'); el.setAttribute('data-ref', target); el.setAttribute('data-label', a.textContent); }
        (alone ? a.parentElement : a).replaceWith(el);
        continue;
      }
      const url = await upload(path);
      if (!url) continue;
      const name = path.split('/').pop();
      if (alone) {
        const el = dom.createElement('div');
        const type = MIME[extOf(name)] || '';
        for (const [k, v] of Object.entries({ 'data-file': '', 'data-src': url, 'data-name': name, 'data-kind': type.split('/')[0] })) el.setAttribute(k, v);
        a.parentElement.replaceWith(el);
      } else a.setAttribute('href', url);
    }
    await setContent(id, dom.body.innerHTML);
  }

  for (const cell of fileCells) {
    const list = [];
    for (const x of cell.value.split(', ')) {
      const path = resolve(x, cell.from);
      const url = path && entries[path] ? await upload(path) : null;
      if (url) list.push({ url, name: path.split('/').pop() });
    }
    store.update(cell.row, { [`p:${cell.prop}`]: list });
  }
  return { count, warnings };
}
