// Чтобы вело себя как приложение, а не как сайт: жесты, контекстные меню, хоткеи, установка.
import { store } from './store.js';
import { menu, toast } from './ui.js';
import { app, go, guard, canEdit } from './state.js';
import { zoom, setZoom } from './look.js';
import { pageMenu } from './pageops.js';
import { importFiles } from './io.js';

export let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; });
export const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export async function install() {
  if (!installPrompt) return false;
  await installPrompt.prompt(); installPrompt = null; return true;
}

const point = (x, y) => ({ getBoundingClientRect: () => ({ left: x, right: x, top: y, bottom: y }) });
const newPage = () => { if (canEdit()) go(`#/p/${store.create()}`); };

function general(anchor) {
  menu(anchor, [
    canEdit() ? ['plus', 'Новая страница', newPage] : null,
    ['search', 'Поиск', () => app.palette()],
    ['ai', 'Спросить ИИ', () => go('#/ai')],
    '-',
    ['left', 'Назад', () => history.back()], ['chevron', 'Вперёд', () => history.forward()],
    ['sidebar', 'Боковая панель', () => document.body.classList.toggle('no-side')],
    ['refresh', 'Синхронизировать', () => store.kick()],
    '-',
    ['palette', 'Обои и тема', () => go('#/settings/look')],
    ['settings', 'Настройки', () => go('#/settings')],
  ]);
}

/** true, если для этого места есть своё меню. */
function contextAt(target, anchor) {
  if (!app.me || !store.db || target.closest('input, textarea, select, [contenteditable=true], .popover, .modal')) return false;
  const item = target.closest('[data-page]');
  if (item && store.page(item.dataset.page)) { pageMenu(anchor, item.dataset.page); return true; }
  if (!target.closest('.shell') || target.closest('a[href^=http], img, video')) return false;
  general(anchor);
  return true;
}

export function initNative() {
  // navigator.standalone есть только у Safari на iOS
  document.documentElement.classList.toggle('ios-app', navigator.standalone === true);
  addEventListener('contextmenu', (e) => {
    if (e.shiftKey || e.defaultPrevented) return;
    if (matchMedia('(pointer: coarse)').matches) return;
    if (contextAt(e.target, point(e.clientX, e.clientY))) e.preventDefault();
  });

  // долгое нажатие на пальцах (iOS не шлёт contextmenu)
  let timer; let start; let fired = false;
  const stop = () => clearTimeout(timer);
  addEventListener('touchstart', (e) => {
    fired = false; stop();
    const item = e.touches.length === 1 && e.target.closest('[data-page]');
    if (!item || e.target.closest('input, textarea, .ProseMirror, .tree')) return;
    start = e.touches[0];
    timer = setTimeout(() => { if (!store.page(item.dataset.page)) return; fired = true; navigator.vibrate?.(8); pageMenu(point(start.clientX, start.clientY), item.dataset.page); }, 450);
  }, { passive: true });
  addEventListener('touchmove', (e) => { const t = e.touches[0]; if (start && Math.hypot(t.clientX - start.clientX, t.clientY - start.clientY) > 10) stop(); }, { passive: true });
  addEventListener('touchcancel', stop, { passive: true });
  addEventListener('touchend', (e) => { stop(); if (fired) e.preventDefault(); }, { passive: false });
  addEventListener('click', (e) => { if (fired) { fired = false; e.preventDefault(); e.stopPropagation(); } }, true);

  // интерфейс не зумится; щипок и Ctrl+колесо меняют только размер контента
  let base = null;
  addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
  const spread = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  addEventListener('touchstart', (e) => { base = e.touches.length === 2 && e.target.closest('main') ? { d: spread(e.touches), z: zoom() } : null; }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (e.touches.length < 2) return;
    e.preventDefault(); stop();
    if (base) setZoom(base.z * (spread(e.touches) / base.d));
  }, { passive: false });
  addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); setZoom(zoom() - Math.sign(e.deltaY) * 0.05); }, { passive: false });
  addEventListener('dblclick', (e) => { if (matchMedia('(pointer: coarse)').matches) e.preventDefault(); }, { passive: false });
  // картинки и ссылки интерфейса не таскаются, как на веб-странице
  addEventListener('dragstart', (e) => { if (e.target.closest?.('.sidebar, .tabbar, .top, .logo, .avatar')) e.preventDefault(); });

  addEventListener('keydown', (e) => {
    if (!app.me) return;
    const mod = e.metaKey || e.ctrlKey;
    const typing = e.target.closest?.('input, textarea, [contenteditable=true]');
    if (mod && (e.code === 'KeyK' || e.code === 'KeyP')) { e.preventDefault(); app.palette(); }
    else if (mod && e.code === 'Backslash') { e.preventDefault(); document.body.classList.toggle('no-side'); }
    else if (mod && e.key === ',') { e.preventDefault(); go('#/settings'); }
    else if (mod && e.code === 'KeyJ') { e.preventDefault(); go('#/ai'); }
    else if (e.altKey && !mod && e.code === 'KeyN') { e.preventDefault(); newPage(); }
    else if (mod && (e.key === '=' || e.key === '+' || e.key === '-' || e.key === '0')) { e.preventDefault(); setZoom(e.key === '0' ? 1 : zoom() + (e.key === '-' ? -0.1 : 0.1)); }
    else if (mod && e.code === 'KeyS') { e.preventDefault(); if (!typing) toast('Всё сохраняется само'); store.kick(); }
  });

  let zt;
  addEventListener('wtn-zoom', () => { clearTimeout(zt); document.querySelectorAll('.zoom-hint').forEach((x) => x.remove()); const el = document.createElement('div'); el.className = 'zoom-hint'; el.textContent = `${Math.round(zoom() * 100)}%`; document.body.append(el); zt = setTimeout(() => el.remove(), 900); });

  // файлы можно бросить в любое место окна (кроме редактора — там они вставляются в текст)
  const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragover', (e) => { if (files(e) && !e.target.closest?.('.ProseMirror')) { e.preventDefault(); document.body.classList.add('dropping'); } });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  addEventListener('drop', (e) => {
    document.body.classList.remove('dropping');
    if (e.defaultPrevented || !files(e) || !app.me || e.target.closest?.('.ProseMirror')) return;
    e.preventDefault();
    const list = [...e.dataTransfer.files];
    if (canEdit()) guard(async () => { toast(`Импортировано: ${await importFiles(list)}`); app.paintSidebar(); });
  });
}
