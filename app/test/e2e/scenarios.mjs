// Acceptance scenarios of SPEC §12 (1–14), end to end through the real page: 3D taps at the points the scene reports
// (scene.debugScreenPoint → touchscreen taps on the phone, mouse clicks on the PC), panel taps and clicks, typing,
// the file chooser with generated JPEG/PNG photos and backup ZIPs, files saved through the mock's downloads, reloads,
// two pages in one browser context and the absence configurations. Every scenario starts from a fresh mock database.
// Each check prints what it expected and what it saw; a scenario that cannot go on stops with a message and a
// screenshot (scen-<n>-stopped-*.png).
// Screenshots: test/out/scen-*.png. Exit code 1 on any failure.
//   node test/e2e/scenarios.mjs        all scenarios
//   node test/e2e/scenarios.mjs 3 7    only scenarios 3 and 7
import http from 'node:http';
import zlib from 'node:zlib';
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { launchApp, waitForReady, screenshot, sleep, OUT_DIR, loadSample, sampleWithCase, TESTCASE } from '../browser.mjs';
import { parseBackup } from '../../js/backup.js';
import { addPreset } from './catalog-lib.mjs';
import { touchDrag } from '../scene/drag.mjs';

const failures = [];
let scenarioName = '';

function check(label, ok, detail) {
  if (ok) {
    console.log(`  ✓ ${label}`);
    return true;
  }
  const text = detail === undefined ? '' : typeof detail === 'string' ? detail : JSON.stringify(detail);
  failures.push(`${scenarioName}: ${label}${text ? `  → ${text}` : ''}`);
  console.log(`  ✗ ${label}${text ? `\n      → ${text}` : ''}`);
  return false;
}

// A step the rest of the scenario builds on: stops the scenario with this message.
function must(ok, message) {
  if (!ok) throw new Error(message);
}

// ------------------------------------------------------------------------------------------ page state

const until = (page, fn, arg, timeout = 6000) =>
  page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);
const selection = (page) => page.evaluate(() => window.__shimai.getState().selection);
const sceneInfo = (page) => page.evaluate(() => window.__shimai.scene?.debugInfo?.() ?? null);
const uiInfo = (page) => page.evaluate(() => window.__shimai.ui?.debugInfo?.() ?? null);
const title = (page) => page.evaluate(() => document.getElementById('pv-title')?.textContent.trim() ?? '');
const waitTitle = (page, text, timeout) =>
  until(page, (t) => document.getElementById('pv-title')?.textContent.trim() === t, text, timeout);
const itemNamed = (page, name) => page.evaluate((n) => {
  const item = window.__shimai.getState().items.find((i) => i.name === n);
  return item ? JSON.parse(JSON.stringify(item)) : null;
}, name);
const itemById = (page, id) => page.evaluate((i) => {
  const item = window.__shimai.getState().items.find((x) => x.id === i);
  return item ? JSON.parse(JSON.stringify(item)) : null;
}, id);
const pieceById = (page, id) => page.evaluate((fid) => {
  const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
  return f ? JSON.parse(JSON.stringify(f)) : null;
}, id);
const rowCount = (page, id) => page.evaluate((fid) => {
  const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
  return f ? window.__shimai.model.normalizeLayout(f.layout).rows.length : -1;
}, id);
const modalOpen = (page) => page.evaluate(() => document.getElementById('app').hasAttribute('data-modal'));

// Whether a person can see it: an element matching `sel` (with `text` in it) inside the window and not covered.
function SEEN([sel, text]) {
  return [...document.querySelectorAll(sel)].some((n) => {
    if ((text && !n.textContent.includes(text)) || n.closest('[hidden]')) return false;
    const r = n.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return false;
    const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1);
    const y = Math.min(Math.max(r.top + Math.min(r.height / 2, 16), 0), innerHeight - 1);
    const top = document.elementFromPoint(x, y);
    return !!top && (top === n || n.contains(top));
  });
}
const seen = (page, sel, text = '') => page.evaluate(SEEN, [sel, text]);
const waitSeen = (page, sel, text = '', timeout = 6000) => until(page, SEEN, [sel, text], timeout);

// Whether a tap at the middle of the element reaches it.
function REACHABLE(n) {
  const r = n.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
  const top = document.elementFromPoint(x, y);
  return !!top && (top === n || n.contains(top));
}

// Two frames, then every finite CSS animation or transition, then a pause.
async function settle(page, ms = 350) {
  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const running = document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.race([Promise.all(running.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 2500))]);
  });
  await sleep(ms);
}

async function shot(page, name) {
  await settle(page);
  await screenshot(page, `scen-${name}`);
}

const toastSeen = (page, text) => until(page, (t) =>
  [...document.querySelectorAll('.toast .toast-text')].some((n) => n.textContent.includes(t)), text, 10000);
// What the page shows instead, for a failed check.
const pageNotes = (page) => page.evaluate(() => ({
  toasts: [...document.querySelectorAll('.toast')].map((n) => n.textContent.trim()),
  modal: document.querySelector('.modal-layer .form-title, .modal-layer .dialog-title')?.textContent ?? null,
  status: document.querySelector('.modal-layer .form-status:not([hidden])')?.textContent ?? null,
  message: document.querySelector('.modal-layer .form-msg:not([hidden])')?.textContent ?? null,
  title: document.getElementById('pv-title')?.textContent ?? null,
}));

async function dialogInfo(page) {
  if (!await until(page, () => !!document.querySelector('.modal-layer .dialog-card'), null, 4000)) return null;
  return page.evaluate(() => {
    const cards = document.querySelectorAll('.modal-layer .dialog-card');
    const d = cards[cards.length - 1];
    return {
      title: d.querySelector('.dialog-title')?.textContent ?? '',
      text: d.querySelector('.dialog-text')?.textContent ?? '',
      buttons: [...d.querySelectorAll('button')].map((b) => b.textContent.trim()),
    };
  });
}

async function answer(page, mobile, label) {
  await press(page, mobile, page.locator('.modal-layer .dialog-card').last().getByRole('button', { name: label, exact: true }), label);
  return until(page, () => !document.getElementById('app').hasAttribute('data-modal'), null, 4000);
}

// After a press closes a dialog the page ignores, for half a second, a click close to that press (no ghost tap on what
// was behind the dialog, SPEC §8), so a person's next tap at about the same spot comes a moment later.
const afterDialog = () => sleep(600);

async function poll(fn, timeout = 4000) {
  const t0 = Date.now();
  for (;;) {
    if (await fn()) return true;
    if (Date.now() - t0 > timeout) return false;
    await sleep(50);
  }
}

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

// ------------------------------------------------------------------------------------------ input

// Brings a control where a finger can reach it, as a person would: scrolls the list and, on the phone, pulls the
// sheet up by its handle while the control is still below the visible part of the sheet.
async function reach(page, mobile, locator, what) {
  const target = locator.filter({ visible: true }).first();
  try {
    await target.waitFor({ state: 'visible', timeout: 6000 });
  } catch {
    throw new Error(`${what} is not on the page`);
  }
  for (let i = 0; i < 3 && !(await target.evaluate(REACHABLE)); i += 1) {
    await target.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
    await settle(page, 100);
    if (!mobile || await target.evaluate(REACHABLE)) break;
    const ui = await uiInfo(page);
    if (!ui?.sheet || ui.sheet === 'full' || ui.modal) break;
    await page.locator('.sheet-handle').tap();
    await settle(page, 150);
  }
  return target;
}

// A tap (phone) or click (PC) on a control, reached first as above.
async function press(page, mobile, locator, what) {
  const target = await reach(page, mobile, locator, what);
  try {
    if (mobile) await target.tap({ timeout: 10000 });
    else await target.click({ timeout: 10000 });
  } catch (err) {
    throw new Error(`could not ${mobile ? 'tap' : 'click'} ${what}: ${String(err.message).split('\n')[0]}`);
  }
}

// Types into a field the way a person does: tap or click it, then the keys.
async function typeInto(page, mobile, locator, text, what) {
  await press(page, mobile, locator, what);
  await page.keyboard.type(text);
}

// Picks a photo through the browser's file chooser, opened by the form's 写真を選ぶ button.
async function choosePhoto(page, mobile, file) {
  const button = page.locator('.modal-layer').getByRole('button', { name: '写真を選ぶ' });
  const chooser = page.waitForEvent('filechooser', { timeout: 6000 });
  await press(page, mobile, button, '写真を選ぶ');
  try {
    await (await chooser).setFiles(file);
  } catch (err) {
    throw new Error(`写真を選ぶ did not open a file chooser: ${String(err.message).split('\n')[0]}`);
  }
}

// ------------------------------------------------------------------------------------------ 3D view

async function sceneIdle(page, timeout = 10000) {
  await page.evaluate(() => { window.__idleOnce = false; });
  const ok = await until(page, () => {
    const info = window.__shimai.scene?.debugInfo?.();
    if (!info) return false;
    const idle = !info.animating;
    const was = window.__idleOnce;
    window.__idleOnce = idle;
    return idle && was;
  }, null, timeout);
  if (!ok) throw new Error(`the 3D view never came to rest: ${JSON.stringify(await sceneInfo(page))}`);
}

async function sceneReady(page) {
  await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 30000);
  const status = await page.evaluate(() => window.__shimai.getState().sceneStatus);
  must(status === 'ready', `the 3D view did not start (sceneStatus: ${status})`);
  must(await until(page, () => window.__shimai.scene?.debugInfo?.().warmed, null, 30000), 'the 3D view never finished warming up');
  await sceneIdle(page);
}

// Taps (phone) or clicks (PC) a piece or one of its compartments in the 3D view.
async function tap3d(page, mobile, fid, cellId = null) {
  await sceneIdle(page);
  const what = cellId ? `${fid}/${cellId}` : fid;
  const pt = await page.evaluate(([f, c]) => window.__shimai.scene?.debugScreenPoint?.(f, c) ?? null, [fid, cellId]);
  must(pt, `the 3D view has no point on screen for ${what}`);
  const hit = await page.evaluate(({ x, y }) => {
    const n = document.elementFromPoint(x, y);
    if (!n) return 'nothing';
    return n.tagName === 'CANVAS' ? 'canvas' : `${n.tagName.toLowerCase()}.${String(n.className)}`;
  }, pt);
  must(hit === 'canvas', `a tap on ${what} at (${Math.round(pt.x)}, ${Math.round(pt.y)}) would land on ${hit}, not on the 3D view`);
  if (mobile) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
  return pt;
}

// Drags the selected piece with the mouse by the middle of its top face, so that this point lands on (x, z) of a
// surface h cm high (both ends from scene.debugProject); hold: true keeps the button down.
async function drag3d(page, fid, { x, z, h }, { hold = false } = {}) {
  await sceneIdle(page);
  const pts = await page.evaluate(([id, to]) => {
    const { scene, getState } = window.__shimai;
    const c = scene.debugPiecePose(id);
    const f = getState().furniture.find((g) => g.id === id);
    if (!c || !f) return null;
    return { from: scene.debugProject({ x: c.x, y: c.y + f.height, z: c.z }), to: scene.debugProject({ x: to.x, y: to.h + f.height, z: to.z }) };
  }, [fid, { x, z, h }]);
  must(pts?.from && pts?.to, `the 3D view has no point on screen to drag ${fid} from or to`);
  for (const [end, pt] of Object.entries(pts)) {
    const on = await page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.tagName ?? 'nothing', pt);
    must(on === 'CANVAS', `a drag of ${fid} would ${end === 'from' ? 'start' : 'end'} on ${on}, not on the 3D view`);
  }
  const { from, to } = pts;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i += 1) {
    await sleep(16);
    await page.mouse.move(from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
  }
  if (!hold) await page.mouse.up();
}

// The piece lies wholly in the part of the 3D view the panel and the top bar leave uncovered, and the scene's idea
// of that part matches where the panel and the top bar really are.
async function framedClear(page, fid, label) {
  const r = await page.evaluate((f) => {
    const rect = window.__shimai.scene.debugScreenRect(f);
    const panel = document.getElementById('panel').getBoundingClientRect();
    const bar = document.querySelector('.topbar-inner').getBoundingClientRect();
    return { rect, panelTop: panel.top, panelLeft: panel.left, barBottom: bar.bottom, mobile: document.getElementById('app').dataset.layout === 'mobile' };
  }, fid);
  const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]));
  const { piece, visible } = r.rect;
  const band = r.mobile ? r.panelTop - r.barBottom : r.panelLeft;
  must(band >= 0.26 * (r.mobile ? await page.evaluate(() => innerHeight) : 0),
    `${label}: the sheet covers almost all of the 3D view (${Math.round(band)} px left), so the framing cannot be judged`);
  const edge = r.mobile ? Math.abs(visible.bottom - r.panelTop) <= 3 : Math.abs(visible.right - r.panelLeft) <= 3;
  check(`${label}: the 3D view leaves out exactly the ${r.mobile ? 'sheet' : 'panel'} and the top bar`,
    edge && Math.abs(visible.top - r.barBottom) <= 3,
    { visible: round(visible), panelTop: Math.round(r.panelTop), panelLeft: Math.round(r.panelLeft), barBottom: Math.round(r.barBottom) });
  const inside = piece.left >= visible.left - 2 && piece.right <= visible.right + 2
    && piece.top >= visible.top - 2 && piece.bottom <= visible.bottom + 2;
  check(`${label}: the whole piece is in view, ${r.mobile ? 'above the sheet' : 'beside the panel'}`, inside,
    { piece: round(piece), visible: round(visible) });
}

// A PNG of the uncovered part of the 3D view; an empty canvas compresses to a few kB.
async function stageShot(page) {
  const clip = await page.evaluate(() => {
    const bar = document.querySelector('.topbar-inner').getBoundingClientRect();
    const panel = document.getElementById('panel').getBoundingClientRect();
    const mobile = document.getElementById('app').dataset.layout === 'mobile';
    return { x: 0, y: Math.ceil(bar.bottom), width: mobile ? innerWidth : Math.floor(panel.left), height: Math.floor((mobile ? panel.top : innerHeight) - bar.bottom) };
  });
  return page.screenshot({ clip });
}

// ------------------------------------------------------------------------------------------ looks

// No sideways scrolling anywhere; nothing but dialogs over the top bar (the sheet, the panel, toasts, notes).
async function layoutOk(page, label) {
  const r = await page.evaluate(() => {
    const doc = document.documentElement;
    const wide = [doc, document.body, ...document.querySelectorAll('.pv-body, .editor-root, .form-body, .dialog-card, .notices')]
      .filter((n) => n.getClientRects().length && n.scrollWidth > n.clientWidth + 1)
      .map((n) => `${String(n.className) || n.tagName} ${n.scrollWidth}>${n.clientWidth}`);
    const bar = document.querySelector('.topbar-inner').getBoundingClientRect();
    const mobile = document.getElementById('app').dataset.layout === 'mobile';
    const hits = (q) => q.width > 0 && q.height > 0 && q.left < bar.right - 0.5 && q.right > bar.left + 0.5 && q.top < bar.bottom - 0.5 && q.bottom > bar.top + 0.5;
    const over = [];
    const panel = document.getElementById('panel').getBoundingClientRect();
    if (mobile ? panel.top < bar.bottom - 0.5 : hits(panel)) over.push(`panel at ${Math.round(panel.left)},${Math.round(panel.top)}, bar bottom ${Math.round(bar.bottom)}`);
    for (const n of document.querySelectorAll('.toast, .stage-note')) {
      if (!n.closest('[hidden]') && hits(n.getBoundingClientRect())) over.push(String(n.className));
    }
    const app = document.getElementById('app');
    const shifted = [app.scrollTop, app.scrollLeft, doc.scrollTop, doc.scrollLeft, Math.round(bar.top)];
    return { wide, over, shifted, docWidth: doc.scrollWidth, innerWidth };
  });
  check(`${label}: no horizontal scroll`, r.wide.length === 0 && r.docWidth <= r.innerWidth, r);
  check(`${label}: nothing overlaps the top bar`, r.over.length === 0, r.over);
  check(`${label}: the page shell has not scrolled away`, r.shifted.slice(0, 4).every((v) => v === 0) && r.shifted[4] >= 0, r.shifted);
}

