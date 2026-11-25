// The new fronts of 第3弾 in the scene (design 2026-11-12 §3.2, §5.2), with reduced motion (end states at once) except
// the pass that says otherwise:
//  - レンジ台: a フラップ扉 hinged on its bottom edge (debugVariants: one flap, 80°), dropping forward and staying above
//    the floor; a tap into the open compartment keeps it, a tap on the dropped flap's handle shuts it;
//  - テレビ台（フラップ扉）: the two flap cells of the middle column one flap (one mover, the board between them set
//    back); a tap on the shut flap opens the cell at that height, a tap on the sibling keeps the flap down, a tap on its
//    handle shuts it;
//  - フラップ式の下駄箱: four flaps of their own that tilt 35° with a bin on their backs (the selection volume is the
//    bin's); a tap into the bin keeps it, a tap on the flap shuts it;
//  - 折れ戸のクローゼット: two pairs of two panels folding at their jambs (−85° / +170°), every cell behind on the one
//    group; a tap on a shut door opens the cell behind the tapped point, the selection moves between 枕棚 and
//    ハンガーパイプ with the doors folded, a tap on a folded door shuts them from either cell;
//  - スライド式本棚: the gap's and the mover's columns as model.slideFront says; a tap on a back cell slides the unit
//    over the gap (its cells travel with it and still answer taps where they are now), the back shelf shows where the
//    unit stood; selecting a cell of the unit lets it go home;
//  - 食器棚（引き戸）: two glass panels on the top row and shelf boards behind them, wooden ones below;
//  - 引き戸のワードローブ, 引き戸の下駄箱: plain sliding panels; プラスチックチェスト: a wooden top board, 押入れチェスト: none;
//  - システムキッチン（開き扉）, カップボード, 洗面化粧台 ×2, テレビ台（引き出し）: data only — they draw and open;
//  - a real tap on every storage cell of these 15 pieces: it selects and opens it, nothing reaches under the floor,
//    back() shuts it;
//  - a search glow behind each kind of new front (a flap, a fold door, the back shelf), also while it is open;
//  - a box standing in the fold closet: the shut door answers for the cell, the box behind the folded doors for itself;
//  - edited pieces: flap cells split into columns and rows, a tall flap of three cells, a run broken by another split,
//    a stored flap in a wagon, in a desk's pedestal and low over a thin bottom board (its angle cut at the floor); a
//    fold closet with three rows, with a 「なし」, one pair wide, and with a drawer (no fold doors); a slide shelf with
//    2 and 4 columns, with two rows, and with the rule broken (a plain bookcase: nothing moves); the smallest and the
//    largest sizes;
//  - thumbnails; pictures of every piece shut and open in light and dark.
//   node test/scene/fronts88.mjs                       every pass (desktop, desktop-edit, phone, desktop-anim, desktop-dark)
//   node test/scene/fronts88.mjs pass=desktop          one pass (run them one by one on a slow machine)
//   node test/scene/fronts88.mjs only=flaprange,taps   these sections only (flaprange, flaptvboard, flapshoebox, foldcloset,
//                                                      slideshelf, slidecupboard, plain, dataonly, glow, closetbox, taps,
//                                                      thumbnails, variants, sizes, pictures), in the passes that run them
//   node test/scene/fronts88.mjs scene=<file>          serve another js/scene.js (to check that this test sees what is missing)
// Screenshots: test/out/fronts88/<pass>-<name>.png. Exit code 1 on any failure.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as model from '../../js/model.js';
import { launchScene, waitIdle, cover, tapAt, INSETS } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'out', 'fronts88');
const T = 1793368800000;
const args = process.argv.slice(2);
const passArg = args.find((a) => a.startsWith('pass='))?.slice(5).split(',') ?? null;
const onlyArg = args.find((a) => a.startsWith('only='))?.slice(5).split(',') ?? null;
const sceneFile = args.find((a) => a.startsWith('scene='))?.slice(6) ?? null;
let failures = 0;
let checks = 0;

