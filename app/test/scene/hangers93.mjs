// ハンガーラックの形 in the scene (design 2026-11-18 §3, §5), with reduced motion (end states at once) except the
// animated pass:
//  - A型ハンガーラック: the A's feet in front and behind, its apex the top rail; 突っ張りハンガーラック: a pad on the floor
//    and one at the ceiling (its top), nothing else on the floor; 壁付けハンガー: on the wall at its y, the bar the top
//    rail; コーナーハンガーラック: the L of model.cornerArm, the side arm's cells with the piece's front, the back arm's
//    with the arm's front; カバー付きハンガーラック: every cell on the cover's one front, which rolls up while any of
//    them is open and comes down again;
//  - a real tap on every storage cell of the five: it selects and opens it, back() shuts it;
//  - edited pieces: a corner rack off its rule (one cell a row: a plain ハンガーラック), with three columns; an A with a
//    shelf row and a lower rail; a 突っ張り rack with four rows; a cover rack with a third row; the old ハンガーラック
//    is drawn as shipped (no look);
//  - added from the catalog, a 突っ張り rack is as tall as its room (main.js newPiece), other pieces as their preset;
//  - thumbnails; pictures of every piece shut and open, desktop light and dark, and phone.
//   node test/scene/hangers93.mjs                      every pass (desktop, phone, desktop-anim, desktop-dark)
//   node test/scene/hangers93.mjs pass=desktop         one pass
// Screenshots: test/out/hangers93/<pass>-<name>.png. Exit code 1 on any failure.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as model from '../../js/model.js';
import { launchScene, waitIdle, cover, tapAt, INSETS } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'out', 'hangers93');
const T = 1793368800000;
const args = process.argv.slice(2);
const passArg = args.find((a) => a.startsWith('pass='))?.slice(5).split(',') ?? null;
let failures = 0;
let checks = 0;

