// Pictures of the front views of every preset (design 2026-11-06 §7.4 LOCK-VIEWS). One room holds one piece of each
// preset (createFurniture, fixed ids, placed apart in catalog order so nothing overlaps), with a no-op 3D view, so
// only the page's own drawing is in the pictures. Reduced motion, light and dark. For each piece, element
// screenshots of the view mode's front view in its panel (.elev), its overview card's mini (.mini), the editor's
// 段と仕切り preview (.ed-front) and its row's mini in the editor's furniture list (.ed-mini):
// <key>-elev|mini|preview|edmini-<theme>.png. The script only drives the page, so the same file captures the
// before-set on an older tree.
//   node test/e2e/views-capture.mjs                                  every preset, desktop 1440 × 900 → test/out/views-capture/
//   node test/e2e/views-capture.mjs old out=test/out/views-before    the 46 older presets (the lock's before-set)
//   node test/e2e/views-capture.mjs only=shoebox,vanity              these presets only
//   node test/e2e/views-capture.mjs phone                            a 390 × 844 phone → test/out/views-capture-phone/
//                                                                    (to look at; the lock is the desktop set)
// The lock: node test/scene/baseline.mjs compare test/out/views-before test/out/views-capture (every file identical).
// Exit code 1 when a picture cannot be taken or the page logs an error.
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import * as model from '../../js/model.js';
import { launchApp, waitForReady, sleep, OUT_DIR } from '../browser.mjs';

const args = process.argv.slice(2);
const opt = (name) => args.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1) ?? null;
const PHONE = args.includes('phone');
const OLD = 46; // the presets of rounds 0 and 1: PRESET_KEYS.slice(0, 46)
const only = opt('only')?.split(',').filter(Boolean) ?? null;
const unknown = (only ?? []).filter((k) => !model.PRESET_KEYS.includes(k));
if (unknown.length) {
  console.log(`unknown preset keys: ${unknown.join(', ')}`);
  process.exit(2);
}
const KEYS = only ?? (args.includes('old') ? model.PRESET_KEYS.slice(0, OLD) : [...model.PRESET_KEYS]);
const OUT = path.resolve(opt('out') ?? path.join(OUT_DIR, PHONE ? 'views-capture-phone' : 'views-capture'));
const THEMES = (opt('themes') ?? 'light,dark').split(',');

// Software raster: GPU raster in SwiftShader can leave a few edge pixels different from one run to the next. The
// pictures need no WebGL (the 3D view is a stand-in), so the browser draws everything on the CPU.
{
  const { chromium } = createRequire(import.meta.url)('playwright');
  const launch = chromium.launch.bind(chromium);
  chromium.launch = (o = {}) => launch({
    ...o,
    args: ['--disable-gpu', '--disable-gpu-compositing', '--disable-gpu-rasterization', '--disable-partial-raster', '--force-color-profile=srgb'],
  });
}

// ------------------------------------------------------------------------------------------ the room

const T0 = 1793368800000;
const ROOM = 'r-views';
const fid = (key) => `f-${key}`;

// Cell ids in layout order (the main rows, then each block's rows) as `${key}-c1` …, block ids as `${key}-b1` …: the
// tape tilts and every list are the same on every run.
function withStableIds(f, key) {
  let n = 0;
  const rows = (list) => list.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, id: `${key}-c${(n += 1)}` })) }));
  const layout = { ...f.layout, rows: rows(f.layout.rows) };
  if (Array.isArray(f.layout.blocks)) layout.blocks = f.layout.blocks.map((b, i) => ({ ...b, id: `${key}-b${i + 1}`, rows: rows(b.rows) }));
  return { ...f, layout };
}

// Rows of pieces from the back-left corner, 40 cm apart, in catalog order: an older piece stands where it stood
// before the newer presets came (they come after it), and no two pieces meet, so no overlap note shows.
function buildSeed() {
  const W = 2000, D = 2000, GAP = 40;
  const furniture = {};
  let x = -W / 2 + GAP, z = -D / 2 + GAP, rowDepth = 0;
  KEYS.forEach((key) => {
    const f = withStableIds(model.createFurniture(key, { roomId: ROOM }), key);
    if (x + f.width > W / 2 - GAP) {
      x = -W / 2 + GAP;
      z += rowDepth + GAP;
      rowDepth = 0;
    }
    const i = model.PRESET_KEYS.indexOf(key);
    Object.assign(f, { name: `${model.PRESETS[key].label} ${key}`, x: x + f.width / 2, z: z + f.depth / 2, rotation: 0,
      createdAt: T0 + i, updatedAt: T0 + i });
    x += f.width + GAP;
    rowDepth = Math.max(rowDepth, f.depth);
    const errors = model.validateFurniture(f);
    if (errors.length) throw new Error(`${key}: ${errors.join(' / ')}`);
    furniture[fid(key)] = f;
  });
  if (z + rowDepth > D / 2) throw new Error('the pieces do not fit into the room');
  return {
    rooms: { [ROOM]: { name: '正面図', width: W, depth: D, height: 240, floor: 'oak', wall: '#e6e3dc', order: 0, createdAt: T0, updatedAt: T0 } },
    furniture, items: {},
  };
}
const SEED = buildSeed();