function check(label, ok, detail) {
  checks += 1;
  if (ok) return;
  failures += 1;
  console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`);
}

// ------------------------------------------------------------------------------------------- the pieces
// the 15 presets of 第3弾 that are not beds or the 畳ユニット (those are beds88.mjs's)
const NEW = ['plasticchest', 'oshiirechest', 'slidewardrobe', 'foldcloset', 'slideshelf', 'doorkitchen', 'slidecupboard', 'flaprange',
  'counterboard', 'vanitydrawer', 'vanityslide', 'flapshoebox', 'slideshoebox', 'flaptvboard', 'drawertvboard'];
const GAP = 0.25;                // scene.js: the gap round a front
const FLAP_OPEN = 80;            // degrees, as scene.js
const FLAP_TILT = 35;
const FOLD_OPEN = 85;

// edited pieces, through the editor's own functions (a stored フラップ扉 where the editor does not offer one is set
// straight into the layout: the scene draws it wherever it is)
const kindsOf = (layout, rowIdx, list) => list.reduce((l, k, i) => model.setCellKind(l, l.rows[rowIdx].cells[i].id, k), layout);
const columns = (layout, n) => layout.rows.reduce((l, _, i) => model.setRowColumns(l, i, n), layout);
const lastKind = (layout, kind) => model.setCellKind(layout, layout.rows[layout.rows.length - 1].cells[0].id, kind);
function edited(key, edit, size) {
  let f = model.createFurniture(key);
  if (size) f = { ...f, ...size };
  if (edit) f = { ...f, layout: edit(f.layout) };
  return f;
}
// name → [furniture, what debugVariants must say: flaps (cells per flap, in order), fold (pairs | null), slide ([gap, mover] | null)]
const VARIANTS = {
  'flap-cols': [edited('flaprange', (l) => kindsOf(model.setRowColumns(model.setRowCount(l, 4), 2, 2), 2, ['flap', 'flap'])), { flaps: [1, 1, 1] }],
  'flap-tv3': [edited('flaptvboard', (l) => model.setRowCount(l, 3), { height: 62 }), { flaps: [3] }],
  'flap-tvsplit': [edited('flaptvboard', (l) => model.setRowColumns(l, 0, 4)), { flaps: [1, 1] }],
  'flap-shoe33': [edited('flapshoebox', (l) => columns(model.setRowCount(l, 3), 3)), { flaps: [1, 1, 1, 1, 1, 1, 1, 1, 1], bins: 9 }],
  'flap-shoe1': [edited('flapshoebox', (l) => columns(l, 1)), { flaps: [1, 1], bins: 2 }],
  'flap-wagon': [edited('deskwagon', (l) => lastKind(model.setCellKind(l, l.rows[1].cells[0].id, 'flap'), 'flap')), { flaps: [1, 1] }],
  'flap-desk': [edited('desk', (l) => {
    const next = structuredClone(l);
    const rows = next.blocks[0].rows;
    rows[0].cells[0].kind = 'flap';
    rows[rows.length - 1].cells[0].kind = 'flap';
    return next;
  }), { flaps: [1, 1] }],
  // a low flap over a 1.5 cm bottom board: opened all the way its handle would dip under the floor
  'flap-floor': [edited('foldcloset', (l) => {
    const next = structuredClone(model.setRowCount(l, 12));
    next.rows.forEach((r, i) => Object.assign(r, { h: 1, cells: [{ id: r.cells[0].id, kind: i === 11 ? 'flap' : 'shelf', w: 1 }] }));
    return next;
  }, { width: 80, height: 100 }), { flaps: [1], cut: true }],
  'fold-3rows': [edited('foldcloset', (l) => kindsOf(model.setRowColumns(model.setRowCount(l, 3), 1, 2), 2, ['shelf'])), { fold: 2 }],
  'fold-void': [edited('foldcloset', (l) => kindsOf(model.setRowColumns(l, 1, 2), 1, ['hang', 'void'])), { fold: 2 }],
  'fold-narrow': [edited('foldcloset', null, { width: 90 }), { fold: 1 }],
  'fold-drawer': [edited('foldcloset', (l) => lastKind(model.setRowCount(l, 3), 'drawer')), {}],
  'slide-2': [edited('slideshelf', (l) => columns(l, 2)), { slide: [1, 0] }],
  'slide-4': [edited('slideshelf', (l) => columns(l, 4), { width: 120 }), { slide: [2, 3] }],
  'slide-rows2': [edited('slideshelf', (l) => model.setRowCount(l, 2), { height: 60 }), { slide: [1, 2] }],
  'slide-broken': [edited('slideshelf', (l) => model.setRowColumns(l, 1, 2)), { plain: true }],
  'slide-drawer': [edited('slideshelf', (l) => model.setCellKind(l, l.rows[4].cells[1].id, 'drawer')), {}],
};
// the smallest size the model takes at the preset's proportions (whole cm), and the largest (LIMITS.dimMax wide)
const SIZED = ['flaprange', 'flapshoebox', 'flaptvboard', 'foldcloset', 'slideshelf', 'slidecupboard', 'plasticchest'];
function smallest(key) {
  const base = model.createFurniture(key);
  for (let k = 0.08; k <= 1; k += 0.02) {
    const dim = (v) => Math.max(model.LIMITS.dimMin, Math.round(v * k));
    const f = { ...base, width: dim(base.width), depth: dim(base.depth), height: dim(base.height) };
    if (!model.validateFurniture(f).length) return f;
  }
  return base;
}
const SIZES = Object.fromEntries(SIZED.flatMap((key) => [
  [`${key}-small`, smallest(key)],
  [`${key}-large`, { ...model.createFurniture(key), width: model.LIMITS.dimMax, depth: 150, height: 236 }],
]));

// one piece per room, 2 cm off the back wall, every room 240 cm high
const ROOMS = {};
const FURNITURE = {};
function place(id, f) {
  const errors = model.validateFurniture(f);
  if (errors.length) throw new Error(`${id}: ${errors[0]}`);
  const width = Math.max(300, Math.ceil((f.width + 200) / 10) * 10);
  const depth = Math.max(280, Math.ceil((f.depth + 200) / 10) * 10);
  ROOMS[id] = { width, depth };
  const n = Object.keys(FURNITURE).length;
  FURNITURE[id] = { ...f, name: id, roomId: id, x: 0, z: -depth / 2 + f.depth / 2 + 2, rotation: 0, createdAt: T + n, updatedAt: T + n };
}
for (const key of NEW) place(`f8-${key}`, model.createFurniture(key));
for (const [name, [f]] of Object.entries(VARIANTS)) place(`v-${name}`, f);
for (const [name, f] of Object.entries(SIZES)) place(`s-${name}`, f);
// a 引き出しケース standing in a fold closet, under its ハンガーパイプ (closetbox section)
place('k-closet', model.createFurniture('foldcloset'));
{
  const sup = { ...FURNITURE['k-closet'], id: 'k-closet' };
  const cell = model.computeCells(sup).find((c) => c.kind === 'hang');
  const box = { ...model.createFurniture('drawercase'), id: 'k-box' };
  const spot = model.findSpotInCell([sup], sup, cell, box);
  if (!spot) throw new Error('k-box: no place in the closet');
  FURNITURE['k-box'] = { ...box, name: 'k-box', roomId: 'k-closet', x: spot.x, z: spot.z, rotation: 0, restsOn: 'k-closet', restsIn: cell.id, createdAt: T + 999, updatedAt: T + 999 };
  delete FURNITURE['k-box'].id;
}

const cellsOf = (id) => model.computeCells(FURNITURE[id]);
const storageOf = (id) => model.storageCells(FURNITURE[id]);
const cellBy = (id, label) => cellsOf(id).find((c) => c.label === label);
// a piece-local point (cm) in room cm: every piece stands unturned
const roomPt = (id, x, y, z) => ({ x: x + FURNITURE[id].x, y, z: z + FURNITURE[id].z });

// search hits behind a flap, a fold door and on the back shelf (glow section)
const GLOW = [
  { item: 'f8-item-pad', name: 'コントローラー', fid: 'f8-flaptvboard', cell: cellBy('f8-flaptvboard', 'フラップ扉の中・下') },
  { item: 'f8-item-coat', name: 'ダッフルコート', fid: 'f8-foldcloset', cell: cellBy('f8-foldcloset', 'ハンガーパイプ') },
  { item: 'f8-item-album', name: '卒業アルバム', fid: 'f8-slideshelf', cell: cellBy('f8-slideshelf', '奥3段目') },
];

function seed() {
  const rooms = {};
  Object.entries(ROOMS).forEach(([id, r], i) => {
    rooms[id] = { name: id, width: r.width, depth: r.depth, height: 240, floor: 'oak', wall: '#e6e3dc', order: i, createdAt: T, updatedAt: T };
  });
  const items = {};
  for (const g of GLOW) {
    items[g.item] = { roomId: g.fid, furnitureId: g.fid, cellId: g.cell.id, name: g.name, note: '', photo: null, createdAt: T, updatedAt: T };
  }
  return { rooms, furniture: structuredClone(FURNITURE), items };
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
const fronts = (page, fid) => act(page, 'return s.scene.debugFronts(p[0]);', fid);
const variantsOf = (page, fid) => act(page, 'return s.scene.debugVariants(p[0]);', fid);
const motion = (page, fid, cid) => act(page, 'return s.scene.debugMotion(p[0], p[1]);', fid, cid);
const moverBox = (page, fid, cid) => act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', fid, cid);
const screenPoint = (page, fid, cid) => act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, cid);
const project = (page, pt) => act(page, 'return s.scene.debugProject(p[0]);', pt);
const visible = async (page, fid) => (await act(page, 'return s.scene.debugScreenRect(p[0]);', fid))?.visible ?? null;
const near = (a, b, tol) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol;
// mover and world boxes ± 0.3 cm
const boxNear = (a, b, tol = 0.3) => !!a && !!b && ['x0', 'x1', 'y0', 'y1', 'z0', 'z1'].every((k) => near(a[k], b[k], tol));
const same = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
const inside = (pt, v) => !!pt && !!v && pt.x > v.left + 2 && pt.x < v.right - 2 && pt.y > v.top + 2 && pt.y < v.bottom - 2;
// nothing of a mover under the floor (a piece on the floor; 0.05 cm for the rounding)
const overFloor = (b) => !b || b.y0 >= -0.05;
const pairsOpen = (fold) => !!fold && fold.every((q) => (q.hinge === 'left'
  ? near(q.angles[0], -FOLD_OPEN, 0.01) && near(q.angles[1], 2 * FOLD_OPEN, 0.01)
  : near(q.angles[0], FOLD_OPEN, 0.01) && near(q.angles[1], -2 * FOLD_OPEN, 0.01)));
const pairsShut = (fold) => !!fold && fold.every((q) => q.angles[0] === 0 && q.angles[1] === 0);

async function show(page, fid) {
  await act(page, 's.actions.switchRoom(p[0]);', FURNITURE[fid].roomId);
  await settle(page);
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);
}

async function shoot(page, ctx, name) {
  await page.screenshot({ path: path.join(OUT, `${ctx.pass}-${name}.png`) });
}

// Taps a room point (cm) when it shows in the uncovered area; false (and a failed check) when it does not.
async function tapRoom(page, ctx, fid, pt, label) {
  const at = pt ? await project(page, pt) : null;
  const v = await visible(page, fid);
  const ok = inside(at, v);
  check(`${ctx.pass} ${label}: the point shows in the uncovered area`, ok, { pt, at, v });
  if (!ok) return false;
  await tapAt(page, ctx.mobile, at);
  await settle(page);
  return true;
}

// A real tap on a compartment (where the scene's own picking answers for it): it is selected and open. The scene's
// debugInfo afterwards, or null.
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

async function shut(page, fid) {
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);
}

// The piece is selected, nothing of it open (after a tap that should have shut a front).
async function shutBy(page, ctx, fid, label) {
  const sel = await selection(page);
  const i = await info(page);
  check(`${ctx.pass} ${label}: it shuts, the piece stays selected`, sel.furnitureId === fid && !sel.cellId && i.openCellId === null && i.selectedFurnitureId === fid,
    { sel, open: i.openCellId });
}

// While something moves (the animated pass): `read` every frame for a few frames, then once more settled.
async function watch(page, read, n = 5) {
  const seen = [];
  for (let k = 0; k < n; k++) {
    await frames(page, 1);
    seen.push(await read());
  }
  await settle(page);
  seen.push(await read());
  return seen;
}
const rising = (list) => list.every((v, i) => i === 0 || v >= list[i - 1] - 1e-6);

// ------------------------------------------------------------------------------------------- the checks
// レンジ台: one フラップ扉 on its bottom edge; it drops forward 80° and stays above the floor; a tap into the open
// compartment keeps it, a tap on the handle of the dropped flap shuts it.
async function flaprange(page, ctx) {
  const fid = 'f8-flaprange';
  const p = ctx.pass;
  const flap = cellBy(fid, 'フラップ扉の中');
  const h = flap.y1 - flap.y0 - 2 * GAP;
  await show(page, fid);
  await shoot(page, ctx, 'flaprange');
  let V = await variantsOf(page, fid);
  const one = V?.flaps[0];
  check(`${p} flaprange: one flap over its フラップ扉 cell, no tilt, no bin`, V?.flaps.length === 1 && same(one.cells, [flap.id]) && one.tilt === false && one.bin === false,
    V?.flaps);
  check(`${p} flaprange: it opens to ${FLAP_OPEN}° and stands shut`, one?.open === FLAP_OPEN && one?.angle === 0, one);
  check(`${p} flaprange: a board and its handle`, same(one?.mats, ['front', 'metal']), one?.mats);
  check(`${p} flaprange: no fold doors, no slide front, no glass, no wooden top`, V?.fold === null && V?.slide === null && V?.glass.panels === 0 && V?.woodTop === false, V);
  const M = await motion(page, fid, flap.id);
  check(`${p} flaprange: the cell moves as a flap, alone on its mover`, M?.kind === 'flap' && M.grouped === 1 && M.reach > h * 0.9, M);
  const closed = await moverBox(page, fid, flap.id);
  check(`${p} flaprange: the shut flap covers its cell`, near(closed?.x0, flap.x0 + GAP, 0.05) && near(closed?.x1, flap.x1 - GAP, 0.05)
    && near(closed?.y0, flap.y0 + GAP, 0.05) && near(closed?.y1, flap.y1 - GAP, 0.05), { closed, flap });

  // a tap drops it
  const pt = await screenPoint(page, fid, flap.id);
  await tapAt(page, ctx.mobile, pt);
  let seen = null;
  if (ctx.motion !== 'reduce') {
    seen = await watch(page, async () => [(await variantsOf(page, fid)).flaps[0].angle, (await moverBox(page, fid, flap.id)).y0]);
  } else {
    await frames(page, 3);
    const i3 = await info(page);
    check(`${p} flaprange (reduced motion): the flap is down at once`, !i3.animating && (await variantsOf(page, fid)).flaps[0].angle === FLAP_OPEN, i3.animating);
    await settle(page);
  }
  if (seen) {
    check(`${p} flaprange (animated): the angle only grows, to ${FLAP_OPEN}°`, rising(seen.map((s) => s[0])) && seen[seen.length - 1][0] === FLAP_OPEN, seen);
    check(`${p} flaprange (animated): never under the floor on the way`, seen.every((s) => s[1] >= -0.05), seen);
  }
  let sel = await selection(page);
  let i = await info(page);
  check(`${p} flaprange: a tap on the flap selects and opens its cell`, sel.cellId === flap.id && i.openCellId === flap.id, { pt, sel, open: i.openCellId });
  V = await variantsOf(page, fid);
  check(`${p} flaprange: the flap stands at ${FLAP_OPEN}°`, V.flaps[0].angle === FLAP_OPEN, V.flaps[0]);
  const open = await moverBox(page, fid, flap.id);
  check(`${p} flaprange: it dropped forward on its bottom edge`, !!open && open.z1 > closed.z1 + h * 0.6 && open.y1 < closed.y1 - h * 0.5
    && near(open.x0, closed.x0, 0.05) && near(open.x1, closed.x1, 0.05), { closed, open });
  check(`${p} flaprange: nothing under the floor`, overFloor(open) && open.y0 > 0, open);
  check(`${p} flaprange: the selection volume is the compartment's`, same(i.volumes, [`${fid}/${flap.id}`]), i.volumes);
  await shoot(page, ctx, 'flaprange-open');

  // into the compartment: it stays; on the handle of the dropped flap: it shuts
  if (await tapRoom(page, ctx, fid, roomPt(fid, (flap.x0 + flap.x1) / 2, flap.y0 + 0.15, flap.z1 - flap.depth * 0.35), 'flaprange: the floor of the open compartment')) {
    sel = await selection(page);
    V = await variantsOf(page, fid);
    check(`${p} flaprange: a tap into the open compartment keeps it`, sel.cellId === flap.id && V.flaps[0].angle === FLAP_OPEN, { sel, angle: V.flaps[0].angle });
  }
  V = await variantsOf(page, fid);
  if (await tapRoom(page, ctx, fid, V.flaps[0].grip, 'flaprange: the handle of the dropped flap')) {
    await shutBy(page, ctx, fid, 'flaprange: a tap on the dropped flap');
    V = await variantsOf(page, fid);
    check(`${p} flaprange: the flap is back up`, V.flaps[0].angle === 0 && boxNear(await moverBox(page, fid, flap.id), closed), V.flaps[0]);
  }
  await shut(page, fid);
}

