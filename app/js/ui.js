// DOM UI for しまいどころ (SPEC §8 and §10): the floating top bar, the bottom sheet (phone) or right-hand panel
// (desktop) with the view-mode screens, the item form, dialogs and toasts.
// render(state) runs on every change. It is idempotent and only touches what changed (keyed DOM updates),
// never recreates the search field (the caret survives) and remembers each screen's scroll position.
import { icon } from './icons.js';

const SNAPS = ['peek', 'half', 'full'];
// 編集欄をたたむ (design 2026-11-25 B): in the edit mode the sheet also goes down to a strip (its handle and a label)
const TUCK_H = 52;
const SNAP_RATIO = { peek: 0.26, half: 0.52, full: 0.9 };
const SEARCH_DELAY = 150;
const TOAST_MS = { info: 3200, success: 2600, error: 6000 };
// toast(text, { long: true }), a note that has to be read to its end (a piece added or copied that sticks out through
// the walls): a second to notice it, then a tenth of a second a character (about 10 characters a second), at least
// its kind's time and at most 10 s. It goes sooner once the user moves on: a panel opened over the page (on a phone
// the catalog's search field and chips lie under the toasts), the phone's sheet pulled up full (its head, with the
// back and camera buttons, lies under them), or the dismiss() toast() returns called (the editor: the piece no longer
// sticks out). One that comes while the phone's sheet is already full lies at the bottom (placeToasts), and a dialog
// opened then takes it away too. Every other toast keeps TOAST_MS.
const TOAST_READ = { first: 1000, perChar: 100, max: 10000 };
const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
const RECENT_COUNT = 6;
// A tap this soon after what was under the finger changed (a dialog opened, a 状態 button took the place of the one
// pressed) is the second half of a double tap, not a choice.
const TAP_SETTLE_MS = 500;
// How near the pointer press that closed a dialog a press on the page must be to count as its echo (see createModals).
const ECHO_PX = 40;
// How long a press of 登録して次へ / 登録する waits for an IME conversion open in the name field to be committed.
const COMPOSE_WAIT_MS = 500;
const RUN_NAME_MAX = 20; // characters of a name the 続けて登録 line shows before it is shortened with …
const TAPE_TILTS = [-2.2, -1.3, -0.5, 0.6, 1.4, 2.1];
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),'
  + 'textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

const T = Object.freeze({
  search: 'しまった物をさがす',
  clearSearch: '検索をクリア',
  loading: '部屋を読み込んでいます…',
  noRoom: 'まだ部屋がありません',
  noRoomWriter: '編集モードで部屋と家具を作りましょう',
  noRoomViewer: '編集できる人が部屋を作ると、ここに表示されます',
  noFurnitureWriter: '編集モードで、部屋に家具を置きましょう',
  noFurnitureViewer: '編集できる人が家具を置くと、ここに表示されます',
  readOnly: '閲覧のみ：このページを編集する権限がありません',
  local: 'この端末の中だけに保存しています',
  localVolatile: 'この端末の中だけに保存しています（ページを閉じると消えます）',
  revoked: 'データを利用できなくなりました。ページを開き直してください。',
  offline: '通信が不安定なため、最新の内容を受け取れていません。自動でつなぎ直しています。',
  reload: '再読み込み',
  overviewHint: '家具をタップすると、引き出しや棚を選べます',
  furnitureHint: '引き出しや棚を選ぶと、中の物が見られます',
  noResults: '見つかりませんでした。別の言葉でも探してみてください。',
  unplaced: '場所が未設定',
  generic: 'うまくいきませんでした。もう一度お試しください。',
  itemMissing: 'この物は見つかりませんでした。ほかの画面で削除された可能性があります。',
  readOnlyAction: '閲覧のみのため、変更できません。',
  photoOnlyEditors: '写真の追加は編集できる人だけが使えます',
  photoType: 'この形式の画像は使えません。JPEG・PNG・WebP・GIFの写真を選んでください。',
  photoTooLarge: '写真のサイズが大きすぎます（20MBまで）。別の写真を選んでください。',
  photoUnreadable: 'この写真は読み込めませんでした。別の写真を選んでください。',
});

// ------------------------------------------------------------------------------------------ helpers

let doc = globalThis.document;
let uidCounter = 0;

function el(tag, props, ...children) {
  const node = doc.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v; // trusted strings only (icons)
      else node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) node.append(c);
  return node;
}

// Records come repaired from the store, but a name can still be empty.
const roomName = (r) => (typeof r?.name === 'string' && r.name.trim() ? r.name : '名前のない部屋');
const itemName = (i) => (typeof i?.name === 'string' && i.name.trim() ? i.name : '名前のない物');

function iconEl(name, size = 20, cls = 'ic') {
  const span = doc.createElement('span');
  span.className = cls;
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = icon(name, size);
  return span;
}

function button(cls, iconName, label, attrs = {}) {
  return el('button', { type: 'button', class: `btn ${cls}`, ...attrs }, iconName ? iconEl(iconName, 18) : null, el('span', { text: label }));
}

function setText(node, text) {
  const t = String(text ?? '');
  if (node.textContent !== t) node.textContent = t;
}

function setAttr(node, name, value) {
  if (value == null || value === false) {
    if (node.hasAttribute(name)) node.removeAttribute(name);
    return;
  }
  const v = value === true ? '' : String(value);
  if (node.getAttribute(name) !== v) node.setAttribute(name, v);
}

function show(node, visible) {
  if (node.hidden === !!visible) node.hidden = !visible;
}

// True when any dependency differs (by identity) from the previous call for this holder.
function depsChanged(holder, deps) {
  const prev = holder.__deps;
  if (prev && prev.length === deps.length && prev.every((d, i) => d === deps[i])) return false;
  holder.__deps = deps;
  return true;
}

// Reuses children by key and keeps them in list order. `parent` must hold keyed children only.
function syncKeyed(parent, list, keyOf, create, update) {
  const existing = new Map();
  for (const child of Array.from(parent.children)) existing.set(child.dataset.key, child);
  let index = 0;
  for (const item of list) {
    const key = String(keyOf(item));
    let node = existing.get(key);
    if (node) existing.delete(key);
    else {
      node = create(item);
      node.dataset.key = key;
      node.__new = true;
    }
    update(node, item);
    node.__new = false;
    const at = parent.children[index];
    if (at !== node) parent.insertBefore(node, at || null);
    index += 1;
  }
  for (const node of existing.values()) node.remove();
}

const uid = (prefix) => `${prefix}-${(uidCounter += 1)}`;

function hashOf(str) {
  let h = 2166136261;
  for (const ch of String(str ?? '')) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function firstChar(name) {
  const s = String(name ?? '').trim();
  return (Array.from(s)[0] || '?').toUpperCase();
}

// Rough rendered width (px) of a label: CJK and kana take 1em, Latin and digits about 0.62em.
function textWidth(text, px) {
  let w = 0;
  for (const ch of String(text ?? '')) w += ch.codePointAt(0) < 0x2000 ? px * 0.62 : px;
  return w;
}

function formatDate(ms) {
  const d = new Date(ms);
  return Number.isFinite(d.getTime()) ? `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日` : '';
}

const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(String(c ?? '')) ? c : null);
const pct = (v) => `${(Math.max(0, v) * 100).toFixed(3)}%`;
const selKeyOf = (s) => `${s.furnitureId}|${s.cellId}|${s.itemId}`;
const errorText = (err) => (err && typeof err.message === 'string' && err.message) || T.generic;
const isComposing = (e) => e.isComposing || e.keyCode === 229;

function isTypingTarget(t) {
  if (!t || t.nodeType !== 1) return false;
  if (t.isContentEditable) return true;
  if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  return t.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'file', 'color'].includes(t.type);
}

// Splits `text` into strings and <mark>s where the (normalised) query tokens match.
function highlight(text, query, normalize) {
  const src = String(text ?? '');
  const marked = matchedChars(src, query, normalize);
  return marked ? pieces(src, 0, src.length, marked) : [src];
}

// Which characters of `src` the (normalised) query tokens match (one boolean per UTF-16 unit); null for no query.
function matchedChars(src, query, normalize) {
  const tokens = String(query ?? '').normalize('NFKC').split(/\s+/).map(normalize).filter(Boolean);
  if (!tokens.length || !src) return null;
  let norm = '';
  const map = [];
  let offset = 0;
  for (const ch of src) {
    const n = normalize(ch);
    for (let i = 0; i < n.length; i += 1) map.push([offset, offset + ch.length]);
    norm += n;
    offset += ch.length;
  }
  const marked = new Array(src.length).fill(false);
  for (const t of tokens) {
    for (let at = norm.indexOf(t); at !== -1; at = norm.indexOf(t, at + t.length)) {
      const start = map[at][0], end = map[at + t.length - 1][1];
      for (let i = start; i < end; i += 1) marked[i] = true;
    }
  }
  return marked;
}

// src[from, to) as strings and <mark>s.
function pieces(src, from, to, marked) {
  const out = [];
  for (let i = from; i < to;) {
    let j = i;
    while (j < to && marked[j] === marked[i]) j += 1;
    const part = src.slice(i, j);
    out.push(marked[i] ? el('mark', null, part) : part);
    i = j;
  }
  return out;
}

// A mark's text ("貸し出し中・お隣の鈴木さん・2025/3/3から") as nodes in which its label and its date never break
// across lines; with a query, highlighted as highlight() does.
const KEEP_WHOLE = /^(?:使用中|貸し出し中|(?:\d{4}\/)?\d{1,2}\/\d{1,2}から)$/;
function markNodes(text, query = '', normalize = null) {
  const src = String(text ?? '');
  const marked = normalize ? matchedChars(src, query, normalize) : null;
  const span = (from, to) => (marked ? pieces(src, from, to, marked) : [src.slice(from, to)]);
  const out = [];
  let at = 0;
  src.split('・').forEach((part, i) => {
    if (i) out.push(...span(at - 1, at)); // the ・ before it
    const nodes = span(at, at + part.length);
    out.push(KEEP_WHOLE.test(part) ? el('span', { class: 'nobr' }, nodes) : nodes);
    at += part.length + 1;
  });
  return out.flat();
}

// ------------------------------------------------------------------------------------------ toasts

// onChange(): a toast came, or one has gone (its leaving over).
function createToasts(host, { onChange = () => {} } = {}) {
  const MAX = 3;
  function dismiss(node) {
    if (node.__leaving) return;
    node.__leaving = true;
    clearTimeout(node.__timer);
    node.classList.add('is-leaving');
    const done = () => {
      if (!node.isConnected) return;
      node.remove();
      onChange();
    };
    node.addEventListener('animationend', done, { once: true });
    setTimeout(done, 400);
  }
  const arm = (node, ms) => {
    clearTimeout(node.__timer);
    node.__timer = setTimeout(() => dismiss(node), ms);
  };
  // → dismiss(): takes this toast away now (nothing once it has gone).
  function show(message, { kind = 'info', long = false } = {}) {
    const text = String(message ?? '').trim();
    if (!text) return () => {};
    const k = TOAST_MS[kind] ? kind : 'info';
    const ms = long ? Math.max(TOAST_MS[k], Math.min(TOAST_READ.max, TOAST_READ.first + TOAST_READ.perChar * [...text].length))
      : TOAST_MS[k];
    for (const node of host.children) {
      if (!node.__leaving && node.__text === text) {
        node.__long = long;
        arm(node, ms);
        onChange();
        return () => dismiss(node);
      }
    }
    const node = el('div', { class: 'toast', 'data-kind': k },
      iconEl(k === 'error' ? 'alert' : k === 'success' ? 'check' : 'info', 18, 'toast-ic'),
      el('span', { class: 'toast-text', text }));
    if (k === 'error') node.setAttribute('role', 'alert');
    node.__text = text;
    node.__long = long;
    node.addEventListener('click', () => dismiss(node));
    host.append(node);
    arm(node, ms);
    const live = Array.from(host.children).filter((n) => !n.__leaving);
    while (live.length > MAX) dismiss(live.shift());
    onChange();
    return () => dismiss(node);
  }
  // The user has moved on (TOAST_READ): every long toast goes.
  function dismissLong() {
    for (const node of Array.from(host.children)) if (node.__long) dismiss(node);
  }
  // A long toast is up (one leaving no longer counts).
  const hasLong = () => Array.from(host.children).some((n) => n.__long && !n.__leaving);
  return { show, dismissLong, hasLong };
}

// ------------------------------------------------------------------------------------------ modals

function createModals({ els, win, reducedMotion, focusFallback, onChange }) {
  const stack = [];
  const tabbables = (box) => Array.from(box.querySelectorAll(FOCUSABLE))
    .filter((n) => n.tabIndex >= 0 && !n.closest('[hidden]') && n.getClientRects().length > 0);

  // A dialog closed by a pointer press (on one of its buttons, or beside it) leaves an echo where that press was: the
  // second tap of a double tap, or of a double click, lands there a moment later, on whatever is behind the dialog by
  // then. For TAP_SETTLE_MS after the close, a press within ECHO_PX of it is dropped whole (no pointer or mouse events,
  // no focus, no click) unless it lands on a dialog opened after that close. Keys and presses elsewhere go through.
  let opened = 0; // dialogs opened so far: each entry has its number
  let press = null; // the last pointer press on the top dialog: { x, y, entry }
  let echo = null; // { x, y, until, after }: after = the number of the last dialog opened when it was left
  let dropping = false; // the press under way started on the echo
  const onEcho = (e) => {
    if (!echo || !e.isTrusted) return false;
    if (performance.now() > echo.until) {
      echo = null;
      return false;
    }
    if (Math.hypot(e.clientX - echo.x, e.clientY - echo.y) > ECHO_PX) return false;
    const layer = e.target instanceof Element ? e.target.closest('.modal-layer') : null;
    const entry = layer ? stack.find((m) => m.layer === layer) : null;
    return !(entry && entry.n > echo.after);
  };
  const drop = (e) => {
    if (e.cancelable) e.preventDefault(); // a dropped pointerdown also keeps the mouse events and the focus away
    e.stopPropagation();
  };
  win.addEventListener('pointerdown', (e) => {
    dropping = onEcho(e);
    if (dropping) drop(e);
  }, true);
  for (const type of ['pointerup', 'pointercancel']) {
    win.addEventListener(type, (e) => { if (dropping || onEcho(e)) drop(e); }, true);
  }
  win.addEventListener('click', (e) => {
    if (!e.isTrusted || !e.detail) return; // a click from a key, or from a script
    if (dropping || onEcho(e)) {
      dropping = false;
      drop(e);
      return;
    }
    const top = stack[stack.length - 1];
    if (top?.layer.contains(e.target)) press = { x: e.clientX, y: e.clientY, entry: top };
  }, true);
  win.addEventListener('dblclick', (e) => { if (onEcho(e)) drop(e); }, true);

  function syncInert() {
    const top = stack[stack.length - 1];
    for (const n of [els.stage, els.topbar, els.panel]) if (n) n.inert = !!top;
    for (const m of stack) m.layer.inert = m !== top;
    if (top) els.app.setAttribute('data-modal', '');
    else els.app.removeAttribute('data-modal');
    onChange?.();
  }

  function trapTab(e, box) {
    const list = tabbables(box);
    if (!list.length) {
      e.preventDefault();
      box.focus();
      return;
    }
    const first = list[0], last = list[list.length - 1];
    const active = doc.activeElement;
    const outside = !box.contains(active) || active === box;
    if (e.shiftKey && (active === first || outside)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || outside)) {
      e.preventDefault();
      first.focus();
    }
  }

  function open({ dialog, variant = 'alert', role = 'dialog', labelledBy, describedBy, onDismiss, initialFocus }) {
    const entry = { opener: doc.activeElement, onDismiss, closed: false, dialog, n: ++opened };
    const backdrop = el('div', { class: 'modal-backdrop' });
    const layer = el('div', { class: `modal-layer modal-${variant}` }, backdrop, dialog);
    dialog.classList.add('dialog');
    dialog.setAttribute('role', role);
    dialog.setAttribute('aria-modal', 'true');
    if (labelledBy) dialog.setAttribute('aria-labelledby', labelledBy);
    if (describedBy) dialog.setAttribute('aria-describedby', describedBy);
    if (!dialog.hasAttribute('tabindex')) dialog.tabIndex = -1;
    const openedAt = performance.now();
    // The second tap of a double tap on the button that opened it lands here: it does not close it again.
    backdrop.addEventListener('click', () => { if (performance.now() - openedAt >= TAP_SETTLE_MS) entry.onDismiss?.(); });
    layer.addEventListener('keydown', (e) => {
      if (entry === stack[stack.length - 1]) {
        if (e.key === 'Escape' && !isComposing(e) && !e.defaultPrevented) {
          e.preventDefault();
          entry.onDismiss?.();
        } else if (e.key === 'Tab') {
          trapTab(e, dialog);
        }
      }
      e.stopPropagation(); // keeps editor shortcuts and global keys out of dialogs
    });
    entry.layer = layer;
    els.modalRoot.append(layer);
    stack.push(entry);
    syncInert();
    const target = initialFocus || tabbables(dialog)[0] || dialog;
    target.focus({ preventScroll: true });
    return entry;
  }

  function close(entry, { restoreFocus = true } = {}) {
    if (!entry || entry.closed) return;
    entry.closed = true;
    if (press?.entry === entry) {
      echo = { x: press.x, y: press.y, until: performance.now() + TAP_SETTLE_MS, after: opened };
      press = null;
    }
    const i = stack.indexOf(entry);
    if (i >= 0) stack.splice(i, 1);
    entry.layer.inert = true;
    syncInert();
    const remove = () => entry.layer.remove();
    if (reducedMotion()) remove();
    else {
      entry.layer.classList.add('is-closing');
      entry.dialog.addEventListener('animationend', remove, { once: true });
      setTimeout(remove, 360);
    }
    if (!restoreFocus) return;
    const opener = entry.opener;
    if (opener && opener !== doc.body && opener.isConnected && !opener.closest('[inert],[hidden]') && opener.getClientRects().length) {
      opener.focus({ preventScroll: true });
    } else if (!stack.length) {
      focusFallback();
    }
  }

  // Keys that land outside the top dialog (e.g. on <body>) never reach the page behind it.
  win.addEventListener('keydown', (e) => {
    press = null; // a dialog closed after a key was closed by the keyboard
    dropping = false;
    const top = stack[stack.length - 1];
    if (!top || top.layer.contains(e.target)) return;
    e.stopPropagation();
    if (e.key === 'Tab') {
      e.preventDefault();
      (tabbables(top.dialog)[0] || top.dialog).focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      top.onDismiss?.();
    }
  }, true);

  // What Escape does on the top dialog (device back uses it too, which is no press on the dialog).
  const dismissTop = () => {
    press = null;
    stack[stack.length - 1]?.onDismiss?.();
  };

  return { open, close, dismissTop, isOpen: () => stack.length > 0 };
}

// ------------------------------------------------------------------------------- bottom sheet (phone)

