// Общее состояние и мелочи, нужные всем экранам.
import { store } from './store.js';
import { toast } from './ui.js';
import { rawValue } from './database.js';
import { ymd } from './calendar.js';

/** me и ws заполняет main; openWorkspace, route и logout тоже приходят оттуда. */
export const app = { me: null, ws: null, openWorkspace: null, route: null, logout: null, wipe: null, paintSidebar: null, palette: null };

export const local = {
  get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватный режим */ } },
};
export const go = (hash) => { if (location.hash === hash) app.route(); else location.hash = hash; };
export const name = (p) => p?.title || 'Без названия';
export const guard = async (fn) => { try { await fn(); } catch (e) { toast(e.message); } };
export const canEdit = () => store.role !== 'viewer';
export const refreshMe = (data) => {
  app.me = { user: data.user, workspaces: data.workspaces };
  if (app.ws) app.ws = app.me.workspaces.find((w) => w.id === app.ws.id) || app.ws;
  local.set('wtn-me', app.me);
};
/** Страницы, которые показываем списками: живые и не строки баз. */
export const pages = () => store.all().filter((p) => store.alive(p) && store.page(p.parent)?.type !== 'database');

export function events() {
  return store.all().filter((p) => p.type === 'database' && store.alive(p)).flatMap((db, n) => {
    const props = db.props || [];
    const dp = props.find((p) => p.type === 'date'); if (!dp) return [];
    const status = props.find((p) => p.type === 'status'); const check = props.find((p) => p.type === 'check');
    const doneId = status && (status.options.find((o) => /готов|done|сделан/i.test(o.name)) || status.options.at(-1))?.id;
    const color = db.sys === 'events' ? 'blue' : ['purple', 'yellow', 'green', 'red', 'gray'][n % 5];
    return store.children(db.id).filter((r) => rawValue(r, dp)?.start).map((r) => ({
      id: r.id, title: r.title, color, db: db.id, ...rawValue(r, dp),
      todo: !!(status || check), done: status ? rawValue(r, status) === doneId : check ? !!rawValue(r, check) : false,
      move: (when) => store.update(r.id, { [`p:${dp.id}`]: { ...rawValue(store.page(r.id), dp), ...when } }),
      toggle: () => {
        if (status) store.update(r.id, { [`p:${status.id}`]: rawValue(store.page(r.id), status) === doneId ? status.options[0].id : doneId });
        else if (check) store.update(r.id, { [`p:${check.id}`]: !rawValue(store.page(r.id), check) });
      },
    }));
  });
}
export const reminders = () => [...store.root.getMap('reminders').values()]
  .filter((r) => store.page(r.page) && store.alive(store.page(r.page)))
  .map((r) => ({ id: r.page, title: name(store.page(r.page)), start: r.at, remind: true }));
export const today = () => ymd(new Date());

/** Текст страницы без разметки — для поиска и контекста ИИ. */
export const plainText = async (id) => (await store.doc(`p:${id}`)).getXmlFragment('content').toString().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