// Text a person must read, measured against what is behind it (WCAG AA: 4.5:1, 3:1 for large text). Text on
// pictures or gradients is left out, and so are hidden, decorative, disabled (also aria-disabled: an off control
// that keeps the focus) and inert parts.
function LOW_CONTRAST(rootSelectors) {
  const cv = document.createElement('canvas');
  cv.width = 1;
  cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (css) => {
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = '#000';
    cx.fillStyle = css;
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const over = (top, under) => {
    const a = top[3] + under[3] * (1 - top[3]);
    if (!a) return [0, 0, 0, 0];
    return [0, 1, 2].map((i) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / a).concat(a);
  };
  const lin = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const out = [];
  const roots = rootSelectors.flatMap((s) => [...document.querySelectorAll(s)]);
  for (const root of roots) {
    for (const n of root.querySelectorAll('*')) {
      if (['OPTION', 'SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT'].includes(n.tagName)) continue;
      if (n.closest('[hidden], [aria-hidden="true"], svg, .visually-hidden, :disabled, [aria-disabled="true"], [inert]')) continue;
      const text = [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join('').trim();
      if (!text || !n.getClientRects().length) continue;
      const cs = getComputedStyle(n);
      if (cs.visibility !== 'visible') continue;
      let alpha = 1;
      let unknown = false;
      const layers = [];
      for (let a = n; a; a = a.parentElement) {
        const s = getComputedStyle(a);
        if (s.backgroundImage !== 'none') {
          unknown = true;
          break;
        }
        alpha *= parseFloat(s.opacity);
        layers.push(rgba(s.backgroundColor));
      }
      if (unknown || alpha < 0.05) continue;
      let bg = [255, 255, 255, 1];
      for (let i = layers.length - 1; i >= 0; i -= 1) bg = over(layers[i], bg);
      const c = rgba(cs.color);
      const fg = over([c[0], c[1], c[2], c[3] * alpha], bg);
      const r = ratio(fg, bg);
      const size = parseFloat(cs.fontSize);
      const need = size >= 24 || (size >= 18.66 && parseInt(cs.fontWeight, 10) >= 700) ? 3 : 4.5;
      if (r < need) {
        out.push(`「${text.slice(0, 18)}」 ${r.toFixed(2)}:1 < ${need} (${cs.color} on rgb(${bg.slice(0, 3).map(Math.round).join(' ')}))`);
      }
    }
  }
  return out;
}

async function readable(page, label) {
  await settle(page, 0); // fades in progress would count as faint text
  const low = await page.evaluate(LOW_CONTRAST, ['#topbar', '#panel', '#modal-root', '#toast-root', '#stage']);
  check(`${label}: all text is readable (contrast)`, low.length === 0, low.slice(0, 8));
}

// ------------------------------------------------------------------------------------------ photos

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

// A real PNG (a striped notebook on a desk) without any dependency.
function makePng(width = 480, height = 360) {
  const row = width * 3 + 1;
  const raw = Buffer.alloc(row * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const o = y * row + 1 + x * 3;
      const book = Math.abs(x - width / 2) < width * 0.25 && Math.abs(y - height / 2) < height * 0.36;
      const line = Math.floor(y / 18) % 3 === 0;
      const [r, g, b] = book ? (line ? [46, 125, 79] : [240, 236, 222]) : [200, 170, 130];
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const buffer = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return { name: 'notebook.png', mimeType: 'image/png', buffer };
}

// A real JPEG (a striped swimsuit), encoded by the browser's own canvas.
async function makeJpeg(page, name = 'mizugi.jpg', colors = ['#2c4f86', '#e8c35a']) {
  const b64 = await page.evaluate(async (cols) => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 480;
    const g = c.getContext('2d');
    g.fillStyle = '#d6e4ec';
    g.fillRect(0, 0, 640, 480);
    for (let i = 0; i < 13; i += 1) {
      g.fillStyle = cols[i % 2];
      g.fillRect(200, 90 + i * 24, 240, 24);
    }
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }, colors);
  const buffer = Buffer.from(b64, 'base64');
  must(buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff, 'the generated photo is not a JPEG');
  return { name, mimeType: 'image/jpeg', buffer };
}

// ------------------------------------------------------------------------------------------ app

async function editMode(page) {
  if (await page.evaluate(() => window.__shimai.getState().mode !== 'edit')) {
    await press(page, false, page.locator('.mode-btn[data-mode="edit"]'), 'the 編集 mode button');
  }
  must(await until(page, () => window.__shimai.getState().mode === 'edit' && window.__shimai.editor?.debugInfo?.().editing),
    'edit mode did not open the editor');
}

async function viewMode(page, mobile = false) {
  await press(page, mobile, page.locator('.mode-btn[data-mode="view"]'), 'the 見る mode button');
  must(await until(page, () => window.__shimai.getState().mode === 'view'), 'the 見る button did not leave edit mode');
}

async function pickPiece(page, id) {
  if (await page.evaluate((fid) => window.__shimai.editor.debugInfo().furnitureId === fid, id)) return;
  await press(page, false, page.locator(`.ed-frow[data-fid="${id}"]`), `the editor row of ${id}`);
  must(await until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid
    && !document.querySelector('.ed-furnview')?.closest('[hidden]'), id), `the editor did not open ${id}`);
}

const itemIds = (page) => page.evaluate(() => window.__shimai.getState().items.map((i) => i.id));

// Registers a thing in the cell that is on show, through the ＋ 物を登録 form; returns the new record.
async function register(page, mobile, name, photo = null) {
  const before = new Set(await itemIds(page));
  await press(page, mobile, page.locator('.pv-body [data-act="add-item"]'), 'the ＋ 物を登録 button');
  must(await until(page, () => !!document.querySelector('.modal-layer form.form')), '＋ 物を登録 did not open the form');
  const form = page.locator('.modal-layer form.form');
  if (photo) {
    await choosePhoto(page, mobile, photo);
    check(`${name}: the chosen photo shows in the form`,
      await until(page, () => document.querySelector('.modal-layer .pf-preview')?.dataset.state === 'image'));
  }
  await typeInto(page, mobile, form.locator('input.input[type="text"]'), name, 'the 名前 field');
  const t0 = Date.now();
  await press(page, mobile, form.getByRole('button', { name: '登録する', exact: true }), '登録する');
  const toasted = await toastSeen(page, '登録しました');
  check(`${name}: a toast says 登録しました (${Date.now() - t0} ms)`, toasted, toasted ? undefined : await pageNotes(page));
  check(`${name}: the form closes`, await until(page, () => !document.querySelector('.modal-layer')));
  const fresh = async () => (await itemIds(page)).find((id) => !before.has(id)) ?? null;
  must(await poll(async () => !!(await fresh())), `${name} was not stored`);
  const item = await itemById(page, await fresh());
  must(item?.name === name, `the new record is not ${name}: ${JSON.stringify(item)}`);
  return item;
}

async function photoShown(page, sel, src) {
  return until(page, ([s, url]) => {
    const img = document.querySelector(`${s} .thumb.is-loaded img`);
    return !!img && img.naturalWidth > 0 && (!url || img.getAttribute('src') === url || img.getAttribute('src').startsWith(url));
  }, [sel, src]);
}

function cleanRun(app, label = '') {
  const p = label ? `${label}: ` : '';
  check(`${p}no uncaught errors and no console errors`, app.consoleErrors.length === 0, app.consoleErrors);
  check(`${p}no requests to other hosts`, app.blockedRequests.length === 0, app.blockedRequests);
  check(`${p}no native alert/confirm/prompt dialogs`, app.nativeDialogs.length === 0, app.nativeDialogs);
}

// ---------------------------------------------------------------------------------------- scenarios

// 1. Phone, sample seed: 6 pieces; タンス tapped in 3D is framed above the sheet with its elevation grid in the
// panel; 2段目 tapped in 3D (and in the grid) opens the drawer and lists Tシャツ.
async function scenario1(launch) {
  const app = await launch({ mobile: true });
  const { page } = app;
  await sceneReady(page);
  const info = await sceneInfo(page);
  check('the room renders with its 6 pieces of furniture', info.furnitureCount === 6, info);
  check('…and the panel lists all 6', (await page.locator('.fcard').count()) === 6);
  const png = await stageShot(page);
  check('…drawn in the 3D view', png.length > 30000, `${png.length} bytes`);
  await shot(page, '1-phone-overview');

  await tap3d(page, true, 'f-chest');
  check('tapping タンス in 3D selects it', await until(page, () => window.__shimai.getState().selection.furnitureId === 'f-chest'),
    await selection(page));
  check('…and the panel shows タンス', await waitTitle(page, 'タンス'), await title(page));
  await sceneIdle(page);
  const s = await sceneInfo(page);
  check('…the camera focuses it', s.focusedId === 'f-chest' && s.framed === 'piece', s);
  await framedClear(page, 'f-chest', 'タンス');
  check('…the panel shows its elevation grid', await waitSeen(page, 'button.elev-cell[data-c="ch2"]'));
  check('…with all 5 drawers', (await page.locator('.pv-body button.elev-cell').filter({ visible: true }).count()) === 5);
  await shot(page, '1-phone-chest');

  await tap3d(page, true, 'f-chest', 'ch2');
  check('tapping 2段目 in 3D selects that drawer', await until(page, () => window.__shimai.getState().selection.cellId === 'ch2'),
    await selection(page));
  check('…the panel shows 2段目', await waitTitle(page, '2段目'), await title(page));
  await sceneIdle(page);
  check('…the drawer opens', (await sceneInfo(page)).openCellId === 'ch2', await sceneInfo(page));
  check('…and the list shows Tシャツ', await waitSeen(page, '.tile', 'Tシャツ'));
  await framedClear(page, 'f-chest', 'タンス, drawer open');
  await shot(page, '1-phone-drawer');

  await press(page, true, page.locator('.back-btn'), 'the back button');
  check('back goes to タンス', await waitTitle(page, 'タンス'), await title(page));
  await sceneIdle(page);
  check('…and closes the drawer', (await sceneInfo(page)).openCellId === null, await sceneInfo(page));
  await press(page, true, page.locator('.pv-body button.elev-cell[data-c="ch2"]'), '2段目 in the grid');
  check('tapping 2段目 in the grid opens it too', await waitTitle(page, '2段目'), await title(page));
  await sceneIdle(page);
  check('…in 3D as well', (await sceneInfo(page)).openCellId === 'ch2', await sceneInfo(page));
  check('…and the list shows Tシャツ', await waitSeen(page, '.tile', 'Tシャツ'));
  await readable(page, 'phone, light, drawer');
  await layoutOk(page, 'phone, drawer');
  cleanRun(app);
}

// 2. Register 水着 with a photo from the file chooser; tile with the photo; reload; photo served from /_blob/<id>.
async function scenario2(launch) {
  const app = await launch({ mobile: true });
  const { page } = app;
  await sceneReady(page);
  await press(page, true, page.locator('.fcard[data-id="f-chest"]'), 'the タンス card');
  must(await waitTitle(page, 'タンス'), `the タンス card opened ${await title(page)}`);
  await press(page, true, page.locator('.pv-body button.elev-cell[data-c="ch2"]'), '2段目 in the grid');
  must(await waitTitle(page, '2段目'), `2段目 in the grid opened ${await title(page)}`);

  await press(page, true, page.locator('.pv-body [data-act="add-item"]'), 'the ＋ 物を登録 button');
  must(await until(page, () => !!document.querySelector('.modal-layer form.form')), '＋ 物を登録 did not open the form');
  const form = page.locator('.modal-layer form.form');
  check('the form is titled 物を登録', (await form.locator('.form-title').textContent()) === '物を登録');
  const place = await form.evaluate((f) => [...f.querySelectorAll('.place select')].map((s) => s.value));
  check('…and starts at タンス › 2段目', place[0] === 'f-chest' && place[1] === 'ch2', place);
  await choosePhoto(page, true, await makeJpeg(page));
  check('the chosen photo shows in the form', await until(page, () => document.querySelector('.modal-layer .pf-preview')?.dataset.state === 'image'));
  await typeInto(page, true, form.locator('input.input[type="text"]'), '水着', 'the 名前 field');
  await shot(page, '2-phone-form');
  await press(page, true, form.getByRole('button', { name: '登録する', exact: true }), '登録する');
  check('a toast says 登録しました', await toastSeen(page, '登録しました'));
  await layoutOk(page, 'phone, toast');
  check('the form closes', await until(page, () => !document.querySelector('.modal-layer')));
  must(await poll(async () => !!(await itemNamed(page, '水着'))), '水着 was not stored');
  const item = await itemNamed(page, '水着');
  check('水着 is stored in タンス › 2段目 with a photo', item.furnitureId === 'f-chest' && item.cellId === 'ch2' && !!item.photo, item);
  check('its tile shows the photo', await photoShown(page, `.tile[data-id="${item.id}"]`, `/_blob/${item.photo}`));
  check('…on screen', await waitSeen(page, `.tile[data-id="${item.id}"]`));
  await shot(page, '2-phone-registered');
  const blob = await httpGet(new URL(`/_blob/${item.photo}`, app.url));
  check('the photo is served from /_blob/<id>', blob.status === 200 && blob.type.startsWith('image/') && blob.body.length > 1000,
    { status: blob.status, type: blob.type, bytes: blob.body.length });
  check('…as a real JPEG', blob.body[0] === 0xff && blob.body[1] === 0xd8, blob.body.subarray(0, 4).toString('hex'));

  await page.reload();
  await waitForReady(page);
  await sceneReady(page);
  const again = await itemNamed(page, '水着');
  check('after a reload 水着 is still stored, with its photo', !!again && again.photo === item.photo, again);
  await tap3d(page, true, 'f-chest');
  must(await waitTitle(page, 'タンス'), `a tap on タンス opened ${await title(page)}`);
  await tap3d(page, true, 'f-chest', 'ch2');
  must(await waitTitle(page, '2段目'), `a tap on 2段目 opened ${await title(page)}`);
  check('…and its tile is in the drawer', await waitSeen(page, `.tile[data-id="${item.id}"]`, '水着'));
  check('…showing the photo from /_blob/<id>', await photoShown(page, `.tile[data-id="${item.id}"]`, `/_blob/${item.photo}`));
  await shot(page, '2-phone-after-reload');
  await readable(page, 'phone, light, drawer with photo');
  cleanRun(app);
}

// 3. Search はさみ → ハサミ at デスク › センター引き出し; the result reveals it; 単3 finds 乾電池（単3）; clearing the
// search goes back to the screen before it.
async function scenario3(launch) {
  const app = await launch({ mobile: true, colorScheme: 'dark' });
  const { page } = app;
  await sceneReady(page);
  await press(page, true, page.locator('.fcard[data-id="f-chest"]'), 'the タンス card');
  must(await waitTitle(page, 'タンス'), `the タンス card opened ${await title(page)}`);
  const input = page.locator('#search-input');
  const results = () => page.evaluate(() => [...document.querySelectorAll('.res-row')].filter((n) => n.getClientRects().length)
    .map((n) => ({ id: n.dataset.id, name: n.querySelector('.res-name').textContent, place: n.querySelector('.res-loc').textContent })));

  await typeInto(page, true, input, 'はさみ', 'the search field');
  check('searching はさみ lists ハサミ', await waitSeen(page, '.res-row .res-name', 'ハサミ'));
  const rows = await results();
  check('…at デスク › センター引き出し', rows[0]?.name === 'ハサミ' && rows[0]?.place === 'デスク › センター引き出し', rows);
  check('…and the 3D view marks that drawer', await until(page, () =>
    window.__shimai.getState().searchHits.some((h) => h.furnitureId === 'f-desk' && h.cellId === 'dk1')));
  await shot(page, '3-phone-dark-results');
  await press(page, true, page.locator('.search-clear'), 'the clear (×) button');
  check('clearing the search goes back to the screen before it (タンス)', await waitTitle(page, 'タンス'), await title(page));
  check('…and empties the field', (await input.inputValue()) === '' && (await page.evaluate(() => window.__shimai.getState().query)) === '');

  await typeInto(page, true, input, 'はさみ', 'the search field');
  must(await waitSeen(page, '.res-row[data-id="i-017"]'), 'はさみ did not list ハサミ the second time');
  await press(page, true, page.locator('.res-row[data-id="i-017"]'), 'the ハサミ result');
  check('the result opens ハサミ', await waitTitle(page, 'ハサミ'), await title(page));
  const sel = await selection(page);
  check('…in デスク › センター引き出し', sel.furnitureId === 'f-desk' && sel.cellId === 'dk1' && sel.itemId === 'i-017', sel);
  await sceneIdle(page);
  const s = await sceneInfo(page);
  check('…the desk is focused in 3D', s.focusedId === 'f-desk' && s.framed === 'piece', s);
  check('…its drawer is open', s.openCellId === 'dk1', s);
  check('…and ハサミ is the thing on show', await waitSeen(page, '.screen-item .loc-text', 'デスク › センター引き出し'));
  await framedClear(page, 'f-desk', 'デスク');
  await shot(page, '3-phone-dark-revealed');

  await press(page, true, input, 'the search field');
  await press(page, true, page.locator('.search-clear'), 'the clear (×) button');
  check('clearing the revealed search keeps ハサミ', await waitTitle(page, 'ハサミ'), await title(page));
  await typeInto(page, true, input, '単3', 'the search field');
  check('searching 単3 finds 乾電池（単3）', await waitSeen(page, '.res-row .res-name', '乾電池（単3）'));
  const tan3 = await results();
  check('…at デスク › 袖・1段目', tan3.some((r) => r.name === '乾電池（単3）' && r.place === 'デスク › 袖・1段目'), tan3);
  await shot(page, '3-phone-dark-tan3');
  await readable(page, 'phone, dark, results');
  await layoutOk(page, 'phone, results');
  await press(page, true, page.locator('.search-clear'), 'the clear (×) button');
  check('clearing the search goes back to the screen before it (ハサミ)', await waitTitle(page, 'ハサミ'), await title(page));
  const back = await selection(page);
  check('…with the selection as it was', back.furnitureId === 'f-desk' && back.cellId === 'dk1' && back.itemId === 'i-017', back);
  await sceneIdle(page);
  const s2 = await sceneInfo(page);
  check('…and the desk still focused with its drawer open', s2.focusedId === 'f-desk' && s2.openCellId === 'dk1', s2);
  await readable(page, 'phone, dark, item');
  cleanRun(app);
}

// 4. Edit (rename, with a new photo), move to another cell, delete with the in-page confirm; the asset goes too.
async function scenario4(launch) {
  const app = await launch({ mobile: true, colorScheme: 'dark' });
  const { page } = app;
  await sceneReady(page);
  await tap3d(page, true, 'f-chest');
  must(await waitTitle(page, 'タンス'), `a tap on タンス opened ${await title(page)}`);
  await tap3d(page, true, 'f-chest', 'ch2');
  must(await waitTitle(page, '2段目'), `a tap on 2段目 opened ${await title(page)}`);
  await press(page, true, page.locator('.tile[data-id="i-009"]'), 'the Tシャツ tile');
  must(await waitTitle(page, 'Tシャツ'), `the Tシャツ tile opened ${await title(page)}`);

  await press(page, true, page.locator('.item-actions [data-act="edit-item"]'), '編集');
  must(await until(page, () => !!document.querySelector('.modal-layer form.form')), '編集 did not open the form');
  const form = page.locator('.modal-layer form.form');
  const nameField = form.locator('input.input[type="text"]');
  check('the edit form is titled 物を編集 and holds the name', (await form.locator('.form-title').textContent()) === '物を編集'
    && (await nameField.inputValue()) === 'Tシャツ');
  await choosePhoto(page, true, await makeJpeg(page, 'tshirt.jpg', ['#f4f1ea', '#c9d3dc']));
  await press(page, true, nameField, 'the 名前 field');
  await nameField.fill('');
  await page.keyboard.type('Tシャツ（白）');
  await press(page, true, form.getByRole('button', { name: '保存する', exact: true }), '保存する');
  check('a toast says 保存しました', await toastSeen(page, '保存しました'));
  check('the title follows the new name', await waitTitle(page, 'Tシャツ（白）'), await title(page));
  const renamed = await itemById(page, 'i-009');
  check('…stored with the photo, now the owner\'s own (no サンプル)', renamed?.name === 'Tシャツ（白）' && !!renamed.photo && renamed.sample === false, renamed);
  check('the big photo shows', await photoShown(page, '.item-photo', `/_blob/${renamed?.photo}`));
  await layoutOk(page, 'phone, item with photo');
  await shot(page, '4-phone-dark-renamed');

  await press(page, true, page.locator('.item-actions [data-act="move-item"]'), '移動');
  must(await until(page, () => !!document.querySelector('.modal-layer .dialog-move')), '移動 did not open the move dialog');
  const dialog = page.locator('.modal-layer .dialog-move');
  await dialog.locator('select').nth(0).selectOption('f-closet');
  await dialog.locator('select').nth(1).selectOption('cl2');
  await layoutOk(page, 'phone, move dialog');
  await readable(page, 'phone, dark, move dialog');
  await shot(page, '4-phone-dark-move');
  await press(page, true, dialog.getByRole('button', { name: '移動する', exact: true }), '移動する');
  check('a toast says 移動しました', await toastSeen(page, '移動しました'));
  const moved = await itemById(page, 'i-009');
  check('Tシャツ（白） now lives in 押し入れ › 上段', moved?.furnitureId === 'f-closet' && moved?.cellId === 'cl2', moved);
  check('the item screen shows the new place', await waitSeen(page, '.screen-item .loc-text', '押し入れ › 上段'));
  await sceneIdle(page);
  const s = await sceneInfo(page);
  check('…and the camera follows it to 押し入れ', s.focusedId === 'f-closet' && s.framed === 'piece', s);
  await press(page, true, page.locator('[data-act="show-3d"]'), '3Dで場所を見る');
  check('3Dで場所を見る lowers the sheet', await until(page, () => window.__shimai.ui.debugInfo().sheet === 'peek'), await uiInfo(page));
  await sceneIdle(page);
  await framedClear(page, 'f-closet', '押し入れ');
  await shot(page, '4-phone-dark-moved-3d');

  await press(page, true, page.locator('.item-actions [data-act="delete-item"]'), '削除');
  const d = await dialogInfo(page);
  check('deleting asks in the page first', d?.title === '「Tシャツ（白）」を削除しますか？', d);
  check('…saying the photo goes too', !!d?.text.includes('写真'), d);
  await readable(page, 'phone, dark, confirm');
  await shot(page, '4-phone-dark-confirm');
  check('…and the answer closes the dialog', await answer(page, true, '削除する'));
  check('a toast says 削除しました', await toastSeen(page, '削除しました'));
  check('Tシャツ（白） is gone', await until(page, () => !window.__shimai.getState().items.some((i) => i.id === 'i-009')));
  check('the panel goes back to 上段', await waitTitle(page, '上段'), await title(page));
  check('its photo asset is deleted', await poll(() => !app.server.blobs.has(renamed.photo)), renamed.photo);
  const gone = await httpGet(new URL(`/_blob/${renamed.photo}`, app.url));
  check('…and no longer served', gone.status === 404, gone.status);
  await shot(page, '4-phone-dark-deleted');
  cleanRun(app);
}

// 5. Desktop: edit mode → add 本棚 → drag it on the floor → reload keeps it; W 100; 6 rows; rotate; delete with
// 中の物も削除.
async function scenario5(launch) {
  const app = await launch({});
  const { page } = app;
  await sceneReady(page);
  await editMode(page);
  await addPreset(page, 'bookshelf', { press: (locator, what) => press(page, false, locator, what) });
  must(await until(page, () => window.__shimai.getState().furniture.length === 7), 'the 本棚 preset added nothing');
  const id = await page.evaluate(() => window.__shimai.getState().selection.furnitureId);
  const added = await pieceById(page, id);
  check('a new 本棚 is added and selected', added?.type === 'bookshelf' && /^本棚/.test(added.name), added);
  await sceneIdle(page);
  check('…and stands in the 3D room', (await sceneInfo(page)).furnitureCount === 7, await sceneInfo(page));
  await shot(page, '5-desktop-added');

  const p = await page.evaluate((fid) => window.__shimai.scene.debugScreenPoint(fid), id);
  must(p, 'the new 本棚 has no point on screen');
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, p);
  must(hit === 'CANVAS', `a drag on the new 本棚 would start on ${hit}`);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  for (let i = 1; i <= 14; i += 1) await page.mouse.move(p.x - 6 * i, p.y + 2 * i);
  await page.mouse.up();
  check('dragging it on the floor moves it', await poll(async () => {
    const f = await pieceById(page, id);
    return Math.hypot(f.x - added.x, f.z - added.z) > 5;
  }), [added, await pieceById(page, id)]);
  const dropped = await pieceById(page, id);
  await sceneIdle(page);
  await shot(page, '5-desktop-dragged');
  await page.reload();
  await waitForReady(page);
  await sceneReady(page);
  const reloaded = await pieceById(page, id);
  check('…and the new position survives a reload', reloaded?.x === dropped.x && reloaded?.z === dropped.z, [dropped, reloaded]);

  await editMode(page);
  await pickPiece(page, id);
  const width = page.locator('.ed-furnview .ed-size').getByLabel('幅（cm）', { exact: true });
  await press(page, false, width, 'the 幅（cm） field');
  await width.fill('100');
  await width.press('Enter');
  check('W becomes 100', await poll(async () => (await pieceById(page, id)).width === 100), await pieceById(page, id));
  for (let n = await rowCount(page, id); n < 6; n = await rowCount(page, id)) {
    await press(page, false, page.locator('[data-act="add-row"]'), '段を追加');
    must(await poll(async () => (await rowCount(page, id)) > n), `段を追加 did not add a row (still ${n})`);
  }
  check('it has 6 rows', (await rowCount(page, id)) === 6, await rowCount(page, id));
  const before = (await pieceById(page, id)).rotation ?? 0;
  await press(page, false, page.locator('[data-act="rot-plus"]'), 'the rotate button');
  check('it rotates by 90°', await poll(async () => (await pieceById(page, id)).rotation === (before + 90) % 360),
    await pieceById(page, id));
  await sceneIdle(page);
  await readable(page, 'desktop, light, editor');
  await layoutOk(page, 'desktop, editor');
  await shot(page, '5-desktop-edited');

  // Something stored in it, through the 見る panel, so that 中の物も削除 has something to remove.
  await viewMode(page);
  must(await waitTitle(page, (await pieceById(page, id)).name), `見る did not show the new 本棚 (${await title(page)})`);
  await sceneIdle(page);
  const focus = await sceneInfo(page);
  check('見る goes to the 本棚 that was being edited', focus.focusedId === id && focus.framed === 'piece', focus);
  await framedClear(page, id, 'the new 本棚');
  await shot(page, '5-desktop-view');
  await press(page, false, page.locator('.pv-body button.elev-cell'), 'a shelf of the new 本棚');
  const book = await register(page, false, 'テスト本');
  check('テスト本 is stored in the new 本棚', book.furnitureId === id, book);
  await editMode(page);
  await pickPiece(page, id);
  await press(page, false, page.locator('.ed-furnview [data-act="delete"]'), 'the 削除 button');
  const d = await dialogInfo(page);
  check('deleting asks what to do with the things inside', !!d?.buttons.includes('中の物も削除'), d);
  await shot(page, '5-desktop-delete');
  await answer(page, false, '中の物も削除');
  check('中の物も削除 removes the 本棚', await until(page, (fid) => !window.__shimai.getState().furniture.some((f) => f.id === fid), id));
  check('…and テスト本 in it', await until(page, (iid) => !window.__shimai.getState().items.some((i) => i.id === iid), book.id));
  await sceneIdle(page);
  check('…and the 3D room is back to 6 pieces', (await sceneInfo(page)).furnitureCount === 6, await sceneInfo(page));
  await shot(page, '5-desktop-deleted');
  cleanRun(app);
}

