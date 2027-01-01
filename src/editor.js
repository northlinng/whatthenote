import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import { TableMap } from '@tiptap/pm/tables';
import Highlight from '@tiptap/extension-highlight';
import { TextStyle, Color } from '@tiptap/extension-text-style';
import { Details, DetailsSummary, DetailsContent } from '@tiptap/extension-details';
import { Placeholder } from '@tiptap/extensions';
import { mdToHtml, MARKUP, DESIGN } from './richmd.js';
import { h, menu, ask, pickFile, toast, closePopovers, uid, form } from './ui.js';
import { store } from './store.js';
import { icon } from './icons.js';
import { aiStream, aiErrorText } from './ai.js';
import { BG, BlockAttrs, Callout, Column, Columns, FileBlock, PageLink, ImageBlock, Code, Mention, MathBlock, MathInline, Embed, Bookmark, Toc, PageCrumbs, ButtonBlock, SyncedBlock, askTex, embedUrl, fmtWhen, DbView } from './blocks.js';
import { suggest } from './suggest.js';
import { blockAt, cut, mountDrag } from './drag.js';
import { addReminder } from './reminders.js';
import { safeHtml } from './assistant.js';

const NESTED = [Callout, FileBlock, PageLink, Mention, MathBlock, MathInline, Embed, Bookmark, BlockAttrs];
const core = (doc) => [
  StarterKit.configure({ undoRedo: false, codeBlock: false, link: { openOnClick: false, defaultProtocol: 'https' } }),
  Collaboration.configure({ document: doc, field: 'content' }),
  Code, TaskList, TaskItem.configure({ nested: true }),
  TableKit.configure({ table: { resizable: true } }),
  ImageBlock.configure({ allowBase64: true }),
  Highlight.configure({ multicolor: true }), TextStyle, Color,
  Details.configure({ persist: true }), DetailsSummary, DetailsContent,
  ...NESTED,
];
export function baseExtensions(doc, pageId = null) {
  return [...core(doc), DbView, Columns, Column, Toc, PageCrumbs.configure({ pageId }), ButtonBlock.configure({ toHtml: (md) => mdToHtml(md) }), SyncedBlock.configure({ extensions: core })];
}

async function insertFiles(editor, files, pos) {
  for (const f of files) {
    try {
      const src = await store.addFile(f);
      const kind = f.type.split('/')[0];
      const node = kind === 'image' ? { type: 'image', attrs: { src, alt: f.name } } : { type: 'fileBlock', attrs: { src, name: f.name, kind } };
      editor.chain().focus().insertContentAt(pos ?? editor.state.selection.to, node).run();
    } catch (e) { toast(e.message); }
  }
}

export { mdToHtml };

async function runAI(editor, instruction) {
  const { from, to } = editor.state.selection;
  const selected = editor.state.doc.textBetween(from, to, '\n');
  const context = selected || editor.state.doc.textBetween(0, to, '\n').slice(-8000);
  const box = h('div.ai-float', {}, h('div.ai-out', {}, '✨ Думаю…'));
  document.body.append(box);
  const out = box.firstChild;
  let text = '';
  const abort = new AbortController();
  const close = () => { abort.abort(); box.remove(); };
  const actions = h('div.row', {}, h('button.btn', { onclick: close }, 'Отмена'));
  box.append(actions);
  try {
    text = await aiStream({
      system: `Ты помощник в редакторе приложения masterplan. Твой ответ вставят прямо в страницу, поэтому отвечай только готовым содержимым, без вступлений. При переводе и исправлении ошибок сохраняй исходное оформление и ничего не добавляй.\n\n${MARKUP}\n\n${DESIGN}`,
      messages: [{ role: 'user', content: `${instruction}\n\n---\n${context}` }],
      signal: abort.signal, onText: (t) => { out.textContent = t; },
    });
    const insert = (range) => { if (!editor.isDestroyed) editor.chain().focus().insertContentAt(range, safeHtml(text)).run(); box.remove(); };
    actions.prepend(
      h('button.btn.primary', { onclick: () => insert(to) }, 'Вставить ниже'),
      selected ? h('button.btn', { onclick: () => insert({ from, to }) }, 'Заменить') : null,
    );
  } catch (e) { if (e.name !== 'AbortError') out.textContent = aiErrorText(e); }
}
export function aiMenu(editor, anchor) {
  menu(anchor, [
    'Спросить ИИ',
    ['✍️', 'Продолжить текст', () => runAI(editor, 'Продолжи этот текст в том же стиле.')],
    ['📋', 'Сделать выжимку', () => runAI(editor, 'Сделай краткую выжимку.')],
    ['🩹', 'Исправить ошибки', () => runAI(editor, 'Исправь орфографию и пунктуацию, смысл не меняй.')],
    ['🌐', 'Перевести RU ⇄ EN', () => runAI(editor, 'Переведи: русский на английский, любой другой на русский.')],
    ['✅', 'Выписать задачи', () => runAI(editor, 'Выпиши задачи чек-листом Markdown (- [ ]).')],
    ['💬', 'Свой запрос…', async () => { const p = await ask('Что сделать?'); if (p) runAI(editor, p); }],
  ]);
}