// テレビ台（フラップ扉）: the two flap cells of the middle column are one flap with the board between them set back.
async function flaptvboard(page, ctx) {
  const fid = 'f8-flaptvboard';
  const p = ctx.pass;
  const top = cellBy(fid, 'フラップ扉の中・上');
  const low = cellBy(fid, 'フラップ扉の中・下');
  await show(page, fid);
  await shoot(page, ctx, 'flaptvboard');
  let V = await variantsOf(page, fid);
  check(`${p} flaptvboard: one flap over both cells of the middle column, as the model`, V?.flaps.length === 1 && same(V.flaps[0].cells, [top.id, low.id])
    && same(V.flaps[0].cells, model.flapRuns(FURNITURE[fid])[0].cells), V?.flaps);
  check(`${p} flaptvboard: it opens to ${FLAP_OPEN}°`, V?.flaps[0].open === FLAP_OPEN && V.flaps[0].angle === 0, V?.flaps[0]);
  const F = await fronts(page, fid);
  check(`${p} flaptvboard: the board between the two cells is set back`, F?.setBack === 1, F?.setBack);
  const closed = await moverBox(page, fid, top.id);
  check(`${p} flaptvboard: the two cells share the mover`, same(closed, await moverBox(page, fid, low.id)) && (await motion(page, fid, low.id))?.grouped === 2, closed);
  check(`${p} flaptvboard: the shut flap spans both cells`, near(closed?.y0, low.y0 + GAP, 0.05) && near(closed?.y1, top.y1 - GAP, 0.05)
    && near(closed?.x0, top.x0 + GAP, 0.05) && near(closed?.x1, top.x1 - GAP, 0.05), { closed });

  // the shut flap answers for the cell at the tapped height
  await tapCell(page, ctx, fid, low, 'flaptvboard: the shut flap at the lower cell');
  V = await variantsOf(page, fid);
  const open = await moverBox(page, fid, low.id);
  check(`${p} flaptvboard: the flap is down (${FLAP_OPEN}°), above the floor`, V.flaps[0].angle === FLAP_OPEN && overFloor(open) && open.z1 > closed.z1 + 15, { angle: V.flaps[0].angle, open });
  await shoot(page, ctx, 'flaptvboard-open');
  // the sibling: the flap stays down
  const pt = await screenPoint(page, fid, top.id);
  await tapAt(page, ctx.mobile, pt);
  await frames(page, 1);
  const oneFrame = await moverBox(page, fid, top.id);
  await settle(page);
  let sel = await selection(page);
  const i = await info(page);
  check(`${p} flaptvboard: a tap on the upper cell selects it`, sel.cellId === top.id && i.openCellId === top.id, { pt, sel, open: i.openCellId });
  check(`${p} flaptvboard: the flap stays down, one frame later and settled`, boxNear(oneFrame, open) && boxNear(await moverBox(page, fid, top.id), open), { oneFrame, open });
  check(`${p} flaptvboard: the selection volume is the upper cell's`, same(i.volumes, [`${fid}/${top.id}`]), i.volumes);
  // its handle shuts it
  V = await variantsOf(page, fid);
  if (await tapRoom(page, ctx, fid, V.flaps[0].grip, 'flaptvboard: the handle of the dropped flap')) {
    await shutBy(page, ctx, fid, 'flaptvboard: a tap on the dropped flap');
    check(`${p} flaptvboard: the flap is back up`, boxNear(await moverBox(page, fid, top.id), closed));
  }
  // the handle of the shut flap opens the cell at its height (the upper one)
  await shut(page, fid);
  V = await variantsOf(page, fid);
  if (await tapRoom(page, ctx, fid, V.flaps[0].grip, 'flaptvboard: the handle of the shut flap')) {
    sel = await selection(page);
    const want = [top, low].find((c) => V.flaps[0].grip.y >= c.y0 - 1 && V.flaps[0].grip.y <= c.y1 + 1) ?? top;
    check(`${p} flaptvboard: a tap on the shut flap's handle opens the cell at that height`, sel.cellId === want.id && (await info(page)).openCellId === want.id,
      { sel, want: want.label });
  }
  await shut(page, fid);
}

