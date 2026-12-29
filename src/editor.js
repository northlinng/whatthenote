import { Editor, Node, Extension, mergeAttributes } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import Highlight from '@tiptap/extension-highlight';
import { TextStyle, Color } from '@tiptap/extension-text-style';
import { Details, DetailsSummary, DetailsContent } from '@tiptap/extension-details';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { Placeholder } from '@tiptap/extensions';
import Suggestion from '@tiptap/suggestion';
import { NodeSelection } from '@tiptap/pm/state';
import { common, createLowlight } from 'lowlight';
import { marked } from 'marked';
import { h, menu, ask, pickFile, toast, closePopovers } from './ui.js';
import { store } from './store.js';
import { icon } from './icons.js';
import { aiStream, aiErrorText } from './ai.js';

const lowlight = createLowlight(common);

const Callout = Node.create({
  name: 'callout', group: 'block', content: 'block+', defining: true,
  addAttributes: () => ({ icon: { default: '💡', parseHTML: (el) => el.getAttribute('data-icon'), renderHTML: (a) => ({ 'data-icon': a.icon }) } }),
  parseHTML: () => [{ tag: 'div[data-callout]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-callout': '' }), 0],
});
const Column = Node.create({
  name: 'column', content: 'block+', isolating: true,
  parseHTML: () => [{ tag: 'div[data-column]' }],
  renderHTML: () => ['div', { 'data-column': '' }, 0],
});
const Columns = Node.create({
  name: 'columns', group: 'block', content: 'column{2,4}', defining: true,
  parseHTML: () => [{ tag: 'div[data-columns]' }],
  renderHTML: () => ['div', { 'data-columns': '' }, 0],
});
const attr = (name) => ({ default: '', parseHTML: (el) => el.getAttribute(`data-${name}`), renderHTML: (a) => ({ [`data-${name}`]: a[name] }) });
const FileBlock = Node.create({
  name: 'fileBlock', group: 'block', atom: true,
  addAttributes: () => ({ src: attr('src'), name: attr('name'), kind: attr('kind') }),
  parseHTML: () => [{ tag: 'div[data-file]' }],
  renderHTML: ({ HTMLAttributes: a }) => {
    const src = a['data-src']; const kind = a['data-kind'];
    const body = kind === 'video' ? ['video', { src, controls: '', playsinline: '' }]
      : kind === 'audio' ? ['audio', { src, controls: '' }]
      : ['a', { href: src, target: '_blank', rel: 'noopener' }, `📎 ${a['data-name']}`];
    return ['div', { ...a, 'data-file': '' }, body];
  },
});
const PageLink = Node.create({
  name: 'pageLink', group: 'block', atom: true,
  addAttributes: () => ({ id: attr('id') }),
  parseHTML: () => [{ tag: 'div[data-page]' }],
  renderHTML: ({ HTMLAttributes: a }) => ['div', { ...a, 'data-page': '' }, ['a', { href: `#/p/${a['data-id']}` }, `📄 ${store.page?.(a['data-id'])?.title || 'Страница'}`]],
  addNodeView: () => ({ node }) => {
    const dom = h('a.page-link', { href: `#/p/${node.attrs.id}`, contentEditable: 'false' });
    const paint = () => { const p = store.page(node.attrs.id); dom.textContent = p ? `${p.icon || (p.type === 'database' ? '🗂' : '📄')} ${p.title || 'Без названия'}${p.trashed ? ' (в корзине)' : ''}` : '📄 Удалённая страница'; };
    paint();
    const off = store.on(paint);
    return { dom, destroy: off };
  },
});

export function baseExtensions(doc) {
  return [
    StarterKit.configure({ undoRedo: false, codeBlock: false, link: { openOnClick: false, defaultProtocol: 'https' } }),
    Collaboration.configure({ document: doc, field: 'content' }),
    CodeBlockLowlight.configure({ lowlight }),
    TaskList, TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: true } }),
    Image.configure({ allowBase64: true }),
    Highlight.configure({ multicolor: true }), TextStyle, Color,
    Details.configure({ persist: true }), DetailsSummary, DetailsContent,
    Callout, Columns, Column, FileBlock, PageLink,
  ];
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

