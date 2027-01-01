// Все блоки редактора сверх StarterKit.
import { renderDatabase } from './database.js';
import { Editor, Node, Extension, InputRule, mergeAttributes } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import Collaboration from '@tiptap/extension-collaboration';
import { common, createLowlight } from 'lowlight';
import katex from 'katex';
import { h, menu, ask, form, toast, emojiPicker } from './ui.js';
import { store, api } from './store.js';
import { icon } from './icons.js';

export const lowlight = createLowlight(common);

const data = (name, def = '') => ({ default: def, parseHTML: (el) => el.getAttribute(`data-${name}`) ?? def, renderHTML: (a) => (a[name] === def || a[name] === null ? {} : { [`data-${name}`]: a[name] }) });
const isLive = (editor) => editor.options.element?.isConnected && editor.isEditable;
// записать атрибуты узла из его же node view
const setAttrs = (editor, getPos, attrs) => {
  const pos = getPos(); const node = editor.state.doc.nodeAt(pos);
  if (node) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, null, { ...node.attrs, ...attrs }));
};
const quiet = (dom, contentDOM) => ({ ignoreMutation: (m) => !contentDOM || !contentDOM.contains(m.target), stopEvent: (e) => !!e.target.closest?.('[data-ui]') });
const tool = (label, fn, title) => h('button', { type: 'button', title, onmousedown: (e) => e.preventDefault(), onclick: (e) => { e.preventDefault(); fn(e.currentTarget); } }, label);

export const BG = [['', 'Без фона'], ['gray', 'Серый'], ['brown', 'Коричневый'], ['orange', 'Оранжевый'], ['yellow', 'Жёлтый'], ['green', 'Зелёный'], ['blue', 'Синий'], ['purple', 'Фиолетовый'], ['pink', 'Розовый'], ['red', 'Красный']];

/** Цвет блока, ссылка на блок, уровень тоггл-заголовка. */
export const BlockAttrs = Extension.create({
  name: 'blockAttrs',
  addGlobalAttributes: () => [
    { types: ['paragraph', 'heading', 'blockquote', 'callout', 'bulletList', 'orderedList', 'taskList', 'details', 'codeBlock', 'table', 'tableCell', 'tableHeader', 'columns'], attributes: { tc: data('tc'), bg: data('bg'), bid: data('bid') } },
    { types: ['detailsSummary'], attributes: { level: data('level') } },
  ],
});

export const Callout = Node.create({
  name: 'callout', group: 'block', content: 'block+', defining: true,
  addAttributes: () => ({ icon: { default: '💡', parseHTML: (el) => el.getAttribute('data-icon'), renderHTML: (a) => ({ 'data-icon': a.icon }) } }),
  parseHTML: () => [{ tag: 'div[data-callout]', contentElement: (el) => el.querySelector(':scope > .callout-body') || el }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-callout': '' }), ['span', { class: 'callout-icon', contenteditable: 'false' }, HTMLAttributes['data-icon']], ['div', { class: 'callout-body' }, 0]],
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const btn = h('button.callout-icon', { type: 'button', contentEditable: 'false', 'data-ui': '', title: 'Сменить иконку', onclick: () => { if (editor.isEditable) emojiPicker(btn, (i) => setAttrs(editor, getPos, { icon: i || '💡' })); } });
      const body = h('div.callout-body');
      const dom = h('div', { 'data-callout': '' }, btn, body);
      const paint = (n) => { btn.textContent = n.attrs.icon; for (const k of ['tc', 'bg', 'bid']) { if (n.attrs[k]) dom.setAttribute(`data-${k}`, n.attrs[k]); else dom.removeAttribute(`data-${k}`); } };
      paint(node);
      return { dom, contentDOM: body, update: (n) => { if (n.type.name !== 'callout') return false; paint(n); return true; }, ...quiet(dom, body) };
    };
  },
});

export const Column = Node.create({
  name: 'column', content: 'block+', isolating: true,
  addAttributes: () => ({ w: { default: 1, parseHTML: (el) => +el.getAttribute('data-w') || 1, renderHTML: (a) => ({ 'data-w': a.w, style: `flex-grow:${+a.w || 1}` }) } }),
  parseHTML: () => [{ tag: 'div[data-column]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-column': '' }), 0],
});
export const Columns = Node.create({
  name: 'columns', group: 'block', content: 'column{2,4}', defining: true,
  parseHTML: () => [{ tag: 'div[data-columns]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-columns': '' }), 0],
});

