// Helpers for the round-2 browser tests (design 2026-11-06 §7.5: fronts68, moving68, shapes68): a seeded room of
// presets with fixed ids, the app with or without its 3D view, the checks and the waits, the editor's notes.
//   const app = await launchRoom({ keys: ['shoebox', 'cupboard'], scene: false });   // pieces f-<key>
//   await openPiece(app.page, 'shoebox');   // view mode: the piece's panel and its front view (.elev)
//   await editPiece(app.page, 'shoebox');   // edit mode: the piece's editor (段と仕切り, 部品)
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import * as model from '../../js/model.js';
import { launchApp, waitForReady, screenshot, sleep, OUT_DIR } from '../browser.mjs';

export { model, sleep };

// ------------------------------------------------------------------------------------------ checks

export function checker() {
  let failures = 0;
  function check(label, ok, detail) {
    if (ok) console.log(`  ✓ ${label}`);
    else {
      failures += 1;
      console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
    }
    return !!ok;
  }
  return { check, failures: () => failures };
}

export const until = (page, fn, arg, timeout = 8000) =>
  page.waitForFunction(fn, arg, { timeout, polling: 50 }).then(() => true, () => false);

// Two frames, then every finite CSS animation or transition, then a pause.
export async function settle(page, ms = 250) {
  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const running = document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.race([Promise.all(running.map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 2500))]);
  });
  await sleep(ms);
}

export async function shot(page, dir, name) {
  await settle(page);
  await mkdir(path.join(OUT_DIR, dir), { recursive: true });
  return screenshot(page, `${dir}/${name}`);
}

export const act = (page, name, ...args) => page.evaluate(([n, a]) => window.__shimai.actions[n](...a), [name, args]);

// ------------------------------------------------------------------------------------------ the room

const T0 = 1793368800000;
export const ROOM = 'r-round2';
export const fid = (key) => `f-${key}`;

// Cell ids in layout order (`${key}-c1` …) and block ids (`${key}-b1` …), so a run sees the same ids every time.
export function withStableIds(f, key) {
  let n = 0;
  const rows = (list) => list.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, id: `${key}-c${(n += 1)}` })) }));
  const layout = { ...f.layout, rows: rows(f.layout.rows) };
  if (Array.isArray(f.layout.blocks)) layout.blocks = f.layout.blocks.map((b, i) => ({ ...b, id: `${key}-b${i + 1}`, rows: rows(b.rows) }));
  return { ...f, layout };
}

// One piece of each key, in rows from the back-left corner 40 cm apart (nothing overlaps), oldest preset first, named
// as its preset (or as `names` says), where `at` puts it ({ key: { x, z } }); `things`: [key, cell label, name]
// registered in those cells.
export function roomSeed(keys, { things = [], names = {}, at = {}, width = 2000, depth = 2000 } = {}) {
  const GAP = 40;
  const furniture = {};
  let x = -width / 2 + GAP, z = -depth / 2 + GAP, rowDepth = 0;
  for (const key of keys) {
    const f = withStableIds(model.createFurniture(key, { roomId: ROOM }), key);
    if (x + f.width > width / 2 - GAP) {
      x = -width / 2 + GAP;
      z += rowDepth + GAP;
      rowDepth = 0;
    }
    const i = model.PRESET_KEYS.indexOf(key);
    Object.assign(f, { name: names[key] ?? model.PRESETS[key].label, x: x + f.width / 2, z: z + f.depth / 2, rotation: 0, createdAt: T0 + i, updatedAt: T0 + i });
    x += f.width + GAP;
    rowDepth = Math.max(rowDepth, f.depth);
    if (at[key]) Object.assign(f, at[key]);
    const errors = model.validateFurniture(f);
    if (errors.length) throw new Error(`${key}: ${errors.join(' / ')}`);
    furniture[fid(key)] = f;
  }
  if (z + rowDepth > depth / 2) throw new Error('the pieces do not fit into the room');
  const items = {};
  things.forEach(([key, label, name], i) => {
    const f = furniture[fid(key)];
    const cell = model.storageCells(f).find((c) => model.cellLabel(f, c.id) === label);
    if (!cell) throw new Error(`no cell ${label} in ${key}`);
    items[`i-${i + 1}`] = { roomId: ROOM, furnitureId: fid(key), cellId: cell.id, name, note: '', photo: null, createdAt: T0 + 100 + i, updatedAt: T0 + 100 + i };
  });
  return {
    rooms: { [ROOM]: { name: '家じゅうの収納', width, depth, height: 240, floor: 'oak', wall: '#e6e3dc', order: 0, createdAt: T0, updatedAt: T0 } },
    furniture, items,
  };
}

