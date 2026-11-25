// The leaf doors and closed fronts of 家じゅうの収納 in the scene (design 2026-11-06 §4.1, §4.2, §4.13, §7.2), with
// reduced motion (end states at once) except the pass that says otherwise:
//  - 下駄箱: one tall door per column (debugFronts: 2 wood leaves × 5 cells, outer hinges, 8 boards set back), the cells
//    of a column on one mover and the two columns not, each door swinging out on its own side; a tap opens the shared
//    door, a tap on a sibling keeps it open (one frame later too, when animated), a tap on the open door shuts it;
//  - 背の高い下駄箱: a mirror on the left door only, casting no shadow and turning with the door; 14 boards set back;
//  - 食器棚: glass upper doors over ①②, the lower doors one-cell wooden leaves of their own;
//  - システムキッチン: シンク前 and グリル shut by fixed panels, which select the piece and open nothing;
//  - 吊り戸棚: two tall doors on a piece that hangs at y 150 and stays there while a door opens;
//  - キッチンボード, サニタリーチェスト, テレビ台: one-cell leaves (no board set back);
//  - a tap on a shut leaf's handle or knob opens the row at that height (BASE's grouped-front rule), a tap on an open
//    leaf's handle shuts it;
//  - コレクションケース: round 1's glass doors, now leaves, its boards kept;
//  - reduced motion: the shared door jumps open, stays open on the sibling, jumps closed;
//  - a search glow on a 下駄箱 cell, also while its door is open;
//  - thumbnails of the new pieces; pictures of every leaf, mirror, glass and closed panel in light and dark.
//   node test/scene/fronts68.mjs                       every pass (desktop, phone, desktop-anim, desktop-dark)
//   node test/scene/fronts68.mjs pass=desktop          one pass (desktop | phone | desktop-anim | desktop-dark)
//   node test/scene/fronts68.mjs only=shoebox,handles  these sections only (shoebox, tallshoebox, cupboard, systemkitchen,
//                                                      wallcabinet, onecell, handles, glasscase, reduced, glow, thumbnails,
//                                                      pictures), in the passes that run them
//   node test/scene/fronts68.mjs scene=<file>          serve another js/scene.js (to check that this test sees what is missing)
// Screenshots: test/out/fronts68/<pass>-<name>.png. Exit code 1 on any failure.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as model from '../../js/model.js';
import { launchScene, waitIdle, cover, tapAt, INSETS } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'out', 'fronts68');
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

// ------------------------------------------------------------------------------------------- the rooms
// one piece per room, flush with the back wall (2 cm off it), every room 240 cm high
const ROOMS = {
  'fr-shoe': { width: 300, depth: 260 },
  'fr-tall': { width: 300, depth: 260 },
  'fr-cup': { width: 300, depth: 260 },
  'fr-kit': { width: 460, depth: 300 },
  'fr-wall': { width: 300, depth: 260 },
  'fr-board': { width: 300, depth: 260 },
  'fr-sani': { width: 300, depth: 260 },
  'fr-tv': { width: 340, depth: 260 },
  'fr-glass': { width: 300, depth: 260 },
};
const PIECES = {
  'fr-shoe': ['shoebox', 'fr-shoe'],
  'fr-tall': ['tallshoebox', 'fr-tall'],
  'fr-cup': ['cupboard', 'fr-cup'],
  'fr-kit': ['systemkitchen', 'fr-kit'],
  'fr-wall': ['wallcabinet', 'fr-wall'],
  'fr-board': ['kitchenboard', 'fr-board'],
  'fr-sani': ['sanitarychest', 'fr-sani'],
  'fr-tv': ['tvboard', 'fr-tv'],
  'fr-glass': ['glasscase', 'fr-glass'],
};
const FURNITURE = Object.fromEntries(Object.entries(PIECES).map(([id, [key, roomId]], i) => {
  const f = model.createFurniture(key);
  const z = -ROOMS[roomId].depth / 2 + f.depth / 2 + 2;
  return [id, { ...f, name: id, roomId, x: 0, z, rotation: 0, createdAt: T + i, updatedAt: T + i }];
}));
const cellsOf = (id) => model.computeCells(FURNITURE[id]);
const cellBy = (id, label) => cellsOf(id).find((c) => c.label === label);
// a search hit in the middle of the 下駄箱's left column (glow section)
const GLOW_CELL = cellBy('fr-shoe', '3段目・左');
const GLOW_ITEM = 'fr-item-sandal';

