import { offline, offlineOn, setOffline, warm } from './offline.js';
// Настройки: разделы слева (на телефоне — список, как в iOS), профиль с аватаркой и карточкой.
import { store, api } from './store.js';
import { h, menu, modal, toast, ask, confirmBox, emojiPicker, pickFile, form } from './ui.js';
import { icon } from './icons.js';
import { app, go, guard, refreshMe } from './state.js';
import { prefs, setPrefs, WALLS, zoom, setZoom, avatar, logo, applyLook } from './look.js';
import { exportZip, exportBackup, importFiles } from './io.js';
import { install, installPrompt, standalone } from './native.js';

const SECTIONS = [['profile', 'user', 'Профиль', 'Имя, юзернейм, аватарка, о себе'], ['security', 'lock', 'Безопасность', 'Пароль и устройства'], ['look', 'palette', 'Оформление', 'Тема, обои, размер текста'],
  ['workspace', 'users', 'Воркспейс', 'Название и участники'], ['ai', 'ai', 'ИИ', 'Провайдер, ключ и модель'], ['data', 'data', 'Данные', 'Импорт и экспорт'], ['app', 'phone', 'Приложение', 'Установка и клавиши']];

const card = (title, ...kids) => h('section.card-box', {}, title ? h('h3', {}, title) : null, ...kids);
const field = (label, input) => h('label.form-row', {}, h('span', {}, label), input);
const input = (name, value = '', extra = {}) => h('input.field', { name, value, ...extra });
const values = (formEl) => Object.fromEntries(new FormData(formEl));
const patchMe = async (json) => { refreshMe(await api('/api/me', { method: 'PATCH', json })); app.paintSidebar(); };

/** Ужимаем картинку в браузере: и трафик меньше, и HEIC с айфона превращается в обычный JPEG. */
async function shrink(file, max, square) {
  if (file.type === 'image/gif') return file;
  const img = await createImageBitmap(file).catch(() => { throw new Error('Не смог прочитать картинку'); });
  const side = Math.min(img.width, img.height);
  const [sw, sh] = square ? [side, side] : [img.width, img.height];
  const k = Math.min(1, max / Math.max(sw, sh));
  const canvas = h('canvas', { width: Math.round(sw * k), height: Math.round(sh * k) });
  canvas.getContext('2d').drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
  return new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.86));
}
async function upload(kind, max, square) {
  const [file] = await pickFile('image/*');
  if (!file) return false;
  const blob = await shrink(file, max, square);
  refreshMe(await api(`/api/me/${kind}`, { method: 'PUT', body: blob, headers: { 'Content-Type': blob.type } }));
  return true;
}

function profile(body, redraw) {
  const u = app.me.user; const c = u.profile || {};
  const f = h('form', { onsubmit: (e) => { e.preventDefault(); guard(async () => {
    const v = values(f);
    const json = { name: v.name, username: v.username, profile: v };
    if (v.email.trim().toLowerCase() !== u.email) {
      const r = await form('Подтверди смену email', [{ name: 'password', type: 'password', placeholder: 'Текущий пароль' }]);
      if (!r?.password) return;
      Object.assign(json, { email: v.email, password: r.password });
    }
    await patchMe(json); toast('Профиль сохранён'); redraw();
  }); } },
  card('Основное',
    field('Имя', input('name', u.name, { required: true, autocomplete: 'name' })),
    field('Юзернейм', input('username', u.username || '', { placeholder: 'northling', autocapitalize: 'off', spellcheck: false })),
    field('Email', input('email', u.email, { type: 'email', required: true }))),
  card('Карточка', h('p.muted', {}, 'Её видят участники твоих воркспейсов, а ИИ учитывает, кто ты.'),
    field('Кто ты', input('job', c.job, { placeholder: 'Разработчик, студент, музыкант…' })),
    field('Организация', input('company', c.company)),
    field('Город', input('city', c.city)),
    field('Сайт', input('website', c.website, { placeholder: 'https://…' })),
    field('Телефон', input('phone', c.phone, { type: 'tel' })),
    field('О себе', h('textarea.field', { name: 'about', rows: 4, value: c.about || '' }))),
  h('button.btn.primary.save', {}, 'Сохранить'));
  body.append(h('div.profile-head', {},
    h('button.avatar-edit', { title: 'Сменить аватарку', onclick: () => guard(async () => { if (await upload('avatar', 512, true)) { app.paintSidebar(); redraw(); } }) }, avatar(u, '.huge'), h('span', {}, icon('image'))),
    h('div', {}, h('b', {}, u.name), h('p.muted', {}, u.username ? `@${u.username}` : u.email),
      u.avatar ? h('button.link', { onclick: () => guard(async () => { refreshMe(await api('/api/me/avatar', { method: 'DELETE' })); app.paintSidebar(); redraw(); }) }, 'Убрать аватарку') : null)), f);
}

