// Граф связей: страницы — точки, вложенность, ссылки, упоминания и связи баз — линии.
import { store } from './store.js';
import { h } from './ui.js';
import { icon } from './icons.js';
import { app, local, go, name } from './state.js';

/** id страниц, на которые ссылается текст. */
export async function linksOf(id) {
  const out = new Set();
  const walk = (node) => {
    if (node.nodeName) {
      const a = node.getAttributes();
      if ((node.nodeName === 'pageLink' || node.nodeName === 'dbView') && a.id) out.add(a.id);
      if (node.nodeName === 'mention' && a.kind === 'page' && a.ref) out.add(a.ref);
    }
    if (node.toDelta && !node.nodeName) for (const op of node.toDelta()) { const m = /#\/p\/([\w-]+)/.exec(op.attributes?.link?.href || ''); if (m) out.add(m[1]); }
    else node.toArray?.().forEach(walk);
  };
  walk((await store.doc(`p:${id}`)).getXmlFragment('content'));
  out.delete(id);
  return [...out];
}

export async function graphData(rows = false) {
  const pages = store.all().filter((p) => store.alive(p) && (rows || store.page(p.parent)?.type !== 'database'));
  const byId = new Map(pages.map((p) => [p.id, p]));
  const seen = new Set();
  const edges = [];
  const add = (a, b) => {
    const key = a < b ? `${a} ${b}` : `${b} ${a}`;
    if (a !== b && byId.has(a) && byId.has(b) && !seen.has(key)) { seen.add(key); edges.push([a, b]); }
  };
  for (const p of pages) {
    if (p.parent) add(p.parent, p.id);
    if (p.type !== 'database') for (const to of await linksOf(p.id)) add(p.id, to);
    const db = store.page(p.parent);
    if (db?.type === 'database') for (const prop of db.props || []) if (prop.type === 'relation') for (const to of p[`p:${prop.id}`] || []) add(p.id, to);
  }
  return { pages, edges };
}

const spots = new Map(); // положения живут между заходами, чтобы граф не прыгал

export function graphScreen(main, crumbs, cleanup, focus) {
  crumbs.append(h('div.path', {}, h('span.with-ic', {}, icon('graph'), 'Граф')));
  let rows = !!local.get('wtn-graph-rows');
  const canvas = h('canvas');
  const toggle = h('button.chip', { onclick: () => { rows = !rows; local.set('wtn-graph-rows', rows); load(); } }, 'Записи баз');
  const count = h('span.chip.quiet');
  const card = h('div.graph-card');
  const box = h('div.graph', {}, canvas, h('div.graph-bar', {}, toggle, count), card);
  main.append(box);
  const g = canvas.getContext('2d');
  let nodes = []; let edges = []; let heat = 1; let alive = true; let frame = 0;
  const view = { x: 0, y: 0, k: 1 };
  let width = 0; let height = 0; let hover = null; let picked = null; let colors = {};
  const pointers = new Map(); let gesture = null;
  let auto = !focus; // пока граф никто не трогал, сам подгоняем его под экран
  function fit() {
    if (!nodes.length || !width) return;
    const xs = nodes.map((n) => n.x); const ys = nodes.map((n) => n.y);
    const [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    view.k = Math.max(0.15, Math.min(1.4, (width - 90) / (r - l || 1), (height - 220) / (b - t || 1)));
    view.x = -(l + r) / 2; view.y = -(t + b) / 2;
  }

  const select = (n) => {
    picked = n;
    card.replaceChildren(...(n ? [h('b.ell', {}, `${n.p.icon ? `${n.p.icon} ` : ''}${name(n.p)}`), h('small.muted', {}, `Связей: ${n.near.size}`), h('button.btn.primary', { onclick: () => go(`#/p/${n.p.id}`) }, 'Открыть')] : []));
    card.classList.toggle('on', !!n);
    wake();
  };

  async function load() {
    toggle.classList.toggle('on', rows);
    const data = await graphData(rows);
    if (!alive) return;
    const old = new Map(nodes.map((n) => [n.p.id, n]));
    nodes = data.pages.map((p, i) => {
      const a = i * 2.4; const r = 30 * Math.sqrt(i + 1);
      const spot = old.get(p.id) || spots.get(p.id) || { x: Math.cos(a) * r, y: Math.sin(a) * r };
      return { p, x: spot.x, y: spot.y, vx: 0, vy: 0, near: new Set() };
    });
    const byId = new Map(nodes.map((n) => [n.p.id, n]));
    edges = data.edges.map(([a, b]) => [byId.get(a), byId.get(b)]);
    for (const [a, b] of edges) { a.near.add(b); b.near.add(a); }
    count.textContent = `Точек: ${nodes.length}, связей: ${edges.length}`;
    heat = 1;
    const target = focus && byId.get(focus);
    select(picked ? byId.get(picked.p.id) || null : target || null);
    if (target) { view.x = -target.x; view.y = -target.y; view.k = 1.3; }
  }

  // пружины по связям, отталкивание всех от всех, лёгкая тяга к центру
  function tick() {
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = a.x - b.x || 0.1; const dy = a.y - b.y || 0.1; const d2 = dx * dx + dy * dy;
        if (d2 > 160000) continue;
        const f = (2200 / Math.max(d2, 100)) * heat;
        a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
      }
      a.vx -= a.x * 0.012 * heat; a.vy -= a.y * 0.012 * heat;
    }
    for (const [a, b] of edges) {
      const dx = b.x - a.x; const dy = b.y - a.y; const d = Math.hypot(dx, dy) || 1;
      const f = ((d - 80) / d) * 0.04 * heat;
      a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
    }
    for (const n of nodes) {
      if (gesture?.node === n) { n.vx = n.vy = 0; continue; }
      n.vx *= 0.82; n.vy *= 0.82;
      n.x += Math.max(-20, Math.min(20, n.vx)); n.y += Math.max(-20, Math.min(20, n.vy));
      spots.set(n.p.id, { x: n.x, y: n.y });
    }
    heat *= 0.985;
  }
  // при отдалении точки не превращаются в пыль
  const radius = (n) => (4.5 + Math.min(9, Math.sqrt(n.near.size) * 2.2)) * Math.max(1, 0.85 / view.k);
  function draw() {
    const dpr = devicePixelRatio || 1;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);
    g.translate(width / 2, height / 2); g.scale(view.k, view.k); g.translate(view.x, view.y);
    const on = hover || picked;
    const lit = (n) => !on || n === on || on.near.has(n);
    g.lineWidth = 1 / view.k;
    for (const [a, b] of edges) {
      const strong = on && (a === on || b === on);
      g.strokeStyle = strong ? colors.accent : colors.text; g.globalAlpha = strong ? 0.75 : on ? 0.06 : 0.18;
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    }
    g.textAlign = 'center'; g.textBaseline = 'top';
    g.font = `${12 / view.k}px ${colors.font}`;
    for (const n of nodes) {
      const r = radius(n);
      g.globalAlpha = lit(n) ? 1 : 0.2;
      g.fillStyle = n === on ? colors.accent : n.p.type === 'database' ? colors.muted : colors.text;
      g.beginPath(); g.arc(n.x, n.y, r, 0, Math.PI * 2); g.fill();
      if ((on && lit(n)) || view.k > 0.75 || nodes.length <= 40 || n.near.size > 4) { g.fillStyle = colors.text; g.globalAlpha = lit(n) ? 0.85 : 0.15; g.fillText(name(n.p).slice(0, view.k < 0.75 ? 16 : 32), n.x, n.y + r + 4 / view.k); }
    }
    g.globalAlpha = 1;
  }
  function loop() {
    frame = 0;
    if (!alive) return;
    if (heat > 0.02) { tick(); if (auto) fit(); }
    draw();
    if (heat > 0.02) wake();
  }
  function wake() { if (!frame && alive) frame = requestAnimationFrame(loop); }
  const resize = () => {
    const dpr = devicePixelRatio || 1;
    width = box.clientWidth; height = box.clientHeight;
    canvas.width = width * dpr; canvas.height = height * dpr;
    const css = getComputedStyle(document.documentElement);
    colors = { text: getComputedStyle(box).color, muted: css.getPropertyValue('--muted').trim() || '#888', accent: '#d9822b', font: getComputedStyle(document.body).fontFamily };
    wake();
  };

  const world = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left - width / 2) / view.k - view.x, y: (e.clientY - r.top - height / 2) / view.k - view.y }; };
  const at = (e) => { const p = world(e); return [...nodes].reverse().find((n) => Math.hypot(n.x - p.x, n.y - p.y) < radius(n) + 9 / view.k) || null; };
  const zoom = (factor, e) => {
    const before = world(e);
    view.k = Math.max(0.15, Math.min(4, view.k * factor));
    const after = world(e);
    view.x += after.x - before.x; view.y += after.y - before.y;
    wake();
  };
  const spread = () => { const [a, b] = [...pointers.values()]; return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 }; };
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, e); auto = false;
    gesture = pointers.size === 2 ? { pinch: spread().d } : { node: at(e), x: e.clientX, y: e.clientY, moved: false };
  };
  canvas.onpointermove = (e) => {
    if (!pointers.has(e.pointerId)) { const n = at(e); if (n !== hover) { hover = n; canvas.style.cursor = n ? 'pointer' : 'grab'; wake(); } return; }
    pointers.set(e.pointerId, e);
    if (pointers.size === 2 && gesture?.pinch) { const s = spread(); zoom(s.d / gesture.pinch, s); gesture.pinch = s.d; return; }
    if (!gesture || gesture.pinch) return;
    const dx = e.clientX - gesture.x; const dy = e.clientY - gesture.y;
    if (!gesture.moved && Math.hypot(dx, dy) < 5) return;
    gesture.moved = true; gesture.x = e.clientX; gesture.y = e.clientY;
    if (gesture.node) { gesture.node.x += dx / view.k; gesture.node.y += dy / view.k; heat = Math.max(heat, 0.35); } else { view.x += dx / view.k; view.y += dy / view.k; }
    wake();
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => {
    pointers.delete(e.pointerId);
    const was = gesture;
    if (!pointers.size) gesture = null;
    if (e.type !== 'pointerup' || !was || was.pinch || was.moved) return;
    // мышью открываем сразу, пальцем первый тап подсвечивает, второй открывает
    if (was.node && (e.pointerType === 'mouse' || was.node === picked)) go(`#/p/${was.node.p.id}`); else select(was.node);
  };
  canvas.onwheel = (e) => { e.preventDefault(); auto = false; zoom(Math.exp(-e.deltaY * 0.0015), e); };
  box.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true }); // свайп по графу не открывает меню

  const watch = new ResizeObserver(resize); watch.observe(box);
  const theme = new MutationObserver(resize); theme.observe(document.documentElement, { attributes: true });
  let timer;
  const off = store.on(() => { clearTimeout(timer); timer = setTimeout(load, 300); });
  cleanup.push(() => { alive = false; cancelAnimationFrame(frame); clearTimeout(timer); watch.disconnect(); theme.disconnect(); off(); });
  app.graph = () => ({ nodes: nodes.map((n) => ({ id: n.p.id, title: n.p.title, ...(() => { const r = canvas.getBoundingClientRect(); return { sx: r.left + width / 2 + (n.x + view.x) * view.k, sy: r.top + height / 2 + (n.y + view.y) * view.k }; })() })), edges: edges.map(([a, b]) => [a.p.title, b.p.title]), heat });
  resize(); load();
}