function seed() {
  const rooms = {};
  Object.entries(ROOMS).forEach(([id, r], i) => {
    rooms[id] = { name: id, width: r.width, depth: r.depth, height: 240, floor: 'oak', wall: '#e6e3dc', order: i, createdAt: T, updatedAt: T };
  });
  for (const [id, f] of Object.entries(FURNITURE)) {
    const errors = model.validateFurniture(f);
    if (errors.length) throw new Error(`${id}: ${errors[0]}`);
  }
  const items = {
    [GLOW_ITEM]: { roomId: 'fr-shoe', furnitureId: 'fr-shoe', cellId: GLOW_CELL.id, name: 'ビーチサンダル', note: '', photo: null, createdAt: T, updatedAt: T },
  };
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
const openCell = (page) => act(page, 'return s.scene.debugInfo().openCellId;');
const fronts = (page, fid) => act(page, 'return s.scene.debugFronts(p[0]);', fid);
const moverBox = (page, fid, cid) => act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', fid, cid);
const screenPoint = (page, fid, cid) => act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, cid);
const project = (page, pt) => act(page, 'return s.scene.debugProject(p[0]);', pt);
const pose = (page, id) => act(page, 'return s.scene.debugPiecePose(p[0]);', id);
const visible = async (page, fid) => (await act(page, 'return s.scene.debugScreenRect(p[0]);', fid))?.visible ?? null;
const near = (a, b, tol) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol;
// mover and world boxes ± 0.3 cm (design §7)
const boxNear = (a, b, tol = 0.3) => !!a && !!b && ['x0', 'x1', 'y0', 'y1', 'z0', 'z1'].every((k) => near(a[k], b[k], tol));
const same = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
const inside = (pt, v) => !!pt && !!v && pt.x > v.left + 2 && pt.x < v.right - 2 && pt.y > v.top + 2 && pt.y < v.bottom - 2;
const sorted = (list) => [...list].sort();
const has = (list, v) => Array.isArray(list) && list.includes(v);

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
  return true;
}

// The cell a tap at piece-local height ly on a leaf answers for while it is shut (BASE's grouped-front rule, §4.1):
// the first of its cells (top → bottom) within ± 1 cm of ly, else its top cell.
function cellAtHeight(leafCells, ly) {
  return leafCells.find((c) => ly >= c.y0 - 1 && ly <= c.y1 + 1) ?? leafCells[0];
}

