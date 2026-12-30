// Дерево страниц в сайдбаре: раскрытие, перетаскивание мышью и пальцем.
import { store } from './store.js';
import { h } from './ui.js';
import { icon, pageIcon } from './icons.js';
import { app, go, name, canEdit } from './state.js';
import { pageMenu, inside } from './pageops.js';
import { local } from './state.js';

const opened = () => new Set(local.get('wtn-open') || []);
const setOpen = (set) => local.set('wtn-open', [...set]);

/** Раскрыть путь до страницы, чтобы она была видна в дереве. */
export function reveal(id) {
  const open = opened(); const before = open.size;
  for (let x = store.page(id), i = 0; x?.parent && i < 50; x = store.page(x.parent), i++) open.add(x.parent);
  if (open.size !== before) setOpen(open);
}

export function tree(parent = null, depth = 0, open = opened()) {
  const current = location.hash.split('/')[2];
  const all = store.children(parent);
  const limit = parent && store.page(parent)?.type === 'database' ? 30 : Infinity;
  const rows = all.slice(0, limit).map((p) => {
    const kids = depth < 30 && store.children(p.id).length > 0;
    const isOpen = kids && open.has(p.id);
    return [h(`div.nav-item${current === p.id ? '.on' : ''}`, { 'data-page': p.id, style: `--depth:${depth}` },
      kids ? h('button.twist', { title: isOpen ? 'Свернуть' : 'Раскрыть', onclick: () => { const s = opened(); if (!s.delete(p.id)) s.add(p.id); setOpen(s); app.paintSidebar(); } }, icon('chevron', isOpen ? 'turn' : '')) : h('span.twist.leaf'),
      h('a', { href: `#/p/${p.id}`, draggable: false }, h('span.mi', {}, pageIcon(p)), h('span.ell', {}, name(p))),
      canEdit() ? h('button.row-add', { title: 'Подстраница', onclick: () => { setOpen(opened().add(p.id)); go(`#/p/${store.create({ parent: p.id })}`); } }, icon('plus')) : null),
    isOpen ? tree(p.id, depth + 1, open) : null];
  });
  if (all.length > limit) rows.push(h('a.nav-more', { href: `#/p/${parent}`, style: `--depth:${depth}` }, `Ещё ${all.length - limit}`));
  return rows;
}

/** Переставить страницу: внутрь target, перед ним или после. */
export function move(id, target, where) {
  if (!target) return store.update(id, { parent: null, order: Date.now() });
  const to = store.page(target);
  if (inside(to, id)) return;
  if (where === 'inside') { setOpen(opened().add(target)); return store.update(id, { parent: target, order: Date.now() }); }
  const sib = store.children(to.parent || null).filter((p) => p.id !== id);
  const at = sib.findIndex((p) => p.id === target) + (where === 'after' ? 1 : 0);
  const prev = sib[at - 1]?.order; const next = sib[at]?.order;
  const order = prev === undefined ? (next ?? Date.now()) - 1000 : next === undefined ? prev + 1000 : (prev + next) / 2;
  store.update(id, { parent: to.parent || null, order });
}

// ---- перетаскивание ----
let drag = null;
const clearMarks = () => document.querySelectorAll('.drop-before,.drop-after,.drop-inside').forEach((x) => x.classList.remove('drop-before', 'drop-after', 'drop-inside'));

