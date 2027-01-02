import { h, menu, toast, ask, confirmBox, emojiPicker, pickFile, closePopovers, dismiss } from './ui.js';
import { icon, pIcon, pageIcon } from './icons.js';
import { api, store } from './store.js';
import { mountEditor } from './editor.js';
import { tree, reveal, initTreeDrag } from './sidetree.js';
import { subpages } from './subpages.js';
import { GRADIENTS } from './look.js';
import { renderDatabase, initDatabase, display, editValue, coverStyle, TYPES } from './database.js';
import { calendarView, fmtDate } from './calendar.js';
import { app, local, go, name, guard, canEdit, refreshMe, events } from './state.js';
import { applyLook, adoptPrefs, setPrefs, prefs, wallLayer, logo, avatar } from './look.js';
import { graphScreen } from './graph.js';
import { templateMenu, eventsDb, welcome } from './templates.js';
import { importFiles } from './io.js';
import { pageMenu } from './pageops.js';
import './offline.js';
import { initNative } from './native.js';
import { searchBox } from './search.js';
import { home } from './home.js';
import { aiScreen } from './aiview.js';
import { settings } from './settings.js';

const root = document.getElementById('app');
let cleanup = [];
const calState = { mode: 'days', cursor: new Date(), hidden: new Set() };
applyLook();
// свайп от левого края открывает меню, свайп влево закрывает
let swipeReady = false;
function swipes() {
  if (swipeReady) return; swipeReady = true;
  let x = null; let y = 0;
  addEventListener('touchstart', (e) => { const t = e.touches[0]; x = document.body.classList.contains('drawer') || t.clientX < 28 ? t.clientX : null; y = t.clientY; }, { passive: true });
  addEventListener('touchend', (e) => {
    if (x === null) return;
    const dx = e.changedTouches[0].clientX - x; const dy = e.changedTouches[0].clientY - y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) document.body.classList.toggle('drawer', dx > 0);
  }, { passive: true });
}

function watchUpdates() {
  if (!('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) toast('Вышло обновление', ['Обновить', () => location.reload()]); });
  navigator.serviceWorker.register('/sw.js').then((reg) => document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); }));
}

// «Поделиться» из другого приложения (Android и компы) прилетает параметрами в адресе
function shared() {
  const q = new URLSearchParams(location.search);
  const [title, text, url] = ['title', 'text', 'url'].map((k) => q.get(k) || '');
  if (!title && !text && !url) return;
  history.replaceState(null, '', `/${location.hash}`);
  if (!canEdit()) return;
  guard(async () => {
    const { setContent } = await import('./io.js');
    const { mdToHtml } = await import('./editor.js');
    const { safeHtml } = await import('./assistant.js');
    const id = store.create({ title: (title || text.split('\n')[0] || url).slice(0, 120) });
    await setContent(id, safeHtml([text, url].filter(Boolean).join('\n\n')) || mdToHtml(''));
    go(`#/p/${id}`);
  });
}

async function boot() {
  navigator.storage?.persist?.();
  try { app.me = await api('/api/me'); local.set('wtn-me', app.me); adoptPrefs(app.me.user.prefs); }
  catch (e) { if (e.status === 401) return authScreen(); app.me = local.get('wtn-me'); if (!app.me) return authScreen(); applyLook(); }
  if (!app.me.workspaces.length) return noWorkspace();
  await openWorkspace(app.me.workspaces.find((w) => w.id === local.get('wtn-ws')) || app.me.workspaces[0]);
  shared();
}

