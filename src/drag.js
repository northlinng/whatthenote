// Перетаскивание на pointer events (мышь и палец одинаково): блоки, колонки, строки и столбцы таблиц.
import { moveTableRow, moveTableColumn } from '@tiptap/pm/tables';
import { h } from './ui.js';

/** Блок, которым можно двигать: верхний уровень или прямой ребёнок колонки. */
export function blockAt(editor, pos) {
  const { doc } = editor.state;
  const at = Math.min(pos ?? editor.state.selection.from, doc.content.size);
  const $p = doc.resolve(at);
  let from;
  if ($p.depth >= 3 && $p.node(1).type.name === 'columns') from = $p.before(3);
  else if ($p.depth === 2 && $p.node(1).type.name === 'columns' && $p.nodeAfter) from = at;
  else from = $p.depth ? $p.before(1) : at;
  const node = doc.nodeAt(from);
  return node && { from, to: from + node.nodeSize, node };
}

/** Вырезает блок; опустевшую колонку убирает, а одинокую — разворачивает. */
export function cut(tr, from) {
  const node = tr.doc.nodeAt(from);
  const $p = tr.doc.resolve(from);
  if ($p.parent.type.name === 'column' && $p.parent.childCount === 1) {
    const columns = $p.node($p.depth - 1); const start = $p.before($p.depth - 1); const mine = $p.index($p.depth - 1);
    const rest = []; columns.forEach((c, _, i) => { if (i !== mine) rest.push(c); });
    if (rest.length > 1) tr.replaceWith(start, start + columns.nodeSize, columns.type.create(columns.attrs, rest));
    else tr.replaceWith(start, start + columns.nodeSize, rest[0].content);
  } else tr.delete(from, from + node.nodeSize);
  return node;
}

function blocks(editor) {
  const list = [];
  editor.state.doc.forEach((node, from) => {
    if (node.type.name === 'columns') node.forEach((col, offset, ci) => col.forEach((child, inner) => list.push({ from: from + 1 + offset + 1 + inner, node: child, top: from, col: ci, cols: node.childCount })));
    else list.push({ from, node, top: from, col: -1, cols: 0 });
  });
  return list.map((b) => ({ ...b, rect: editor.view.nodeDOM(b.from)?.getBoundingClientRect?.() })).filter((b) => b.rect);
}

function target(editor, x, y, source) {
  const list = blocks(editor).filter((b) => b.from !== source);
  if (!list.length) return null;
  const dist = (r) => Math.max(r.top - y, 0, y - r.bottom) * 4 + Math.max(r.left - x, 0, x - r.right);
  const b = list.reduce((best, c) => (dist(c.rect) < dist(best.rect) ? c : best));
  const r = b.rect;
  const edge = Math.min(72, r.width * 0.16);
  const src = editor.state.doc.nodeAt(source);
  const canSplit = innerWidth > 760 && src?.type.name !== 'columns' && b.node.type.name !== 'columns' && b.cols < 4 && y > r.top && y < r.bottom;
  if (canSplit && x > r.right - edge) return { ...b, side: 'right' };
  if (canSplit && x < r.left + edge) return { ...b, side: 'left' };
  return { ...b, side: y < r.top + r.height / 2 ? 'before' : 'after' };
}

export function drop(editor, source, t) {
  const { schema } = editor.state;
  const tr = editor.state.tr;
  // метка цели переживает перестройку колонок: ищем тот же узел после вырезания
  const goal = t.node; const moved = cut(tr, source);
  let pos = null; tr.doc.descendants((n, p) => { if (n === goal) pos = p; return pos === null; });
  if (pos === null) return false;
  if (t.side === 'before' || t.side === 'after') tr.insert(t.side === 'before' ? pos : pos + goal.nodeSize, moved);
  else {
    const make = (content) => schema.nodes.column.create(null, content);
    const $p = tr.doc.resolve(pos);
    if ($p.parent.type.name === 'column') {
      const colPos = $p.before($p.depth); const col = tr.doc.nodeAt(colPos);
      tr.insert(t.side === 'left' ? colPos : colPos + col.nodeSize, make(moved));
    } else {
      const pair = t.side === 'left' ? [make(moved), make(goal)] : [make(goal), make(moved)];
      tr.replaceWith(pos, pos + goal.nodeSize, schema.nodes.columns.create(null, pair));
    }
  }
  try { tr.doc.check(); } catch { return false; }
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

// общий жест: клик, если палец не поехал; иначе перетаскивание
function gesture(el, { start, move, end, click }) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    const x = e.clientX; const y = e.clientY; let dragging = false; let scroller; let frame; let last = e;
    el.setPointerCapture(e.pointerId);
    const scroll = () => {
      const main = el.closest('main'); if (!main) return;
      const r = main.getBoundingClientRect();
      const v = last.clientY < r.top + 60 ? -10 : last.clientY > r.bottom - 60 ? 10 : 0;
      if (v) { main.scrollTop += v; move(last); }
      scroller = requestAnimationFrame(scroll);
    };
    const onMove = (m) => {
      last = m;
      if (!dragging && Math.hypot(m.clientX - x, m.clientY - y) > 5) { dragging = true; if (start(e) === false) return stop(); scroll(); }
      if (dragging) { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => move(m)); }
    };
    const stop = () => { el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onCancel); cancelAnimationFrame(scroller); cancelAnimationFrame(frame); };
    const onUp = (u) => { stop(); if (dragging) end(u); else click?.(); };
    const onCancel = () => { stop(); if (dragging) end(null); };
    el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onCancel);
  });
}