const attr = (name) => ({ default: '', parseHTML: (el) => el.getAttribute(`data-${name}`), renderHTML: (a) => ({ [`data-${name}`]: a[name] }) });
export const FileBlock = Node.create({
  name: 'fileBlock', group: 'block', atom: true,
  addAttributes: () => ({ src: attr('src'), name: attr('name'), kind: attr('kind') }),
  parseHTML: () => [{ tag: 'div[data-file]' }],
  renderHTML: ({ HTMLAttributes: a }) => {
    const src = a['data-src']; const kind = a['data-kind'];
    const link = ['a', { href: src, target: '_blank', rel: 'noopener', class: 'file-link' }, `📎 ${a['data-name']}`];
    const body = kind === 'video' ? [['video', { src, controls: '', playsinline: '' }]]
      : kind === 'audio' ? [['audio', { src, controls: '' }]]
      : /\.pdf$/i.test(a['data-name'] || '') ? [['iframe', { src, class: 'pdf', loading: 'lazy', title: a['data-name'] }], link]
      : [link];
    return ['div', { ...a, 'data-file': '' }, ...body];
  },
});

export const PageLink = Node.create({
  name: 'pageLink', group: 'block', atom: true,
  addAttributes: () => ({ id: attr('id') }),
  parseHTML: () => [{ tag: 'div[data-page]' }],
  renderHTML: ({ HTMLAttributes: a }) => ['div', { ...a, 'data-page': '' }, ['a', { href: `#/p/${a['data-id']}` }, `📄 ${store.pages && store.page(a['data-id'])?.title || 'Страница'}`]],
  addNodeView: () => ({ node }) => {
    const dom = h('a.page-link', { href: `#/p/${node.attrs.id}`, contentEditable: 'false' });
    const paint = () => { const p = store.page(node.attrs.id); dom.textContent = p ? `${p.icon || (p.type === 'database' ? '🗂' : '📄')} ${p.title || 'Без названия'}${p.trashed ? ' (в корзине)' : ''}` : '📄 Удалённая страница'; };
    paint();
    const off = store.on(paint);
    return { dom, destroy: off };
  },
});

export const ImageBlock = Image.extend({
  addAttributes() {
    return { ...this.parent?.(), width: data('width'), caption: data('caption'), align: data('align') };
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let current = node;
      const img = h('img');
      const caption = h('textarea.caption', { 'data-ui': '', rows: 1, placeholder: 'Подпись', oninput: () => { cap.dataset.value = caption.value; }, onchange: () => setAttrs(editor, getPos, { caption: caption.value }), onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); caption.blur(); } } });
      const frame = h('div.img-frame', {}, img);
      const cap = h('div.cap', {}, caption); // невидимый двойник текста растягивает поле под длинную подпись
      const dom = h('figure.img-block', { contentEditable: 'false' }, frame, cap);
      const paint = (n) => {
        current = n;
        img.src = n.attrs.src; img.alt = n.attrs.caption || n.attrs.alt || '';
        frame.style.width = n.attrs.width ? `${n.attrs.width}%` : '';
        dom.dataset.align = n.attrs.align || 'center';
        if (document.activeElement !== caption) caption.value = n.attrs.caption || '';
        cap.dataset.value = caption.value;
        caption.readOnly = !editor.isEditable;
        dom.classList.toggle('captioned', !!n.attrs.caption);
      };
      if (editor.isEditable) {
        const grip = h('span.img-grip', { 'data-ui': '', title: 'Потяни, чтобы изменить размер' });
        grip.onpointerdown = (e) => {
          e.preventDefault(); grip.setPointerCapture(e.pointerId);
          const full = dom.clientWidth; const x = e.clientX; const start = frame.offsetWidth;
          let pct = +current.attrs.width || Math.round((start / full) * 100);
          grip.onpointermove = (m) => { pct = Math.round(Math.min(100, Math.max(15, ((start + (m.clientX - x) * (current.attrs.align === 'left' ? 1 : 2)) / full) * 100))); frame.style.width = `${pct}%`; };
          grip.onpointerup = () => { grip.onpointermove = grip.onpointerup = null; setAttrs(editor, getPos, { width: String(pct) }); };
        };
        frame.append(grip, h('div.img-tools', { 'data-ui': '' },
          tool('⇤', () => setAttrs(editor, getPos, { align: 'left' }), 'Слева'), tool('↔', () => setAttrs(editor, getPos, { align: '' }), 'По центру'), tool('⇥', () => setAttrs(editor, getPos, { align: 'right' }), 'Справа'),
          tool('⛶', () => setAttrs(editor, getPos, { width: '100' }), 'На всю ширину'), tool('✎', () => { dom.classList.add('captioned'); caption.focus(); }, 'Подпись')));
      }
      paint(node);
      return { dom, update: (n) => { if (n.type.name !== 'image') return false; paint(n); return true; }, ...quiet(dom) };
    };
  },
});