async function authScreen() {
  local.set('wtn-me', null);
  const cfg = await api('/api/config').catch(() => ({}));
  let register = cfg.empty || location.hash.startsWith('#/invite/');
  const draw = () => {
    // поле с всплывающей подписью
    const f = (n, type, label, extra = {}) => h('label.auth-field', {}, h('input', { name: n, type, placeholder: ' ', required: true, ...extra }), h('span', {}, label));
    const pass = f('password', 'password', register ? 'Пароль, от 8 символов' : 'Пароль', { autocomplete: register ? 'new-password' : 'current-password', minLength: register ? 8 : 1 });
    const secret = pass.querySelector('input');
    const eye = h('button.auth-eye', { type: 'button', onclick: () => { const show = secret.type === 'password'; secret.type = show ? 'text' : 'password'; eye.textContent = show ? 'Скрыть' : 'Показать'; } }, 'Показать');
    pass.append(eye);
    const meter = register ? h('div.auth-meter', {}, h('i')) : null;
    if (meter) secret.addEventListener('input', () => {
      const v = secret.value;
      meter.dataset.level = !v ? 0 : v.length < 8 ? 1 : (v.length >= 12) + /\d/.test(v) + /[^\p{L}\d]/u.test(v) >= 2 ? 3 : 2;
    });
    const tab = (value, label) => h('button', { type: 'button', class: register === value ? 'on' : '', onclick: () => { if (register !== value) { register = value; draw(); } } }, label);
    root.replaceChildren(h('div.auth.split', {}, wallLayer(),
      h('aside.auth-side', {}, h('h2', {}, 'Место, где мысли не теряются'), h('ul', {}, ['Заметки, базы и календарь', 'Помощник, который знает, где что лежит', 'Работает без сети на всех устройствах'].map((t) => h('li', {}, t))), h('p', {}, 'Say it loud and type it proud today!')),
      h('div.auth-card', {}, logo(), h('h1', {}, register ? 'Заведи своё место' : 'С возвращением'),
        h('div.auth-tabs', {}, tab(false, 'Вход'), tab(true, 'Регистрация')),
        h('form', { onsubmit: (e) => { e.preventDefault(); guard(async () => {
          const data = Object.fromEntries(new FormData(e.target));
          app.me = await api(register ? '/api/register' : '/api/login', { method: 'POST', json: data });
          local.set('wtn-me', app.me); if (!location.search) location.hash = '#/home'; await boot();
        }); } },
        register ? f('name', 'text', 'Как тебя звать', { autocomplete: 'name' }) : null,
        f('email', register ? 'email' : 'text', register ? 'Email' : 'Email или юзернейм', { autocomplete: 'username', autocapitalize: 'off' }),
        pass, meter,
        register && !cfg.empty ? f('invite', 'text', cfg.registration === 'open' ? 'Инвайт-код, если есть' : 'Инвайт-код', { value: location.hash.split('/invite/')[1] || '', required: cfg.registration !== 'open' }) : null,
        h('button.btn.primary.wide', {}, register ? 'Создать аккаунт' : 'Войти')),
        register ? h('p.auth-legal', {}, 'Создавая аккаунт, ты принимаешь ', h('a', { href: '/about/terms' }, 'условия'), ' и ', h('a', { href: '/about/privacy' }, 'политику конфиденциальности'), '.') : null,
        h('a.link', { href: '/about' }, 'Что такое masterplan'))));
  };
  draw();
}
function noWorkspace() {
  root.replaceChildren(h('div.auth', {}, wallLayer(), h('div.auth-card', {}, logo(), h('p', {}, 'У тебя нет ни одного воркспейса.'),
    h('button.btn.primary.wide', { onclick: newWorkspace }, 'Создать'), h('button.btn.wide', { onclick: joinWorkspace }, 'Войти по коду'))));
}
const newWorkspace = () => guard(async () => { const n = await ask('Название воркспейса'); if (!n) return; const r = await api('/api/workspaces', { method: 'POST', json: { name: n } }); refreshMe(r); await openWorkspace(app.me.workspaces.find((w) => w.id === r.id)); });
const joinWorkspace = () => guard(async () => { const code = await ask('Инвайт-код'); if (!code) return; const r = await api('/api/join', { method: 'POST', json: { code } }); refreshMe(r); await openWorkspace(app.me.workspaces.find((w) => w.id === r.id)); });

