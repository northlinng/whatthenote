const SHELL = 'wtn-shell-__VERSION__';
const ASSETS = ['/', '/app.js', '/app.css', '/manifest.webmanifest', '/icons/logo-light.png', '/icons/logo-dark.png', '/icons/icon-192.png', '/splash/1179x2556.png'/*__FONTS__*/];
self.addEventListener('install', (e) => e.waitUntil(caches.open(SHELL).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('wtn-shell-') && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then((l) => (l[0] ? l[0].focus() : self.clients.openWindow('/')))); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // сайт-книга живёт своей жизнью: не подсовываем вместо него оболочку приложения
  if (url.pathname === '/about' || url.pathname.startsWith('/about/')) return;
  // /f/ — вложения, /u/ — аватарки и обои (у них версия в ?v=)
  if (url.pathname.startsWith('/f/') || url.pathname.startsWith('/u/')) {
    const key = url.pathname + url.search;
    e.respondWith(caches.open('wtn-files').then(async (c) => {
      const hit = await c.match(key);
      const range = /^bytes=(\d*)-(\d*)$/.exec(e.request.headers.get('range') || '');
      // видео и аудио просят кусками — без этого из кэша они офлайн не играют
      if (hit && range && (range[1] || range[2])) {
        const blob = await hit.blob();
        const from = range[1] ? +range[1] : Math.max(0, blob.size - +range[2]);
        const to = Math.min(range[1] && range[2] ? +range[2] : blob.size - 1, blob.size - 1);
        return new Response(blob.slice(from, to + 1), { status: 206, headers: { 'Content-Type': hit.headers.get('content-type') || '', 'Content-Range': `bytes ${from}-${to}/${blob.size}`, 'Content-Length': String(to - from + 1), 'Accept-Ranges': 'bytes' } });
      }
      if (hit) return hit;
      const res = await fetch(e.request);
      // частичные ответы (видео) в кэш не кладутся
      if (res.status === 200) c.put(key, res.clone());
      return res;
    }));
    return;
  }
  e.respondWith(caches.open(SHELL).then(async (c) => (await c.match(e.request.mode === 'navigate' ? '/' : url.pathname)) || fetch(e.request)));
});
