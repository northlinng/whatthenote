import { icon, icon as svg } from './icons.js';

const phone = () => innerWidth <= 760;
// даём проиграть анимацию ухода и только потом убираем из DOM
export function dismiss(el) {
  if (!el || el.classList.contains('out')) return;
  el.classList.add('out');
  setTimeout(() => el.remove(), 170);
}

export function h(tag, attrs = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ` ${v}`;
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');

let layers = [];
export function closePopovers(from = 0) { layers.splice(from).forEach(dismiss); }
document.addEventListener('pointerdown', (e) => {
  const i = layers.findLastIndex((l) => l.contains(e.target));
  if (!e.target.closest('.modal-bg')) closePopovers(i + 1);
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (layers.length) closePopovers(layers.length - 1); else dismiss(document.querySelector('.modal-bg:last-of-type')); } });

export function popover(anchor, content) {
  const depth = layers.findIndex((l) => l.contains(anchor));
  closePopovers(depth + 1);
  const el = h('div.popover', {}, content);
  document.body.append(el);
  layers.push(el);
  if (phone()) {
    el.classList.add('sheet');
    // над клавиатурой iOS
    const vv = window.visualViewport;
    const place = () => { if (!el.isConnected) return vv.removeEventListener('resize', place); el.style.bottom = `${Math.max(0, innerHeight - vv.height - vv.offsetTop)}px`; };
    vv?.addEventListener('resize', place);
    return el;
  }
  const r = anchor.getBoundingClientRect();
  el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8))}px`;
  const below = r.bottom + 4;
  const flip = below + el.offsetHeight > innerHeight - 8;
  el.style.top = `${flip ? Math.max(8, r.top - el.offsetHeight - 4) : below}px`;
  if (flip) el.classList.add('up');
  return el;
}
const MENU_ICONS = { '↔': 'wide', '⧉': 'copy', '📂': 'move', '⬇️': 'download', '⬆️': 'upload', '📥': 'upload', '🖨': 'print', '🗑': 'trash', '↑': 'up', '↓': 'arrowDown', '✎': 'edit', '＋': 'plus', '✕': 'close', '🔑': 'key', '⎋': 'logout' };
// items: [icon, label, fn] | '-' | string-заголовок
export function menu(anchor, items) {
  return popover(anchor, items.filter(Boolean).map((it) => {
    if (it === '-') return h('hr');
    if (typeof it === 'string') return h('div.menu-title', {}, it);
    const [icon, label, fn] = it;
    return h('button.menu-item', { onclick: (e) => { e.stopPropagation(); closePopovers(); fn(); } }, h('span.mi', {}, typeof icon === 'string' && MENU_ICONS[icon] ? svg(MENU_ICONS[icon]) : icon), label);
  }));
}
export function modal(title, content) {
  closePopovers();
  const bg = h('div.modal-bg', { onclick: (e) => { if (e.target === bg) dismiss(bg); } });
  bg.append(h('div.modal', {}, h('div.modal-head', {}, h('b', {}, title), h('button.icon-btn', { onclick: () => dismiss(bg) }, icon('close'))), h('div.modal-body', {}, content)));
  document.body.append(bg);
  return bg;
}
export function toast(msg, action) {
  const el = h('div.toast', {}, msg, action ? h('button', { onclick: action[1] }, action[0]) : null);
  document.body.append(el);
  if (!action) setTimeout(() => dismiss(el), 3500);
}
export function confirmBox(title, ok = 'Да') {
  return new Promise((resolve) => {
    const done = (v) => { dismiss(bg); resolve(v); };
    const bg = modal(title, h('div.row.end', {}, h('button.btn', { onclick: () => done(false) }, 'Отмена'), h('button.btn.primary', { onclick: () => done(true) }, ok)));
  });
}
export function ask(title, value = '', placeholder = '') {
  return new Promise((resolve) => {
    const input = h('input.field', { value, placeholder });
    const done = (v) => { dismiss(bg); resolve(v); };
    const bg = modal(title, h('form', { onsubmit: (e) => { e.preventDefault(); done(input.value.trim()); } }, input, h('button.btn.primary', {}, 'Готово')));
    input.focus();
  });
}
export function form(title, fields) {
  return new Promise((resolve) => {
    const inputs = fields.map((f) => h(f.area ? 'textarea.field' : 'input.field', { name: f.name, placeholder: f.placeholder || '', ...(f.area ? { rows: 4 } : { type: f.type || 'text' }) }));
    inputs.forEach((el, i) => { el.value = fields[i].value || ''; });
    const done = (v) => { dismiss(bg); resolve(v); };
    const bg = modal(title, h('form', { onsubmit: (e) => { e.preventDefault(); done(Object.fromEntries(inputs.map((el) => [el.name, el.value.trim()]))); } }, inputs, h('div.row.end', {}, h('button.btn.primary', {}, 'Готово'))));
    inputs[0].focus();
  });
}
const EMOJI = '📄 📝 📒 📕 📗 📘 📚 🗂 📅 🗓 ✅ ☑️ 📌 📍 ⭐ 🌟 🔥 💡 🧠 🚀 🎯 🏠 🏢 💼 💻 🖥 📱 ⚙️ 🛠 🔧 🔒 🔑 🌍 🌙 ☀️ 🌈 ❤️ 💜 💙 💚 🧡 🐱 🐶 🦊 🐸 🐙 🦄 🍕 🍔 ☕ 🍺 🎮 🎵 🎬 📷 ✈️ 🚗 💰 📈 📊 🧪 🧬 🐞 💀 👻 🤖 👀 🎉 🏆 ⚡ 🧊 🗿 🤡 💩'.split(' ');
export function emojiPicker(anchor, onPick) {
  const input = h('input.field', { placeholder: 'или вставь любой эмодзи', onchange: () => { if (input.value) { closePopovers(); onPick(input.value.trim().slice(0, 8)); } } });
  popover(anchor, [h('div.emoji-grid', {}, EMOJI.map((e) => h('button', { onclick: () => { closePopovers(); onPick(e); } }, e))), input,
    h('button.menu-item', { onclick: () => { closePopovers(); onPick(''); } }, 'Убрать иконку')]);
}
export function download(name, data, type = 'application/octet-stream') {
  const a = h('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
// инпут держим в DOM, пока открыт выбор: оторванный браузер может потерять вместе с результатом
export const pickFile = (accept, multiple = false) => new Promise((resolve) => {
  document.querySelectorAll('input.picker').forEach((x) => x.remove());
  const i = h('input.picker.hidden', { type: 'file', accept, multiple, onchange: () => { i.remove(); resolve([...i.files]); } });
  document.body.append(i);
  i.click();
});