// ------------------------------------------------------------------------------------------ the page

const FAKE_SCENE = `export function createScene() {
  const noop = () => null;
  return new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : noop) });
}`;
const STILL = '*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }';
// The editor's room view without what stands above its furniture list (家具を追加 changes with the catalog), so a
// row's mini is drawn at the same place whatever the catalog holds.
const LIST_ONLY = '.ed-roomview > :not(:has(> .ed-flist)) { display: none !important; }';

let failures = 0;
let shots = 0;
const fail = (what, err) => {
  failures += 1;
  console.log(`  ✗ ${what}: ${String(err?.message ?? err).split('\n')[0]}`);
};

async function settle(page, ms = 60) {
  await page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));
  await sleep(ms);
}

async function snap(page, selector, file) {
  try {
    const target = page.locator(selector).first();
    await target.waitFor({ state: 'visible', timeout: 10000 });
    await target.screenshot({ path: path.join(OUT, file), animations: 'disabled', caret: 'hide', timeout: 15000 });
    shots += 1;
  } catch (err) {
    fail(file, err);
  }
}

async function runPass(theme) {
  const app = await launchApp({ mobile: PHONE, colorScheme: theme, seed: SEED, reducedMotion: 'reduce', wait: false });
  const { page, context } = app;
  try {
    await context.route('**/js/scene.js', (route) => route.fulfill({ status: 200, body: FAKE_SCENE, headers: { 'content-type': 'text/javascript; charset=utf-8' } }));
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 });
    await waitForReady(page, { timeout: 60000 });
    app.consoleErrors.length = 0; // the first load ran the real 3D view; only this one counts
    await page.addStyleTag({ content: STILL });
    await page.mouse.move(0, 0);
    const act = (name, ...a) => page.evaluate(([n, x]) => window.__shimai.actions[n](...x), [name, a]);
    const fullSheet = () => (PHONE ? page.evaluate(() => window.__shimai.ui.setSheet?.('full')) : null);
    const blur = () => page.evaluate(() => document.activeElement?.blur?.());
    await fullSheet();
    await settle(page, 300);

    // view mode: the overview's cards, then each piece's panel
    for (const key of KEYS) await snap(page, `.fcard[data-id="${fid(key)}"] .fcard-mini .mini`, `${key}-mini-${theme}.png`);
    for (const key of KEYS) {
      const label = `${SEED.furniture[fid(key)].name}の正面図`;
      await act('selectFurniture', fid(key));
      try {
        await page.waitForFunction((t) => document.querySelector('[data-screen="furniture"] .elev')?.getAttribute('aria-label') === t, label, { timeout: 10000 });
      } catch (err) {
        fail(`${key}: the furniture screen`, err);
        continue;
      }
      await fullSheet();
      await blur();
      await settle(page);
      await snap(page, '[data-screen="furniture"] .elev', `${key}-elev-${theme}.png`);
    }
    await act('selectFurniture', null);

    // edit mode: the furniture list's minis (nothing selected), then each piece's 段と仕切り preview
    await act('setMode', 'edit');
    await page.waitForFunction(() => window.__shimai.editor?.debugInfo?.().editing, null, { timeout: 15000 });
    await fullSheet();
    await settle(page, 300);
    const listOnly = await page.addStyleTag({ content: LIST_ONLY });
    await settle(page, 100);
    for (const key of KEYS) await snap(page, `.ed-frow[data-fid="${fid(key)}"] .ed-frow-mini .ed-mini`, `${key}-edmini-${theme}.png`);
    await listOnly.evaluate((n) => n.remove());
    for (const key of KEYS) {
      await act('selectFurniture', fid(key));
      try {
        await page.waitForFunction((id) => window.__shimai.editor.debugInfo().furnitureId === id
          && !document.querySelector('.ed-furnview')?.closest('[hidden]'), fid(key), { timeout: 10000 });
      } catch (err) {
        fail(`${key}: the editor's furniture view`, err);
        continue;
      }
      await fullSheet();
      await blur();
      await settle(page, 100);
      await snap(page, '.ed-furnview .ed-layout .ed-front', `${key}-preview-${theme}.png`);
    }
    if (app.consoleErrors.length) fail(`${theme}: console errors`, app.consoleErrors.slice(0, 5).join(' | '));
  } finally {
    await app.close();
  }
}

await mkdir(OUT, { recursive: true });
const t0 = Date.now();
for (const theme of THEMES) {
  const t = Date.now();
  await runPass(theme);
  console.log(`${PHONE ? 'phone' : 'desktop'} ${theme}: ${KEYS.length} presets in ${((Date.now() - t) / 1000).toFixed(1)} s (${shots} pictures so far)`);
}
console.log(`${shots} pictures in ${((Date.now() - t0) / 1000).toFixed(1)} s → ${OUT}${failures ? `, ${failures} failed` : ''}`);
process.exitCode = failures ? 1 : 0;