function check(label, ok, detail) {
  checks += 1;
  if (ok) return;
  failures += 1;
  console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`);
}

// ------------------------------------------------------------------------------------------- the pieces
const NEW = ['ahanger', 'tensionhanger', 'wallhanger', 'cornerhanger', 'coverhanger'];
const LOOK = { ahanger: 'aframe', tensionhanger: 'tension', wallhanger: 'wall', cornerhanger: 'corner', coverhanger: 'cover' };
const COVER_KEEP = 0.07;          // scene.js: the part of the cover's front left hanging, rolled up

const columns = (layout, n) => layout.rows.reduce((l, _, i) => model.setRowColumns(l, i, n), layout);
function edited(key, edit, size) {
  let f = model.createFurniture(key);
  if (size) f = { ...f, ...size };
  if (edit) f = { ...f, layout: edit(f.layout) };
  return f;
}
const VARIANTS = {
  'corner-plain': [edited('cornerhanger', (l) => columns(l, 1)), null],
  'corner-3cols': [edited('cornerhanger', (l) => columns(l, 3), { width: 150 }), 'corner'],
  'aframe-shelf': [edited('ahanger', (l) => model.insertRow(model.insertRow(l, 1, { h: 1, kinds: ['hang'] }), 2, { h: 0.5, kinds: ['shelf'] })),
    'aframe'],
  'tension-4rows': [edited('tensionhanger', (l) => model.setRowCount(l, 4)), 'tension'],
  'cover-3rows': [edited('coverhanger', (l) => model.setRowCount(l, 3)), 'cover'],
  'old-hangerrack': [model.createFurniture('hangerrack'), null],
};

// one piece per room, 2 cm off the back wall (a wall piece on it), every room 240 cm high
const ROOMS = {};
const FURNITURE = {};
function place(id, f) {
  const errors = model.validateFurniture(f);
  if (errors.length) throw new Error(`${id}: ${errors[0]}`);
  const width = Math.max(300, Math.ceil((f.width + 200) / 10) * 10);
  const depth = Math.max(280, Math.ceil((f.depth + 200) / 10) * 10);
  ROOMS[id] = { width, depth };
  const n = Object.keys(FURNITURE).length;
  const gap = model.isWallPiece(f) ? 0 : 2;
  FURNITURE[id] = { ...f, name: id, roomId: id, x: 0, z: -depth / 2 + f.depth / 2 + gap, rotation: 0, createdAt: T + n, updatedAt: T + n };
}
for (const key of NEW) place(`h-${key}`, model.createFurniture(key));
for (const [name, [f]] of Object.entries(VARIANTS)) place(`v-${name}`, f);

const CEILINGS = { 'ceil-255': 255, 'ceil-200': 200 };
function seed() {
  const rooms = {};
  Object.entries(ROOMS).forEach(([id, r], i) => {
    rooms[id] = { name: id, width: r.width, depth: r.depth, height: 240, floor: 'oak', wall: '#e6e3dc', order: i, createdAt: T, updatedAt: T };
  });
  // empty rooms for adding pieces from the catalog (ceiling): the 突っ張り rack takes the room's height
  for (const [id, height] of Object.entries(CEILINGS)) {
    rooms[id] = { name: id, width: 300, depth: 300, height, floor: 'oak', wall: '#e6e3dc', order: 90, createdAt: T, updatedAt: T };
  }
  return { rooms, furniture: structuredClone(FURNITURE), items: {} };
}

// ------------------------------------------------------------------------------------------- helpers
const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);
const settle = async (page) => {
  await page.waitForTimeout(60);
  await waitIdle(page, { timeout: 15000 });
};
const frames = (page, n = 1) => page.evaluate((k) => new Promise((resolve) => {
  let i = 0;
  const step = () => (++i >= k ? resolve() : requestAnimationFrame(step));
  requestAnimationFrame(step);
}), n);
const selection = (page) => act(page, 'return s.getState().selection;');
const info = (page) => act(page, 'return s.scene.debugInfo();');
const hangers = (page, fid) => act(page, 'return s.scene.debugHangers(p[0]);', fid);
const screenPoint = (page, fid, cid) => act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, cid);
const near = (a, b, tol) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol;
const storageOf = (id) => model.storageCells(FURNITURE[id]);

async function show(page, fid) {
  await act(page, 's.actions.switchRoom(p[0]);', FURNITURE[fid].roomId);
  await settle(page);
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);
}

async function shoot(page, ctx, name) {
  await page.screenshot({ path: path.join(OUT, `${ctx.pass}-${name}.png`) });
}

async function tapCell(page, ctx, fid, cell, label) {
  const pt = await screenPoint(page, fid, cell.id);
  if (!pt) {
    check(`${ctx.pass} ${label}: a point to tap`, false);
    return null;
  }
  await tapAt(page, ctx.mobile, pt);
  await settle(page);
  const sel = await selection(page);
  const i = await info(page);
  check(`${ctx.pass} ${label}: a tap selects and opens it`, sel.furnitureId === fid && sel.cellId === cell.id && i.openCellId === cell.id,
    { pt, sel, open: i.openCellId });
  return i;
}

async function tapAll(page, ctx, fid, name) {
  const p = ctx.pass;
  const cells = storageOf(fid);
  for (const c of cells) {
    await act(page, 's.actions.selectFurniture(p[0]);', fid);
    await settle(page);
    await tapCell(page, ctx, fid, c, `${name} ${c.label} (${c.kind})`);
    await act(page, 's.actions.back();');
    await settle(page);
    const i = await info(page);
    check(`${p} ${name} ${c.label}: back() shuts it`, i.openCellId === null && i.selectedFurnitureId === fid, { open: i.openCellId });
  }
  return cells.length;
}

// ------------------------------------------------------------------------------------------- the checks
// What each rack's builder made (debugHangers), against the model.
async function shapes(page, ctx) {
  const p = ctx.pass;
  for (const key of NEW) {
    const fid = `h-${key}`;
    const f = FURNITURE[fid];
    await show(page, fid);
    await shoot(page, ctx, key);
    const h = await hangers(page, fid);
    check(`${p} ${key}: built with its look`, h?.look === LOOK[key], h?.look);
    const cells = storageOf(fid);
    check(`${p} ${key}: every storage cell is a compartment`, h?.cells.length === cells.length, h?.cells.length);
    const d = h?.drawn;
    const x0 = f.x - f.width / 2, x1 = f.x + f.width / 2, z0 = f.z - f.depth / 2;
    const y = f.y ?? 0;
    check(`${p} ${key}: drawn within its width and from its back`, !!d && d.x0 >= x0 - 0.1 && d.x1 <= x1 + 0.1 && d.z0 >= z0 - 0.1, { d, x0, x1, z0 });
    check(`${p} ${key}: from its bottom (y ${y}) up to its height, not above`, !!d && near(d.y0, y, 0.6) && d.y1 <= y + f.height + 0.1 && d.y1 > y + f.height - 3,
      { d, y, H: f.height });
    if (key === 'ahanger') {
      check(`${p} A: the feet in front and behind`, near(h.foot, f.depth / 2 - 1.2 * Math.min(1.8, Math.max(0.8, model.PRESETS.ahanger.frame.side * 0.42)), 0.01)
        && d.z1 >= f.z + h.foot && d.z0 <= f.z - h.foot, h);
      check(`${p} A: the apex at the top`, h.railY > f.height - 3, h.railY);
    }
    if (key === 'tensionhanger') {
      check(`${p} 突っ張り: a pad on the floor and one at the ceiling`, h.pads[0][0] === 0 && h.pads[1][1] === f.height && f.height === 240, h.pads);
      check(`${p} 突っ張り: its top shelf`, h.levels.length === 1, h.levels);
    }
    if (key === 'wallhanger') {
      check(`${p} 壁付け: on the wall, ${f.y} cm up`, f.y === 160 && near(d.y0, 160, 0.1) && near(d.z0, z0, 0.1), d);
      check(`${p} 壁付け: two brackets and the bar near the top`, h.brackets.length === 2 && h.bar.y > f.height - 3, h);
    }
    if (key === 'cornerhanger') {
      const arm = model.cornerArm(f);
      check(`${p} corner: the arm as the model's`, JSON.stringify(h.arm) === JSON.stringify(arm), { built: h.arm, arm });
      for (const c of model.computeCells(f)) {
        const built = h.cells.find((q) => q.id === c.id);
        check(`${p} corner ${c.label}: its front at ${c.col === 0 ? 'the front' : 'the back arm\'s front'}`, near(built?.front, c.z1, 0.01)
          && near(c.z1, c.col === 0 ? f.depth / 2 : arm.z1, 1e-9), { built, z1: c.z1 });
      }
      check(`${p} corner: six posts, a shelf on each arm`, h.posts === 6 && h.levels.length === 1, h);
    }
    if (key === 'coverhanger') {
      check(`${p} cover: shut, every cell on its front`, h.cover.open === 0 && h.cover.panel === 1 && h.cells.every((c) => c.grouped), h);
    }
  }
}

