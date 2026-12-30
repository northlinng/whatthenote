// Блок подстраниц под текстом: список или карточки, как галерея в Notion.
import { store } from './store.js';
import { h, menu } from './ui.js';
import { icon, pageIcon } from './icons.js';
import { go, name, canEdit } from './state.js';
import { getContent } from './io.js';
import { coverStyle } from './database.js';

export const SUB_MODES = [['cards', 'Карточки'], ['list', 'Список'], ['off', 'Скрыть']];
const excerpts = new Map();

function excerpt(p, el) {
  const hit = excerpts.get(p.id);
  if (hit?.at === p.updated) { el.textContent = hit.text; return; }
  el.textContent = hit?.text || '';
  getContent(p.id).then(({ text }) => { const t = text.replace(/\n+/g, ' · ').slice(0, 140); excerpts.set(p.id, { at: p.updated, text: t }); el.textContent = t; }).catch(() => {});
}

export function subpages(host, id) {
  let last = '';
  const draw = () => {
    const p = store.page(id); if (!p) return;
    const kids = store.children(id);
    const mode = p.sub || 'list';
    const sig = JSON.stringify([mode, kids.map((k) => [k.id, k.title, k.icon, k.cover, k.updated])]);
    if (sig === last) return;
    last = sig;
    if (mode === 'off' || (!kids.length && mode !== 'cards')) return host.replaceChildren();
    const add = canEdit() ? () => go(`#/p/${store.create({ parent: id })}`) : null;
    const head = h('div.sub-head', {}, h('span', {}, 'Подстраницы'),
      canEdit() ? h('div.seg', {}, SUB_MODES.map(([v, l]) => h(`button${v === mode ? '.on' : ''}`, { onclick: () => store.update(id, { sub: v }) }, l))) : null);
    const body = mode === 'cards'
      ? h('div.sub-cards', {}, kids.map((k) => {
        const text = h('small.excerpt');
        excerpt(k, text);
        return h('a.sub-card', { href: `#/p/${k.id}`, 'data-page': k.id },
          h('span.sub-cover', { style: k.cover ? coverStyle(k.cover) : '' }, k.cover ? '' : h('span.sub-icon', {}, pageIcon(k))),
          h('b', {}, name(k)), text);
      }), add ? h('button.sub-card.new', { onclick: add }, icon('plus'), 'Новая') : null)
      : h('div.sub-list', {}, kids.map((k) => h('a.list-row', { href: `#/p/${k.id}`, 'data-page': k.id }, pageIcon(k), h('span.ell', {}, name(k)))), add ? h('button.list-row.muted', { onclick: add }, icon('plus'), 'Новая подстраница') : null);
    host.replaceChildren(head, body);
  };
  draw();
  return store.on(draw);
}
