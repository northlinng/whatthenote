/** Структура: ветки по вложенности слева направо, каждой странице своя строка — подписи не пересекаются. */
export function treeLayout(nodes, measure) {
  const byId = new Map(nodes.map((n) => [n.p.id, n]));
  const kids = new Map(); const roots = [];
  for (const n of [...nodes].sort((a, b) => a.p.order - b.p.order)) {
    const parent = byId.get(n.p.parent);
    n.up = parent || null;
    if (!parent) roots.push(n); else (kids.get(parent) || kids.set(parent, []).get(parent)).push(n);
  }
  const wide = []; let row = 0;
  const place = (n, depth) => {
    n.depth = depth;
    wide[depth] = Math.max(wide[depth] || 0, measure(n));
    const list = kids.get(n) || [];
    if (!list.length) { n.ty = row++ * 34; return; }
    list.forEach((k) => place(k, depth + 1));
    n.ty = (list[0].ty + list.at(-1).ty) / 2;
  };
  // сначала ветки с вложенными, одиночные страницы — внизу
  for (const n of [...roots].sort((a, b) => !kids.has(a) - !kids.has(b))) { place(n, 0); if (kids.has(n)) row += 0.5; }
  const left = [0];
  wide.forEach((w, i) => { left[i + 1] = left[i] + w + 44; });
  for (const n of nodes) n.tx = left[n.depth];
}