// The cover rolls up while any cell is open, stays up while the selection moves between them, comes down after.
async function coverRoll(page, ctx) {
  const p = ctx.pass;
  const fid = 'h-coverhanger';
  const [hang, shelf] = storageOf(fid);
  await show(page, fid);
  await act(page, 's.actions.selectCell(p[0], p[1]);', fid, hang.id);
  if (ctx.motion === 'no-preference') {
    const seen = [];
    for (let k = 0; k < 6; k++) {
      await frames(page, 1);
      seen.push((await hangers(page, fid)).cover.open);
    }
    check(`${p} cover: it rolls up over several frames`, seen.some((v) => v > 0 && v < 1) && seen.every((v, i) => i === 0 || v >= seen[i - 1] - 1e-6), seen);
  }
  await settle(page);
  let h = await hangers(page, fid);
  check(`${p} cover: open for ${hang.label}, rolled up`, h.cover.open === 1 && near(h.cover.panel, COVER_KEEP, 0.005) && h.cover.roll > 3, h.cover);
  await shoot(page, ctx, 'cover-open-hang');
  await act(page, 's.actions.selectCell(p[0], p[1]);', fid, shelf.id);
  if (ctx.motion === 'no-preference') {
    const seen = [];
    for (let k = 0; k < 4; k++) {
      await frames(page, 1);
      seen.push((await hangers(page, fid)).cover.open);
    }
    check(`${p} cover: from one cell to the other it stays up`, seen.every((v) => v === 1), seen);
  }
  await settle(page);
  h = await hangers(page, fid);
  check(`${p} cover: open for ${shelf.label}`, h.cover.open === 1, h.cover);
  await shoot(page, ctx, 'cover-open-shelf');
  await act(page, 's.actions.back();');
  await settle(page);
  h = await hangers(page, fid);
  check(`${p} cover: back() brings it down`, h.cover.open === 0 && h.cover.panel === 1, h.cover);
}

// Added from the catalog (main.js newPiece): a 突っ張りハンガーラック is as tall as its room; every other piece keeps
// its preset's height.
async function ceiling(page, ctx) {
  const p = ctx.pass;
  for (const [room, height] of Object.entries(CEILINGS)) {
    await act(page, 's.actions.switchRoom(p[0]);', room);
    await settle(page);
    for (const key of ['tensionhanger', 'hangerrack', 'ahanger']) {
      await act(page, 'return s.actions.addFurniture(p[0]);', key);
      await settle(page);
      const f = (await act(page, 'return s.getState().furniture;')).filter((x) => x.roomId === room && x.type === key).at(-1);
      const want = key === 'tensionhanger' ? height : model.PRESETS[key].defaults.height;
      check(`${p} ${key} added in a room ${height} cm high: ${want} cm tall`, f?.height === want, f?.height);
      if (f) check(`${p} ${key} added: a valid piece`, model.validateFurniture(f).length === 0, model.validateFurniture(f));
    }
    if (room === 'ceil-255') await shoot(page, ctx, 'ceiling-255');
  }
}