// ------------------------------------------------------------------------------------------- the checks
// 下駄箱: one tall door per column, hinged on the outer sides; a tap opens the shared door, a sibling keeps it open, a
// tap on the open door shuts it (animated in the desktop-anim pass: one frame later and after settling).
async function shoebox(page, ctx) {
  const fid = 'fr-shoe';
  const p = ctx.pass;
  const cells = cellsOf(fid);
  const doors = cells.filter((c) => c.kind === 'door');
  await show(page, fid);
  await shoot(page, ctx, 'shoebox');
  const F = await fronts(page, fid);
  const want = model.doorLeaves(FURNITURE[fid]);
  check(`${p} shoebox: debugFronts reports 2 leaves × 5 cells, as the model`, F?.leaves.length === 2
    && F.leaves.every((l, i) => same(l.cells, want[i].cells) && l.cells.length === 5), F?.leaves.map((l) => l.cells));
  check(`${p} shoebox: both leaves wood, hinged left / right`, same(F?.leaves.map((l) => l.face), ['wood', 'wood'])
    && same(F?.leaves.map((l) => l.hinge), ['left', 'right']), F?.leaves.map((l) => [l.face, l.hinge]));
  check(`${p} shoebox: 8 boards set back behind the doors`, F?.setBack === 8, F?.setBack);
  check(`${p} shoebox: no closed panels`, same(F?.closed, []), F?.closed);
  const closed = {};
  for (const c of doors) closed[c.id] = await moverBox(page, fid, c.id);
  const byCol = [0, 1].map((k) => doors.filter((c) => c.col === k).sort((a, b) => a.row - b.row));
  for (const list of byCol) {
    check(`${p} shoebox column ${list[0].col}: one mover box for its ${list.length} cells`, list.every((c) => same(closed[c.id], closed[list[0].id])),
      list.map((c) => closed[c.id]));
    const b = closed[list[0].id];
    check(`${p} shoebox column ${list[0].col}: the closed door spans y 10…99`, near(b?.y0, 10, 0.5) && near(b?.y1, 99, 0.5), b);
  }
  check(`${p} shoebox: the two columns have their own doors`, !same(closed[byCol[0][0].id], closed[byCol[1][0].id]));

  // hinge sides: the left door swings out past its closed x0, the right one past its closed x1
  for (const list of byCol) {
    const top = list[0];
    const left = top.col === 0;
    await act(page, 's.actions.selectCell(p[0], p[1]);', fid, top.id);
    await settle(page);
    const open = await moverBox(page, fid, top.id);
    const c0 = closed[top.id];
    check(`${p} shoebox column ${top.col}: the door swings out on the ${left ? 'left' : 'right'}`,
      !!open && (left ? open.x0 < c0.x0 - 3 : open.x1 > c0.x1 + 3), { closed: c0, open });
    if (left) await shoot(page, ctx, 'shoebox-open');
    await act(page, 's.actions.back();');
    await settle(page);
  }

  // a tap opens the shared door, a tap on a sibling keeps it open, a tap on the open door shuts it
  const [top, second] = byCol[0];
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);
  const pt1 = await screenPoint(page, fid, top.id);
  await tapAt(page, ctx.mobile, pt1);
  await settle(page);
  let sel = await selection(page);
  check(`${p} shoebox: a tap on ${top.label} selects and opens it`, sel.cellId === top.id && (await openCell(page)) === top.id, { pt1, sel });
  const open = await moverBox(page, fid, top.id);
  check(`${p} shoebox: the shared door opened`, !!open && !boxNear(open, closed[top.id], 3), { open, closed: closed[top.id] });
  const pt2 = await screenPoint(page, fid, second.id);
  await tapAt(page, ctx.mobile, pt2);
  await frames(page, 1);
  const oneFrame = await moverBox(page, fid, second.id);
  const open1 = await openCell(page);
  await settle(page);
  const settled = await moverBox(page, fid, second.id);
  sel = await selection(page);
  const i2 = await info(page);
  check(`${p} shoebox: a tap on ${second.label} (a sibling) selects and opens it`, sel.cellId === second.id && i2.openCellId === second.id && open1 === second.id,
    { pt2, sel, open: i2.openCellId, open1 });
  check(`${p} shoebox: the shared door stays open one frame later`, boxNear(oneFrame, open), { oneFrame, open });
  check(`${p} shoebox: the shared door stays open after settling`, boxNear(settled, open), { settled, open });
  check(`${p} shoebox: the selection volume is ${second.label}'s`, same(i2.volumes, [`${fid}/${second.id}`]), i2.volumes);
  // the open door itself, at the selected row's height (the shipped v2.mjs grouped-door point)
  const b = settled;
  const tapped = b && await tapRoom(page, ctx, fid, { x: (b.x0 + b.x1) / 2, y: (second.y0 + second.y1) / 2, z: (b.z0 + b.z1) / 2 }, 'shoebox: the open door');
  if (tapped) {
    await settle(page);
    sel = await selection(page);
    const shut = await moverBox(page, fid, second.id);
    const i3 = await info(page);
    check(`${p} shoebox: a tap on the open door shuts it, the 下駄箱 stays selected`,
      sel.furnitureId === fid && !sel.cellId && i3.openCellId === null && i3.selectedFurnitureId === fid, { sel, open: i3.openCellId });
    check(`${p} shoebox: the door is back at its closed box`, boxNear(shut, closed[second.id]), { shut, closed: closed[second.id] });
  }
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);
}