// フラップ式の下駄箱: four flaps of their own, tilting 35° with a bin for the shoes.
async function flapshoebox(page, ctx) {
  const fid = 'f8-flapshoebox';
  const p = ctx.pass;
  const cells = storageOf(fid);
  await show(page, fid);
  await shoot(page, ctx, 'flapshoebox');
  let V = await variantsOf(page, fid);
  check(`${p} flapshoebox: four flaps, one per cell`, V?.flaps.length === 4 && same(V.flaps.map((d) => d.cells), cells.map((c) => [c.id])), V?.flaps.map((d) => d.cells));
  check(`${p} flapshoebox: each tilts ${FLAP_TILT}° and carries a bin`, V?.flaps.every((d) => d.tilt && d.bin && d.open === FLAP_TILT && d.angle === 0
    && same(d.mats, ['front', 'metal', 'ply'])), V?.flaps);
  const closed = {};
  for (const c of cells) closed[c.id] = await moverBox(page, fid, c.id);
  check(`${p} flapshoebox: four movers`, new Set(cells.map((c) => JSON.stringify(closed[c.id]))).size === 4, closed);
  for (const [k, c] of cells.entries()) {
    await shut(page, fid);
    const i = await tapCell(page, ctx, fid, c, `flapshoebox ${c.label}`);
    V = await variantsOf(page, fid);
    check(`${p} flapshoebox ${c.label}: its flap stands at ${FLAP_TILT}°, the others shut`, V.flaps.every((d, n) => d.angle === (n === k ? FLAP_TILT : 0)), V.flaps.map((d) => d.angle));
    const open = await moverBox(page, fid, c.id);
    const h = c.y1 - c.y0;
    check(`${p} flapshoebox ${c.label}: it tilted forward, above the floor`, !!open && open.z1 > closed[c.id].z1 + h * 0.4 && open.y1 < closed[c.id].y1 - h * 0.08 && overFloor(open),
      { closed: closed[c.id], open });
    check(`${p} flapshoebox ${c.label}: the selection volume is its bin's`, same(i?.volumes, [`${fid}/${c.id}`]), i?.volumes);
    if (k !== 0) continue;
    await shoot(page, ctx, 'flapshoebox-open');
    // into the bin: it stays; on the flap: it shuts
    if (await tapRoom(page, ctx, fid, V.flaps[0].inside, 'flapshoebox: the inside of the bin')) {
      const sel = await selection(page);
      check(`${p} flapshoebox: a tap into the bin keeps it`, sel.cellId === c.id && (await variantsOf(page, fid)).flaps[0].angle === FLAP_TILT, sel);
    }
    V = await variantsOf(page, fid);
    if (await tapRoom(page, ctx, fid, V.flaps[0].grip, 'flapshoebox: the handle of the tilted flap')) {
      await shutBy(page, ctx, fid, 'flapshoebox: a tap on the tilted flap');
      check(`${p} flapshoebox: the flap is back up`, boxNear(await moverBox(page, fid, c.id), closed[c.id]));
    }
  }
  await shut(page, fid);
}