// 6. Phone and PC as two pages of one browser context: things added on either show on the other without a reload.
// One device scale for both (a context has one); 1 keeps two software-rendered 3D views from starving each other.
async function scenario6(launch) {
  const app = await launch({ mobile: true, colorScheme: 'dark', dpr: 1 });
  const phone = app.page;
  const pc = await app.newPage({ goto: false });
  await pc.setViewportSize({ width: 1440, height: 900 });
  await pc.goto(app.url);
  await waitForReady(pc);
  const layouts = await Promise.all([phone, pc].map((p) => p.evaluate(() => window.__shimai.getState().layout)));
  check('the phone shows the sheet and the PC the side panel', layouts[0] === 'mobile' && layouts[1] === 'desktop', layouts);
  await sceneReady(phone);
  await sceneReady(pc);
  await Promise.all([phone, pc].map((p) => p.evaluate(() => { window.__sameDocument = true; })));

  await tap3d(phone, true, 'f-desk');
  must(await waitTitle(phone, 'デスク'), `phone: a tap on デスク opened ${await title(phone)}`);
  await tap3d(phone, true, 'f-desk', 'dk1');
  must(await waitTitle(phone, 'センター引き出し'), `phone: a tap on センター引き出し opened ${await title(phone)}`);
  await tap3d(pc, false, 'f-desk');
  must(await waitTitle(pc, 'デスク'), `PC: a click on デスク opened ${await title(pc)}`);
  await press(pc, false, pc.locator('.pv-body button.elev-cell[data-c="dk1"]'), 'PC: センター引き出し in the grid');
  must(await waitTitle(pc, 'センター引き出し'), `PC: the grid opened ${await title(pc)}`);

  const tileOf = (id) => `.tile[data-id="${id}"]`;
  // Both 3D views at rest first: two WebGL pages on a software renderer can starve each other for seconds.
  const quiet = () => Promise.all([sceneIdle(phone), sceneIdle(pc)]);
  const arrives = async (p, id) => {
    const t0 = Date.now();
    const ok = await until(p, (sel) => !!document.querySelector(sel), tileOf(id), 8000);
    return { ok, ms: Date.now() - t0 };
  };
  await quiet();
  const cable = await register(phone, true, 'モバイルバッテリー');
  const a = await arrives(pc, cable.id);
  check(`PC: モバイルバッテリー added on the phone shows up without a reload (${a.ms} ms)`, a.ok);
  await reach(pc, false, pc.locator(tileOf(cable.id)), 'PC: the モバイルバッテリー tile');
  check('…in the open drawer on screen', await seen(pc, tileOf(cable.id), 'モバイルバッテリー'));
  await quiet();
  const note = await register(pc, false, 'メモ帳', makePng());
  const b = await arrives(phone, note.id);
  check(`phone: メモ帳 added on the PC shows up without a reload (${b.ms} ms)`, b.ok);
  await reach(phone, true, phone.locator(tileOf(note.id)), 'phone: the メモ帳 tile');
  check('…in the open drawer on screen', await seen(phone, tileOf(note.id), 'メモ帳'));
  check('…with its photo', await photoShown(phone, tileOf(note.id), `/_blob/${note.photo}`));
  const same = await Promise.all([phone, pc].map((p) => p.evaluate(() => window.__sameDocument === true)));
  check('…and neither page reloaded', same.every(Boolean), same);
  await shot(phone, '6-phone-dark');
  await shot(pc, '6-pc-dark');
  await readable(pc, 'PC, dark, drawer');
  await readable(phone, 'phone, dark, drawer');
  await layoutOk(pc, 'PC, drawer');
  cleanRun(app);
}

// 7. Absence: no db → this-device mode, still usable; no assets → no photo controls; canWrite false → read-only.
// Light and dark both readable.
async function scenario7(launch) {
  // 7a. db null: everything is kept on this device, and the page still works end to end.
  {
    const app = await launch({ mock: { db: false } });
    const { page } = app;
    const st = await page.evaluate(() => window.__shimai.getState().storeKind);
    check('db null: the page runs in this-device mode', st === 'local', st);
    check('…and says so', await waitSeen(page, '.notice', 'この端末の中だけに保存しています'));
    check('…offering to make a room', await waitSeen(page, '[data-act="add-room"]', '部屋を作る'));
    await shot(page, '7-local-empty');
    await press(page, false, page.locator('.pv-body [data-act="add-room"]'), '部屋を作る');
    check('部屋を作る makes a room', await toastSeen(page, '部屋を作りました'));
    await editMode(page);
    await addPreset(page, 'chest', { press: (locator, what) => press(page, false, locator, what) });
    must(await until(page, () => window.__shimai.getState().furniture.length === 1), 'the タンス preset added nothing');
    const fid = await page.evaluate(() => window.__shimai.getState().furniture[0].id);
    await viewMode(page);
    check('見る shows the new タンス', await until(page, (f) => window.__shimai.getState().selection.furnitureId === f, fid));
    await sceneReady(page);
    const focus = await sceneInfo(page);
    check('…and the camera goes to it', focus.focusedId === fid && focus.framed === 'piece', focus);
    await framedClear(page, fid, 'the new タンス');
    const cellId = await page.evaluate((id) => {
      const { getState, model } = window.__shimai;
      return model.computeCells(getState().furniture.find((f) => f.id === id)).find((c) => c.kind !== 'void')?.id ?? null;
    }, fid);
    await tap3d(page, false, fid, cellId);
    must(await until(page, (c) => window.__shimai.getState().selection.cellId === c, cellId), 'a click on a drawer of the new タンス did not open it');
    const item = await register(page, false, '電池', makePng());
    check('電池 is stored with a photo kept on this device', !!item.photo, item);
    check('…and its tile shows the photo', await photoShown(page, `.tile[data-id="${item.id}"]`, 'data:image/'));
    await shot(page, '7-local-registered');
    await page.reload();
    await waitForReady(page);
    const after = await page.evaluate(() => {
      const s = window.__shimai.getState();
      return { rooms: s.rooms.length, furniture: s.furniture.length, items: s.items.map((i) => i.name) };
    });
    check('after a reload the room, the タンス and 電池 are still there', after.rooms === 1 && after.furniture === 1 && after.items.includes('電池'), after);
    check('…and the notice too', await waitSeen(page, '.notice', 'この端末の中だけに保存しています'));
    await readable(page, 'local, desktop, light');
    cleanRun(app, 'db null');
  }
  {
    const app = await launch({ mock: null, mobile: true, colorScheme: 'dark' });
    const { page } = app;
    check('no window.claude at all: this-device mode as well', await waitSeen(page, '.notice', 'この端末の中だけに保存しています'));
    check('…with the empty room screen', await waitSeen(page, '[data-act="add-room"]', '部屋を作る'));
    await readable(page, 'local, phone, dark');
    await shot(page, '7-local-phone-dark');
    cleanRun(app, 'no window.claude');
  }

  // 7b. assets null: no photo controls, things can still be registered.
  {
    const app = await launch({ mobile: true, colorScheme: 'dark', mock: { assets: false } });
    const { page } = app;
    await sceneReady(page);
    check('assets null: photo uploads are off', await page.evaluate(() => window.__shimai.getState().canUpload === false));
    await press(page, true, page.locator('.fcard[data-id="f-chest"]'), 'the タンス card');
    await press(page, true, page.locator('.pv-body button.elev-cell[data-c="ch3"]'), '3段目 in the grid');
    must(await waitTitle(page, '3段目'), `3段目 did not open (${await title(page)})`);
    await press(page, true, page.locator('.pv-body [data-act="add-item"]'), 'the ＋ 物を登録 button');
    must(await until(page, () => !!document.querySelector('.modal-layer form.form')), '＋ 物を登録 did not open the form');
    const form = page.locator('.modal-layer form.form');
    check('…the form has no 写真を撮る / 写真を選ぶ', (await form.getByRole('button', { name: /写真を(撮る|選ぶ)/ }).count()) === 0);
    check('…and says why', await waitSeen(page, '.modal-layer .field-note', '写真の追加は編集できる人だけが使えます'));
    check('…across the form, not squeezed into the column of the missing preview', await page.evaluate(() => {
      const side = document.querySelector('.modal-layer .pf-side')?.getBoundingClientRect();
      const row = document.querySelector('.modal-layer .pf-body')?.getBoundingClientRect();
      return !!side && !!row && side.width >= row.width - 1;
    }));
    await readable(page, 'no assets, phone, dark, form');
    await shot(page, '7-noassets-form');
    await typeInto(page, true, form.locator('input.input[type="text"]'), 'マフラー', 'the 名前 field');
    await press(page, true, form.getByRole('button', { name: '登録する', exact: true }), '登録する');
    check('…registering without a photo still works', await toastSeen(page, '登録しました'));
    const item = await itemNamed(page, 'マフラー');
    must(item, 'マフラー was not stored');
    await press(page, true, page.locator(`.tile[data-id="${item.id}"]`), 'the マフラー tile');
    must(await waitTitle(page, 'マフラー'), `the マフラー tile opened ${await title(page)}`);
    check('…and the item screen offers no photo', !(await seen(page, '.item-nophoto')) && !(await seen(page, '.item-photo')));
    cleanRun(app, 'assets null');
  }

  // 7c. canWrite false: read-only notice, no add/edit controls, browsing and search still work.
  for (const [mobile, colorScheme] of [[true, 'light'], [false, 'dark']]) {
    const label = `read-only, ${mobile ? 'phone' : 'desktop'}, ${colorScheme}`;
    const app = await launch({ mobile, colorScheme, mock: { canWrite: false } });
    const { page } = app;
    await sceneReady(page);
    check(`${label}: the read-only notice shows`, await waitSeen(page, '.notice', '閲覧のみ：このページを編集する権限がありません'));
    check(`${label}: no 見る/編集 switch`, !(await seen(page, '.mode-switch')));
    await tap3d(page, mobile, 'f-chest');
    must(await waitTitle(page, 'タンス'), `a tap on タンス opened ${await title(page)}`);
    await tap3d(page, mobile, 'f-chest', 'ch2');
    must(await waitTitle(page, '2段目'), `a tap on 2段目 opened ${await title(page)}`);
    check(`${label}: browsing works and Tシャツ is listed`, await waitSeen(page, '.tile', 'Tシャツ'));
    check(`${label}: no ＋ 物を登録`, !(await seen(page, '[data-act="add-item"]')));
    await shot(page, `7-readonly-${mobile ? 'phone' : 'desktop'}-${colorScheme}-drawer`);
    await press(page, mobile, page.locator('.tile[data-id="i-009"]'), 'the Tシャツ tile');
    must(await waitTitle(page, 'Tシャツ'), `the Tシャツ tile opened ${await title(page)}`);
    check(`${label}: no 編集 / 移動 / 削除 on the item`, !(await seen(page, '.item-actions')) && !(await seen(page, '[data-act="edit-item"]')));
    await readable(page, `${label}, item`);
    await shot(page, `7-readonly-${mobile ? 'phone' : 'desktop'}-${colorScheme}-item`);
    await typeInto(page, mobile, page.locator('#search-input'), '単3', 'the search field');
    check(`${label}: search still works`, await waitSeen(page, '.res-row .res-name', '乾電池（単3）'));
    await readable(page, `${label}, results`);
    cleanRun(app, label);
  }
}

