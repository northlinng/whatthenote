import { store } from './store.js';
import { uid } from './ui.js';
import { setContent } from './io.js';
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