export const mdToHtml = (md) => marked.parse(md, { gfm: true })
  // GFM-чекбоксы → taskList
  .replace(/<ul>\s*(?=<li><input[^>]*type="checkbox")/g, '<ul data-type="taskList">')
  .replace(/<li><input([^>]*)type="checkbox"[^>]*>\s*([\s\S]*?)<\/li>/g, (_, a, text) => `<li data-type="taskItem" data-checked="${a.includes('checked')}"><p>${text}</p></li>`);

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
      system: 'Ты помощник в редакторе заметок. Отвечай только готовым текстом в Markdown, без вступлений.',
      messages: [{ role: 'user', content: `${instruction}\n\n---\n${context}` }],
      signal: abort.signal, onText: (t) => { out.textContent = t; },
    });
    const insert = (range) => { if (!editor.isDestroyed) editor.chain().focus().insertContentAt(range, mdToHtml(text)).run(); box.remove(); };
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
    ['📅', 'Сегодняшняя дата', 'date today', (e) => c(e).insertContent(new Date().toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' }) + ' ').run()],
    ['✨', 'Спросить ИИ', 'ai ии', (e, anchor) => aiMenu(e, anchor)],
  ];
}
const match = (list, query) => list.filter(([, label, keys]) => `${label} ${keys}`.toLowerCase().includes(query.toLowerCase()));