// 8. 360 px phone with reduced motion: no sideways scrolling and nothing over the top bar on any screen; the
// camera jumps instead of flying and the panel does not slide.
async function scenario8(launch) {
  const app = await launch({ mobile: true, viewport: { width: 360, height: 740 }, reducedMotion: 'reduce' });
  const { page } = app;
  await sceneReady(page);
  await layoutOk(page, '360, overview');
  const durations = await page.evaluate(() => [document.getElementById('panel'), document.querySelector('.sheet-handle'), document.querySelector('.topbar-inner')]
    .flatMap((n) => getComputedStyle(n).transitionDuration.split(',').map((v) => parseFloat(v) * (v.trim().endsWith('ms') ? 1 : 1000))));
  check('reduced motion: panel and bar transitions take at most 1 ms', durations.every((v) => v <= 1), durations);

  // The camera, sampled every frame from just before the tap: a flight passes through dozens of poses, a jump
  // through one or two (the second when the sheet's new height re-frames the view).
  await sceneIdle(page);
  const pt = await page.evaluate(() => window.__shimai.scene.debugScreenPoint('f-chest'));
  must(pt && await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName === 'CANVAS', pt), 'タンス is not tappable in 3D');
  const sampling = page.evaluate(async () => {
    const poses = [];
    let focusedAt = -1;
    for (let i = 0; i < 60; i += 1) {
      const info = window.__shimai.scene.debugInfo();
      const c = info.camera;
      const key = [c.x, c.y, c.z, c.tx, c.ty, c.tz].map((v) => v.toFixed(3)).join(',');
      if (poses[poses.length - 1] !== key) poses.push(key);
      if (focusedAt < 0 && info.focusedId === 'f-chest') focusedAt = i;
      await new Promise((r) => requestAnimationFrame(r));
    }
    return { poses, focusedAt };
  });
  await page.touchscreen.tap(pt.x, pt.y);
  const { poses, focusedAt } = await sampling;
  must(focusedAt >= 0 || await until(page, () => window.__shimai.scene.debugInfo().focusedId === 'f-chest'), 'a tap on タンス did not focus it');
  check('reduced motion: the camera jumps to タンス instead of flying', focusedAt >= 0 && focusedAt < 45 && poses.length >= 2 && poses.length <= 4,
    { focusedAt, poses: poses.length });
  await sceneIdle(page);
  await framedClear(page, 'f-chest', '360, タンス');
  await layoutOk(page, '360, furniture');
  await shot(page, '8-360-chest');

  await press(page, true, page.locator('.pv-body button.elev-cell[data-c="ch2"]'), '2段目 in the grid');
  must(await waitTitle(page, '2段目'), `2段目 did not open (${await title(page)})`);
  await layoutOk(page, '360, drawer');
  await press(page, true, page.locator('.tile[data-id="i-009"]'), 'the Tシャツ tile');
  must(await waitTitle(page, 'Tシャツ'), `the Tシャツ tile opened ${await title(page)}`);
  await layoutOk(page, '360, item');
  await shot(page, '8-360-item');
  const panelTop = () => page.evaluate(() => document.getElementById('panel').getBoundingClientRect().top);
  const top0 = await panelTop();
  await press(page, true, page.locator('.sheet-handle'), 'the sheet handle');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const top1 = await panelTop();
  await sleep(300);
  const top2 = await panelTop();
  check('reduced motion: the sheet snaps without sliding', Math.abs(top1 - top0) > 20 && Math.abs(top2 - top1) < 1, { top0, top1, top2 });
  if ((await uiInfo(page)).sheet !== 'full') await press(page, true, page.locator('.sheet-handle'), 'the sheet handle');
  check('the sheet opens fully', await until(page, () => window.__shimai.ui.debugInfo().sheet === 'full'), await uiInfo(page));
  await layoutOk(page, '360, sheet full');
  await shot(page, '8-360-full');

  await press(page, true, page.locator('.item-actions [data-act="move-item"]'), '移動');
  must(await until(page, () => !!document.querySelector('.modal-layer .dialog-move')), '移動 did not open the move dialog');
  await layoutOk(page, '360, move dialog');
  await shot(page, '8-360-move');
  await press(page, true, page.locator('.modal-layer .dialog-move').getByRole('button', { name: 'やめる', exact: true }), 'やめる');
  must(await until(page, () => !document.querySelector('.modal-layer')), 'やめる did not close the move dialog');
  await afterDialog();
  await press(page, true, page.locator('.item-actions [data-act="delete-item"]'), '削除');
  must(await dialogInfo(page), '削除 did not ask first');
  await layoutOk(page, '360, confirm');
  check('やめる keeps the thing', await answer(page, true, 'やめる') && !!(await itemById(page, 'i-009')));
  await afterDialog();
  await press(page, true, page.locator('.item-actions [data-act="edit-item"]'), '編集');
  must(await until(page, () => !!document.querySelector('.modal-layer form.form')), '編集 did not open the form');
  await layoutOk(page, '360, form');
  await shot(page, '8-360-form');
  await press(page, true, page.locator('.modal-layer form.form').getByRole('button', { name: 'キャンセル', exact: true }), 'キャンセル');
  must(await until(page, () => !document.querySelector('.modal-layer')), 'キャンセル did not close the form');

  await typeInto(page, true, page.locator('#search-input'), 'はさみ', 'the search field');
  must(await waitSeen(page, '.res-row', 'ハサミ'), 'はさみ found nothing');
  await layoutOk(page, '360, results');
  await shot(page, '8-360-results');
  await press(page, true, page.locator('.search-clear'), 'the clear (×) button');
  await press(page, true, page.locator('.mode-btn[data-mode="edit"]'), 'the 編集 mode button');
  must(await until(page, () => window.__shimai.getState().mode === 'edit' && window.__shimai.editor?.debugInfo?.().editing), '編集 did not open the editor');
  check('編集 opens on the piece in view (タンス)', await until(page, () => window.__shimai.editor.debugInfo().furnitureId === 'f-chest'),
    await page.evaluate(() => window.__shimai.editor.debugInfo()));
  await settle(page);
  await layoutOk(page, '360, editor piece');
  await press(page, true, page.locator('.ed-back'), 'the editor\'s ‹ サンプルの部屋');
  must(await until(page, () => window.__shimai.editor.debugInfo().view === 'room'), '‹ サンプルの部屋 did not go back to the room');
  await settle(page);
  await layoutOk(page, '360, editor room');
  await press(page, true, page.locator('.ed-frow[data-fid="f-desk"]'), 'the デスク row');
  must(await until(page, () => window.__shimai.editor.debugInfo().furnitureId === 'f-desk'), 'the デスク row did not open it');
  await settle(page);
  await layoutOk(page, '360, editor デスク');
  await readable(page, '360, light, editor');
  await shot(page, '8-360-editor');
  cleanRun(app);
}

// 9. 家具の上に箱を置く (the sample with a 小物ケース on the タンス, plus the テストケース preset that goes on top).
// PC: edit mode → a click on タンス in 3D → この上に置く → テストケース rests on the タンス; dragged with the mouse to
// the floor and back onto the タンス; タンス selected, Shift+← three times carries both boxes 30 cm along; a reload
// keeps it all. Phone: the 小物ケース on the タンス tapped in 3D, then its 2段目 → the drawer opens with 予備の鍵;
// イヤホン registered there and found at タンスの上 › 小物ケース › 2段目; in edit mode 置き場所 床 puts it on the floor.
async function scenario9(launch) {
  const seed = await sampleWithCase();
  const pose = (page, id) => page.evaluate((fid) => window.__shimai.scene.debugPiecePose(fid), id);
  const posed = (page, id, y) => until(page, ([fid, h]) => window.__shimai.scene.debugPiecePose(fid)?.y === h, [id, y]);
  const pieces = (page, ids) => Promise.all(ids.map((id) => pieceById(page, id)));
  const onTop = (page, sid, f) => page.evaluate(([s, x, z]) => {
    const { getState, model } = window.__shimai;
    return model.pointOnTop(getState().furniture.find((g) => g.id === s), x, z);
  }, [sid, f?.x, f?.z]);
  // The stored record of `id` rests on `on` (null: the floor) within 1 cm of (x, z) — a drag snaps to whole cm.
  const storedAt = (page, id, on, x, z) => until(page, ([fid, s, px, pz]) => {
    const f = window.__shimai.getState().furniture.find((g) => g.id === fid);
    return !!f && (f.restsOn ?? null) === s && Math.abs(f.x - px) <= 1 && Math.abs(f.z - pz) <= 1;
  }, [id, on, x, z]);
  const darken = async (page) => {
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    must(await until(page, () => window.__shimai.getState().theme === 'dark'), 'the page did not turn dark');
    await sceneIdle(page);
  };

  // PC 1440×900: この上に置く, drags between the floor and the top, Shift+← carrying both boxes, a reload.
  {
    const app = await launch({ seed, extraPresets: TESTCASE });
    const { page } = app;
    await sceneReady(page);
    await editMode(page);
    await sceneIdle(page);
    await tap3d(page, false, 'f-chest');
    must(await until(page, () => window.__shimai.editor.debugInfo().furnitureId === 'f-chest'
      && !document.querySelector('.ed-furnview')?.closest('[hidden]')), 'a click on タンス in 3D did not open it in the editor');
    const section = page.locator('.ed-furnview .ed-sec', { has: page.locator('.ed-sec-title', { hasText: 'この上に置く' }) });
    check('a click on タンス in 3D opens it, with この上に置く', await section.isVisible());
    const known = await page.evaluate(() => window.__shimai.getState().furniture.map((f) => f.id));
    await press(page, false, section.locator('.ed-preset[data-preset="testcase"]'), 'テストケース under この上に置く');
    must(await until(page, (ids) => window.__shimai.getState().furniture.some((f) => !ids.includes(f.id)), known),
      'この上に置く → テストケース added nothing');
    const tc = await page.evaluate((ids) => window.__shimai.getState().furniture.find((f) => !ids.includes(f.id)).id, known);
    const added = await pieceById(page, tc);
    check('この上に置く → テストケース puts one on the タンス', added?.type === 'testcase' && added.restsOn === 'f-chest'
      && await onTop(page, 'f-chest', added), added);
    check('…selects it', await until(page, (id) => window.__shimai.getState().selection.furnitureId === id, tc), await selection(page));
    check('…with a toast', await toastSeen(page, '「テストケース」を「タンス」の上に追加しました'));
    check('…and the 3D view draws it on the top (y 110)', await posed(page, tc, 110), await pose(page, tc));
    await sceneIdle(page);
    await shot(page, '9-desktop-added');

    await drag3d(page, tc, { x: 45, z: -40, h: 0 });
    check('dragged with the mouse off the top to (45, −40), it stands on the floor there', await storedAt(page, tc, null, 45, -40),
      await pieceById(page, tc));
    check('…drawn on the floor (y 0)', await posed(page, tc, 0), await pose(page, tc));
    await drag3d(page, tc, { x: 20, z: -112.5, h: 110 }, { hold: true });
    check('dragged back over the タンス, it shows on its top while held', (await pose(page, tc))?.y === 110, await pose(page, tc));
    await shot(page, '9-desktop-held');
    await page.mouse.up();
    check('…dropped at (20, −112.5) it rests on the タンス again', await storedAt(page, tc, 'f-chest', 20, -112.5)
      && await onTop(page, 'f-chest', await pieceById(page, tc)), await pieceById(page, tc));
    check('…drawn on its top (y 110)', await posed(page, tc, 110), await pose(page, tc));

    await tap3d(page, false, 'f-chest');
    must(await until(page, () => window.__shimai.editor.debugInfo().furnitureId === 'f-chest'), 'a click on タンス in 3D did not select it');
    const [chest0, case0, tc0] = await pieces(page, ['f-chest', 'f-case', tc]);
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('Shift+ArrowLeft');
    check('Shift+← three times moves タンス 30 cm left', await poll(async () => (await pieceById(page, 'f-chest'))?.x === chest0.x - 30),
      [chest0, await pieceById(page, 'f-chest')]);
    const carried = (a, b) => !!b && b.x === a.x - 30 && b.z === a.z && b.restsOn === 'f-chest';
    const moved = await pieces(page, ['f-chest', 'f-case', tc]);
    check('…and both boxes on it with it, still on its top', carried(case0, moved[1]) && carried(tc0, moved[2]),
      { case0, case1: moved[1], tc0, tc1: moved[2] });
    await sceneIdle(page);
    const drawn = await Promise.all(['f-case', tc].map((id) => pose(page, id)));
    check('…drawn there in 3D, on the top', drawn.every((c, i) => c?.x === moved[i + 1].x && c?.z === moved[i + 1].z && c?.y === 110), drawn);
    await readable(page, 'desktop, light, editor');
    await layoutOk(page, 'desktop, editor');
    await shot(page, '9-desktop-moved');

    await page.reload();
    await waitForReady(page);
    await sceneReady(page);
    const same = (a, b) => !!b && b.x === a.x && b.z === a.z && (b.restsOn ?? null) === (a.restsOn ?? null);
    const reloaded = await pieces(page, ['f-chest', 'f-case', tc]);
    check('after a reload タンス and both boxes are where they were', reloaded.every((f, i) => same(moved[i], f)), { moved, reloaded });
    check('…the boxes drawn on its top', (await posed(page, 'f-case', 110)) && (await posed(page, tc, 110)),
      await Promise.all(['f-case', tc].map((id) => pose(page, id))));
    await darken(page);
    await readable(page, 'desktop, dark, after reload');
    await layoutOk(page, 'desktop, after reload');
    await shot(page, '9-desktop-dark-reloaded');
    cleanRun(app, 'PC');
  }

  // Phone 390×844: the box tapped open in 3D, a thing registered in it and found, then 置き場所 床.
  {
    const app = await launch({ mobile: true, seed });
    const { page } = app;
    await sceneReady(page);
    // As for any piece, the first tap brings the 小物ケース into view and the next one opens the drawer tapped.
    await tap3d(page, true, 'f-case', 'cs2');
    check('tapping the 小物ケース on the タンス in 3D selects it', await until(page, () => window.__shimai.getState().selection.furnitureId === 'f-case'),
      await selection(page));
    check('…and the panel shows 小物ケース', await waitTitle(page, '小物ケース'), await title(page));
    await sceneIdle(page);
    await tap3d(page, true, 'f-case', 'cs2');
    check('tapping its 2段目 in 3D selects that drawer', await until(page, () => window.__shimai.getState().selection.cellId === 'cs2'),
      await selection(page));
    check('…the panel shows 2段目', await waitTitle(page, '2段目'), await title(page));
    await sceneIdle(page);
    check('…the drawer opens', (await sceneInfo(page)).openCellId === 'cs2', await sceneInfo(page));
    check('…and the list shows 予備の鍵', await waitSeen(page, '.tile', '予備の鍵'));
    const crumbs = await page.evaluate(() => [...document.querySelectorAll('.crumbs .crumb')].map((n) => n.textContent));
    check('…under サンプルの部屋 › タンスの上 › 小物ケース', crumbs.join('|') === 'サンプルの部屋|タンスの上|小物ケース', crumbs);
    await framedClear(page, 'f-case', '小物ケース, drawer open');
    await shot(page, '9-phone-drawer');

    const ear = await register(page, true, 'イヤホン');
    check('イヤホン is stored in 小物ケース › 2段目', ear.furnitureId === 'f-case' && ear.cellId === 'cs2', ear);
    await typeInto(page, true, page.locator('#search-input'), 'イヤホン', 'the search field');
    check('searching イヤホン lists it', await waitSeen(page, '.res-row .res-name', 'イヤホン'));
    const rows = await page.evaluate(() => [...document.querySelectorAll('.res-row')].filter((n) => n.getClientRects().length)
      .map((n) => ({ name: n.querySelector('.res-name').textContent, place: n.querySelector('.res-loc').textContent })));
    check('…at タンスの上 › 小物ケース › 2段目', rows.some((r) => r.name === 'イヤホン' && r.place === 'タンスの上 › 小物ケース › 2段目'), rows);
    await layoutOk(page, 'phone, results');
    await shot(page, '9-phone-results');
    await press(page, true, page.locator('.search-clear'), 'the clear (×) button');
    must(await waitTitle(page, '2段目'), `clearing the search went to ${await title(page)}`);

    await press(page, true, page.locator('.mode-btn[data-mode="edit"]'), 'the 編集 mode button');
    must(await until(page, () => window.__shimai.getState().mode === 'edit' && window.__shimai.editor?.debugInfo?.().editing), '編集 did not open the editor');
    check('編集 opens on the 小物ケース', await until(page, () => window.__shimai.editor.debugInfo().furnitureId === 'f-case'),
      await page.evaluate(() => window.__shimai.editor.debugInfo()));
    const place = page.locator('.ed-furnview .ed-basics').getByLabel('置き場所', { exact: true });
    const shown = await place.evaluate((s) => s.selectedOptions[0]?.textContent ?? '');
    check('…its 置き場所 shows タンスの上', shown === 'タンスの上', shown);
    await press(page, true, place, 'the 置き場所 select');
    await place.selectOption({ label: '床' });
    check('置き場所 床 puts the 小物ケース on the floor', await until(page, () =>
      window.__shimai.getState().furniture.find((f) => f.id === 'f-case')?.restsOn === null), await pieceById(page, 'f-case'));
    check('…with a toast', await toastSeen(page, '「小物ケース」を床に置きました'));
    check('…and the 3D view draws it on the floor (y 0)', await posed(page, 'f-case', 0), await pose(page, 'f-case'));
    await sceneIdle(page);
    await readable(page, 'phone, light, editor');
    await layoutOk(page, 'phone, editor');
    await shot(page, '9-phone-floor');
    // The sheet half down, so that the 3D view shows the 小物ケース on the floor in front of the タンス.
    await page.evaluate(() => window.__shimai.ui.setSheet('half'));
    await sceneIdle(page);
    await layoutOk(page, 'phone, editor, sheet half open');
    await shot(page, '9-phone-floor-3d');
    await darken(page);
    await readable(page, 'phone, dark, editor');
    await shot(page, '9-phone-dark-floor-3d');
    cleanRun(app, 'phone');
  }
}

// ------------------------------------------------------------- 続けて登録・印・バックアップ (scenarios 10–12)

const FORM = '.modal-layer:not(.is-closing) form.form';
const LEND = '.modal-layer:not(.is-closing) .dialog-lend';
const CSV_HEADER = '名前,部屋,家具,場所（段）,メモ,状態,貸した相手,日付,写真の有無,登録日';
const NOT_BACKUP = 'しまいどころのバックアップではないため、読み込めませんでした。';

// A person looks before tapping again where something has just changed: a tap on a 状態 button within half a second of
// the buttons changing (or on a dialog's backdrop right after it opened) is taken for the end of a double tap.
const look = () => sleep(600);