// 背の高い下駄箱: a mirror on the left door only (no shadow from it), 14 boards set back; the mirror turns with its door.
async function tallshoebox(page, ctx) {
  const fid = 'fr-tall';
  const p = ctx.pass;
  await show(page, fid);
  await shoot(page, ctx, 'tallshoebox');
  const F = await fronts(page, fid);
  const [left, right] = F?.leaves ?? [];
  check(`${p} tallshoebox: 2 leaves × 8 cells`, F?.leaves.length === 2 && F.leaves.every((l) => l.cells.length === 8), F?.leaves.map((l) => l.cells.length));
  check(`${p} tallshoebox: the left leaf is a mirror door (hinge left), the right one wood (hinge right)`,
    left?.face === 'mirror' && left?.hinge === 'left' && right?.face === 'wood' && right?.hinge === 'right', F?.leaves.map((l) => [l.face, l.hinge]));
  check(`${p} tallshoebox: the left leaf's meshes include the mirror, which casts no shadow`, has(left?.mats, 'mirror') && has(left?.noShadow, 'mirror'),
    { mats: left?.mats, noShadow: left?.noShadow });
  check(`${p} tallshoebox: the left leaf's board and handle cast shadows`, !has(left?.noShadow, 'front') && !has(left?.noShadow, 'metal'), left?.noShadow);
  check(`${p} tallshoebox: the right leaf has no mirror`, !!right && !has(right.mats, 'mirror') && same(right.mats, ['front', 'metal']), right?.mats);
  check(`${p} tallshoebox: 14 boards set back`, F?.setBack === 14, F?.setBack);
  check(`${p} tallshoebox: the handles at y 100`, near(left?.grip.y, 100, 0.05) && near(right?.grip.y, 100, 0.05), [left?.grip, right?.grip]);
  // the mirror is one of the door's meshes: it turns with it
  const top = left?.cells[0];
  const closed = await moverBox(page, fid, top);
  await act(page, 's.actions.selectCell(p[0], p[1]);', fid, top);
  await settle(page);
  const open = await moverBox(page, fid, top);
  const G = await fronts(page, fid);
  check(`${p} tallshoebox: the opened left door still carries its mirror`, has(G?.leaves[0]?.mats, 'mirror'), G?.leaves[0]?.mats);
  check(`${p} tallshoebox: the left door opened (its box moved)`, !!open && !!closed && open.x0 < closed.x0 - 3 && open.z1 > closed.z1 + 20, { closed, open });
  check(`${p} tallshoebox: the handle moved with the door`, !!G && !!left && Math.hypot(G.leaves[0].grip.x - left.grip.x, G.leaves[0].grip.z - left.grip.z) > 20,
    { shut: left?.grip, open: G?.leaves[0]?.grip });
  await shoot(page, ctx, 'tallshoebox-open');
  await act(page, 's.actions.back();');
  await settle(page);
}

// 食器棚: glass doors over ①② (no shadow from the panes), two boards set back; ④ two one-cell wooden doors of their own.
async function cupboard(page, ctx) {
  const fid = 'fr-cup';
  const p = ctx.pass;
  const cells = cellsOf(fid);
  await show(page, fid);
  await shoot(page, ctx, 'cupboard');
  const F = await fronts(page, fid);
  const glass = (F?.leaves ?? []).filter((l) => l.face === 'glass');
  const wood = (F?.leaves ?? []).filter((l) => l.face === 'wood');
  const rowOf = (id) => cells.find((c) => c.id === id)?.row;
  check(`${p} cupboard: 2 glass leaves over rows ①②`, glass.length === 2 && glass.every((l) => same(l.cells.map(rowOf), [0, 1])), glass.map((l) => l.cells.map(rowOf)));
  check(`${p} cupboard: the glass leaves' meshes include the glass, which casts no shadow`,
    glass.length === 2 && glass.every((l) => has(l.mats, 'glass') && has(l.noShadow, 'glass')), glass.map((l) => [l.mats, l.noShadow]));
  check(`${p} cupboard: 2 boards set back`, F?.setBack === 2, F?.setBack);
  const low = cells.filter((c) => c.row === 3);
  check(`${p} cupboard: ④'s cells are one-cell wooden leaves`, wood.length === 2 && wood.every((l) => l.cells.length === 1 && low.some((c) => c.id === l.cells[0])),
    wood.map((l) => l.cells));
  const boxes = {};
  for (const l of F?.leaves ?? []) boxes[l.key] = await moverBox(page, fid, l.cells[0]);
  const keys = Object.keys(boxes);
  const distinct = keys.every((a) => keys.every((b) => a === b || !same(boxes[a], boxes[b])));
  check(`${p} cupboard: every leaf has its own mover (4 different boxes)`, keys.length === 4 && distinct, boxes);
  // a tap on ④-left opens only that door
  const lowLeft = low.find((c) => c.col === 0);
  const lowRight = low.find((c) => c.col === 1);
  const pt = await screenPoint(page, fid, lowLeft.id);
  await tapAt(page, ctx.mobile, pt);
  await settle(page);
  const sel = await selection(page);
  check(`${p} cupboard: a tap on ${lowLeft.label} selects and opens it`, sel.cellId === lowLeft.id && (await openCell(page)) === lowLeft.id, { pt, sel });
  const after = {};
  for (const l of F?.leaves ?? []) after[l.key] = await moverBox(page, fid, l.cells[0]);
  const lowKey = wood.find((l) => l.cells[0] === lowLeft.id)?.key;
  check(`${p} cupboard: ${lowLeft.label}'s door opened`, !!lowKey && !boxNear(after[lowKey], boxes[lowKey], 3), { before: boxes[lowKey], after: after[lowKey] });
  check(`${p} cupboard: the other doors did not move (the glass leaves, ${lowRight.label})`,
    keys.filter((k) => k !== lowKey).every((k) => same(after[k], boxes[k])), { before: boxes, after });
  if (!ctx.mobile) await shoot(page, ctx, 'cupboard-low-open');
  await act(page, 's.actions.back();');
  await settle(page);
  if (!ctx.mobile) {
    await act(page, 's.actions.selectCell(p[0], p[1]);', fid, glass[0]?.cells[0]);
    await settle(page);
    await shoot(page, ctx, 'cupboard-open');
    await act(page, 's.actions.back();');
    await settle(page);
  }
}