function security(body) {
  const f = h('form', { onsubmit: (e) => { e.preventDefault(); guard(async () => {
    const v = values(f);
    if (v.next !== v.again) throw new Error('Новые пароли не совпадают');
    await api('/api/me/password', { method: 'POST', json: v }); f.reset(); toast('Пароль сменён, остальные устройства разлогинены');
  }); } },
  card('Смена пароля',
    field('Текущий', input('current', '', { type: 'password', required: true, autocomplete: 'current-password' })),
    field('Новый', input('next', '', { type: 'password', required: true, minLength: 8, autocomplete: 'new-password' })),
    field('Ещё раз', input('again', '', { type: 'password', required: true, minLength: 8, autocomplete: 'new-password' })),
    h('button.btn.primary', {}, 'Сменить пароль')));
  body.append(f, card('Сеансы', h('p.muted', {}, 'Забыл выйти на чужом компе? Выкинь всех, кроме этого устройства.'),
    h('div.row', {}, h('button.btn', { onclick: () => guard(async () => { await api('/api/me/logout-others', { method: 'POST' }); toast('Остальные устройства разлогинены'); }) }, 'Выйти на других устройствах'),
      h('button.btn.danger', { onclick: () => app.logout() }, 'Выйти здесь'))), removeAccount());
}

function removeAccount() {
  const f = h('form', { onsubmit: (e) => { e.preventDefault(); guard(async () => {
    if (!await confirmBox('Удалить аккаунт насовсем? Личные воркспейсы, страницы, файлы и чаты пропадут без возможности вернуть.', 'Удалить')) return;
    await api('/api/me/delete', { method: 'POST', json: values(f) });
    await app.wipe();
    toast('Аккаунт удалён');
  }); } },
  field('Пароль', input('password', '', { type: 'password', required: true, autocomplete: 'current-password' })),
  h('button.btn.danger', {}, 'Удалить аккаунт'));
  return card('Удаление аккаунта', h('p.muted', {}, 'Всё личное удаляется сразу и навсегда. Общие воркспейсы останутся участникам. Сначала забери, что нужно, в разделе «Данные».'), f);
}

