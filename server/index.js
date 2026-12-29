// what the note?! — сервер: статика, аккаунты, воркспейсы, синк Yjs, файлы, прокси ИИ.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import * as Y from 'yjs';
import { aiChat, aiModels } from './ai.js';
import { unfurl } from './unfurl.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const PORT = +process.env.PORT || 3000;
const REG = process.env.REGISTRATION || 'invite'; // invite | open
const SECURE = process.env.COOKIE_SECURE === '1';
const MAX_FILE = (+process.env.MAX_FILE_MB || 50) * 1024 * 1024;
fs.mkdirSync(path.join(DATA, 'files'), { recursive: true });

const db = new DatabaseSync(path.join(DATA, 'wtn.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,name TEXT,pass TEXT,admin INT,ai TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user TEXT REFERENCES users(id) ON DELETE CASCADE,expires INT);
CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY,name TEXT,icon TEXT);
CREATE TABLE IF NOT EXISTS members(ws TEXT REFERENCES workspaces(id) ON DELETE CASCADE,user TEXT REFERENCES users(id) ON DELETE CASCADE,role TEXT,PRIMARY KEY(ws,user));
CREATE TABLE IF NOT EXISTS invites(code TEXT PRIMARY KEY,ws TEXT REFERENCES workspaces(id) ON DELETE CASCADE,role TEXT,expires INT);
CREATE TABLE IF NOT EXISTS updates(seq INTEGER PRIMARY KEY AUTOINCREMENT,ws TEXT REFERENCES workspaces(id) ON DELETE CASCADE,doc TEXT,data BLOB);
CREATE INDEX IF NOT EXISTS updates_ws ON updates(ws,seq);
CREATE INDEX IF NOT EXISTS updates_doc ON updates(ws,doc);
CREATE TABLE IF NOT EXISTS files(id TEXT,ws TEXT REFERENCES workspaces(id) ON DELETE CASCADE,type TEXT,name TEXT,PRIMARY KEY(ws,id));`);

const q = (sql, ...a) => db.prepare(sql).all(...a);
const one = (sql, ...a) => db.prepare(sql).get(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);
const id = (n = 12) => crypto.randomBytes(n).toString('base64url');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

class Err extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const hashPass = (p, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${crypto.scryptSync(p, salt, 64).toString('hex')}`;
const checkPass = (p, stored) => crypto.timingSafeEqual(Buffer.from(hashPass(p, stored.split(':')[0])), Buffer.from(stored));

async function body(req, limit = 20 * 1024 * 1024) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw new Err(413, 'Слишком большой запрос'); chunks.push(c); }
  return Buffer.concat(chunks);
}
const json = async (req) => { try { return JSON.parse((await body(req)).toString() || '{}'); } catch (e) { throw e.status ? e : new Err(400, 'Плохой JSON'); } };
function send(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}

const tries = new Map();
function throttle(req) {
  const ip = (process.env.TRUST_PROXY === '1' && req.headers['x-forwarded-for']?.split(',').pop().trim()) || req.socket.remoteAddress;
  const now = Date.now(); const list = (tries.get(ip) || []).filter((t) => now - t < 600000);
  if (list.length >= 20) throw new Err(429, 'Слишком много попыток, подожди 10 минут');
  list.push(now); tries.set(ip, list);
}