// 折れ戸のクローゼット: two pairs folding at their jambs, every cell behind on the one group.
async function foldcloset(page, ctx) {
  const fid = 'f8-foldcloset';
  const p = ctx.pass;
  const shelf = cellBy(fid, '枕棚');
  const hang = cellBy(fid, 'ハンガーパイプ');
  const rule = model.foldRule(FURNITURE[fid]);
  await show(page, fid);
  await shoot(page, ctx, 'foldcloset');
  let V = await variantsOf(page, fid);
  check(`${p} foldcloset: two pairs, hinged left and right, as the model`, V?.fold?.length === 2 && same(V.fold.map((q) => [q.key, q.hinge]), rule.pairs.map((q) => [q.key, q.hinge]))
    && same(V.fold.map((q) => q.hinge), ['left', 'right']), V?.fold);
  check(`${p} foldcloset: the doors stand shut`, pairsShut(V?.fold), V?.fold);
  const closed = await moverBox(page, fid, shelf.id);
  check(`${p} foldcloset: both cells are on the doors' group`, same(closed, await moverBox(page, fid, hang.id)) && (await motion(page, fid, shelf.id))?.grouped === 2
    && (await motion(page, fid, hang.id))?.grouped === 2, closed);
  check(`${p} foldcloset: the shut doors cover the whole front`, near(closed?.x0, rule.x0 + GAP, 0.05) && near(closed?.x1, rule.x1 - GAP, 0.05)
    && near(closed?.y0, rule.y0 + GAP, 0.05) && near(closed?.y1, rule.y1 - GAP, 0.05), { closed, rule });

  // a tap on the shut doors over the 枕棚 folds them
  const pt = await screenPoint(page, fid, shelf.id);
  await tapAt(page, ctx.mobile, pt);
  if (ctx.motion !== 'reduce') {
    const seen = await watch(page, async () => (await variantsOf(page, fid)).fold.map((q) => q.angles));
    check(`${p} foldcloset (animated): each pair's second panel turns the other way, twice as far, all the way`,
      seen.every((s) => s.every(([a, b]) => near(b, -2 * a, 0.02))) && rising(seen.map((s) => -s[0][0])) && rising(seen.map((s) => s[1][0])), seen);
  } else {
    await frames(page, 3);
    const i3 = await info(page);
    check(`${p} foldcloset (reduced motion): the doors are folded at once`, !i3.animating && pairsOpen((await variantsOf(page, fid)).fold), i3.animating);
    await settle(page);
  }
  let sel = await selection(page);
  let i = await info(page);
  check(`${p} foldcloset: a tap on the shut doors over the 枕棚 selects and opens it`, sel.cellId === shelf.id && i.openCellId === shelf.id, { pt, sel, open: i.openCellId });
  V = await variantsOf(page, fid);
  check(`${p} foldcloset: both pairs fold together (∓${FOLD_OPEN}°, ±${2 * FOLD_OPEN}°)`, pairsOpen(V.fold), V.fold);
  const open = await moverBox(page, fid, shelf.id);
  check(`${p} foldcloset: the folded pairs stand out at the jambs, above the floor`, !!open && open.z1 > closed.z1 + 25 && overFloor(open)
    && near(open.x0, closed.x0, 2.5) && near(open.x1, closed.x1, 2.5), { closed, open });
  await shoot(page, ctx, 'foldcloset-open');

  // the hanger rail shows: a tap there selects it, the doors stay folded
  const pt2 = await screenPoint(page, fid, hang.id);
  await tapAt(page, ctx.mobile, pt2);
  await frames(page, 1);
  const oneFrame = (await variantsOf(page, fid)).fold;
  await settle(page);
  sel = await selection(page);
  i = await info(page);
  check(`${p} foldcloset: a tap on the ハンガーパイプ (doors folded) selects it`, sel.cellId === hang.id && i.openCellId === hang.id, { pt2, sel, open: i.openCellId });
  check(`${p} foldcloset: the doors stay folded, one frame later and settled`, pairsOpen(oneFrame) && pairsOpen((await variantsOf(page, fid)).fold), oneFrame);
  check(`${p} foldcloset: the selection volume is the ハンガーパイプ's`, same(i.volumes, [`${fid}/${hang.id}`]), i.volumes);
  await shoot(page, ctx, 'foldcloset-hang');
  // … and back to the 枕棚 the same way
  await tapCell(page, ctx, fid, shelf, 'foldcloset: the 枕棚 (doors folded)');
  check(`${p} foldcloset: the doors are still folded`, pairsOpen((await variantsOf(page, fid)).fold));

  // a tap on a folded door shuts them, from either cell
  for (const from of [shelf, hang]) {
    await act(page, 's.actions.selectCell(p[0], p[1]);', fid, from.id);
    await settle(page);
    V = await variantsOf(page, fid);
    check(`${p} foldcloset: folded with ${from.label} open`, pairsOpen(V.fold), V.fold);
    if (await tapRoom(page, ctx, fid, V.fold[0].grip, `foldcloset: the folded left pair (${from.label} open)`)) {
      await shutBy(page, ctx, fid, `foldcloset: a tap on a folded door (${from.label} open)`);
      check(`${p} foldcloset: the doors are back (${from.label} was open)`, pairsShut((await variantsOf(page, fid)).fold) && boxNear(await moverBox(page, fid, from.id), closed));
    }
  }
  // the handle of a shut door opens the cell behind it
  await shut(page, fid);
  V = await variantsOf(page, fid);
  const behind = [shelf, hang].find((c) => V.fold[1].grip.y >= c.y0 && V.fold[1].grip.y <= c.y1);
  if (await tapRoom(page, ctx, fid, V.fold[1].grip, 'foldcloset: the handle of the shut right pair')) {
    sel = await selection(page);
    check(`${p} foldcloset: a tap on a shut door's handle opens the cell behind it`, !!behind && sel.cellId === behind.id && pairsOpen((await variantsOf(page, fid)).fold),
      { sel, behind: behind?.label });
  }
  await shut(page, fid);
}

// スライド式本棚: the unit beside the gap slides over it when a cell of the back shelf is selected.
async function slideshelf(page, ctx) {
  const fid = 'f8-slideshelf';
  const p = ctx.pass;
  const sf = model.slideFront(FURNITURE[fid]);
  const cells = cellsOf(fid);
  const byId = (id) => cells.find((c) => c.id === id);
  const unit = sf.units.find((u) => u.moves);
  const still = sf.units.find((u) => !u.moves);
  const back = sf.back.cells.map(byId);
  const riding = unit.cells.map(byId);
  await show(page, fid);
  await shoot(page, ctx, 'slideshelf');
  let V = await variantsOf(page, fid);
  check(`${p} slideshelf: the gap is column 1, the mover column 2, travelling ${sf.dx} cm (model.slideFront)`, sf.gap.col === 1 && sf.mover === 2 && near(sf.dx, -29.5, 1e-6)
    && V?.slide?.gap === 1 && V.slide.mover === 2 && near(V.slide.dx, sf.dx, 0.01), V?.slide);
  check(`${p} slideshelf: the back cells and the unit's cells are the model's`, same(V?.slide?.back, sf.back.cells) && same(V?.slide?.riding, unit.cells), V?.slide);
  check(`${p} slideshelf: the unit stands at home`, V?.slide?.travel === 0, V?.slide?.travel);
  const home = await moverBox(page, fid, riding[2].id);
  check(`${p} slideshelf: the unit's cells and the back cells have the unit as their mover; the other unit's have none`,
    !!home && same(home, await moverBox(page, fid, back[2].id)) && (await moverBox(page, fid, byId(still.cells[2]).id)) === null, home);
  const M = await motion(page, fid, back[2].id);
  check(`${p} slideshelf: the back cells share the group (5), a 棚 that travels ${sf.dx} cm`, M?.kind === 'shelf' && M.grouped === 5 && near(M.amount, sf.dx, 0.01), M);
  const homePt = await screenPoint(page, fid, riding[2].id);

  // a tap on a back cell: the unit slides over the gap
  const pt = await screenPoint(page, fid, back[2].id);
  await tapAt(page, ctx.mobile, pt);
  if (ctx.motion !== 'reduce') {
    const seen = await watch(page, async () => (await variantsOf(page, fid)).slide.travel);
    check(`${p} slideshelf (animated): the unit only travels towards the gap, all the way`, rising(seen.map((v) => -v)) && near(seen[seen.length - 1], sf.dx, 0.01), seen);
  } else {
    await frames(page, 3);
    const i3 = await info(page);
    check(`${p} slideshelf (reduced motion): the unit is over the gap at once`, !i3.animating && near((await variantsOf(page, fid)).slide.travel, sf.dx, 0.01), i3.animating);
    await settle(page);
  }
  let sel = await selection(page);
  let i = await info(page);
  check(`${p} slideshelf: a tap on ${back[2].label} (through the gap) selects and opens it`, sel.cellId === back[2].id && i.openCellId === back[2].id, { pt, sel, open: i.openCellId });
  V = await variantsOf(page, fid);
  check(`${p} slideshelf: the unit travelled ${sf.dx} cm`, near(V.slide.travel, sf.dx, 0.01), V.slide.travel);
  const away = await moverBox(page, fid, riding[2].id);
  check(`${p} slideshelf: it moved sideways only, over the gap`, !!away && near(away.x0 - home.x0, sf.dx, 0.3) && near(away.x1 - home.x1, sf.dx, 0.3)
    && near(away.y0, home.y0, 0.05) && near(away.y1, home.y1, 0.05) && near(away.z0, home.z0, 0.05) && near(away.z1, home.z1, 0.05) && overFloor(away), { home, away });
  check(`${p} slideshelf: the back shelf shows where the unit stood`, near(V.slide.opening.x, (unit.x0 + unit.x1) / 2 + FURNITURE[fid].x, 0.6), V.slide.opening);
  check(`${p} slideshelf: the selection volume is ${back[2].label}'s`, same(i.volumes, [`${fid}/${back[2].id}`]), i.volumes);
  await shoot(page, ctx, 'slideshelf-open');
  // the back cell again, where it shows now: it stays; another back cell: the unit stays over the gap
  await tapCell(page, ctx, fid, back[2], `slideshelf: ${back[2].label} again (where the unit stood)`);
  check(`${p} slideshelf: the unit stays over the gap`, near((await variantsOf(page, fid)).slide.travel, sf.dx, 0.01));
  const pt2 = await screenPoint(page, fid, back[0].id);
  await tapAt(page, ctx.mobile, pt2);
  await frames(page, 1);
  const oneFrame = (await variantsOf(page, fid)).slide.travel;
  await settle(page);
  sel = await selection(page);
  check(`${p} slideshelf: a tap on ${back[0].label} selects it, the unit stays (one frame later and settled)`, sel.cellId === back[0].id && near(oneFrame, sf.dx, 0.01)
    && near((await variantsOf(page, fid)).slide.travel, sf.dx, 0.01), { pt2, sel, oneFrame });

  // the unit's own cells travelled with it: a tap on one where it is now selects it, and the unit goes home
  const awayPt = await screenPoint(page, fid, riding[2].id);
  check(`${p} slideshelf: the unit's cell answers where the unit is now (left of its home on screen)`, !!awayPt && !!homePt && awayPt.x < homePt.x - 20, { homePt, awayPt });
  await tapAt(page, ctx.mobile, awayPt);
  await settle(page);
  sel = await selection(page);
  i = await info(page);
  check(`${p} slideshelf: a tap on the moved unit selects its cell ${riding[2].label}`, sel.cellId === riding[2].id && i.openCellId === riding[2].id, { awayPt, sel, open: i.openCellId });
  V = await variantsOf(page, fid);
  check(`${p} slideshelf: the unit is back home`, V.slide.travel === 0 && boxNear(await moverBox(page, fid, riding[2].id), home), V.slide.travel);
  check(`${p} slideshelf: the selection volume is ${riding[2].label}'s`, same(i.volumes, [`${fid}/${riding[2].id}`]), i.volumes);
  await shoot(page, ctx, 'slideshelf-unit');
  // a cell of the unit that stays: nothing moves
  await shut(page, fid);
  await tapCell(page, ctx, fid, byId(still.cells[1]), 'slideshelf: a cell of the unit that stays');
  check(`${p} slideshelf: nothing moves for it`, (await variantsOf(page, fid)).slide.travel === 0);
  // back() from a back cell: the unit goes home
  await act(page, 's.actions.selectCell(p[0], p[1]);', fid, back[4].id);
  await settle(page);
  check(`${p} slideshelf: ${back[4].label} (the bottom row) opens the same way`, near((await variantsOf(page, fid)).slide.travel, sf.dx, 0.01));
  await act(page, 's.actions.back();');
  await settle(page);
  check(`${p} slideshelf: back() sends the unit home`, (await variantsOf(page, fid)).slide.travel === 0 && (await info(page)).openCellId === null);
  await shut(page, fid);
}