// システムキッチン: シンク前 and グリル are fixed panels (body meshes): a tap selects the piece and opens nothing.
async function systemkitchen(page, ctx) {
  const fid = 'fr-kit';
  const p = ctx.pass;
  const f = FURNITURE[fid];
  const sink = cellBy(fid, 'シンク前');
  const grill = cellBy(fid, 'グリル');
  const mid = cellBy(fid, '調理台下・1段目');
  await show(page, fid);
  await shoot(page, ctx, 'systemkitchen');
  const F = await fronts(page, fid);
  check(`${p} systemkitchen: debugFronts lists シンク前 and グリル as closed panels`, same(F?.closed.map((c) => c.id), [sink.id, grill.id]), F?.closed);
  check(`${p} systemkitchen: no leaves, no boards set back`, same(F?.leaves, []) && F?.setBack === 0, { leaves: F?.leaves, setBack: F?.setBack });
  for (const [c, panel] of [[sink, F?.closed[0]], [grill, F?.closed[1]]]) {
    const want = { x: f.x + (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2, z: f.z + f.depth / 2 + 0.2 };
    check(`${p} systemkitchen ${c.label}: the panel's face centre`, !!panel && near(panel.center.x, want.x, 0.05) && near(panel.center.y, want.y, 0.05)
      && near(panel.center.z, want.z, 0.05), { panel, want });
    for (const from of ['the piece', 'an open drawer']) {
      await act(page, 's.actions.selectFurniture(p[0]);', fid);
      await settle(page);
      if (from === 'an open drawer') {
        // another compartment open first: the tap on the panel closes it and opens nothing
        const pd = await screenPoint(page, fid, mid.id);
        await tapAt(page, ctx.mobile, pd);
        await settle(page);
        check(`${p} systemkitchen: ${mid.label} opens before the tap on ${c.label}`, (await openCell(page)) === mid.id);
      }
      if (!panel) continue;
      const tapped = await tapRoom(page, ctx, fid, panel.center, `systemkitchen ${c.label} (from ${from})`);
      if (!tapped) continue;
      await settle(page);
      const sel = await selection(page);
      const i = await info(page);
      check(`${p} systemkitchen: a tap on ${c.label}'s panel (from ${from}) selects the piece and opens nothing`,
        sel.furnitureId === fid && !sel.cellId && i.openCellId === null && same(i.openCells, []) && same(i.volumes, []),
        { sel, openCellId: i.openCellId, openCells: i.openCells, volumes: i.volumes });
    }
  }
  // the drawer between the two panels still opens
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);
  const pt = await screenPoint(page, fid, mid.id);
  await tapAt(page, ctx.mobile, pt);
  await settle(page);
  const sel = await selection(page);
  check(`${p} systemkitchen: ${mid.label}, beside both panels, still opens`, sel.cellId === mid.id && (await openCell(page)) === mid.id, { pt, sel });
  if (!ctx.mobile) await shoot(page, ctx, 'systemkitchen-open');
  await act(page, 's.actions.back();');
  await settle(page);
}

// 吊り戸棚: two tall doors on a hanging piece, which stays at y 150 while a door opens.
async function wallcabinet(page, ctx) {
  const fid = 'fr-wall';
  const p = ctx.pass;
  await show(page, fid);
  await shoot(page, ctx, 'wallcabinet');
  const F = await fronts(page, fid);
  check(`${p} wallcabinet: 2 wood leaves × 2 cells, hinged left / right`, F?.leaves.length === 2 && F.leaves.every((l) => l.face === 'wood' && l.cells.length === 2)
    && same(F.leaves.map((l) => l.hinge), ['left', 'right']), F?.leaves.map((l) => [l.face, l.cells.length, l.hinge]));
  check(`${p} wallcabinet: 2 boards set back`, F?.setBack === 2, F?.setBack);
  const before = await pose(page, fid);
  check(`${p} wallcabinet: drawn at y 150`, before?.y === 150, before);
  const top = F?.leaves[0]?.cells[0];
  const closed = await moverBox(page, fid, top);
  await act(page, 's.actions.selectCell(p[0], p[1]);', fid, top);
  await settle(page);
  const open = await moverBox(page, fid, top);
  check(`${p} wallcabinet: the left door opens`, (await openCell(page)) === top && !!open && open.x0 < closed.x0 - 3, { closed, open });
  check(`${p} wallcabinet: opening a door leaves the pose as it was`, same(await pose(page, fid), before), { before, after: await pose(page, fid) });
  await shoot(page, ctx, 'wallcabinet-open');
  await act(page, 's.actions.back();');
  await settle(page);
}