async function taps(page, ctx) {
  let n = 0;
  for (const key of NEW) {
    await show(page, `h-${key}`);
    n += await tapAll(page, ctx, `h-${key}`, key);
  }
  check(`${ctx.pass} taps: every storage cell of the five was tapped`, n === NEW.reduce((s, key) => s + storageOf(`h-${key}`).length, 0) && n === 11, n);
}

async function variants(page, ctx) {
  const p = ctx.pass;
  for (const [name, [f, look]] of Object.entries(VARIANTS)) {
    const fid = `v-${name}`;
    await show(page, fid);
    await shoot(page, ctx, `v-${name}`);
    const h = await hangers(page, fid);
    check(`${p} ${name}: drawn ${look ? `with the look ${look}` : 'as the ハンガーラック (no look)'}`, (h?.look ?? null) === look && model.lookOf(f) === look, h?.look);
    await tapAll(page, ctx, fid, name);
  }
}

async function thumbnails(page, ctx, app) {
  const p = ctx.pass;
  const list = NEW.flatMap((key) => [[`h-${key}`, 'light'], [`h-${key}`, 'dark']]);
  const out = await page.evaluate(async (todo) => {
    const s = window.__shimai;
    const res = [];
    for (const [id, theme] of todo) {
      const f = s.getState().furniture.find((x) => x.id === id);
      res.push({ id, theme, url: await s.scene.renderThumbnail(f, { size: 160, theme }) });
    }
    return res;
  }, list);
  for (const r of out) {
    const ok = typeof r.url === 'string' && r.url.startsWith('data:image/png;base64,');
    check(`${p} thumbnail of ${FURNITURE[r.id].type} (${r.theme}) is a PNG`, ok, typeof r.url);
    if (ok) await writeFile(path.join(OUT, `${p}-thumb-${FURNITURE[r.id].type}-${r.theme}.png`), Buffer.from(r.url.split(',')[1], 'base64'));
  }
  check(`${p} thumbnails: one per piece and theme`, out.length === NEW.length * 2, out.length);
  check(`${p} thumbnails: no console errors`, app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
}

// Pictures to look at: every piece shut, and with its first compartment open.
async function pictures(page, ctx) {
  for (const key of NEW) {
    const fid = `h-${key}`;
    await show(page, fid);
    await shoot(page, ctx, key);
    const c = storageOf(fid)[0];
    await act(page, 's.actions.selectCell(p[0], p[1]);', fid, c.id);
    await settle(page);
    check(`${ctx.pass} pictures ${key}: ${c.label} opens`, (await info(page)).openCellId === c.id);
    await shoot(page, ctx, `${key}-open`);
    await act(page, 's.actions.back();');
    await settle(page);
  }
}

const SECTIONS = { shapes, coverRoll, ceiling, taps, variants, thumbnails, pictures };
const PASSES = [
  { pass: 'desktop', mobile: false, theme: 'light', motion: 'reduce', sections: ['shapes', 'coverRoll', 'ceiling', 'taps', 'variants', 'thumbnails', 'pictures'] },
  { pass: 'phone', mobile: true, theme: 'light', motion: 'reduce', sections: ['shapes', 'coverRoll', 'taps', 'pictures'] },
  { pass: 'desktop-anim', mobile: false, theme: 'light', motion: 'no-preference', sections: ['coverRoll'] },
  { pass: 'desktop-dark', mobile: false, theme: 'dark', motion: 'reduce', sections: ['pictures'] },
];

async function run(ctx) {
  console.log(`\n[${ctx.pass}]`);
  const app = await launchScene({ mobile: ctx.mobile, colorScheme: ctx.theme, reducedMotion: ctx.motion, seed: seed() });
  const { page } = app;
  try {
    await cover(page, INSETS[ctx.mobile ? 'phone' : 'desktop'].half);
    for (const name of ctx.sections) {
      const t0 = Date.now();
      try {
        await SECTIONS[name](page, ctx, app);
      } catch (error) {
        check(`${ctx.pass} ${name}: runs to the end`, false, String(error?.stack ?? error).split('\n').slice(0, 3).join(' | '));
      }
      console.log(`  ${name}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    }
    check(`[${ctx.pass}] no console errors`, app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
  } finally {
    await app.close();
  }
}

await mkdir(OUT, { recursive: true });
for (const ctx of PASSES) {
  if (passArg && !passArg.includes(ctx.pass)) continue;
  const t0 = Date.now();
  await run(ctx);
  console.log(`  (${ctx.pass}: ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
console.log(`\n${checks - failures} of ${checks} checks passed`);
process.exitCode = failures ? 1 : 0;
