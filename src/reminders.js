// Напоминания из дат-упоминаний. Срабатывают, пока приложение открыто (пушей пока нет).
import { store } from './store.js';
import { toast, uid } from './ui.js';

const map = () => store.root.getMap('reminders');
const KEY = 'wtn-fired';
const fired = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };

export function addReminder(page, at) {
  map().set(uid(), { page, at });
  if (window.Notification?.permission === 'default') Notification.requestPermission();
}
const stillThere = async (r) => (await store.doc(`p:${r.page}`)).getXmlFragment('content').toString().includes(`ref="${r.at}"`);
async function check() {
  if (!store.db || !store.root) return;
  const seen = new Set(fired());
  for (const [id, r] of map().entries()) {
    const t = +new Date(r.at.length === 10 ? `${r.at}T09:00` : r.at);
    // старее суток не будим
    if (seen.has(id) || t > Date.now() || Date.now() - t > 864e5) continue;
    const p = store.page(r.page);
    if (!p || !store.alive(p) || !await stillThere(r)) continue;
    seen.add(id);
    try { localStorage.setItem(KEY, JSON.stringify([...seen].slice(-200))); } catch { /* приватный режим */ }
    const title = p.title || 'Без названия';
    toast(`⏰ ${title}`, ['Открыть', () => { location.hash = `#/p/${r.page}`; }]);
    if (window.Notification?.permission === 'granted') {
      const reg = await navigator.serviceWorker?.getRegistration();
      reg?.showNotification('what the note?!', { body: title, icon: '/icons/icon-192.png', tag: id });
    }
  }
}
setInterval(check, 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