const cookie = (token, age) => `wtn=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${SECURE ? '; Secure' : ''}`;
function auth(req) {
  const t = /(?:^|; )wtn=([^;]+)/.exec(req.headers.cookie || '')?.[1];
  const u = t && one('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user WHERE s.token=? AND s.expires>?', sha(t), Date.now());
  if (!u) throw new Err(401, 'Не авторизован');
  return u;
}
function member(user, ws, write = false, owner = false) {
  const m = one('SELECT role FROM members WHERE ws=? AND user=?', ws, user.id);
  if (!m) throw new Err(403, 'Нет доступа');
  if (write && m.role === 'viewer') throw new Err(403, 'Только чтение');
  if (owner && m.role !== 'owner') throw new Err(403, 'Только для владельца');
  return m.role;
}
function createWorkspace(user, name, icon = '🏠') {
  const ws = id();
  run('INSERT INTO workspaces VALUES(?,?,?)', ws, String(name || 'Мой воркспейс').slice(0, 80), icon);
  run('INSERT INTO members VALUES(?,?,?)', ws, user, 'owner');
  return ws;
}
const me = (u) => ({
  user: { id: u.id, email: u.email, name: u.name, admin: !!u.admin },
  workspaces: q('SELECT w.id,w.name,w.icon,m.role FROM members m JOIN workspaces w ON w.id=m.ws WHERE m.user=?', u.id),
});
function invite(code) {
  const inv = code && one('SELECT * FROM invites WHERE code=? AND expires>?', String(code).trim(), Date.now());
  if (code && !inv) throw new Err(400, 'Инвайт-код не подошёл');
  return inv;
}
const join = (user, inv) => {
  run('INSERT OR IGNORE INTO members VALUES(?,?,?)', inv.ws, user, inv.role);
  run('DELETE FROM invites WHERE code=?', inv.code);
};
function login(res, u) {
  const token = id(32);
  run('DELETE FROM sessions WHERE expires<?', Date.now());
  run('INSERT INTO sessions VALUES(?,?,?)', sha(token), u.id, Date.now() + 365 * 864e5);
  send(res, 200, me(u), { 'Set-Cookie': cookie(token, 365 * 86400) });
}

// ---- живые уведомления (SSE) ----
const listeners = new Map();
const notify = (ws) => { for (const l of listeners.get(ws) || []) l.write('data: sync\n\n'); };
setInterval(() => { for (const s of listeners.values()) for (const l of s) l.write(': ping\n\n'); }, 25000).unref();