const LANG_NAMES = { javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python', bash: 'Bash', shell: 'Shell', json: 'JSON', xml: 'HTML / XML', css: 'CSS', sql: 'SQL', yaml: 'YAML', markdown: 'Markdown', cpp: 'C++', csharp: 'C#', go: 'Go', rust: 'Rust', java: 'Java', php: 'PHP', swift: 'Swift', kotlin: 'Kotlin', plaintext: 'Текст' };
export const Code = CodeBlockLowlight.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let current = node;
      const select = h('select', { 'data-ui': '', onchange: () => setAttrs(editor, getPos, { language: select.value || null }) },
        h('option', { value: '' }, 'Авто'), lowlight.listLanguages().sort().map((l) => h('option', { value: l }, LANG_NAMES[l] || l)));
      const code = h('code');
      const copy = tool('Копировать', async () => { try { await navigator.clipboard.writeText(current.textContent); toast('Скопировано'); } catch { toast('Браузер не дал скопировать'); } });
      const dom = h('div.code-block', {}, h('div.code-bar', { 'data-ui': '', contentEditable: 'false' }, select, copy), h('pre', {}, code));
      const paint = (n) => { current = n; select.value = n.attrs.language || ''; select.disabled = !editor.isEditable; for (const k of ['bid']) { if (n.attrs[k]) dom.dataset[k] = n.attrs[k]; } };
      paint(node);
      return { dom, contentDOM: code, update: (n) => { if (n.type.name !== 'codeBlock') return false; paint(n); return true; }, ...quiet(dom, code) };
    };
  },
}).configure({ lowlight });

// ---- упоминания и даты ----
export const fmtWhen = (at) => {
  const d = new Date(at.length === 10 ? `${at}T00:00` : at);
  if (Number.isNaN(+d)) return at;
  const day = d.toLocaleDateString('ru', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  return at.length > 10 ? `${day}, ${at.slice(11, 16)}` : day;
};
const mentionText = (a) => {
  if (a.kind === 'date') return `@${fmtWhen(a.ref)}${a.remind ? ' ⏰' : ''}`;
  if (a.kind === 'page') { const p = store.pages && store.page(a.ref); return p ? `${p.icon || '📄'} ${p.title || 'Без названия'}` : a.label; }
  return `@${a.label}`;
};
export const Mention = Node.create({
  name: 'mention', group: 'inline', inline: true, atom: true,
  addAttributes: () => ({ kind: data('kind', 'page'), ref: data('ref'), label: data('label'), remind: data('remind') }),
  parseHTML: () => [{ tag: 'span[data-mention]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-mention': '' }), mentionText(node.attrs)],
  renderText: ({ node }) => mentionText(node.attrs),
  addNodeView: () => ({ node }) => {
    const a = node.attrs;
    const dom = a.kind === 'page' ? h('a.mention.m-page', { href: `#/p/${a.ref}` }) : h(`span.mention.m-${a.kind}`);
    const paint = () => { dom.textContent = mentionText(a); };
    paint();
    const off = a.kind === 'page' ? store.on(paint) : null;
    return { dom, destroy: () => off?.() };
  },
});