let shellOff = null;
async function openWorkspace(w, { blank = false } = {}) {
  app.ws = w; local.set('wtn-ws', w.id);
  teardown(); shellOff?.(); main = null;
  root.replaceChildren(h('div.splash', {}, logo()));
  await store.open(app.me.user.id, w);
  if (!store.pages.size && navigator.onLine) {
    // новое устройство: сначала забираем данные, и только потом решаем, пустой ли воркспейс
    for (let i = 0; i < 100 && (store.syncing || store.status !== 'ok'); i++) { if (!store.syncing && store.status !== 'syncing') await store.sync(); await new Promise((r) => setTimeout(r, 100)); if (store.status === 'offline') break; }
    if (!blank && !store.pages.size && store.status === 'ok' && w.role === 'owner') await welcome();
  }
  window.wtnMembers = local.get(`wtn-members-${w.id}`) || [{ id: app.me.user.id, name: app.me.user.name }];
  api(`/api/w/${w.id}/members`).then((m) => { window.wtnMembers = m; local.set(`wtn-members-${w.id}`, m); }).catch(() => {});
  shell();
}
let sidebar;
function paintSidebar() {
  if (!sidebar || !store.db) return;
  const scroll = sidebar.querySelector('.nav-scroll')?.scrollTop || 0;
  const u = app.me.user;
  const link = (hash, ic, label) => h(`a.nav-link${location.hash.startsWith(hash) ? '.on' : ''}`, { href: hash }, h('span.mi', {}, icon(ic)), label);
  const favs = store.all().filter((p) => p.fav && store.alive(p));
  sidebar.replaceChildren(
    h('button.ws-switch', { onclick: (e) => workspaceMenu(e.currentTarget) }, h('span.ws-icon', {}, app.ws.icon), h('span.ws-text', {}, h('b.ell', {}, app.ws.name), h('span.sync', { id: 'sync' })), h('span.muted', {}, icon('down'))),
    h('button.nav-link', { onclick: () => app.palette() }, h('span.mi', {}, icon('search')), 'Поиск'), link('#/home', 'home', 'Главная'), link('#/calendar', 'calendar', 'Календарь'), link('#/ai', 'ai', 'ИИ'), link('#/graph', 'graph', 'Граф'),
    h('div.nav-scroll', {},
      favs.length ? [h('div.nav-title', {}, 'Избранное'), favs.map((p) => h('a.nav-link', { href: `#/p/${p.id}`, 'data-page': p.id }, h('span.mi', {}, pageIcon(p)), h('span.ell', {}, name(p))))] : null,
      h('div.nav-title.tree-root', {}, 'Страницы'), h('div.tree', {}, tree()),
      canEdit() ? h('button.nav-link', { onclick: () => go(`#/p/${store.create()}`) }, h('span.mi', {}, icon('plus')), 'Новая страница') : null,
      canEdit() ? h('button.nav-link', { onclick: (e) => templateMenu(e.currentTarget) }, h('span.mi', {}, icon('template')), 'Шаблоны') : null,
      link('#/trash', 'trash', 'Корзина')),
    h('button.account', { onclick: (e) => accountMenu(e.currentTarget) }, avatar(u), h('span.ws-text', {}, h('b.ell', {}, u.name), h('small.ell.muted', {}, u.username ? `@${u.username}` : u.email)), h('span.muted', {}, icon('settings'))));
  sidebar.querySelector('.nav-scroll').scrollTop = scroll;
  paintStatus();
}
const patchWs = (json) => guard(async () => { refreshMe(await api(`/api/w/${app.ws.id}`, { method: 'PATCH', json })); paintSidebar(); });
function workspaceMenu(anchor) {
  const owner = store.role === 'owner';
  menu(anchor, [
    'Воркспейсы', ...app.me.workspaces.map((w) => [w.icon, `${w.name}${w.id === app.ws.id ? ' ✓' : ''}`, () => guard(() => openWorkspace(w))]), '-',
    owner ? ['edit', 'Переименовать', async () => { const n = await ask('Название', app.ws.name); if (n) patchWs({ name: n }); }] : null,
    owner ? ['smile', 'Сменить иконку', () => emojiPicker(anchor.isConnected ? anchor : sidebar, (i) => patchWs({ icon: i || '🏠' }))] : null,
    ['users', 'Участники и приглашения', () => go('#/settings/workspace')],
    ['refresh', 'Синхронизировать сейчас', () => store.kick()], '-',
    ['plus', 'Новый воркспейс', newWorkspace], ['key', 'Войти по коду', joinWorkspace],
  ]);
}
function accountMenu(anchor) {
  const theme = prefs().theme;
  menu(anchor, [
    app.me.user.email,
    ['user', 'Профиль', () => go('#/settings/profile')], ['palette', 'Обои и оформление', () => go('#/settings/look')], ['settings', 'Настройки', () => go('#/settings')], 'Тема',
    ...[['auto', 'auto', 'Как в системе'], ['light', 'sun', 'Светлая'], ['dark', 'moon', 'Тёмная']].map(([v, i, l]) => [i, `${l}${v === theme ? ' ✓' : ''}`, () => setPrefs({ theme: v })]),
    '-', ['logout', 'Выйти', logout],
  ]);
}
const statusText = () => ({ ok: 'Синхронизировано', syncing: 'Синхронизация…', offline: 'Офлайн, сохраняю тут', error: store.statusMsg || 'Ошибка синка' }[store.status]);
function paintStatus() {
  const el = document.getElementById('sync'); if (el) { el.textContent = statusText(); el.dataset.s = store.status; }
  document.body.classList.toggle('offline', store.status === 'offline');
}
addEventListener('wtn-status', paintStatus);
addEventListener('wtn-toobig', (e) => toast(`«${e.detail}» слишком большой для сервера и не загружен`));
addEventListener('wtn-logout', () => { if (app.me) { app.me = null; store.close(); teardown(); shellOff?.(); authScreen(); } });

