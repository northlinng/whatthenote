// Заранее тянем все вложения воркспейса в кэш, чтобы они открывались без сети.
import { store, api } from './store.js';

const KEY = 'wtn-offline-files';
export const offline = { busy: false, total: 0, have: 0, bytes: 0, last: 0, ws: null };
export const offlineOn = () => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };
export function setOffline(on) {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* приватный режим */ }
  if (on) warm(true);
}
const tell = () => dispatchEvent(new Event('wtn-offline'));

export async function warm(force = false) {
  const ws = store.ws;
  if (!ws || offline.busy || !window.caches || !navigator.onLine || !offlineOn()) return;
  if (!force && offline.ws === ws && Date.now() - offline.last < 60000) return;
  offline.busy = true; offline.ws = ws; offline.last = Date.now();
  try {
    const files = await api(`/api/w/${ws}/files`);
    const cache = await caches.open('wtn-files');
    offline.total = files.length; offline.have = 0; offline.bytes = files.reduce((n, f) => n + f.size, 0);
    if (files.length) navigator.storage?.persist?.().catch(() => {});
    for (const f of files) {
      if (store.ws !== ws || !offlineOn()) break;
      const url = `/f/${ws}/${f.id}`;
      try {
        if (!await cache.match(url)) {
          const res = await fetch(url);
          if (res.status !== 200) continue;
          await cache.put(url, res);
        }
        offline.have++; tell();
      } catch { break; } // кончилась сеть или место — в следующий раз
    }
  } catch { /* не вышло — попробуем после следующего синка */ } finally { offline.busy = false; tell(); }
}
addEventListener('wtn-status', () => { if (store.status === 'ok') warm(); });