function start(id, x, y) {
  const p = store.page(id); if (!p) return;
  const ghost = h('div.drag-ghost', {}, pageIcon(p), name(p));
  document.body.append(ghost);
  drag = { id, ghost, over: null, where: null };
  document.body.classList.add('moving');
  over(x, y);
}
function over(x, y) {
  drag.ghost.style.transform = `translate(${x + 12}px, ${y - 18}px)`;
  const scroll = document.querySelector('.nav-scroll');
  const box = scroll?.getBoundingClientRect();
  if (box && y < box.top + 36) scroll.scrollTop -= 10; else if (box && y > box.bottom - 36) scroll.scrollTop += 10;
  const el = document.elementFromPoint(x, y)?.closest('.nav-item[data-page], .tree-root');
  clearMarks();
  let target = null; let where = null;
  if (el?.classList.contains('tree-root')) { where = 'root'; el.classList.add('drop-inside'); }
  else if (el && store.page(el.dataset.page) && !inside(store.page(el.dataset.page), drag.id)) {
    const r = el.getBoundingClientRect(); const k = (y - r.top) / r.height;
    target = el.dataset.page; where = k < 0.28 ? 'before' : k > 0.72 ? 'after' : 'inside';
    el.classList.add(`drop-${where}`);
  }
  if (target !== drag.over || where !== drag.where) {
    clearTimeout(drag.timer);
    // подержал над свёрнутой страницей — раскрываем
    if (where === 'inside' && !opened().has(target) && store.children(target).length) drag.timer = setTimeout(() => { setOpen(opened().add(target)); app.paintSidebar(); }, 650);
    drag.over = target; drag.where = where;
  }
}
function finish(drop) {
  if (!drag) return;
  const { id, ghost, over: target, where, timer } = drag;
  clearTimeout(timer); ghost.remove(); clearMarks(); drag = null;
  document.body.classList.remove('moving');
  if (drop && where) { move(id, where === 'root' ? null : target, where); app.paintSidebar(); }
}

export function initTreeDrag() {
  let swallow = false;
  const rowOf = (e) => (canEdit() && !e.target.closest('button') ? e.target.closest('.nav-item[data-page]') : null);
  addEventListener('mousedown', (e) => {
    const row = e.button === 0 && rowOf(e); if (!row) return;
    const { clientX: x, clientY: y } = e;
    const moving = (ev) => {
      if (!drag && Math.hypot(ev.clientX - x, ev.clientY - y) > 5) start(row.dataset.page, ev.clientX, ev.clientY);
      if (drag) { ev.preventDefault(); over(ev.clientX, ev.clientY); }
    };
    const up = () => { removeEventListener('mousemove', moving); removeEventListener('mouseup', up); if (drag) { swallow = true; finish(true); setTimeout(() => { swallow = false; }, 50); } };
    addEventListener('mousemove', moving); addEventListener('mouseup', up);
  });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') finish(false); });
  addEventListener('click', (e) => { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); } }, true);

  // пальцем: долгий тап поднимает страницу; отпустил на месте — меню, потащил — перенос
  addEventListener('touchstart', (e) => {
    const row = e.touches.length === 1 && e.target.closest('.nav-item[data-page]');
    if (!row || e.target.closest('button')) return;
    const el = e.target; const id = row.dataset.page;
    const { clientX: x, clientY: y } = e.touches[0];
    let armed = false; let moved = false;
    const timer = setTimeout(() => { armed = true; navigator.vibrate?.(8); row.classList.add('lifted'); }, 380);
    const onMove = (ev) => {
      const t = ev.touches[0]; const far = Math.hypot(t.clientX - x, t.clientY - y) > 9;
      if (!armed) { if (far) done(); return; }
      ev.preventDefault();
      if (!moved && far && canEdit()) { moved = true; start(id, t.clientX, t.clientY); }
      if (drag) over(t.clientX, t.clientY);
    };
    const done = () => { clearTimeout(timer); row.classList.remove('lifted'); el.removeEventListener('touchmove', onMove); el.removeEventListener('touchend', onEnd); el.removeEventListener('touchcancel', onCancel); };
    const onEnd = (ev) => {
      done();
      if (!armed) return;
      ev.preventDefault(); ev.stopPropagation();
      if (moved) finish(true); else pageMenu({ getBoundingClientRect: () => ({ left: x, right: x, top: y, bottom: y }) }, id);
    };
    const onCancel = () => { done(); finish(false); };
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd, { passive: false });
    el.addEventListener('touchcancel', onCancel);
  }, { passive: true });
}
