// Удаление аккаунта: личное исчезает, общий воркспейс переходит оставшемуся; в структуре графа строки не слипаются.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { treeLayout } from '../src/tree.js';

const nodes = [['a'], ['b', 'a'], ['c', 'a'], ['d', 'b'], ['e']].map(([id, parent], order) => ({ p: { id, parent, order } }));
treeLayout(nodes, () => 100);
const leaves = nodes.filter((n) => !nodes.some((k) => k.p.parent === n.p.id)).map((n) => n.ty);
assert.equal(new Set(leaves).size, leaves.length);
assert.ok(nodes.every((n) => !n.up || n.tx > n.up.tx));

const PORT = 3468; const base = `http://localhost:${PORT}`;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wtn-'));
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT, DATA_DIR: data, REGISTRATION: 'open' }, stdio: 'inherit' });
process.on('exit', () => srv.kill());
await new Promise((r) => setTimeout(r, 900));

const call = async (method, url, cookie, json) => {
  const res = await fetch(base + url, { method, headers: { 'X-WTN': '1', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: json && JSON.stringify(json) });
  return { status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0], body: await res.json() };
};
const reg = (email) => call('POST', '/api/register', null, { email, password: 'password123' });
const a = await reg('a@x.io'); const b = await reg('b@x.io');
const shared = a.body.workspaces[0].id;
const { body: { code } } = await call('POST', `/api/w/${shared}/invite`, a.cookie, { role: 'editor' });
await call('POST', '/api/join', b.cookie, { code });
assert.equal((await call('POST', '/api/me/delete', a.cookie, { password: 'wrong-pass' })).status, 403);
assert.equal((await call('POST', '/api/me/delete', a.cookie, { password: 'password123' })).status, 200);
assert.equal((await call('GET', '/api/me', a.cookie)).status, 401);
const left = (await call('GET', '/api/me', b.cookie)).body.workspaces;
assert.equal(left.find((w) => w.id === shared).role, 'owner');
assert.equal((await reg('a@x.io')).status, 200);
console.log('account: всё ок');
srv.kill();