function createSheet({ els, win, reducedMotion, isKeyboard, topCovered, onChange }) {
  const panel = els.panel;
  const scrollers = new Set();
  let enabled = false;
  let height = 0;
  let snaps = { peek: 0, half: 0, full: 0 };
  let current = 'peek';
  let visible = 0;
  let touch = null;
  let suppressClick = false;
  let handle = null;
  let tuckable = false; // the edit mode: 'tuck' is one of the snaps
  let untuckTo = 'half';
  const snapList = () => (tuckable ? ['tuck', ...SNAPS] : SNAPS);

  function measure() {
    height = els.app.clientHeight || win.innerHeight || 0;
    const full = Math.round(Math.max(180, Math.min(height * SNAP_RATIO.full, height - topCovered() - 8)));
    const half = Math.round(Math.min(full - 56, Math.max(height * SNAP_RATIO.half, 200)));
    const peek = Math.round(Math.min(half - 56, Math.max(height * SNAP_RATIO.peek, 150)));
    snaps = { tuck: TUCK_H + safeBottom(), peek: Math.max(96, peek), half: Math.max(140, half), full };
  }
  function safeBottom() {
    const v = parseFloat(win.getComputedStyle?.(els.app)?.getPropertyValue('--safe-b')) || 0;
    return Number.isFinite(v) ? v : 0;
  }

  function place(v, animate) {
    visible = v;
    panel.classList.toggle('is-snapping', !!animate && !reducedMotion());
    panel.style.transform = `translate3d(0, ${Math.round(snaps.full - v)}px, 0)`;
  }

  // Lets the end of a scroll list reach the visible part while the sheet is not fully open.
  function syncPadding() {
    const hidden = enabled ? Math.max(0, snaps.full - snaps[current]) : 0;
    for (const s of scrollers) s.style.setProperty('--sheet-hidden', `${hidden}px`);
  }

  function syncHandle() {
    if (!handle) return;
    const label = current === 'tuck' ? '編集欄をひらく' : current === 'full' ? 'パネルを縮める' : 'パネルを広げる';
    setAttr(handle, 'aria-label', label);
    panel.dataset.snap = current;
  }

  function snapTo(name, { animate = true } = {}) {
    if (!snapList().includes(name)) return;
    const was = current;
    if (name === 'tuck' && current !== 'tuck') untuckTo = current === 'full' ? 'half' : current;
    const changed = name !== current;
    current = name;
    if (!enabled) return;
    place(snaps[name], animate);
    syncPadding();
    syncHandle();
    if (changed || animate) onChange(was);
  }

  function relayout() {
    if (!enabled) return;
    measure();
    panel.style.height = `${snaps.full}px`;
    place(snaps[current], false);
    syncPadding();
  }

  function enable(on) {
    if (on === enabled) return;
    enabled = on;
    panel.classList.remove('is-snapping', 'is-dragging');
    if (on) relayout();
    else {
      panel.style.transform = '';
      panel.style.height = '';
      syncPadding();
    }
    syncHandle();
  }

  const rubber = (v) => {
    if (v > snaps.full) return snaps.full + Math.min(40, (v - snaps.full) * 0.25);
    const low = tuckable ? snaps.tuck : snaps.peek;
    if (v < low) return low - Math.min(64, (low - v) * 0.35);
    return v;
  };

  function velocity(samples) {
    if (samples.length < 2) return 0;
    const last = samples[samples.length - 1];
    const first = samples.find((s) => last.t - s.t <= 100) || samples[0];
    const dt = last.t - first.t;
    return dt > 0 ? (last.y - first.y) / dt : 0; // px per ms; + means the finger moves down
  }

  function settle(v) {
    const projected = visible - v * 160;
    const list = snapList();
    let target = list.reduce((best, n) => (Math.abs(snaps[n] - projected) < Math.abs(snaps[best] - projected) ? n : best), list[0]);
    if (v < -0.4 && snaps[target] <= visible) target = list.find((n) => snaps[n] > visible + 4) || 'full';
    if (v > 0.4 && snaps[target] >= visible) target = [...list].reverse().find((n) => snaps[n] < visible - 4) || list[0];
    snapTo(target, { animate: true });
  }

  const sample = (g, t, y) => {
    g.samples.push({ t, y });
    if (g.samples.length > 8) g.samples.shift();
  };

  // Touch: drag from the handle/header, drag the content when it cannot scroll further (Maps-like).
  panel.addEventListener('touchstart', (e) => {
    touch = null;
    if (!enabled || e.touches.length !== 1 || els.app.hasAttribute('data-modal')) return;
    const target = e.target;
    if (target.closest('[data-sheet-nodrag], input[type="range"]')) return;
    const t = e.touches[0];
    touch = {
      x0: t.clientX, y0: t.clientY, v0: visible, mode: null,
      grab: !!target.closest('[data-sheet-grab]'),
      scroller: target.closest('[data-sheet-scroll]'),
      samples: [{ t: e.timeStamp, y: t.clientY }],
    };
  }, { passive: true });

  panel.addEventListener('touchmove', (e) => {
    const g = touch;
    if (!g || g.mode === 'native') return;
    const t = e.touches[0];
    const dy = t.clientY - g.y0, dx = t.clientX - g.x0;
    if (!g.mode) {
      if (dy === 0 && dx === 0) return;
      const vertical = Math.abs(dy) >= Math.abs(dx);
      const atTop = !g.scroller || g.scroller.scrollTop <= 0;
      const canGrow = visible < snaps.full - 1;
      const drag = vertical && (g.grab || (dy < 0 ? canGrow : atTop));
      if (!drag || !e.cancelable) {
        g.mode = 'native';
        return;
      }
      g.mode = 'drag';
      panel.classList.remove('is-snapping');
      panel.classList.add('is-dragging');
    }
    e.preventDefault();
    sample(g, e.timeStamp, t.clientY);
    place(rubber(g.v0 - dy), false);
  }, { passive: false });

  const touchEnd = () => {
    const g = touch;
    touch = null;
    if (!g || g.mode !== 'drag') return;
    panel.classList.remove('is-dragging');
    settle(velocity(g.samples));
  };
  panel.addEventListener('touchend', touchEnd);
  panel.addEventListener('touchcancel', touchEnd);

  // Mouse/pen (a narrow desktop window): drag the handle or header.
  panel.addEventListener('pointerdown', (e) => {
    if (!enabled || e.pointerType === 'touch' || e.button !== 0) return;
    if (!e.target.closest('[data-sheet-grab]') || e.target.closest('input, select, textarea')) return;
    const g = { y0: e.clientY, v0: visible, moved: false, samples: [{ t: e.timeStamp, y: e.clientY }] };
    const move = (ev) => {
      const dy = ev.clientY - g.y0;
      if (!g.moved) {
        if (Math.abs(dy) < 4) return;
        g.moved = true;
        panel.classList.remove('is-snapping');
        panel.classList.add('is-dragging');
      }
      sample(g, ev.timeStamp, ev.clientY);
      place(rubber(g.v0 - dy), false);
    };
    const up = () => {
      win.removeEventListener('pointermove', move);
      win.removeEventListener('pointerup', up);
      win.removeEventListener('pointercancel', up);
      if (!g.moved) return;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
      panel.classList.remove('is-dragging');
      settle(velocity(g.samples));
    };
    win.addEventListener('pointermove', move);
    win.addEventListener('pointerup', up);
    win.addEventListener('pointercancel', up);
  });
  panel.addEventListener('click', (e) => {
    if (!suppressClick) return;
    suppressClick = false;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  panel.addEventListener('transitionend', (e) => {
    if (e.target === panel && e.propertyName === 'transform') panel.classList.remove('is-snapping');
  });

  // Keyboard focus moving below the screen edge opens the sheet fully.
  panel.addEventListener('focusin', (e) => {
    if (!enabled || current === 'full' || !isKeyboard()) return;
    const r = e.target.getBoundingClientRect?.();
    if (r && r.bottom > height - 4 && r.height > 0) snapTo('full');
  });

  function attachHandle(node) {
    handle = node;
    node.addEventListener('click', () => {
      snapTo(current === 'tuck' ? untuckTo : current === 'full' ? 'half' : current === 'half' ? 'full' : 'half');
    });
    node.addEventListener('keydown', (e) => {
      const list = snapList();
      const i = list.indexOf(current);
      if (e.key === 'ArrowUp' && i < list.length - 1) snapTo(list[i + 1]);
      else if (e.key === 'ArrowDown' && i > 0) snapTo(list[i - 1]);
      else return;
      e.preventDefault();
    });
    syncHandle();
  }

  return {
    enable,
    relayout,
    snapTo,
    attachHandle,
    // 'tuck' offered (the edit mode) or not: taken away while tucked, the sheet comes back up to where it was
    setTuckable(on) {
      on = !!on;
      if (on === tuckable) return;
      if (!on && current === 'tuck') snapTo(untuckTo === 'tuck' ? 'half' : untuckTo);
      tuckable = on;
    },
    tuck() { if (tuckable && current !== 'tuck') snapTo('tuck'); },
    untuck() { if (current === 'tuck') snapTo(untuckTo); },
    addScroller: (node) => { scrollers.add(node); syncPadding(); },
    get enabled() { return enabled; },
    get current() { return current; },
    visibleHeight: () => (enabled ? snaps[current] : 0),
    atLeast: (name) => (current !== 'tuck' && SNAPS.indexOf(current) >= SNAPS.indexOf(name) ? current : name),
  };
}

// ------------------------------------------------------------------------------------------ search

function createSearch({ win, onQuery, onFocus, focusFirstResult }) {
  const input = el('input', {
    class: 'search-input', type: 'search', id: 'search-input', placeholder: T.search, 'aria-label': T.search,
    autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search',
  });
  const clearBtn = el('button', { type: 'button', class: 'search-clear', 'aria-label': T.clearSearch, hidden: true, html: icon('close', 18) });
  const root = el('div', { class: 'search', role: 'search' }, iconEl('search', 20, 'search-ic'), input, clearBtn);
  let timer = 0;
  let sent = '';
  let refocus = false;

  const send = (value) => {
    sent = value;
    onQuery(value);
  };
  const flush = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = 0;
    send(input.value);
  };
  const syncClear = () => show(clearBtn, !!input.value);
  const coarse = () => !!win.matchMedia?.('(hover: none)').matches;

  function clear(keepFocus) {
    clearTimeout(timer);
    timer = 0;
    input.value = '';
    syncClear();
    send('');
    if (keepFocus) input.focus();
  }

  input.addEventListener('input', () => {
    syncClear();
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = 0;
      send(input.value);
    }, SEARCH_DELAY);
  });
  input.addEventListener('keydown', (e) => {
    if (isComposing(e)) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      flush();
      if (coarse()) input.blur();
      else focusFirstResult();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (input.value) clear(true);
      else input.blur();
    } else if (e.key === 'ArrowDown') {
      flush();
      if (focusFirstResult()) e.preventDefault();
    }
  });
  input.addEventListener('blur', flush);
  input.addEventListener('focus', () => onFocus());
  clearBtn.addEventListener('pointerdown', () => { refocus = doc.activeElement === input; });
  clearBtn.addEventListener('click', () => {
    clear(refocus || doc.activeElement === input);
    refocus = false;
  });

  return {
    root,
    input,
    // State → field, without ever fighting the person typing.
    sync(query) {
      if (timer || query === sent) return;
      sent = query;
      if (input.value !== query) input.value = query;
      syncClear();
    },
    focus() {
      input.focus();
      input.select();
    },
    blur: () => input.blur(),
    clear: () => clear(false),
    focused: () => doc.activeElement === input,
  };
}

// --------------------------------------------------------------------------------- photo thumbnails