const FAKE_SCENE = `export function createScene() {
  const noop = () => null;
  return new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : noop) });
}`;

// The app on a seeded room. scene: false puts a stand-in for the 3D view (the checks are the page's own drawing,
// and a room of 68 pieces in software WebGL would hold every frame); its console errors are counted from then on.
export async function launchRoom({ keys, things, names, at, width, depth, mobile = false, colorScheme = 'light', scene = true, viewport } = {}) {
  const seed = roomSeed(keys, { things, names, at, width, depth });
  const app = await launchApp({ mobile, colorScheme, seed, viewport, wait: scene });
  if (!scene) {
    await app.context.route('**/js/scene.js', (route) => route.fulfill({ status: 200, body: FAKE_SCENE, headers: { 'content-type': 'text/javascript; charset=utf-8' } }));
    await app.page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
    await waitForReady(app.page, { timeout: 60000 });
    app.consoleErrors.length = 0; // the first load ran the real 3D view; only this one counts
  }
  app.seed = seed;
  return app;
}

// The 3D view started and at rest, its first card picture made (software WebGL compiles its materials then, holding
// the page's frames for seconds): as catalog.mjs's `started`.
export async function sceneStarted(page) {
  await until(page, () => window.__shimai.getState().sceneStatus !== 'loading', null, 30000);
  await until(page, () => window.__shimai.scene?.debugInfo?.().warmed, null, 30000);
  const ok = await page.evaluate(() => window.__shimai.getState().sceneStatus === 'ready');
  await sceneIdle(page);
  await page.evaluate(() => window.__shimai.actions.furnitureThumbnail(window.__shimai.model.createFurniture('desk'), { size: 64 }));
  await settle(page, 100);
  return ok;
}

export async function sceneIdle(page, timeout = 12000) {
  await page.evaluate(() => { window.__idleOnce = false; });
  return until(page, () => {
    const info = window.__shimai.scene?.debugInfo?.();
    if (!info) return false;
    const was = window.__idleOnce;
    window.__idleOnce = !info.animating;
    return !info.animating && was;
  }, null, timeout);
}