// 食器棚（引き戸）: glass sliding panels on the top row with shelf boards behind them, wooden panels below.
async function slidecupboard(page, ctx) {
  const fid = 'f8-slidecupboard';
  const p = ctx.pass;
  const top = cellBy(fid, '上の引き戸の中');
  const low = cellBy(fid, '下の引き戸の中');
  await show(page, fid);
  await shoot(page, ctx, 'slidecupboard');
  const V = await variantsOf(page, fid);
  check(`${p} slidecupboard: the top row is the glass one (model.glassSlideRows)`, same(model.glassSlideRows(FURNITURE[fid]), [top.row]));
  const boards = Math.min(4, Math.max(0, Math.round((top.y1 - top.y0) / 28) - 1));
  check(`${p} slidecupboard: two panels with a pane (the top row's), ${boards} shelf boards behind them`, V?.glass.panels === 2 && V.glass.boards === boards && boards > 0, V?.glass);
  check(`${p} slidecupboard: no flap, fold door, slide front or wooden top`, same(V?.flaps, []) && V?.fold === null && V?.slide === null && V?.woodTop === false, V);
  for (const [c, name] of [[top, 'glass'], [low, 'wood']]) {
    await shut(page, fid);
    const closed = await moverBox(page, fid, c.id);
    await tapCell(page, ctx, fid, c, `slidecupboard ${c.label}`);
    const open = await moverBox(page, fid, c.id);
    check(`${p} slidecupboard ${c.label}: a panel slid aside`, !!open && !boxNear(open, closed, 5) && near(open.y0, closed.y0, 0.05) && near(open.z1, closed.z1, 0.5), { closed, open });
    if (c === top) await shoot(page, ctx, 'slidecupboard-open');
    // on the panels of the open compartment: it shuts
    if (await tapRoom(page, ctx, fid, open && { x: (open.x0 + open.x1) / 2, y: (c.y0 + c.y1) / 2 + (c.y1 - c.y0) * 0.3, z: open.z1 }, `slidecupboard: the ${name} panels of the open compartment`)) {
      await shutBy(page, ctx, fid, `slidecupboard: a tap on the ${name} panels`);
    }
  }
  check(`${p} slidecupboard: still two panes after opening both`, (await variantsOf(page, fid)).glass.panels === 2);
  await shut(page, fid);
}

// 引き戸のワードローブ, 引き戸の下駄箱: plain panels. プラスチックチェスト: the wooden top board; 押入れチェスト: none.
async function plain(page, ctx) {
  const p = ctx.pass;
  for (const key of ['slidewardrobe', 'slideshoebox']) {
    const fid = `f8-${key}`;
    await show(page, fid);
    await shoot(page, ctx, key);
    const V = await variantsOf(page, fid);
    check(`${p} ${key}: plain sliding panels (no pane, no boards behind), nothing else new`, same(V?.glass, { panels: 0, boards: 0 }) && same(V.flaps, []) && V.fold === null
      && V.slide === null && V.woodTop === false, V);
    const c = storageOf(fid).find((x) => x.kind === 'slide');
    const closed = await moverBox(page, fid, c.id);
    await tapCell(page, ctx, fid, c, `${key} ${c.label}`);
    check(`${p} ${key}: a panel slid aside`, !boxNear(await moverBox(page, fid, c.id), closed, 5));
    await shoot(page, ctx, `${key}-open`);
    await shut(page, fid);
  }
  for (const [key, wood] of [['plasticchest', true], ['oshiirechest', false]]) {
    const fid = `f8-${key}`;
    await show(page, fid);
    await shoot(page, ctx, key);
    const V = await variantsOf(page, fid);
    check(`${p} ${key}: ${wood ? 'a wooden top board' : 'no wooden top'}`, V?.woodTop === wood, V?.woodTop);
    const f = FURNITURE[fid];
    const e = (await act(page, 'return s.scene.debugShapes(p[0]);', fid))?.extent;
    check(`${p} ${key}: the piece keeps its footprint and height`, near(e?.x0, -f.width / 2, 0.05) && near(e?.x1, f.width / 2, 0.05) && near(e?.y1, f.height, 0.05), e);
    const c = storageOf(fid)[0];
    const closed = await moverBox(page, fid, c.id);
    await tapCell(page, ctx, fid, c, `${key} ${c.label}`);
    const open = await moverBox(page, fid, c.id);
    check(`${p} ${key}: the top drawer came out`, !!open && open.z1 > closed.z1 + 8, { closed, open });
    await shoot(page, ctx, `${key}-open`);
    await shut(page, fid);
  }
}

// The presets that are data only: they draw with the fronts their rows say, and open.
async function dataonly(page, ctx) {
  const p = ctx.pass;
  const want = {
    doorkitchen: { closed: 2, leaves: 0 },              // シンク前 and グリル shut by fixed panels
    counterboard: { closed: 0, leaves: 8 },             // four doors over the counter, four under the drawers
    vanitydrawer: null, vanityslide: null, drawertvboard: { closed: 0, leaves: 0 },
  };
  for (const [key, w] of Object.entries(want)) {
    const fid = `f8-${key}`;
    await show(page, fid);
    await shoot(page, ctx, key);
    const V = await variantsOf(page, fid);
    check(`${p} ${key}: none of the new fronts`, same(V?.flaps, []) && V?.fold === null && V?.slide === null && same(V?.glass, { panels: 0, boards: 0 }) && V?.woodTop === false, V);
    const F = await fronts(page, fid);
    if (w) check(`${p} ${key}: ${w.closed} closed panels, ${w.leaves} leaf doors`, F?.closed.length === w.closed && F?.leaves.length === w.leaves, { closed: F?.closed.length, leaves: F?.leaves.length });
    const cells = storageOf(fid);
    const c = cells.find((x) => x.kind === 'door') ?? cells[0];
    await tapCell(page, ctx, fid, c, `${key} ${c.label}`);
    await shoot(page, ctx, `${key}-open`);
    await shut(page, fid);
  }
}