function look(body, redraw) {
  const p = prefs(); const u = app.me.user;
  const set = (patch) => { setPrefs(patch); redraw(); };
  const dim = h('input', { type: 'range', min: 20, max: 95, value: p.dim, oninput: () => setPrefs({ dim: +dim.value }) });
  const size = h('input', { type: 'range', min: 80, max: 200, step: 5, value: Math.round(zoom() * 100), oninput: () => setZoom(size.value / 100) });
  body.append(
    card('Тема', h('div.seg.wide', {}, [['auto', 'auto', 'Как в системе'], ['light', 'sun', 'Светлая'], ['dark', 'moon', 'Тёмная']].map(([v, ic, l]) => h(`button${p.theme === v ? '.on' : ''}`, { onclick: () => set({ theme: v }) }, icon(ic), l)))),
    card('Обои', h('p.muted', {}, 'Монохромные узоры подстраиваются под тему.'),
      h('div.walls', {}, WALLS.map(([v, l]) => h(`button.wall-card${p.wall === v ? '.active' : ''}`, { onclick: () => set({ wall: v }) }, h(`span.pat.pat-${v}`), l)),
        u.wallpaper ? h(`button.wall-card${p.wall === 'custom' ? '.active' : ''}`, { onclick: () => set({ wall: 'custom' }) }, h('span.pat', { style: `background:url("${u.wallpaper}") center/cover` }), 'Свои') : null),
      h('div.row', {}, h('button.btn.primary', { onclick: () => guard(async () => { if (await upload('wallpaper', 2560)) set({ wall: 'custom' }); }) }, icon('upload'), u.wallpaper ? 'Заменить картинку' : 'Загрузить свои обои'),
        u.wallpaper ? h('button.btn', { onclick: () => guard(async () => { refreshMe(await api('/api/me/wallpaper', { method: 'DELETE' })); set({ wall: 'dots' }); }) }, 'Удалить') : null),
      p.wall === 'custom' ? field('Затемнение под текстом', dim) : null),
    card('Размер контента', h('p.muted', {}, 'То же самое делает щипок на телефоне и ⌘ плюс/минус на компе. Интерфейс не меняется.'), size,
      h('button.link', { onclick: () => { setZoom(1); redraw(); } }, 'Вернуть 100%')));
}

async function workspace(body, redraw) {
  const ws = app.ws; const owner = store.role === 'owner';
  const patch = (json) => guard(async () => { refreshMe(await api(`/api/w/${ws.id}`, { method: 'PATCH', json })); app.paintSidebar(); redraw(); });
  const members = h('div');
  body.append(card('Этот воркспейс',
    h('div.ws-head', {}, h('button.ws-icon.big', { disabled: !owner, title: 'Сменить иконку', onclick: (e) => emojiPicker(e.currentTarget, (i) => patch({ icon: i || '🏠' })) }, ws.icon), h('b', {}, ws.name),
      owner ? h('button.btn', { onclick: async () => { const n = await ask('Название', ws.name); if (n) patch({ name: n }); } }, 'Переименовать') : null)),
  card('Участники', members),
  card('Другие воркспейсы', h('div.row', {},
    h('button.btn', { onclick: () => app.newWorkspace() }, 'Новый воркспейс'), h('button.btn', { onclick: () => app.joinWorkspace() }, 'Войти по коду'),
    owner && app.me.workspaces.length > 1 ? h('button.btn.danger', { onclick: () => guard(async () => { if (await ask(`Введи «${ws.name}», чтобы удалить навсегда`) !== ws.name) return; refreshMe(await api(`/api/w/${ws.id}`, { method: 'DELETE' })); await app.openWorkspace(app.me.workspaces[0]); }) }, 'Удалить этот') : null)));
  try {
    const list = await api(`/api/w/${ws.id}/members`);
    const roles = { owner: 'Владелец', editor: 'Редактор', viewer: 'Читатель' };
    members.replaceChildren(...list.map((m) => h('div.member', {}, avatar(m),
      h('button.row-text', { onclick: () => modal(m.name, [h('div.profile-head', {}, avatar(m, '.huge'), h('div', {}, h('b', {}, m.name), h('p.muted', {}, m.username ? `@${m.username}` : ''))), ...[['job', 'Кто'], ['company', 'Организация'], ['city', 'Город'], ['website', 'Сайт'], ['phone', 'Телефон'], ['about', 'О себе']].filter(([k]) => m.profile?.[k]).map(([k, l]) => h('p', {}, h('span.muted', {}, `${l}: `), m.profile[k]))]) },
        h('b.ell', {}, m.name), h('small', {}, roles[m.role])),
      owner && m.role !== 'owner' ? h('button.icon-btn', { title: 'Убрать', onclick: () => guard(async () => { if (!await confirmBox(`Убрать ${m.name} из воркспейса?`, 'Убрать')) return; await api(`/api/w/${ws.id}/members/${m.id}`, { method: 'DELETE' }); redraw(); }) }, icon('close')) : null)),
    ...(owner ? [h('div.row', {}, ['editor', 'viewer'].map((role) => h('button.btn', { onclick: () => guard(async () => { const { code } = await api(`/api/w/${ws.id}/invite`, { method: 'POST', json: { role } }); modal('Инвайт на 7 дней, одноразовый', [h('input.field', { readOnly: true, value: `${location.origin}/#/invite/${code}` }), h('p.muted', {}, `Новому человеку — ссылку. Кто уже зарегистрирован — код: ${code}`)]); }) }, role === 'editor' ? 'Пригласить редактора' : 'Пригласить читателя')))] : []));
  } catch { members.replaceChildren(h('p.muted', {}, 'Нужна сеть')); }
}

