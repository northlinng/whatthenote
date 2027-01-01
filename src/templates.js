import { store } from './store.js';
import { uid, menu } from './ui.js';
import { go, guard } from './state.js';
import { setContent, getRaw } from './io.js';
import { statusOptions, option } from './database.js';
import { mdToHtml } from './editor.js';

async function page(title, icon, md, data = {}) {
  const id = store.create({ title, icon, ...data });
  await setContent(id, mdToHtml(md));
  return id;
}
function database(title, icon, props, views, data = {}) {
  return store.create({ title, icon, type: 'database', props, views: views.map((v) => ({ id: uid(), ...v })), ...data });
}
export function tasksDb(data) {
  const status = { id: uid(), name: 'Статус', type: 'status', options: statusOptions() };
  const prio = { id: uid(), name: 'Приоритет', type: 'select', options: [option('Низкий', 0), option('Средний', 3), option('Высокий', 4)] };
  return database('Задачи', '✅', [status, prio, { id: uid(), name: 'Срок', type: 'date' }],
    [{ name: 'Доска', type: 'board', group: status.id }, { name: 'Таблица', type: 'table' }, { name: 'Календарь', type: 'calendar' }], data);
}
export function eventsDb() {
  const found = store.all().find((p) => p.sys === 'events' && store.alive(p));
  if (found) return found.id;
  return database('Календарь', '📅', [{ id: 'when', name: 'Когда', type: 'date' }], [{ name: 'Календарь', type: 'calendar' }, { name: 'Таблица', type: 'table' }], { sys: 'events' });
}
export const TEMPLATES = [
  ['📝', 'Заметки со встречи', () => page('Встреча', '📝', '## Участники\n\n- \n\n## Повестка\n\n- \n\n## Решения\n\n- \n\n## Задачи\n\n- [ ] ')],
  ['📓', 'Дневник', () => page(new Date().toLocaleDateString('ru', { day: 'numeric', month: 'long' }), '📓', '## Что было\n\n\n## Что понравилось\n\n\n## План на завтра\n\n- [ ] ')],
  ['🚀', 'Проект', () => page('Новый проект', '🚀', '## Зачем\n\n\n## Что делаем\n\n- [ ] MVP\n- [ ] Релиз\n\n## Ссылки\n\n- ')],
  ['✅', 'Трекер задач', async () => tasksDb()],
  ['📚', 'Читательский список', async () => database('Читать / смотреть', '📚', [{ id: uid(), name: 'Тип', type: 'select', options: [option('Книга', 1), option('Фильм', 5), option('Статья', 2)] }, { id: uid(), name: 'Ссылка', type: 'url' }, { id: uid(), name: 'Готово', type: 'check' }], [{ name: 'Галерея', type: 'gallery' }, { name: 'Таблица', type: 'table' }])],
];
// Свои шаблоны лежат в воркспейсе и синхронизируются вместе с ним
const mine = () => store.root.getMap('templates');
export const ownTemplates = () => [...mine().entries()].sort((a, b) => a[1].name.localeCompare(b[1].name, 'ru'));
export async function saveTemplate(pageId, label) {
  const p = store.page(pageId);
  const { icon, cover, font, wide, small } = p;
  mine().set(uid(), { name: label, icon, cover, font, wide, small, content: await getRaw(pageId) });
}
export const allTemplates = () => [...TEMPLATES, ...ownTemplates().map(([, t]) => [t.icon || '📄', t.name, async () => {
  const { name: title, content, ...look } = t;
  const id = store.create({ title, ...Object.fromEntries(Object.entries(look).filter(([, v]) => v !== undefined)) });
  await setContent(id, content);
  return id;
}])];
export function templateMenu(anchor) {
  const own = ownTemplates();
  menu(anchor, ['Шаблоны', ...allTemplates().map(([i, l, make]) => [i, l, () => guard(async () => go(`#/p/${await make()}`))]),
    own.length ? '-' : null,
    own.length ? ['trash', 'Удалить свой шаблон…', () => menu(anchor, ['Какой удалить', ...own.map(([k, t]) => ['trash', t.name, () => mine().delete(k)])])] : null]);
}
export async function welcome() {
  const home = await page('Старт', '🏠', `Это твой **masterplan**

- [ ] Напечатай \`/\` на пустой строке — там все блоки
- [ ] Выдели текст — форматирование и ИИ
- [ ] Выключи интернет и продолжай писать
- [ ] Добавь на экран «Домой»: Safari → Поделиться → На экран «Домой»

## Дальше

Правый клик (на телефоне долгое нажатие) открывает меню почти везде. ⌘K — поиск. Импорт из Notion и ключ ИИ — в «Настройках».`);
  tasksDb({ parent: null });
  return home;
}