function commands(pageId) {
  const c = (e) => e.chain().focus();
  const url = async (title) => { const u = await ask(title, '', 'https://…'); return u && /^https?:\/\//i.test(u) ? u : null; };
  return [
    ['¶', 'Текст', 'text paragraph', (e) => c(e).setParagraph().run()],
    ['H1', 'Заголовок 1', 'h1 heading', (e) => c(e).toggleHeading({ level: 1 }).run()],
    ['H2', 'Заголовок 2', 'h2 heading', (e) => c(e).toggleHeading({ level: 2 }).run()],
    ['H3', 'Заголовок 3', 'h3 heading', (e) => c(e).toggleHeading({ level: 3 }).run()],
    ['☑', 'Чек-лист', 'todo task', (e) => c(e).toggleTaskList().run()],
    ['•', 'Маркированный список', 'bullet list', (e) => c(e).toggleBulletList().run()],
    ['1.', 'Нумерованный список', 'numbered ordered', (e) => c(e).toggleOrderedList().run()],
    ['▸', 'Тоггл', 'toggle details', (e) => c(e).setDetails().run()],
    ...[1, 2, 3].map((level) => [`▸H${level}`, `Тоггл-заголовок ${level}`, `toggle heading h${level}`, (e) => c(e).setDetails().updateAttributes('detailsSummary', { level: String(level) }).run()]),
    ['❝', 'Цитата', 'quote', (e) => c(e).toggleBlockquote().run()],
    ['💡', 'Выноска', 'callout', (e) => c(e).wrapIn('callout').run()],
    ['</>', 'Код', 'code', (e) => c(e).toggleCodeBlock().run()],
    ['—', 'Разделитель', 'divider hr', (e) => c(e).setHorizontalRule().run()],
    ['▦', 'Таблица', 'table', (e) => c(e).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()],
    ['▥', '2 колонки', 'columns', (e) => c(e).insertContent({ type: 'columns', content: [1, 2].map(() => ({ type: 'column', content: [{ type: 'paragraph' }] })) }).run()],
    ['▥', '3 колонки', 'columns', (e) => c(e).insertContent({ type: 'columns', content: [1, 2, 3].map(() => ({ type: 'column', content: [{ type: 'paragraph' }] })) }).run()],
    ['🖼', 'Картинка', 'image photo', async (e) => insertFiles(e, await pickFile('image/*', true))],
    ['📎', 'Файл / видео / аудио', 'file video audio pdf', async (e) => insertFiles(e, await pickFile('', true))],
    ['🔗', 'Ссылка', 'link bookmark url', async (e) => { const u = await url('Адрес ссылки'); if (u) c(e).insertContent({ type: 'paragraph', content: [{ type: 'text', text: u, marks: [{ type: 'link', attrs: { href: u } }] }] }).run(); }],
    ['📄', 'Подстраница', 'page subpage', (e) => { const id = store.create({ parent: pageId }); c(e).insertContent({ type: 'pageLink', attrs: { id } }).run(); location.hash = `#/p/${id}`; }],
    ['↗', 'Ссылка на страницу', 'mention link page', (e, anchor) => menu(anchor, store.all().filter((p) => store.alive(p) && p.id !== pageId).slice(0, 60).map((p) => [p.icon || '📄', p.title || 'Без названия', () => c(e).insertContent({ type: 'pageLink', attrs: { id: p.id } }).run()]))],
    ['🗂', 'База данных', 'database table board', (e) => { const id = store.create({ parent: pageId, type: 'database' }); c(e).insertContent({ type: 'pageLink', attrs: { id } }).run(); location.hash = `#/p/${id}`; }],
    ['📅', 'Сегодняшняя дата', 'date today', (e) => c(e).insertContent([{ type: 'mention', attrs: { kind: 'date', ref: day(0) } }, { type: 'text', text: ' ' }]).run()],
    ['@', 'Упоминание или дата', 'mention date напоминание', (e) => c(e).insertContent('@').run()],
    ['∑', 'Формула блоком', 'math equation latex', async (e) => { const tex = await askTex(); if (tex) c(e).insertContent({ type: 'mathBlock', attrs: { tex } }).run(); }],
    ['√', 'Формула в строке', 'math inline latex', async (e) => { const tex = await askTex(); if (tex) c(e).insertContent({ type: 'mathInline', attrs: { tex } }).run(); }],
    ['🔖', 'Закладка с превью', 'bookmark link url', async (e) => { const u = await url('Адрес страницы'); if (u) c(e).insertContent({ type: 'bookmark', attrs: { url: u } }).run(); }],
    ['▶', 'Встроить (YouTube, Figma…)', 'embed video youtube vimeo figma spotify loom codepen maps', async (e) => { const u = await url('Ссылка на YouTube, Vimeo, Figma, Spotify, Loom, CodePen или карту'); if (!u) return; if (!embedUrl(u)) toast('Такое встроить не умею — сделал закладку'); c(e).insertContent({ type: embedUrl(u) ? 'embed' : 'bookmark', attrs: { url: u } }).run(); }],
    ['≡', 'Оглавление', 'toc contents', (e) => c(e).insertContent({ type: 'toc' }).run()],
    ['›', 'Крошки', 'breadcrumbs путь', (e) => c(e).insertContent({ type: 'crumbs' }).run()],
    ['⏺', 'Кнопка', 'button template', (e) => c(e).insertContent({ type: 'buttonBlock' }).run()],
    ['⟳', 'Синхронный блок', 'synced sync', (e) => { const sid = uid(); store.root.getMap('synced').set(sid, { created: Date.now() }); c(e).insertContent({ type: 'synced', attrs: { sid } }).run(); }],
    ['⟲', 'Вставить синхронный блок', 'synced copy', (e, anchor) => insertSynced(e, anchor)],
    ['🗂', 'Вид базы на странице', 'linked database view виджет', (e, anchor) => menu(anchor.isConnected ? anchor : e.view.dom, ['Какую базу показать', ...store.all().filter((p) => p.type === 'database' && store.alive(p)).map((p) => ['🗂', p.title || 'Без названия', () => c(e).insertContent({ type: 'dbView', attrs: { id: p.id } }).run()])])],
    ['✨', 'Спросить ИИ', 'ai ии', (e, anchor) => aiMenu(e, anchor)],
  ];
}
const match = (list, query) => list.filter(([, label, keys]) => `${label} ${keys}`.toLowerCase().includes(query.toLowerCase()));

const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const insertMention = (editor, attrs) => editor.chain().focus().insertContent([{ type: 'mention', attrs }, { type: 'text', text: ' ' }]).run();

const pageItems = (query, pageId) => {
  const q = query.toLowerCase();
  return store.all().filter((p) => store.alive(p) && p.id !== pageId && (p.title || 'без названия').toLowerCase().includes(q)).sort((a, b) => b.updated - a.updated).slice(0, 8)
    .map((p) => [p.icon || '📄', p.title || 'Без названия', (e) => insertMention(e, { kind: 'page', ref: p.id, label: p.title })]);
};
function mentionItems(query, pageId) {
  const q = query.toLowerCase();
  const date = (label, ref, remind) => [remind ? '⏰' : '📅', `${label} — ${fmtWhen(ref)}`, (e) => { insertMention(e, { kind: 'date', ref, remind: remind ? '1' : '' }); if (remind) addReminder(pageId, ref); }, label];
  const pick = (remind) => [remind ? '⏰' : '🗓', remind ? 'Напомнить в…' : 'Выбрать дату…', async (e) => {
    const r = await form(remind ? 'Когда напомнить' : 'Дата', [{ name: 'at', type: remind ? 'datetime-local' : 'date', value: remind ? `${day(1)}T09:00` : day(0) }]);
    if (!r?.at) return;
    insertMention(e, { kind: 'date', ref: r.at, remind: remind ? '1' : '' }); if (remind) addReminder(pageId, r.at);
  }, remind ? 'напомнить remind' : 'дата date'];
  const dates = [date('Сегодня', day(0)), date('Завтра', day(1)), date('Напомнить завтра', `${day(1)}T09:00`, true), pick(false), pick(true)].filter((d) => `${d[1]} ${d[3]}`.toLowerCase().includes(q));
  const people = (window.wtnMembers || []).filter((m) => m.name.toLowerCase().includes(q)).map((m) => ['👤', m.name, (e) => insertMention(e, { kind: 'user', ref: m.id, label: m.name })]);
  return [...people, ...pageItems(query, pageId), ...dates];
}
const linkItems = (query, pageId) => [...pageItems(query, pageId), ...(query.trim() ? [['＋', `Создать «${query.trim()}»`, (e) => { const id = store.create({ title: query.trim(), parent: pageId }); insertMention(e, { kind: 'page', ref: id, label: query.trim() }); }]] : [])];

function insertSynced(editor, anchor) {
  const ids = [...store.root.getMap('synced').keys()].reverse().slice(0, 20);
  if (!ids.length) return toast('Синхронных блоков пока нет');
  Promise.all(ids.map(async (sid) => [sid, (await store.doc(`s:${sid}`)).getXmlFragment('content').toString().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()])).then((list) => {
    menu(anchor.isConnected ? anchor : editor.view.dom, ['Какой вставить', ...list.map(([sid, text]) => ['⟳', text.slice(0, 40) || 'Пустой блок', () => editor.chain().focus().insertContent({ type: 'synced', attrs: { sid } }).run()])]);
  });
}

// ---- операции над блоком ----
function moveBlock(editor, dir, pos) {
  const b = blockAt(editor, pos); if (!b) return;
  const $from = editor.state.doc.resolve(b.from);
  const index = $from.index();
  if (index + dir < 0 || index + dir >= $from.parent.childCount) return;
  const other = $from.parent.child(index + dir);
  const target = dir < 0 ? b.from - other.nodeSize : b.from + other.nodeSize;
  editor.view.dispatch(editor.state.tr.delete(b.from, b.to).insert(target, b.node).scrollIntoView());
  editor.commands.focus(target + 1);
}
const deleteBlock = (editor, from) => { const tr = editor.state.tr; cut(tr, from); editor.view.dispatch(tr); editor.commands.focus(); };
const patch = (editor, from, attrs) => { const n = editor.state.doc.nodeAt(from); if (n) editor.view.dispatch(editor.state.tr.setNodeMarkup(from, null, { ...n.attrs, ...attrs })); };
async function copyLink(editor, pageId, from) {
  const n = editor.state.doc.nodeAt(from);
  if (!('bid' in n.attrs)) return toast('На этот блок ссылку не дать');
  const bid = n.attrs.bid || uid();
  if (!n.attrs.bid) patch(editor, from, { bid });
  const link = `${location.origin}/#/p/${pageId}/${bid}`;
  try { await navigator.clipboard.writeText(link); toast('Ссылка на блок скопирована'); } catch { ask('Ссылка на блок', link); }
}

function tableMenu(editor, anchor, pos, axis) {
  editor.commands.setTextSelection(pos);
  const t = () => editor.chain().focus();
  const row = [['＋', 'Строка сверху', () => t().addRowBefore().run()], ['＋', 'Строка снизу', () => t().addRowAfter().run()], ['🗑', 'Удалить строку', () => t().deleteRow().run()]];
  const col = [['＋', 'Столбец слева', () => t().addColumnBefore().run()], ['＋', 'Столбец справа', () => t().addColumnAfter().run()], ['🗑', 'Удалить столбец', () => t().deleteColumn().run()]];
  const tint = (whole) => () => menu(anchor, [whole ? (axis === 'row' ? 'Цвет строки' : 'Цвет столбца') : 'Цвет ячейки', ...BG.map(([v, l]) => [h(`span.swatch.sw-${v || 'none'}`), l, () => paintCells(editor, pos, whole ? axis : null, v)])]);
  menu(anchor, [...(axis === 'row' ? row : col), '-', ['🎨', axis === 'row' ? 'Цвет строки' : 'Цвет столбца', tint(true)], ['🎨', 'Цвет ячейки', tint(false)], '-', ['▤', 'Шапка сверху вкл/выкл', () => t().toggleHeaderRow().run()], ['▥', 'Шапка слева вкл/выкл', () => t().toggleHeaderColumn().run()]]);
}
/** axis: 'row' | 'col' | null (одна ячейка) */
function paintCells(editor, pos, axis, bg) {
  const $pos = editor.state.doc.resolve(pos);
  let d = $pos.depth;
  while (d > 0 && !['tableCell', 'tableHeader'].includes($pos.node(d).type.name)) d--;
  if (!d) return;
  const table = $pos.node(d - 2); const start = $pos.start(d - 2); const cell = $pos.before(d) - start;
  const map = TableMap.get(table); const at = map.findCell(cell);
  const cells = !axis ? [cell] : [...new Set(map.cellsInRect(axis === 'row' ? { left: 0, right: map.width, top: at.top, bottom: at.bottom } : { left: at.left, right: at.right, top: 0, bottom: map.height }))];
  const tr = editor.state.tr;
  for (const c of cells) tr.setNodeMarkup(start + c, null, { ...table.nodeAt(c).attrs, bg });
  editor.view.dispatch(tr);
}

function blockMenu(editor, anchor, from, pageId, extra = []) {
  const b = from !== undefined && from !== null ? blockAt(editor, from) : blockAt(editor); if (!b) return;
  const inside = () => Math.min(b.from + 1, editor.state.doc.content.size);
  const turn = (fn) => () => { editor.chain().focus(inside()).clearNodes().run(); fn(); };
  const type = b.node.type.name;
  menu(anchor, [
    ...extra,
    ['↑', 'Выше', () => moveBlock(editor, -1, inside())], ['↓', 'Ниже', () => moveBlock(editor, 1, inside())],
    ['⧉', 'Дублировать', () => { const json = b.node.toJSON(); if (json.attrs?.bid) json.attrs.bid = ''; editor.chain().insertContentAt(b.to, json).run(); }],
    ['🔗', 'Ссылка на блок', () => copyLink(editor, pageId, b.from)],
    'bg' in b.node.attrs ? ['🎨', 'Цвет блока', () => menu(anchor, ['Фон блока', ...BG.map(([v, l]) => [h(`span.swatch.sw-${v || 'none'}`), l, () => patch(editor, b.from, { bg: v })]), 'Текст блока', ...BG.map(([v, l]) => [h(`span.tsw.tc-${v || 'none'}`, {}, 'A'), v ? l : 'Обычный', () => patch(editor, b.from, { tc: v })])])] : null,
    type === 'columns' && b.node.childCount < 4 ? ['＋', 'Добавить колонку', () => editor.chain().insertContentAt(b.to - 1, { type: 'column', content: [{ type: 'paragraph' }] }).run()] : null,
    type === 'columns' ? ['⊟', 'Убрать колонки', () => { const inner = []; b.node.forEach((c) => c.forEach((x) => inner.push(x))); editor.view.dispatch(editor.state.tr.replaceWith(b.from, b.to, inner)); }] : null,
    type === 'synced' ? ['⟳', 'Отвязать (сделать обычным)', async () => { const doc = await store.doc(`s:${b.node.attrs.sid}`); const tmp = headless(doc); const content = tmp.getJSON().content; tmp.destroy(); editor.chain().insertContentAt({ from: b.from, to: b.to }, content).run(); }] : null,
    ['🗑', 'Удалить', () => deleteBlock(editor, b.from)], '-', 'Превратить в',
    ['¶', 'Текст', turn(() => {})], ['H1', 'Заголовок 1', turn(() => editor.commands.setHeading({ level: 1 }))], ['H2', 'Заголовок 2', turn(() => editor.commands.setHeading({ level: 2 }))], ['H3', 'Заголовок 3', turn(() => editor.commands.setHeading({ level: 3 }))],
    ['☑', 'Чек-лист', turn(() => editor.commands.toggleTaskList())], ['•', 'Список', turn(() => editor.commands.toggleBulletList())], ['💡', 'Выноска', turn(() => editor.commands.wrapIn('callout'))],
  ]);
}

const COLORS = [['#787774', 'Серый'], ['#d44c47', 'Красный'], ['#cb912f', 'Жёлтый'], ['#448361', 'Зелёный'], ['#337ea9', 'Синий'], ['#9065b0', 'Фиолетовый']];
const MARKERS = [['#ffe2dd', 'Розовый фон'], ['#fdecc8', 'Жёлтый фон'], ['#dbeddb', 'Зелёный фон'], ['#d3e5ef', 'Голубой фон'], ['#e8deee', 'Сиреневый фон']];

export function mountEditor(host, pageId, doc, readOnly) {
  const anchor = h('span.slash-anchor');
  const list = commands(pageId);
  const wrap = h('div.editor-wrap');
  const handle = h('div.handle', { title: 'Тащи или жми' }, '⋮⋮');
  const bubble = h('div.bubble.hidden');
  const toolbar = h('div.mobile-bar.hidden');
  wrap.append(anchor, handle);
  const slash = suggest('slash', '/', (q) => match(list, q), (e, it) => it[3](e, anchor));
  const at = suggest('at', '@', (q) => mentionItems(q, pageId), (e, it) => it[2](e));
  const brackets = suggest('brackets', '[[', (q) => linkItems(q, pageId), (e, it) => it[2](e), { allowSpaces: true });
  host.append(wrap);
  document.body.append(bubble, toolbar);

  const editor = new Editor({
    element: wrap, editable: !readOnly,
    extensions: [...baseExtensions(doc, pageId), Placeholder.configure({ placeholder: ({ node }) => (node.type.name === 'heading' ? 'Заголовок' : node.type.name === 'detailsSummary' ? 'Тоггл' : 'Пиши или жми «/»') }), slash, at, brackets],
    editorProps: {
      handlePaste: (_, e) => { const f = [...(e.clipboardData?.files || [])]; if (!f.length) return false; insertFiles(editor, f); return true; },
      handleDrop: (view, e, _, moved) => { const f = [...(e.dataTransfer?.files || [])]; if (moved || !f.length) return false; e.preventDefault(); insertFiles(editor, f, view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos); return true; },
      handleClick: (_, __, e) => { const a = e.target.closest('a'); if (a && (e.metaKey || e.ctrlKey || readOnly)) {
        // в режиме чтения ссылки внутри приложения открываются тут же, а не новой вкладкой
        const own = a.getAttribute('href')?.replace(location.origin, '').replace(/^\//, '');
        if (own?.startsWith('#/') && !e.metaKey && !e.ctrlKey) location.hash = own; else window.open(a.href, '_blank', 'noopener');
        return true;
      } return false; },
    },
    onUpdate: ({ transaction }) => { if (!transaction.getMeta('y-sync$') && Date.now() - (store.page(pageId)?.updated || 0) > 30000) store.update(pageId, { updated: Date.now() }); },
    onSelectionUpdate: () => paintBubble(),
    onFocus: () => toolbar.classList.remove('hidden'),
    onBlur: () => setTimeout(() => { if (!editor.isFocused) toolbar.classList.add('hidden'); }, 200),
  });

  const btn = (label, fn, title) => h('button', { title, onpointerdown: (e) => e.preventDefault(), onclick: (e) => fn(e.currentTarget) }, label);
  const marks = () => [
    btn(h('b', {}, 'B'), () => editor.chain().focus().toggleBold().run()), btn(h('i', {}, 'I'), () => editor.chain().focus().toggleItalic().run()),
    btn(h('u', {}, 'U'), () => editor.chain().focus().toggleUnderline().run()), btn(h('s', {}, 'S'), () => editor.chain().focus().toggleStrike().run()),
    btn('<>', () => editor.chain().focus().toggleCode().run()),
    btn('🔗', async () => { const u = await ask('Ссылка (пусто — убрать)', editor.getAttributes('link').href || ''); if (u && /^(https?:\/\/|mailto:|#)/i.test(u)) editor.chain().focus().setLink({ href: u }).run(); else editor.chain().focus().unsetLink().run(); }),
    btn('A', (a) => menu(a, ['Цвет текста', ...COLORS.map(([x, label]) => [h('span', { style: `color:${x}` }, 'A'), label, () => editor.chain().focus().setColor(x).run()]), ['A', 'Обычный', () => editor.chain().focus().unsetColor().run()], 'Фон', ...MARKERS.map(([x, label]) => [h('span.swatch', { style: `background:${x}` }), label, () => editor.chain().focus().setHighlight({ color: x }).run()]), ['∅', 'Без фона', () => editor.chain().focus().unsetHighlight().run()]]), 'Цвет'),
  ];
  bubble.append(...marks(), btn('✨ ИИ', (a) => aiMenu(editor, a)));
  toolbar.append(
    btn(icon('plus'), (a) => menu(a, list.map(([i, l, , fn]) => [i, l, () => fn(editor, anchor)])), 'Блок'),
    btn(icon('ai'), (a) => aiMenu(editor, a), 'ИИ'), btn(icon('check'), () => editor.chain().focus().toggleTaskList().run()),
    btn(icon('indent'), () => editor.chain().focus().sinkListItem(editor.isActive('taskItem') ? 'taskItem' : 'listItem').run()),
    btn(icon('outdent'), () => editor.chain().focus().liftListItem(editor.isActive('taskItem') ? 'taskItem' : 'listItem').run()),
    ...marks(), btn(icon('dots'), (a) => blockMenu(editor, a, null, pageId)), btn(icon('undo'), () => editor.commands.undo()), btn(icon('redo'), () => editor.commands.redo()),
    btn(icon('down'), () => editor.commands.blur()),
  );
  function paintBubble() {
    const { from, to, node } = editor.state.selection;
    if (from === to || node || !editor.isEditable || matchMedia('(pointer: coarse)').matches) return bubble.classList.add('hidden');
    const r = editor.view.coordsAtPos(from);
    bubble.classList.remove('hidden');
    bubble.style.left = `${Math.max(8, Math.min(r.left, innerWidth - bubble.offsetWidth - 8))}px`;
    bubble.style.top = `${Math.max(8, r.top - bubble.offsetHeight - 6)}px`;
  }
  // клавиатура iOS перекрывает низ — двигаем панель за visualViewport
  const vv = window.visualViewport;
  const place = () => { toolbar.style.bottom = `${vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0}px`; };
  vv?.addEventListener('resize', place); vv?.addEventListener('scroll', place);

  const undrag = readOnly ? () => {} : mountDrag(editor, wrap, handle, (el, pos, axis) => (axis ? tableMenu(editor, el, pos, axis) : blockMenu(editor, el, pos, pageId)));
  wrap.addEventListener('click', (e) => { if (e.target === wrap) editor.commands.focus('end'); });
  // правый клик: своё меню с буфером обмена и операциями над блоком (Shift — родное браузерное)
  wrap.addEventListener('contextmenu', (e) => {
    if (e.shiftKey || readOnly || e.pointerType === 'touch' || matchMedia('(pointer: coarse)').matches || e.target.closest('input, textarea, select, .synced .ProseMirror')) return;
    const found = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
    if (!found) return;
    e.preventDefault(); e.stopPropagation();
    const { from, to } = editor.state.selection;
    if (from === to || found.pos < from || found.pos > to) editor.commands.setTextSelection(found.pos);
    const x = e.clientX; const y = e.clientY;
    const point = { getBoundingClientRect: () => ({ left: x, right: x, top: y, bottom: y }) };
    const selected = !editor.state.selection.empty;
    const clip = (cmd) => () => { editor.view.focus(); document.execCommand(cmd); };
    blockMenu(editor, point, found.inside >= 0 ? found.inside : found.pos, pageId, [
      selected ? ['cut', 'Вырезать', clip('cut')] : null,
      selected ? ['copy', 'Копировать', clip('copy')] : null,
      ['paste', 'Вставить', async () => { try { const t = await navigator.clipboard.readText(); editor.view.focus(); editor.view.pasteText(t); } catch { toast('Браузер не дал буфер — жми Ctrl/⌘+V'); } }],
      selected ? ['ai', 'Спросить ИИ', () => aiMenu(editor, point)] : null,
      '-',
    ]);
  });

  return {
    editor,
    destroy() { undrag(); closePopovers(); vv?.removeEventListener('resize', place); vv?.removeEventListener('scroll', place); editor.destroy(); bubble.remove(); toolbar.remove(); document.querySelectorAll('.slash').forEach((x) => x.remove()); },
  };
}

/** Редактор без экрана — чтобы читать и писать контент при импорте/экспорте/поиске. */
export function headless(doc) {
  return new Editor({ element: document.createElement('div'), extensions: baseExtensions(doc), injectCSS: false });
}
