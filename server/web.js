// Интернет для ИИ: поиск, картинки и чтение страниц. Работает с любым провайдером:
// модель пишет блок ```web с запросом, сервер выполняет и отдаёт ей результат.
import { fetchBytes } from './unfurl.js';

const SEARX = () => (process.env.SEARXNG_URL || '').replace(/\/$/, '');
const WIKI = () => process.env.WIKI_URL || 'https://ru.wikipedia.org/w/api.php';
const COMMONS = () => process.env.COMMONS_URL || 'https://commons.wikimedia.org/w/api.php';
const UA = { 'User-Agent': 'masterplan/2.5 (https://github.com/northlinng/whatthenote)' };

export const MAX_STEPS = 5;
const BLOCK = /```web[^\n]*\n([\s\S]*?)```/g;

/** Запросы из ответа модели: по объекту на блок или по объекту на строку. */
export function requests(text) {
  const out = [];
  for (const [, body] of text.matchAll(BLOCK)) {
    let items;
    try { items = [].concat(JSON.parse(body)); } catch { items = body.split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }); }
    for (const x of items) {
      for (const kind of ['search', 'images', 'read']) if (typeof x?.[kind] === 'string' && x[kind].trim()) out.push({ kind, q: x[kind].trim().slice(0, 500) });
    }
  }
  return out.slice(0, 4);
}
export const strip = (text) => text.replace(BLOCK, '').replace(/\n{3,}/g, '\n\n').trimEnd();

async function getJson(url, signal) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]) });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
}
const plain = (html) => String(html || '').replace(/<(script|style|nav|footer|header|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (_, e) => ({ nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]).replace(/\s+/g, ' ').trim();

async function searx(q, category, signal) {
  if (!SEARX()) return [];
  try { return (await getJson(`${SEARX()}/search?${new URLSearchParams({ q, format: 'json', categories: category, language: 'ru-RU' })}`, signal)).results || []; } catch { return []; }
}

export async function search(q, signal) {
  const found = (await searx(q, 'general', signal)).slice(0, 8).map((r) => ({ title: r.title, url: r.url, text: plain(r.content) }));
  if (found.length) return found;
  // запасной вариант без своего поисковика — Википедия
  const data = await getJson(`${WIKI()}?${new URLSearchParams({ action: 'query', list: 'search', srsearch: q, srlimit: '6', format: 'json' })}`, signal);
  const base = new URL(WIKI()).origin;
  return (data.query?.search || []).map((r) => ({ title: r.title, url: `${base}/wiki/${encodeURIComponent(r.title.replace(/ /g, '_'))}`, text: plain(r.snippet) }));
}

const web = (u) => /^https?:\/\//i.test(u || '');
export async function images(q, signal) {
  const found = (await searx(q, 'images', signal)).filter((r) => web(r.img_src)).slice(0, 8)
    .map((r) => ({ url: r.img_src, thumb: web(r.thumbnail_src) ? r.thumbnail_src : '', title: plain(r.title), page: r.url || '' }));
  if (found.length) return found;
  const data = await getJson(`${COMMONS()}?${new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: `filetype:bitmap ${q}`, gsrnamespace: '6', gsrlimit: '8', prop: 'imageinfo', iiprop: 'url', iiurlwidth: '1600', format: 'json' })}`, signal);
  return Object.values(data.query?.pages || {}).sort((a, b) => a.index - b.index).flatMap((p) => {
    const i = p.imageinfo?.[0];
    return i ? [{ url: i.thumburl || i.url, thumb: '', title: plain(p.title.replace(/^[^:]+:|\.\w+$/g, '')), page: i.descriptionurl || '' }] : [];
  });
}

export async function read(url) {
  const r = await fetchBytes(url, { max: 1_500_000, accept: 'text/html,text/plain', types: /^text\/(html|plain)/i, truncate: true });
  return plain(r.data.toString('utf8')).slice(0, 8000) || 'Текста на странице не нашлось.';
}

/** Картинка к себе на сервер: сначала оригинал, не отдали — превью. */
export async function picture(img) {
  for (const url of [img.url, img.thumb].filter(Boolean)) {
    try { return await fetchBytes(url, { max: 10 * 1024 * 1024, accept: 'image/*', types: /^image\/(jpeg|png|webp|gif|avif)/i }); } catch { /* пробуем следующую */ }
  }
  return null;
}
