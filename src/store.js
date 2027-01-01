// Офлайн-первый стор: Y.Doc'и в IndexedDB, исходящие правки в outbox, синк когда есть сеть.
import * as Y from 'yjs';
import { uid } from './ui.js';

export async function api(url, opts = {}) {
  const r = await fetch(url, {
    ...opts,
    headers: { 'X-WTN': '1', ...(opts.json ? { 'Content-Type': 'application/json' } : {}), ...opts.headers },
    body: opts.json ? JSON.stringify(opts.json) : opts.body,
  });
  if (opts.raw && r.ok) return r;
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || `Ошибка ${r.status}`), { status: r.status });
  return data;
}

const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = tx.onabort = () => rej(tx.error); });
const get = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export const store = {
  db: null, ws: null, role: 'owner', docs: new Map(), listeners: new Set(), status: 'offline',

  async open(userId, ws) {
    this.close();
    this.ws = ws.id; this.role = ws.role;
    const req = indexedDB.open(`wtn-${userId}-${ws.id}`, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('docs');
      d.createObjectStore('outbox', { autoIncrement: true }).createIndex('doc', 'doc');
      d.createObjectStore('meta');
      d.createObjectStore('files');
    };
    this.db = await get(req);
    this.root = await this.doc('ws');
    this.pages = this.root.getMap('pages');
    this.pages.observeDeep((events, tx) => this.emit(tx.origin === 'remote'));
    this.root.getMap('templates').observe((e, tx) => this.emit(tx.origin === 'remote'));
    addEventListener('online', this.kick);
    addEventListener('offline', this.kick);
    this.timer = setInterval(this.kick, 30000);
    this.connect();
    this.kick();
  },
  close() {
    if (!this.db) return;
    this.events?.close(); this.events = null;
    clearInterval(this.timer); removeEventListener('online', this.kick); removeEventListener('offline', this.kick);
    this.docs.forEach((p) => p.then((d) => d.destroy()));
    this.docs.clear(); this.db.close(); this.db = null;
  },
  connect() {
    if (this.events && this.events.readyState !== 2) return;
    this.events = new EventSource(`/api/w/${this.ws}/events`);
    this.events.onmessage = () => this.kick();
  },

  doc(name) {
    if (!this.docs.has(name)) this.docs.set(name, this.load(name, this.db));
    return this.docs.get(name);
  },
  async load(name, db) {
    const d = new Y.Doc();
    const tx = db.transaction(['docs', 'outbox']);
    const [state, pending] = await Promise.all([get(tx.objectStore('docs').get(name)), get(tx.objectStore('outbox').index('doc').getAll(name))]);
    if (state) Y.applyUpdate(d, state, 'load');
    pending.forEach((p) => Y.applyUpdate(d, p.u, 'load'));
    let timer;
    d.on('update', (u, origin) => {
      if (origin === 'load' || origin === 'remote' || this.db !== db || this.role === 'viewer') return;
      db.transaction('outbox', 'readwrite').objectStore('outbox').add({ doc: name, u });
      clearTimeout(timer);
      timer = setTimeout(() => { if (this.db === db) db.transaction('docs', 'readwrite').objectStore('docs').put(Y.encodeStateAsUpdate(d), name); }, 400);
      clearTimeout(this.pushTimer);
      this.pushTimer = setTimeout(this.kick, 700);
    });
    return d;
  },

  kick: () => store.sync(),
  async sync() {
    if (!this.db) return;
    if (this.syncing) { this.again = true; return; }
    this.syncing = true;
    const db = this.db; const ws = this.ws;
    try {
      if (!navigator.onLine) throw new Error('offline');
      this.setStatus('syncing');
      this.connect();
      // файлы
      const keys = await get(db.transaction('files').objectStore('files').getAllKeys());
      for (const key of keys) {
        const f = await get(db.transaction('files').objectStore('files').get(key));
        try { await api(`/api/w/${ws}/files/${key}?name=${encodeURIComponent(f.name)}`, { method: 'PUT', body: f.blob, headers: { 'Content-Type': f.blob.type || 'application/octet-stream' } }); }
        // слишком большой файл не должен навсегда стопорить синк всего остального
        catch (e) { if (e.status !== 413) throw e; dispatchEvent(new CustomEvent('wtn-toobig', { detail: f.name })); }
        db.transaction('files', 'readwrite').objectStore('files').delete(key);
      }
      // отправка
      for (;;) {
        const tx = db.transaction('outbox');
        const [ids, rows] = await Promise.all([get(tx.objectStore('outbox').getAllKeys(null, 200)), get(tx.objectStore('outbox').getAll(null, 200))]);
        if (!rows.length) break;
        const byDoc = Map.groupBy ? Map.groupBy(rows, (r) => r.doc) : rows.reduce((m, r) => m.set(r.doc, [...(m.get(r.doc) || []), r]), new Map());
        await api(`/api/w/${ws}/push`, { method: 'POST', json: { updates: [...byDoc].map(([doc, list]) => ({ doc, u: b64(Y.mergeUpdates(list.map((r) => r.u))) })) } });
        // сначала сохраняем состояние доков, потом чистим outbox — иначе можно потерять правки
        for (const name of byDoc.keys()) {
          const d = await this.doc(name);
          const t = db.transaction('docs', 'readwrite'); t.objectStore('docs').put(Y.encodeStateAsUpdate(d), name); await done(t);
        }
        const del = db.transaction('outbox', 'readwrite'); ids.forEach((k) => del.objectStore('outbox').delete(k)); await done(del);
      }
      // получение
      let since = (await get(db.transaction('meta').objectStore('meta').get('seq'))) || 0;
      for (;;) {
        const res = await api(`/api/w/${ws}/pull?since=${since}`);
        if (this.db !== db) return;
        const touched = new Map();
        for (const x of res.updates) {
          const d = await this.doc(x.doc);
          Y.applyUpdate(d, unb64(x.u), 'remote');
          touched.set(x.doc, d); since = x.seq;
        }
        if (touched.size) {
          const t = db.transaction(['docs', 'meta'], 'readwrite');
          touched.forEach((d, name) => t.objectStore('docs').put(Y.encodeStateAsUpdate(d), name));
          t.objectStore('meta').put(since, 'seq');
          await done(t);
        }
        if (!res.more) break;
      }
      this.setStatus('ok');
    } catch (e) {
      if (e.status === 401) dispatchEvent(new Event('wtn-logout'));
      this.setStatus(e.status ? 'error' : 'offline', e.message);
    } finally {
      this.syncing = false;
      if (this.again) { this.again = false; setTimeout(this.kick, 100); }
    }
  },
  /** Дождаться, пока всё локальное уедет на сервер. */
  async flush() {
    for (let i = 0; i < 100 && this.syncing; i++) await new Promise((r) => setTimeout(r, 100));
    await this.sync();
    if (this.status !== 'ok' || await this.pendingCount()) throw new Error('Нужна сеть, чтобы синхронизироваться');
  },
  async pendingCount() { return this.db ? get(this.db.transaction('outbox').objectStore('outbox').count()) : 0; },
  setStatus(s, msg) { this.status = s; this.statusMsg = msg; dispatchEvent(new Event('wtn-status')); },

  async addFile(file) {
    const id = uid() + uid();
    const url = `/f/${this.ws}/${id}`;
    // кладём в кэш SW, чтобы картинка открывалась офлайн сразу
    if (window.caches) await (await caches.open('wtn-files')).put(url, new Response(file, { headers: { 'Content-Type': file.type || 'application/octet-stream' } }));
    const tx = this.db.transaction('files', 'readwrite');
    tx.objectStore('files').put({ blob: file, name: file.name || 'file' }, id);
    await done(tx);
    this.kick();
    return url;
  },

  // ---- страницы ----
  // пачка правок — одна перерисовка: иначе на телефоне всё перестраивается по разу на каждое поле
  emit(remote) {
    if (this.pending !== undefined) { this.pending &&= remote; return; }
    this.pending = !!remote;
    queueMicrotask(() => { const r = this.pending; this.pending = undefined; this.listeners.forEach((f) => f(r)); });
  },
  on(f) { this.listeners.add(f); return () => this.listeners.delete(f); },
  page(id) { const m = this.pages.get(id); return m ? { id, ...m.toJSON() } : null; },
  all() { return [...this.pages.keys()].map((id) => this.page(id)); },
  alive(p) { for (let x = p, i = 0; x && i < 50; x = x.parent ? this.page(x.parent) : null, i++) if (x.trashed) return false; return true; },
  children(parent) { return this.all().filter((p) => (p.parent || null) === parent && !p.trashed).sort((a, b) => a.order - b.order); },
  create(data = {}) {
    const id = uid(); const now = Date.now();
    this.root.transact(() => {
      const m = new Y.Map();
      for (const [k, v] of Object.entries({ title: '', icon: '', type: 'page', parent: null, order: now, created: now, updated: now, ...data })) m.set(k, v);
      this.pages.set(id, m);
    });
    return id;
  },
  update(id, data) {
    const m = this.pages.get(id);
    if (!m || this.role === 'viewer') return;
    this.root.transact(() => { for (const [k, v] of Object.entries(data)) if (JSON.stringify(m.get(k)) !== JSON.stringify(v)) m.set(k, v); m.set('updated', Date.now()); });
  },
  destroy(id) {
    const kids = this.all().filter((p) => p.parent === id);
    kids.forEach((k) => this.destroy(k.id));
    this.pages.delete(id);
  },
};