function compact(ws, doc) {
  const rows = q('SELECT seq,data FROM updates WHERE ws=? AND doc=? ORDER BY seq', ws, doc);
  if (rows.length < 200) return;
  const merged = Y.mergeUpdates(rows.map((r) => new Uint8Array(r.data)));
  db.exec('BEGIN');
  try {
    run('DELETE FROM updates WHERE ws=? AND doc=? AND seq<=?', ws, doc, rows.at(-1).seq);
    run('INSERT INTO updates(ws,doc,data) VALUES(?,?,?)', ws, doc, merged);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const routes = [];
const route = (method, pattern, fn) => routes.push({ method, re: new RegExp(`^${pattern.replace(/:\w+/g, '([\\w:-]+)')}$`), fn });

route('GET', '/api/config', (req, res) => send(res, 200, { registration: REG, empty: !one('SELECT 1 FROM users') }));
route('POST', '/api/register', async (req, res) => {
  throttle(req);
  const b = await json(req);
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Err(400, 'Кривой email');
  if (String(b.password || '').length < 8) throw new Err(400, 'Пароль минимум 8 символов');
  const inv = invite(b.invite);
  const first = !one('SELECT 1 FROM users');
  if (!first && REG !== 'open' && !inv) throw new Err(403, 'Регистрация только по инвайт-коду');
  if (one('SELECT 1 FROM users WHERE email=?', email)) throw new Err(409, 'Такой email уже есть');
  const uid = id();
  run('INSERT INTO users VALUES(?,?,?,?,?,?)', uid, email, String(b.name || email.split('@')[0]).slice(0, 80), hashPass(b.password), first ? 1 : 0, '{}');
  if (inv) join(uid, inv); else createWorkspace(uid, b.workspace);
  login(res, one('SELECT * FROM users WHERE id=?', uid));
});
route('POST', '/api/login', async (req, res) => {
  throttle(req);
  const b = await json(req);
  const u = one('SELECT * FROM users WHERE email=?', String(b.email || '').trim().toLowerCase());
  if (!u || !checkPass(String(b.password || ''), u.pass)) throw new Err(401, 'Неверный email или пароль');
  login(res, u);
});
route('POST', '/api/logout', (req, res) => {
  const t = /(?:^|; )wtn=([^;]+)/.exec(req.headers.cookie || '')?.[1];
  if (t) run('DELETE FROM sessions WHERE token=?', sha(t));
  send(res, 200, {}, { 'Set-Cookie': cookie('', 0) });
});
route('GET', '/api/me', (req, res) => send(res, 200, me(auth(req))));
route('POST', '/api/workspaces', async (req, res) => {
  const u = auth(req); const b = await json(req);
  const ws = createWorkspace(u.id, b.name, b.icon);
  send(res, 200, { id: ws, ...me(u) });
});
route('POST', '/api/join', async (req, res) => {
  const u = auth(req); throttle(req); const b = await json(req);
  const inv = invite(b.code);
  if (!inv) throw new Err(400, 'Нужен код');
  join(u.id, inv);
  send(res, 200, { id: inv.ws, ...me(u) });
});
route('PATCH', '/api/w/:ws', async (req, res, ws) => {
  const u = auth(req); member(u, ws, true, true); const b = await json(req);
  run('UPDATE workspaces SET name=COALESCE(?,name), icon=COALESCE(?,icon) WHERE id=?', b.name?.slice(0, 80) ?? null, b.icon?.slice(0, 16) ?? null, ws);
  send(res, 200, me(u));
});
route('DELETE', '/api/w/:ws', (req, res, ws) => {
  const u = auth(req); member(u, ws, true, true);
  run('DELETE FROM workspaces WHERE id=?', ws);
  fs.rmSync(path.join(DATA, 'files', ws), { recursive: true, force: true });
  send(res, 200, me(u));
});
route('GET', '/api/w/:ws/members', (req, res, ws) => {
  member(auth(req), ws);
  send(res, 200, q('SELECT u.id,u.name,u.email,m.role FROM members m JOIN users u ON u.id=m.user WHERE m.ws=?', ws));
});
route('POST', '/api/w/:ws/invite', async (req, res, ws) => {
  member(auth(req), ws, true, true); const b = await json(req);
  const code = id(9);
  run('INSERT INTO invites VALUES(?,?,?,?)', code, ws, b.role === 'viewer' ? 'viewer' : 'editor', Date.now() + 7 * 864e5);
  send(res, 200, { code });
});
route('DELETE', '/api/w/:ws/members/:uid', (req, res, ws, uid) => {
  const u = auth(req); member(u, ws, false, uid !== u.id);
  if (one("SELECT 1 FROM members WHERE ws=? AND user=? AND role='owner'", ws, uid)) throw new Err(400, 'Владельца выгнать нельзя');
  run('DELETE FROM members WHERE ws=? AND user=?', ws, uid);
  send(res, 200, {});
});
route('POST', '/api/w/:ws/push', async (req, res, ws) => {
  member(auth(req), ws, true); const b = await json(req);
  if (!Array.isArray(b.updates)) throw new Err(400, 'Нет updates');
  const docs = new Set();
  db.exec('BEGIN');
  try {
    for (const { doc, u } of b.updates) {
      if (!/^(ws|[ps]:[\w-]+)$/.test(doc)) throw new Err(400, 'Плохое имя документа');
      const data = Buffer.from(u, 'base64');
      try { Y.decodeUpdate(new Uint8Array(data)); } catch { throw new Err(400, 'Битый апдейт'); }
      run('INSERT INTO updates(ws,doc,data) VALUES(?,?,?)', ws, doc, data);
      docs.add(doc);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  docs.forEach((d) => compact(ws, d));
  notify(ws);
  send(res, 200, {});
});
route('GET', '/api/w/:ws/pull', (req, res, ws, _, url) => {
  member(auth(req), ws);
  const rows = q('SELECT seq,doc,data FROM updates WHERE ws=? AND seq>? ORDER BY seq LIMIT 501', ws, +url.searchParams.get('since') || 0);
  const page = rows.slice(0, 500);
  send(res, 200, { updates: page.map((r) => ({ seq: r.seq, doc: r.doc, u: Buffer.from(r.data).toString('base64') })), more: rows.length > 500 });
});
route('GET', '/api/w/:ws/events', (req, res, ws) => {
  member(auth(req), ws);
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
  res.write('data: hello\n\n');
  if (!listeners.has(ws)) listeners.set(ws, new Set());
  listeners.get(ws).add(res);
  req.on('close', () => listeners.get(ws).delete(res));
});
route('PUT', '/api/w/:ws/files/:id', async (req, res, ws, fid, url) => {
  member(auth(req), ws, true);
  const data = await body(req, MAX_FILE);
  fs.mkdirSync(path.join(DATA, 'files', ws), { recursive: true });
  fs.writeFileSync(path.join(DATA, 'files', ws, fid), data);
  run('INSERT OR REPLACE INTO files VALUES(?,?,?,?)', fid, ws, req.headers['content-type'] || 'application/octet-stream', url.searchParams.get('name') || fid);
  send(res, 200, {});
});
route('GET', '/f/:ws/:id', (req, res, ws, fid) => {
  member(auth(req), ws);
  const f = one('SELECT * FROM files WHERE ws=? AND id=?', ws, fid);
  if (!f) throw new Err(404, 'Нет файла');
  // inline только то, что не умеет исполнять скрипты
  const inline = /^(image\/(png|jpe?g|gif|webp|avif|heic)|video\/|audio\/|application\/pdf$)/.test(f.type);
  res.writeHead(200, {
    'Content-Type': inline ? f.type : 'application/octet-stream',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000',
  });
  fs.createReadStream(path.join(DATA, 'files', ws, fid)).on('error', () => res.destroy()).pipe(res);
});
const unfurls = new Map();
route('GET', '/api/unfurl', async (req, res, _a, _b, url) => {
  const u = auth(req);
  const now = Date.now(); const list = (unfurls.get(u.id) || []).filter((t) => now - t < 60000);
  if (list.length >= 30) throw new Err(429, 'Слишком часто');
  list.push(now); unfurls.set(u.id, list);
  try { send(res, 200, await unfurl(String(url.searchParams.get('url') || '').slice(0, 2000))); }
  catch { throw new Err(400, 'Не получилось получить превью'); }
});
route('GET', '/api/ai/settings', (req, res) => {
  const { apiKey, ...s } = JSON.parse(auth(req).ai || '{}');
  send(res, 200, { ...s, hasKey: !!apiKey, serverDefault: !!process.env.AI_API_KEY });
});
route('POST', '/api/ai/settings', async (req, res) => {
  const u = auth(req); const b = await json(req); const old = JSON.parse(u.ai || '{}');
  if (b.provider === 'custom' && !u.admin) throw new Err(403, 'Свой адрес может задать только админ');
  const s = { provider: b.provider, model: b.model || '', baseUrl: u.admin ? b.baseUrl || '' : '', apiKey: b.apiKey || (b.provider === old.provider ? old.apiKey : '') };
  run('UPDATE users SET ai=? WHERE id=?', JSON.stringify(s), u.id);
  send(res, 200, {});
});
route('GET', '/api/ai/models', async (req, res) => send(res, 200, await aiModels(JSON.parse(auth(req).ai || '{}'))));
route('POST', '/api/ai/chat', async (req, res) => {
  const u = auth(req); const b = await json(req);
  await aiChat(JSON.parse(u.ai || '{}'), b, res);
});

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
function serveStatic(res, pathname) {
  const dir = path.join(ROOT, 'dist');
  let file = path.join(dir, path.normalize(pathname));
  if (!file.startsWith(dir + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dir, 'index.html');
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob: https:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com https://www.figma.com https://open.spotify.com https://codepen.io https://www.loom.com https://www.google.com; frame-ancestors 'none'",
  });
  fs.createReadStream(file).pipe(res);
}

export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    for (const r of routes) {
      const m = r.method === req.method && r.re.exec(url.pathname);
      if (!m) continue;
      // кастомный заголовок не пошлёт чужой сайт без CORS — защита от CSRF
      if (req.method !== 'GET' && !req.headers['x-wtn']) throw new Err(403, 'CSRF');
      return await r.fn(req, res, m[1], m[2], url);
    }
    if (url.pathname.startsWith('/api/') || req.method !== 'GET') throw new Err(404, 'Не найдено');
    serveStatic(res, url.pathname);
  } catch (e) {
    if (!e.status) console.error(e);
    if (res.headersSent) return res.end();
    send(res, e.status || 500, { error: e.status ? e.message : 'Ошибка сервера' });
  }
});
server.listen(PORT, () => console.log(`what the note?! → http://localhost:${PORT}`));