export function cleanRun(check, app, label) {
  check(`${label}: no console errors`, app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
  check(`${label}: no requests to other hosts`, app.blockedRequests.length === 0, app.blockedRequests);
}

// ------------------------------------------------------------------------------------------ toasts, dialogs, fields

// Every toast shown from now on, in order: a new toast node is a new entry (one that repeats a text still on screen
// only re-arms it, as ui.toast does).
export async function watchToasts(page) {
  await page.evaluate(() => {
    if (window.__toastLog) return;
    window.__toastLog = [];
    const seen = new WeakSet();
    const scan = () => {
      for (const n of document.querySelectorAll('.toast')) {
        if (seen.has(n)) continue;
        seen.add(n);
        window.__toastLog.push(n.querySelector('.toast-text')?.textContent ?? '');
      }
    };
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
    scan();
  });
}
export const toastSeen = (page, text, timeout = 4000) => until(page, (t) => window.__toastLog.includes(t), text, timeout);
export const toastLog = (page) => page.evaluate(() => [...window.__toastLog]);

// The open confirm: { title, text, buttons } or null.
export async function dialog(page) {
  if (!await until(page, () => !!document.querySelector('.modal-layer:not(.is-closing) .dialog-card'), null, 4000)) return null;
  return page.evaluate(() => {
    const cards = document.querySelectorAll('.modal-layer:not(.is-closing) .dialog-card');
    const d = cards[cards.length - 1];
    return {
      title: d?.querySelector('.dialog-title')?.textContent ?? '',
      text: d?.querySelector('.dialog-text')?.textContent ?? '',
      buttons: [...(d?.querySelectorAll('button') ?? [])].map((b) => b.textContent.trim()),
    };
  });
}

export async function answer(page, label) {
  await page.locator('.modal-layer:not(.is-closing) .dialog-card').last().getByRole('button', { name: label, exact: true }).click();
  return until(page, () => !document.querySelector('.modal-layer:not(.is-closing) .dialog-card'), null, 4000);
}

export async function typeField(locator, value) {
  await locator.fill(value);
  await locator.press('Enter');
}

// Whether the field of this input shows `text` as its quiet note (it fades after a few seconds): true, else what the
// field shows (false: nothing).
export const noteOf = (locator, text) => locator.evaluate((input, t) => new Promise((resolve) => {
  const t0 = performance.now();
  const tick = () => {
    const m = input.closest('.ed-field')?.querySelector('.ed-msg');
    const shown = m && !m.hidden ? m.textContent : false;
    if (shown === t && m.classList.contains('is-note')) resolve(true);
    else if (performance.now() - t0 > 3000) resolve(shown);
    else setTimeout(tick, 40);
  };
  tick();
}), text);

// ------------------------------------------------------------------------------------------ view mode

export const ELEV = '[data-screen="furniture"] .elev';

// View mode, the piece's panel, its front view built for it. → whether it showed. openById: a piece by its id.
export const openPiece = (page, key, opts) => openById(page, fid(key), opts);
export async function openById(page, id, { mobile = false } = {}) {
  if (await page.evaluate(() => window.__shimai.getState().mode !== 'view')) await act(page, 'setMode', 'view');
  await act(page, 'selectFurniture', id);
  const label = await page.evaluate((i) => {
    const { getState, model: m } = window.__shimai;
    return `${m.furnitureName(getState().furniture.find((x) => x.id === i))}の正面図`;
  }, id);
  const ok = await until(page, ([sel, t]) => document.querySelector(sel)?.getAttribute('aria-label') === t, [ELEV, label], 10000);
  if (mobile) await page.evaluate(() => window.__shimai.ui.setSheet?.('full'));
  await settle(page, 150);
  return ok;
}

// ------------------------------------------------------------------------------------------ knobs and labels

// The cell screen's compact front view.
export const LOCATOR = '.cell-locator .elev.is-compact';

// What the front views draw over their cells (a leaf's knob, a すき間ワゴン's handle, a ランドリーワゴン's bars) and
// their labels, in the view mode's front view and in 段と仕切り's preview.
const PAINT = {
  view: { frame: '.elev-frame', leaf: '.elev-leaf', more: '.elev-handle, .elev-bar', labels: '.elev .tape, .elev .elev-count, .elev .elev-badge' },
  ed: { frame: '.ed-front-frame', leaf: '.ed-front-leaf', more: '.ed-front-handle, .ed-front-bar', labels: '.ed-front-label' },
};
const LIME = '#00ff00';
const MAGENTA = '#ff00ff';
const BLUE = '#0000ff';

// The frame of the front view `sel` in view: its clip (page px, the frame with a 12 px margin, whole px, in the
// viewport), the frame box, the device pixel ratio and the boxes of what it draws over its cells (each leaf's knob, its
// ::after, where drawn: what 'knob'; the handle and the bars: 'more'). scroll: false takes the page as it is (a scroll
// could move the pointer off what it rests on).
async function overLayout(page, sel, kind, { scroll = true } = {}) {
  if (scroll) await page.locator(`${sel} ${PAINT[kind].frame}`).scrollIntoViewIfNeeded();
  await settle(page, 50);
  return page.evaluate(([s, p]) => {
    const root = document.querySelector(s);
    const fr = root.querySelector(p.frame).getBoundingClientRect();
    const knobs = [];
    for (const leaf of root.querySelectorAll(p.leaf)) {
      const cs = getComputedStyle(leaf, '::after');
      if (cs.content === 'none' || cs.display === 'none') continue;
      const r = leaf.getBoundingClientRect();
      const w = parseFloat(cs.width), h = parseFloat(cs.height);
      const x = leaf.dataset.side === 'start' ? parseFloat(cs.left) : r.width - parseFloat(cs.right) - w;
      const cy = r.top + parseFloat(cs.top);
      knobs.push({ what: 'knob', l: r.left + x, r: r.left + x + w, t: cy - h / 2, b: cy + h / 2 });
    }
    for (const n of root.querySelectorAll(p.more)) {
      const q = n.getBoundingClientRect();
      knobs.push({ what: 'more', l: q.left, r: q.right, t: q.top, b: q.bottom });
    }
    const m = 12;
    const x = Math.max(0, Math.floor(fr.left - m)), y = Math.max(0, Math.floor(fr.top - m));
    const clip = { x, y, width: Math.min(innerWidth, Math.ceil(fr.right + m)) - x, height: Math.min(innerHeight, Math.ceil(fr.bottom + m)) - y };
    return { clip, frame: { l: fr.left, r: fr.right, t: fr.top, b: fr.bottom }, knobs, dpr: devicePixelRatio };
  }, [sel, PAINT[kind]]);
}

// The clip taken with `css` added for the shot (a style tag, removed after), as base64 PNG.
async function shotWith(page, clip, css) {
  await page.evaluate((c) => {
    const tag = document.createElement('style');
    tag.id = 'round2-paint';
    tag.textContent = c;
    document.head.append(tag);
  }, css);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const png = await page.screenshot({ clip });
  await page.evaluate(() => document.getElementById('round2-paint')?.remove());
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return png.toString('base64');
}

// Decodes the PNGs (base64) in the page and runs `count` there (a function body, called with the images' RGBA data
// as A, B and a context).
const countIn = (page, a, b, ctx, count) => page.evaluate(async ({ a, b, ctx, count }) => {
  const decode = async (b64) => {
    const im = new Image();
    im.src = `data:image/png;base64,${b64}`;
    await im.decode();
    const c = document.createElement('canvas');
    c.width = im.width;
    c.height = im.height;
    const g = c.getContext('2d');
    g.drawImage(im, 0, 0);
    return g.getImageData(0, 0, c.width, c.height);
  };
  return new Function('A', 'B', 'ctx', count)(await decode(a), await decode(b), ctx);
}, { a, b, ctx, count });

// The knob, handle and bar pixels painted over the labels of the front view `sel` (kind 'view': .elev, 'ed': 段と仕切り's
// preview; review fixes 11-06, fronts): the labels (tapes, counts, badges; the editor's labels) are painted magenta and
// what is drawn over the cells lime, and the frame is taken with those shown and hidden. A label pixel (magenta with
// them hidden, and so are its four neighbours) that is lime with them shown has a knob painted over it.
// → { knobs (boxes), lap (label pixels inside the knob boxes: > 0 where a knob meets a label), onTop, at (the first, page px) }
export async function knobsOverLabels(page, sel = ELEV, kind = 'view') {
  const p = PAINT[kind];
  await page.mouse.move(0, 0);           // away from the cells: a hovered cell is drawn as one layer (its filter)
  const { clip, knobs, dpr } = await overLayout(page, sel, kind);
  const paint = `${p.labels} { background: ${MAGENTA} !important; color: ${MAGENTA} !important; }`;
  const over = `${p.leaf}::after, ${p.more}`;
  const shown = await shotWith(page, clip, `${paint}\n${over} { background: ${LIME} !important; }`);
  const hidden = await shotWith(page, clip, `${paint}\n${over} { visibility: hidden !important; }`);
  const out = await countIn(page, shown, hidden, { clip, knobs, dpr }, `
    const { clip, knobs, dpr } = ctx;
    const W = A.width, H = A.height;
    const boxes = knobs.map((k) => [(k.l - clip.x) * dpr, (k.r - clip.x) * dpr, (k.t - clip.y) * dpr, (k.b - clip.y) * dpr]);
    const inKnob = (x, y) => boxes.some(([l, r, t, b]) => x + 0.5 >= l && x + 0.5 < r && y + 0.5 >= t && y + 0.5 < b);
    const magenta = (i) => B.data[i * 4] > 200 && B.data[i * 4 + 1] < 90 && B.data[i * 4 + 2] > 200;
    const lime = (i) => A.data[i * 4] < 100 && A.data[i * 4 + 1] > 200 && A.data[i * 4 + 2] < 100;
    let lap = 0, onTop = 0, at = null;
    for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) {
      const i = y * W + x;
      if (!magenta(i) || !magenta(i - 1) || !magenta(i + 1) || !magenta(i - W) || !magenta(i + W)) continue;
      if (inKnob(x, y)) lap += 1;
      if (lime(i)) {
        onTop += 1;
        at ??= [Math.round(x / dpr + clip.x), Math.round(y / dpr + clip.y)];
      }
    }
    return { lap, onTop, at };`);
  return { knobs: knobs.length, ...out };
}

// The pixels of the leaves' knobs in the front view `sel` (by default the cell screen's locator), inside and outside
// its frame box: the knobs painted lime, against a shot with them hidden. → { knobs (drawn), inside, outside }
export async function leafKnobPixels(page, sel = LOCATOR) {
  const { clip, frame, knobs, dpr } = await overLayout(page, sel, 'view');
  const shown = await shotWith(page, clip, `.elev-leaf::after { background: ${LIME} !important; }`);
  const hidden = await shotWith(page, clip, '.elev-leaf::after { visibility: hidden !important; }');
  const out = await countIn(page, shown, hidden, { clip, frame, dpr }, `
    const { clip, frame, dpr } = ctx;
    const x0 = (frame.l - clip.x) * dpr, x1 = (frame.r - clip.x) * dpr, y0 = (frame.t - clip.y) * dpr, y1 = (frame.b - clip.y) * dpr;
    const lime = (D, i) => D.data[i] < 100 && D.data[i + 1] > 200 && D.data[i + 2] < 100;
    let inside = 0, outside = 0;
    for (let y = 0; y < A.height; y += 1) for (let x = 0; x < A.width; x += 1) {
      const i = (y * A.width + x) * 4;
      if (!lime(A, i) || lime(B, i)) continue;
      if (x + 1 > x0 && x < x1 && y + 1 > y0 && y < y1) inside += 1;
      else outside += 1;
    }
    return { inside, outside };`);
  return { knobs: knobs.filter((k) => k.what === 'knob').length, ...out };
}

// The red veil of 段と仕切り's delete warning (`.ed-front-cell.is-danger::after`) on the preview's cell `cellId`, taken
// as the page is (the pointer and the focus stay where they are, so the warning stays; review fix 11-06, fronts G1):
// the labels are painted magenta, the veil lime and the handle blue, and the frame is taken with the veil shown and
// hidden. Inside the cell's box: label (its label's pixels, magenta with the veil hidden, and so are their four
// neighbours), tinted (those lime with the veil shown: the veil over them), handle (blue with the veil shown: the
// handle over the cell) and veiled (blue with the veil hidden, lime with it shown: the veil over the handle).
// → { warned, ringed (.is-hover), inView, crosses (the handle's box meets the cell's), label, tinted, handle, veiled }
export async function veilOverLabels(page, cellId, sel = PREVIEW) {
  const { clip, knobs, dpr } = await overLayout(page, sel, 'ed', { scroll: false });
  const at = await page.evaluate(([s, c]) => {
    const n = document.querySelector(`${s} .ed-front-cell[data-c="${c}"]`);
    const r = n.getBoundingClientRect();
    return {
      box: { l: r.left, r: r.right, t: r.top, b: r.bottom },
      warned: n.classList.contains('is-danger'),
      ringed: n.classList.contains('is-hover'),
      inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
    };
  }, [sel, cellId]);
  const paint = `${PAINT.ed.labels} { background: ${MAGENTA} !important; color: ${MAGENTA} !important; }
    .ed-front-handle { background: ${BLUE} !important; }`;
  const veil = '.ed-front-cell.is-danger::after';
  const shown = await shotWith(page, clip, `${paint}\n${veil} { background: ${LIME} !important; border-color: ${LIME} !important; }`);
  const hidden = await shotWith(page, clip, `${paint}\n${veil} { visibility: hidden !important; }`);
  const out = await countIn(page, shown, hidden, { clip, dpr, box: at.box }, `
    const { clip, dpr, box } = ctx;
    const W = A.width, H = A.height;
    const [l, r, t, b] = [(box.l - clip.x) * dpr, (box.r - clip.x) * dpr, (box.t - clip.y) * dpr, (box.b - clip.y) * dpr];
    const magenta = (D, i) => D.data[i * 4] > 200 && D.data[i * 4 + 1] < 90 && D.data[i * 4 + 2] > 200;
    const lime = (D, i) => D.data[i * 4] < 100 && D.data[i * 4 + 1] > 200 && D.data[i * 4 + 2] < 100;
    const blue = (D, i) => D.data[i * 4] < 90 && D.data[i * 4 + 1] < 90 && D.data[i * 4 + 2] > 200;
    let label = 0, tinted = 0, handle = 0, veiled = 0;
    for (let y = 1; y < H - 1; y += 1) for (let x = 1; x < W - 1; x += 1) {
      if (x + 0.5 < l || x + 0.5 >= r || y + 0.5 < t || y + 0.5 >= b) continue;
      const i = y * W + x;
      if (blue(A, i)) handle += 1;
      if (blue(B, i) && lime(A, i)) veiled += 1;
      if (!magenta(B, i) || !magenta(B, i - 1) || !magenta(B, i + 1) || !magenta(B, i - W) || !magenta(B, i + W)) continue;
      label += 1;
      if (lime(A, i)) tinted += 1;
    }
    return { label, tinted, handle, veiled };`);
  const h = knobs.find((k) => k.what === 'more');
  const crosses = !!h && h.l < at.box.r && h.r > at.box.l && h.t < at.box.b && h.b > at.box.t;
  return { warned: at.warned, ringed: at.ringed, inView: at.inView, crosses, ...out };
}

// ------------------------------------------------------------------------------------------ edit mode

export async function editMode(page) {
  if (await page.evaluate(() => window.__shimai.getState().mode !== 'edit')) await act(page, 'setMode', 'edit');
  return until(page, () => window.__shimai.getState().mode === 'edit' && window.__shimai.editor?.debugInfo?.().editing, null, 15000);
}

// Edit mode with the piece open in the editor. → whether it showed. editById: a piece by its id.
export const editPiece = (page, key, opts) => editById(page, fid(key), opts);
export async function editById(page, id, { mobile = false } = {}) {
  if (!await editMode(page)) return false;
  await act(page, 'selectFurniture', id);
  const ok = await until(page, (i) => window.__shimai.editor.debugInfo().furnitureId === i
    && !document.querySelector('.ed-furnview')?.closest('[hidden]'), id, 10000);
  if (mobile) await page.evaluate(() => window.__shimai.ui.setSheet?.('full'));
  await settle(page, 150);
  return ok;
}

// 段と仕切り's two quiet notes under the preview (design 2026-11-06 §5.1), right before the row cards (after the
// orphan note): their texts, null when hidden.
export const layoutNotes = (page) => page.evaluate(() => {
  const rows = document.querySelector('.ed-furnview .ed-layout > .ed-rows');
  const look = rows?.previousElementSibling;
  const front = look?.previousElementSibling;
  const text = (n) => (n && !n.hidden ? n.textContent : null);
  return { front: text(front), look: text(look) };
});

export const PREVIEW = '.ed-furnview .ed-layout .ed-front';

// The row card of 段と仕切り (0-based) and its kind menu.
export const rowKind = (page, index) => page.locator('.ed-furnview .ed-layout .ed-rows > .ed-card').nth(index).locator('.ed-card-grid select').first();

// The stored piece.
export const pieceOf = (page, key) => page.evaluate((id) => {
  const f = window.__shimai.getState().furniture.find((x) => x.id === id);
  return f ? JSON.parse(JSON.stringify(f)) : null;
}, fid(key));