// ---- формулы ----
const tex = (src, display) => {
  const el = document.createElement(display ? 'div' : 'span');
  try { katex.render(src || '\\square', el, { displayMode: display, throwOnError: false, trust: false }); } catch { el.textContent = src; }
  return el;
};
export const askTex = async (current = '') => { const r = await form('Формула (LaTeX)', [{ name: 'tex', value: current, placeholder: 'E = mc^2', area: true }]); return r ? r.tex : null; };
const mathNode = (name, inline) => Node.create({
  name, group: inline ? 'inline' : 'block', inline, atom: true,
  addAttributes: () => ({ tex: data('tex') }),
  parseHTML: () => [{ tag: `${inline ? 'span' : 'div'}[data-math]` }],
  renderHTML: ({ node, HTMLAttributes }) => [inline ? 'span' : 'div', mergeAttributes(HTMLAttributes, { 'data-math': '' }), node.attrs.tex],
  renderText: ({ node }) => (inline ? `$${node.attrs.tex}$` : `$$${node.attrs.tex}$$`),
  addNodeView: () => ({ node, editor, getPos }) => {
    const dom = h(inline ? 'span.math' : 'div.math', { contentEditable: 'false' }, tex(node.attrs.tex, !inline));
    dom.onclick = async () => { if (!editor.isEditable) return; const v = await askTex(node.attrs.tex); if (v !== null) setAttrs(editor, getPos, { tex: v }); };
    return { dom };
  },
  ...(inline ? { addInputRules() { return [new InputRule({ find: /\$\$([^$]+)\$\$$/, handler: ({ state, range, match }) => { state.tr.replaceWith(range.from, range.to, this.type.create({ tex: match[1] })); } })]; } } : {}),
});
export const MathBlock = mathNode('mathBlock', false);
export const MathInline = mathNode('mathInline', true);