const slash = (list, anchorRef) => Extension.create({
  name: 'slash',
  addProseMirrorPlugins() {
    return [Suggestion({
      editor: this.editor, char: '/',
      command: ({ editor, range, props }) => { editor.chain().focus().deleteRange(range).run(); props[3](editor, anchorRef); },
      items: ({ query }) => match(list, query),
      render: () => {
        let el; let index = 0; let props;
        const paint = () => {
          el.replaceChildren(...props.items.map((it, i) => h(`button.menu-item${i === index ? '.on' : ''}`, { onmousedown: (e) => { e.preventDefault(); props.command(it); } }, h('span.mi', {}, it[0]), it[1])));
          el.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
          const r = props.clientRect?.();
          if (!r) return;
          const vh = window.visualViewport?.height || innerHeight;
          el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8))}px`;
          el.style.top = `${r.bottom + el.offsetHeight > vh - 8 ? Math.max(8, r.top - el.offsetHeight - 6) : r.bottom + 6}px`;
        };
        return {
          onStart: (p) => { props = p; index = 0; el = h('div.popover.slash'); document.body.append(el); paint(); },
          onUpdate: (p) => { props = p; index = 0; paint(); },
          onKeyDown: ({ event }) => {
            if (event.key === 'Escape') { el.remove(); return true; }
            const n = props.items.length;
            if (!n) return false;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { index = (index + (event.key === 'ArrowDown' ? 1 : n - 1)) % n; paint(); return true; }
            if (event.key === 'Enter') { props.command(props.items[index]); return true; }
            return false;
          },
          onExit: () => el?.remove(),
        };
      },
    })];
  },
});

// ---- операции над верхним блоком ----
function blockAt(editor, pos) {
  const $p = editor.state.doc.resolve(pos ?? editor.state.selection.from);
  const from = $p.depth ? $p.before(1) : $p.pos;
  const node = editor.state.doc.nodeAt(from);
  return node && { from, to: from + node.nodeSize, node };
}
function moveBlock(editor, dir, pos) {
  const b = blockAt(editor, pos); if (!b) return;
  const { doc } = editor.state;
  const index = doc.resolve(b.from).index(0);
  if (index + dir < 0 || index + dir >= doc.childCount) return;
  const other = doc.child(index + dir);
  const target = dir < 0 ? b.from - other.nodeSize : b.from + other.nodeSize;
  editor.view.dispatch(editor.state.tr.delete(b.from, b.to).insert(target, b.node).scrollIntoView());
  editor.commands.focus(target + 1);
}
const deleteBlock = (editor, pos) => { const b = blockAt(editor, pos); if (b) editor.chain().focus().deleteRange(b).run(); };
function blockMenu(editor, anchor, pos) {
  const b = blockAt(editor, pos); if (!b) return;
  const turn = (fn) => () => { editor.chain().focus(b.from + 1).clearNodes().run(); fn(); };
  menu(anchor, [
    ['↑', 'Выше', () => moveBlock(editor, -1, b.from + 1)], ['↓', 'Ниже', () => moveBlock(editor, 1, b.from + 1)],
    ['⧉', 'Дублировать', () => editor.chain().insertContentAt(b.to, b.node.toJSON()).run()],
    ['🗑', 'Удалить', () => deleteBlock(editor, b.from + 1)], '-', 'Превратить в',
    ['¶', 'Текст', turn(() => {})], ['H1', 'Заголовок 1', turn(() => editor.commands.setHeading({ level: 1 }))], ['H2', 'Заголовок 2', turn(() => editor.commands.setHeading({ level: 2 }))],
    ['☑', 'Чек-лист', turn(() => editor.commands.toggleTaskList())], ['•', 'Список', turn(() => editor.commands.toggleBulletList())], ['💡', 'Выноска', turn(() => editor.commands.wrapIn('callout'))],
    b.node.type.name === 'table' ? '-' : null,
    ...(b.node.type.name === 'table' ? [['➕', 'Строка', () => editor.chain().focus(b.from + 4).addRowAfter().run()], ['➕', 'Колонка', () => editor.chain().focus(b.from + 4).addColumnAfter().run()], ['➖', 'Удалить строку', () => editor.chain().focus().deleteRow().run()], ['➖', 'Удалить колонку', () => editor.chain().focus().deleteColumn().run()]] : []),
  ]);
}

const COLORS = [['#787774', 'Серый'], ['#d44c47', 'Красный'], ['#cb912f', 'Жёлтый'], ['#448361', 'Зелёный'], ['#337ea9', 'Синий'], ['#9065b0', 'Фиолетовый']];
const MARKERS = [['#ffe2dd', 'Розовый фон'], ['#fdecc8', 'Жёлтый фон'], ['#dbeddb', 'Зелёный фон'], ['#d3e5ef', 'Голубой фон'], ['#e8deee', 'Сиреневый фон']];

export function mountEditor(host, pageId, doc, readOnly) {
  const anchor = h('span.slash-anchor');
  const list = commands(pageId);
  const wrap = h('div.editor-wrap');
  const handle = h('div.handle', { draggable: true, title: 'Тащи или жми' }, '⋮⋮');
  const bubble = h('div.bubble.hidden');
  const toolbar = h('div.mobile-bar.hidden');
  wrap.append(anchor, handle);
  host.append(wrap);
  document.body.append(bubble, toolbar);

  const editor = new Editor({
    element: wrap, editable: !readOnly,
    extensions: [...baseExtensions(doc), Placeholder.configure({ placeholder: ({ node }) => (node.type.name === 'heading' ? 'Заголовок' : node.type.name === 'detailsSummary' ? 'Тоггл' : 'Пиши или жми «/»') }), slash(list, anchor)],
    editorProps: {
      handlePaste: (_, e) => { const f = [...(e.clipboardData?.files || [])]; if (!f.length) return false; insertFiles(editor, f); return true; },
      handleDrop: (view, e, _, moved) => { const f = [...(e.dataTransfer?.files || [])]; if (moved || !f.length) return false; e.preventDefault(); insertFiles(editor, f, view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos); return true; },
      handleClick: (_, __, e) => { const a = e.target.closest('a'); if (a && (e.metaKey || e.ctrlKey || readOnly)) { window.open(a.href, '_blank', 'noopener'); return true; } return false; },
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
    ...marks(), btn(icon('dots'), (a) => blockMenu(editor, a)), btn(icon('undo'), () => editor.commands.undo()), btn(icon('redo'), () => editor.commands.redo()),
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

  let hover = null;
  wrap.addEventListener('mousemove', (e) => {
    if (readOnly || e.target === handle) return;
    const rect = editor.view.dom.getBoundingClientRect();
    const hit = editor.view.posAtCoords({ left: Math.max(e.clientX, rect.left + 60), top: e.clientY });
    if (!hit) return;
    const b = blockAt(editor, hit.inside >= 0 ? hit.inside : hit.pos);
    const dom = b && editor.view.nodeDOM(b.from);
    if (!dom?.getBoundingClientRect) return;
    hover = b.from;
    handle.style.display = 'block';
    handle.style.top = `${dom.getBoundingClientRect().top - wrap.getBoundingClientRect().top}px`;
  });
  handle.onclick = () => blockMenu(editor, handle, hover + 1);
  handle.ondragstart = (e) => {
    const sel = NodeSelection.create(editor.state.doc, hover);
    editor.view.dispatch(editor.state.tr.setSelection(sel));
    const slice = sel.content();
    const { dom } = editor.view.serializeForClipboard(slice);
    e.dataTransfer.setData('text/html', dom.innerHTML);
    e.dataTransfer.effectAllowed = 'move';
    editor.view.dragging = { slice, move: true };
  };
  wrap.addEventListener('click', (e) => { if (e.target === wrap) editor.commands.focus('end'); });

  return {
    editor,
    destroy() { closePopovers(); vv?.removeEventListener('resize', place); vv?.removeEventListener('scroll', place); editor.destroy(); bubble.remove(); toolbar.remove(); document.querySelectorAll('.slash').forEach((x) => x.remove()); },
  };
}

/** Редактор без экрана — чтобы читать и писать контент при импорте/экспорте/поиске. */
export function headless(doc) {
  return new Editor({ element: document.createElement('div'), extensions: baseExtensions(doc), injectCSS: false });
}
