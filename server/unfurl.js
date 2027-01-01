// Превью ссылок. Сервер ходит по чужим адресам, поэтому внутрь своей сети — нельзя.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';

const v4 = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) v4.addSubnet(a, n, 'ipv4');
// из IPv6 пускаем только обычные глобальные адреса, без туннелей
const global6 = new net.BlockList(); global6.addSubnet('2000::', 3, 'ipv6');
const bad6 = new net.BlockList(); for (const [a, n] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]]) bad6.addSubnet(a, n, 'ipv6');
export const isPublic = (ip) => (net.isIPv4(ip) ? !v4.check(ip, 'ipv4') : net.isIPv6(ip) && global6.check(ip, 'ipv6') && !bad6.check(ip, 'ipv6'));

// проверяем ровно тот адрес, к которому подключаемся
const lookup = (host, opts, cb) => dns.lookup(host, { all: true }, (err, list) => {
  if (err) return cb(err);
  if (!list.length || list.some((x) => !isPublic(x.address))) return cb(new Error('private'));
  return opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
});

// только для тестов: разрешить поддельный «интернет» на localhost
const testLocal = () => process.env.NODE_ENV === 'test' && process.env.WEB_ALLOW_LOCAL === '1';
export function checkUrl(raw) {
  const u = new URL(raw);
  if (testLocal() && u.hostname === '127.0.0.1') return u;
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) throw new Error('bad url');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && !isPublic(host)) throw new Error('private');
  return u;
}
function fetchHead(raw, hops = 0) {
  return new Promise((resolve, reject) => {
    const u = checkUrl(raw);
    const req = (u.protocol === 'https:' ? https : http).get(u, { lookup, agent: false, headers: { 'User-Agent': 'whatthenote-preview/1.0', Accept: 'text/html' }, signal: AbortSignal.timeout(6000) }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (hops >= 3) return reject(new Error('redirects'));
        try { return resolve(fetchHead(new URL(res.headers.location, u).href, hops + 1)); } catch (e) { return reject(e); }
      }
      if (res.statusCode !== 200 || !/text\/html/i.test(res.headers['content-type'] || '')) { res.destroy(); return resolve({ url: u.href, html: '' }); }
      const chunks = []; let size = 0; let settled = false;
      const done = () => { if (settled) return; settled = true; resolve({ url: u.href, html: Buffer.concat(chunks).toString('utf8') }); };
      res.on('data', (c) => { chunks.push(c); size += c.length; if (size > 400_000) { done(); res.destroy(); } });
      res.on('end', done); res.on('error', done);
    });
    req.on('error', reject);
  });
}
/** Скачать чужой файл с теми же запретами на внутреннюю сеть, что и у превью. */
export function fetchBytes(raw, opts, hops = 0) {
  const { max, accept, types, truncate } = opts;
  return new Promise((resolve, reject) => {
    const u = checkUrl(raw);
    const req = (u.protocol === 'https:' ? https : http).get(u, { ...(testLocal() ? {} : { lookup }), agent: false, headers: { 'User-Agent': 'masterplan/2.5 (https://github.com/northlinng/whatthenote)', Accept: accept }, signal: AbortSignal.timeout(20000) }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (hops >= 4) return reject(new Error('redirects'));
        try { return resolve(fetchBytes(new URL(res.headers.location, u).href, opts, hops + 1)); } catch (e) { return reject(e); }
      }
      const type = (res.headers['content-type'] || '').split(';')[0].trim();
      if (res.statusCode !== 200 || !types.test(type)) { res.destroy(); return reject(new Error(`bad response ${res.statusCode} ${type}`)); }
      const chunks = []; let size = 0;
      const done = () => resolve({ type, data: Buffer.concat(chunks) });
      res.on('data', (c) => {
        chunks.push(c); size += c.length;
        if (size <= max) return;
        if (truncate) done(); else reject(new Error('too big'));
        res.destroy();
      });
      res.on('end', done); res.on('error', reject);
    });
    req.on('error', reject);
  });
}
const decode = (s) => s.replace(/&(amp|lt|gt|quot|#39|#x27|nbsp);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'", nbsp: ' ' })[e]).replace(/&#(\d+);/g, (m, n) => (n < 0x110000 ? String.fromCodePoint(n) : m)).replace(/\s+/g, ' ').trim();
export function parseMeta(html, url) {
  const meta = {};
  for (const tag of html.match(/<meta\s[^>]{0,2000}>/gi) || []) {
    const key = /\s(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const value = /\scontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    if (key && value && !meta[key]) meta[key] = decode(value[1] ?? value[2]);
  }
  let image = meta['og:image'] || meta['twitter:image'] || '';
  try { image = image ? new URL(image, url).href : ''; } catch { image = ''; }
  return {
    title: (meta['og:title'] || decode(/<title[^>]*>([^<]{0,500})/i.exec(html)?.[1] || '')).slice(0, 200),
    desc: (meta['og:description'] || meta.description || '').slice(0, 300),
    image: image.startsWith('https:') ? image.slice(0, 1000) : '',
  };
}
export async function unfurl(raw) {
  const { url, html } = await fetchHead(raw);
  return parseMeta(html, url);
}