// ---- закладки и встраивания ----
export function embedUrl(raw) {
  let u; try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\./, '');
  const id = /^[\w-]{6,}$/;
  if (host === 'youtube.com' || host === 'm.youtube.com') { const v = u.searchParams.get('v') || u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1]; return v && id.test(v) ? `https://www.youtube-nocookie.com/embed/${v}` : null; }
  if (host === 'youtu.be') { const v = u.pathname.slice(1); return id.test(v) ? `https://www.youtube-nocookie.com/embed/${v}` : null; }
  if (host === 'vimeo.com') { const v = u.pathname.match(/^\/(\d+)/)?.[1]; return v ? `https://player.vimeo.com/video/${v}` : null; }
  if (host === 'figma.com') return `https://www.figma.com/embed?embed_host=wtn&url=${encodeURIComponent(u.href)}`;
  if (host === 'open.spotify.com') return `https://open.spotify.com/embed${u.pathname.replace(/^\/intl-[a-z]+/, '')}`;
  if (host === 'codepen.io') return u.href.replace('/pen/', '/embed/');
  if (host === 'loom.com') return u.href.replace('/share/', '/embed/');
  if (host === 'google.com' && u.pathname.startsWith('/maps/embed')) return u.href;
  return null;
}
export const Embed = Node.create({
  name: 'embed', group: 'block', atom: true,
  addAttributes: () => ({ url: data('url') }),
  parseHTML: () => [{ tag: 'div[data-embed]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-embed': '' }), ['a', { href: /^https?:/i.test(node.attrs.url) ? node.attrs.url : '#', target: '_blank', rel: 'noopener' }, node.attrs.url]],
  addNodeView: () => ({ node }) => {
    const src = embedUrl(node.attrs.url);
    const dom = h('div.embed', { contentEditable: 'false' }, src
      ? h('iframe', { src, loading: 'lazy', allow: 'fullscreen; encrypted-media; picture-in-picture', referrerPolicy: 'strict-origin-when-cross-origin', sandbox: 'allow-scripts allow-same-origin allow-popups allow-presentation allow-forms' })
      : h('a.page-link', { href: /^https?:/i.test(node.attrs.url) ? node.attrs.url : '#', target: '_blank', rel: 'noopener' }, `🔗 ${node.attrs.url}`));
    return { dom };
  },
});
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
export const Bookmark = Node.create({
  name: 'bookmark', group: 'block', atom: true,
  addAttributes: () => ({ url: data('url'), title: data('title'), desc: data('desc'), image: data('image') }),
  parseHTML: () => [{ tag: 'div[data-bookmark]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-bookmark': '' }), ['a', { href: /^https?:/i.test(node.attrs.url) ? node.attrs.url : '#', target: '_blank', rel: 'noopener' }, node.attrs.title || node.attrs.url]],
  addNodeView: () => ({ node, editor, getPos }) => {
    const dom = h('a.bookmark', { contentEditable: 'false', target: '_blank', rel: 'noopener' });
    let asked = false;
    const paint = (n) => {
      const a = n.attrs;
      dom.href = /^https?:/i.test(a.url) ? a.url : '#';
      dom.replaceChildren(h('span.bm-text', {}, h('b', {}, a.title || host(a.url)), a.desc ? h('span.bm-desc', {}, a.desc) : '', h('small', {}, a.url)), /^https:/i.test(a.image) ? h('img', { src: a.image, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' }) : '');
      // превью тянет сервер; без сети останется голая ссылка и доберётся в другой раз
      if (!a.title && !asked && isLive(editor) && navigator.onLine) {
        asked = true;
        api(`/api/unfurl?url=${encodeURIComponent(a.url)}`).then((m) => { if (!editor.isDestroyed) setAttrs(editor, getPos, { title: m.title || host(a.url), desc: m.desc || '', image: m.image || '' }); }).catch(() => {});
      }
    };
    queueMicrotask(() => paint(node));
    return { dom, update: (n) => { if (n.type.name !== 'bookmark') return false; paint(n); return true; }, ignoreMutation: () => true };
  },
});

// ---- оглавление и крошки ----
export const Toc = Node.create({
  name: 'toc', group: 'block', atom: true,
  parseHTML: () => [{ tag: 'div[data-toc]' }],
  renderHTML: () => ['div', { 'data-toc': '' }, 'Оглавление'],
  addNodeView: () => ({ editor }) => {
    const dom = h('div.toc', { contentEditable: 'false' });
    let last = '';
    const paint = () => {
      if (editor.isDestroyed) return;
      const list = [];
      editor.state.doc.descendants((n, pos) => {
        if (n.type.name === 'heading' && n.textContent) list.push([n.attrs.level, n.textContent, pos]);
        if (n.type.name === 'detailsSummary' && n.attrs.level && n.textContent) list.push([+n.attrs.level, n.textContent, pos]);
      });
      const key = JSON.stringify(list);
      if (key === last) return;
      last = key;
      dom.replaceChildren(...(list.length ? list.map(([level, text, pos]) => h(`button.toc-${level}`, { type: 'button', onclick: () => { const el = editor.view.nodeDOM(pos); el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); el?.classList.add('flash'); setTimeout(() => el?.classList.remove('flash'), 1400); } }, text)) : [h('span.muted', {}, 'Добавь заголовки — оглавление соберётся само')]));
    };
    queueMicrotask(paint);
    editor.on('update', paint);
    return { dom, destroy: () => editor.off('update', paint), ignoreMutation: () => true, stopEvent: (e) => e.type.startsWith('mouse') || e.type === 'click' };
  },
});
export const PageCrumbs = Node.create({
  name: 'crumbs', group: 'block', atom: true,
  addOptions: () => ({ pageId: null }),
  parseHTML: () => [{ tag: 'div[data-crumbs]' }],
  renderHTML: () => ['div', { 'data-crumbs': '' }],
  addNodeView() {
    const { pageId } = this.options;
    return () => {
      const dom = h('div.crumbs-block', { contentEditable: 'false' });
      const paint = () => {
        const chain = []; for (let x = pageId && store.page(pageId); x && chain.length < 8; x = x.parent ? store.page(x.parent) : null) chain.unshift(x);
        dom.replaceChildren(...chain.flatMap((x, i) => [i ? h('span.muted', {}, '/') : '', h('a', { href: `#/p/${x.id}` }, `${x.icon || '📄'} ${x.title || 'Без названия'}`)]));
      };
      paint();
      const off = store.on(paint);
      return { dom, destroy: off, ignoreMutation: () => true };
    };
  },
});

// ---- кнопка: по нажатию вставляет заготовку ----
export const ButtonBlock = Node.create({
  name: 'buttonBlock', group: 'block', atom: true,
  addOptions: () => ({ toHtml: null }),
  addAttributes: () => ({ label: data('label', 'Кнопка'), template: data('template', '- [ ] Новая задача') }),
  parseHTML: () => [{ tag: 'div[data-button]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-button': '' }), node.attrs.label],
  addNodeView() {
    const { toHtml } = this.options;
    return ({ node, editor, getPos }) => {
      let current = node;
      const run = h('button.btn.block-btn', { type: 'button', 'data-ui': '', onclick: () => {
        if (!editor.isEditable) return;
        const at = getPos() + current.nodeSize;
        editor.chain().insertContentAt(at, toHtml(current.attrs.template)).run();
      } });
      const edit = h('button.icon-btn.block-edit', { type: 'button', 'data-ui': '', title: 'Настроить кнопку', onclick: async () => {
        const r = await form('Кнопка', [{ name: 'label', value: current.attrs.label, placeholder: 'Название' }, { name: 'template', value: current.attrs.template, placeholder: 'Что вставить (Markdown)', area: true }]);
        if (r) setAttrs(editor, getPos, { label: r.label || 'Кнопка', template: r.template });
      } }, icon('settings'));
      const dom = h('div.button-block', { contentEditable: 'false' }, run, editor.isEditable ? edit : '');
      const paint = (n) => { current = n; run.replaceChildren(icon('plus'), n.attrs.label); };
      paint(node);
      return { dom, update: (n) => { if (n.type.name !== 'buttonBlock') return false; paint(n); return true; }, ...quiet(dom) };
    };
  },
});