// キッチンボード, サニタリーチェスト, テレビ台: one-cell wooden leaves under tallDoors (no board behind them set back).
async function onecell(page, ctx) {
  const p = ctx.pass;
  for (const [fid, n, hinges] of [['fr-board', 4, ['left', 'right', 'left', 'right']], ['fr-sani', 2, ['left', 'right']], ['fr-tv', 2, ['left', 'right']]]) {
    await show(page, fid);
    await shoot(page, ctx, FURNITURE[fid].type);
    const F = await fronts(page, fid);
    const want = model.doorLeaves(FURNITURE[fid]);
    check(`${p} ${FURNITURE[fid].type}: ${n} one-cell wooden leaves, as the model`, F?.leaves.length === n && F.leaves.every((l, i) => l.face === 'wood'
      && l.cells.length === 1 && same(l.cells, want[i]?.cells)), F?.leaves.map((l) => l.cells));
    check(`${p} ${FURNITURE[fid].type}: hinged on the outer sides`, same(F?.leaves.map((l) => l.hinge), hinges), F?.leaves.map((l) => l.hinge));
    check(`${p} ${FURNITURE[fid].type}: no board set back`, F?.setBack === 0, F?.setBack);
    const boxes = [];
    for (const l of F?.leaves ?? []) boxes.push(JSON.stringify(await moverBox(page, fid, l.cells[0])));
    check(`${p} ${FURNITURE[fid].type}: each leaf has its own mover`, new Set(boxes).size === boxes.length, boxes);
    for (const l of F?.leaves ?? []) {
      const L = want.find((w) => w.key === l.key);
      const y0 = (await pose(page, fid))?.y ?? 0;
      check(`${p} ${FURNITURE[fid].type} ${l.key}: the handle at the model's knob height`, !!L && near(l.grip.y - y0, L.knob, 0.05), { grip: l.grip, knob: L?.knob });
    }
  }
}

// What §7.2 names for the handle taps (by label, in the leaves' order); the other leaves follow the same rule.
const HANDLE_ROWS = {
  'fr-tall': ['4段目・左', '4段目・右'],
  'fr-wall': ['2段目・左', '2段目・右'],
  'fr-shoe': ['1段目・左', '1段目・右'],
  'fr-cup': ['1段目・左', '1段目・右', '4段目・左', '4段目・右'],
  'fr-board': ['1段目・左', '1段目・右', '4段目・左', '4段目・右'],
  'fr-sani': ['1段目・左', '1段目・右'],
  'fr-tv': ['左', '右'],
  'fr-glass': ['3段目・左', '3段目・右'],
};