// A search glow behind each kind of new front: it shows, the item's cell opens (the front moves), the glow stays.
async function glow(page, ctx) {
  const p = ctx.pass;
  for (const g of GLOW) {
    const key = `${g.fid}/${g.cell.id}`;
    const type = FURNITURE[g.fid].type;
    await show(page, g.fid);
    await act(page, 's.actions.setQuery(p[0]);', g.name);
    await settle(page);
    let i = await info(page);
    check(`${p} glow ${type}: the search lights ${g.cell.label}`, same(i.glowCells, [key]), i.glowCells);
    await shoot(page, ctx, `glow-${type}`);
    await act(page, 's.actions.revealItem(p[0]);', g.item);
    await settle(page);
    i = await info(page);
    const V = await variantsOf(page, g.fid);
    const moved = type === 'flaptvboard' ? V.flaps[0].angle === FLAP_OPEN : type === 'foldcloset' ? pairsOpen(V.fold) : near(V.slide.travel, V.slide.dx, 0.01);
    check(`${p} glow ${type}: the item's cell opens and its front moves`, i.openCellId === g.cell.id && moved, { open: i.openCellId, V });
    check(`${p} glow ${type}: the glow stays while it is open`, same(i.glowCells, [key]), i.glowCells);
    await shoot(page, ctx, `glow-${type}-open`);
    await act(page, 's.actions.clearQuery(); s.actions.back(); s.actions.back();');
    await settle(page);
    check(`${p} glow ${type}: gone with the search`, same((await info(page)).glowCells, []));
  }
}

// A 引き出しケース standing in the fold closet: the shut door before it answers for the cell behind (not for the box), with
// the doors folded the box answers, and they stay folded while the box or a drawer of it is selected.
async function closetbox(page, ctx) {
  const fid = 'k-closet';
  const p = ctx.pass;
  const hang = cellsOf(fid).find((c) => c.kind === 'hang');
  const box = FURNITURE['k-box'];
  await show(page, fid);
  await shoot(page, ctx, 'closetbox');
  check(`${p} closetbox: the box stands in the closet's ハンガーパイプ`, (await act(page, 'const f = s.getState().furniture.find((x) => x.id === "k-box"); return f && f.restsIn;')) === hang.id);
  const door = { x: box.x, y: hang.y0 + box.height / 2, z: FURNITURE[fid].z + FURNITURE[fid].depth / 2 + 2.5 };
  if (await tapRoom(page, ctx, fid, door, 'closetbox: the shut door before the box')) {
    const sel = await selection(page);
    check(`${p} closetbox: a tap on the shut door before the box opens the cell behind it`, sel.furnitureId === fid && sel.cellId === hang.id && pairsOpen((await variantsOf(page, fid)).fold), sel);
  }
  await shoot(page, ctx, 'closetbox-open');
  await tapAt(page, ctx.mobile, await screenPoint(page, 'k-box', null));
  await settle(page);
  let sel = await selection(page);
  let i = await info(page);
  check(`${p} closetbox: with the doors folded a tap on the box selects it`, sel.furnitureId === 'k-box' && !sel.cellId, sel);
  check(`${p} closetbox: the doors stay folded for it`, pairsOpen((await variantsOf(page, fid)).fold) && i.openCells.includes(`${fid}/${hang.id}`), i.openCells);
  const drawer = model.storageCells(box)[0];
  await tapAt(page, ctx.mobile, await screenPoint(page, 'k-box', drawer.id));
  await settle(page);
  sel = await selection(page);
  i = await info(page);
  check(`${p} closetbox: a tap on the box's drawer opens it, the doors still folded`, sel.furnitureId === 'k-box' && sel.cellId === drawer.id && i.openCellId === drawer.id
    && pairsOpen((await variantsOf(page, fid)).fold), { sel, open: i.openCells });
  await shoot(page, ctx, 'closetbox-drawer');
  await shut(page, fid);
  check(`${p} closetbox: selecting the closet shuts its doors`, pairsShut((await variantsOf(page, fid)).fold));
}

// A real tap on every storage cell of a piece: it selects and opens it, no mover reaches under the floor, back() shuts
// it. Returns how many cells were tapped.
async function tapAll(page, ctx, fid, name) {
  const p = ctx.pass;
  const cells = storageOf(fid);
  for (const c of cells) {
    await shut(page, fid);
    await tapCell(page, ctx, fid, c, `${name} ${c.label} (${c.kind})`);
    const b = await moverBox(page, fid, c.id);
    check(`${p} ${name} ${c.label}: nothing under the floor`, overFloor(b), b);
    await act(page, 's.actions.back();');
    await settle(page);
    const i = await info(page);
    check(`${p} ${name} ${c.label}: back() shuts it`, i.openCellId === null && i.selectedFurnitureId === fid, { open: i.openCellId, selected: i.selectedFurnitureId });
  }
  return cells.length;
}

async function taps(page, ctx) {
  let n = 0;
  for (const key of NEW) {
    await show(page, `f8-${key}`);
    n += await tapAll(page, ctx, `f8-${key}`, key);
  }
  check(`${ctx.pass} taps: every storage cell of the ${NEW.length} pieces was tapped`, n === NEW.reduce((sum, key) => sum + storageOf(`f8-${key}`).length, 0) && n > 70, n);
}

// The fronts of an open cell stand at their end states (flap angle, fold angles, slide travel).
async function endState(page, ctx, fid, name, c) {
  const p = ctx.pass;
  const V = await variantsOf(page, fid);
  const flap = V.flaps.find((d) => d.cells.includes(c.id));
  if (flap) check(`${p} ${name} ${c.label}: its flap stands at the angle it opens to`, flap.angle === flap.open && flap.open > 0, flap);
  if (V.fold && c.kind !== 'void' && (c.partRole ?? 'main') === 'main') check(`${p} ${name} ${c.label}: the doors are folded`, pairsOpen(V.fold), V.fold);
  if (V.slide) {
    const want = V.slide.back.includes(c.id) ? V.slide.dx : 0;
    check(`${p} ${name} ${c.label}: the unit ${want ? 'is over the gap' : 'stands at home'}`, near(V.slide.travel, want, 0.01), V.slide.travel);
  }
}