async function logout() {
  await store.sync();
  if (await store.pendingCount() && !await confirmBox('Есть несинхронизированные правки, они пропадут. Всё равно выйти?', 'Выйти')) return;
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  await wipe();
}

/** Стираем всё, что лежало на устройстве, и возвращаемся ко входу. */
async function wipe() {
  const wss = app.me.workspaces; const uidMe = app.me.user.id;
  store.close(); teardown(); shellOff?.();
  wss.forEach((w) => indexedDB.deleteDatabase(`wtn-${uidMe}-${w.id}`));
  await window.caches?.delete('wtn-files');
  ['wtn-me', 'wtn-prefs', 'wtn-chats', 'wtn-chat', 'wtn-msgs', 'wtn-queries'].forEach((k) => localStorage.removeItem(k));
  app.me = null; app.ws = null; location.hash = ''; applyLook(); authScreen();
}

let main; let crumbs;
function shell() {
  sidebar = h('nav.sidebar');
  crumbs = h('div.crumbs');
  main = h('main');
  const drawer = () => document.body.classList.toggle('drawer');
  const toggle = () => (innerWidth > 760 ? document.body.classList.toggle('no-side') : drawer());
  const tab = (hash, ic, label) => h('a', { href: hash, title: label, 'data-hash': hash }, icon(ic), h('small', {}, label));
  root.replaceChildren(h('div.shell', {}, wallLayer(), sidebar, h('div.scrim', { onclick: drawer }),
    h('div.content', {}, h('header.top', {}, h('button.icon-btn.burger', { onclick: toggle, title: 'Меню' }, icon('menu')), crumbs), main),
    h('div.tabbar', {}, h('div.pill', {}, h('span.blob'), tab('#/home', 'home', 'Главная'), tab('#/search', 'search', 'Поиск'), tab('#/calendar', 'calendar', 'Календарь'), tab('#/ai', 'ai', 'ИИ')),
      h('button.fab', { title: 'Новая страница', onclick: () => { if (canEdit()) go(`#/p/${store.create()}`); } }, icon('edit')))));
  swipes();
  let timer;
  shellOff = store.on(() => { clearTimeout(timer); timer = setTimeout(paintSidebar, 120); });
  if (!location.hash || location.hash.startsWith('#/invite')) history.replaceState(null, '', `${location.search}#/home`);
  route();
}

