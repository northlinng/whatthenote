const SHELL = 'wtn-shell-__VERSION__';
const ASSETS = ['/', '/app.js', '/app.css', '/manifest.webmanifest', '/icons/logo-light.png', '/icons/logo-dark.png', '/icons/icon-192.png'/*__FONTS__*/];
self.addEventListener('install', (e) => e.waitUntil(caches.open(SHELL).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('wtn-shell-') && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then((l) => (l[0] ? l[0].focus() : self.clients.openWindow('/')))); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/f/')) {
    e.respondWith(caches.open('wtn-files').then(async (c) => {
      const hit = await c.match(url.pathname);
      if (hit) return hit;
      const res = await fetch(e.request);
      // частичные ответы (видео) в кэш не кладутся
      if (res.status === 200) c.put(url.pathname, res.clone());
      return res;
    }));
    return;
  }
  e.respondWith(caches.open(SHELL).then(async (c) => (await c.match(e.request.mode === 'navigate' ? '/' : url.pathname)) || fetch(e.request)));
});