async function ai(body) {
  const box = card('Подключение', h('p.muted', {}, 'Загружаю…'));
  body.append(box);
  try {
    const s = await api('/api/ai/settings');
    const provider = h('select.field', {}, [['anthropic', 'Claude (Anthropic)'], ['openai', 'OpenAI'], ['gemini', 'Google Gemini'], ['openrouter', 'OpenRouter'], ['groq', 'Groq'], ...(app.me.user.admin ? [['custom', 'Свой OpenAI-совместимый (Ollama и т.п.)']] : [])].map(([v, l]) => h('option', { value: v, selected: v === (s.provider || 'anthropic') }, l)));
    const key = h('input.field', { type: 'password', placeholder: s.hasKey ? '•••• ключ сохранён' : 'API-ключ', autocomplete: 'off' });
    const model = h('input.field', { placeholder: 'Модель (для Claude можно пусто)', value: s.model || '' });
    model.setAttribute('list', 'models');
    const list = h('datalist', { id: 'models' });
    const url = app.me.user.admin ? h('input.field', { placeholder: 'Base URL для своего, напр. http://localhost:11434/v1', value: s.baseUrl || '' }) : null;
    const save = () => api('/api/ai/settings', { method: 'POST', json: { provider: provider.value, model: model.value.trim(), apiKey: key.value.trim(), baseUrl: url?.value.trim() } });
    box.replaceChildren(h('h3', {}, 'Подключение'), h('p.muted', {}, s.serverDefault ? 'На сервере есть общий ключ; свой ниже перебьёт его.' : 'Вставь свой ключ — он хранится на сервере и в браузер не возвращается.'),
      field('Провайдер', provider), field('Ключ', key), field('Модель', model), list, url ? field('Base URL', url) : '',
      h('div.row', {}, h('button.btn.primary', { onclick: () => guard(async () => { await save(); toast('Сохранено'); }) }, 'Сохранить'),
        h('button.btn', { onclick: () => guard(async () => { await save(); const ids = await api('/api/ai/models'); list.replaceChildren(...ids.map((id) => h('option', { value: id }))); menu(model, ids.slice(0, 80).map((id) => ['chevron', id, () => { model.value = id; }])); }) }, 'Список моделей')));
  } catch { box.replaceChildren(h('h3', {}, 'Подключение'), h('p.muted', {}, 'Нужна сеть')); }
}

function offlineCard() {
  const status = h('p.muted', {});
  const button = h('button.btn', { onclick: () => { setOffline(!offlineOn()); paint(); } });
  const paint = () => {
    button.textContent = offlineOn() ? 'Выключить на этом устройстве' : 'Включить';
    status.textContent = !offlineOn() ? 'Без сети откроются только те файлы, что ты уже смотрел.'
      : `Все картинки и вложения скачиваются заранее. Сейчас на устройстве ${offline.have} из ${offline.total}, всего ${(offline.bytes / 1048576).toFixed(1)} МБ.`;
  };
  const live = () => (button.isConnected ? paint() : removeEventListener('wtn-offline', live));
  addEventListener('wtn-offline', live);
  paint(); warm(true);
  return card('Офлайн', status, button);
}