function teardown() { cleanup.forEach((f) => f()); cleanup = []; closePopovers(); document.querySelectorAll('.modal-bg,.ai-float').forEach(dismiss); }
let routeNo = 0;
async function route() {
  if (!main || !app.me || !store.db) return;
  teardown();
  const my = ++routeNo;
  document.body.classList.remove('drawer');
  const [, view, id] = (location.hash || '#/home').split('/');
  if (view === 'new') { history.replaceState(null, '', canEdit() ? `#/p/${store.create()}` : '#/home'); return route(); }
  main.replaceChildren(); main.scrollTop = 0; main.className = `view-${view}`; crumbs.replaceChildren();
  const tabs = [...document.querySelectorAll('.tabbar a')];
  tabs.forEach((a) => a.classList.toggle('on', a.dataset.hash === `#/${view}`));
  const at = tabs.findIndex((a) => a.classList.contains('on'));
  const blob = document.querySelector('.blob');
  blob.style.transform = `translateX(${Math.max(0, at) * 100}%)`; blob.style.opacity = at < 0 ? 0 : 1;
  // анимация только при переходе, не на каждой перерисовке от синка
  if (view !== 'ai') { main.classList.remove('enter'); void main.offsetWidth; main.classList.add('enter'); clearTimeout(main.t); main.t = setTimeout(() => main.classList.remove('enter'), 600); }
  if (view === 'p') reveal(id);
  paintSidebar();
  const views = {
    p: () => pageView(id, my), home: () => home(main, cleanup), search, calendar, ai: () => aiScreen(main, crumbs, cleanup),
    settings: () => settings(main, crumbs, id), trash, graph: () => graphScreen(main, crumbs, cleanup, id),
  };
  await (views[view] || views.home)();
}
addEventListener('hashchange', route);
Object.assign(app, { openWorkspace, route, logout, wipe, paintSidebar, newWorkspace, joinWorkspace });

function search() {
  crumbs.append(h('div.path', {}, h('span.with-ic', {}, icon('search'), 'Поиск')));
  const box = searchBox();
  main.append(h('div.page.search-page', {}, box.el));
  box.input.focus();
}

