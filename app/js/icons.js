// Inline SVG icons (24×24 grid, stroke = currentColor, no fills except where noted).
// Use: el.innerHTML = icons.search (20 px)  or  icon('search', 18).  Unknown names give ''.
const PATHS = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronUp: '<path d="m6 15 6-6 6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  camera: '<path d="M4 8.5h3.2L8.8 6h6.4l1.6 2.5H20a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.2" r="3.4"/>',
  image: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4.5 17.5 4.8-4.8 3.7 3.7 2.2-2.2 4.3 4.3"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.9 12.2a1 1 0 0 0 1 .9h7.2a1 1 0 0 0 1-.9L17.5 7M10.2 11v5.5M13.8 11v5.5"/>',
  edit: '<path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z"/><path d="m14.5 7.5 3 3"/>',
  move: '<path d="M12 3v18M3 12h18M9 5.5l3-3 3 3M9 18.5l3 3 3-3M5.5 9l-3 3 3 3M18.5 9l3 3-3 3"/>',
  transfer: '<path d="M4 8h13M14 4.5 17.5 8 14 11.5M20 16H7M10 12.5 6.5 16l3.5 3.5"/>',
  rotate: '<path d="M19 12a7 7 0 1 1-2.05-4.95"/><path d="M19 4v4h-4"/>',
  pin: '<path d="M12 21s6.5-5.8 6.5-11.2a6.5 6.5 0 0 0-13 0C5.5 15.2 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.3"/>',
  cube: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  layers: '<path d="m12 4 8 4-8 4-8-4z"/><path d="m4 12 8 4 8-4M4 16l8 4 8-4"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  alert: '<path d="M10.3 4.6 2.9 17.4a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0z"/><path d="M12 9.5V14M12 17.2v.01"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.01"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  device: '<rect x="7" y="3" width="10" height="18" rx="2.2"/><path d="M11 18h2"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  // データ: a sheet with rows (物の一覧), saving into a tray (バックアップを保存), turning back (バックアップから戻す).
  table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10"/>',
  download: '<path d="M12 4v10.5M7.8 10.3 12 14.5l4.2-4.2"/><path d="M4.5 14.5v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  expand: '<path d="M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6"/>',
  shrink: '<path d="M14 10h5M14 10V5M10 14H5M10 14v5M14 10l6-6M10 14l-6 6"/>',
  restore: '<path d="M5 12.5a7 7 0 1 0 2.1-5L5 9.6"/><path d="M5 4.8v4.8h4.8"/><path d="M12 8.5V12l2.6 1.6"/>',
  refresh: '<path d="M19.5 10A7.8 7.8 0 0 0 5.7 7.2L4 9M4 4.5V9h4.5"/><path d="M4.5 14a7.8 7.8 0 0 0 13.8 2.8L20 15M20 19.5V15h-4.5"/>',
  home: '<path d="M4 11 12 4l8 7"/><path d="M6 9.5V20h12V9.5"/>',
  tap: '<path d="M9 11.5V5.8a1.6 1.6 0 0 1 3.2 0v4.7m0-1a1.6 1.6 0 0 1 3.2 0v1.2m0-.4a1.6 1.6 0 0 1 3.2 0v3.9A6.2 6.2 0 0 1 12.4 20h-.8a5.5 5.5 0 0 1-4.3-2.1l-2.9-3.6a1.6 1.6 0 0 1 2.3-2.2L9 14"/>',
  drawer: '<rect x="3.5" y="6" width="17" height="12" rx="1.5"/><path d="M9.5 12h5"/>',
  shelf: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 12h16"/>',
  door: '<rect x="5" y="3.5" width="14" height="17" rx="1.5"/><path d="M15.5 10.5v3"/>',
  slide: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M12 5v14"/><circle cx="9.3" cy="12" r=".9"/><circle cx="14.7" cy="12" r=".9"/>',
  hang: '<path d="M3.5 5.5h17"/><path d="M12 9.6V8a1.6 1.6 0 1 1 1.6-1.6"/><path d="M12 9.6 4.6 15.6a.8.8 0 0 0 .5 1.4h13.8a.8.8 0 0 0 .5-1.4z"/>',
  lid: '<path d="M5 12h14v7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19z"/><path d="M19.5 9.6 6 5.2"/><path d="M9.5 15.5h5"/>',
  bookmark: '<path d="M7.2 3.8h9.6a1.2 1.2 0 0 1 1.2 1.2v15.2l-6-4.3-6 4.3V5a1.2 1.2 0 0 1 1.2-1.2z"/>',
  // 使用中 (taken out of its place), しまった (put back), 貸し出し中 (handed to someone).
  takeOut: '<path d="M4 13.5v5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-5"/><path d="M12 15V4M7.8 8.2 12 4l4.2 4.2"/>',
  putAway: '<path d="M4 13.5v5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-5"/><path d="M12 4v11M7.8 10.8 12 15l4.2-4.2"/>',
  lend: '<circle cx="15.5" cy="8" r="3.3"/><path d="M9.5 20a6 6 0 0 1 12 0"/><path d="M2.5 12.5h6M6.3 10l2.5 2.5-2.5 2.5"/>',
  // 左右を入れ替える: two halves mirrored across a dashed axis.
  swap: '<path d="M12 3.5v2.2M12 8.6v2.2M12 13.7v2.2M12 18.8v1.7"/><path d="M9 6.5 3.5 17.5H9zM15 6.5l5.5 11H15z"/>',
  grid: '<rect x="4" y="4" width="6.6" height="6.6" rx="1.4"/><rect x="13.4" y="4" width="6.6" height="6.6" rx="1.4"/>'
    + '<rect x="4" y="13.4" width="6.6" height="6.6" rx="1.4"/><rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.4"/>',
  grip: '<circle cx="9" cy="6" r=".9"/><circle cx="15" cy="6" r=".9"/><circle cx="9" cy="12" r=".9"/><circle cx="15" cy="12" r=".9"/><circle cx="9" cy="18" r=".9"/><circle cx="15" cy="18" r=".9"/>',
  // Brand mark: a chest of drawers with a strip of masking tape (style .logo-tape with --tape).
  logo: '<rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M4 9.2h16M4 14.8h16M10.5 6.4h3M10.5 12h3M10.5 17.6h3"/>'
    + '<path class="logo-tape" d="M13.6 10.2 20.6 8.4l.6 2.4-7 1.8z" fill="currentColor" stroke="none"/>',
};

function svg(body, size) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8"`
    + ` stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

export const icons = Object.freeze(Object.fromEntries(Object.entries(PATHS).map(([k, d]) => [k, svg(d, 20)])));

export function icon(name, size = 20) {
  const body = PATHS[name];
  if (!body) return '';
  return size === 20 ? icons[name] : svg(body, size);
}

export default icons;
