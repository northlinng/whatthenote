import { openHistory } from './history.js';
// Действия над страницей: одно меню и для «⋯», и для правого клика, и для долгого нажатия.
import { store } from './store.js';
import { menu, modal, toast, ask, pickFile, h, uid } from './ui.js';
import { SUB_MODES } from './subpages.js';
import { pIcon } from './icons.js';
import { app, go, name, guard, canEdit } from './state.js';
import { exportPage, importFiles, getContent, getRaw, setContent } from './io.js';
import { saveTemplate } from './templates.js';
import { linkify } from './links.js';

export const inside = (x, id) => { for (let i = 0; x && i < 50; i++, x = x.parent ? store.page(x.parent) : null) if (x.id === id) return true; return false; };

export async function duplicate(id, parent, top = true) {
  const { id: _, ...meta } = store.page(id);
  const copy = store.create({ ...meta, ...(parent ? { parent } : {}), title: top ? `${meta.title} (копия)` : meta.title, order: meta.order + (top ? 1 : 0), created: Date.now(), sys: '' });
  if (meta.type !== 'database') await setContent(copy, await getRaw(id));
  for (const k of store.children(id)) await duplicate(k.id, copy, false);
  return copy;
}

export async function copyText(text, done = 'Скопировано') {
  try { await navigator.clipboard.writeText(text); toast(done); } catch { ask(done, text); }
}

export function trashPage(id) {
  store.update(id, { trashed: Date.now() });
  if (location.hash.split('/')[2] === id) go('#/home');
  toast(`«${name(store.page(id))}» в корзине`, ['Вернуть', () => store.update(id, { trashed: 0 })]);
}

export function pageMenu(anchor, id, { open = true } = {}) {
  const p = store.page(id); if (!p) return;
  const db = p.type === 'database';
  const edit = canEdit();
  menu(anchor, [
    open ? ['external', 'Открыть', () => go(`#/p/${id}`)] : null,
    open ? ['external', 'Открыть в новой вкладке', () => window.open(`/#/p/${id}`, '_blank', 'noopener')] : null,
    ['star', p.fav ? 'Убрать из избранного' : 'В избранное', () => store.update(id, { fav: !p.fav })],
    ['link', 'Копировать ссылку', () => copyText(`${location.origin}/#/p/${id}`, 'Ссылка скопирована')],
    db || !edit ? null : [p.locked ? 'unlock' : 'lock', p.locked ? 'Разблокировать' : 'Режим чтения', () => store.update(id, { locked: !p.locked })],
    db || !edit ? null : ['template', 'Сохранить как шаблон', () => guard(async () => {
      const label = await ask('Название шаблона', p.title); if (!label) return;
      await saveTemplate(id, label);
      toast('Шаблон сохранён: он в «Шаблонах» и на главной');
    })],
    edit && !p.locked ? ['edit', 'Переименовать', async () => { const t = await ask('Название', p.title); if (t !== null) store.update(id, { title: t }); }] : null,
    edit ? ['plus', 'Добавить подстраницу', () => go(`#/p/${store.create({ parent: id })}`)] : null,
    edit ? ['copy', 'Дублировать', () => guard(async () => go(`#/p/${await duplicate(id)}`))] : null,
    edit ? ['move', 'Переместить в…', () => menu(anchor, ['Куда', ['home', 'В корень', () => store.update(id, { parent: null })], ...store.all().filter((x) => store.alive(x) && !inside(x, id) && store.page(x.parent)?.type !== 'database').slice(0, 80).map((x) => [pIcon(x), name(x), () => store.update(id, { parent: x.id })])])] : null,
    db || !edit ? null : ['link', 'Оживить [ссылки] в тексте', () => guard(async () => { const n = await linkify(id); toast(n ? `Ожило ссылок: ${n}` : 'Нечего оживлять: страниц с такими названиями нет'); })],
    db ? null : ['clock', 'История версий', () => openHistory(id)],
    ['graph', 'Показать на графе', () => go(`#/graph/${id}`)],
    ['ai', 'Спросить ИИ про это', () => { sessionStorage.setItem('wtn-about', id); go('#/ai'); }],
    '-',
    edit ? ['wide', p.wide ? 'Узкая страница' : 'Широкая страница', () => store.update(id, { wide: !p.wide })] : null,
    db || !edit ? null : ['text', 'Шрифт…', () => menu(anchor, ['Шрифт страницы', ...[['', 'sans', 'Обычный'], ['serif', 'serif', 'С засечками'], ['mono', 'mono', 'Моно']].map(([v, k, l]) => [h(`span.font-${k}`, {}, 'Ag'), `${l}${(p.font || '') === v ? ' ✓' : ''}`, () => store.update(id, { font: v })])])],
    db || !edit ? null : ['text', p.small ? 'Обычный размер текста' : 'Мелкий текст', () => store.update(id, { small: !p.small })],
    db ? null : ['filter', 'Счётчик слов', () => guard(async () => { const { text } = await getContent(id); const words = text.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu)?.length || 0; modal('Статистика страницы', h('p', {}, `Слов: ${words}`, h('br'), `Символов: ${text.replace(/\n/g, '').length}`, h('br'), `Изменена: ${new Date(p.updated).toLocaleString('ru')}`)); })],
    !edit || store.page(p.parent)?.type !== 'database' ? null : ['template', 'Сохранить как шаблон базы', () => guard(async () => {
      const label = await ask('Название шаблона', p.title); if (!label) return;
      const values = Object.fromEntries(Object.entries(p).filter(([k]) => k.startsWith('p:')));
      const tpl = { id: uid(), name: label, icon: p.icon, content: await getRaw(id), values };
      store.update(p.parent, { templates: [...(store.page(p.parent).templates || []), tpl] });
      toast('Шаблон сохранён, он у кнопки «Создать»');
    })],
    db || !edit || !store.children(id).length ? null : ['list', 'Подстраницы…', () => menu(anchor, ['Как показывать', ...SUB_MODES.map(([v, l]) => ['list', `${l}${(p.sub || 'list') === v ? ' ✓' : ''}`, () => store.update(id, { sub: v })])])],
    ['download', db ? 'Экспорт CSV' : 'Экспорт Markdown', () => exportPage(id, 'md')],
    db ? null : ['download', 'Экспорт HTML', () => exportPage(id, 'html')],
    ['print', 'Печать / PDF', async () => { if (location.hash.split('/')[2] !== id) { go(`#/p/${id}`); await new Promise((r) => setTimeout(r, 500)); } print(); }],
    db || !edit ? null : ['upload', 'Импорт внутрь', () => guard(async () => { toast(`Импортировано: ${await importFiles(await pickFile('.md,.txt,.html,.csv,.zip,.json', true), id)}`); app.paintSidebar(); })],
    edit ? ['trash', 'В корзину', () => trashPage(id)] : null,
  ]);
}