export function mountDrag(editor, wrap, handle, menuFor) {
  const line = h('div.drop-line.hidden');
  const rowGrip = h('button.grip.grip-row.hidden', { type: 'button', title: 'Строка: тащи или жми' }, '⋮⋮');
  const colGrip = h('button.grip.grip-col.hidden', { type: 'button', title: 'Столбец: тащи или жми' }, '⋯');
  const plus = h('button.plus', { type: 'button', title: 'Добавить блок (Alt — сверху)' }, '+');
  wrap.append(rowGrip, colGrip, plus);
  // ловим мышь по всей странице, чтобы кнопки появлялись и на полях
  const surface = wrap.closest('.page') || wrap;
  document.body.append(line);
  let hover = null; let cell = null; let goal = null; let ghost = null;

  const place = (el, top, left, width, height) => { el.style.top = `${top}px`; el.style.left = `${left}px`; if (width !== undefined) el.style.width = `${width}px`; if (height !== undefined) el.style.height = `${height}px`; };
  function showHandle(from) {
    const dom = editor.view.nodeDOM(from);
    if (!dom?.getBoundingClientRect) return;
    hover = from;
    const r = dom.getBoundingClientRect(); const w = wrap.getBoundingClientRect();
    const inColumn = !!dom.parentElement?.closest('[data-column]');
    handle.style.display = 'block';
    const left = (inColumn ? r.left - w.left : 0) - (innerWidth > 760 ? 26 : 17);
    place(handle, r.top - w.top + 2, left);
    plus.style.display = 'block'; place(plus, r.top - w.top + 2, left - 24);
  }
  function showGrips(td) {
    cell = td;
    const table = td.closest('table'); const w = wrap.getBoundingClientRect(); const t = table.getBoundingClientRect(); const c = td.getBoundingClientRect();
    rowGrip.classList.remove('hidden'); colGrip.classList.remove('hidden');
    place(rowGrip, c.top - w.top + c.height / 2 - 11, t.left - w.left - 9);
    place(colGrip, t.top - w.top - 9, c.left - w.left + c.width / 2 - 13);
  }
  const hideGrips = () => { rowGrip.classList.add('hidden'); colGrip.classList.add('hidden'); cell = null; };

  plus.onmousedown = (e) => e.preventDefault();
  plus.onclick = (e) => {
    const b = blockAt(editor, hover); if (!b) return;
    const empty = b.node.type.name === 'paragraph' && !b.node.childCount;
    const at = empty ? b.from : e.altKey ? b.from : b.to;
    const chain = editor.chain();
    if (!empty) chain.insertContentAt(at, { type: 'paragraph' });
    chain.focus(at + 1).insertContent('/').run();
    handle.style.display = plus.style.display = 'none';
  };
  const onMove = (e) => {
    if (!editor.isEditable || e.pointerType === 'touch' || e.buttons || e.target === handle || e.target.closest('.grip,.plus')) return;
    const td = e.target.closest('td,th');
    if (td && wrap.contains(td)) showGrips(td); else if (cell) hideGrips();
    const list = blocks(editor);
    const y = e.clientY;
    const inRow = list.filter((b) => y >= b.rect.top && y <= b.rect.bottom);
    const b = inRow.find((x) => e.clientX <= x.rect.right) || inRow.at(-1);
    if (b) showHandle(b.from);
  };
  surface.addEventListener('pointermove', onMove);
  // на телефоне ручка живёт у блока с курсором
  const follow = () => {
    if (!editor.isEditable || !matchMedia('(pointer: coarse)').matches) return;
    const b = blockAt(editor); if (b) showHandle(b.from);
    const at = editor.view.domAtPos(editor.state.selection.from).node;
    const td = (at.nodeType === 1 ? at : at.parentElement)?.closest('td,th');
    if (td) showGrips(td); else hideGrips();
  };
  editor.on('selectionUpdate', follow); editor.on('focus', follow);

  gesture(handle, {
    click: () => menuFor(handle, hover),
    start: () => {
      const dom = editor.view.nodeDOM(hover);
      if (!dom) return false;
      dom.classList.add('dragging');
      ghost = dom;
      navigator.vibrate?.(8);
    },
    move: (e) => {
      goal = target(editor, e.clientX, e.clientY, hover);
      if (!goal) return line.classList.add('hidden');
      const r = goal.rect; line.classList.remove('hidden');
      if (goal.side === 'left' || goal.side === 'right') place(line, r.top, goal.side === 'left' ? r.left - 8 : r.right + 5, 4, r.height);
      else place(line, (goal.side === 'before' ? r.top - 3 : r.bottom), r.left, r.width, 4);
    },
    end: (e) => {
      line.classList.add('hidden'); ghost?.classList.remove('dragging');
      if (e && goal) drop(editor, hover, goal);
      goal = null; handle.style.display = plus.style.display = 'none';
    },
  });

  // строки и столбцы таблицы
  for (const [grip, axis] of [[rowGrip, 'row'], [colGrip, 'col']]) {
    let from; let to; let table;
    const rows = () => [...table.querySelectorAll('tr')];
    const index = (el) => (axis === 'row' ? rows().indexOf(el.parentElement) : [...el.parentElement.children].indexOf(el));
    const inside = () => { const p = editor.view.posAtDOM(cell, 0); editor.commands.setTextSelection(p + 1); return p + 1; };
    gesture(grip, {
      click: () => { if (cell) menuFor(grip, inside(), axis); },
      start: () => { if (!cell) return false; table = cell.closest('table'); from = index(cell); to = from; },
      move: (e) => {
        const cells = axis === 'row' ? rows() : [...rows()[0].children];
        const at = axis === 'row' ? e.clientY : e.clientX;
        to = cells.findIndex((c) => { const r = c.getBoundingClientRect(); return at < (axis === 'row' ? r.bottom : r.right); });
        if (to < 0) to = cells.length - 1;
        const r = cells[to].getBoundingClientRect(); const t = table.getBoundingClientRect(); const after = to > from;
        line.classList.remove('hidden');
        if (axis === 'row') place(line, after ? r.bottom - 2 : r.top - 2, t.left, t.width, 4);
        else place(line, t.top, after ? r.right - 2 : r.left - 2, 4, t.height);
      },
      end: (e) => {
        line.classList.add('hidden');
        if (!e || to === from || !cell) return;
        const pos = inside();
        (axis === 'row' ? moveTableRow : moveTableColumn)({ from, to, pos, select: false })(editor.state, (tr) => editor.view.dispatch(tr));
        hideGrips();
      },
    });
  }

  // ширина колонок: тянем за зазор между ними
  wrap.addEventListener('pointerdown', (e) => {
    const box = e.target.matches?.('[data-columns]') ? e.target : null;
    if (!box || !editor.isEditable) return;
    const cols = [...box.children];
    const i = cols.findIndex((c) => c.getBoundingClientRect().left > e.clientX) - 1;
    if (i < 0) return;
    e.preventDefault(); box.setPointerCapture(e.pointerId);
    const [a, b] = [cols[i], cols[i + 1]];
    const wa = a.getBoundingClientRect().width; const wb = b.getBoundingClientRect().width;
    const total = (+a.style.flexGrow || 1) + (+b.style.flexGrow || 1); const x = e.clientX; let share = wa / (wa + wb);
    box.classList.add('resizing');
    const move = (m) => { share = Math.min(0.85, Math.max(0.15, (wa + m.clientX - x) / (wa + wb))); a.style.flexGrow = total * share; b.style.flexGrow = total * (1 - share); };
    const up = () => {
      box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); box.classList.remove('resizing');
      const tr = editor.state.tr;
      for (const [el, w] of [[a, total * share], [b, total * (1 - share)]]) { const pos = editor.view.posAtDOM(el, 0) - 1; tr.setNodeMarkup(pos, null, { w: Math.round(w * 100) / 100 }); }
      editor.view.dispatch(tr);
    };
    box.addEventListener('pointermove', move); box.addEventListener('pointerup', up);
  });

  return () => { surface.removeEventListener('pointermove', onMove); line.remove(); };
}
