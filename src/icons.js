// Свой набор линейных иконок 24×24.
const P = {
  wide: '<path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4"/>',
  copy: '<rect x="8.500" y="8.500" width="12" height="12" rx="3"/><path d="M15.500 5.500V5a1.500 1.500 0 0 0-1.500-1.500H5A1.500 1.500 0 0 0 3.500 5v9A1.500 1.500 0 0 0 5 15.500h.500"/>',
  move: '<path d="M3.500 7a2 2 0 0 1 2-2H10l2 2.500h6.500a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2zM9 13.500h6m-2.500-2.500 2.500 2.500-2.500 2.500"/>',
  download: '<path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',
  print: '<path d="M7 9V4h10v5M7 17H5a1.500 1.500 0 0 1-1.500-1.500v-5A1.500 1.500 0 0 1 5 9h14a1.500 1.500 0 0 1 1.500 1.500v5A1.500 1.500 0 0 1 19 17h-2M7 14h10v6H7z"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l3 3"/>',
  logout: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M9 12h10"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  home: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  ai: '<path d="M11 4c.8 4.5 2.5 6.2 7 7-4.5.8-6.2 2.5-7 7-.8-4.5-2.5-6.2-7-7 4.5-.8 6.2-2.5 7-7ZM18.5 16.5v4M16.5 18.5h4"/>',
  settings: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M10 3.5h4M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>',
  template: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><path d="M16.5 13.5v6M13.5 16.5h6"/>',
  page: '<path d="M6 4.5A1.5 1.5 0 0 1 7.500 3H14l5 5v11.500a1.500 1.500 0 0 1-1.500 1.500h-10A1.500 1.500 0 0 1 6 19.500zM14 3v5h5M9 13h6M9 16.500h4"/>',
  db: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M3.5 10h17M10 10v9.500"/>',
  chevron: '<path d="m9 5.500 6.500 6.500L9 18.500"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  left: '<path d="m15 5.500-6.500 6.500L15 18.500"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h11"/>',
  dots: '<path d="M5.5 12h.01M12 12h.01M18.500 12h.01" stroke-width="3"/>',
  star: '<path d="m12 3.800 2.5 5.1 5.600.8-4 4 1 5.600-5.100-2.700-5.100 2.700 1-5.600-4-4 5.600-.8z"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  edit: '<path d="M4 20h4L19 9a2.800 2.800 0 0 0-4-4L4 16zM13.500 6.500l4 4"/>',
  send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  smile: '<circle cx="12" cy="12" r="8.500"/><path d="M8.500 14c1 1.500 2.200 2 3.500 2s2.500-.5 3.500-2M9 9.500h.01M15 9.500h.01"/>',
  image: '<rect x="3.500" y="4.500" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.500"/><path d="m5 18 5-5 3 3 3-3 4 4"/>',
  indent: '<path d="M4 5h16M11 10h9M11 14h9M4 19h16M4 9l3.500 3L4 15"/>',
  outdent: '<path d="M4 5h16M11 10h9M11 14h9M4 19h16M7.500 9 4 12l3.500 3"/>',
  check: '<rect x="4" y="4" width="16" height="16" rx="5"/><path d="m8.500 12 2.500 2.500 4.500-5"/>',
  undo: '<path d="M9 6 4.500 10.500 9 15M5 10.500h9a5 5 0 0 1 0 10h-2"/>',
  redo: '<path d="m15 6 4.500 4.500L15 15M19 10.500h-9a5 5 0 0 0 0 10h2"/>',
};
export function icon(name, cls = '') {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name]}</svg>`;
  return t.content.firstChild;
}
export const pIcon = (p) => (p.icon ? p.icon : icon(p.type === 'database' ? 'db' : 'page'));