// Edited pieces: they draw as the model's rules say, every storage cell takes a real tap, the fronts reach their end
// states, nothing goes under the floor.
async function variants(page, ctx) {
  const p = ctx.pass;
  for (const [name, [f, want]] of Object.entries(VARIANTS)) {
    const fid = `v-${name}`;
    await show(page, fid);
    await shoot(page, ctx, `v-${name}`);
    const V = await variantsOf(page, fid);
    const runs = model.flapRuns(f);
    check(`${p} ${name}: its flaps are the model's runs (${JSON.stringify(want.flaps ?? [])} cells)`, same(V?.flaps.map((d) => d.cells), runs.map((r) => r.cells))
      && same(V.flaps.map((d) => d.cells.length), want.flaps ?? []), V?.flaps.map((d) => d.cells.length));
    if (want.bins != null) check(`${p} ${name}: ${want.bins} bins`, V?.flaps.filter((d) => d.bin).length === want.bins, V?.flaps.map((d) => d.bin));
    if (want.cut) {
      check(`${p} ${name}: the low flap's angle is cut at the floor`, V?.flaps[0].open < FLAP_OPEN && V.flaps[0].open > 30, V?.flaps[0]);
    } else {
      check(`${p} ${name}: every flap opens all the way`, V?.flaps.every((d) => d.open === (d.tilt ? FLAP_TILT : FLAP_OPEN)), V?.flaps.map((d) => d.open));
    }
    const rule = model.foldRule(f);
    check(`${p} ${name}: ${want.fold ? `${want.fold} fold pair(s), as the model` : 'no fold doors'}`, want.fold
      ? V?.fold?.length === want.fold && rule?.pairs.length === want.fold && pairsShut(V.fold) : V?.fold === null && rule === null, V?.fold);
    const sf = model.slideFront(f);
    check(`${p} ${name}: ${want.slide ? `a slide front (gap ${want.slide[0]}, mover ${want.slide[1]}), as the model` : 'no slide front'}`, want.slide
      ? same([V?.slide?.gap, V?.slide?.mover], want.slide) && same([sf?.gap.col, sf?.mover], want.slide) && near(V.slide.dx, sf.dx, 0.01) && V.slide.travel === 0
      : V?.slide === null && sf === null, V?.slide);
    if (want.plain) {
      // a plain bookcase: no cell has a mover or shares one
      const cells = storageOf(fid);
      const boxes = [];
      const groups = [];
      for (const c of cells) {
        boxes.push(await moverBox(page, fid, c.id));
        groups.push((await motion(page, fid, c.id))?.grouped);
      }
      check(`${p} ${name}: a plain bookcase — no cell has a mover or a group`, boxes.every((b) => b === null) && groups.every((g) => g === 1), { boxes: boxes.filter(Boolean).length, groups });
    }
    // every storage cell: tap, end state, floor
    const cells = storageOf(fid);
    let shot = false;
    for (const c of cells) {
      await shut(page, fid);
      await tapCell(page, ctx, fid, c, `${name} ${c.label} (${c.kind})`);
      await endState(page, ctx, fid, name, c);
      const b = await moverBox(page, fid, c.id);
      check(`${p} ${name} ${c.label}: nothing under the floor`, overFloor(b), b);
      const fresh = c.kind === 'flap' || (want.fold && c.kind !== 'drawer') || (want.slide && sf.back.cells.includes(c.id));
      if (!shot && (fresh || c === cells[cells.length - 1])) {
        shot = true;
        await shoot(page, ctx, `v-${name}-open`);
      }
    }
    await act(page, 's.actions.back();');
    await settle(page);
    const end = await variantsOf(page, fid);
    check(`${p} ${name}: everything is shut again`, end.flaps.every((d) => d.angle === 0) && (!end.fold || pairsShut(end.fold)) && (!end.slide || end.slide.travel === 0), end);
  }
}

// The smallest and the largest sizes: they draw, every cell opens (the action), the new front takes a real tap, the
// fronts reach their end states above the floor.
async function sizes(page, ctx) {
  const p = ctx.pass;
  const fresh = (fid) => {
    const f = FURNITURE[fid];
    const cells = storageOf(fid);
    const sf = model.slideFront(f);
    return cells.find((c) => c.kind === 'flap') ?? (sf && cells.find((c) => sf.back.cells.includes(c.id)))
      ?? (model.foldRule(f) && cells[0]) ?? cells.find((c) => c.kind === 'slide') ?? cells[0];
  };
  for (const name of Object.keys(SIZES)) {
    const fid = `s-${name}`;
    const f = FURNITURE[fid];
    await show(page, fid);
    await shoot(page, ctx, `s-${name}`);
    const V = await variantsOf(page, fid);
    check(`${p} ${name} (${f.width}×${f.depth}×${f.height}): its fronts are the model's`, same(V?.flaps.map((d) => d.cells), model.flapRuns(f).map((r) => r.cells))
      && (V?.fold?.length ?? 0) === (model.foldRule(f)?.pairs.length ?? 0) && !!V?.slide === !!model.slideFront(f)
      && (V?.glass.panels ?? 0) === 2 * model.glassSlideRows(f).length && V?.woodTop === (f.type === 'plasticchest'), V);
    for (const c of storageOf(fid)) {
      await act(page, 's.actions.selectCell(p[0], p[1]);', fid, c.id);
      await settle(page);
      const i = await info(page);
      check(`${p} ${name} ${c.label}: it opens`, i.openCellId === c.id, i.openCellId);
      await endState(page, ctx, fid, name, c);
      const b = await moverBox(page, fid, c.id);
      check(`${p} ${name} ${c.label}: nothing under the floor`, overFloor(b), b);
    }
    const c = fresh(fid);
    await shut(page, fid);
    await tapCell(page, ctx, fid, c, `${name} ${c.label} (${c.kind})`);
    await endState(page, ctx, fid, name, c);
    await shoot(page, ctx, `s-${name}-open`);
    await shut(page, fid);
  }
}

// renderThumbnail of the 15 pieces (light and dark): PNG data URLs.
async function thumbnails(page, ctx, app) {
  const p = ctx.pass;
  const list = NEW.flatMap((key) => [[`f8-${key}`, 'light'], [`f8-${key}`, 'dark']]);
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

// Pictures to look at (the dark pass): every piece shut, and with its new front (or its first compartment) open.
async function pictures(page, ctx) {
  for (const key of NEW) {
    const fid = `f8-${key}`;
    const f = FURNITURE[fid];
    await show(page, fid);
    await shoot(page, ctx, key);
    const cells = storageOf(fid);
    const sf = model.slideFront(f);
    const c = cells.find((x) => x.kind === 'flap') ?? (sf && cells.find((x) => sf.back.cells.includes(x.id))) ?? cells.find((x) => x.kind === 'slide') ?? cells[0];
    await act(page, 's.actions.selectCell(p[0], p[1]);', fid, c.id);
    await settle(page);
    check(`${ctx.pass} pictures ${key}: ${c.label} opens`, (await info(page)).openCellId === c.id);
    await shoot(page, ctx, `${key}-open`);
    await act(page, 's.actions.back();');
    await settle(page);
  }
}

const SECTIONS = { flaprange, flaptvboard, flapshoebox, foldcloset, slideshelf, slidecupboard, plain, dataonly, glow, closetbox, taps, thumbnails, variants, sizes, pictures };
const PASSES = [
  { pass: 'desktop', mobile: false, theme: 'light', motion: 'reduce',
    sections: ['flaprange', 'flaptvboard', 'flapshoebox', 'foldcloset', 'slideshelf', 'slidecupboard', 'plain', 'dataonly', 'glow', 'closetbox', 'taps', 'thumbnails'] },
  { pass: 'desktop-edit', mobile: false, theme: 'light', motion: 'reduce', sections: ['variants', 'sizes'] },
  { pass: 'phone', mobile: true, theme: 'light', motion: 'reduce', sections: ['flaprange', 'flaptvboard', 'flapshoebox', 'foldcloset', 'slideshelf', 'slidecupboard'] },
  { pass: 'desktop-anim', mobile: false, theme: 'light', motion: 'no-preference', sections: ['flaprange', 'flaptvboard', 'foldcloset', 'slideshelf'] },
  { pass: 'desktop-dark', mobile: false, theme: 'dark', motion: 'reduce', sections: ['pictures'] },
];

async function run(ctx) {
  console.log(`\n[${ctx.pass}]`);
  const app = await launchScene({ mobile: ctx.mobile, colorScheme: ctx.theme, reducedMotion: ctx.motion, seed: seed() });
  const { page } = app;
  try {
    if (sceneFile) {
      // only for checking this test against another build of the scene
      const body = await readFile(path.resolve(sceneFile));
      await app.context.route('**/js/scene.js', (route) => route.fulfill({ status: 200, body, headers: { 'content-type': 'text/javascript; charset=utf-8' } }));
      await page.reload();
      await page.waitForFunction(() => window.__shimai?.scene?.debugInfo?.().warmed, null, { timeout: 60000, polling: 100 });
      app.consoleErrors.length = 0;
    }
    await cover(page, INSETS[ctx.mobile ? 'phone' : 'desktop'].half);
    for (const name of ctx.sections) {
      if (onlyArg && !onlyArg.includes(name)) continue;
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
  if (onlyArg && !ctx.sections.some((s) => onlyArg.includes(s))) continue;
  const t0 = Date.now();
  await run(ctx);
  console.log(`  (${ctx.pass}: ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
console.log(`\n${checks - failures} of ${checks} checks passed`);
process.exitCode = failures ? 1 : 0;