function data(body) {
  body.append(
    card('Импорт', h('p.muted', {}, 'Markdown, HTML, TXT, CSV, ZIP (экспорт Notion «Markdown & CSV») и бэкап .json. Файлы можно просто перетащить в окно.'),
      h('button.btn.primary', { onclick: () => guard(async () => { const files = await pickFile('.md,.markdown,.txt,.html,.htm,.csv,.zip,.json', true); toast('Импортирую…'); toast(`Импортировано: ${await importFiles(files)}`); app.paintSidebar(); }) }, 'Выбрать файлы')),
    offlineCard(),
    card('Экспорт', h('p.muted', {}, 'Твои данные — твои. Забирай когда хочешь.'), h('div.row', {}, h('button.btn', { onclick: () => guard(exportZip) }, 'Markdown + CSV (.zip)'), h('button.btn', { onclick: () => guard(exportBackup) }, 'Полный бэкап (.json)'))));
}

function about(body, redraw) {
  const mac = /Mac|iP/.test(navigator.platform); const mod = mac ? '⌘' : 'Ctrl';
  body.append(
    card('Установка', standalone() ? h('p', {}, 'Уже установлено, красота.') : installPrompt ? h('button.btn.primary', { onclick: () => guard(async () => { await install(); redraw(); }) }, 'Установить приложение')
      : h('p.muted', {}, 'iPhone: Safari → «Поделиться» → «На экран „Домой“». Комп: значок установки в адресной строке Chrome или Edge; в Safari — «Файл» → «Добавить в Dock».')),
    card('Клавиши', h('div.keys', {}, [[`${mod} K`, 'Поиск'], [`${mod} J`, 'ИИ'], [`${mod} \\`, 'Боковая панель'], [`${mod} ,`, 'Настройки'], ['Alt N', 'Новая страница'], [`${mod} + / −`, 'Размер контента'], ['Правый клик', 'Меню (с Shift — браузерное)'], ['/', 'Блоки'], ['@', 'Люди, даты, страницы'], ['[[', 'Ссылка на страницу']].map(([k, v]) => h('div', {}, h('kbd', {}, k), h('span', {}, v))))),
    card(null, h('div.about-app', {}, logo(), h('p', {}, 'Say it loud and type it proud today!'), h('button.btn', { onclick: () => guard(async () => { await (await navigator.serviceWorker?.getRegistration())?.update(); toast('Проверил. Если есть новая версия, сейчас предложит обновиться'); }) }, 'Проверить обновление'), h('p.muted', {}, 'Бесплатное приложение с закрытым исходным кодом.'))));
  applyLook();
}

const views = { profile, security, look, workspace, ai, data, app: about };

export function settings(main, crumbs, section) {
  const narrow = innerWidth <= 760;
  const current = views[section] ? section : narrow ? null : 'profile';
  const title = SECTIONS.find(([k]) => k === current)?.[2] || 'Настройки';
  crumbs.append(h('div.path', {}, narrow && current ? h('a.with-ic', { href: '#/settings' }, icon('left'), 'Настройки') : h('span.with-ic', {}, icon('settings'), 'Настройки')));
  const u = app.me.user;
  const nav = h('nav.settings-nav', {},
    narrow ? h('a.me-card', { href: '#/settings/profile' }, avatar(u), h('span.row-text', {}, h('b.ell', {}, u.name), h('small.ell', {}, u.username ? `@${u.username}` : u.email)), icon('chevron')) : null,
    SECTIONS.map(([k, ic, label, hint]) => h(`a${k === current ? '.on' : ''}`, { href: `#/settings/${k}` }, h('span.tile', {}, icon(ic)), h('span.row-text', {}, h('b', {}, label), h('small', {}, hint)))));
  const body = h('div.settings-body');
  const draw = () => { const top = main.scrollTop; body.replaceChildren(h('h1', {}, title)); views[current](body, draw); main.scrollTop = top; };
  main.append(h('div.settings', {}, narrow && current ? null : nav, current ? body : null));
  if (current) draw();
}