function createThumb(size) {
  const ph = el('span', { class: 'ph', 'aria-hidden': 'true' });
  const root = el('span', { class: `thumb thumb-${size}` }, ph);
  let img = null;
  let src = '';
  return {
    root,
    set(item, url, alt = '') {
      setText(ph, firstChar(item?.name));
      setAttr(root, 'data-tint', String(hashOf(item?.name) % 4));
      if (img) setAttr(img, 'alt', alt);
      if (url === src) return;
      src = url;
      root.classList.remove('is-loaded', 'is-broken');
      root.classList.toggle('has-photo', !!url);
      root.style.removeProperty('aspect-ratio');
      if (!url) {
        img?.remove();
        img = null;
        return;
      }
      if (!img) {
        img = el('img', { alt, decoding: 'async', loading: size === 'lg' ? 'eager' : 'lazy', draggable: 'false' });
        img.addEventListener('load', () => {
          root.classList.add('is-loaded');
          // The big photo takes the picture's own proportions (within the CSS height limits).
          if (size === 'lg' && img.naturalWidth && img.naturalHeight) root.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`;
        });
        img.addEventListener('error', () => root.classList.add('is-broken'));
        root.append(img);
      }
      img.src = url;
    },
    get src() { return src; },
  };
}

// --------------------------------------------------------------------------------- elevation grid

// How a cell of cw×ch px shows its tape label and item count n: side by side ('row') or stacked ('stack'), at the
// normal or the small ('s') size, which drops the 個. When the label does not fit, the tape carries a letter that the
// legend explains and the count stays beside it ('key-row' / 'key-stack'); in the tiniest cells only the letter
// is left ('badge') and the count is read in the legend.
function fitMode(label, n, cw, ch) {
  const tape = (text, px) => textWidth(text, px) + (px < 12 ? 12 : 16);
  const bubble = (px) => (px < 11 ? Math.max(18, textWidth(String(n), px) + 10) : textWidth(`${n}個`, px) + 12);
  const room = cw - 10; // cell padding and the tape's tilt
  if (ch >= 30 && room >= tape(label, 12) + 5 + bubble(11)) return ['row', null];
  if (ch >= 50 && room >= Math.max(tape(label, 12), bubble(11))) return ['stack', null];
  if (ch >= 24 && room >= tape(label, 11) + 4 + bubble(10)) return ['row', 's'];
  if (ch >= 40 && room >= Math.max(tape(label, 11), bubble(10))) return ['stack', 's'];
  if (ch >= 22 && room >= tape('W', 11) + 4 + bubble(10)) return ['key-row', 's'];
  if (ch >= 42 && room >= Math.max(tape('W', 11), bubble(10))) return ['key-stack', 's'];
  return ['badge', null];
}

const KEYED_FITS = new Set(['key-row', 'key-stack', 'badge']);
// A, B, … Z, AA, AB, …
const letterOf = (i) => (i < 26 ? String.fromCharCode(65 + i) : letterOf(Math.floor(i / 26) - 1) + letterOf(i % 26));
const BED_STYLES = new Set(['bed', 'slatbed', 'loftbed', 'liftbed', 'pipebed', 'bunkbed', 'lidbed']);

// Merged x-ranges of a desk top's rects (the L字 wing's rect lies under the main one in a front view).
function spans(rects) {
  const out = [];
  for (const r of [...rects].sort((a, b) => a.x0 - b.x0)) {
    const last = out[out.length - 1];
    if (last && r.x0 <= last.x1 + 0.01) last.x1 = Math.max(last.x1, r.x1);
    else out.push({ x0: r.x0, x1: r.x1 });
  }
  return out;
}

// A wagon's body on two casters, lifted by their gap (from the frame's bottom, as in the scene).
const casterGap = (p) => Math.min(4, p.m.bottom * 0.6);
function onCasters(list, p) {
  const lift = casterGap(p);
  list.push({ shape: 'part', role: p.role, x0: p.x0, x1: p.x1, y0: p.y0 + lift, y1: p.y1 });
  if (lift <= 0) return;
  const d = Math.min(lift, (p.x1 - p.x0) / 4);
  list.push({ shape: 'caster', x0: p.x0 + 1, x1: p.x0 + 1 + d, y0: p.y0, y1: p.y0 + d });
  list.push({ shape: 'caster', x0: p.x1 - 1 - d, x1: p.x1 - 1, y0: p.y0, y1: p.y0 + d });
}

// A glass case's door cells in runs, as the scene merges them into one tall glass door (one column, the same x-range
// ± 0.5 cm, consecutive rows): a pane behind each run's cells, so the shelves between them show through it.
function glassPanes(cells) {
  const doors = cells.filter((c) => c.kind === 'door').sort((a, b) => a.row - b.row);
  const runs = new Map();
  for (const c of doors) {
    const above = doors.find((q) => q.row === c.row - 1 && Math.abs(q.x0 - c.x0) <= 0.5 && Math.abs(q.x1 - c.x1) <= 0.5);
    const run = above ? runs.get(above.id) : { x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 };
    run.y0 = Math.min(run.y0, c.y0);
    runs.set(c.id, run);
  }
  return [...new Set(runs.values())].map((r) => ({ shape: 'glass', ...r }));
}

// The leaves of a piece (model.doorLeaves) under its cells (design 2026-11-06 §6): one entry per leaf — its face, its
// knob side ('end': at the right, hinge left) and height (ky, from the top), `full` for a mirror cabinet's door — then
// every cell, a leaf's cells marked one | top | mid | bottom with the leaf's face, so CSS draws them see-through.
function pushLeafEntries(list, leaves, cells) {
  const marks = new Map();
  for (const L of leaves) {
    const e = { shape: 'leaf', face: L.face, side: L.hinge === 'left' ? 'end' : 'start',
      ky: Math.round(((L.y1 - L.knob) / (L.y1 - L.y0)) * 1e4) / 1e4, x0: L.x0, x1: L.x1, y0: L.y0, y1: L.y1 };
    if (L.full) e.full = true;
    list.push(e);
    L.cells.forEach((id, i) => marks.set(id, {
      leaf: L.cells.length === 1 ? 'one' : i === 0 ? 'top' : i === L.cells.length - 1 ? 'bottom' : 'mid', face: L.face }));
  }
  for (const c of cells) list.push(marks.has(c.id) ? { cell: c, ...marks.get(c.id) } : { cell: c });
}

// 洗面化粧台: each part (the base, the cabinet on it), the counter band, a fixed mirror for each 「なし」 cell of the
// cabinet (a leaf without a knob, and no cell entry), then the doors as leaves (model.vanityLeaves) and the cells.
function vanityShapes(model, f, cells, list) {
  const parts = model.furnitureParts(f);
  for (const p of parts) list.push({ shape: 'part', role: p.role, x0: p.x0, x1: p.x1, y0: p.y0, y1: p.y1 });
  const top = model.counterLayout(f);
  if (top) list.push({ shape: 'top', x0: top.x0, x1: top.x1, y0: top.y0, y1: top.y1 });
  const cab = new Set(parts.filter((p) => p.role === 'mirrorcab').map((p) => p.key));
  const fixed = cells.filter((c) => c.kind === 'void' && cab.has(c.part));
  for (const c of fixed) list.push({ shape: 'leaf', face: 'mirror', full: true, side: null, ky: null, x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 });
  const shown = new Set(fixed.map((c) => c.id));
  pushLeafEntries(list, model.vanityLeaves(f, cells), cells.filter((c) => !shown.has(c.id)));
  return { parts: true, list };
}

// センターテーブル: the front legs, the apron, the top band, then the cells (its 「なし」 is the open space under it).
function tableShapes(model, f, cells, list) {
  const t = model.tableLayout(f);
  const [l0, l1] = t.legs;                                  // the front pair is what a front view shows
  for (const l of [l0, l1]) list.push({ shape: 'part', role: 'leg', x0: l.x0, x1: l.x1, y0: 0, y1: t.top.y0 });
  list.push({ shape: 'part', role: 'main', x0: l0.x0, x1: l1.x1, y0: t.apron.y0, y1: t.apron.y1 });
  list.push({ shape: 'top', x0: l0.x0, x1: l1.x1, y0: t.top.y0, y1: t.top.y1 });
  for (const c of cells) list.push({ cell: c });
  return { parts: true, list };
}

// Drawn over the cells of a wagon look (model.wagonLook): a ランドリーワゴン's steel frame (a post at each side from the
// caster gap to the frame's top; a bar there, under every basket or shelf and at the frame's top) and a すき間ワゴン's
// handle on its front panel. [] for every other piece.
function lookShapes(model, f, p, W, H) {
  const wl = model.wagonLook(f);
  if (!wl) return [];
  if (wl.look === 'side') {
    const hw = Math.max(1.2, W * 0.08);
    return [{ shape: 'handle', x0: -hw / 2, x1: hw / 2, y0: wl.handle.y0, y1: wl.handle.y1 }];
  }
  const t = Math.max(0.8, W * 0.025);
  const lift = casterGap(p);                                 // round 1's caster gap
  const out = [-W / 2, W / 2 - t].map((x0) => ({ shape: 'bar', x0, x1: x0 + t, y0: lift, y1: wl.frameTop }));
  for (const y of [lift + t, ...wl.rings, ...(wl.frameTop < H - 0.01 ? [wl.frameTop] : [])]) {
    out.push({ shape: 'bar', x0: -W / 2, x1: W / 2, y0: y - t, y1: y });
  }
  return out;
}

// A steel rack's round-2 bands (M10): a シューズラック's wooden top; a ランドリーラック's open floor under an all-「なし」
// row (no wire shelf there, so the washer space reaches the floor).
function rackBands(model, f, cells, inner, W, H, fm, band) {
  const pre = model.PRESETS[f.type] ?? {};
  if (pre.woodTop === true) band('top', { x0: -W / 2, x1: W / 2 }, H - fm.top, H);
  if (pre.openVoid !== true) return;
  const rows = [...new Map(cells.map((c) => [c.row, c])).values()];    // one cell per row, top → bottom
  rows.forEach((r, i) => {
    if (cells.every((c) => c.row !== r.row || c.kind === 'void')) band('open', inner, rows[i + 1]?.y1 ?? 0, r.y0);
  });
}

// What a front view's 「なし」 cells are: 'closed' (M4: fixed panels; a 床板下のふた bed's base is closed boards too),
// 'mirror' (a mirror cabinet shown on its own: fixed mirrors under the editor's cells) or null (open space, as today).
const voidsOf = (model, f) => (model.frontRule(f)?.closed || model.styleOf(f) === 'lidbed' ? 'closed'
  : model.styleOf(f) === 'vanity' && f?.partRole === 'mirrorcab' ? 'mirror' : null);

// What lies on a bed's base: its mattress, or the mats of a 畳ベッド (look tatami on a 床板下のふた bed).
const bedCover = (model, f) => (model.styleOf(f) === 'lidbed' && model.lookOf(f) === 'tatami' ? 'tatami' : 'mattress');

// ハンガーラックの形 (design 2026-11-18 §4; the twin of ui.js / editor.js): what a rack with a look stands on, under its
// cells. An A型, a コーナー and a カバー付き rack: open under the lowest board (feet, no casters); a 突っ張り rack: open
// under the lowest and over the highest board, with a pad (bar) at each end of each pole; a 壁付け hanger: its frame.
function hangerLookShapes(model, f, inner, W, H, fm, band, list) {
  const look = model.lookOf(f);
  if (look === 'tension') {
    band('open', inner, 0, fm.bottom);
    band('open', inner, H - fm.top, H);
    const pw = Math.min(fm.side * 2, W / 4), ph = Math.min(fm.bottom, fm.top, H / 8) * 0.5;
    for (const x0 of [-W / 2, W / 2 - pw]) {
      list.push({ shape: 'bar', x0, x1: x0 + pw, y0: 0, y1: ph });
      list.push({ shape: 'bar', x0, x1: x0 + pw, y0: H - ph, y1: H });
    }
  } else if (look !== 'wall') {
    band('open', inner, 0, fm.bottom * 0.55);
  }
}

// What the rules of 収納のしかたがちがう家具 draw over a piece's cells (design 2026-11-12 §4.1): `list` with a shape right
// before the first cell it covers (so it is painted under its cells, which stay the buttons) and a mark on the cells.
//   フラップ扉 (model.flapRuns): { shape: 'flap' } per run; its cells leaf one | top | mid | bottom, face 'flap'
//   a 床板下のふた bed (model.lidBedLayout): a ふた that has no compartment under the deck face 'closed'
//   折れ戸 (model.foldRule): { shape: 'fold', side, ky } per pair ('end': hinged left; ky: the knob's height from the
//     top, where the 3D view puts it); the cells behind face 'fold'
//   スライド式本棚 (model.slideFront): { shape: 'rail' } along the top and the bottom of the opening, { shape: 'unitbox' }
//     per front unit; the back shelf's cells face 'back'
//   ガラスの引き戸 (model.glassSlideRows): those rows' cells face 'glass'
// The same list for the 68 older presets: every rule starts at a gate they lack (a flap cell, the style, a flag).
function withVariants(model, f, cells, list) {
  const marks = new Map();                                   // cell id → what its entry gains
  const before = new Map();                                  // cell id → the shapes right before its entry
  const put = (id, shape) => before.set(id, [...(before.get(id) ?? []), shape]);
  const byId = new Map(cells.map((c) => [c.id, c]));
  for (const run of model.flapRuns(f, cells)) {
    put(run.cells[0], { shape: 'flap', x0: run.x0, x1: run.x1, y0: run.y0, y1: run.y1 });
    run.cells.forEach((id, i) => marks.set(id, {
      leaf: run.cells.length === 1 ? 'one' : i === 0 ? 'top' : i === run.cells.length - 1 ? 'bottom' : 'mid', face: 'flap' }));
  }
  for (const id of model.lidBedLayout(f)?.closed ?? []) marks.set(id, { face: 'closed' });
  const fold = model.foldRule(f, cells);
  if (fold) {
    const h = fold.y1 - fold.y0;
    const knob = h > 40 ? Math.min(Math.max(98, fold.y0 + 12), fold.y1 - 12) : (fold.y0 + fold.y1) / 2;
    const ky = Math.round(((fold.y1 - knob) / h) * 1e4) / 1e4;
    for (const p of fold.pairs) {
      put(fold.cells[0], { shape: 'fold', side: p.hinge === 'left' ? 'end' : 'start', ky, x0: p.x0, x1: p.x1, y0: fold.y0, y1: fold.y1 });
    }
    for (const id of fold.cells) marks.set(id, { face: 'fold' });
  }
  const sf = model.slideFront(f, cells);
  if (sf) {
    const back = sf.back.cells.map((id) => byId.get(id));     // top → bottom
    const y0 = back[back.length - 1].y0, y1 = back[0].y1;
    const t = Math.min(0.5, (y1 - y0) / 4);                   // the rails' height (the 3D view's)
    const first = sf.units[0].cells[0];                       // column 0 is a unit: the piece's first cell
    put(first, { shape: 'rail', x0: sf.back.x0, x1: sf.back.x1, y0: y1 - t, y1 });
    put(first, { shape: 'rail', x0: sf.back.x0, x1: sf.back.x1, y0, y1: y0 + t });
    for (const u of sf.units) put(u.cells[0], { shape: 'unitbox', x0: u.x0, x1: u.x1, y0, y1 });
    for (const id of sf.back.cells) marks.set(id, { face: 'back' });
  }
  const glass = model.glassSlideRows(f, cells);
  if (glass.length) {
    for (const c of cells) if ((c.partRole ?? 'main') === 'main' && glass.includes(c.row)) marks.set(c.id, { face: 'glass' });
  }
  // カバー付きハンガーラック (design 2026-11-18 §4): the cover's front over every cell, the cells behind it see-through
  if (model.lookOf(f) === 'cover' && cells.length) {
    const fm = model.frameMetrics(f);
    const W = Math.max(1, Number(f.width) || 1), H = Math.max(1, Number(f.height) || 1);
    put(cells[0].id, { shape: 'cover', x0: -W / 2, x1: W / 2, y0: fm.bottom * 0.55, y1: H });
    for (const c of cells) marks.set(c.id, { face: 'cover' });
  }
  if (!marks.size && !before.size) return list;
  return list.flatMap((e) => {
    const id = e.cell?.id;
    if (id == null) return [e];
    return [...(before.get(id) ?? []), marks.has(id) ? { ...e, ...marks.get(id) } : e];
  });
}

// A leaf's attributes on a node: the cell's place in its leaf, the knob's side and height, a full mirror.
function leafAttrs(node, e) {
  if (e.leaf) node.dataset.leaf = e.leaf;
  if (e.side) node.dataset.side = e.side;
  if (e.full) node.dataset.full = '';
  if (e.ky != null) node.style.setProperty('--ky', String(e.ky));
}

// Everything a front view of `f` paints, back to front (SPEC §13.7, design 2026-11-05 §7), in furniture-local cm
// like model.computeCells: { cell, face? } entries and shapes { shape, x0, x1, y0, y1, role? }. `parts`: the frame is
// not one filled box, its part shapes are the piece. A parts desk: each part's carcass under its own cells, in part
// order (a wagon covers the knee space), with the top board as a thin bar, so the space beside a rack above the top
// stays empty. A parts bed: the bed on its main part, its 宮棚 a box rising at the head end (+x). Beds get their
// mattress (a loft bed's lies on the deck, under an open guard; a bunk bed has two; a 畳ベッド has mats: shape
// 'tatami'); a pipe frame (hanger rack, steel rack) stands on legs or casters, a wagon's body on casters. An open
// box's top row is its front wall (face 'panel'); a glass case's doors are panes. Over that, what the rules of
// 収納のしかたがちがう家具 draw (withVariants).
export function frontView(model, f, W, H) {
  const cells = model.computeCells(f);
  const view = pieceView(model, f, cells, W, H);
  return { parts: view.parts, list: withVariants(model, f, cells, view.list) };
}

function pieceView(model, f, cells, W, H) {
  const list = [];
  const style = model.styleOf(f);
  const parts = model.hasParts(f);
  if (style === 'vanity') return vanityShapes(model, f, cells, list);     // 洗面化粧台, a parts vanity or a part view
  if (style === 'table') return tableShapes(model, f, cells, list);       // センターテーブル
  if (parts) {
    const byPart = new Map();
    for (const c of cells) {
      if (!byPart.has(c.part)) byPart.set(c.part, []);
      byPart.get(c.part).push(c);
    }
    if (model.isPartsBed(f)) {
      const bedTop = model.bedTop(f);
      for (const p of model.furnitureParts(f)) {
        const own = byPart.get(p.key) ?? [];
        list.push({ shape: 'part', role: p.role, x0: p.x0, x1: p.x1, y0: p.y0, y1: p.y1 });
        if (p.role === 'main') {
          const deckTop = own.length ? Math.max(...own.map((c) => c.y1)) : bedTop * 0.6;
          list.push({ shape: bedCover(model, f), x0: p.x0, x1: p.x1, y0: deckTop, y1: bedTop });
        }
        for (const c of own) list.push({ cell: c });
      }
      return { parts, list };
    }
    const top = model.deskTop(f);
    for (const p of model.furnitureParts(f)) {
      if (p.role === 'wagon') onCasters(list, p);
      else list.push({ shape: 'part', role: p.role, x0: p.x0, x1: p.x1, y0: p.y0, y1: p.y1 });
      for (const c of byPart.get(p.key) ?? []) list.push({ cell: c });
      if (p.role === 'main' && top) {
        for (const s of spans(top.rects)) list.push({ shape: 'top', x0: s.x0, x1: s.x1, y0: top.y0, y1: top.y1 });
      }
    }
    return { parts, list };
  }
  const fm = model.frameMetrics(f);
  const inner = { x0: -W / 2 + fm.side, x1: W / 2 - fm.side };
  const band = (shape, x, y0, y1) => {
    if (y1 > y0 + 0.01) list.push({ shape, ...x, y0, y1 });
  };
  if (style === 'wagon') {
    // One part: the body on casters, open under it (the editor's preview, which draws the frame, is cut there).
    const p = model.furnitureParts(f)[0];
    band('open', { x0: -W / 2, x1: W / 2 }, 0, casterGap(p));
    onCasters(list, p);
    for (const c of cells) list.push({ cell: c });
    list.push(...lookShapes(model, f, p, W, H));                          // a wagon look's frame or handle
    return { parts: true, list };
  }
  if (BED_STYLES.has(style)) {
    const deckTop = cells.length ? Math.max(...cells.map((c) => c.y1)) : H * 0.6;
    if (style === 'loftbed') {
      // The top zone holds the deck, the mattress on it and the guard rails above.
      const zone = H - deckTop;
      const deck = zone * 0.14, mat = zone * 0.34, rail = Math.min(zone * 0.1, 4);
      list.push({ shape: 'mattress', ...inner, y0: deckTop + deck, y1: deckTop + deck + mat });
      list.push({ shape: 'open', ...inner, y0: deckTop + deck + mat, y1: H - rail });
    } else if (style === 'bunkbed') {
      // Decks as the scene builds them: the lower one on the ベッド下 compartment, the upper at u + 0.55·(H − u). Each
      // deck's front rail (rh high) hides the foot of the mattress lying on its slats; open space above the mattress
      // (the upper one's under the guard rail).
      const u = deckTop, yu = u + 0.55 * (H - u);
      const rh = Math.min(11, Math.max(6, (yu - u) * 0.16));
      const slat0 = u + rh - 3.5, slat1 = yu + rh - 3.5;
      const top0 = Math.max(slat0 + 4, Math.min(yu - 25, slat0 + 13));
      const top1 = Math.max(slat1 + 4, Math.min(H - 16, slat1 + 13));
      const rail = Math.min((H - yu) * 0.1, 4);
      band('mattress', inner, u + rh, Math.min(top0, yu));
      band('open', inner, top0, yu);
      band('mattress', inner, yu + rh, Math.min(top1, H - rail));
      band('open', inner, top1, H - rail);
    } else {
      list.push({ shape: bedCover(model, f), x0: -W / 2, x1: W / 2, y0: deckTop, y1: H });
    }
  } else if (style === 'hanger' && model.lookOf(f)) {
    hangerLookShapes(model, f, inner, W, H, fm, band, list);              // ハンガーラックの形 (design 2026-11-18 §4)
  } else if (style === 'hanger' || style === 'rack') {
    // Open below the lowest board: the end pipes / posts reach the floor (a hanger rack's on casters).
    const gap = style === 'hanger' ? fm.bottom * 0.55 : Math.max(0, fm.bottom - fm.divider);
    if (gap > 0) list.push({ shape: 'open', ...inner, y0: 0, y1: gap });
    if (style === 'rack') rackBands(model, f, cells, inner, W, H, fm, band);
    if (style === 'hanger' && gap > 0) {
      const d = Math.min(gap, fm.side * 2.2);
      list.push({ shape: 'caster', x0: -W / 2, x1: -W / 2 + d, y0: 0, y1: d });
      list.push({ shape: 'caster', x0: W / 2 - d, x1: W / 2, y0: 0, y1: d });
    }
  } else if (model.PRESETS[f.type]?.look === 'glass') {
    list.push(...glassPanes(cells));
  } else if (style === 'case' && model.PRESETS[f.type]?.woodTop === true) {
    band('top', { x0: -W / 2, x1: W / 2 }, H - fm.top, H);                // プラスチックチェスト's wooden top board
  } else if (style === 'box' && model.lookOf(f) === 'tatami') {
    band('tatami', { x0: -W / 2, x1: W / 2 }, H - fm.top, H);             // 畳ユニット: its top is a mat
  }
  const counter = model.counterLayout(f);                                 // システムキッチン's counter band
  if (counter) list.push({ shape: 'top', x0: counter.x0, x1: counter.x1, y0: counter.y0, y1: counter.y1 });
  const rule = model.frontRule(f);
  const leaves = rule && !rule.round1Glass ? model.doorLeaves(f, cells) : [];   // [] for every older preset
  if (leaves.length) pushLeafEntries(list, leaves, cells);
  else {
    const bin = style === 'bin';
    for (const c of cells) list.push(bin && c.row === 0 && c.kind === 'shelf' ? { cell: c, face: 'panel' } : { cell: c });
  }
  return { parts, list };
}

// Puts a node at a furniture-local box (cm) of a W×H front view.
function placeAt(node, b, W, H) {
  node.style.left = pct((b.x0 + W / 2) / W);
  node.style.width = pct((b.x1 - b.x0) / W);
  node.style.top = pct((H - b.y1) / H);
  node.style.height = pct((b.y1 - b.y0) / H);
}

// Front view of a piece of furniture drawn proportionally from model.computeCells (SPEC §8.2). The compact
// variant (the cell screen's locator) is a picture only: no labels, dimensions, legend or per-cell buttons.
function createElevation(model, { compact = false } = {}) {
  const frame = el('div', { class: 'elev-frame' });
  const dimW = el('span', { class: 'mono' });
  const dimH = el('span', { class: 'mono' });
  const fig = el('div', { class: 'elev-fig' },
    el('div', { class: 'elev-row' }, frame, el('div', { class: 'elev-dim elev-dim-h', 'aria-hidden': 'true' }, dimH)),
    el('div', { class: 'elev-dim elev-dim-w', 'aria-hidden': 'true' }, dimW));
  const root = el('div', compact ? { class: 'elev is-compact', 'aria-hidden': 'true' } : { class: 'elev', role: 'group' }, fig);
  const legend = el('ol', { class: 'legend', hidden: true, 'aria-label': '記号で示した区画' });
  const nodes = new Map();
  let f = null;
  let W = 1, H = 1;
  let fitKey = '';
  let counts = {};
  let countsKey = '';

  const kindLabel = (k) => model.CELL_KINDS[k]?.label ?? '';

  function cellNode(c) {
    if (c.kind === 'void') return el('span', { class: 'elev-void' });
    if (compact) return el('span', { class: 'elev-cell', 'data-kind': c.kind, 'data-c': c.id });
    const tilt = TAPE_TILTS[hashOf(c.id) % TAPE_TILTS.length];
    const key = el('span', { class: 'tape-key' });
    const tape = el('span', { class: 'tape', 'data-tear': String(hashOf(`${c.id}~`) % 3) }, el('span', { class: 'tape-text', text: c.label }), key);
    tape.style.setProperty('--tilt', `${tilt}deg`);
    const num = el('span');
    const count = el('span', { class: 'elev-count' }, num, el('span', { class: 'elev-unit', text: '個' }));
    const badge = el('span', { class: 'elev-badge', 'aria-hidden': 'true' });
    const knob = el('span', { class: 'knob', 'aria-hidden': 'true' });
    const inner = el('span', { class: 'elev-inner' }, tape, count);
    const node = el('button', { type: 'button', class: 'elev-cell', 'data-act': 'cell', tabindex: '-1' }, knob, inner, badge);
    node.dataset.kind = c.kind;
    node.dataset.f = f.id;
    node.dataset.c = c.id;
    if (c.kind === 'door' || c.kind === 'slide') {
      const mid = (c.colCount - 1) / 2;
      node.dataset.side = c.col > mid ? 'start' : 'end';
    }
    Object.assign(node, { __num: num, __badge: badge, __key: key });
    return node;
  }

  function build(next) {
    f = next;
    W = Math.max(1, Number(f.width) || 1);
    H = Math.max(1, Number(f.height) || 1);
    root.style.setProperty('--fw', String(W));
    root.style.setProperty('--fh', String(H));
    const color = safeColor(f.color);
    if (color) root.style.setProperty('--f-color', color);
    else root.style.removeProperty('--f-color');
    root.dataset.type = f.type || 'custom';
    root.dataset.style = model.styleOf(f);
    setAttr(root, 'data-look', model.lookOf(f));
    setAttr(root, 'data-voids', voidsOf(model, f));
    if (!compact) root.setAttribute('aria-label', `${model.furnitureName(f)}の正面図`);
    setText(dimW, `${model.formatCm(W)}`);
    setText(dimH, `${model.formatCm(H)}`);
    nodes.clear();
    const children = [];
    const view = frontView(model, f, W, H);
    frame.classList.toggle('is-parts', view.parts);
    for (const entry of view.list) {
      const c = entry.cell;
      const node = c ? cellNode(c) : el('span', { class: `elev-shape elev-${entry.shape}`, 'aria-hidden': 'true', 'data-role': entry.role });
      if (entry.face) node.dataset.face = entry.face;
      leafAttrs(node, entry);
      placeAt(node, c ?? entry, W, H);
      if (c) nodes.set(c.id, { node, cell: c });
      children.push(node);
    }
    frame.replaceChildren(...children);
    fitKey = '';
  }

  function fit() {
    if (compact) return;
    const w = frame.clientWidth, h = frame.clientHeight;
    if (!w || !h || !f) return;
    const key = `${w}x${h}|${countsKey}`;
    if (key !== fitKey) {
      fitKey = key;
      for (const { node, cell } of nodes.values()) {
        if (cell.kind === 'void') continue;
        const cw = ((cell.x1 - cell.x0) / W) * w;
        const ch = ((cell.y1 - cell.y0) / H) * h;
        const [mode, size] = fitMode(cell.label, counts[cell.id] ?? 0, cw, ch);
        node.dataset.fit = mode;
        setAttr(node, 'data-size', size);
        node.classList.toggle('has-knob', !size && ch >= (mode === 'row' ? 58 : 86));
      }
    }
    syncLegend();
  }

  function syncLegend() {
    const rows = [];
    for (const { node, cell } of nodes.values()) {
      if (cell.kind === 'void' || !KEYED_FITS.has(node.dataset.fit)) continue;
      const n = letterOf(rows.length);
      setText(node.__badge, n);
      setText(node.__key, n);
      rows.push({ cell, n });
    }
    show(legend, rows.length > 0);
    syncKeyed(legend, rows, (r) => r.cell.id, () => {
      const num = el('span', { class: 'legend-num' });
      const label = el('span', { class: 'legend-label' });
      const cnt = el('span', { class: 'legend-count' });
      const row = el('button', { type: 'button', class: 'legend-row', 'data-act': 'cell' }, num, label, cnt);
      return Object.assign(el('li', null, row), { __num: num, __label: label, __cnt: cnt, __row: row });
    }, (li, { cell, n: num }) => {
      li.__row.dataset.f = f.id;
      li.__row.dataset.c = cell.id;
      setText(li.__num, String(num));
      setText(li.__label, cell.label);
      setText(li.__cnt, `${counts[cell.id] ?? 0}個`);
      li.__row.classList.toggle('is-selected', !!nodes.get(cell.id)?.node.matches('.is-selected, .is-recent'));
    });
  }

  // selectedId: the open cell (aria-current). recentId: the cell just looked into, marked the same way so the
  // eye (and the keyboard's tab stop) lands where one left off.
  function update(next, { counts: c = {}, selectedId = null, recentId = null, hits = null } = {}) {
    if (next !== f) build(next);
    counts = c;
    countsKey = Array.from(nodes.keys(), (id) => counts[id] ?? 0).join(',');
    let roving = null;
    let first = null;
    for (const { node, cell } of nodes.values()) {
      if (cell.kind === 'void') continue;
      first ??= node;
      const n = counts[cell.id] ?? 0;
      const selected = cell.id === selectedId;
      const recent = !selected && cell.id === recentId;
      if (selected || recent) roving = node;
      const sig = `${n}|${selected}|${recent}|${!!hits?.has(cell.id)}`;
      if (node.__sig === sig) continue;
      node.__sig = sig;
      node.classList.toggle('is-empty', n === 0);
      node.classList.toggle('is-selected', selected);
      node.classList.toggle('is-recent', recent);
      node.classList.toggle('is-hit', !!hits?.has(cell.id));
      if (compact) continue;
      setText(node.__num, String(n));
      setAttr(node, 'aria-current', selected ? 'true' : null);
      setAttr(node, 'aria-label', `${cell.label}（${kindLabel(cell.kind)}）、${n}個`);
    }
    if (compact) return;
    roving ??= first;
    for (const { node, cell } of nodes.values()) if (cell.kind !== 'void') node.tabIndex = node === roving ? 0 : -1;
    root.__roving = roving;
    fit();
  }

  // Arrow keys move between cells by position (roving tabindex).
  if (!compact) {
    frame.addEventListener('keydown', (e) => {
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      const from = dir && nodes.get(e.target.closest?.('.elev-cell')?.dataset.c);
      if (!from) return;
      const cx = (c) => (c.x0 + c.x1) / 2, cy = (c) => (c.y0 + c.y1) / 2;
      let best = null;
      let bestScore = Infinity;
      for (const entry of nodes.values()) {
        if (entry === from || entry.cell.kind === 'void') continue;
        const dx = cx(entry.cell) - cx(from.cell), dy = cy(entry.cell) - cy(from.cell);
        const along = dx * dir[0] + dy * dir[1];
        if (along <= 0.5) continue;
        const across = Math.abs(dx * dir[1]) + Math.abs(dy * dir[0]);
        const score = along + across * 2;
        if (score < bestScore) {
          bestScore = score;
          best = entry;
        }
      }
      e.preventDefault();
      if (!best) return;
      for (const { node, cell } of nodes.values()) if (cell.kind !== 'void') node.tabIndex = node === best.node ? 0 : -1;
      best.node.focus();
    });
  }

  if (!compact && typeof ResizeObserver === 'function') new ResizeObserver(() => fit()).observe(frame);

  return { root, legend, update, fit, tabStop: () => root.__roving ?? null };
}

// Tiny static front view for furniture cards (the same picture as the elevation, without labels).
function miniElevation(model, f) {
  const W = Math.max(1, Number(f.width) || 1), H = Math.max(1, Number(f.height) || 1);
  const frame = el('span', { class: 'mini-frame' });
  const view = frontView(model, f, W, H);
  frame.classList.toggle('is-parts', view.parts);
  for (const entry of view.list) {
    const node = entry.cell
      ? el('span', { class: 'mini-cell', 'data-kind': entry.cell.kind, 'data-face': entry.face, 'data-leaf': entry.leaf })
      : el('span', { class: `mini-shape mini-${entry.shape}`, 'data-role': entry.role, 'data-face': entry.face });
    placeAt(node, entry.cell ?? entry, W, H);
    frame.append(node);
  }
  const root = el('span', { class: 'mini', 'aria-hidden': 'true', 'data-style': model.styleOf(f), 'data-look': model.lookOf(f),
    'data-voids': voidsOf(model, f) }, frame);
  root.style.setProperty('--fw', String(W));
  root.style.setProperty('--fh', String(H));
  const color = safeColor(f.color);
  if (color) root.style.setProperty('--f-color', color);
  return root;
}

// ------------------------------------------------------------------------------------------ createUI

export function createUI(root, { actions, model, onInsets } = {}) {
  doc = root.ownerDocument || globalThis.document;
  const win = doc.defaultView || globalThis;
  const find = (sel, make) => root.querySelector(sel) || root.appendChild(make());
  const els = {
    app: root,
    stage: find('#stage', () => el('div', { id: 'stage', class: 'stage' })),
    topbar: find('#topbar', () => el('header', { id: 'topbar', class: 'topbar' })),
    panel: find('#panel', () => el('aside', { id: 'panel', class: 'panel' })),
    modalRoot: find('#modal-root', () => el('div', { id: 'modal-root' })),
    toastRoot: find('#toast-root', () => el('div', { id: 'toast-root', class: 'toast-root', 'aria-live': 'polite' })),
  };
  els.topbar.classList.add('topbar');
  els.panel.classList.add('panel');
  els.toastRoot.classList.add('toast-root');

  let S = null; // the latest state (main mutates it in place; compare fields, never the object)
  const reducedMotion = () => !!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const nav = { query: '', searchView: 'results', selAtResults: '', freshId: null, freshTimer: 0, lastCell: null, lastFid: null, lastItemId: null };
  // The overview entry a thing was opened from ({ list: 'out' | 'recent' | 'orphans', id, fid, cid }): coming back to
  // the overview gives it the focus again, as other lists do with theirs.
  nav.overviewExit = null;
  // Keyboard or pointer: decides whether lost focus goes into the content and whether focus may open the sheet.
  const modality = { keyboard: false };
  win.addEventListener('keydown', () => { modality.keyboard = true; }, true);
  win.addEventListener('pointerdown', () => { modality.keyboard = false; }, true);
  const chrome = { width: 0, height: 0, topCovered: 0, panelLeft: 0 };
  let lastInsetsKey = '';
  let lastInsets = null;

  const toasts = createToasts(els.toastRoot, { onChange: () => placeToasts() });
  const toast = toasts.show;
  const modals = createModals({
    els, win, reducedMotion, focusFallback: () => focusTitle(),
    onChange: () => {
      syncHistory();
      // A dialog opened while a long toast lies low: the user has moved on, and on a phone the dialogs rise from the
      // bottom, where it lies. It goes (in that place: the place is looked at again once it has gone).
      if (modals.isOpen() && els.toastRoot.classList.contains('is-low')) toasts.dismissLong();
      else placeToasts();
    },
  });
  const sheet = createSheet({
    els, win, reducedMotion,
    isKeyboard: () => modality.keyboard,
    topCovered: () => chrome.topCovered,
    onChange: (was) => {
      reportInsets();
      placeStageNote();
      // Pulled up full, the sheet's head (the back and camera buttons) lies under the toasts: a long one goes.
      if (sheet.current === 'full' && was !== 'full') toasts.dismissLong();
      placeToasts();
    },
  });

  // A long toast (TOAST_READ) that comes while the phone's sheet is up full would lie over the sheet's head for up to
  // 10 s: its handle, the back and camera buttons, the piece's name. While one is up there, the toasts lie at the
  // bottom instead (.toast-root.is-low), over the sheet's content, which scrolls. Everywhere else (no long toast up,
  // the sheet lower, a dialog open, a PC) they keep their place. Looked at again when a toast comes or has gone, the
  // sheet moves, a dialog opens or closes, or the layout changes.
  function placeToasts() {
    els.toastRoot.classList.toggle('is-low', sheet.enabled && sheet.current === 'full' && !modals.isOpen() && toasts.hasLong());
  }

  // ---------------------------------------------------------------- shell: top bar, panel, stage note

  const search = createSearch({
    win,
    onQuery(value) {
      if (S?.mode === 'edit' && value.trim()) actions.setMode('view');
      actions.setQuery(value);
    },
    onFocus() {
      if (S?.query.trim() && nav.searchView === 'browse') {
        nav.searchView = 'results';
        nav.selAtResults = selKeyOf(S.selection);
        render(S);
      } else if (S?.query.trim() && sheet.enabled && sheet.current !== 'full') {
        sheet.snapTo('full');
      }
    },
    focusFirstResult() {
      const first = screens.results?.root.querySelector('.res-row');
      if (!first || first.closest('[hidden]')) return false;
      first.focus();
      return true;
    },
  });

  const modeView = el('button', { type: 'button', class: 'mode-btn', 'data-mode': 'view', 'aria-pressed': 'true' },
    iconEl('eye', 18), el('span', { text: '見る' }));
  const modeEdit = el('button', { type: 'button', class: 'mode-btn', 'data-mode': 'edit', 'aria-pressed': 'false' },
    iconEl('edit', 18), el('span', { text: '編集' }));
  const modeSwitch = el('div', { class: 'mode-switch', role: 'group', 'aria-label': '表示の切り替え' }, modeView, modeEdit);
  modeSwitch.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (b) actions.setMode(b.dataset.mode);
  });
  const brand = el('div', { class: 'brand' }, el('span', { class: 'brand-mark', html: icon('logo', 26) }), el('span', { class: 'brand-name', text: 'しまいどころ' }));
  const topbarInner = el('div', { class: 'topbar-inner' }, brand, search.root, modeSwitch);
  els.topbar.replaceChildren(topbarInner);

  // (the label shows while the sheet is tucked down to a strip in the edit mode)
  const handle = el('button', { type: 'button', class: 'sheet-handle', 'data-sheet-grab': '' }, el('span', { class: 'sheet-grip' }),
    el('span', { class: 'sheet-tuck-label' }, iconEl('chevronUp', 16), el('span', { text: '編集欄をひらく' })));
  // 編集欄をたたむ (design 2026-11-25 B): the phone's sheet in the edit mode goes down to a strip, the room above it
  const tuckBtn = el('button', { type: 'button', class: 'sheet-tuck', 'aria-label': '編集欄をたたむ', hidden: true },
    iconEl('chevronDown', 16), el('span', { text: 'たたむ' }));
  tuckBtn.addEventListener('click', () => sheet.tuck());
  const notices = el('div', { class: 'notices', 'data-sheet-grab': '' });
  const head = el('div', { class: 'pv-head', 'data-sheet-grab': '' });
  const body = el('div', { class: 'pv-body', 'data-sheet-scroll': '' });
  const view = el('section', { class: 'pv', 'aria-labelledby': 'pv-title' }, head, body);
  const editorRoot = el('div', { class: 'editor-root', 'data-sheet-scroll': '', hidden: true });
  els.panel.replaceChildren(handle, tuckBtn, notices, view, editorRoot);
  sheet.attachHandle(handle);
  sheet.addScroller(body);
  sheet.addScroller(editorRoot);

  const stageNote = el('div', { class: 'stage-note', hidden: true, 'aria-live': 'polite' });
  root.insertBefore(stageNote, els.topbar);

  // ------------------------------------------------------------------------------- header

  const backBtn = el('button', { type: 'button', class: 'back-btn', 'data-act': 'back', 'aria-label': '戻る' },
    iconEl('back', 22), el('span', { class: 'back-text' }));
  const crumbs = el('nav', { class: 'crumbs', 'aria-label': '現在地' });
  const titleEl = el('h2', { class: 'pv-title', id: 'pv-title', tabindex: '-1' });
  const headAside = el('div', { class: 'pv-aside' });
  head.append(backBtn, el('div', { class: 'pv-titles' }, crumbs, titleEl), headAside);

  function renderHead(spec) {
    const sig = JSON.stringify(spec);
    if (head.__sig === sig) return;
    head.__sig = sig;
    show(backBtn, !!spec.back);
    const toResults = spec.back === 'results';
    setAttr(backBtn, 'aria-label', toResults ? '検索結果に戻る' : '戻る');
    backBtn.classList.toggle('has-text', toResults);
    setText(backBtn.lastChild, toResults ? '検索結果' : '');
    show(crumbs, spec.crumbs.length > 0);
    crumbs.replaceChildren(el('ol', null, spec.crumbs.map((c) =>
      el('li', c.on ? { class: 'is-on' } : null, el('button', { type: 'button', class: 'crumb', 'data-act': c.act, 'data-id': c.id, 'data-f': c.f, 'data-c': c.c }, c.label)))));
    if (spec.roomSwitch) {
      titleEl.replaceChildren(el('button', { type: 'button', class: 'room-switch', 'data-act': 'switch-room', 'aria-haspopup': 'dialog' },
        el('span', { text: spec.title }), iconEl('chevronDown', 18)));
    } else {
      titleEl.replaceChildren(String(spec.title ?? ''));
    }
    titleEl.classList.toggle('is-long', [...String(spec.title ?? '')].length > (spec.roomSwitch ? 9 : 14));
    setText(headAside, spec.aside || '');
    setAttr(headAside, 'data-kind', spec.asideTag ? 'tag' : null);
    show(headAside, !!spec.aside);
    fitCrumbs();
  }

  // The room crumb (the same for everything on show) steps out rather than shrink to a letter or two. A trail through
  // a support (タンスの上, or 押し入れ › 下段 for a box in a compartment) is longer: rather than cut its crumbs short,
  // the room steps out, then the support's crumbs together (only when a crumb follows them).
  function fitCrumbs() {
    crumbs.classList.remove('drop-room');
    const on = Array.from(crumbs.querySelectorAll('li.is-on'));
    for (const li of on) li.hidden = false;
    const first = crumbs.querySelector('li:first-child:not(:last-child) .crumb');
    if (!first || crumbs.hidden || !first.clientWidth) return;
    const em = parseFloat(win.getComputedStyle(first).fontSize) || 12;
    if (first.scrollWidth > first.clientWidth + 1 && first.clientWidth < 4 * em) crumbs.classList.add('drop-room');
    if (!on.length || !on.at(-1).nextElementSibling) return;
    const cut = () => Array.from(crumbs.querySelectorAll('.crumb')).some((b) => b.scrollWidth > b.clientWidth + 1);
    if (cut()) crumbs.classList.add('drop-room');
    if (cut()) for (const li of on) li.hidden = true;
  }

  function focusTitle() {
    if (view.hidden) return;
    titleEl.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------------------ screens

  const screens = {};
  let currentKey = '';
  let currentType = '';
  let currentFid = null; // the piece of the screen on show
  const scrollMemory = new Map();
  const DEPTH = { results: 0, overview: 0, furniture: 1, cell: 2, item: 3 };

  function screenRoot(type, factory) {
    if (!screens[type]) {
      screens[type] = factory();
      screens[type].root.dataset.screen = type;
      body.append(screens[type].root);
    }
    return screens[type];
  }

  const furnitureById = () => {
    if (furnitureById.src !== S.furniture) {
      furnitureById.src = S.furniture;
      furnitureById.map = new Map(S.furniture.map((f) => [f.id, f]));
    }
    return furnitureById.map;
  };
  const findItem = (id) => (id ? S.items.find((i) => i.id === id) ?? null : null);
  const findF = (id) => (id ? furnitureById().get(id) ?? null : null);
  // Where keyboard focus lands when one comes back to a list: the entry one just left.
  const entryFor = (list, id) => (id ? Array.from(list.children).find((n) => n.dataset.key === id) ?? null : null);

  function placeText(item, { withRoom = false } = {}) {
    const f = findF(item.furnitureId);
    if (!f) return T.unplaced;
    const label = model.locationLabel(f, item.cellId, furnitureById()); // "タンスの上 › 小物ケース › 2段目"
    if (!withRoom || f.roomId === S.roomId) return label;
    const room = S.rooms.find((r) => r.id === f.roomId);
    return room ? `${roomName(room)}${model.SEP}${label}` : label;
  }

  function screenOf(state) {
    if (!state.ready) return state.loadError ? { type: 'error', key: 'error' } : { type: 'loading', key: 'loading' };
    if (!state.room) return { type: 'empty', key: 'empty' };
    if (state.query.trim() && nav.searchView === 'results') return { type: 'results', key: 'results' };
    const { furnitureId, cellId, itemId } = state.selection;
    const item = findItem(itemId);
    if (item) return { type: 'item', key: `item:${item.id}`, item };
    const f = furnitureId ? state.roomFurniture.find((x) => x.id === furnitureId) : null;
    const cell = f && cellId ? model.findCell(f, cellId) : null;
    if (cell && cell.kind !== 'void') return { type: 'cell', key: `cell:${f.id}/${cell.id}`, f, cell };
    if (f) return { type: 'furniture', key: `furniture:${f.id}`, f };
    return { type: 'overview', key: `overview:${state.room.id}` };
  }

  function headOf(screen, state) {
    const browsing = !!state.query.trim() && nav.searchView === 'browse';
    const back = browsing ? 'results' : 'up';
    const room = { act: 'room', label: roomName(state.room) };
    const fCrumb = (f) => ({ act: 'furniture', id: f.id, label: model.furnitureName(f) });
    // A piece resting on another one is found on it: サンプルの部屋 › タンスの上 › 小物ケース; one standing in a
    // compartment in it: サンプルの部屋 › 押し入れ › 下段 › 引き出しケース.
    const onCrumb = (f) => {
      const support = model.supportOf(f, furnitureById());
      if (!support) return [];
      const home = model.cellOf(f, furnitureById());
      if (!home) return [{ act: 'furniture', id: support.id, label: `${model.furnitureName(support)}の上`, on: true }];
      return [{ act: 'furniture', id: support.id, label: model.furnitureName(support), on: true },
        { act: 'cell', f: support.id, c: home.id, label: home.label, on: true }];
    };
    switch (screen.type) {
      case 'loading': return { back: null, crumbs: [], title: 'しまいどころ' };
      case 'error': return { back: null, crumbs: [], title: '読み込めませんでした' };
      case 'empty': return { back: null, crumbs: [], title: 'しまいどころ' };
      case 'results': {
        const q = state.query.trim();
        return { back: null, crumbs: [], title: `「${q}」の検索結果`, aside: `${state.searchResults.length}件` };
      }
      case 'overview': {
        const total = state.roomItems.length;
        return {
          back: browsing ? 'results' : null, crumbs: [], title: roomName(state.room), roomSwitch: state.rooms.length > 1,
          aside: `家具 ${state.roomFurniture.length} · 物 ${total}`,
        };
      }
      case 'furniture': return { back, crumbs: [room, ...onCrumb(screen.f)], title: model.furnitureName(screen.f) };
      case 'cell': return { back, crumbs: [room, ...onCrumb(screen.f), fCrumb(screen.f)], title: screen.cell.label };
      case 'item': {
        const { item } = screen;
        const f = findF(item.furnitureId);
        const cell = f ? model.findCell(f, item.cellId) : null;
        const list = [room];
        if (f && f.roomId === state.roomId) {
          list.push(...onCrumb(f), fCrumb(f));
          if (cell && cell.kind !== 'void') list.push({ act: 'cell', f: f.id, c: cell.id, label: cell.label });
        }
        return { back, crumbs: list, title: itemName(item), aside: item.sample === true ? 'サンプル' : '', asideTag: item.sample === true };
      }
      default: return { back: null, crumbs: [], title: '' };
    }
  }

  // Overview: hint, furniture cards, recent things, things without a place.
  function overviewScreen() {
    const hint = el('p', { class: 'hint' }, iconEl('tap', 18), el('span', { text: T.overviewHint }));
    const cards = el('div', { class: 'fcards' });
    const noFurnitureText = el('p', { class: 'empty-text' });
    const noFurniture = el('div', { class: 'empty', hidden: true },
      el('p', { class: 'empty-title', text: 'まだ家具がありません' }), noFurnitureText,
      button('btn-secondary', 'edit', '編集モードにする', { 'data-act': 'to-edit' }));
    const recentGrid = el('div', { class: 'tiles' });
    const recent = el('section', { class: 'sec' }, el('h3', { class: 'sec-title', text: '最近しまった物' }), recentGrid);
    // 出ている物: the room's things in use or lent, the oldest mark first; between 家具 and 最近しまった物.
    const outRows = el('ul', { class: 'rows', role: 'list' });
    const outCount = el('span', { class: 'sec-count' });
    const outSec = el('section', { class: 'sec sec-out', hidden: true }, el('h3', { class: 'sec-title' }, '出ている物', outCount), outRows);
    const orphanList = el('ul', { class: 'rows', role: 'list' });
    const orphanCount = el('span', { class: 'sec-count' });
    const orphans = el('section', { class: 'sec' }, el('h3', { class: 'sec-title' }, '場所が未設定の物', orphanCount), orphanList);
    const furnitureCount = el('span', { class: 'sec-count' });
    const root = el('div', { class: 'screen' }, hint,
      el('section', { class: 'sec' }, el('h3', { class: 'sec-title' }, '家具', furnitureCount), cards, noFurniture), recent, orphans);
    const noFurnitureButton = noFurniture.querySelector('button');
    root.insertBefore(outSec, recent);

    return {
      root,
      update(state) {
        if (!depsChanged(root, [state.room, state.roomFurniture, state.itemCounts, state.roomItems, state.furniture, state.canWrite])) return;
        setText(furnitureCount, String(state.roomFurniture.length));
        show(cards, state.roomFurniture.length > 0);
        show(noFurniture, state.roomFurniture.length === 0);
        show(noFurnitureButton, state.canWrite);
        setText(noFurnitureText, state.canWrite ? T.noFurnitureWriter : T.noFurnitureViewer);
        show(hint, state.roomFurniture.length > 0);
        const byId = furnitureById();
        // What rests on a piece comes right after it: "小物ケース（タンスの上）".
        syncKeyed(cards, model.orderBySupport(state.roomFurniture, byId), (f) => f.id, createFurnitureCard, (node, f) => {
          const n = state.itemCounts[f.id]?._total ?? 0;
          const title = model.furnitureTitle(f, byId);
          if (!depsChanged(node, [f, n, title])) return;
          fillFurnitureCard(node, f, title, n);
        });
        const out = model.outItems(state.roomItems);
        show(outSec, out.length > 0);
        setText(outCount, String(out.length));
        syncKeyed(outRows, out, (i) => i.id, createItemRow, updateOutRow);
        const latest = [...state.roomItems].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).slice(0, RECENT_COUNT);
        show(recent, latest.length > 0);
        syncKeyed(recentGrid, latest, (i) => i.id, createTile, updateTile);
        const lost = state.roomItems.filter((i) => model.isOrphan(i, byId));
        show(orphans, lost.length > 0);
        setText(orphanCount, String(lost.length));
        syncKeyed(orphanList, lost, (i) => i.id, createItemRow, updateItemRow);
      },
      // Coming back: the entry the thing was opened from (出ている物, 最近しまった物, 場所が未設定の物), else that thing
      // in another of these lists (its row may have gone, e.g. once put back), else the furniture card opened last.
      focusOnReturn: () => {
        const exit = nav.overviewExit;
        if (exit) {
          const lists = { out: outRows, recent: recentGrid, orphans: orphanList };
          for (const key of [exit.list, ...Object.keys(lists).filter((k) => k !== exit.list)]) {
            const node = entryFor(lists[key], exit.id);
            const target = node?.__btn ?? node; // a row's button, or the tile itself
            if (target && !target.closest('[hidden]') && target.getClientRects().length) return target;
          }
        }
        return entryFor(cards, nav.lastFid);
      },
      // Which of the lists above holds this node (null: none).
      listOf: (node) => (outRows.contains(node) ? 'out' : recentGrid.contains(node) ? 'recent' : orphanList.contains(node) ? 'orphans' : null),
    };
  }

  function createFurnitureCard() {
    const mini = el('span', { class: 'fcard-mini' });
    const name = el('span', { class: 'fcard-name' });
    const dims = el('span', { class: 'fcard-dims mono' });
    const count = el('span', { class: 'fcard-count' });
    const node = el('button', { type: 'button', class: 'fcard', 'data-act': 'furniture' },
      mini, el('span', { class: 'fcard-text' }, name, dims), count, iconEl('chevron', 18, 'fcard-chev'));
    return Object.assign(node, { __mini: mini, __name: name, __dims: dims, __count: count });
  }

  // A card's front view, title, size and count of things (n), read out in that order.
  function fillFurnitureCard(node, f, title, n) {
    node.dataset.id = f.id;
    node.__mini.replaceChildren(miniElevation(model, f));
    setText(node.__name, title);
    setText(node.__dims, model.formatDims(f));
    setText(node.__count, `${n}個`);
    node.setAttribute('aria-label', `${title}、${model.formatDims(f)}、${n}個`);
  }

  // 使用中 / 貸し出し中 as a chip (hidden while the thing is put away).
  function createMarkChip(cls = '') {
    return el('span', { class: `chip chip-mark ${cls}`.trim(), hidden: true });
  }

  function syncMarkChip(chip, item) {
    const mark = model.itemStatus(item);
    show(chip, !!mark);
    setText(chip, model.statusLabel(item));
    setAttr(chip, 'data-status', mark);
  }

  // The picture of a mark: put away (in its drawer), taken out to use, handed to someone.
  const markIcon = (mark) => (mark === 'inUse' ? 'takeOut' : mark === 'lent' ? 'lend' : 'drawer');

  function setIcon(span, name, size) {
    if (span.dataset.icon === name) return;
    span.dataset.icon = name;
    span.innerHTML = icon(name, size);
  }

  function createTile() {
    const thumb = createThumb('md');
    const name = el('span', { class: 'tile-name' });
    const chip = el('span', { class: 'chip chip-sample', text: 'サンプル', hidden: true });
    const mark = createMarkChip('chip-sm');
    const node = el('button', { type: 'button', class: 'tile', 'data-act': 'item' }, thumb.root, el('span', { class: 'tile-meta' }, name, mark, chip));
    return Object.assign(node, { __thumb: thumb, __name: name, __chip: chip, __mark: mark });
  }

  function updateTile(node, item) {
    if (node.__new && item.id === nav.freshId) {
      node.classList.add('is-fresh');
      setTimeout(() => node.classList.remove('is-fresh'), 1800);
      requestAnimationFrame(() => node.scrollIntoView?.({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' }));
    }
    if (!depsChanged(node, [item])) return;
    node.dataset.id = item.id;
    setText(node.__name, itemName(item));
    show(node.__chip, item.sample === true);
    syncMarkChip(node.__mark, item);
    node.__thumb.set(item, actions.photoUrl(item.photo));
  }

  function createItemRow() {
    const thumb = createThumb('sm');
    const name = el('span', { class: 'row-name' });
    const mark = createMarkChip('chip-sm');
    const sub = el('span', { class: 'row-sub' });
    const btn = el('button', { type: 'button', class: 'row', 'data-act': 'item' },
      thumb.root, el('span', { class: 'row-text' }, el('span', { class: 'row-head' }, name, mark), sub), iconEl('chevron', 18, 'row-chev'));
    return Object.assign(el('li', null, btn), { __btn: btn, __thumb: thumb, __name: name, __sub: sub, __mark: mark });
  }

  function updateItemRow(li, item) {
    if (!depsChanged(li, [item, S.furniture])) return;
    li.__btn.dataset.id = item.id;
    setText(li.__name, itemName(item));
    syncMarkChip(li.__mark, item);
    setText(li.__sub, placeText(item));
    li.__thumb.set(item, actions.photoUrl(item.photo));
  }

  // A row of 出ている物: the mark is its second line ("貸し出し中・田中さん・11/1から").
  function updateOutRow(li, item) {
    if (!depsChanged(li, [item])) return;
    li.__btn.dataset.id = item.id;
    setText(li.__name, itemName(item));
    li.__sub.replaceChildren(...markNodes(model.statusText(item)));
    setAttr(li.__sub, 'data-status', model.itemStatus(item));
    li.__thumb.set(item, actions.photoUrl(item.photo));
  }

  // Furniture: dimensions, the elevation grid and (for tiny cells) its legend.
  function furnitureScreen() {
    const dims = el('span', { class: 'dims mono' });
    const total = el('span', { class: 'meta-count' });
    const elev = createElevation(model);
    const hint = el('p', { class: 'hint hint-quiet' }, iconEl('tap', 18), el('span', { text: T.furnitureHint }));
    // The legend (letters for labels that do not fit their cell) comes first, so it is in view with the picture.
    const root = el('div', { class: 'screen' }, el('div', { class: 'meta-row' }, dims, total), elev.legend, elev.root, hint);
    return {
      root,
      update(state, screen) {
        const f = screen.f;
        const counts = state.itemCounts[f.id] || {};
        const hits = state.query.trim() ? state.searchHits : null;
        const recentId = nav.lastCell?.fid === f.id ? nav.lastCell.cid : null;
        if (!depsChanged(root, [f, counts, hits, recentId])) return;
        setText(dims, model.formatDims(f));
        setText(total, `しまった物 ${counts._total ?? 0}個`);
        const hitSet = hits ? new Set(hits.filter((h) => h.furnitureId === f.id).map((h) => h.cellId)) : null;
        elev.update(f, { counts, recentId, hits: hitSet });
      },
      fit: () => elev.fit(),
      focusOnReturn: () => elev.tabStop(),
    };
  }

  // Cell: a small front view with this cell filled in (tap it to see the whole piece again), kind, inner size,
  // この中の箱 (the boxes standing in it, a card each), "＋ 物を登録", item tiles or the empty state.
  function cellScreen() {
    const locator = createElevation(model, { compact: true });
    const locatorBtn = el('button', { type: 'button', class: 'cell-locator', 'data-act': 'furniture' }, locator.root);
    const kind = el('span', { class: 'chip chip-kind' });
    const count = el('span', { class: 'meta-count' });
    const inner = el('span', { class: 'inner-dims mono' });
    const info = el('div', { class: 'cell-info' }, locatorBtn,
      el('div', { class: 'cell-meta' }, el('div', { class: 'cell-meta-top' }, kind, count), inner));
    const add = button('btn-primary btn-block', 'plus', '物を登録', { 'data-act': 'add-item' });
    const grid = el('div', { class: 'tiles' });
    const emptyHint = el('p', { class: 'empty-text', text: '写真と名前で、ここにしまった物を登録しましょう' });
    const empty = el('div', { class: 'empty empty-cell' }, el('span', { class: 'empty-tape', 'aria-hidden': 'true' }),
      el('p', { class: 'empty-title', text: 'まだ何も登録されていません' }), emptyHint);
    const boxCards = el('div', { class: 'fcards' });
    const boxCount = el('span', { class: 'sec-count' });
    const boxes = el('section', { class: 'sec sec-boxes', hidden: true }, el('h3', { class: 'sec-title' }, 'この中の箱', boxCount), boxCards);
    const root = el('div', { class: 'screen' }, info, boxes, add, grid, empty);
    return {
      root,
      update(state, screen) {
        const { f, cell } = screen;
        if (!depsChanged(root, [f, cell.id, state.items, state.canWrite, state.roomFurniture, state.itemCounts])) return;
        const items = state.items.filter((i) => i.furnitureId === f.id && i.cellId === cell.id)
          .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
        locator.update(f, { counts: state.itemCounts[f.id] || {}, selectedId: cell.id });
        locatorBtn.dataset.id = f.id;
        setAttr(locatorBtn, 'aria-label', `${model.furnitureName(f)}の全体を見る`);
        setAttr(locatorBtn, 'title', `${model.furnitureName(f)}の全体を見る`);
        const cm = (v) => Math.round(v);
        const sz = model.cellInnerSize(f, cell);   // the space that is really there (a ふた's compartment, …)
        setText(inner, `内寸 W${cm(sz.w)} × H${cm(sz.h)} × D${cm(sz.d)} cm`);
        setText(kind, model.CELL_KINDS[cell.kind]?.label ?? '');
        setText(count, `しまった物 ${items.length}個`);
        const inside = model.cellChildrenOf(f, cell.id, state.roomFurniture);
        show(boxes, inside.length > 0);
        setText(boxCount, String(inside.length));
        syncKeyed(boxCards, inside, (b) => b.id, createFurnitureCard, (node, b) => {
          const n = state.itemCounts[b.id]?._total ?? 0;
          if (!depsChanged(node, [b, n])) return;
          fillFurnitureCard(node, b, model.furnitureName(b), n);
        });
        show(add, state.canWrite);
        show(empty, items.length === 0 && inside.length === 0);
        show(emptyHint, state.canWrite);
        syncKeyed(grid, items, (i) => i.id, createTile, updateTile);
      },
      // Back from a box standing here (boxId): its card; else the thing opened last.
      focusOnReturn: (boxId) => (boxId ? entryFor(boxCards, boxId) : null) ?? entryFor(grid, nav.lastItemId),
    };
  }

  // Item detail: big photo (or a slim placeholder), memo, location with "3Dで場所を見る", 編集 / 移動 / 削除.
  function itemScreen() {
    const thumb = createThumb('lg');
    const photo = el('button', { type: 'button', class: 'item-photo', 'data-act': 'view-photo', 'aria-label': '写真を大きく見る' }, thumb.root);
    const smallThumb = createThumb('sm');
    const addPhoto = button('btn-quiet btn-sm', 'camera', '写真を追加', { 'data-act': 'edit-item' });
    const noPhoto = el('div', { class: 'item-nophoto' }, smallThumb.root,
      el('span', { class: 'item-nophoto-text', text: '写真はまだありません' }), addPhoto);
    const memoText = el('p', { class: 'item-memo-text' });
    const memo = el('div', { class: 'item-memo' }, el('h3', { class: 'sec-title', text: 'メモ' }), memoText);
    // 状態: しまってある, or 使用中 / 貸し出し中 with who and since when; editors get the buttons that change it.
    const statusIc = el('span', { class: 'ic status-ic', 'aria-hidden': 'true' });
    const statusChip = createMarkChip();
    const statusText = el('span', { class: 'status-text' });
    const markInUse = button('btn-secondary btn-sm', 'takeOut', '使用中にする', { 'data-act': 'mark-in-use' });
    const markLent = button('btn-secondary btn-sm', 'lend', '貸し出し中にする', { 'data-act': 'mark-lent' });
    const markStored = button('btn-secondary btn-sm', 'putAway', 'しまった', { 'data-act': 'mark-stored' });
    const editLent = button('btn-secondary btn-sm', 'edit', '変更', { 'data-act': 'edit-lent' });
    const statusButtons = [markInUse, markLent, markStored, editLent];
    const statusActions = el('div', { class: 'status-actions' }, statusButtons);
    const statusBox = el('div', { class: 'item-status' }, statusIc,
      el('div', { class: 'status-main' }, el('span', { class: 'status-caption', text: '状態' }),
        el('span', { class: 'status-value' }, statusChip, statusText)), statusActions);
    // A held Enter changes the mark once, not back and forth.
    statusActions.addEventListener('keydown', (e) => {
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
    });
    let shown = null;
    let drawn = { id: null, mark: null }; // the thing and the mark the 状態 buttons were last drawn for
    let swappedAt = -Infinity; // when they last changed under the same thing (a new mark: other buttons in their place)
    const locText = el('span', { class: 'loc-text' });
    const show3d = button('btn-secondary btn-sm', 'cube', '3Dで場所を見る', { 'data-act': 'show-3d' });
    const setPlace = button('btn-secondary btn-sm', 'transfer', '場所を決める', { 'data-act': 'move-item' });
    const loc = el('div', { class: 'item-loc' }, iconEl('pin', 20, 'loc-ic'),
      el('div', { class: 'loc-main' }, el('span', { class: 'loc-caption', text: 'しまってある場所' }), locText), show3d, setPlace);
    const editBtn = button('btn-secondary', 'edit', '編集', { 'data-act': 'edit-item' });
    const moveBtn = button('btn-secondary', 'transfer', '移動', { 'data-act': 'move-item' });
    const delBtn = button('btn-secondary btn-danger-text', 'trash', '削除', { 'data-act': 'delete-item' });
    const acts = el('div', { class: 'item-actions' }, editBtn, moveBtn, delBtn);
    const dates = el('p', { class: 'item-dates' });
    const root = el('div', { class: 'screen screen-item' }, photo, noPhoto, memo, statusBox, loc, acts, dates);
    return {
      root,
      update(state, screen) {
        const { item } = screen;
        shown = item;
        const f = findF(item.furnitureId);
        const place = placeText(item, { withRoom: true }); // also changes with the piece it rests on
        if (!depsChanged(root, [item, f, place, state.canWrite, state.canUpload, state.roomId])) return;
        const url = actions.photoUrl(item.photo);
        thumb.set(item, url, `${itemName(item)}の写真`);
        smallThumb.set(item, '');
        show(photo, !!url);
        show(noPhoto, !url && state.canWrite && state.canUpload); // an invitation; nothing to show viewers
        const note = typeof item.note === 'string' ? item.note : '';
        setText(memoText, note);
        show(memo, !!note.trim());
        const mark = model.itemStatus(item);
        if (drawn.id !== item.id) swappedAt = -Infinity;
        else if (drawn.mark !== mark) swappedAt = performance.now();
        drawn = { id: item.id, mark };
        const focused = statusActions.contains(doc.activeElement) ? doc.activeElement : null;
        statusBox.dataset.status = mark ?? 'none';
        show(statusBox, !!mark || state.canWrite); // viewers see a mark, not an empty しまってある
        setIcon(statusIc, markIcon(mark), 20);
        syncMarkChip(statusChip, item);
        const detail = mark ? model.statusDetail(item) : 'しまってある';
        statusText.replaceChildren(...markNodes(detail));
        show(statusText, !!detail);
        show(statusActions, state.canWrite);
        show(markInUse, !mark);
        show(markLent, !mark);
        show(markStored, !!mark);
        show(editLent, mark === 'lent');
        // The button just pressed may be gone (使用中にする → しまった): the focus stays in the block.
        if (focused && (focused.hidden || !state.canWrite)) {
          const next = state.canWrite ? statusButtons.find((b) => !b.hidden) : null;
          if (next) next.focus({ preventScroll: true });
          else focusTitle();
        }
        const orphan = model.isOrphan(item, furnitureById());
        setText(locText, place);
        show(show3d, !orphan);
        show(setPlace, orphan && state.canWrite);
        show(acts, state.canWrite);
        const created = formatDate(item.createdAt);
        setText(dates, created ? `${created}に登録` : '');
      },
      photoUrl: () => thumb.src,
      // Focuses the first 状態 button while this thing is shown; false when there is none.
      focusStatus(itemId) {
        if (root.hidden || shown?.id !== itemId || statusActions.hidden) return false;
        const next = statusButtons.find((b) => !b.hidden);
        next?.focus({ preventScroll: true });
        return !!next;
      },
      setBusy(on) {
        statusBox.classList.toggle('is-busy', on);
        setAttr(statusBox, 'aria-busy', on ? 'true' : null);
      },
      // A tap (not a key) on a 状態 button that has just taken the place of another: the end of a double tap.
      tapTooSoon: (e) => e.detail > 0 && performance.now() - swappedAt < TAP_SETTLE_MS,
    };
  }

  // Search results: "「q」の検索結果 n件", rows with photo, name (matches marked) and location.
  function resultsScreen() {
    const list = el('ul', { class: 'results', role: 'list' });
    const none = el('div', { class: 'empty' }, el('p', { class: 'empty-title', text: T.noResults }));
    const live = el('p', { class: 'visually-hidden', 'aria-live': 'polite' });
    const root = el('div', { class: 'screen' }, live, list, none);
    list.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const rows = Array.from(list.querySelectorAll('.res-row'));
      const i = rows.indexOf(e.target);
      if (i < 0) return;
      e.preventDefault();
      if (e.key === 'ArrowUp' && i === 0) search.focus();
      else rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
    });
    return {
      root,
      update(state) {
        const q = state.query.trim();
        if (!depsChanged(root, [state.searchResults, q, state.furniture, state.rooms, state.roomId])) return;
        const results = state.searchResults;
        show(none, results.length === 0);
        setText(live, results.length ? `${results.length}件見つかりました` : T.noResults);
        syncKeyed(list, results, (r) => r.item.id, () => {
          const thumb = createThumb('sm');
          const name = el('span', { class: 'res-name' });
          const loc = el('span', { class: 'res-loc' });
          // A third line while the thing is out: "貸し出し中・田中さん・11/1から".
          const markIc = el('span', { class: 'ic', 'aria-hidden': 'true' });
          const markText = el('span', { class: 'res-status-text' });
          const markLine = el('span', { class: 'res-status', hidden: true }, markIc, markText);
          const btn = el('button', { type: 'button', class: 'res-row', 'data-act': 'result' }, thumb.root,
            el('span', { class: 'res-text' }, name, el('span', { class: 'res-place' }, iconEl('pin', 14), loc), markLine),
            iconEl('chevron', 18, 'res-chev'));
          return Object.assign(el('li', null, btn), {
            __btn: btn, __thumb: thumb, __name: name, __loc: loc, __mark: markLine, __markIc: markIc, __markText: markText,
          });
        }, (li, { item }) => {
          if (!depsChanged(li, [item, q, state.furniture, state.roomId])) return;
          li.__btn.dataset.id = item.id;
          li.__name.replaceChildren(...highlight(itemName(item), q, model.normalizeText));
          setText(li.__loc, placeText(item, { withRoom: true }));
          const mark = model.itemStatus(item);
          const markText = model.statusText(item);
          show(li.__mark, !!mark);
          setAttr(li.__mark, 'data-status', mark);
          setIcon(li.__markIc, markIcon(mark), 14);
          li.__markText.replaceChildren(...markNodes(markText, q, model.normalizeText));
          li.__thumb.set(item, actions.photoUrl(item.photo));
          li.__btn.setAttribute('aria-label', `${itemName(item)}、${placeText(item, { withRoom: true })}${markText ? `、${markText}` : ''}`);
        });
      },
      focusOnReturn: () => entryFor(list, nav.lastItemId)?.querySelector('.res-row') ?? null,
    };
  }

  function loadingScreen() {
    const root = el('div', { class: 'screen screen-loading', 'aria-busy': 'true' },
      el('p', { class: 'loading-line' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), el('span', { text: T.loading })),
      el('div', { class: 'skeleton' }, el('span'), el('span'), el('span')));
    return { root, update() {} };
  }

  function emptyScreen() {
    const make = button('btn-primary', 'plus', '部屋を作る', { 'data-act': 'add-room' });
    const sub = el('span', { class: 'empty-sub' });
    const title = el('p', { class: 'empty-title' }, T.noRoom, el('span', { class: 'visually-hidden', text: ' — ' }), sub);
    // A writer can also bring everything back from a backup here; there is nothing yet to save.
    const restore = jobs().dataButton('restore');
    const input = jobs().fileInput();
    const restoreBox = el('div', { class: 'empty-restore' }, restore.node, input);
    restore.node.addEventListener('click', () => jobs().press('restore', input));
    const root = el('div', { class: 'screen' },
      el('div', { class: 'empty empty-room' }, el('span', { class: 'empty-logo', 'aria-hidden': 'true', html: icon('logo', 40) }),
        title, make),
      restoreBox);
    return {
      root,
      update(state) {
        setText(sub, state.canWrite ? T.noRoomWriter : T.noRoomViewer);
        show(make, state.canWrite);
        show(restoreBox, !!state.canWrite);
      },
    };
  }

  function errorScreen() {
    const text = el('p', { class: 'empty-title' });
    const root = el('div', { class: 'screen' },
      el('div', { class: 'empty empty-error', role: 'alert' }, iconEl('alert', 24, 'empty-ic'), text,
        button('btn-secondary', 'refresh', '再読み込み', { 'data-act': 'reload' })));
    return { root, update(state) { setText(text, state.loadError || ''); } };
  }

  const FACTORIES = {
    loading: loadingScreen, error: errorScreen, empty: emptyScreen, overview: overviewWithData,
    furniture: furnitureScreen, cell: cellScreen, item: itemScreen, results: resultsScreen,
  };

  function renderView(state) {
    const screen = screenOf(state);
    const active = doc.activeElement;
    const hadFocus = els.panel.contains(active);
    const keyChanged = screen.key !== currentKey;
    if (keyChanged && currentKey) scrollMemory.set(currentKey, body.scrollTop);
    head.dataset.screen = screen.type;
    renderHead(headOf(screen, state));
    const target = screenRoot(screen.type, FACTORIES[screen.type]);
    for (const [type, s] of Object.entries(screens)) show(s.root, type === screen.type);
    target.update(state, screen);
    view.dataset.current = screen.type;
    if (keyChanged) {
      // Going deeper focuses the new title; coming back (keyboard) focuses the entry one just left. A compartment's
      // screen reached from the screen of a box standing in it is coming back too, and that box's screen reached from
      // the compartment (its card in この中の箱) is going deeper.
      const box = currentType === 'furniture' && screen.type === 'cell' ? findF(currentFid) : null;
      const fromBox = !!box && box.restsOn === screen.f.id && model.cellOf(box, furnitureById())?.id === screen.cell.id;
      const home = screen.type === 'furniture' ? model.cellOf(screen.f, furnitureById()) : null;
      const intoBox = !!home && currentKey === `cell:${screen.f.restsOn}/${home.id}`;
      const returning = (DEPTH[screen.type] < DEPTH[currentType] && !intoBox) || fromBox;
      currentKey = screen.key;
      currentType = screen.type;
      currentFid = screen.f?.id ?? null;
      body.scrollTop = scrollMemory.get(screen.key) ?? 0;
      if (screen.type === 'furniture') target.fit?.();
      // The title keeps the focus on the way up, but back on the overview from a thing opened in one of its lists
      // (Escape or the device back right after opening it) that entry takes it, as after the back button; and back on
      // a compartment from a box standing in it, that box's card does (the back button stays there).
      const toEntry = (active === titleEl && screen.type === 'overview' && !!nav.overviewExit) || (fromBox && modality.keyboard);
      if (hadFocus && (!active.isConnected || active.closest('[hidden]') || toEntry)) {
        const into = returning && modality.keyboard ? target.focusOnReturn?.(fromBox ? box.id : null) : null;
        if (into) into.focus();
        else focusTitle();
      }
      if (screen.type === 'overview') nav.overviewExit = null; // back on the overview: it has done its job
    }
    return screen;
  }

  // ------------------------------------------------------------------ sheet snapping by context

  const snapMemory = { overview: 'peek', results: null, edit: 'half', beforeSearch: null };
  let snapCtx = null;

  function autoSnap(state, screen) {
    if (!sheet.enabled) return;
    const prev = snapCtx;
    const sel = state.selection;
    const next = {
      mode: state.mode, type: screen.type, key: state.mode === 'edit' ? 'edit' : screen.key,
      fid: sel.furnitureId, cid: sel.cellId, scene: state.sceneStatus === 'failed',
      pick: state.picked?.n ?? 0,
    };
    // (design 2026-11-15 §1) another piece the person picked in the edit mode while the sheet is up full: it comes down
    // to half, so the room shows above it. A piece an add or a back lands on leaves the sheet as it is.
    const editPick = !!(prev && prev.mode === 'edit' && next.mode === 'edit' && next.fid && next.fid !== prev.fid
      && next.pick !== prev.pick && state.picked?.id === next.fid);
    if (prev && prev.mode === next.mode && prev.key === next.key && prev.scene === next.scene && !editPick) {
      if (next.mode === 'edit') snapCtx = next; // (the piece picked last, for editPick)
      return;
    }
    snapCtx = next;
    if (prev) {
      if (prev.mode === 'edit') snapMemory.edit = sheet.current === 'tuck' ? 'half' : sheet.current;
      else if (prev.type === 'overview') snapMemory.overview = sheet.current;
      else if (prev.type === 'results') snapMemory.results = sheet.current;
      if (next.type === 'results' && prev.type !== 'results' && prev.mode === 'view') {
        snapMemory.beforeSearch = { key: prev.key, snap: sheet.current };
      }
    }
    const resumed = prev?.type === 'results' && next.mode === 'view' && snapMemory.beforeSearch?.key === next.key
      ? snapMemory.beforeSearch.snap : null;
    let target = null;
    const sameFurniture = !!(prev && next.fid && prev.mode === next.mode && prev.fid === next.fid);
    const samePlace = sameFurniture && prev.cid === next.cid;
    if (next.mode === 'edit') target = prev?.mode === 'edit' ? (editPick && sheet.current === 'full' ? 'half' : null) : snapMemory.edit;
    else if (next.scene && screen.type !== 'loading') target = sheet.atLeast('half'); // room for the 3D failure note
    else if (resumed) target = resumed;
    else {
      switch (screen.type) {
        case 'loading': target = 'peek'; break;
        case 'error': case 'empty': target = 'half'; break;
        case 'overview':
          if (!state.roomFurniture.length) target = sheet.atLeast('half'); // the empty-room note and its button
          else target = !prev || prev.type === 'loading' ? 'peek' : snapMemory.overview;
          break;
        case 'results': target = search.focused() ? 'full' : snapMemory.results ?? sheet.atLeast('half'); break;
        case 'furniture': target = sameFurniture ? null : 'half'; break;
        case 'cell': target = sameFurniture ? sheet.atLeast('half') : 'half'; break;
        case 'item': target = samePlace ? sheet.atLeast('half') : 'half'; break;
        default: break;
      }
    }
    if (target && target !== sheet.current) sheet.snapTo(target);
  }

  // ------------------------------------------------------------------------------ chrome

  function renderTopbar(state) {
    const canEdit = state.canWrite && !state.revoked;
    show(modeSwitch, canEdit || state.mode === 'edit');
    setAttr(modeView, 'aria-pressed', String(state.mode === 'view'));
    setAttr(modeEdit, 'aria-pressed', String(state.mode === 'edit'));
    search.sync(state.query);
  }

  function renderNotices(state) {
    const list = [];
    if (state.ready && state.revoked) list.push({ key: 'revoked', icon: 'alert', text: T.revoked, kind: 'error' });
    else if (state.ready && !state.canWrite) list.push({ key: 'readonly', icon: 'lock', text: T.readOnly });
    if (state.ready && state.live === false && !state.revoked) {
      list.push({ key: 'live', icon: 'refresh', text: T.offline, kind: 'warn', act: 'reload', label: T.reload });
    }
    if (state.ready && state.storeKind === 'local') {
      list.push({ key: 'local', icon: 'device', text: state.storePersistent === false ? T.localVolatile : T.local });
    }
    if (!depsChanged(notices, [list.map((n) => n.key + n.text).join('|')])) return;
    syncKeyed(notices, list, (n) => n.key, (n) => el('p', { class: 'notice', 'data-kind': n.kind || 'info', role: n.act ? 'status' : null },
      iconEl(n.icon, 16), el('span', { class: 'notice-text', text: n.text }),
      n.act ? el('button', { type: 'button', class: 'notice-btn', 'data-act': n.act, text: n.label }) : null), () => {});
    show(notices, list.length > 0);
  }
  notices.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="reload"]')) win.location.reload();
  });

  let stageNoteTimer = 0;
  function renderStageNote(state) {
    const status = state.sceneStatus;
    if (stageNote.__status === status) return;
    stageNote.__status = status;
    clearTimeout(stageNoteTimer);
    if (status === 'failed') {
      stageNote.replaceChildren(iconEl('cube', 28, 'stage-note-ic'),
        el('p', { class: 'stage-note-title', text: '3D表示を読み込めませんでした' }),
        el('p', { class: 'stage-note-text', text: '一覧からは今までどおり使えます。' }));
      stageNote.dataset.kind = 'failed';
      show(stageNote, true);
    } else if (status === 'loading') {
      stageNote.replaceChildren(el('span', { class: 'spinner', 'aria-hidden': 'true' }), el('p', { class: 'stage-note-text', text: '3Dの部屋を準備しています…' }));
      stageNote.dataset.kind = 'loading';
      // Only shown when loading takes a while, so a fast start does not flash it.
      stageNoteTimer = setTimeout(() => show(stageNote, S?.sceneStatus === 'loading'), 700);
    } else {
      show(stageNote, false);
    }
    placeStageNote();
  }

  function placeStageNote() {
    const ins = lastInsets;
    if (!ins) return;
    Object.assign(stageNote.style, { top: `${ins.top}px`, right: `${ins.right}px`, bottom: `${ins.bottom}px`, left: `${ins.left}px` });
  }

  // The panel on the right: a PC, or a phone on its side (state.short, design 2026-11-25 A)
  const sidePanel = () => S?.layout === 'desktop' || !!S?.short;
  function measureChrome() {
    chrome.width = root.clientWidth || win.innerWidth || 0;
    chrome.height = root.clientHeight || win.innerHeight || 0;
    chrome.topCovered = Math.max(0, Math.round(topbarInner.getBoundingClientRect().bottom));
    if (sidePanel()) chrome.panelLeft = els.panel.getBoundingClientRect().left;
  }

  function reportInsets() {
    if (!S) return;
    let insets;
    if (sidePanel()) {
      const right = Math.max(0, Math.round(chrome.width - (chrome.panelLeft || chrome.width)));
      insets = { top: chrome.topCovered, right, bottom: 0, left: 0 };
    } else {
      insets = { top: chrome.topCovered, right: 0, bottom: Math.round(sheet.visibleHeight()), left: 0 };
    }
    const key = `${insets.top},${insets.right},${insets.bottom},${insets.left}`;
    if (key === lastInsetsKey) return;
    lastInsetsKey = key;
    lastInsets = insets;
    placeStageNote();
    try {
      onInsets?.({ ...insets });
    } catch (err) {
      console.error('[ui] onInsets failed', err);
    }
  }

  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => {
      measureChrome();
      sheet.relayout();
      reportInsets();
      screens.furniture?.fit?.();
      fitCrumbs();
    });
    ro.observe(root);
    ro.observe(topbarInner);
    ro.observe(els.panel);
  }
  win.addEventListener('resize', () => {
    measureChrome();
    sheet.relayout();
    reportInsets();
  });

  // Keeps the full-screen form above the on-screen keyboard (phones).
  const vv = win.visualViewport;
  if (vv) {
    const applyViewport = () => {
      els.modalRoot.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
      els.modalRoot.style.setProperty('--vvt', `${Math.round(vv.offsetTop)}px`);
    };
    vv.addEventListener('resize', applyViewport);
    vv.addEventListener('scroll', applyViewport);
    applyViewport();
  }

  // ------------------------------------------------------------------------------ actions

  const run = async (fn, success) => {
    try {
      const value = await fn();
      if (success) toast(success, { kind: 'success' });
      return value;
    } catch (err) {
      if (!err?.code) console.error('[ui]', err);
      toast(errorText(err), { kind: 'error' });
      return undefined;
    }
  };

  function backToResults() {
    nav.searchView = 'results';
    nav.selAtResults = selKeyOf(S.selection);
    render(S);
  }

  function navigateBack() {
    if (!S) return false;
    if (S.query.trim()) {
      if (nav.searchView === 'browse') backToResults();
      else search.clear(); // leaving the results goes back to where the search started
      return true;
    }
    const s = S.selection;
    // A thing opened from 出ている物 goes straight back to the overview (its row there), not through its cell and piece.
    const exit = nav.overviewExit;
    if (s.itemId && exit?.list === 'out' && exit.id === s.itemId) {
      actions.selectFurniture(null);
      return true;
    }
    // The editor's own steps first (ui.setEditorBack): from a box to its piece, the steps of its 部屋の形 view.
    if (S.mode === 'edit' && editorBack?.go?.()) return true;
    if (s.itemId || s.cellId || s.furnitureId) {
      actions.back();
      return true;
    }
    return false;
  }

  // Device back (Android back, the iOS edge swipe, a mouse's back button) goes up one level instead of leaving the
  // page: while there is somewhere to go up to, one history entry of ours sits on top. It is taken off again only
  // while it is certainly still the top one, so the host page's own history is never touched.
  const hist = { guard: false, length: 0, skip: 0 };
  let editorBack = null; // { can(), go() } from the editor: where it can go back to that the selection does not show
  try {
    if (win.history?.state?.shimai) win.history.replaceState(null, ''); // a reload on our entry
  } catch { /* no history access */ }

  function canGoUp() {
    if (!S?.ready) return false;
    const s = S.selection;
    return modals.isOpen() || !!S.query.trim() || !!(s.furnitureId || s.cellId || s.itemId)
      || (S.mode === 'edit' && !!editorBack?.can?.());
  }

  function syncHistory() {
    const h = win.history;
    if (!h || !S) return;
    try {
      if (canGoUp()) {
        // While a back of ours is on its way (one dialog closing right before the next opens) it still lands on the
        // entry below ours, whatever is pushed meanwhile: our entry goes on again once it has landed.
        if (hist.guard || hist.skip > 0) return;
        h.pushState({ shimai: true }, '');
        hist.guard = true;
        hist.length = h.length;
      } else if (hist.guard && h.length === hist.length && h.state?.shimai) {
        hist.guard = false;
        hist.skip += 1;
        h.back();
      }
    } catch {
      // A sandbox may refuse history entries; device back then leaves the page, as it would anyway.
    }
  }

  win.addEventListener('popstate', (e) => {
    if (e.state?.shimai) { // forward again onto our entry
      hist.guard = true;
      return;
    }
    if (hist.skip > 0) {
      hist.skip -= 1;
      syncHistory();
      return;
    }
    if (!hist.guard) return;
    hist.guard = false;
    if (modals.isOpen()) modals.dismissTop();
    else navigateBack();
    syncHistory();
  });

  function revealFromSearch(itemId) {
    search.blur();
    nav.searchView = 'browse';
    nav.selAtResults = '';
    actions.revealItem(itemId);
    render(S);
  }

  async function switchRoom() {
    const rooms = model.sortRooms(S.rooms);
    const value = await choose({
      title: '部屋を切り替える',
      options: rooms.map((r) => ({ value: r.id, label: r.id === S.roomId ? `${roomName(r)}（表示中）` : roomName(r) })),
    });
    if (value && value !== S.roomId) actions.switchRoom(value);
  }

  async function deleteItemFlow(itemId) {
    const item = findItem(itemId);
    if (!item) return;
    const ok = await confirm({
      title: `「${itemName(item)}」を削除しますか？`,
      body: item.photo ? '写真も一緒に削除され、元に戻せません。' : '削除すると元に戻せません。',
      confirmLabel: '削除する',
      danger: true,
    });
    if (ok) await run(() => actions.deleteItem(itemId), '削除しました');
  }

  // 使用中にする / しまった write at once. One write at a time: a second tap while it runs does nothing.
  let marking = false;
  async function markItem(itemId, status) {
    const item = findItem(itemId);
    if (!item || marking || model.itemStatus(item) === status) return;
    if (!S.canWrite) {
      toast(T.readOnlyAction, { kind: 'error' });
      return;
    }
    marking = true;
    screens.item?.setBusy(true);
    try {
      await run(() => actions.setItemStatus(itemId, { status }), status ? '使用中にしました' : 'しまってある状態に戻しました');
    } finally {
      marking = false;
      screens.item?.setBusy(false);
    }
  }

  // The first room, from the empty screen; a double tap still makes one.
  let addingRoom = false;
  async function addRoom(button) {
    if (addingRoom) return;
    addingRoom = true;
    button.disabled = true;
    try {
      await run(async () => { await actions.addRoom(); actions.setMode('edit'); }, '部屋を作りました');
    } finally {
      addingRoom = false;
      button.disabled = false;
    }
  }

  function showIn3D(itemId) {
    actions.revealItem(itemId);
    if (sheet.enabled) sheet.snapTo('peek');
  }

  view.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t || !view.contains(t) || t.disabled) return;
    const { id, f, c } = t.dataset;
    const sel = S?.selection ?? {};
    switch (t.dataset.act) {
      case 'back': navigateBack(); break;
      case 'room': actions.selectFurniture(null); break;
      case 'furniture':
        if (screens.overview?.root.contains(t)) nav.overviewExit = null; // the card is the way back
        actions.selectFurniture(id);
        break;
      case 'cell': actions.selectCell(f, c); break;
      case 'item':
        noteOverviewExit(t, id);
        actions.selectItem(id);
        break;
      case 'result': revealFromSearch(id); break;
      case 'add-item': openItemForm({ furnitureId: sel.furnitureId, cellId: sel.cellId }); break;
      case 'edit-item': openItemForm({ itemId: sel.itemId }); break;
      case 'move-item': openMoveDialog(sel.itemId); break;
      case 'delete-item': deleteItemFlow(sel.itemId); break;
      // A double tap marks once: its second tap lands on the button that took the place of the one pressed.
      case 'mark-in-use': if (e.detail < 2 && !screens.item?.tapTooSoon(e)) markItem(sel.itemId, 'inUse'); break;
      case 'mark-stored': if (e.detail < 2 && !screens.item?.tapTooSoon(e)) markItem(sel.itemId, null); break;
      case 'mark-lent': case 'edit-lent': if (!screens.item?.tapTooSoon(e)) openLendDialog(sel.itemId); break;
      case 'show-3d': showIn3D(sel.itemId); break;
      case 'view-photo': openPhotoViewer(sel.itemId); break;
      case 'switch-room': switchRoom(); break;
      case 'add-room': if (e.detail < 2) addRoom(t); break; // a double tap makes one room
      case 'to-edit': actions.setMode('edit'); break;
      case 'reload': win.location.reload(); break;
      default: break;
    }
  });

  // A thing opened from one of the overview's lists: that entry is the way back to the overview (see updateNav).
  function noteOverviewExit(node, id) {
    const list = screens.overview?.root.contains(node) ? screens.overview.listOf(node) : null;
    const item = list ? findItem(id) : null;
    nav.overviewExit = item ? { list, id, fid: item.furnitureId ?? null, cid: item.cellId ?? null } : null;
  }

  // View mode: "/" focuses the search, Escape goes back one step.
  win.addEventListener('keydown', (e) => {
    if (!S || modals.isOpen() || e.defaultPrevented || isComposing(e)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const typing = isTypingTarget(e.target);
    if (e.key === '/' && !typing) {
      e.preventDefault();
      search.focus();
    } else if (e.key === 'Escape' && !typing && S.mode === 'view' && navigateBack()) {
      e.preventDefault();
    }
  });

  // ------------------------------------------------------------------------------ dialogs

  // → true (confirmLabel) or false (cancel, Escape, the device back, a click beside it). cancelLabel: null leaves
  // only the one button: a notice to acknowledge. The cancel button takes the first focus for a danger, or with
  // focusCancel (Enter then cancels); else the confirm button does.
  function confirm({ title, body: text, confirmLabel = 'OK', cancelLabel = 'やめる', danger = false, focusCancel = false } = {}) {
    return new Promise((resolve) => {
      const titleId = uid('dlg-title');
      const textId = uid('dlg-text');
      const cancel = cancelLabel == null ? null : el('button', { type: 'button', class: 'btn btn-secondary' }, cancelLabel);
      const ok = el('button', { type: 'button', class: `btn ${danger ? 'btn-danger' : 'btn-primary'}` }, confirmLabel);
      const dialog = el('div', { class: 'dialog-card' },
        el('h2', { class: 'dialog-title', id: titleId, text: title ?? '' }),
        text ? el('p', { class: 'dialog-text', id: textId }, text) : null, // a string, or nodes
        el('div', { class: 'dialog-actions' }, cancel, ok));
      let entry = null;
      const finish = (value) => {
        if (!entry || entry.closed) return;
        modals.close(entry);
        resolve(value);
      };
      entry = modals.open({
        dialog, role: 'alertdialog', labelledBy: titleId, describedBy: text ? textId : null,
        onDismiss: () => finish(false), initialFocus: (danger || focusCancel) && cancel ? cancel : ok,
      });
      cancel?.addEventListener('click', () => finish(false));
      ok.addEventListener('click', () => finish(true));
    });
  }

  function choose({ title, body: text, options = [] } = {}) {
    return new Promise((resolve) => {
      const titleId = uid('dlg-title');
      const textId = uid('dlg-text');
      const list = el('div', { class: 'choice-list' }, options.map((o, i) =>
        el('button', { type: 'button', class: `btn choice${o.danger ? ' choice-danger' : ''}`, 'data-i': String(i) }, o.label ?? String(o.value))));
      const cancel = el('button', { type: 'button', class: 'btn btn-secondary choice-cancel' }, 'やめる');
      const dialog = el('div', { class: 'dialog-card dialog-choose' },
        el('h2', { class: 'dialog-title', id: titleId, text: title ?? '' }),
        text ? el('p', { class: 'dialog-text', id: textId, text }) : null,
        list, el('div', { class: 'dialog-actions' }, cancel));
      let entry = null;
      const finish = (value) => {
        if (!entry || entry.closed) return;
        modals.close(entry);
        resolve(value);
      };
      entry = modals.open({ dialog, labelledBy: titleId, describedBy: text ? textId : null, onDismiss: () => finish(null) });
      list.addEventListener('click', (e) => {
        const b = e.target.closest('[data-i]');
        if (b) finish(options[Number(b.dataset.i)]?.value ?? null);
      });
      cancel.addEventListener('click', () => finish(null));
    });
  }

  function openPhotoViewer(itemId) {
    const item = findItem(itemId);
    const url = item?.photo ? actions.photoUrl(item.photo) : '';
    if (!url) return;
    const titleId = uid('viewer-title');
    const close = el('button', { type: 'button', class: 'icon-btn viewer-close', 'aria-label': '閉じる', html: icon('close', 22) });
    const dialog = el('div', { class: 'viewer' },
      el('h2', { class: 'visually-hidden', id: titleId, text: `${itemName(item)}の写真` }),
      el('img', { class: 'viewer-img', src: url, alt: `${itemName(item)}の写真` }), close);
    let entry = null;
    const done = () => modals.close(entry);
    entry = modals.open({ dialog, variant: 'viewer', labelledBy: titleId, onDismiss: done, initialFocus: close });
    close.addEventListener('click', done);
    dialog.addEventListener('click', (e) => { if (e.target === dialog) done(); });
  }

  // A large panel over the page (the editor's furniture catalog, SPEC §13.6): full screen on phones, a big centred
  // dialog on desktop. It is on the modal stack like every dialog: focus stays inside, the page behind is inert, and
  // Escape, the device back and 閉じる close it, focus going back to where it was. `body` (a node or a list of nodes)
  // fills the scrolling body under a header that stays put; `toolbar` (optional) sits in that header under the title,
  // e.g. a search field (one that uses Escape itself calls preventDefault). On desktop the first element marked
  // [data-autofocus] gets the focus; on phones the panel itself does, so no keyboard opens over the content.
  // onClose(reason) runs once: 'dismiss' (Escape, back, 閉じる, a click beside it) or 'close' (close() was called).
  // → { el, head, body (the scrolling element), close({ restoreFocus = true }), setTitle(text), closed }
  function openPanel({ title = '', body: content = null, toolbar = null, onClose } = {}) {
    toasts.dismissLong(); // the user has moved on; on a phone its search field and chips would lie under a long toast
    const titleId = uid('panel-title');
    const titleEl = el('h2', { class: 'big-panel-title', id: titleId, text: title });
    const closeBtn = el('button', { type: 'button', class: 'icon-btn big-panel-close', 'aria-label': '閉じる', title: '閉じる', html: icon('close', 22) });
    const tools = el('div', { class: 'big-panel-tools', hidden: !toolbar }, toolbar);
    const header = el('header', { class: 'big-panel-head' }, el('div', { class: 'big-panel-bar' }, titleEl, closeBtn), tools);
    const scroller = el('div', { class: 'big-panel-body' }, content);
    const dialog = el('section', { class: 'big-panel' }, header, scroller);
    let entry = null;
    const finish = (reason, restoreFocus = true) => {
      if (!entry || entry.closed) return;
      modals.close(entry, { restoreFocus });
      try {
        onClose?.(reason);
      } catch (err) {
        console.error('[ui] panel onClose failed', err);
      }
    };
    const auto = S?.layout === 'desktop' ? dialog.querySelector('[data-autofocus]') : null;
    entry = modals.open({ dialog, variant: 'panel', labelledBy: titleId, onDismiss: () => finish('dismiss'), initialFocus: auto || dialog });
    closeBtn.addEventListener('click', () => finish('dismiss'));
    return {
      el: dialog,
      head: header,
      body: scroller,
      close: ({ restoreFocus = true } = {}) => finish('close', restoreFocus),
      setTitle: (text) => setText(titleEl, text),
      get closed() { return entry.closed; },
    };
  }

  // ------------------------------------------------------------- データ: 物の一覧, backup, restore

  const DATA = {
    title: 'データ',
    text: 'すべての部屋の物を、ファイルにして手元に残せます。',
    note: 'この画面ではファイルを保存できません。',
    preparing: '準備しています…',
    collecting: (done, total) => `写真を集めています…（${done}/${total}）`,
    reading: '読み込んでいます…',
    csvSaved: '物の一覧を保存しました',
    backupSaved: 'バックアップを保存しました',
    missing: (n) => `写真${n}枚は読み込めなかったため、バックアップに入っていません。`,
    confirmTitle: 'バックアップから戻しますか？',
    progressTitle: 'バックアップから戻しています',
    restored: 'バックアップから戻しました',
    same: 'バックアップと同じ内容のため、変更はありませんでした。',
    photosLost: (n) => `写真${n}枚は戻せませんでした。`,
    stoppedTitle: '途中で止まりました',
  };
  // key → [icon, label, caption]
  const DATA_BUTTONS = {
    csv: ['table', '物の一覧を書き出す', 'Excelで開ける表（CSV）で保存します'],
    backup: ['download', 'バックアップを保存', '部屋・家具・物・写真を1つのZIPファイルにまとめます'],
    restore: ['restore', 'バックアップから戻す', '保存したZIPファイルを選んで、その時点の内容に戻します'],
  };

  // The overview with the データ section as its last part. It is one section for every room's overview, as what it
  // saves and restores is always every room.
  let dataSection = null;
  function overviewWithData() {
    const screen = overviewScreen();
    dataSection ??= createDataSection();
    screen.root.append(dataSection.root);
    return {
      ...screen,
      update(state, spec) {
        screen.update(state, spec);
        dataSection.update(state);
      },
    };
  }

  // What the data buttons do, one job at a time for the whole page. The データ section's buttons and the empty screen's
  // バックアップから戻す are one set: a restore begun on the empty screen goes on, its progress dialog open and every
  // data button unavailable, when the first room it brings back turns that screen into the overview.
  let dataJobs = null;
  const jobs = () => (dataJobs ??= createDataJobs());

  function createDataJobs() {
    const C = DATA;
    const buttons = new Set();
    let busy = null;
    let busyText = C.preparing;

    // While one runs every data button is unavailable (aria-disabled, so the focus stays where it is) and the running
    // one says what it is doing next to a spinner.
    const paint = (b) => {
      const running = b.key === busy;
      setAttr(b.node, 'aria-disabled', busy ? 'true' : null);
      b.node.classList.toggle('is-busy', running);
      setText(b.labelEl, running ? busyText : b.label);
      const shows = running ? 'spinner' : b.iconName;
      if (b.ic.dataset.shows !== shows) {
        b.ic.dataset.shows = shows;
        b.ic.replaceChildren(running ? el('span', { class: 'spinner' }) : iconEl(b.iconName, 22));
      }
    };
    function setBusy(key, text = C.preparing) {
      busy = key;
      busyText = text;
      for (const b of buttons) paint(b);
    }

    // A data button (its key says which job); one made while a job runs shows it at once.
    function dataButton(key) {
      const [iconName, label, caption] = DATA_BUTTONS[key];
      const labelId = uid('data-label');
      const capId = uid('data-cap');
      const ic = el('span', { class: 'data-btn-ic', 'aria-hidden': 'true', 'data-shows': iconName }, iconEl(iconName, 22));
      const labelEl = el('span', { class: 'data-btn-label', id: labelId, text: label });
      const node = el('button', {
        type: 'button', class: 'btn btn-secondary btn-block data-btn', 'data-data': key,
        'aria-labelledby': labelId, 'aria-describedby': capId,
      }, ic, el('span', { class: 'data-btn-text' }, labelEl, el('span', { class: 'data-btn-cap', id: capId, text: caption })));
      const b = { key, iconName, label, node, ic, labelEl };
      buttons.add(b);
      paint(b);
      return b;
    }

    const failed = (err) => {
      if (!err?.code) console.error('[ui]', err);
      toast(errorText(err), { kind: 'error' });
    };
    // A save pressed before the page knew whether it can save files waited for that; when it cannot, the note that
    // takes the save buttons' place (and the focus) says so, and no error toast repeats it.
    const saveFailed = (err, unknown) => {
      if (unknown && S.canDownload === false) return;
      failed(err);
    };

    async function exportCsv() {
      const unknown = S.canDownload == null;
      setBusy('csv');
      try {
        if ((await actions.exportItemsCsv()) === 'saved') toast(C.csvSaved, { kind: 'success' });
      } catch (err) {
        saveFailed(err, unknown);
      } finally {
        setBusy(null);
      }
    }

    async function saveBackup() {
      const unknown = S.canDownload == null;
      setBusy('backup');
      try {
        const res = await actions.saveBackup({
          onProgress: ({ done, total }) => {
            if (busy === 'backup') setBusy('backup', total && done < total ? C.collecting(done, total) : C.preparing);
          },
        });
        if (res?.status === 'saved') {
          toast(C.backupSaved, { kind: 'success' });
          if (res.missingPhotos > 0) toast(C.missing(res.missingPhotos), { kind: 'info' });
        }
      } catch (err) {
        saveFailed(err, unknown);
      } finally {
        setBusy(null);
      }
    }

    // 2026年11月1日 9:30 (local time).
    const when = (ms) => {
      const d = new Date(ms);
      return `${formatDate(ms)} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    };
    // Each count kept on one line (物 27 never split); マイ家具 and 写真 only when there are some.
    const confirmBody = ({ createdAt, counts: c }) => {
      const counts = [['部屋', c.rooms], ['家具', c.furniture], ['物', c.items], ['マイ家具', c.templates], ['写真', c.photos]]
        .filter(([label, n]) => n > 0 || !['マイ家具', '写真'].includes(label))
        .flatMap(([label, n], i) => [i ? '・' : '', el('span', { class: 'nobr', text: `${label}${n}` })]);
      return [`${when(createdAt)}のバックアップです。`, ...counts, 'を、この時点の内容に戻します。そのあとに追加したものは消えずに残ります。'];
    };

    // The restore's progress: a dialog that cannot be dismissed while it runs (Escape, the device back and a click
    // beside it do nothing), "{done}/{total}件" and a bar.
    function openProgress(total) {
      const titleId = uid('dlg-title');
      const countId = uid('dlg-text');
      const fill = el('span', { class: 'progress-fill' });
      const bar = el('div', {
        class: 'progress-bar', role: 'progressbar', 'aria-labelledby': titleId, 'aria-valuemin': '0', 'aria-valuemax': '1', 'aria-valuenow': '0',
      }, fill);
      const count = el('p', { class: 'dialog-text progress-count mono', id: countId });
      const dialog = el('div', { class: 'dialog-card dialog-progress' },
        el('h2', { class: 'dialog-title', id: titleId, text: C.progressTitle }), bar, count);
      const set = (done, all) => {
        setText(count, `${done}/${all}件`);
        setAttr(bar, 'aria-valuemax', String(Math.max(all, 1)));
        setAttr(bar, 'aria-valuenow', String(done));
        setAttr(bar, 'aria-valuetext', `${done}/${all}件`);
        fill.style.width = pct(all ? done / all : 1);
      };
      set(0, total); // until the run has looked at what is already the same
      const entry = modals.open({ dialog, labelledBy: titleId, describedBy: countId, onDismiss: () => {}, initialFocus: dialog });
      return { set, close: () => modals.close(entry) };
    }

    // It belongs to no screen: the screen it began on may give way to another while it runs.
    async function restoreFrom(file) {
      setBusy('restore', C.reading);
      let summary;
      try {
        summary = await actions.readBackup(file);
      } catch (err) {
        setBusy(null);
        failed(err);
        return;
      }
      setBusy(null);
      // It opens on やめる: Enter there puts nothing back.
      if (!(await confirm({ title: C.confirmTitle, body: confirmBody(summary), confirmLabel: '戻す', cancelLabel: 'やめる', focusCancel: true }))) return;
      setBusy('restore');
      const { counts: c } = summary;
      const progress = openProgress(c.rooms + c.furniture + c.templates + c.items); // every record it holds
      try {
        const res = await actions.restoreBackup(summary, { onProgress: ({ done, total }) => progress.set(done, total) });
        setBusy(null);
        progress.close();
        if (res.written > 0) toast(C.restored, { kind: 'success' });
        else toast(C.same, { kind: 'info' });
        // Things that came back without their photo (not in the file, refused, or photos cannot be added here).
        if (res.photosNotRestored > 0) toast(C.photosLost(res.photosNotRestored), { kind: 'info' });
      } catch (err) {
        setBusy(null);
        progress.close();
        // Stopped part way: what got done stays, and the same file again finishes the rest.
        if (Number.isFinite(err?.done) && Number.isFinite(err?.total)) {
          await confirm({ title: C.stoppedTitle, body: errorText(err), confirmLabel: 'OK', cancelLabel: null });
        } else {
          failed(err);
        }
      }
    }

    // The hidden file input next to a バックアップから戻す; choosing a file starts the restore.
    function fileInput() {
      const input = el('input', {
        type: 'file', accept: '.zip,application/zip,application/x-zip-compressed', class: 'visually-hidden data-file',
        tabindex: '-1', 'aria-hidden': 'true',
      });
      input.addEventListener('change', () => {
        const file = input.files?.[0];
        input.value = '';
        if (file && !busy) restoreFrom(file);
      });
      return input;
    }

    // A press on a data button; バックアップから戻す opens the file chooser of its own input.
    function press(key, input) {
      if (busy) return;
      if (key === 'csv') exportCsv();
      else if (key === 'backup') saveBackup();
      else if (key === 'restore' && input) {
        input.value = ''; // the same file again still counts as a choice
        input.click();
      }
    }

    return { dataButton, fileInput, press };
  }

  function createDataSection() {
    const C = DATA;
    const buttons = ['csv', 'backup', 'restore'].map((key) => jobs().dataButton(key));
    const byKey = Object.fromEntries(buttons.map((b) => [b.key, b]));
    const note = el('p', { class: 'field-note data-note', tabindex: '-1', hidden: true }, iconEl('info', 16), el('span', { text: C.note }));
    const input = jobs().fileInput();
    const titleId = uid('data-title');
    const root = el('section', { class: 'sec data-sec', 'aria-labelledby': titleId },
      el('h3', { class: 'sec-title', id: titleId, text: C.title }),
      el('p', { class: 'data-text', text: C.text }),
      note, // where the two save buttons would be
      el('div', { class: 'data-actions' }, buttons.map((b) => b.node)), input);

    root.addEventListener('click', (e) => {
      const b = e.target.closest('.data-btn');
      if (b) jobs().press(b.dataset.data, input);
    });

    return {
      root,
      update(state) {
        // The save buttons go when downloads do (also part way, on a save the runtime refuses for good); the one that
        // had the focus hands it to the note that says why. While the runtime has not answered yet (null) they stay:
        // a press then waits for the answer.
        const noDownloads = state.canDownload === false;
        const lost = noDownloads && (doc.activeElement === byKey.csv.node || doc.activeElement === byKey.backup.node);
        show(byKey.csv.node, !noDownloads);
        show(byKey.backup.node, !noDownloads);
        show(note, noDownloads);
        show(byKey.restore.node, !!state.canWrite);
        if (lost) note.focus({ preventScroll: true });
      },
    };
  }

  // Furniture + storage-cell selects; every room's furniture, the current room first.
  function placePicker(state, { furnitureId, cellId, allowNone = false, orphan = false }) {
    const fId = uid('place-f');
    const cId = uid('place-c');
    const fSel = el('select', { class: 'select', id: fId });
    const cSel = el('select', { class: 'select', id: cId });
    const rooms = model.sortRooms(state.rooms).sort((a, b) => (b.id === state.roomId) - (a.id === state.roomId));
    const byId = furnitureById();
    const byRoom = new Map();
    for (const f of state.furniture) {
      if (!byRoom.has(f.roomId)) byRoom.set(f.roomId, []);
      byRoom.get(f.roomId).push(f);
    }
    // What rests on a piece comes right after it: "小物ケース（タンスの上）".
    for (const [roomId, list] of byRoom) byRoom.set(roomId, model.orderBySupport(list, byId));
    const used = rooms.filter((r) => byRoom.get(r.id)?.length);
    for (const r of used) {
      const parent = used.length > 1 ? fSel.appendChild(el('optgroup', { label: roomName(r) })) : fSel;
      for (const f of byRoom.get(r.id)) parent.append(el('option', { value: f.id }, model.furnitureTitle(f, byId)));
    }
    if (allowNone) fSel.append(el('option', { value: '' }, '場所が未設定（あとで決める）'));
    const exists = (id) => !!id && state.furniture.some((f) => f.id === id && byRoom.has(f.roomId) && used.some((r) => r.id === f.roomId));
    if (exists(furnitureId)) fSel.value = furnitureId;
    else if (allowNone && orphan) fSel.value = '';
    else {
      const here = byRoom.get(state.roomId)?.[0]?.id;
      fSel.value = exists(here) ? here : fSel.options[0]?.value ?? '';
    }

    function fillCells(preferred) {
      const f = state.furniture.find((x) => x.id === fSel.value);
      const cells = f ? model.storageCells(f) : [];
      cSel.replaceChildren();
      if (!f) {
        cSel.append(el('option', { value: '' }, '—'));
        cSel.disabled = true;
        return;
      }
      cSel.disabled = false;
      if (preferred && f.id === furnitureId && !cells.some((c) => c.id === preferred)) {
        cSel.append(el('option', { value: preferred }, T.unplaced)); // keeps an orphan's place as it is
      }
      for (const c of cells) cSel.append(el('option', { value: c.id }, `${c.label}（${model.CELL_KINDS[c.kind]?.label ?? ''}）`));
      cSel.value = preferred && Array.from(cSel.options).some((o) => o.value === preferred) ? preferred : cSel.options[0]?.value ?? '';
    }
    fillCells(fSel.value === furnitureId ? cellId : null);
    fSel.addEventListener('change', () => fillCells(fSel.value === furnitureId ? cellId : null));

    const root = el('div', { class: 'place' },
      el('div', { class: 'place-field' }, el('label', { class: 'field-label', for: fId, text: '家具' }), el('span', { class: 'select-wrap' }, fSel)),
      el('div', { class: 'place-field' }, el('label', { class: 'field-label', for: cId, text: '引き出し・棚' }), el('span', { class: 'select-wrap' }, cSel)));
    return {
      root,
      get value() { return { furnitureId: fSel.value || null, cellId: fSel.value ? cSel.value || null : null }; },
      setDisabled(on) {
        fSel.disabled = on;
        cSel.disabled = on || !fSel.value;
      },
      focus: () => fSel.focus(),
    };
  }

  // The register/edit form: photo (camera or library), name, memo and where it is kept. A new thing can be followed
  // by more (登録して次へ, design §6.7): the form stays open, empty, in the same place, and the name field keeps the
  // focus throughout, so a phone's keyboard stays up from one thing to the next.
  function openItemForm({ itemId = null, furnitureId = null, cellId = null } = {}) {
    if (!S?.ready) return null;
    if (!S.canWrite) {
      toast(T.readOnlyAction, { kind: 'error' });
      return null;
    }
    const item = itemId ? findItem(itemId) : null;
    if (itemId && !item) {
      toast(T.itemMissing, { kind: 'error' });
      return null;
    }
    const editing = !!item;
    const canUpload = !!S.canUpload;
    const { LIMITS } = model;
    const ids = { title: uid('if-title'), name: uid('if-name'), note: uid('if-note'), nameMsg: uid('if-name-msg'), noteMsg: uid('if-note-msg'), photo: uid('if-photo') };
    let file = null;
    let objectUrl = '';
    let removePhoto = false;
    let saving = false;
    let tried = false;
    let entry = null;
    // An IME conversion still open in the name field (composing): a press of 登録して次へ / 登録する waits for its
    // commit (waiting, COMPOSE_WAIT_MS at most) before the name is read, and the field is never emptied for the next
    // thing while one is open (leftover: the text a reset left there for that reason).
    let composing = false;
    let waiting = false;
    let leftover = null;
    // 続けて登録: how many things were saved in this form (and how many of them a toast has told of), and the last one,
    // whose place the panel shows when the form closes.
    const run = { saved: 0, told: 0, lastId: null, lastPlace: null };
    const existingUrl = item?.photo ? actions.photoUrl(item.photo) : '';

    // Photo
    const previewImg = el('img', { class: 'pf-img', alt: '' });
    const previewEmpty = el('div', { class: 'pf-empty' }, iconEl(canUpload ? 'camera' : 'image', 28));
    const preview = el('div', { class: 'pf-preview', 'data-state': 'empty' }, previewEmpty, previewImg);
    const camInput = el('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
    const libInput = el('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
    const camBtn = button('btn-secondary pf-camera', 'camera', '写真を撮る');
    const libBtn = button('btn-secondary', 'image', '写真を選ぶ');
    const rmBtn = button('btn-quiet btn-danger-text', 'trash', '写真を外す');
    const photoHint = el('p', { class: 'field-note pf-hint', text: '写真があると、見つけやすくなります' });
    const photoMsg = el('p', { class: 'field-msg is-error', hidden: true });
    const side = canUpload
      ? el('div', { class: 'pf-side' }, el('div', { class: 'pf-actions' }, camBtn, libBtn, rmBtn), photoHint)
      : el('div', { class: 'pf-side' }, el('p', { class: 'field-note' }, iconEl('lock', 16), el('span', { text: T.photoOnlyEditors })));
    const photoField = el('div', { class: 'field pf', role: 'group', 'aria-labelledby': ids.photo },
      el('span', { class: 'field-label', id: ids.photo, text: '写真' }),
      el('div', { class: 'pf-body' }, preview, side), photoMsg, camInput, libInput);

    // Name and memo
    const nameInput = el('input', {
      class: 'input', id: ids.name, type: 'text', autocomplete: 'off', enterkeyhint: 'done',
      'aria-required': 'true', 'aria-describedby': ids.nameMsg,
    });
    nameInput.value = item?.name ?? '';
    const nameErr = el('span', { class: 'field-msg', id: ids.nameMsg });
    const nameCount = el('span', { class: 'field-count', 'aria-hidden': 'true' });
    const noteInput = el('textarea', { class: 'input textarea', id: ids.note, rows: '3', 'aria-describedby': ids.noteMsg });
    noteInput.value = item?.note ?? '';
    const noteErr = el('span', { class: 'field-msg', id: ids.noteMsg });
    const noteCount = el('span', { class: 'field-count', 'aria-hidden': 'true' });

    const sel = S.selection;
    const startF = editing ? item.furnitureId ?? null : furnitureId ?? sel.furnitureId ?? null;
    const startC = editing ? item.cellId ?? null : cellId ?? sel.cellId ?? null;
    const picker = placePicker(S, { furnitureId: startF, cellId: startC, allowNone: true, orphan: editing && !startF });

    const formMsg = el('p', { class: 'form-msg', role: 'alert', hidden: true });
    const status = el('span', { class: 'form-status', hidden: true, 'aria-live': 'polite' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), el('span'));
    const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'キャンセル');
    const nextBtn = editing ? null : el('button', { type: 'button', class: 'btn btn-secondary' }, '登録して次へ');
    const submitBtn = el('button', { type: 'submit', class: 'btn btn-primary' }, editing ? '保存する' : '登録する');
    const closeBtn = el('button', { type: 'button', class: 'icon-btn', 'aria-label': '閉じる', html: icon('close', 22) });

    // Once a thing was saved with 登録して次へ: the count on a strip of tape beside the title, and a polite line under
    // it. The line is in the page from the start (empty), so that its first message is announced too.
    const titleEl = el('h2', { class: 'form-title', id: ids.title, text: editing ? '物を編集' : '物を登録' });
    const runChip = el('span', { class: 'form-run-chip', hidden: true });
    const runLine = el('p', { class: 'form-run-text', 'aria-live': 'polite' });
    const formBody = el('div', { class: 'form-body' },
      photoField,
      el('div', { class: 'form-fields' },
        el('div', { class: 'field' },
          el('label', { class: 'field-label', for: ids.name }, '名前', el('span', { class: 'req', text: '必須' })),
          nameInput, el('div', { class: 'field-foot' }, nameErr, nameCount)),
        el('div', { class: 'field' },
          el('label', { class: 'field-label', for: ids.note, text: 'メモ（任意）' }),
          noteInput, el('div', { class: 'field-foot' }, noteErr, noteCount)),
        el('fieldset', { class: 'field field-place' }, el('legend', { class: 'field-label', text: 'しまう場所' }), picker.root)),
      formMsg);

    const form = el('form', { class: 'form', novalidate: true },
      el('header', { class: 'form-head' },
        editing ? titleEl : el('div', { class: 'form-titles' }, titleEl, runChip, runLine), closeBtn),
      formBody,
      el('footer', { class: 'form-foot' }, status,
        el('div', { class: nextBtn ? 'form-buttons has-next' : 'form-buttons' }, cancelBtn, nextBtn, submitBtn)));

    function setPreview(url, state) {
      preview.dataset.state = url ? 'loading' : 'empty';
      if (url) {
        previewImg.alt = state === 'new' ? '選んだ写真のプレビュー' : `${item?.name ?? ''}の写真`;
        previewImg.src = url;
      } else {
        previewImg.removeAttribute('src');
      }
      show(rmBtn, !!url);
      show(photoHint, !url);
      show(preview, canUpload || !!url);
    }
    previewImg.addEventListener('load', () => { preview.dataset.state = 'image'; });
    previewImg.addEventListener('error', () => {
      if (!previewImg.getAttribute('src')) return;
      if (file) {
        showPhotoMsg(T.photoUnreadable);
        dropFile();
      } else {
        preview.dataset.state = 'empty';
      }
    });

    function showPhotoMsg(text) {
      setText(photoMsg, text || '');
      show(photoMsg, !!text);
    }

    function dropFile() {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = '';
      file = null;
      setPreview(removePhoto ? '' : existingUrl, 'existing');
    }

    function takeFile(picked) {
      if (!picked) return;
      const type = String(picked.type || '').toLowerCase();
      const ext = /\.(jpe?g|png|gif|webp|heic|heif)$/i.test(picked.name || '');
      if (type ? !type.startsWith('image/') : !ext) {
        showPhotoMsg(T.photoType);
        return;
      }
      if (picked.size > MAX_PHOTO_BYTES) {
        showPhotoMsg(T.photoTooLarge);
        return;
      }
      showPhotoMsg('');
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      file = picked;
      removePhoto = false;
      objectUrl = URL.createObjectURL(picked);
      setPreview(objectUrl, 'new');
    }

    for (const input of [camInput, libInput]) {
      input.addEventListener('change', () => {
        takeFile(input.files?.[0]);
        input.value = '';
      });
    }
    camBtn.addEventListener('click', () => camInput.click());
    libBtn.addEventListener('click', () => libInput.click());
    rmBtn.addEventListener('click', () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = '';
      file = null;
      removePhoto = !!item?.photo;
      showPhotoMsg('');
      setPreview('', 'existing');
      libBtn.focus();
    });
    if (canUpload) {
      preview.classList.add('is-pickable');
      preview.addEventListener('click', () => { if (!saving) libInput.click(); });
      preview.addEventListener('dragover', (e) => {
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        preview.classList.add('is-drop');
      });
      preview.addEventListener('dragleave', () => preview.classList.remove('is-drop'));
      preview.addEventListener('drop', (e) => {
        e.preventDefault();
        preview.classList.remove('is-drop');
        if (!saving) takeFile(e.dataTransfer?.files?.[0]);
      });
    }
    setPreview(existingUrl, 'existing');

    // Validation (messages match model.validateItem)
    function validate() {
      const name = nameInput.value.trim();
      const note = noteInput.value.trim();
      const nameLength = model.textLength(name); // characters as people count them (an emoji is one)
      const noteLength = model.textLength(note);
      const nameError = !name ? '名前を入力してください'
        : nameLength > LIMITS.itemNameMax ? `名前は${LIMITS.itemNameMax}文字以内にしてください` : '';
      const noteError = noteLength > LIMITS.noteMax ? `メモは${LIMITS.noteMax}文字以内にしてください` : '';
      const showErrors = tried;
      fieldMsg(nameInput, nameErr, showErrors ? nameError : '');
      fieldMsg(noteInput, noteErr, showErrors ? noteError : '');
      setText(nameCount, `${nameLength}/${LIMITS.itemNameMax}`);
      setText(noteCount, `${noteLength}/${LIMITS.noteMax}`);
      nameCount.classList.toggle('is-over', nameLength > LIMITS.itemNameMax);
      noteCount.classList.toggle('is-over', noteLength > LIMITS.noteMax);
      return { ok: !nameError && !noteError, first: nameError ? nameInput : noteError ? noteInput : null };
    }
    function fieldMsg(input, node, text) {
      setText(node, text);
      node.classList.toggle('is-error', !!text);
      setAttr(input, 'aria-invalid', text ? 'true' : null);
    }
    const grow = () => {
      noteInput.style.height = 'auto';
      noteInput.style.height = `${Math.min(noteInput.scrollHeight + 2, 220)}px`;
    };
    nameInput.addEventListener('input', (e) => {
      if (!e.isComposing) composing = false; // (in case an end went unseen)
      validate();
    });
    nameInput.addEventListener('compositionstart', () => { composing = true; });
    nameInput.addEventListener('compositionend', () => {
      composing = false;
      if (leftover !== null) setTimeout(clearLeftover, 0); // after the input event some browsers send next
    });
    nameInput.addEventListener('blur', () => { composing = false; }); // leaving the field ends a conversion
    noteInput.addEventListener('input', () => {
      validate();
      grow();
    });
    validate();

    // Untouched means as opened: the stored values, or after 登録して次へ an empty form in the place chosen last.
    let baseline = { name: item?.name ?? '', note: item?.note ?? '', place: JSON.stringify(picker.value) };
    let resetAt = -Infinity; // when the form was last emptied for the next thing
    const dirty = () => nameInput.value !== baseline.name || noteInput.value !== baseline.note
      || !!file || removePhoto || JSON.stringify(picker.value) !== baseline.place;

    // Everything is disabled while saving. With 登録して次へ (`keepFocus`) the name field stays as it is, focused and
    // editable: a disabled field would lose the focus (and a phone its keyboard), and what is typed in it meanwhile is
    // the next thing's name.
    function setSaving(on, { keepFocus = false } = {}) {
      saving = on;
      form.classList.toggle('is-saving', on);
      for (const n of [noteInput, camBtn, libBtn, rmBtn, cancelBtn, nextBtn, submitBtn, closeBtn]) if (n) n.disabled = on;
      nameInput.readOnly = false;
      nameInput.disabled = on && !keepFocus;
      picker.setDisabled(on);
      setText(status.lastChild, file ? '写真をアップロード中…' : '保存しています…');
      show(status, on);
      setAttr(form, 'aria-busy', on ? 'true' : null);
    }

    // Resolves once the conversion open in the name field is committed (a task after its compositionend, as some
    // browsers send the input event after it) or the field is left, or after COMPOSE_WAIT_MS at most.
    function compositionDone() {
      return new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer);
          nameInput.removeEventListener('compositionend', ended);
          nameInput.removeEventListener('blur', ended);
          resolve();
        };
        const ended = () => setTimeout(done, 0);
        const timer = setTimeout(done, COMPOSE_WAIT_MS);
        nameInput.addEventListener('compositionend', ended);
        nameInput.addEventListener('blur', ended);
      });
    }

    // 登録する / 保存する; with `next` 登録して次へ, which keeps the form open for the next thing.
    async function submit({ next = false } = {}) {
      if (saving || waiting || entry.closed) return;
      if (composing) {
        waiting = true;
        try {
          await compositionDone();
        } finally {
          waiting = false;
        }
        if (saving || entry.closed) return;
        if (next && !dirty()) return; // it ended on the name already saved (see clearLeftover), or on nothing
      }
      if (!next && run.saved > 0 && !dirty()) { // nothing new after 登録して次へ: 登録する closes like 閉じる
        finish();
        return;
      }
      tried = true;
      const check = validate();
      show(formMsg, false);
      if (!check.ok) {
        check.first?.focus();
        check.first?.scrollIntoView?.({ block: 'nearest' });
        return;
      }
      const place = picker.value;
      const typed = nameInput.value;
      const name = typed.trim();
      // 登録して次へ empties the name field at once (no conversion open in it): the next name can be typed while this
      // one is saved. With a conversion still open, emptying it would break the conversion: see reset().
      const ahead = next && !composing;
      if (ahead) {
        nameInput.value = '';
        tried = false;
        validate();
      }
      setSaving(true, { keepFocus: next });
      try {
        const id = await actions.saveItem({
          id: item?.id, name: typed, note: noteInput.value, furnitureId: place.furnitureId, cellId: place.cellId,
          photoFile: file, removePhoto: removePhoto && !file,
        });
        if (!editing) Object.assign(run, { saved: run.saved + 1, lastId: id, lastPlace: place });
        if (next && !entry.closed) {
          setSaving(false);
          reset({ keepName: ahead });
          showRun(name);
          if (doc.activeElement !== nameInput) nameInput.focus({ preventScroll: true });
          return;
        }
        finish();
        if (editing) toast('保存しました', { kind: 'success' });
      } catch (err) {
        setSaving(false);
        // Not saved: the thing is back in the form, unless a next name was typed meanwhile (it stays, and the message
        // says which thing was not registered; its memo, photo and place are still in the form).
        let lead = '';
        if (ahead) {
          if (!nameInput.value.trim() && !composing) nameInput.value = typed;
          else lead = `「${name}」は登録されていません。`;
          tried = true;
          validate();
        }
        if (!lead && err?.code === 'invalid' && Array.isArray(err.errors)) {
          const nameE = err.errors.find((m) => m.includes('名前'));
          const noteE = err.errors.find((m) => m.includes('メモ'));
          if (nameE) fieldMsg(nameInput, nameErr, nameE);
          if (noteE) fieldMsg(noteInput, noteErr, noteE);
        }
        setText(formMsg, lead + errorText(err));
        show(formMsg, true);
        formMsg.scrollIntoView?.({ block: 'nearest' });
      }
    }

    // 登録して次へ. The name field takes the focus at once, inside the tap, so a phone's keyboard stays up. The second
    // tap of a double tap (or press of Enter) that lands on the empty form the first one just left saves nothing and
    // complains of nothing.
    function saveAndNext() {
      if (saving || waiting || entry.closed) return;
      nameInput.focus({ preventScroll: true });
      if (!dirty() && performance.now() - resetAt < 500) return;
      submit({ next: true });
    }

    // Empties the form for the next thing: no name, memo, photo or message, scrolled to the top. The place stays as
    // chosen, and from now on an empty form there counts as untouched. `keepName`: the field was emptied when the save
    // began, and what is in it now was typed since, for the next thing. Otherwise a name whose conversion is still
    // open stays until it ends (emptied now, the IME's commit would land in the next thing's name) and counts as
    // untouched.
    function reset({ keepName = false } = {}) {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = '';
      file = null;
      removePhoto = false;
      leftover = !keepName && composing ? nameInput.value : null;
      if (leftover === null && !keepName) nameInput.value = '';
      noteInput.value = '';
      tried = false;
      validate();
      grow();
      showPhotoMsg('');
      setPreview('', 'existing');
      formBody.scrollTop = 0;
      baseline = { name: leftover ?? '', note: '', place: JSON.stringify(picker.value) };
      resetAt = performance.now();
    }

    // The conversion that kept the saved name in the field has ended: ended on that very text, the field empties for
    // the next thing; changed meanwhile, what the person typed stays.
    function clearLeftover() {
      if (leftover === null || composing) return; // another conversion is open: its end comes back here
      const left = leftover;
      leftover = null;
      if (entry.closed || saving || nameInput.value !== left) return;
      nameInput.value = '';
      baseline.name = '';
      validate();
    }

    // After a 登録して次へ: the count under the title, a line saying what was saved, 閉じる for キャンセル, and Enter in the
    // name field going on to the next thing. A long name is shortened on screen (the line has two lines, and
    // を登録しました must show); screen readers get it whole.
    function showRun(savedName) {
      setText(runChip, `続けて登録中：${run.saved + 1}個目`);
      show(runChip, true);
      const line = `「${savedName}」を登録しました`;
      const short = model.textLength(savedName) > RUN_NAME_MAX ? `「${model.textStart(savedName, RUN_NAME_MAX)}…」を登録しました` : line;
      // New nodes: announced even when a name repeats.
      runLine.replaceChildren(...(short === line ? [line]
        : [el('span', { 'aria-hidden': 'true', text: short }), el('span', { class: 'visually-hidden', text: line })]));
      setText(cancelBtn, '閉じる');
      nameInput.setAttribute('enterkeyhint', 'next');
    }

    // Closes the form (if still open) and tells, in one toast, what was registered in it and not yet told; the panel
    // then shows the last one's place.
    function finish() {
      if (!entry.closed) {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = '';
        modals.close(entry);
      }
      const fresh = run.saved - run.told;
      if (fresh < 1) return;
      run.told = run.saved;
      toast(fresh === 1 ? '登録しました' : `${fresh}個を登録しました`, { kind: 'success' });
      afterCreate(run.lastId, run.lastPlace);
    }

    async function requestClose() {
      if (saving || waiting || entry.closed) return;
      if (dirty()) {
        const discard = await confirm({
          title: '入力した内容を破棄しますか？', body: '登録していない内容は残りません。', confirmLabel: '破棄する', cancelLabel: '編集を続ける', danger: true,
        });
        if (!discard) return;
      }
      finish();
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit();
    });
    form.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || isComposing(e)) return;
      if (e.target === nameInput || (e.target === noteInput && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        if (e.repeat) return; // a held Enter saves one thing
        if (run.saved > 0) saveAndNext(); // after the first 登録して次へ, Enter goes on to the next thing
        else submit();
      }
    });
    if (nextBtn) {
      nextBtn.addEventListener('mousedown', (e) => e.preventDefault()); // the focus stays in the field being typed in
      nextBtn.addEventListener('click', saveAndNext);
      // While 登録して次へ saves (or waits for a conversion's commit), a tap in the form (the second tap of a double
      // tap, on the disabled button) would give the focus to the dialog and close a phone's keyboard. Disabled
      // controls get no mousedown, so the pointerdown is cancelled instead: the browser then leaves the focus in the
      // name field.
      // A press in the name field itself goes through (the next name is typed there while the last one saves).
      form.addEventListener('pointerdown', (e) => {
        if ((waiting || (saving && !nameInput.disabled)) && e.target !== nameInput) e.preventDefault();
      }, true);
    }
    // Scrolls the focused field into view once the on-screen keyboard has opened.
    form.addEventListener('focusin', (e) => {
      if (!isTypingTarget(e.target) || S?.layout !== 'mobile') return;
      setTimeout(() => e.target.scrollIntoView?.({ block: 'nearest' }), 320);
    });
    cancelBtn.addEventListener('click', requestClose);
    closeBtn.addEventListener('click', requestClose);

    const desktop = S.layout === 'desktop';
    entry = modals.open({
      dialog: form, variant: 'sheet', labelledBy: ids.title, onDismiss: requestClose,
      initialFocus: desktop ? nameInput : form,
    });
    grow();
    return { form, close: finish };
  }

  function afterCreate(id, place) {
    nav.freshId = id;
    clearTimeout(nav.freshTimer);
    nav.freshTimer = setTimeout(() => { nav.freshId = null; }, 4000);
    const sel = S.selection;
    if (place.furnitureId && place.cellId) {
      if (sel.furnitureId !== place.furnitureId || sel.cellId !== place.cellId || sel.itemId) actions.selectCell(place.furnitureId, place.cellId);
    } else {
      actions.selectItem(id);
    }
  }

  // A day of the date field ('YYYY-MM-DD', local time) for a moment ('' for none), and back: 12:00 local time of that day
  // (null when the field holds no real day).
  function dayValue(ms) {
    const d = new Date(ms);
    if (!(ms > 0) || Number.isNaN(d.getTime())) return '';
    const two = (n) => String(n).padStart(2, '0');
    return `${String(d.getFullYear()).padStart(4, '0')}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  }

  function noonOf(value) {
    const m = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(String(value ?? ''));
    if (!m) return null;
    const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
    const t = new Date(2000, 0, 1, 12);
    t.setFullYear(y, mo, d); // also years below 100, which the Date constructor would move to 19xx
    return t.getFullYear() === y && t.getMonth() === mo && t.getDate() === d ? t.getTime() : null;
  }

  // 貸し出し中にする, or 変更 of what is lent: who (may stay empty) and the day it was lent (today at first, never later).
  function openLendDialog(itemId) {
    const item = findItem(itemId);
    if (!item) return;
    if (!S.canWrite) {
      toast(T.readOnlyAction, { kind: 'error' });
      return;
    }
    const max = model.LIMITS.lentToMax;
    const change = model.itemStatus(item) === 'lent';
    const ids = { title: uid('lend-title'), who: uid('lend-who'), whoMsg: uid('lend-who-msg'), day: uid('lend-day'), dayMsg: uid('lend-day-msg') };
    const today = dayValue(Date.now());
    const whoInput = el('input', {
      class: 'input', id: ids.who, type: 'text', autocomplete: 'off', enterkeyhint: 'done', placeholder: '例：田中さん',
      'aria-describedby': ids.whoMsg,
    });
    whoInput.value = change ? String(item.lentTo ?? '') : '';
    const whoMsg = el('span', { class: 'field-msg', id: ids.whoMsg });
    const whoCount = el('span', { class: 'field-count', 'aria-hidden': 'true' });
    const dayInput = el('input', { class: 'input input-date', id: ids.day, type: 'date', required: true, max: today, 'aria-describedby': ids.dayMsg });
    dayInput.value = (change && dayValue(item.statusSince)) || today;
    const dayMsg = el('span', { class: 'field-msg', id: ids.dayMsg });
    const msg = el('p', { class: 'form-msg', role: 'alert', hidden: true });
    const cancel = el('button', { type: 'button', class: 'btn btn-secondary' }, 'やめる');
    const ok = el('button', { type: 'submit', class: 'btn btn-primary' }, change ? '保存する' : '貸し出し中にする');
    const dialog = el('form', { class: 'dialog-card dialog-lend', novalidate: true },
      el('h2', { class: 'dialog-title', id: ids.title, text: change ? '貸し出しの記録を変更' : `「${itemName(item)}」を貸し出し中にする` }),
      el('div', { class: 'field' }, el('label', { class: 'field-label', for: ids.who, text: '相手の名前（任意）' }),
        whoInput, el('div', { class: 'field-foot' }, whoMsg, whoCount)),
      el('div', { class: 'field' }, el('label', { class: 'field-label', for: ids.day, text: '貸した日' }),
        dayInput, el('div', { class: 'field-foot' }, dayMsg)),
      msg, el('div', { class: 'dialog-actions' }, cancel, ok));
    let entry = null;
    let busy = false;
    let tried = false;

    function fieldMsg(input, node, text) {
      setText(node, text);
      node.classList.toggle('is-error', !!text);
      setAttr(input, 'aria-invalid', text ? 'true' : null);
    }
    // The messages of model.validateStatus, under their field once a save was tried; the counter always.
    function validate() {
      const since = noonOf(dayInput.value);
      const errors = model.validateStatus({ status: 'lent', lentTo: whoInput.value, since });
      const whoError = errors.find((m) => m.includes('相手')) ?? '';
      const dayError = errors.find((m) => m.includes('貸した日')) ?? '';
      fieldMsg(whoInput, whoMsg, tried ? whoError : '');
      fieldMsg(dayInput, dayMsg, tried ? dayError : '');
      const n = model.textLength(whoInput.value.trim()); // an emoji is one character
      setText(whoCount, `${n}/${max}`);
      whoCount.classList.toggle('is-over', n > max);
      return { ok: !errors.length, since, first: whoError ? whoInput : dayError ? dayInput : null };
    }
    whoInput.addEventListener('input', () => validate());
    dayInput.addEventListener('input', () => validate());
    dayInput.addEventListener('change', () => validate());
    validate();

    function setBusy(on) {
      busy = on;
      ok.disabled = on;
      cancel.disabled = on;
      whoInput.readOnly = on; // not disabled: the focus (and a phone's keyboard) stays where it is
      dayInput.readOnly = on;
      setAttr(dialog, 'aria-busy', on ? 'true' : null);
    }
    const close = () => { if (!busy) modals.close(entry); };
    // After a save the button that opened the dialog may be gone (貸し出し中にする → しまった / 変更).
    function finish() {
      const opener = entry.opener;
      modals.close(entry, { restoreFocus: false });
      if (opener && opener !== doc.body && opener.isConnected && !opener.closest('[inert],[hidden]') && opener.getClientRects().length) {
        opener.focus({ preventScroll: true });
      } else if (!screens.item?.focusStatus(item.id)) {
        focusTitle();
      }
    }

    async function submit() {
      if (busy) return;
      tried = true;
      const check = validate();
      show(msg, false);
      if (!check.ok) {
        check.first?.focus();
        return;
      }
      const now = findItem(item.id) ?? item;
      if (change && model.itemStatus(now) === 'lent' && String(now.lentTo ?? '').trim() === whoInput.value.trim()
        && dayValue(now.statusSince) === dayInput.value) {
        close(); // nothing changed
        return;
      }
      setBusy(true);
      try {
        await actions.setItemStatus(item.id, { status: 'lent', lentTo: whoInput.value, since: check.since });
        setBusy(false);
        finish();
        toast(change ? '保存しました' : '貸し出し中にしました', { kind: 'success' });
      } catch (err) {
        setBusy(false);
        const errors = err?.code === 'invalid' && Array.isArray(err.errors) ? err.errors : [];
        const whoError = errors.find((m) => m.includes('相手'));
        const dayError = errors.find((m) => m.includes('貸した日'));
        if (whoError) fieldMsg(whoInput, whoMsg, whoError);
        if (dayError) fieldMsg(dayInput, dayMsg, dayError);
        if (!whoError && !dayError) {
          setText(msg, errorText(err));
          show(msg, true);
        }
        if (!dialog.contains(doc.activeElement)) ok.focus({ preventScroll: true });
      }
    }

    dialog.addEventListener('submit', (e) => {
      e.preventDefault();
      submit();
    });
    // Enter in a field saves (not while an IME is composing; a held Enter saves once).
    dialog.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || isComposing(e) || (e.target !== whoInput && e.target !== dayInput)) return;
      e.preventDefault();
      if (!e.repeat) submit();
    });
    cancel.addEventListener('click', close);
    entry = modals.open({ dialog, labelledBy: ids.title, onDismiss: close, initialFocus: S.layout === 'desktop' ? whoInput : dialog });
  }

  function openMoveDialog(itemId) {
    const item = findItem(itemId);
    if (!item) return;
    if (!S.canWrite) {
      toast(T.readOnlyAction, { kind: 'error' });
      return;
    }
    const titleId = uid('move-title');
    const picker = placePicker(S, { furnitureId: item.furnitureId, cellId: item.cellId, allowNone: false });
    const msg = el('p', { class: 'form-msg', role: 'alert', hidden: true });
    const cancel = el('button', { type: 'button', class: 'btn btn-secondary' }, 'やめる');
    const ok = el('button', { type: 'submit', class: 'btn btn-primary' }, '移動する');
    const dialog = el('form', { class: 'dialog-card dialog-move', novalidate: true },
      el('h2', { class: 'dialog-title', id: titleId, text: `「${itemName(item)}」を移動` }),
      el('p', { class: 'dialog-text', text: '移動先の家具と、引き出しや棚を選んでください。' }),
      picker.root, msg, el('div', { class: 'dialog-actions' }, cancel, ok));
    let entry = null;
    let busy = false;
    const close = () => { if (!busy) modals.close(entry); };
    entry = modals.open({ dialog, labelledBy: titleId, onDismiss: close, initialFocus: S.layout === 'desktop' ? undefined : dialog });
    cancel.addEventListener('click', close);
    dialog.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const { furnitureId, cellId } = picker.value;
      if (!furnitureId || !cellId) {
        setText(msg, '移動先の引き出しや棚を選んでください。');
        show(msg, true);
        return;
      }
      if (furnitureId === item.furnitureId && cellId === item.cellId) {
        close();
        return;
      }
      busy = true;
      ok.disabled = true;
      cancel.disabled = true;
      picker.setDisabled(true);
      try {
        await actions.moveItem(item.id, furnitureId, cellId);
        busy = false;
        modals.close(entry);
        toast('移動しました', { kind: 'success' });
      } catch (err) {
        busy = false;
        ok.disabled = false;
        cancel.disabled = false;
        picker.setDisabled(false);
        setText(msg, errorText(err));
        show(msg, true);
      }
    });
  }

  // ------------------------------------------------------------------------------ render

  function onWayUp(exit, fid, cid, itemId) {
    if (itemId) return itemId === exit.id;
    if (!fid) return true;
    if (fid === exit.fid) return !cid || cid === exit.cid;
    const box = findF(exit.fid);
    const home = box ? model.cellOf(box, furnitureById()) : null;
    return !!home && fid === box.restsOn && (!cid || cid === home.id);
  }

  function updateNav(state) {
    const { furnitureId: fid, cellId: cid, itemId } = state.selection;
    if (fid && cid && (nav.lastCell?.fid !== fid || nav.lastCell?.cid !== cid)) nav.lastCell = { fid, cid };
    if (fid) nav.lastFid = fid;
    if (itemId) nav.lastItemId = itemId;
    // The overview entry a thing was opened from stays the way back while one goes up from that thing (its cell, its
    // piece and, for a box standing in a compartment, that compartment and its piece) or is back on the overview;
    // anywhere else it is forgotten.
    const exit = nav.overviewExit;
    if (exit && !onWayUp(exit, fid, cid, itemId)) nav.overviewExit = null;
    const q = state.query.trim();
    const key = selKeyOf(state.selection);
    if (!q) {
      nav.query = '';
      nav.searchView = 'results';
      return;
    }
    if (q !== nav.query) {
      nav.query = q;
      nav.searchView = 'results';
      nav.selAtResults = key;
    } else if (nav.searchView === 'results' && key !== nav.selAtResults) {
      nav.searchView = 'browse'; // the selection moved (e.g. a tap in 3D) while the results were shown
    }
  }

  let lastLayout = null;
  let lastShort = false;

  function render(state) {
    if (!state) return;
    S = state;
    if (state.layout !== lastLayout || !!state.short !== lastShort) {
      lastLayout = state.layout;
      lastShort = !!state.short;
      root.dataset.layout = state.layout;
      measureChrome();
      sheet.enable(state.layout === 'mobile' && !state.short);
      placeToasts();
      snapCtx = null; // re-snaps for the new layout
    }
    // (taken away after autoSnap, so leaving the edit mode snaps once, to where the view goes)
    if (state.mode === 'edit') sheet.setTuckable(true);
    tuckBtn.hidden = !(sheet.enabled && state.mode === 'edit');
    updateNav(state);
    renderTopbar(state);
    renderNotices(state);
    renderStageNote(state);
    const editing = state.mode === 'edit';
    if (editing && currentKey) {
      scrollMemory.set(currentKey, body.scrollTop); // read before the list is hidden
      currentKey = '';
      currentType = '';
    }
    show(view, !editing);
    show(editorRoot, editing);
    const screen = editing ? { type: 'edit', key: 'edit' } : renderView(state);
    autoSnap(state, screen);
    if (state.mode !== 'edit') sheet.setTuckable(false);
    reportInsets();
    syncHistory();
  }

  measureChrome();

  const ui = {
    render,
    confirm,
    choose,
    toast,
    openPanel,
    getEditorRoot: () => editorRoot,
    // The editor's own steps for device back (navigateBack asks go() first in edit mode, canGoUp asks can()), and a
    // fresh look at whether there is somewhere to go back to when the editor changed its view on its own.
    setEditorBack: (hooks) => { editorBack = hooks || null; },
    refreshHistory: () => syncHistory(),
    // Not part of the SPEC contract; handy for tests and the debug hook.
    openItemForm,
    setSheet: (name) => sheet.snapTo(name),
    debugInfo: () => ({
      screen: currentKey, sheet: sheet.enabled ? sheet.current : null, insets: lastInsets ? { ...lastInsets } : null,
      searchView: nav.searchView, modal: modals.isOpen(),
    }),
  };
  return ui;
}