// A tap on a shut leaf's handle or knob (debugProject(grip)) opens the row at that height (± 1 cm), else its top row;
// with the leaf open for that row, a tap on its handle as the door stands now shuts it, and the piece stays selected.
async function handles(page, ctx) {
  const p = ctx.pass;
  for (const fid of Object.keys(HANDLE_ROWS)) {
    const f = FURNITURE[fid];
    const cells = cellsOf(fid);
    await show(page, fid);
    const F = await fronts(page, fid);
    const y0 = (await pose(page, fid))?.y ?? 0;
    const got = [];
    for (const leaf of F?.leaves ?? []) {
      await act(page, 's.actions.selectFurniture(p[0]);', fid);
      await settle(page);
      const shut = (await fronts(page, fid))?.leaves.find((l) => l.key === leaf.key);
      const list = shut.cells.map((id) => cells.find((c) => c.id === id));
      const want = cellAtHeight(list, shut.grip.y - y0);
      const closed = await moverBox(page, fid, want.id);
      const what = leaf.face === 'glass' ? 'knob' : 'handle';
      if (!(await tapRoom(page, ctx, fid, shut.grip, `${f.type} ${leaf.key}: the shut door's ${what}`))) {
        got.push('(no tap)');
        continue;
      }
      await settle(page);
      const sel = await selection(page);
      const open = await openCell(page);
      got.push(sel.furnitureId === fid && sel.cellId ? model.cellLabel(f, sel.cellId) : null);
      check(`${p} ${f.type}: a tap on the shut door's ${what} (y ${shut.grip.y}) opens ${want.label}`,
        sel.furnitureId === fid && sel.cellId === want.id && open === want.id, { grip: shut.grip, sel, open, label: model.cellLabel(f, sel.cellId) });
      if (sel.cellId !== want.id) continue;
      // the leaf open: its handle where the door stands now
      const now = (await fronts(page, fid))?.leaves.find((l) => l.key === leaf.key);
      check(`${p} ${f.type} ${leaf.key}: the ${what} moved with the opened door`, !!now && !same(now.grip, shut.grip), { shut: shut.grip, now: now?.grip });
      if (!(await tapRoom(page, ctx, fid, now?.grip, `${f.type} ${leaf.key}: the open door's ${what}`))) continue;
      await settle(page);
      const sel2 = await selection(page);
      check(`${p} ${f.type}: a tap on the open door's ${what} shuts it, the piece stays selected`,
        sel2.furnitureId === fid && !sel2.cellId && (await openCell(page)) === null, { grip: now.grip, sel: sel2 });
      check(`${p} ${f.type} ${leaf.key}: the door is back at its closed box`, boxNear(await moverBox(page, fid, want.id), closed));
    }
    check(`${p} ${f.type}: the handle taps open ${HANDLE_ROWS[fid].join(', ')}`, same(got, HANDLE_ROWS[fid]), got);
    if (fid === 'fr-wall') {
      check(`${p} wallcabinet: the handles at y 159.64 in the room`, (F?.leaves ?? []).length === 2 && F.leaves.every((l) => near(l.grip.y, 159.64, 0.05)),
        F?.leaves.map((l) => l.grip));
    }
    if (fid === 'fr-tall') check(`${p} tallshoebox: never 1段目 from a handle`, !got.some((l) => l.startsWith('1段目')), got);
    await act(page, 's.actions.selectFurniture(p[0]);', fid);
    await settle(page);
  }
}

// コレクションケース: round 1's glass doors, now leaves (the shipped runs and hinges); its boards stay where they were.
async function glasscase(page, ctx) {
  const fid = 'fr-glass';
  const p = ctx.pass;
  await show(page, fid);
  await shoot(page, ctx, 'glasscase');
  const F = await fronts(page, fid);
  const doors = cellsOf(fid).filter((c) => c.kind === 'door');
  const cols = [0, 1].map((k) => doors.filter((c) => c.col === k).sort((a, b) => a.row - b.row).map((c) => c.id));
  check(`${p} glasscase: 2 glass leaves × 5 cells, one per column`, F?.leaves.length === 2 && F.leaves.every((l) => l.face === 'glass')
    && same(F.leaves.map((l) => l.cells), cols), F?.leaves.map((l) => [l.face, l.cells]));
  check(`${p} glasscase: hinged on the outer sides, as shipped`, same(F?.leaves.map((l) => l.hinge), ['left', 'right']), F?.leaves.map((l) => l.hinge));
  check(`${p} glasscase: its panes cast no shadow, its frames and knobs do`, (F?.leaves ?? []).length === 2
    && F.leaves.every((l) => same(l.mats, ['front', 'glass', 'metal']) && same(l.noShadow, ['glass'])), F?.leaves.map((l) => [l.mats, l.noShadow]));
  check(`${p} glasscase: no board set back (its boards stay)`, F?.setBack === 0, F?.setBack);
  check(`${p} glasscase: the knobs half way up the doors (91.75)`, (F?.leaves ?? []).length === 2 && F.leaves.every((l) => near(l.grip.y, 91.75, 0.05)),
    F?.leaves.map((l) => l.grip));
  await act(page, 's.actions.selectCell(p[0], p[1]);', fid, cols[0][0]);
  await settle(page);
  await shoot(page, ctx, 'glasscase-open');
  await act(page, 's.actions.back();');
  await settle(page);
}

