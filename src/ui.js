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
export function closePopovers(from = 0) { layers.splice(from).forEach((l) => l.remove()); }
document.addEventListener('pointerdown', (e) => {
  const i = layers.findLastIndex((l) => l.contains(e.target));
  if (!e.target.closest('.modal-bg')) closePopovers(i + 1);
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (layers.length) closePopovers(layers.length - 1); else document.querySelector('.modal-bg:last-of-type')?.remove(); } });

export function popover(anchor, content) {
  const depth = layers.findIndex((l) => l.contains(anchor));
  closePopovers(depth + 1);
  const el = h('div.popover', {}, content);
  document.body.append(el);
  layers.push(el);
  const r = anchor.getBoundingClientRect();
  const vh = window.visualViewport?.height || innerHeight;
  el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8))}px`;
  const below = r.bottom + 4;
  el.style.top = `${below + el.offsetHeight > vh - 8 ? Math.max(8, Math.min(r.top, vh) - el.offsetHeight - 4) : below}px`;
  return el;
}
// items: [icon, label, fn] | '-' | string-заголовок
export function menu(anchor, items) {
  return popover(anchor, items.filter(Boolean).map((it) => {
    if (it === '-') return h('hr');
    if (typeof it === 'string') return h('div.menu-title', {}, it);
    const [icon, label, fn] = it;
    return h('button.menu-item', { onclick: (e) => { e.stopPropagation(); closePopovers(); fn(); } }, h('span.mi', {}, icon), label);
  }));
}
export function modal(title, content) {
  closePopovers();
  const bg = h('div.modal-bg', { onclick: (e) => { if (e.target === bg) bg.remove(); } });
  bg.append(h('div.modal', {}, h('div.modal-head', {}, h('b', {}, title), h('button.icon-btn', { onclick: () => bg.remove() }, '✕')), h('div.modal-body', {}, content)));
  document.body.append(bg);
  return bg;
}
export function toast(msg) {
  const el = h('div.toast', {}, msg);
  document.body.append(el);
  setTimeout(() => el.remove(), 3500);
}
export function ask(title, value = '', placeholder = '') {
  return new Promise((resolve) => {
    const input = h('input.field', { value, placeholder });
    const done = (v) => { bg.remove(); resolve(v); };
    const bg = modal(title, h('form', { onsubmit: (e) => { e.preventDefault(); done(input.value.trim()); } }, input, h('button.btn.primary', {}, 'Готово')));
    input.focus();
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
export const pickFile = (accept, multiple = false) => new Promise((resolve) => {
  const i = h('input', { type: 'file', accept, multiple, onchange: () => resolve([...i.files]) });
  i.click();
});