async function pageView(id, my) {
  let page = store.page(id);
  if (!page) return main.append(h('div.empty', {}, 'Страницы нет. Возможно, ещё не приехала с сервера.'));
  if (page.type === 'database' && !page.views) { initDatabase(id); page = store.page(id); }
  const doc = await store.doc(`p:${id}`);
  if (my !== routeNo) return;
  const viewer = !canEdit();
  const locked = page.type !== 'database' && !!page.locked;
  const ro = viewer || locked;
  const relock = () => { const y = main.scrollTop; route().then(() => { main.scrollTop = y; }); };
  const head = h('div.page-head');
  const props = h('div.props');
  const title = h('textarea.title', { placeholder: 'Без названия', rows: 1, value: page.title, readOnly: ro, oninput: () => { grow(); store.update(id, { title: title.value.replace(/\n/g, ' ') }); }, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); body.querySelector('.ProseMirror')?.focus(); } } });
  const grow = () => { title.style.height = 'auto'; title.style.height = `${title.scrollHeight}px`; };
  const body = h('div.page-body');
  const subs = h('div.subpages');
  const comments = h('div.comments');
  const wrap = h(`div.page${page.type === 'database' || page.wide ? '.wide' : ''}`);
  const look = () => { const p = store.page(id); if (!p) return; wrap.classList.toggle('wide', p.type === 'database' || !!p.wide); wrap.classList.toggle('small-text', !!p.small); wrap.dataset.font = p.font || 'sans'; };
  const cover = h('div');
  const setCover = (a) => menu(a, ['Обложка', ...GRADIENTS.map((g, i) => [h('span.swatch', { style: `background:${g}` }), ['Графит', 'Бумага', 'Туман', 'Уголь', 'Ночь', 'Лён'][i], () => store.update(id, { cover: g })]), ['⬆️', 'Своя картинка', async () => { const [f] = await pickFile('image/*'); if (f) store.update(id, { cover: await store.addFile(f) }); }], ['✕', 'Убрать', () => store.update(id, { cover: '' })]]);
  const paint = () => {
    const p = store.page(id); if (!p) return;
    if (p.type !== 'database' && !!p.locked !== locked) return queueMicrotask(() => { if (my === routeNo) relock(); });
    look();
    cover.className = p.cover ? 'cover' : '';
    cover.style.cssText = p.cover ? coverStyle(p.cover) : '';
    head.replaceChildren(...[
      p.icon ? h('button.page-icon', { onclick: (e) => { if (!ro) emojiPicker(e.currentTarget, (icon) => store.update(id, { icon })); } }, p.icon) : null,
      ro ? '' : h('div.head-actions', {}, p.icon ? null : h('button', { onclick: (e) => emojiPicker(e.currentTarget, (icon) => store.update(id, { icon })) }, icon('smile'), 'Иконка'), h('button', { onclick: (e) => setCover(e.currentTarget) }, icon('image'), 'Обложка'))].filter(Boolean));
    if (document.activeElement !== title) { title.value = p.title; requestAnimationFrame(grow); }
    const db = store.page(p.parent);
    props.replaceChildren(...(db?.type === 'database' ? (db.props || []).map((pr) => h('div.prop', {}, h('span.muted', {}, `${TYPES[pr.type][0]} ${pr.name}`), h('button', { disabled: ro, onclick: (e) => editValue(e.currentTarget, id, pr, db.id) }, display(p, pr) || h('span.muted', {}, 'Пусто')))) : []));
    const chain = []; for (let x = p; x && chain.length < 8; x = x.parent ? store.page(x.parent) : null) chain.unshift(x);
    const actions = h('div.crumb-actions', {},
      h('button.icon-btn', { title: 'Избранное', class: p.fav ? 'faved' : '', onclick: () => store.update(id, { fav: !p.fav }) }, icon('star')),
      p.type === 'database' ? null : h('button.icon-btn.lock-btn', { title: locked ? 'Разблокировать' : 'Режим чтения', class: locked ? 'on' : '', 'aria-pressed': String(locked), onclick: () => { store.update(id, { locked: !locked }); toast(locked ? 'Можно редактировать' : 'Режим чтения: случайно не отредактируешь'); } }, icon(locked ? 'lock' : 'unlock')),
      h('button.icon-btn', { title: 'Действия', onclick: (e) => pageMenu(e.currentTarget, id, { open: false }) }, icon('dots')));
    // на телефоне — только текущая страница, по тапу список всего, что выше
    const here = h('button.here', { title: 'Где я', onclick: (e) => menu(e.currentTarget, ['Выше', ...chain.slice(0, -1).reverse().map((x) => [pIcon(x), name(x), () => go(`#/p/${x.id}`)]), ['home', 'Главная', () => go('#/home')]]) }, pageIcon(p), h('b.ell', {}, name(p)), h('span.muted', {}, icon('down')));
    crumbs.replaceChildren(h('div.path.full', {}, chain.map((x, i) => [i ? h('span.muted', {}, '/') : null, h('a', { href: `#/p/${x.id}`, 'data-page': x.id }, pageIcon(x), h('span.ell', {}, name(x)))])), here, viewer ? '' : actions);
  };
  wrap.append(head, title, props, body, page.type === 'database' ? '' : subs, page.type === 'database' ? '' : comments);
  main.append(cover, wrap);
  paint();
  cleanup.push(store.on(paint));
  if (page.type === 'database') { cleanup.push(renderDatabase(body, id)); return; }
  cleanup.push(subpages(subs, id));
  const editor = mountEditor(body, id, doc, ro);
  cleanup.push(editor.destroy);
  const bid = location.hash.split('/')[3];
  if (bid && /^\w+$/.test(bid)) setTimeout(() => { const el = body.querySelector(`[data-bid="${bid}"]`); el?.scrollIntoView({ block: 'center', behavior: 'smooth' }); el?.classList.add('flash'); setTimeout(() => el?.classList.remove('flash'), 1600); }, 250);
  // комментарии
  const list = doc.getArray('comments');
  const paintComments = () => {
    const input = h('input.field', { placeholder: 'Комментарий…' });
    comments.replaceChildren(h('div.nav-title', {}, 'Комментарии'), ...list.toArray().map((c, i) => h('div.comment', {}, h('b', {}, c.name), h('span.muted', {}, ` ${new Date(c.at).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`), viewer ? null : h('button.icon-btn', { title: 'Решено', onclick: () => list.delete(i, 1) }, '✓'), h('div', {}, c.text))),
      viewer ? '' : h('form', { onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) list.push([{ name: app.me.user.name, text: input.value.trim(), at: Date.now() }]); } }, input));
  };
  paintComments(); list.observe(paintComments); cleanup.push(() => list.unobserve(paintComments));
}
function calendar() {
  const host = h('div.cal-page');
  main.append(host);
  crumbs.append(h('div.path', {}, h('span.with-ic', {}, icon('calendar'), 'Календарь')));
  const draw = () => {
    const all = events();
    const sources = [...new Set(all.map((e) => e.db))].map((id) => store.page(id));
    host.replaceChildren(
      h('div.sources', {}, sources.map((s) => h('label.tag', {}, h('input', { type: 'checkbox', checked: !calState.hidden.has(s.id), onchange: () => { if (!calState.hidden.delete(s.id)) calState.hidden.add(s.id); draw(); } }), ` ${name(s)}`))),
      calendarView(all.filter((e) => !calState.hidden.has(e.db)), calState, { rerender: draw, onMove: canEdit() ? (i, when) => i.move(when) : null, onOpen: (id) => go(`#/p/${id}`), onCreate: (start) => guard(async () => {
        if (!canEdit()) return;
        const title = await ask(`Событие · ${fmtDate(start)}`, '', 'Название');
        if (title) store.create({ parent: eventsDb(), title, 'p:when': { start } });
      }) }));
  };
  draw();
  cleanup.push(store.on(draw));
}

function trash() {
  crumbs.append(h('div.path', {}, h('span.with-ic', {}, icon('trash'), 'Корзина')));
  const host = h('div.page'); main.append(host);
  const draw = () => {
    const list = store.all().filter((p) => p.trashed).sort((a, b) => b.trashed - a.trashed);
    host.replaceChildren(h('h1', {}, 'Корзина'), h('div.list', {}, list.map((p) => h('div.list-row', {}, h('a.with-ic', { href: `#/p/${p.id}` }, pageIcon(p), name(p)), h('span.row', {},
      h('button.btn', { onclick: () => store.update(p.id, { trashed: 0, ...(p.parent && !(store.page(p.parent) && store.alive(store.page(p.parent))) ? { parent: null } : {}) }) }, 'Вернуть'),
      h('button.btn.danger', { onclick: async () => { if (await confirmBox('Удалить навсегда вместе с подстраницами?', 'Удалить')) store.destroy(p.id); } }, 'Удалить'))))), list.length ? '' : h('div.empty', {}, 'Пусто'));
  };
  draw(); cleanup.push(store.on(draw));
}


initNative();
initTreeDrag();
watchUpdates();
boot().catch((e) => { console.error(e); root.textContent = `Не завелось: ${e.message}`; });
