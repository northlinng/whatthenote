// Экран ИИ: чаты живут на сервере, ответ не теряется, даже если приложение свернули.
import { store, api } from './store.js';
import { h, menu, toast, ask, confirmBox, popover, closePopovers } from './ui.js';
import { icon } from './icons.js';
import { app, local, go, name, guard, canEdit, events, plainText } from './state.js';
import { systemPrompt, parseReply, describe, preview, perform, safeHtml } from './assistant.js';
import { findPage } from './links.js';
import { setContent } from './io.js';
import { pickFile } from './ui.js';
import { graphData } from './graph.js';

const MAX_FILES = 6;
/** Фото с айфона весят мегабайты: перед отправкой ужимаем до того, что модель всё равно увидит. */
async function shrink(file) {
  if (!/^image\/(jpe?g|png|webp|heic|heif)$/.test(file.type)) return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  if (k === 1 && file.size < 2e6 && !/hei/.test(file.type)) return file;
  const c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
  return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
}
const fileChip = (f, extra) => h(extra ? 'button.file' : 'a.file', extra ? { title: 'Убрать', onclick: extra } : { href: f.url, target: '_blank' },
  /^image\//.test(f.type) ? h('img', { src: f.url, alt: '' }) : icon('page'), h('span.ell', {}, f.name), extra ? icon('close') : null);
const done = new Map(); // seq -> {index: target}, пока сервер не подтвердил
const busy = new Set();
let repaint = () => {};

async function context(query, about) {
  const words = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
  const scored = [];
  for (const p of store.all().filter((x) => store.alive(x) && x.type !== 'database')) {
    const text = await plainText(p.id);
    const hay = `${p.title} ${text}`.toLowerCase();
    scored.push({ p, text, score: words.filter((w) => hay.includes(w.slice(0, Math.max(3, w.length - 2)))).length });
  }
  const notes = scored.sort((a, b) => b.score - a.score || b.p.updated - a.p.updated).slice(0, 8).map((s) => `## ${name(s.p)} (id ${s.p.id})\n${s.text.slice(0, 2500)}`).join('\n\n');
  const focus = about && store.page(about) ? `\nПользователь спрашивает про «${name(store.page(about))}» (id ${about}). Её содержимое:\n${(await plainText(about)).slice(0, 20000)}\n` : '';
  const dated = events().slice(0, 60).map((e) => `- ${e.title} (${e.start}${e.done ? ', сделано' : ''})`).join('\n');
  const { pages, edges } = await graphData();
  const titles = new Map(pages.map((p) => [p.id, name(p)]));
  const links = edges.filter(([a, b]) => store.page(b)?.parent !== a).slice(0, 150).map(([a, b]) => `- ${titles.get(a)} (${a}) — ${titles.get(b)} (${b})`).join('\n');
  return `${focus}\nСвязи между страницами (кроме вложенности):\n${links || '(пока нет)'}\n\nЗаметки пользователя:\n${notes}\n\nСобытия и задачи с датами:\n${dated}`;
}

async function open(target) {
  const [ws, hash] = [target.slice(0, target.indexOf('#')), target.slice(target.indexOf('#'))];
  if (ws && ws !== app.ws.id) { const w = app.me.workspaces.find((x) => x.id === ws); if (w) await app.openWorkspace(w); }
  go(hash);
}

function linkWords(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = []; while (walker.nextNode()) if (walker.currentNode.nodeValue.includes('[[')) nodes.push(walker.currentNode);
  for (const node of nodes) node.replaceWith(...node.nodeValue.split(/(\[\[[^[\]]+\]\])/).map((part) => { const m = /^\[\[(.+)\]\]$/.exec(part); const p = m && findPage(m[1]); return p ? h('a', { href: `#/p/${p.id}` }, name(p)) : m ? m[1] : part; }));
}

const pictures = (a) => {
  const ids = [...new Set([...JSON.stringify(a).matchAll(/\bimg:(\d+)/g)].map((m) => m[1]))].slice(0, 6);
  return ids.length ? h('div.action-pics', {}, ids.map((n) => h('img', { src: `/api/ai/image/${n}`, alt: '', loading: 'lazy', onerror: (e) => e.target.remove() }))) : null;
};

export function aiScreen(main, crumbs, cleanup) {
  let chats = local.get('wtn-chats') || [];
  let current = local.get('wtn-chat');
  let msgs = current ? local.get(`wtn-msgs`)?.[current] || [] : [];
  let timer; let alive = true; let sending = false;
  const about = sessionStorage.getItem('wtn-about'); sessionStorage.removeItem('wtn-about');
  let focus = about;

  const log = h('div.chat');
  const side = h('aside.chats');
  const chip = h('div.about');
  const input = h('textarea', { placeholder: 'Напиши, что сделать или спросить…', rows: 1, oninput: () => grow(), onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); send(); } } });
  const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 180)}px`; };
  let files = [];
  const attached = h('div.attach');
  const paintFiles = () => attached.replaceChildren(...files.map((f) => fileChip(f, () => { files = files.filter((x) => x !== f); paintFiles(); })));
  async function addFiles(picked) {
    if (!canEdit()) return toast('Только чтение');
    for (const raw of [...picked]) {
      if (files.length >= MAX_FILES) { toast(`Не больше ${MAX_FILES} файлов за раз`); break; }
      const file = await shrink(raw);
      if (file.size > 20 * 1024 * 1024) { toast(`${file.name}: больше 20 МБ, модель не переварит`); continue; }
      const url = await store.addFile(file);
      files.push({ url, id: url.split('/').pop(), name: file.name || 'файл', type: file.type });
      paintFiles();
    }
  }
  const clip = h('button.icon-btn.clip', { title: 'Прикрепить', onclick: () => guard(async () => addFiles(await pickFile('', true))) }, icon('upload'));
  input.onpaste = (e) => { const list = [...(e.clipboardData?.files || [])]; if (list.length) { e.preventDefault(); guard(() => addFiles(list)); } };
  const button = h('button.send', { onclick: () => (running() ? stop() : send()) });
  const notes = h('button.chip.toggle', { onclick: () => { local.set('wtn-ai-notes', local.get('wtn-ai-notes') === false); paintNotes(); } });
  const paintNotes = () => { const on = local.get('wtn-ai-notes') !== false; notes.classList.toggle('on', on); notes.replaceChildren(icon(on ? 'check' : 'minus'), 'Видит заметки'); };
  const running = () => msgs.some((m) => m.status === 'running');

  const cache = () => { local.set('wtn-chats', chats.slice(0, 60)); if (current) local.set('wtn-msgs', { [current]: msgs.slice(-40) }); };
  const select = (id) => { current = id; local.set('wtn-chat', id); msgs = []; rows.clear(); log.replaceChildren(); closePopovers(); paintList(); paint(); poll(); };

  const chatMenu = (anchor, c) => menu(anchor, [
    ['edit', 'Переименовать', async () => { const t = await ask('Название чата', c.title); if (t) guard(async () => { await api(`/api/chats/${c.id}`, { method: 'PATCH', json: { title: t } }); await loadList(); }); }],
    ['trash', 'Удалить чат', async () => { if (await confirmBox('Удалить чат насовсем?', 'Удалить')) guard(async () => { await api(`/api/chats/${c.id}`, { method: 'DELETE' }); if (current === c.id) select(null); await loadList(); }); }],
  ]);
  const listNodes = () => [
    h('button.btn.primary.wide', { onclick: () => { select(null); input.focus(); } }, icon('plus'), 'Новый чат'),
    ...chats.map((c) => h(`div.chat-item${c.id === current ? '.on' : ''}`, { oncontextmenu: (e) => { e.preventDefault(); e.stopPropagation(); chatMenu(e.currentTarget, c); } },
      h('button.ell', { onclick: () => select(c.id) }, c.title), h('button.icon-btn', { title: 'Действия', onclick: (e) => chatMenu(e.currentTarget, c) }, icon('dots')))),
  ];
  const paintList = () => side.replaceChildren(...listNodes());
  const loadList = async () => { try { chats = await api('/api/chats'); cache(); if (alive) paintList(); } catch { /* офлайн: показываем что есть */ } };

  // ---- сообщения: перерисовываем только то, что изменилось, иначе всё мигает ----
  const rows = new Map();
  function paintMessage(m, i) {
    const key = m.seq ?? `tmp${i}`;
    let row = rows.get(key);
    if (!row) { row = { el: h(`div.msg.${m.role}`), body: h('div.msg-body'), extra: h('div.msg-extra'), sig: '' }; row.el.append(row.body, row.extra); rows.set(key, row); }
    if (m.role === 'user') {
      const sig = JSON.stringify([m.content, m.files]);
      if (row.sig !== sig) {
        row.sig = sig; row.body.textContent = m.content;
        row.extra.className = 'msg-files';
        row.extra.replaceChildren(...(m.files || []).map((f) => fileChip({ ...f, url: `/f/${app.ws.id}/${f.id}` })));
      }
      return row.el;
    }
    const { text, actions, building, broken } = parseReply(m.content);
    const state = { ...m.done, ...done.get(m.seq) };
    if (row.text !== text) { row.text = text; row.body.innerHTML = safeHtml(text); linkWords(row.body); }
    if (m.status === 'running') {
      if (!row.progress) row.progress = h('div.thinking', {}, h('span.spark', {}, icon('ai')), h('span'));
      row.progress.lastChild.textContent = building ? `Собираю, уже ${(building / 1000).toFixed(1)} тыс. знаков` : text ? 'Пишу…' : 'Думаю…';
    }
    const sig = JSON.stringify([m.status, actions.length, state, busy.has(m.seq), broken]);
    if (row.sig !== sig) {
      row.sig = sig;
      const pending = actions.map((_, n) => n).filter((n) => !state[n]);
      row.extra.replaceChildren(...[
        ...actions.map((a, n) => h('div.action', {}, h('b', {}, describe(a)), preview(a) ? h('pre', {}, preview(a)) : null, pictures(a),
          state[n] ? h('button.btn', { onclick: () => guard(() => open(state[n])) }, icon('check'), 'Готово — открыть')
            : h('button.btn.primary.do', { disabled: busy.has(m.seq) || !canEdit(), onclick: () => run(m, actions, [n]) }, busy.has(m.seq) ? 'Делаю…' : 'Сделать'))),
        pending.length > 1 ? h('button.btn.primary.do-all', { disabled: busy.has(m.seq) || !canEdit(), onclick: () => run(m, actions, pending) }, `Сделать всё (${pending.length})`) : null,
        broken ? h('p.warn', {}, 'ИИ прислал действие с кривым форматом.', h('button.link', { onclick: () => send('Пришли действие ещё раз: один корректный JSON в блоке wtn.') }, 'Попросить переделать')) : null,
        m.status === 'cut' || (building && m.status !== 'running') ? h('p.warn', {}, 'Ответ оборвался на лимите.', h('button.link', { onclick: () => send('Ответ оборвался. Сделай то же самое, но разбей на несколько блоков wtn поменьше.') }, 'Переделать частями')) : null,
        m.status === 'stopped' ? h('p.warn', {}, 'Остановлено.') : null,
        m.status === 'ok' && text && canEdit() ? h('button.link', { onclick: () => guard(async () => { const id = store.create({ title: text.split('\n')[0].replace(/[#*>]/g, '').trim().slice(0, 60) || 'Ответ ИИ', icon: '✨' }); await setContent(id, safeHtml(text.replace(/^>( (🔎|🖼|📄).*)?$/gmu, ''))); go(`#/p/${id}`); }) }, 'Сохранить как страницу') : null,
      ].filter(Boolean));
    }
    if (m.status === 'running') { if (!row.progress.isConnected) row.el.append(row.progress); } else row.progress?.remove();
    return row.el;
  }
  const ideas = ['Собери мне воркспейс под мои проекты и учёбу', 'Что у меня горит по задачам?', 'Составь план на неделю и заведи под него базу', 'Оживи все ссылки на страницах'];
  function paint() {
    if (!alive) return;
    const stuck = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
    if (!msgs.length) {
      rows.clear();
      if (!log.querySelector('.ai-empty')) log.replaceChildren(h('div.ai-empty', {}, h('span.spark.big', {}, icon('ai')), h('h1', {}, 'Что соберём?'), h('p', {}, 'Страницы, базы, календарь и целые воркспейсы. Ничего не меняется, пока не нажмёшь «Сделать».'), h('div.chips', {}, ideas.map((t) => h('button', { onclick: () => send(t) }, t)))));
    } else {
      log.querySelector('.ai-empty')?.remove();
      const els = msgs.map(paintMessage);
      els.forEach((el, i) => { if (log.children[i] !== el) log.insertBefore(el, log.children[i] || null); });
      while (log.children.length > els.length) log.lastChild.remove();
    }
    if (stuck) log.scrollTop = log.scrollHeight;
    const r = running();
    button.title = r ? 'Остановить' : 'Отправить';
    button.classList.toggle('stop', r);
    if (button.dataset.r !== String(r)) { button.dataset.r = r; button.replaceChildren(r ? h('span.square') : icon('send')); }
    chip.replaceChildren(...(focus && store.page(focus) ? [h('button.chip.on', { onclick: () => { focus = null; paint(); }, title: 'Убрать' }, `Про «${name(store.page(focus))}»`, icon('close'))] : []));
  }
  repaint = paint;

  async function poll() {
    clearTimeout(timer);
    const id = current;
    if (!id || !alive) return;
    try {
      const data = await api(`/api/chats/${id}`);
      if (!alive || id !== current) return;
      msgs = data.messages; cache(); paint();
    } catch (e) { if (e.status === 404 && id === current) return select(null); /* свернули или нет сети — просто спросим ещё раз */ }
    if (running()) timer = setTimeout(poll, 500);
  }
  const wake = () => { if (!document.hidden) poll(); };
  document.addEventListener('visibilitychange', wake);
  addEventListener('online', wake);

  async function send(given) {
    const sent = given ? [] : files;
    const text = (given || input.value).trim() || (sent.length ? 'Посмотри, что во вложении.' : '');
    if (!text || sending || running()) return;
    sending = true;
    if (!given) { input.value = ''; grow(); files = []; paintFiles(); }
    const optimistic = [...msgs, { role: 'user', content: text, status: 'ok', files: sent }, { role: 'assistant', content: '', status: 'running', done: {} }];
    msgs = optimistic; rows.clear(); log.replaceChildren(); paint(); log.scrollTop = log.scrollHeight;
    try {
      if (sent.length) await store.flush(); // файл должен доехать до сервера раньше сообщения
      const system = systemPrompt(local.get('wtn-ai-notes') !== false ? await context(text, focus) : '');
      if (!current) { current = (await api(`/api/w/${app.ws.id}/chats`, { method: 'POST', json: { title: text } })).id; local.set('wtn-chat', current); }
      const res = await api(`/api/chats/${current}/send`, { method: 'POST', json: { text, system, files: sent.map((f) => f.id) } });
      msgs = res.messages; rows.clear(); log.replaceChildren(); paint(); log.scrollTop = log.scrollHeight;
      loadList(); poll();
    } catch (e) {
      msgs = msgs.slice(0, -2); rows.clear(); log.replaceChildren(); paint();
      input.value = text; grow(); files = sent; paintFiles();
      toast(e.status ? e.message : 'Нет связи с сервером. Текст вернул в поле ввода.');
    }
    sending = false;
  }
  const stop = () => guard(async () => { if (current) await api(`/api/chats/${current}/stop`, { method: 'POST' }); poll(); });

  async function run(m, actions, indexes) {
    if (busy.has(m.seq)) return;
    busy.add(m.seq); const chat = current; repaint();
    try {
      for (const n of indexes) {
        const target = await perform(actions[n]);
        done.set(m.seq, { ...done.get(m.seq), [n]: target });
        await api(`/api/chats/${chat}/done`, { method: 'POST', json: { seq: m.seq, index: n, target } }).catch(() => {});
        repaint();
      }
      toast('Готово');
    } catch (e) { toast(e.message); }
    busy.delete(m.seq); repaint();
  }

  crumbs.append(h('div.path', {}, h('span.with-ic', {}, icon('ai'), 'ИИ')),
    h('div.crumb-actions.chats-btn', {}, h('button.icon-btn', { title: 'Чаты', onclick: (e) => popover(e.currentTarget, h('div.chats-sheet', {}, listNodes())) }, icon('list')), h('button.icon-btn', { title: 'Новый чат', onclick: () => select(null) }, icon('edit'))));
  main.append(h('div.ai-screen', {}, side, h('div.ai-main', {}, log, h('div.ai-input', {}, chip, h('div.composer', { // тап по кнопке не должен гасить клавиатуру: иначе всё съезжает и клик летит мимо
    onmousedown: (e) => { if (e.target.closest('button')) e.preventDefault(); } }, attached, input, h('div.capture-bar', {}, clip, notes, button))))));
  paintNotes(); paintList(); paint(); loadList(); poll();
  cleanup.push(() => { alive = false; clearTimeout(timer); document.removeEventListener('visibilitychange', wake); removeEventListener('online', wake); });
  const q = sessionStorage.getItem('wtn-q'); if (q) { sessionStorage.removeItem('wtn-q'); current = null; msgs = []; send(q); }
}
