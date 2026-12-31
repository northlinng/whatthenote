// Внешний вид: тема, обои, масштаб контента, логотип. Тема и обои едут за аккаунтом.
import { h } from './ui.js';
import { api } from './store.js';
import { app, local, refreshMe } from './state.js';

const DEFAULTS = { theme: 'auto', wall: 'dots', dim: 72 };
export const prefs = () => ({ ...DEFAULTS, ...local.get('wtn-prefs') });

export const WALLS = [['none', 'Чисто'], ['dots', 'Точки'], ['grid', 'Клетка'], ['lines', 'Тетрадь'], ['diag', 'Штрих'], ['waves', 'Волны'], ['stars', 'Искры'], ['crosses', 'Крестики'], ['rings', 'Круги'], ['topo', 'Рельеф']];

const media = matchMedia('(prefers-color-scheme: dark)');
export function applyLook() {
  const p = prefs(); const root = document.documentElement;
  const dark = p.theme === 'dark' || (p.theme === 'auto' && media.matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0d0d0c' : '#f7f5ef');
  const url = app.me?.user.wallpaper || (app.me ? '' : local.get('wtn-me')?.user.wallpaper) || '';
  const custom = p.wall === 'custom' && /^\/u\/[\w-]+\/wallpaper\?v=[\w.]+$/.test(url);
  root.dataset.wall = custom ? 'custom' : WALLS.some(([w]) => w === p.wall) ? p.wall : 'dots';
  root.style.setProperty('--custom', custom ? `url("${url}")` : 'none');
  root.style.setProperty('--dim', `${Math.min(95, Math.max(20, p.dim))}%`);
  root.style.setProperty('--zoom', local.get('wtn-zoom') || 1);
}
media.addEventListener('change', applyLook);

let timer;
export function setPrefs(patch) {
  local.set('wtn-prefs', { ...prefs(), ...patch });
  applyLook();
  clearTimeout(timer);
  timer = setTimeout(() => api('/api/me', { method: 'PATCH', json: { prefs: patch } }).then(refreshMe).catch(() => { /* офлайн: останется на этом устройстве */ }), 600);
}
/** Настройки с сервера главнее локальных — чтобы на новом устройстве было как дома. */
export function adoptPrefs(remote) {
  if (remote && Object.keys(remote).length) local.set('wtn-prefs', { ...prefs(), ...remote });
  applyLook();
}

export const zoom = () => local.get('wtn-zoom') || 1;
export function setZoom(z) {
  const next = Math.round(Math.min(2, Math.max(0.8, z)) * 100) / 100;
  local.set('wtn-zoom', next);
  document.documentElement.style.setProperty('--zoom', next);
  dispatchEvent(new Event('wtn-zoom'));
}

export const wallLayer = () => h('div.wall');
export const logo = () => h('div.logo', {}, h('img.light', { src: '/icons/logo-light.png', alt: 'masterplan' }), h('img.dark', { src: '/icons/logo-dark.png', alt: 'masterplan' }));
export const avatar = (user, cls = '') => h(`span.avatar${cls}`, {}, user.avatar ? h('img', { src: user.avatar, alt: '' }) : (user.name || '?')[0].toUpperCase());

export const GRADIENTS = ['linear-gradient(120deg,#2b2b2e,#6b6b70)', 'linear-gradient(120deg,#fdf6e6,#cfc6b1)', 'linear-gradient(120deg,#d7d9de,#8d919b)', 'linear-gradient(120deg,#0b0b0b,#2e2e31)', 'linear-gradient(120deg,#14182b,#3a3f66)', 'linear-gradient(120deg,#e8e1d3,#f7f3ea)'];
export const COVER_NAMES = ['graphite', 'paper', 'mist', 'coal', 'night', 'linen'];
