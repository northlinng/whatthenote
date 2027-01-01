// История версий страницы: список снимков с сервера, предпросмотр и откат.
import * as Y from 'yjs';
import { store, api } from './store.js';
import { headless } from './editor.js';
import { setContent } from './io.js';
import { h, modal, toast } from './ui.js';

const LABELS = { auto: 'Правки', ai: 'Перед правкой ИИ', restore: 'Перед откатом', manual: 'Сохранена вручную' };
const when = (at) => new Date(at).toLocaleString('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** Снимок текущего состояния. Без сети молча пропускаем: правка важнее снимка. */
export async function saveVersion(id, label = 'manual') {
  try {
    await store.flush();
    return (await api(`/api/w/${store.ws}/versions/p:${id}`, { method: 'POST', json: { label } })).saved;
  } catch (e) { if (label === 'manual') throw e; return false; }
}

async function fetchVersion(vid) {
  const v = await api(`/api/w/${store.ws}/version/${vid}`);
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Uint8Array.from(atob(v.u), (c) => c.charCodeAt(0)));
  const e = headless(doc);
  try { return { json: e.getJSON(), html: e.getHTML(), meta: v.meta }; } finally { e.destroy(); doc.destroy(); }
}

export async function openHistory(id) {
  const list = h('div.ver-list', {}, h('p.muted', {}, 'Загружаю…'));
  const view = h('div.ver-view', {}, h('p.muted', {}, 'Выбери версию слева'));
  const bg = modal('История версий', h('div.ver', {}, list, view));
  bg.classList.add('history');
  const writable = store.role !== 'viewer';

  async function show(v, row) {
    list.querySelectorAll('.on').forEach((x) => x.classList.remove('on'));
    row.classList.add('on');
    try {
      const data = await fetchVersion(v.id);
      const doc = h('div.tiptap.ProseMirror.ver-doc');
      doc.innerHTML = data.html; // HTML собран схемой редактора, чужих тегов в нём нет
      view.replaceChildren(
        h('div.ver-head', {}, h('b.ell', {}, `${data.meta.icon || ''} ${data.meta.title || 'Без названия'}`.trim()),
          writable ? h('button.btn.primary', { onclick: async (e) => {
            e.target.disabled = true;
            try {
              await saveVersion(id, 'restore');
              await setContent(id, data.json);
              store.update(id, { ...data.meta, updated: Date.now() });
              bg.remove(); toast('Версия восстановлена');
            } catch (err) { toast(err.message); e.target.disabled = false; }
          } }, 'Восстановить') : null),
        doc,
      );
    } catch (e) { view.replaceChildren(h('p.muted', {}, e.message)); }
  }

  async function load() {
    try {
      await store.flush();
      const rows = await api(`/api/w/${store.ws}/versions/p:${id}`);
      list.replaceChildren(
        writable ? h('button.btn', { onclick: async () => { try { toast(await saveVersion(id) ? 'Версия сохранена' : 'С прошлой версии ничего не менялось'); load(); } catch (e) { toast(e.message); } } }, 'Сохранить сейчас') : '',
        ...(rows.length ? rows.map((v) => { const row = h('button.ver-item', {}, h('b', {}, when(v.at)), h('small', {}, [LABELS[v.label], v.user].filter(Boolean).join(', '))); row.onclick = () => show(v, row); return row; })
          : [h('p.muted', {}, 'Версий пока нет. Они появляются сами, когда ты редактируешь страницу.')]),
      );
    } catch { list.replaceChildren(h('p.muted', {}, 'История лежит на сервере, нужна сеть.')); }
  }
  load();
}