// ---- синхронный блок: общий документ, видимый из разных страниц ----
export const SyncedBlock = Node.create({
  name: 'synced', group: 'block', atom: true,
  addOptions: () => ({ extensions: null }),
  addAttributes: () => ({ sid: data('sid') }),
  parseHTML: () => [{ tag: 'div[data-synced]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-synced': '' }), 'Синхронный блок'],
  addNodeView() {
    const { extensions } = this.options;
    return ({ node, editor }) => {
      const body = h('div.synced-body');
      const dom = h('div.synced', { contentEditable: 'false' }, h('small.synced-tag', {}, '⟳ Синхронный блок'), body);
      let inner; let dead = false;
      queueMicrotask(async () => {
        if (!editor.options.element?.isConnected) return;
        const doc = await store.doc(`s:${node.attrs.sid}`);
        if (dead) return;
        inner = new Editor({ element: body, editable: editor.isEditable, extensions: extensions(doc) });
      });
      return { dom, stopEvent: () => true, ignoreMutation: () => true, destroy: () => { dead = true; inner?.destroy(); } };
    };
  },
});

// живой вид базы прямо на странице: тот же компонент, что и на странице самой базы
export const DbView = Node.create({
  name: 'dbView', group: 'block', atom: true, selectable: true, draggable: false,
  addAttributes: () => ({
    id: { default: '', parseHTML: (el) => el.getAttribute('data-id'), renderHTML: (a) => ({ 'data-id': a.id }) },
    view: { default: null, parseHTML: (el) => { try { return JSON.parse(el.getAttribute('data-view')); } catch { return null; } }, renderHTML: (a) => (a.view ? { 'data-view': JSON.stringify(a.view) } : {}) },
  }),
  parseHTML: () => [{ tag: 'div[data-dbview]' }],
  renderHTML: ({ HTMLAttributes: a }) => ['div', { ...a, 'data-dbview': '' }, ['a', { href: `#/p/${a['data-id']}` }, 'База данных']],
  addNodeView: () => ({ node, editor, getPos }) => {
    const id = node.attrs.id;
    let current = node;
    const embed = {
      get: () => current.attrs.view || {},
      set: (patch) => { if (editor.isEditable) editor.view.dispatch(editor.state.tr.setNodeMarkup(getPos(), null, { ...current.attrs, view: { ...current.attrs.view, ...patch } })); },
    };
    const title = h('a.dbview-title', { href: `#/p/${id}` });
    const body = h('div');
    const dom = h('div.dbview', { contenteditable: 'false' }, title, body);
    let off = null; let offTitle = null;
    const db = store.pages && store.page(id);
    if (db?.type === 'database' && db.views) {
      const paint = () => { const p = store.page(id); title.textContent = p ? `${p.icon || '🗂'} ${p.title || 'Без названия'}` : 'База удалена'; };
      paint(); offTitle = store.on(paint);
      off = renderDatabase(body, id, embed);
    } else title.textContent = 'База не найдена';
    return {
      dom, stopEvent: () => true, ignoreMutation: () => true, destroy: () => { off?.(); offTitle?.(); },
      update: (n) => { if (n.type !== current.type || n.attrs.id !== id) return false; current = n; embed.draw?.(); return true; },
    };
  },
});