// Reduced motion: the shared door jumps open, stays open on the sibling and jumps closed (nothing animates after a
// tap: three frames later the scene is idle and at the end state).
async function reduced(page, ctx) {
  const fid = 'fr-shoe';
  const p = ctx.pass;
  const [top, second] = cellsOf(fid).filter((c) => c.kind === 'door' && c.col === 0).sort((a, b) => a.row - b.row);
  await show(page, fid);
  const closed = await moverBox(page, fid, top.id);
  await tapAt(page, ctx.mobile, await screenPoint(page, fid, top.id));
  await frames(page, 3);
  let i = await info(page);
  const open = await moverBox(page, fid, top.id);
  check(`${p} reduced: the shared door jumps open (not animating 3 frames after the tap)`, i.openCellId === top.id && !i.animating && !boxNear(open, closed, 3),
    { open: i.openCellId, animating: i.animating, box: open });
  await settle(page);
  check(`${p} reduced: …and it was already where it stays`, same(await moverBox(page, fid, top.id), open));
  await tapAt(page, ctx.mobile, await screenPoint(page, fid, second.id));
  await frames(page, 3);
  i = await info(page);
  check(`${p} reduced: a tap on the sibling: still open, not animating`, i.openCellId === second.id && !i.animating && same(await moverBox(page, fid, second.id), open),
    { open: i.openCellId, animating: i.animating });
  const b = await moverBox(page, fid, second.id);
  if (await tapRoom(page, ctx, fid, b && { x: (b.x0 + b.x1) / 2, y: (second.y0 + second.y1) / 2, z: (b.z0 + b.z1) / 2 }, 'reduced: the open door')) {
    await frames(page, 3);
    i = await info(page);
    check(`${p} reduced: a tap on the open door: it jumps closed, not animating`, i.openCellId === null && !i.animating && boxNear(await moverBox(page, fid, second.id), closed),
      { open: i.openCellId, animating: i.animating });
  }
  await settle(page);
}

// A search glow on a middle cell of the 下駄箱 (3段目・左): it shows, and stays on while the door is open.
async function glow(page, ctx) {
  const fid = 'fr-shoe';
  const p = ctx.pass;
  const key = `${fid}/${GLOW_CELL.id}`;
  await show(page, fid);
  await act(page, 's.actions.setQuery(p[0]);', 'ビーチサンダル');
  await settle(page);
  let i = await info(page);
  check(`${p} glow: the search lights ${GLOW_CELL.label} of the 下駄箱`, same(i.glowCells, [key]), i.glowCells);
  await shoot(page, ctx, 'glow');
  await act(page, 's.actions.revealItem(p[0]);', GLOW_ITEM);
  await settle(page);
  i = await info(page);
  check(`${p} glow: the item's cell opens (its door)`, i.openCellId === GLOW_CELL.id, i.openCellId);
  check(`${p} glow: the glow stays while the door is open`, same(i.glowCells, [key]), i.glowCells);
  await shoot(page, ctx, 'glow-open');
  await act(page, 's.actions.clearQuery(); s.actions.back(); s.actions.back();');
  await settle(page);
  check(`${p} glow: gone with the search`, same((await info(page)).glowCells, []));
}

// renderThumbnail of the 下駄箱, 背の高い下駄箱, 食器棚 and システムキッチン (light and dark): PNG data URLs.
async function thumbnails(page, ctx, app) {
  const p = ctx.pass;
  const list = ['fr-shoe', 'fr-tall', 'fr-cup', 'fr-kit'].flatMap((id) => [[id, 'light'], [id, 'dark']]);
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
  check(`${p} thumbnails: no console errors`, app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
}

// Pictures to look at (the dark pass): every piece shut, and a leaf of it open.
async function pictures(page, ctx) {
  for (const fid of Object.keys(PIECES)) {
    const type = FURNITURE[fid].type;
    await show(page, fid);
    await shoot(page, ctx, type);
    const F = await fronts(page, fid);
    const open = F?.leaves[0]?.cells[0] ?? null;
    if (!open) continue;
    await act(page, 's.actions.selectCell(p[0], p[1]);', fid, open);
    await settle(page);
    await shoot(page, ctx, `${type}-open`);
    await act(page, 's.actions.back();');
    await settle(page);
  }
}

const SECTIONS = { shoebox, tallshoebox, cupboard, systemkitchen, wallcabinet, onecell, handles, glasscase, reduced, glow, thumbnails, pictures };
const PASSES = [
  { pass: 'desktop', mobile: false, theme: 'light', motion: 'reduce',
    sections: ['shoebox', 'tallshoebox', 'cupboard', 'systemkitchen', 'wallcabinet', 'onecell', 'handles', 'glasscase', 'reduced', 'glow', 'thumbnails'] },
  { pass: 'phone', mobile: true, theme: 'light', motion: 'reduce', sections: ['shoebox', 'cupboard', 'systemkitchen', 'handles', 'reduced'] },
  { pass: 'desktop-anim', mobile: false, theme: 'light', motion: 'no-preference', sections: ['shoebox', 'handles'] },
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