// Today in the page's own time zone (Asia/Tokyo, see test/browser.mjs): M/D, YYYY-MM-DD, YYYY/MM/DD and 12:00 of it.
const pageDay = (page) => page.evaluate(() => {
  const d = new Date();
  const two = (n) => String(n).padStart(2, '0');
  return {
    md: `${d.getMonth() + 1}/${d.getDate()}`,
    iso: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`,
    ymd: `${d.getFullYear()}/${two(d.getMonth() + 1)}/${two(d.getDate())}`,
    noon: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).getTime(),
  };
});

// The open item form as a person sees it: title, name, the 続けて登録 chip and line, footer buttons, place, photo, focus.
const formState = (page) => page.evaluate((sel) => {
  const f = document.querySelector(sel);
  if (!f) return null;
  const vis = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
  const name = f.querySelector('input.input[type="text"]');
  const chip = f.querySelector('.form-run-chip');
  const buttons = [...f.querySelectorAll('.form-foot button')].filter(vis);
  const tops = buttons.map((b) => b.getBoundingClientRect().top);
  return {
    title: f.querySelector('.form-title')?.textContent ?? '',
    name: name?.value ?? null,
    focused: !!name && document.activeElement === name,
    chip: vis(chip) ? chip.textContent : null,
    line: f.querySelector('.form-run-text')?.textContent ?? '',
    buttons: buttons.map((b) => b.textContent.trim()).join(' · '),
    oneRow: tops.length > 1 && tops.every((t) => Math.abs(t - tops[0]) < 1),
    place: [...f.querySelectorAll('.place select')].map((s) => s.value).join(' / '),
    photo: f.querySelector('.pf-preview')?.dataset.state ?? null,
    saving: f.classList.contains('is-saving'),
  };
}, FORM);

// The 状態 block of the item screen.
const statusState = (page) => page.evaluate(() => {
  const vis = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
  const b = document.querySelector('[data-screen="item"] .item-status');
  if (!vis(b)) return { shown: false };
  const chip = b.querySelector('.chip-mark');
  return {
    shown: true, status: b.dataset.status ?? null, caption: b.querySelector('.status-caption')?.textContent ?? '',
    chip: vis(chip) ? chip.textContent : '', text: vis(b.querySelector('.status-text')) ? b.querySelector('.status-text').textContent : '',
    buttons: [...b.querySelectorAll('.btn')].filter(vis).map((n) => n.textContent.trim()).join(' · '),
  };
});

// The open lend dialog.
const lendState = (page) => page.evaluate((sel) => {
  const d = document.querySelector(sel);
  if (!d) return null;
  const vis = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
  const who = d.querySelector('input[type="text"]');
  const day = d.querySelector('input[type="date"]');
  return {
    title: d.querySelector('.dialog-title')?.textContent ?? '', labels: [...d.querySelectorAll('label')].map((l) => l.textContent).join(' · '),
    who: who?.value ?? null, placeholder: who?.placeholder ?? null, day: day?.value ?? null, max: day?.max ?? null,
    buttons: [...d.querySelectorAll('.btn')].filter(vis).map((n) => n.textContent.trim()).join(' · '),
  };
}, LEND);

// The search results on show: id, name, place and the mark line (empty while the thing is put away).
const resultRows = (page) => page.evaluate(() => [...document.querySelectorAll('[data-screen="results"] .res-row')]
  .filter((n) => n.getClientRects().length && !n.closest('[hidden]')).map((n) => {
    const line = n.querySelector('.res-status');
    return {
      id: n.dataset.id, name: n.querySelector('.res-name').textContent, place: n.querySelector('.res-loc').textContent,
      mark: line && !line.closest('[hidden]') ? line.textContent.trim() : '',
    };
  }));

// The overview's 出ている物: its title and count, rows, and the sections before and after it.
const outState = (page) => page.evaluate(() => {
  const vis = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
  const sec = document.querySelector('[data-screen="overview"] .sec-out');
  if (!vis(sec)) return { shown: false };
  const prev = sec.previousElementSibling;
  const next = sec.nextElementSibling;
  return {
    shown: true, title: sec.querySelector('.sec-title')?.firstChild?.textContent ?? '', count: sec.querySelector('.sec-count')?.textContent ?? '',
    rows: [...sec.querySelectorAll('.row')].filter(vis).map((r) => ({ id: r.dataset.id, name: r.querySelector('.row-name')?.textContent, sub: r.querySelector('.row-sub')?.textContent })),
    after: prev?.querySelector('.fcards') ? '家具' : String(prev?.className ?? ''),
    before: next?.querySelector('.tiles') ? '最近しまった物' : String(next?.className ?? ''),
  };
});

const toastsGone = (page) => until(page, () => !document.querySelector('#toast-root .toast'), null, 8000);

// Presses a button that opens the browser's file chooser (バックアップから戻す) and picks `file` there.
async function chooseFile(page, mobile, locator, file, what) {
  const chooser = page.waitForEvent('filechooser', { timeout: 6000 });
  await press(page, mobile, locator, what);
  try {
    await (await chooser).setFiles(file);
  } catch (err) {
    throw new Error(`${what} did not open a file chooser: ${String(err.message).split('\n')[0]}`);
  }
}

// 10. 続けて登録 (phone): three things without photos registered into タンス › 2段目 one after another with 登録して次へ.
// The form stays open, empty and in the same place, the name field keeps the focus (so the keyboard stays up) and the
// chip counts 続けて登録中：2個目, 3個目, 4個目; 閉じる then closes it with one toast, and the drawer lists all three.
async function scenario10(launch) {
  const app = await launch({ mobile: true });
  const { page } = app;
  await sceneReady(page);
  await press(page, true, page.locator('.fcard[data-id="f-chest"]'), 'the タンス card');
  must(await waitTitle(page, 'タンス'), `the タンス card opened ${await title(page)}`);
  await press(page, true, page.locator('.pv-body button.elev-cell[data-c="ch2"]'), '2段目 in the grid');
  must(await waitTitle(page, '2段目'), `2段目 in the grid opened ${await title(page)}`);
  const known = new Set(await itemIds(page));

  await press(page, true, page.locator('.pv-body [data-act="add-item"]'), 'the ＋ 物を登録 button');
  must(await until(page, (sel) => !!document.querySelector(sel), FORM), '＋ 物を登録 did not open the form');
  const form = page.locator(FORM);
  const nameField = form.locator('input.input[type="text"]');
  let f = await formState(page);
  check('the form 物を登録 starts at タンス › 2段目', f.title === '物を登録' && f.place === 'f-chest / ch2', f);
  check('…its footer: キャンセル · 登録して次へ · 登録する, in one row', f.buttons === 'キャンセル · 登録して次へ · 登録する' && f.oneRow, f);
  check('…no photo chosen, and none needed', f.photo === 'empty' && f.chip === null, f);
  await layoutOk(page, 'phone, 物を登録');
  await shot(page, '10-phone-form');

  const names = ['手袋', 'マフラー', 'ニット帽'];
  for (const [i, name] of names.entries()) {
    await typeInto(page, true, nameField, name, 'the 名前 field');
    const t0 = Date.now();
    await press(page, true, form.getByRole('button', { name: '登録して次へ', exact: true }), '登録して次へ');
    const chip = `続けて登録中：${i + 2}個目`;
    const next = await until(page, ([sel, c]) => {
      const fm = document.querySelector(sel);
      return !!fm && !fm.classList.contains('is-saving') && fm.querySelector('.form-run-chip')?.textContent === c
        && fm.querySelector('input.input[type="text"]').value === '';
    }, [FORM, chip], 10000);
    f = await formState(page);
    must(next, `${name}: 登録して次へ did not make the form ready for the next thing: ${JSON.stringify(f ?? await pageNotes(page))}`);
    check(`${name}: 登録して次へ keeps the form open and empties it, chip ${chip} (${Date.now() - t0} ms)`, f.chip === chip && f.name === '', f);
    check(`…the line 「${name}」を登録しました`, f.line === `「${name}」を登録しました`, f.line);
    check('…the name field keeps the focus, so the keyboard stays up', f.focused, f);
    check('…still at タンス › 2段目, still no photo', f.place === 'f-chest / ch2' && f.photo === 'empty', f);
    const item = await itemNamed(page, name);
    check(`…${name} is stored in タンス › 2段目, without a photo`, item?.furnitureId === 'f-chest' && item.cellId === 'ch2' && item.photo === null, item);
    if (i === 0) {
      check('…and キャンセル now reads 閉じる', f.buttons === '閉じる · 登録して次へ · 登録する', f.buttons);
      await shot(page, '10-phone-second');
    }
  }
  check('no toast while the form stays open', !(await page.evaluate(() => !!document.querySelector('#toast-root .toast'))), await pageNotes(page));
  await readable(page, 'phone, light, 続けて登録');
  await layoutOk(page, 'phone, 続けて登録');
  await shot(page, '10-phone-fourth');

  await press(page, true, page.locator(`${FORM} .form-foot`).getByRole('button', { name: '閉じる', exact: true }), '閉じる');
  check('閉じる closes the empty form without asking anything', await until(page, () => !document.querySelector('.modal-layer')), await pageNotes(page));
  check('…with one toast: 3個を登録しました', await toastSeen(page, '3個を登録しました'), await pageNotes(page));
  check('…back on タンス › 2段目', await waitTitle(page, '2段目'), await title(page));
  const fresh = await page.evaluate((ids) => window.__shimai.getState().items.filter((i) => !ids.includes(i.id))
    .map((i) => `${i.name} ${i.furnitureId}/${i.cellId}${i.photo ? ' +photo' : ''}`).sort(), [...known]);
  check('exactly the three things were stored, all there, none with a photo',
    fresh.join(', ') === ['ニット帽', 'マフラー', '手袋'].map((n) => `${n} f-chest/ch2`).sort().join(', '), fresh);
  const tiles = await page.evaluate(() => [...document.querySelectorAll('[data-screen="cell"] .tile .tile-name')].map((n) => n.textContent));
  check('the drawer lists them first, newest first, then Tシャツ', tiles.join(' · ') === 'ニット帽 · マフラー · 手袋 · Tシャツ', tiles);
  check('…counting しまった物 4個', await page.evaluate(() => document.querySelector('[data-screen="cell"] .meta-count')?.textContent) === 'しまった物 4個');
  await toastsGone(page);
  for (const name of names) {
    await reach(page, true, page.locator('[data-screen="cell"] .tile', { hasText: name }), `the ${name} tile`);
    check(`…the ${name} tile is on screen`, await seen(page, '[data-screen="cell"] .tile', name));
  }
  await layoutOk(page, 'phone, drawer after 続けて登録');
  await shot(page, '10-phone-list');
  cleanRun(app);
}

// 11. 貸し出し中 (phone, dark): Tシャツ lent to 田中さん from its item screen (today); found again by 田中 and by 貸し出し中
// with the mark on its result row, and listed under 出ている物 on the overview; しまった there clears the mark, and with
// it the row and both finds.
async function scenario11(launch) {
  const app = await launch({ mobile: true, colorScheme: 'dark' });
  const { page } = app;
  await sceneReady(page);
  const day = await pageDay(page);
  const lentLine = `貸し出し中・田中さん・${day.md}から`;
  check('the overview has no 出ている物 while nothing is out', !(await outState(page)).shown, await outState(page));

  await press(page, true, page.locator('.fcard[data-id="f-chest"]'), 'the タンス card');
  must(await waitTitle(page, 'タンス'), `the タンス card opened ${await title(page)}`);
  await press(page, true, page.locator('.pv-body button.elev-cell[data-c="ch2"]'), '2段目 in the grid');
  must(await waitTitle(page, '2段目'), `2段目 in the grid opened ${await title(page)}`);
  await press(page, true, page.locator('.tile[data-id="i-009"]'), 'the Tシャツ tile');
  must(await waitTitle(page, 'Tシャツ'), `the Tシャツ tile opened ${await title(page)}`);
  let b = await statusState(page);
  check('Tシャツ: 状態 しまってある, with 使用中にする and 貸し出し中にする', b.shown && b.caption === '状態' && b.text === 'しまってある'
    && b.chip === '' && b.buttons === '使用中にする · 貸し出し中にする', b);

  await press(page, true, page.locator('[data-act="mark-lent"]'), '貸し出し中にする');
  must(await until(page, (sel) => !!document.querySelector(sel), LEND), '貸し出し中にする did not open the lend dialog');
  const d = await lendState(page);
  check('…the dialog 「Tシャツ」を貸し出し中にする', d.title === '「Tシャツ」を貸し出し中にする', d);
  check(`…相手の名前（任意） empty (例：田中さん), 貸した日 today (${day.iso}) at the latest`, d.labels === '相手の名前（任意） · 貸した日'
    && d.who === '' && d.placeholder === '例：田中さん' && d.day === day.iso && d.max === day.iso, d);
  check('…buttons やめる · 貸し出し中にする', d.buttons === 'やめる · 貸し出し中にする', d);
  const dialog = page.locator(LEND);
  await typeInto(page, true, dialog.locator('input[type="text"]'), '田中さん', 'the 相手の名前 field');
  await layoutOk(page, 'phone, lend dialog');
  await readable(page, 'phone, dark, lend dialog');
  await shot(page, '11-phone-dark-lend');
  await press(page, true, dialog.getByRole('button', { name: '貸し出し中にする', exact: true }), '貸し出し中にする in the dialog');
  check('a toast says 貸し出し中にしました', await toastSeen(page, '貸し出し中にしました'), await pageNotes(page));
  check('…the dialog closes', await until(page, () => !document.querySelector('.dialog-lend')), await pageNotes(page));
  const lent = await poll(async () => (await statusState(page)).status === 'lent');
  b = await statusState(page);
  check(`…the 状態 block: 貸し出し中, 田中さん・${day.md}から, with しまった and 変更`, lent && b.chip === '貸し出し中'
    && b.text === `田中さん・${day.md}から` && b.buttons === 'しまった · 変更', b);
  let it = await itemById(page, 'i-009');
  check('…stored: lent to 田中さん since today 12:00, no longer a サンプル', it?.status === 'lent' && it.lentTo === '田中さん'
    && it.statusSince === day.noon && it.sample === false, it);
  await readable(page, 'phone, dark, lent');
  await shot(page, '11-phone-dark-lent');

  // Found by the person's name and by the mark.
  const input = page.locator('#search-input');
  await typeInto(page, true, input, '田中', 'the search field');
  check('searching 田中 lists Tシャツ', await waitSeen(page, '.res-row .res-name', 'Tシャツ'));
  let rows = await resultRows(page);
  check(`…its only result, at タンス › 2段目, with the line ${lentLine}`, rows.length === 1 && rows[0].id === 'i-009'
    && rows[0].place === 'タンス › 2段目' && rows[0].mark === lentLine, rows);
  await readable(page, 'phone, dark, results');
  await layoutOk(page, 'phone, results');
  await shot(page, '11-phone-dark-tanaka');
  await press(page, true, page.locator('.res-row[data-id="i-009"]'), 'the Tシャツ result');
  check('the result opens Tシャツ', await waitTitle(page, 'Tシャツ'), await title(page));
  await press(page, true, input, 'the search field');
  await press(page, true, page.locator('.search-clear'), 'the clear (×) button');
  check('clearing the search keeps Tシャツ', await waitTitle(page, 'Tシャツ'), await title(page));
  await typeInto(page, true, input, '貸し出し中', 'the search field');
  check('searching 貸し出し中 lists Tシャツ', await waitSeen(page, '.res-row .res-name', 'Tシャツ'));
  rows = await resultRows(page);
  check('…the one thing lent out, with its line', rows.length === 1 && rows[0].id === 'i-009' && rows[0].mark === lentLine, rows);
  await shot(page, '11-phone-dark-lent-search');
  await press(page, true, page.locator('.search-clear'), 'the clear (×) button');
  check('clearing it goes back to Tシャツ', await waitTitle(page, 'Tシャツ'), await title(page));

  // 出ている物 on the overview.
  await press(page, true, page.locator('.crumbs .crumb[data-act="room"]'), 'the サンプルの部屋 crumb');
  must(await waitTitle(page, 'サンプルの部屋'), `the room crumb opened ${await title(page)}`);
  const out = await outState(page);
  check('the overview shows 出ている物 (1) between 家具 and 最近しまった物', out.shown && out.title === '出ている物' && out.count === '1'
    && out.after === '家具' && out.before === '最近しまった物', out);
  check(`…its row: Tシャツ, ${lentLine}`, out.rows?.length === 1 && out.rows[0].id === 'i-009' && out.rows[0].name === 'Tシャツ'
    && out.rows[0].sub === lentLine, out.rows);
  const row = page.locator('[data-screen="overview"] .sec-out .row[data-id="i-009"]');
  await reach(page, true, row, 'the Tシャツ row of 出ている物');
  check('…on screen', await seen(page, '[data-screen="overview"] .sec-out .row', 'Tシャツ'));
  await readable(page, 'phone, dark, 出ている物');
  await layoutOk(page, 'phone, 出ている物');
  await shot(page, '11-phone-dark-out');
  await press(page, true, row, 'the Tシャツ row of 出ている物');
  must(await waitTitle(page, 'Tシャツ'), `the 出ている物 row opened ${await title(page)}`);

  // しまった: the mark goes, everywhere.
  await look();
  await press(page, true, page.locator('[data-act="mark-stored"]'), 'しまった');
  check('しまった → a toast says しまってある状態に戻しました', await toastSeen(page, 'しまってある状態に戻しました'), await pageNotes(page));
  const stored = await poll(async () => (await statusState(page)).status === 'none');
  b = await statusState(page);
  check('…the 状態 block reads しまってある again, with both buttons', stored && b.chip === '' && b.text === 'しまってある'
    && b.buttons === '使用中にする · 貸し出し中にする', b);
  it = await itemById(page, 'i-009');
  check('…stored: no mark, no one, no day', it?.status === null && it.lentTo === '' && it.statusSince === 0, it);
  await shot(page, '11-phone-dark-stored');
  await press(page, true, page.locator('.crumbs .crumb[data-act="room"]'), 'the サンプルの部屋 crumb');
  must(await waitTitle(page, 'サンプルの部屋'), `the room crumb opened ${await title(page)}`);
  check('…出ている物 is gone from the overview', !(await outState(page)).shown, await outState(page));
  for (const q of ['田中', '貸し出し中']) {
    await typeInto(page, true, input, q, 'the search field');
    check(`…and searching ${q} finds nothing now`, await waitSeen(page, '[data-screen="results"] .empty-title', '見つかりませんでした')
      && (await resultRows(page)).length === 0, await resultRows(page));
    await press(page, true, page.locator('.search-clear'), 'the clear (×) button');
    must(await waitTitle(page, 'サンプルの部屋'), `clearing the search went to ${await title(page)}`);
  }
  cleanRun(app);
}

// The sample room plus a 寝室 with one shelf (棚) and one thing in it (読みかけの本).
async function sampleWithBedroom() {
  const seed = structuredClone(await loadSample());
  const t = 1793368900000;
  seed.rooms['room-bed'] = { name: '寝室', width: 300, depth: 240, height: 240, floor: 'gray', wall: '#e6e3dc', order: 1, createdAt: t, updatedAt: t };
  seed.furniture['f-shelf'] = {
    roomId: 'room-bed', name: '棚', type: 'colorbox', x: 0, z: -100, rotation: 0, width: 42, depth: 29, height: 88, color: '#f2f1ec',
    layout: { rows: ['sh1', 'sh2', 'sh3'].map((id) => ({ h: 1, cells: [{ id, kind: 'shelf', w: 1 }] })) },
    createdAt: t, updatedAt: t,
  };
  seed.items['i-bed-1'] = { roomId: 'room-bed', furnitureId: 'f-shelf', cellId: 'sh1', name: '読みかけの本', note: '', photo: null, createdAt: t + 1000, updatedAt: t + 1000 };
  return seed;
}

// 12. 書き出しとバックアップ (desktop): the sample room plus a 寝室. 物の一覧を書き出す saves the CSV (BOM, header, a row as
// Excel shows it); バックアップを保存 saves the ZIP. Then the タンス goes with its things (水着 and its photo among them),
// the 寝室 with its shelf and book, and ハサミ on its own, and a new thing is added. バックアップから戻す with the ZIP
// asks first (when, and how many), then puts every record back as it was — 水着 with its photo, byte for byte — and
// keeps the new thing; a PNG chosen instead is refused.
async function scenario12(launch) {
  const app = await launch({ seed: await sampleWithBedroom() });
  const { page } = app;
  await sceneReady(page);
  must(await until(page, () => window.__shimai.getState().canDownload === true), 'this page cannot save files (no downloads)');
  const day = await pageDay(page);
  const saved = () => page.evaluate(() => window.__mockClaude.saved());
  const toOverview = async () => {
    await press(page, false, page.locator('.crumbs .crumb[data-act="room"]'), 'the サンプルの部屋 crumb');
    must(await waitTitle(page, 'サンプルの部屋'), `the room crumb opened ${await title(page)}`);
  };

  // 水着 with a photo, in タンス › 2段目.
  await press(page, false, page.locator('.fcard[data-id="f-chest"]'), 'the タンス card');
  must(await waitTitle(page, 'タンス'), `the タンス card opened ${await title(page)}`);
  await press(page, false, page.locator('.pv-body button.elev-cell[data-c="ch2"]'), '2段目 in the grid');
  must(await waitTitle(page, '2段目'), `2段目 in the grid opened ${await title(page)}`);
  const suit = await register(page, false, '水着', await makeJpeg(page));
  must(!!suit.photo, `水着 was stored without its photo: ${JSON.stringify(suit)}`);
  const photo = await httpGet(new URL(`/_blob/${suit.photo}`, app.url));
  must(photo.status === 200 && photo.body.length > 1000, `the photo of 水着 is not served (${photo.status})`);

  // The データ section ends the overview.
  await toOverview();
  const btn = (key) => page.locator(`[data-screen="overview"] .data-btn[data-data="${key}"]`);
  await reach(page, false, btn('restore'), 'バックアップから戻す');
  const data = await page.evaluate(() => {
    const vis = (n) => !!n && n.getClientRects().length > 0 && !n.closest('[hidden]');
    const sec = document.querySelector('[data-screen="overview"] .data-sec');
    return {
      last: !!sec && sec.parentElement.lastElementChild === sec, title: sec?.querySelector('.sec-title')?.textContent ?? '',
      buttons: [...(sec?.querySelectorAll('.data-btn') ?? [])].filter(vis).map((b) => b.querySelector('.data-btn-label').textContent).join(' · '),
    };
  });
  check('the overview ends with データ: 物の一覧を書き出す · バックアップを保存 · バックアップから戻す', data.last && data.title === 'データ'
    && data.buttons === '物の一覧を書き出す · バックアップを保存 · バックアップから戻す', data);
  check('…on screen', await seen(page, '[data-screen="overview"] .data-btn', 'バックアップから戻す'));
  await readable(page, 'desktop, light, データ');
  await shot(page, '12-desktop-data');

  // 物の一覧 (CSV).
  await press(page, false, btn('csv'), '物の一覧を書き出す');
  check('物の一覧を書き出す → a toast says 物の一覧を保存しました', await toastSeen(page, '物の一覧を保存しました'), await pageNotes(page));
  let files = await saved();
  check(`…one file saved: しまいどころ_物の一覧_${day.iso}.csv, text/csv`, files.length === 1
    && files[0].filename === `しまいどころ_物の一覧_${day.iso}.csv` && files[0].type === 'text/csv', files);
  const csv = await page.evaluate(() => window.__mockClaude.savedText(0)) ?? '';
  const lines = csv.split('\r\n');
  check('…UTF-8 with a BOM first (Excel keeps the Japanese), then the header', csv.startsWith(`﻿${CSV_HEADER}\r\n`), csv.slice(0, 80));
  check('…a line for every thing of both rooms (29), each ending in CRLF', lines.length === 31 && lines.at(-1) === ''
    && !csv.replace(/\r\n/g, '').includes('\n'), lines.length);
  const shirtDay = await page.evaluate(() => {
    const d = new Date(window.__shimai.getState().items.find((i) => i.id === 'i-009').createdAt);
    return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
  });
  const shirtRow = `Tシャツ,サンプルの部屋,タンス,2段目,,しまってある,,,なし,${shirtDay}`;
  check(`…the row ${shirtRow}`, lines.includes(shirtRow), lines.filter((l) => l.startsWith('Tシャツ')));
  check(`…水着 with 写真の有無 あり, registered today`, lines.includes(`水着,サンプルの部屋,タンス,2段目,,しまってある,,,あり,${day.ymd}`),
    lines.filter((l) => l.startsWith('水着')));
  check('…and the book in the 寝室', lines.some((l) => l.startsWith('読みかけの本,寝室,棚,1段目,,しまってある,')), lines.filter((l) => l.startsWith('読みかけの本')));

  // バックアップを保存 (ZIP).
  await press(page, false, btn('backup'), 'バックアップを保存');
  check('バックアップを保存 → a toast says バックアップを保存しました', await toastSeen(page, 'バックアップを保存しました'), await pageNotes(page));
  files = await saved();
  check(`…a second file: しまいどころ_バックアップ_${day.iso}.zip, application/zip`, files.length === 2
    && files[1].filename === `しまいどころ_バックアップ_${day.iso}.zip` && files[1].type === 'application/zip', files);
  const zip = Buffer.from(await page.evaluate(() => window.__mockClaude.savedBase64(1)) ?? '', 'base64');
  const backup = await parseBackup(zip);
  const counts = backup.manifest.counts;
  check('…a backup of both rooms: 部屋2・家具7・物29・写真1', JSON.stringify(counts)
    === JSON.stringify({ rooms: 2, furniture: 7, items: 29, templates: 0, photos: 1 }), counts);
  const zipped = backup.photos.get(suit.photo);
  check('…holding the photo of 水着, byte for byte', !!zipped && Buffer.from(await zipped.arrayBuffer()).equals(photo.body), zipped?.size ?? null);

  // After the backup: the タンス goes with what is in it, the 寝室 with its shelf and book, ハサミ on its own.
  const inChest = await page.evaluate(() => window.__shimai.getState().items.filter((i) => i.furnitureId === 'f-chest').map((i) => i.id));
  await editMode(page);
  await pickPiece(page, 'f-chest');
  await press(page, false, page.locator('.ed-furnview [data-act="delete"]'), 'the 削除 button');
  let dlg = await dialogInfo(page);
  check(`deleting the タンス asks what to do with the ${inChest.length} things in it`, !!dlg?.buttons.includes('中の物も削除'), dlg);
  must(await answer(page, false, '中の物も削除'), '中の物も削除 did not close the dialog');
  check(`…中の物も削除 removes the タンス and all ${inChest.length} things in it`, await until(page, (ids) => {
    const s = window.__shimai.getState();
    return !s.furniture.some((x) => x.id === 'f-chest') && !s.items.some((i) => ids.includes(i.id));
  }, inChest), inChest);
  check('…and the photo of 水着', await poll(() => !app.server.blobs.has(suit.photo)), suit.photo);
  if (await page.evaluate(() => window.__shimai.editor.debugInfo().view !== 'room')) {
    await press(page, false, page.locator('.ed-back'), 'the editor\'s ‹ サンプルの部屋');
  }
  must(await until(page, () => window.__shimai.editor.debugInfo().view === 'room'), 'the editor did not go back to the room');
  await page.locator('.ed-roomview .ed-title-overlay').selectOption('room-bed'); // the room title's own menu
  must(await until(page, () => window.__shimai.getState().roomId === 'room-bed'), 'the room menu did not switch to the 寝室');
  await press(page, false, page.locator('.ed-roomview [data-act="edit-part"] [data-value="room"]'), 'the 部屋 switch');
  await press(page, false, page.locator('.ed-roomview [data-act="delete-room"]'), 'この部屋を削除');
  dlg = await dialogInfo(page);
  check('deleting the 寝室 says its shelf and book go with it', dlg?.title === '「寝室」を削除しますか？'
    && dlg.text.includes('家具1個') && dlg.text.includes('しまってある物1個'), dlg);
  must(await answer(page, false, '削除する'), '削除する did not close the dialog');
  check('…the 寝室 is deleted with its shelf and book', await until(page, () => {
    const s = window.__shimai.getState();
    return s.rooms.length === 1 && !s.furniture.some((x) => x.id === 'f-shelf') && !s.items.some((i) => i.id === 'i-bed-1');
  }));
  check('…and the サンプルの部屋 is on show', await until(page, () => window.__shimai.getState().roomId === 'sample-room'));
  await viewMode(page);
  must(await waitTitle(page, 'サンプルの部屋'), `見る showed ${await title(page)}`);
  await press(page, false, page.locator('.fcard[data-id="f-desk"]'), 'the デスク card');
  must(await waitTitle(page, 'デスク'), `the デスク card opened ${await title(page)}`);
  await press(page, false, page.locator('.pv-body button.elev-cell[data-c="dk1"]'), 'センター引き出し in the grid');
  must(await waitTitle(page, 'センター引き出し'), `センター引き出し opened ${await title(page)}`);
  await press(page, false, page.locator('.tile[data-id="i-017"]'), 'the ハサミ tile');
  must(await waitTitle(page, 'ハサミ'), `the ハサミ tile opened ${await title(page)}`);
  await press(page, false, page.locator('.item-actions [data-act="delete-item"]'), '削除');
  dlg = await dialogInfo(page);
  check('deleting ハサミ asks first', dlg?.title === '「ハサミ」を削除しますか？', dlg);
  must(await answer(page, false, '削除する'), '削除する did not close the dialog');
  check('…ハサミ is gone', await until(page, () => !window.__shimai.getState().items.some((i) => i.id === 'i-017')));
  must(await waitTitle(page, 'センター引き出し'), `deleting ハサミ went to ${await title(page)}`);
  const bulb = await register(page, false, '新しい電球');
  check('新しい電球, added after the backup, is stored in デスク › センター引き出し', bulb.furnitureId === 'f-desk' && bulb.cellId === 'dk1', bulb);
  await toOverview();
  check('the overview lists 5 pieces, no タンス', await until(page, () => document.querySelectorAll('[data-screen="overview"] .fcard').length === 5
    && !document.querySelector('.fcard[data-id="f-chest"]')));
  await sceneIdle(page);
  check('…and so does the 3D room', (await sceneInfo(page)).furnitureCount === 5, await sceneInfo(page));
  await shot(page, '12-desktop-deleted');

  // バックアップから戻す: the confirm, then everything back.
  await chooseFile(page, false, btn('restore'), { name: files[1].filename, mimeType: 'application/zip', buffer: zip }, 'バックアップから戻す');
  check('バックアップから戻す → the ZIP → バックアップから戻しますか？', (await dialogInfo(page))?.title === 'バックアップから戻しますか？', await pageNotes(page));
  dlg = await dialogInfo(page);
  const when = await page.evaluate((ms) => {
    const t = new Date(ms);
    return `${t.getFullYear()}年${t.getMonth() + 1}月${t.getDate()}日 ${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`;
  }, backup.manifest.createdAt);
  const body = `${when}のバックアップです。部屋2・家具7・物29・写真1を、この時点の内容に戻します。そのあとに追加したものは消えずに残ります。`;
  check('…saying when it was made and what it holds', dlg?.text === body, { got: dlg?.text, want: body });
  check('…buttons やめる · 戻す', dlg?.buttons.join(' · ') === 'やめる · 戻す', dlg?.buttons);
  await readable(page, 'desktop, light, restore confirm');
  await layoutOk(page, 'desktop, restore confirm');
  await shot(page, '12-desktop-confirm');
  await press(page, false, page.locator('.modal-layer .dialog-card').last().getByRole('button', { name: '戻す', exact: true }), '戻す');
  check('戻す → a toast says バックアップから戻しました', await toastSeen(page, 'バックアップから戻しました'), await pageNotes(page));
  check('…and no dialog is left open', await until(page, () => !document.querySelector('.modal-layer')), await pageNotes(page));
  const diff = await page.evaluate(({ manifest, suitId }) => {
    const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join(',')}]`
      : v && typeof v === 'object' ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`
        : JSON.stringify(v) ?? 'null');
    const snap = window.__shimai.store.getSnapshot();
    const out = [];
    for (const c of ['rooms', 'furniture', 'items', 'templates']) {
      for (const [id, rec] of Object.entries(manifest[c] ?? {})) {
        const now = snap[c].find((r) => r.id === id);
        if (!now) {
          out.push(`${c}/${id} is missing`);
          continue;
        }
        const { id: _id, ...rest } = now;
        if (stable(rest) !== stable(id === suitId ? { ...rec, photo: rest.photo } : rec)) out.push(`${c}/${id} differs`);
      }
    }
    return out;
  }, { manifest: backup.manifest, suitId: suit.id });
  check('every room, piece and thing of the backup is back, exactly as it was', diff.length === 0, diff);
  const back = await itemById(page, suit.id);
  check('…水着 with a photo again (a new copy: the old one was deleted)', !!back?.photo && back.photo !== suit.photo, back);
  const served = back?.photo ? await httpGet(new URL(`/_blob/${back.photo}`, app.url)) : null;
  check('…served from /_blob/<id> with the very same bytes', served?.status === 200 && served.body.equals(photo.body),
    { status: served?.status, bytes: served?.body.length, was: photo.body.length });
  check('新しい電球, added after the backup, is kept', !!(await itemById(page, bulb.id)));
  check('…30 things in all now', (await page.evaluate(() => window.__shimai.getState().items.length)) === 30);
  check('the overview lists the タンス again (6 pieces)', await until(page, () => document.querySelectorAll('[data-screen="overview"] .fcard').length === 6
    && !!document.querySelector('.fcard[data-id="f-chest"]')));
  await sceneIdle(page);
  check('…and the 3D room shows it', (await sceneInfo(page)).furnitureCount === 6, await sceneInfo(page));
  check('…and the room title offers the 寝室 again (two rooms to switch between)', await waitSeen(page, '[data-act="switch-room"]'));
  await press(page, false, page.locator('.fcard[data-id="f-chest"]'), 'the タンス card');
  must(await waitTitle(page, 'タンス'), `the タンス card opened ${await title(page)}`);
  await press(page, false, page.locator('.pv-body button.elev-cell[data-c="ch2"]'), '2段目 in the grid');
  must(await waitTitle(page, '2段目'), `2段目 in the grid opened ${await title(page)}`);
  check('タンス › 2段目 lists Tシャツ and 水着 again', await waitSeen(page, '.tile', 'Tシャツ') && await waitSeen(page, '.tile', '水着'));
  check('…水着 with its photo', await photoShown(page, `.tile[data-id="${suit.id}"]`, `/_blob/${back?.photo}`));
  await readable(page, 'desktop, light, restored');
  await layoutOk(page, 'desktop, restored');
  await shot(page, '12-desktop-restored');

  // A PNG is not a backup.
  await toOverview();
  const count = await page.evaluate(() => window.__shimai.getState().items.length);
  await chooseFile(page, false, btn('restore'), makePng(), 'バックアップから戻す');
  check(`a PNG chosen instead → ${NOT_BACKUP}`, await toastSeen(page, NOT_BACKUP), await pageNotes(page));
  await sleep(300);
  check('…no dialog, nothing changed', !(await modalOpen(page)) && (await page.evaluate(() => window.__shimai.getState().items.length)) === count,
    await pageNotes(page));
  await shot(page, '12-desktop-png');
  cleanRun(app);
}

// ---------------------------------------------------------------------- 棚・押し入れの中に箱を置く (scenario 13)

// 13. 棚・押し入れの中に箱を置く (the sample). PC 1440×900: edit mode → a click on 押し入れ in 3D → この中に置く, 段 下段,
// 引き出しケース → it stands on the floor of 下段, at the front of the half that faces the room; dragged with the mouse
// toward the back it stays in 下段; 置き場所 押し入れ › 上段 puts it on the floor of 上段 and 押し入れ › 下段 back;
// 押し入れ selected, Shift+→ carries the box along; a reload keeps it all. Phone 390×844, a page of the same browser
// context as in scenario 6 (the same data): 押し入れ, then its 下段 tapped in 3D → the slide opens the half with the box
// and the panel lists it under この中の箱; its card → 引き出しケース, its 2段目 tapped in 3D → ばんそうこう registered
// there, found at 押し入れ › 下段 › 引き出しケース › 2段目 and by 押し入れ; back from 引き出しケース → 下段.
async function scenario13(launch) {
  const pose = (page, id) => page.evaluate((fid) => window.__shimai.scene.debugPiecePose(fid), id);
  // The 3D view draws `id` at (x, y, z), to 0.01 cm (the floor of 上段 is 93.12 cm up, a sum of floats).
  const drawnAt = (page, id, at) => until(page, ([fid, p]) => {
    const c = window.__shimai.scene.debugPiecePose(fid);
    return !!c && Math.abs(c.x - p.x) < 0.01 && Math.abs(c.y - p.y) < 0.01 && Math.abs(c.z - p.z) < 0.01;
  }, [id, at]);
  // The stored record of `id` stands in compartment `cell` of `on`, within `tol` cm of (x, z) — a drag snaps to whole cm.
  const storedIn = (page, id, on, cell, x, z, tol = 0) => until(page, ([fid, s, c, px, pz, t]) => {
    const f = window.__shimai.getState().furniture.find((g) => g.id === fid);
    return !!f && f.restsOn === s && f.restsIn === c && Math.abs(f.x - px) <= t && Math.abs(f.z - pz) <= t;
  }, [id, on, cell, x, z, tol]);
  // Whether `id` stands wholly inside compartment `cell` of `on` (model.clampInCell leaves it where it is).
  const insideCell = (page, id, on, cell) => page.evaluate(([fid, s, c]) => {
    const { getState, model } = window.__shimai;
    const all = getState().furniture;
    const f = all.find((g) => g.id === fid);
    const sup = all.find((g) => g.id === s);
    const at = f && sup ? model.clampInCell(f, sup, model.findCell(sup, c), f.x, f.z) : null;
    return !!at && at.x === f.x && at.z === f.z;
  }, [id, on, cell]);
  const opened = async (page) => ({
    cells: (await sceneInfo(page))?.openCells ?? [],
    side: await page.evaluate(() => window.__shimai.scene.debugOpenSide?.('f-closet', 'cl3') ?? null),
  });
  const pieces = (page, ids) => Promise.all(ids.map((id) => pieceById(page, id)));
  const same = (a, b) => !!b && b.x === a.x && b.z === a.z && b.rotation === a.rotation
    && (b.restsOn ?? null) === (a.restsOn ?? null) && (b.restsIn ?? null) === (a.restsIn ?? null);
  const darken = async (page) => {
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    must(await until(page, () => window.__shimai.getState().theme === 'dark'), 'the page did not turn dark');
    await sceneIdle(page);
  };

  // PC 1440×900, the first page of a touch context (as in scenario 6, so that the phone can share its data).
  const app = await launch({ mobile: true, dpr: 1, viewport: { width: 1440, height: 900 } });
  const pc = app.page;
  check('the PC shows the side panel', await pc.evaluate(() => window.__shimai.getState().layout) === 'desktop');
  await sceneReady(pc);
  await editMode(pc);
  await sceneIdle(pc);
  await tap3d(pc, false, 'f-closet');
  must(await until(pc, () => window.__shimai.editor.debugInfo().furnitureId === 'f-closet'
    && !document.querySelector('.ed-furnview')?.closest('[hidden]')), 'a click on 押し入れ in 3D did not open it in the editor');
  const inside = pc.locator('.ed-furnview .ed-sec', { has: pc.locator('.ed-sec-title', { hasText: 'この中に置く' }) });
  check('a click on 押し入れ in 3D opens it, with この中に置く', await inside.isVisible());
  const cellSel = inside.getByLabel('段', { exact: true });
  await cellSel.selectOption({ label: '下段' });
  const putIn = inside.locator('.ed-preset[data-preset="drawercase"]');
  check('段 下段: the 引き出しケース button says where it goes', await poll(async () =>
    (await putIn.getAttribute('aria-label')) === '引き出しケースを「押し入れ」の「下段」に置く'), await putIn.getAttribute('aria-label'));
  const known = await pc.evaluate(() => window.__shimai.getState().furniture.map((f) => f.id));
  await press(pc, false, putIn, '引き出しケース under この中に置く');
  must(await until(pc, (ids) => window.__shimai.getState().furniture.some((f) => !ids.includes(f.id)), known),
    'この中に置く → 引き出しケース added nothing');
  const box = await pc.evaluate((ids) => window.__shimai.getState().furniture.find((f) => !ids.includes(f.id)).id, known);
  const added = await pieceById(pc, box);
  check('この中に置く → 引き出しケース puts one in 下段, at the front of the half facing the room (−122.5, −9.5), turned like the 押し入れ',
    added?.type === 'drawercase' && added.name === '引き出しケース' && added.restsOn === 'f-closet' && added.restsIn === 'cl3'
    && added.x === -122.5 && added.z === -9.5 && added.rotation === 90, added);
  check('…selects it', await until(pc, (id) => window.__shimai.getState().selection.furnitureId === id
    && window.__shimai.editor.debugInfo().furnitureId === id, box), await selection(pc));
  check('…with a toast', await toastSeen(pc, '「引き出しケース」を「押し入れ」の「下段」に追加しました'));
  check('…and the 3D view draws it on the floor of 下段 (y 4)', await drawnAt(pc, box, { x: -122.5, y: 4, z: -9.5 }), await pose(pc, box));
  await sceneIdle(pc);
  let open = await opened(pc);
  check('…with the half of the 下段 that holds it open', open.cells.includes('f-closet/cl3') && open.side === 'left', open);
  const place = pc.locator('.ed-furnview .ed-basics').getByLabel('置き場所', { exact: true });
  const placeShown = () => place.evaluate((s) => s.selectedOptions[0]?.textContent ?? '');
  check('…its 置き場所 shows 押し入れ › 下段', await placeShown() === '押し入れ › 下段', await placeShown());
  await shot(pc, '13-desktop-added');

  await drag3d(pc, box, { x: -147.5, z: -9.5, h: 4 });
  check('dragged with the mouse 25 cm toward the back, it stays in 下段', await storedIn(pc, box, 'f-closet', 'cl3', -147.5, -9.5, 1)
    && await insideCell(pc, box, 'f-closet', 'cl3'), await pieceById(pc, box));
  const dragged = await pieceById(pc, box);
  check('…drawn there, on the floor of 下段', await drawnAt(pc, box, { x: dragged.x, y: 4, z: dragged.z }), await pose(pc, box));
  await sceneIdle(pc);
  open = await opened(pc);
  check('…its half of the 下段 still open', open.cells.includes('f-closet/cl3') && open.side === 'left', open);
  await shot(pc, '13-desktop-dragged');

  await place.selectOption({ label: '押し入れ › 上段' });
  check('置き場所 押し入れ › 上段 puts it at the front of 上段', await storedIn(pc, box, 'f-closet', 'cl2', -122.5, -9.5), await pieceById(pc, box));
  check('…with a toast', await toastSeen(pc, '「引き出しケース」を「押し入れ」の「上段」に置きました'));
  check('…and the 3D view draws it on the floor of 上段 (y 93.12)', await drawnAt(pc, box, { x: -122.5, y: 93.12, z: -9.5 }), await pose(pc, box));
  await sceneIdle(pc);
  check('…the 上段 open for it, the 下段 closed', await until(pc, () => {
    const cells = window.__shimai.scene.debugInfo().openCells ?? [];
    return cells.includes('f-closet/cl2') && !cells.includes('f-closet/cl3');
  }), await opened(pc));
  await shot(pc, '13-desktop-upper');
  await place.selectOption({ label: '押し入れ › 下段' });
  check('…and 置き場所 押し入れ › 下段 puts it back at the front of 下段', await storedIn(pc, box, 'f-closet', 'cl3', -122.5, -9.5),
    await pieceById(pc, box));
  check('…with a toast', await toastSeen(pc, '「引き出しケース」を「押し入れ」の「下段」に置きました'));
  check('…drawn on the floor of 下段 again (y 4)', await drawnAt(pc, box, { x: -122.5, y: 4, z: -9.5 }), await pose(pc, box));

  await tap3d(pc, false, 'f-closet');
  must(await until(pc, () => window.__shimai.editor.debugInfo().furnitureId === 'f-closet'), 'a click on 押し入れ in 3D did not select it');
  const [closet0, box0] = await pieces(pc, ['f-closet', box]);
  await pc.keyboard.press('Shift+ArrowRight');
  check('Shift+→ moves 押し入れ 10 cm to the right', await poll(async () => (await pieceById(pc, 'f-closet'))?.x === closet0.x + 10),
    [closet0, await pieceById(pc, 'f-closet')]);
  const carried = (b) => !!b && b.x === box0.x + 10 && b.z === box0.z && b.rotation === box0.rotation && b.restsOn === 'f-closet' && b.restsIn === 'cl3';
  check('…and the 引き出しケース in it along, still in 下段', await poll(async () => carried(await pieceById(pc, box))),
    { box0, box1: await pieceById(pc, box) });
  const moved = await pieces(pc, ['f-closet', box]);
  await sceneIdle(pc);
  check('…drawn there in 3D, on the floor of 下段', await drawnAt(pc, box, { x: moved[1].x, y: 4, z: moved[1].z }), await pose(pc, box));
  await readable(pc, 'PC, light, editor');
  await layoutOk(pc, 'PC, editor');
  await shot(pc, '13-desktop-moved');

  await pc.reload();
  await waitForReady(pc);
  await sceneReady(pc);
  const reloaded = await pieces(pc, ['f-closet', box]);
  check('after a reload 押し入れ and the 引き出しケース in its 下段 are where they were', reloaded.every((f, i) => same(moved[i], f)),
    { moved, reloaded });
  check('…the box drawn on the floor of 下段', await drawnAt(pc, box, { x: moved[1].x, y: 4, z: moved[1].z }), await pose(pc, box));
  await darken(pc);
  await readable(pc, 'PC, dark, after reload');
  await layoutOk(pc, 'PC, after reload');
  await shot(pc, '13-desktop-dark-reloaded');

  // Phone 390×844: a second page of the same context, on the data the PC left.
  const phone = await app.newPage({ goto: false });
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(app.url);
  await waitForReady(phone);
  check('the phone shows the sheet', await phone.evaluate(() => window.__shimai.getState().layout) === 'mobile');
  await sceneReady(phone);
  check('the phone has the 引き出しケース in the 下段, where the PC left it', same(moved[1], await pieceById(phone, box)), await pieceById(phone, box));
  await tap3d(phone, true, 'f-closet');
  must(await waitTitle(phone, '押し入れ'), `phone: a tap on 押し入れ opened ${await title(phone)}`);
  await sceneIdle(phone);
  await tap3d(phone, true, 'f-closet', 'cl3');
  check('a tap on its 下段 in 3D selects the 下段', await until(phone, () => {
    const s = window.__shimai.getState().selection;
    return s.furnitureId === 'f-closet' && s.cellId === 'cl3';
  }), await selection(phone));
  check('…the panel shows 下段', await waitTitle(phone, '下段'), await title(phone));
  await sceneIdle(phone);
  open = await opened(phone);
  check('…the slide opens, on the half with the 引き出しケース', open.cells.includes('f-closet/cl3') && open.side === 'left', open);
  // この中の箱 on the 下段's screen: shown?, the card of the box (its name and count of things).
  const boxCard = (page) => page.evaluate((id) => {
    const root = document.querySelector('.screen[data-screen="cell"]');
    const sec = root && [...root.querySelectorAll('.sec')].find((s) => s.querySelector('.sec-title')?.firstChild?.textContent === 'この中の箱');
    const c = sec?.querySelector(`.fcard[data-id="${id}"]`);
    return { sec: !!sec && !sec.closest('[hidden]'), name: c?.querySelector('.fcard-name')?.textContent ?? null, count: c?.querySelector('.fcard-count')?.textContent ?? null };
  }, box);
  let listed = await boxCard(phone);
  check('…and the panel lists the 引き出しケース under この中の箱', listed.sec && listed.name === '引き出しケース' && listed.count === '0個', listed);
  check('…on screen', await waitSeen(phone, `[data-screen="cell"] .fcard[data-id="${box}"]`, '引き出しケース'));
  await layoutOk(phone, 'phone, 下段');
  await shot(phone, '13-phone-cell');

  const crumbs = () => phone.evaluate(() => [...document.querySelectorAll('.crumbs .crumb')].map((n) => n.textContent));
  await press(phone, true, phone.locator(`[data-screen="cell"] .fcard[data-id="${box}"]`), 'the 引き出しケース card');
  check('its card opens 引き出しケース', await waitTitle(phone, '引き出しケース'), await title(phone));
  check('…under サンプルの部屋 › 押し入れ › 下段', (await crumbs()).join('|') === 'サンプルの部屋|押し入れ|下段', await crumbs());
  await sceneIdle(phone);
  await framedClear(phone, box, '引き出しケース in 下段');
  const second = await phone.evaluate((id) => {
    const { getState, model } = window.__shimai;
    return model.normalizeLayout(getState().furniture.find((f) => f.id === id).layout).rows[1]?.cells[0]?.id ?? null;
  }, box);
  must(second, 'the 引き出しケース has no second drawer');
  await tap3d(phone, true, box, second);
  check('a tap on its 2段目 in 3D selects that drawer', await until(phone, ([f, c]) => {
    const s = window.__shimai.getState().selection;
    return s.furnitureId === f && s.cellId === c;
  }, [box, second]), await selection(phone));
  check('…the panel shows 2段目', await waitTitle(phone, '2段目'), await title(phone));
  await sceneIdle(phone);
  open = await opened(phone);
  check('…the drawer opens, in the open 下段', open.cells.includes(`${box}/${second}`) && open.cells.includes('f-closet/cl3'), open);
  check('…under サンプルの部屋 › 押し入れ › 下段 › 引き出しケース', (await crumbs()).join('|') === 'サンプルの部屋|押し入れ|下段|引き出しケース',
    await crumbs());
  await shot(phone, '13-phone-drawer');

  const aid = await register(phone, true, 'ばんそうこう');
  check('ばんそうこう is stored in the 引き出しケース\'s 2段目', aid.furnitureId === box && aid.cellId === second, aid);
  const PLACE = '押し入れ › 下段 › 引き出しケース › 2段目';
  const rowsShown = () => phone.evaluate(() => [...document.querySelectorAll('[data-screen="results"] .res-row')].filter((n) => n.getClientRects().length)
    .map((n) => ({ name: n.querySelector('.res-name').textContent, place: n.querySelector('.res-loc').textContent })));
  const found = (query) => until(phone, ([q, p]) => document.getElementById('pv-title')?.textContent.trim() === `「${q}」の検索結果`
    && [...document.querySelectorAll('[data-screen="results"] .res-row')].some((n) => n.getClientRects().length
      && n.querySelector('.res-name')?.textContent === 'ばんそうこう' && n.querySelector('.res-loc')?.textContent === p), [query, PLACE]);
  await typeInto(phone, true, phone.locator('#search-input'), 'ばんそうこう', 'the search field');
  check(`searching ばんそうこう lists it at ${PLACE}`, await found('ばんそうこう'), await rowsShown());
  await layoutOk(phone, 'phone, results');
  await shot(phone, '13-phone-results');
  await press(phone, true, phone.locator('.search-clear'), 'the clear (×) button');
  must(await waitTitle(phone, '2段目'), `clearing the search went to ${await title(phone)}`);
  await typeInto(phone, true, phone.locator('#search-input'), '押し入れ', 'the search field');
  check('searching 押し入れ finds it too', await found('押し入れ'), await rowsShown());
  await press(phone, true, phone.locator('.search-clear'), 'the clear (×) button');
  must(await waitTitle(phone, '2段目'), `clearing the search went to ${await title(phone)}`);

  await press(phone, true, phone.locator('.pv-head .back-btn'), 'the back button');
  check('back from 2段目 → 引き出しケース', await waitTitle(phone, '引き出しケース'), await title(phone));
  await press(phone, true, phone.locator('.pv-head .back-btn'), 'the back button');
  check('back from 引き出しケース → 下段', await waitTitle(phone, '下段'), await title(phone));
  check('…of the 押し入れ', await until(phone, () => {
    const s = window.__shimai.getState().selection;
    return s.furnitureId === 'f-closet' && s.cellId === 'cl3';
  }), await selection(phone));
  await sceneIdle(phone);
  open = await opened(phone);
  check('…open on the half with the 引き出しケース', open.cells.includes('f-closet/cl3') && open.side === 'left', open);
  listed = await boxCard(phone);
  check('…its この中の箱 listing the 引き出しケース, now with 1個', listed.sec && listed.name === '引き出しケース' && listed.count === '1個', listed);
  await readable(phone, 'phone, light, 下段');
  await layoutOk(phone, 'phone, back on 下段');
  await shot(phone, '13-phone-back');
  await darken(phone);
  await readable(phone, 'phone, dark, 下段');
  await shot(phone, '13-phone-dark-back');
  cleanRun(app);
}

// ---------------------------------------------------------------- 部屋の形・壁に沿わせる・この中の箱 (scenario 14)

// 14. 部屋の形 (the sample with a 小物ケース on the タンス). PC 1440×900: edit mode → 形を直す → L字 asks first (the
// デスク would stick out of the new walls) → 形を変える: six walls in 3D and the デスク moved inside; 壁3 長さ 100 → the
// notch narrows and the 3D view has floor where it was; ← サンプルの部屋 reads 角が6つの形; the デスク clicked in 3D →
// 向き 30 turns it in place → 壁に沿わせる puts it at 180 against the notch wall; the タンス clicked in 3D → この上の箱
// → 小物ケース → ← back to the タンス on that row; 家具を追加 › 壁に付ける棚 hangs on the back wall 120 cm up, inside the
// shape; a reload keeps it all, and ボタン電池 searched in 見る mode is found in the 小物ケース, the camera inside the
// room. Phone 390×844, a page of the same browser context (the same data): 形を直す → corner 5 dragged by touch 20 cm
// to the left is saved, snapped to the front wall's line, and neither the sheet nor the page scrolls.
async function scenario14(launch) {
  const seed = await sampleWithCase();
  const L = [[-180, -135], [180, -135], [180, 25], [40, 25], [40, 135], [-180, 135]];
  const outlineOf = (page) => page.evaluate(() => {
    const o = window.__shimai.getState().room?.outline;
    return o ? JSON.parse(JSON.stringify(o)) : null;
  });
  const corners = (o, list) => !!o && o.length === list.length
    && list.every(([x, z], i) => Math.abs(o[i].x - x) < 1e-6 && Math.abs(o[i].z - z) < 1e-6);
  const near = (v, w) => Math.abs(v - w) < 1e-4;
  const pieceAt = (page, id, ok) => poll(async () => ok(await pieceById(page, id)), 10000);
  const editorOn = (page, id) => until(page, (fid) => window.__shimai.editor.debugInfo().furnitureId === fid
    && !document.querySelector('.ed-furnview')?.closest('[hidden]'), id);
  const viewIs = (page, view) => until(page, (v) => window.__shimai.editor.debugInfo().view === v
    && !document.querySelector(`.ed-${v}view`)?.closest('[hidden]'), view);
  const backNow = (page) => page.evaluate(() => {
    const b = document.querySelector('.ed-back');
    return b && !b.closest('[hidden]') ? { text: b.textContent.trim(), label: b.getAttribute('aria-label') } : null;
  });
  const shapeSub = (page) => page.evaluate(() => document.querySelector('.ed-shapeview .ed-sub')?.textContent ?? null);
  const shapeLine = (page) => page.evaluate(() => document.querySelector('.ed-roomview .ed-shape-line')?.textContent ?? null);
  const wallAt = (page, k) => page.locator('.ed-shapeview .ed-plan button[data-wall]').nth(k - 1);
  const cornerAt = (page, k) => page.locator('.ed-shapeview .ed-plan button[data-corner]').nth(k - 1);
  const planPoint = (page, x, z) => page.evaluate(([px, pz]) => window.__shimai.editor.debugPlanPoint(px, pz), [x, z]);
  const basic = (page, name) => page.locator((/^(幅|奥行き|高さ)（cm）$/.test(name) ? '.ed-furnview .ed-size' : '.ed-furnview .ed-basics')).getByLabel(name, { exact: true });
  const enter = async (page, field, value, what) => {
    await press(page, false, field, what);
    await field.fill(value);
    await field.press('Enter');
  };
  // The walls the 3D view stands are the room's, in order round the outline (a wall is named by its first corner).
  const wallsDrawn = (page) => until(page, () => {
    const o = window.__shimai.getState().room?.outline;
    const info = window.__shimai.scene.debugInfo();
    return !!o && info.walls.join('|') === o.map((c) => c.id).join('|');
  }, null, 10000);
  const places = (page) => page.evaluate(() => Object.fromEntries(window.__shimai.getState().furniture
    .map((f) => [f.id, [f.x, f.z, f.rotation, f.y ?? null, f.restsOn ?? null, f.restsIn ?? null]])));
  const darken = async (page) => {
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    must(await until(page, () => window.__shimai.getState().theme === 'dark'), 'the page did not turn dark');
    await sceneIdle(page);
  };

  // PC 1440×900, the first page of a touch context (as in scenario 6, so that the phone can share its data).
  const app = await launch({ mobile: true, dpr: 1, viewport: { width: 1440, height: 900 }, seed });
  const pc = app.page;
  check('the PC shows the side panel', await pc.evaluate(() => window.__shimai.getState().layout) === 'desktop');
  await sceneReady(pc);
  await editMode(pc);
  await sceneIdle(pc);
  check('the room view reads 長方形 · 横幅360cm・奥行き270cm', await shapeLine(pc) === '長方形 · 横幅360cm・奥行き270cm', await shapeLine(pc));
  await press(pc, false, pc.locator('.ed-roomview [data-act="edit-part"] [data-value="room"]'), 'the 部屋 switch');
  await press(pc, false, pc.locator('.ed-roomview [data-act="edit-shape"]'), '形を直す');
  must(await viewIs(pc, 'shape'), '形を直す did not open the shape view');
  await press(pc, false, pc.locator('.ed-shapeview [data-template="l"]'), 'the L字 template');
  const asked = await dialogInfo(pc);
  check('L字 asks first: the デスク would stick out of the new walls', asked?.title === '部屋の形を変えますか？'
    && asked.text === '「デスク」が新しい壁からはみ出すため、部屋の内側へ動かします。' && asked.buttons.join('|') === 'やめる|形を変える', asked);
  must(asked, 'L字 asked nothing');
  must(await answer(pc, false, '形を変える'), '形を変える did not close the question');
  await afterDialog();
  check('形を変える → a toast says L字にしました', await toastSeen(pc, 'L字にしました'));
  check('…the room is the L', await poll(async () => corners(await outlineOf(pc), L), 10000), await outlineOf(pc));
  const lShape = await outlineOf(pc);
  check('…from the room\'s back and right corners to its front and left ones', lShape?.map((c) => c.id).filter((id) => !/^c[0-9a-z]{5}$/.test(id)).join('|')
    === 'back|right|front|left', lShape);
  check('…the 3D view stands its six walls', await wallsDrawn(pc), (await sceneInfo(pc))?.walls);
  check('…and the デスク moved inside, to (150, −35)', await pieceAt(pc, 'f-desk', (f) => f?.x === 150 && f.z === -35 && f.rotation === 270),
    await pieceById(pc, 'f-desk'));

  await press(pc, false, wallAt(pc, 3), '壁3');
  const lenF = pc.locator('.ed-shapeview').getByLabel('長さ（cm）', { exact: true });
  check('壁3 opens its panel with 長さ 140', await until(pc, () => [...document.querySelectorAll('.ed-shapeview .ed-shape-wall')]
    .some((n) => !n.closest('[hidden]') && n.querySelector('.ed-sec-title')?.textContent === '壁3')) && await lenF.inputValue() === '140',
  await lenF.inputValue());
  await enter(pc, lenF, '100', 'the 長さ field');
  const narrowed = [[-180, -135], [180, -135], [180, 25], [80, 25], [80, 135], [-180, 135]];
  check('長さ 100 → corners 4 and 5 at (80, 25) and (80, 135)', await poll(async () => corners(await outlineOf(pc), narrowed), 10000),
    await outlineOf(pc));
  check('…without a question (nothing has to move)', !await modalOpen(pc));
  check('…the 3D view has floor at (60, 80), in the notch before', await until(pc, () => window.__shimai.scene.debugFloorAt(60, 80), null, 10000));
  check('…the shape view reads 角 6 · 全体 横幅360cm・奥行き270cm', await until(pc, () =>
    document.querySelector('.ed-shapeview .ed-sub')?.textContent === '角 6 · 全体 横幅360cm・奥行き270cm'), await shapeSub(pc));
  await sceneIdle(pc);
  await layoutOk(pc, 'PC, shape view');
  await readable(pc, 'PC, light, shape view');
  await shot(pc, '14-desktop-shape');
  const back1 = await backNow(pc);
  check('← reads サンプルの部屋', back1?.text === 'サンプルの部屋' && back1.label === 'サンプルの部屋に戻る', back1);
  await press(pc, false, pc.locator('.ed-back'), 'the editor back button');
  must(await viewIs(pc, 'room'), '← did not go back to the room view');
  check('…the room view reads 角が6つの形 · 全体 横幅360cm・奥行き270cm', await until(pc, () =>
    document.querySelector('.ed-roomview .ed-shape-line')?.textContent === '角が6つの形 · 全体 横幅360cm・奥行き270cm'), await shapeLine(pc));

  await press(pc, false, pc.locator('.ed-roomview [data-act="edit-part"] [data-value="furniture"]'), 'the 家具 switch');
  await tap3d(pc, false, 'f-desk');
  must(await editorOn(pc, 'f-desk'), 'a click on デスク in 3D did not open it in the editor');
  await enter(pc, basic(pc, '向き（度）'), '30', 'the 向き field');
  check('向き 30 → turned to 30 in place, at (113.038476, −35)', await pieceAt(pc, 'f-desk', (f) => f?.rotation === 30
    && near(f.x, 113.038476) && near(f.z, -35)), await pieceById(pc, 'f-desk'));
  check('…斜め向き', await until(pc, () => document.querySelector('.ed-furnview .ed-rot-val')?.textContent.trim() === '斜め向き'));
  await press(pc, false, pc.locator('.ed-furnview [data-act="align"]'), '壁に沿わせる');
  check('壁に沿わせる → a toast says 壁に沿わせました', await toastSeen(pc, '壁に沿わせました'));
  check('…turned to 180 against the notch wall, at (120, −5)', await pieceAt(pc, 'f-desk', (f) => f?.rotation === 180 && f.x === 120 && f.z === -5),
    await pieceById(pc, 'f-desk'));
  check('…the field reads 180, 正面が奥向き', await until(pc, () => document.querySelector('.ed-furnview .ed-rot input')?.value === '180'
    && document.querySelector('.ed-furnview .ed-rot-val')?.textContent.trim() === '正面が奥向き'));
  // The desk now reaches 7 cm into the カラーボックス: allowed, as after a drag, and told on the panel (design §7.7).
  const warned = () => pc.evaluate(() => {
    const n = document.querySelector('.ed-furnview .ed-warn');
    return n && !n.closest('[hidden]') ? n.textContent.trim() : null;
  });
  check('…into the カラーボックス, which the panel tells as after a drag', await poll(async () => await warned()
    === 'ほかの家具と重なっています。床の上でドラッグするか、部屋の端からの距離を変えて動かしてください。'), await warned());
  await sceneIdle(pc);
  await shot(pc, '14-desktop-aligned');

  await tap3d(pc, false, 'f-chest');
  must(await editorOn(pc, 'f-chest'), 'a click on タンス in 3D did not open it in the editor');
  const boxes = await pc.evaluate(() => {
    const sec = document.querySelector('.ed-furnview .ed-boxes');
    const row = sec?.querySelector('[data-box="f-case"]');
    return {
      shown: !!sec && !sec.closest('[hidden]'), title: sec?.querySelector('.ed-sec-title')?.firstChild?.textContent ?? null,
      count: sec?.querySelector('.ed-sec-count')?.textContent ?? null, rows: sec?.querySelectorAll('[data-box]').length ?? 0,
      name: row?.querySelector('.ed-frow-name')?.textContent ?? null, place: row?.querySelector('.ed-frow-dims')?.textContent ?? null,
      things: row?.querySelector('.ed-frow-count')?.textContent ?? null,
    };
  });
  check('the タンス lists この上の箱 1: 小物ケース, 天板の上 · W30 × D25 × H20 cm, 2個', boxes.shown && boxes.title === 'この上の箱'
    && boxes.count === '1' && boxes.rows === 1 && boxes.name === '小物ケース' && boxes.place === '天板の上 · W30 × D25 × H20 cm'
    && boxes.things === '2個', boxes);
  await shot(pc, '14-desktop-boxes');
  await press(pc, false, pc.locator('.ed-furnview [data-box="f-case"]'), 'the 小物ケース row');
  check('its row opens the 小物ケース', await editorOn(pc, 'f-case'), await pc.evaluate(() => window.__shimai.editor.debugInfo()));
  const back2 = await backNow(pc);
  check('…← reads タンス', back2?.text === 'タンス' && back2.label === 'タンスに戻る', back2);
  await press(pc, false, pc.locator('.ed-back'), 'the editor back button');
  check('…← opens the タンス, the focus on the 小物ケース row', await until(pc, () => window.__shimai.editor.debugInfo().furnitureId === 'f-chest'
    && !!document.activeElement?.matches('.ed-furnview [data-box="f-case"]')),
  await pc.evaluate(() => ({ editor: window.__shimai.editor.debugInfo(), focus: document.activeElement?.outerHTML.slice(0, 120) })));

  const shelf = await addPreset(pc, 'wallshelf', { press: (locator, what) => press(pc, false, locator, what) });
  const hung = await pieceById(pc, shelf);
  check('家具を追加 › 壁に付ける棚: 壁の棚 on the back wall at (10, −127.25), 120 cm up, resting on nothing', hung?.type === 'wallshelf'
    && hung.name === '壁の棚' && hung.x === 10 && hung.z === -127.25 && hung.y === 120 && hung.rotation === 0 && !hung.restsOn, hung);
  check('…inside the shape', await pc.evaluate((id) => {
    const { getState, model } = window.__shimai;
    return model.fitsAt(getState().furniture.find((f) => f.id === id), getState().room);
  }, shelf));
  check('…drawn 120 cm up', await until(pc, (id) => window.__shimai.scene.debugPiecePose(id)?.y === 120, shelf),
    await pc.evaluate((id) => window.__shimai.scene.debugPiecePose(id), shelf));
  check('…the editor shows it: 床からの高さ 120 and 壁に沿わせる', await editorOn(pc, shelf)
    && await basic(pc, '床からの高さ（cm）').inputValue() === '120' && await pc.locator('.ed-furnview [data-act="align"]').isVisible(),
  await basic(pc, '床からの高さ（cm）').inputValue().catch(() => null));
  await sceneIdle(pc);
  await layoutOk(pc, 'PC, the 壁の棚');
  await shot(pc, '14-desktop-wallshelf');

  const kept = { outline: await outlineOf(pc), places: await places(pc) };
  await pc.reload();
  await waitForReady(pc);
  await sceneReady(pc);
  const reloaded = { outline: await outlineOf(pc), places: await places(pc) };
  check('after a reload the room has the same shape', JSON.stringify(reloaded.outline) === JSON.stringify(kept.outline), reloaded.outline);
  check('…and every piece is where it was', JSON.stringify(reloaded.places) === JSON.stringify(kept.places), { kept: kept.places, reloaded: reloaded.places });
  check('…the 3D view stands the same walls', await wallsDrawn(pc), (await sceneInfo(pc))?.walls);
  if (await pc.evaluate(() => window.__shimai.getState().mode) !== 'view') await viewMode(pc);
  check('…in 見る mode', await pc.evaluate(() => window.__shimai.getState().mode) === 'view');
  await typeInto(pc, false, pc.locator('#search-input'), 'ボタン電池', 'the search field');
  must(await waitSeen(pc, '.res-row[data-id="i-case-1"]'), 'ボタン電池 found nothing');
  const rows = await pc.evaluate(() => [...document.querySelectorAll('.res-row')].filter((n) => n.getClientRects().length)
    .map((n) => ({ id: n.dataset.id, name: n.querySelector('.res-name').textContent, place: n.querySelector('.res-loc').textContent })));
  check('searching ボタン電池 lists it at タンスの上 › 小物ケース › 1段目', rows.some((r) => r.id === 'i-case-1'
    && r.name === 'ボタン電池' && r.place === 'タンスの上 › 小物ケース › 1段目'), rows);
  await press(pc, false, pc.locator('.res-row[data-id="i-case-1"]'), 'the ボタン電池 result');
  check('the result opens ボタン電池', await waitTitle(pc, 'ボタン電池'), await title(pc));
  const sel = await selection(pc);
  check('…in the 小物ケース\'s 1段目', sel.furnitureId === 'f-case' && sel.cellId === 'cs1' && sel.itemId === 'i-case-1', sel);
  await sceneIdle(pc);
  const s = await sceneInfo(pc);
  check('…the 小物ケース is focused in 3D', s.focusedId === 'f-case', s);
  const cam = await pc.evaluate(() => {
    const { scene, model, getState } = window.__shimai;
    const c = scene.debugInfo().camera;
    const x = c.x * 100, z = c.z * 100;
    return { x, z, inside: model.pointInOutline(getState().room.outline, x, z) };
  });
  check('…the camera inside the room', cam.inside, cam);
  await framedClear(pc, 'f-case', '小物ケース');
  await readable(pc, 'PC, light, found');
  await shot(pc, '14-desktop-found');
  await darken(pc);
  await readable(pc, 'PC, dark, found');
  await layoutOk(pc, 'PC, found');
  await shot(pc, '14-desktop-dark-found');

  // Phone 390×844: a second page of the same context, on the data the PC left.
  const phone = await app.newPage({ goto: false });
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.goto(app.url);
  await waitForReady(phone);
  check('the phone shows the sheet', await phone.evaluate(() => window.__shimai.getState().layout) === 'mobile');
  await sceneReady(phone);
  check('the phone has the room\'s shape', JSON.stringify(await outlineOf(phone)) === JSON.stringify(kept.outline), await outlineOf(phone));
  await press(phone, true, phone.locator('.mode-btn[data-mode="edit"]'), 'the 編集 mode button');
  must(await until(phone, () => window.__shimai.getState().mode === 'edit' && window.__shimai.editor?.debugInfo?.().editing),
    '編集 did not open the editor');
  await press(phone, true, phone.locator('.ed-roomview [data-act="edit-part"] [data-value="room"]'), 'the 部屋 switch');
  await press(phone, true, phone.locator('.ed-roomview [data-act="edit-shape"]'), '形を直す');
  must(await viewIs(phone, 'shape'), '形を直す did not open the shape view');
  await reach(phone, true, cornerAt(phone, 5), 'corner 5');
  await settle(phone);
  const fifth = kept.outline[4];
  const from = await planPoint(phone, fifth.x, fifth.z);
  const to = await planPoint(phone, fifth.x - 20, fifth.z);
  const hit = await phone.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button[data-corner]')?.dataset.corner ?? null, from);
  must(hit === fifth.id, `a touch on corner 5 at (${Math.round(from.x)}, ${Math.round(from.y)}) would land on ${hit}`);
  const sheetOf = () => phone.evaluate(() => {
    const panel = document.getElementById('panel');
    return { top: document.querySelector('.editor-root').scrollTop, x: scrollX, y: scrollY,
      transform: panel?.style.transform ?? '', snap: panel?.dataset.snap ?? '' };
  });
  const before = await sheetOf();
  await touchDrag(phone, from, to, { steps: 12, stepMs: 24 });
  const dragged = () => outlineOf(phone).then((o) => o?.find((c) => c.id === fifth.id) ?? null);
  check('corner 5 dragged by touch 20 cm to the left is saved, on the front wall\'s line', await poll(async () => {
    const c = await dragged();
    return !!c && Math.abs(c.x - (fifth.x - 20)) <= 2 && c.z === fifth.z;
  }, 10000), await dragged());
  check('…in whole cm', await dragged().then((c) => !!c && Number.isInteger(c.x)), await dragged());
  check('…without a question (nothing has to move)', !await modalOpen(phone));
  const after = await sheetOf();
  check('…the sheet and the page stay where they were', JSON.stringify(before) === JSON.stringify(after), { before, after });
  const moved = await dragged();
  check('…and the PC has the new shape', await until(pc, ([id, x]) => window.__shimai.getState().room?.outline
    ?.find((c) => c.id === id)?.x === x, [fifth.id, moved?.x], 10000));
  await layoutOk(phone, 'phone, shape view');
  await readable(phone, 'phone, light, shape view');
  await shot(phone, '14-phone-shape');
  await darken(phone);
  await readable(phone, 'phone, dark, shape view');
  await shot(phone, '14-phone-dark-shape');
  cleanRun(app);
}

// ---------------------------------------------------------------------------------------- runner

const SCENARIOS = [
  [1, 'phone: 3D taps on タンス and 2段目', scenario1],
  [2, 'phone: register 水着 with a photo', scenario2],
  [3, 'phone: search はさみ / 単3 and clear', scenario3],
  [4, 'phone: rename, move and delete an item', scenario4],
  [5, 'desktop: add, drag, resize, rows, rotate, delete a 本棚', scenario5],
  [6, 'phone + PC in one context', scenario6],
  [7, 'absence: no db, no assets, read-only; light and dark', scenario7],
  [8, '360 px, reduced motion', scenario8],
  [9, 'furniture on top: この上に置く, drags, carried by Shift+←, a box tapped open, 置き場所', scenario9],
  [10, 'phone: 続けて登録 of three things without photos in タンス › 2段目', scenario10],
  [11, 'phone, dark: Tシャツ lent to 田中さん, found by 田中 / 貸し出し中, 出ている物, しまった', scenario11],
  [12, 'desktop: CSV, backup, delete a piece, a room and a thing, restore with the photo, a PNG refused', scenario12],
  [13, 'boxes in compartments: この中に置く 下段, a drag in the cell, 置き場所 上段 and back, carried by Shift+→, found in 押し入れ › 下段 › 引き出しケース › 2段目', scenario13],
  [14, 'room shape: L字 from 形を直す after the question, the notch wall 100 cm, the desk at 30° then against a wall, この上の箱 and back, a 壁に付ける棚 hung on the back wall, found after a reload; a corner dragged by touch', scenario14],
];

async function run() {
  const picked = process.argv.slice(2).map(Number).filter(Boolean);
  const t0 = Date.now();
  for (const [n, name, fn] of SCENARIOS) {
    if (picked.length && !picked.includes(n)) continue;
    scenarioName = `scenario ${n}`;
    console.log(`\n[${n}] ${name}`);
    // a stop screenshot left by an earlier run would read as this run's
    const stale = (await readdir(OUT_DIR).catch(() => [])).filter((f) => f.startsWith(`scen-${n}-stopped-`));
    for (const f of stale) await rm(path.join(OUT_DIR, f), { force: true });
    const apps = [];
    const launch = async (options) => {
      const app = await launchApp(options);
      app.nativeDialogs = [];
      const watch = (p) => p.on('dialog', (d) => {
        app.nativeDialogs.push(`${d.type()}: ${d.message()}`);
        d.dismiss().catch(() => {});
      });
      watch(app.page);
      app.context.on('page', watch);
      apps.push(app);
      return app;
    };
    try {
      await fn(launch);
    } catch (err) {
      check('the scenario runs to the end', false, err.message);
      for (const [i, app] of apps.entries()) {
        for (const [j, p] of app.context.pages().entries()) {
          const file = await screenshot(p, `scen-${n}-stopped-${i}${j}`).catch(() => null);
          if (file) console.log(`      screenshot: ${file}`);
        }
        if (app.consoleErrors.length) console.log(`      console errors: ${JSON.stringify(app.consoleErrors)}`);
      }
    } finally {
      for (const app of apps) await app.close();
    }
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (failures.length) {
    console.log(`\nFAILED: ${failures.length} check${failures.length > 1 ? 's' : ''} in ${secs} s`);
    for (const f of failures) console.log(`  ✗ ${f}`);
    process.exit(1);
  }
  console.log(`\nPASSED in ${secs} s`);
}

await run();
