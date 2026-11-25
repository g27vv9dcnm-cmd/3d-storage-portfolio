// The moving parts of 家じゅうの収納 in the scene (design 2026-11-06 §4.5–§4.7, §4.13, §7.2), with reduced motion (end
// states at once) except the pass that says otherwise:
//  - キッチンカウンター: its スライド棚 (kind tray) comes out 25.36 cm on its runners, a second tap at the opening keeps it,
//    a tap on its lip pushes it back (the counter stays selected); the drawer beside it (22.8) and the doors below
//    open; contact grids under its 4 casters;
//  - キッチンボード: its スライド棚 travels 28.76; its レンジ台 made a スライド棚 (actions.updateFurniture) opens with a board;
//  - おもちゃ収納: its 6 bins (tubs) open like drawers (26.04) and close on a second tap on their front; the ③ shelves
//    select and keep; one contact shadow under the whole footprint;
//  - ランドリーワゴン: two baskets on 4 casters, the top one above the frame (67–93.5), each sliding 17.7 along +z only
//    and closing on a second tap; the 「なし」 row is no compartment; a copy with a door row is a plain wagon;
//  - すき間ワゴン: its 5 shelves share one mover (the whole wagon), which slides out 39.77 with its contact shadow; another
//    shelf's strip moves the selection and leaves the wagon out; a tap on the open side keeps the shelf, one on the
//    body puts the wagon back; its handle opens the shelf at the tap's height (closed) or keeps the open one (open);
//    the camera looks from the open side (−50°); with reduced motion it jumps; it stops 1 cm short of the wall in
//    front (also turned 90°); with a drawer row it is a plain wagon whose drawer opens alone (25.8); dragged (edit
//    mode) and put back, it is where it was and still slides out;
//  - another device's writes (straight to the mock db, as onSnapshot brings them) to a すき間ワゴン open 1 cm short of
//    the wall in front: recoloured (rebuilt), moved, or its room made shallower and as deep again, it stays open 1 cm
//    short of the wall (every pass); with motion also when the room changes while it is still sliding out;
//  - a スライド棚 too shallow to slide (キッチンカウンター 8 cm deep, キッチンボード 5 cm deep) opens where it is (travel 0);
//  - the animated pass (desktop-anim): the wagon stays put one frame after a tap on another shelf's strip or on the
//    open wagon's handle, and nothing renders while idle after a slide;
//  - thumbnails of the five pieces.
//   node test/scene/moving68.mjs                       every pass (desktop, phone, desktop-anim)
//   node test/scene/moving68.mjs pass=desktop          one pass (desktop | phone | desktop-anim)
//   node test/scene/moving68.mjs only=gapwagon,wall    these sections only (counter, board, toyrack, laundry, gapwagon,
//                                                      wall, remote, drawerrow, drag, shallow, thumbnails), in the
//                                                      passes that run them
//   node test/scene/moving68.mjs scene=<file>          serve another js/scene.js (to check that this test sees what is missing)
//   node test/scene/moving68.mjs lateroom=700          remote's mid-slide step (desktop-anim): the first try writes the
//                                                      room 700 ms late, after the slide (to check that it tries again)
// Screenshots: test/out/moving68/<pass>-<name>.png. Exit code 1 on any failure.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as model from '../../js/model.js';
import { launchScene, waitIdle, cover, tapAt, INSETS } from './lib.mjs';
import { touchDrag, mouseDrag } from './drag.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'out', 'moving68');
const T = 1793368800000;
const DEG = Math.PI / 180;
const args = process.argv.slice(2);
const passArg = args.find((a) => a.startsWith('pass='))?.slice(5).split(',') ?? null;
const onlyArg = args.find((a) => a.startsWith('only='))?.slice(5).split(',') ?? null;
const sceneFile = args.find((a) => a.startsWith('scene='))?.slice(6) ?? null;
const lateRoom = Number(args.find((a) => a.startsWith('lateroom='))?.slice(9) ?? 0) || 0;
let failures = 0;
let checks = 0;

function check(label, ok, detail) {
  checks += 1;
  if (ok) return;
  failures += 1;
  console.log(`  ✗ ${label}${detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`);
}

// ------------------------------------------------------------------------------------------- the rooms
// one piece per room, every room 240 cm high
const ROOMS = {
  'mv-counter': { width: 300, depth: 260 },
  'mv-board': { width: 300, depth: 260 },
  'mv-toy': { width: 300, depth: 260 },
  'mv-laundry': { width: 260, depth: 240 },
  'mv-laundry2': { width: 260, depth: 240 },
  'mv-gap': { width: 300, depth: 300 },
  'mv-wall': { width: 300, depth: 260 },
  'mv-turn': { width: 300, depth: 260 },
  'mv-drawer': { width: 300, depth: 260 },
  'mv-remote': { width: 300, depth: 260 },
  'mv-counter8': { width: 300, depth: 260 },
  'mv-board5': { width: 300, depth: 260 },
};
// a copy of f with every cell of row i made `kind`
const withRow = (f, i, kind) => ({
  ...f, layout: { ...f.layout, rows: f.layout.rows.map((r, k) => (k === i ? { ...r, cells: r.cells.map((c) => ({ ...c, kind })) } : r)) },
});
const BOARD = model.createFurniture('kitchenboard');
const WALL_GAP = model.createFurniture('gapwagon');
const TURN_GAP = model.createFurniture('gapwagon');
const REMOTE_GAP = model.createFurniture('gapwagon');
// the すき間ワゴン's handle stands 2.6 cm out of its front (js/scene.js sideWagon: group.z1)
const handleFront = (f) => f.depth / 2 + 2.6;
const FURNITURE = {
  'mv-counter': [model.createFurniture('kitchencounter'), 'mv-counter', { x: 0, z: -60, rotation: 0 }],
  'mv-board': [BOARD, 'mv-board', { x: 0, z: -ROOMS['mv-board'].depth / 2 + BOARD.depth / 2 + 1, rotation: 0 }], // at the back wall
  'mv-toy': [model.createFurniture('toyrack'), 'mv-toy', { x: 0, z: -60, rotation: 0 }],
  'mv-laundry': [model.createFurniture('laundrywagon'), 'mv-laundry', { x: 0, z: -40, rotation: 0 }],
  'mv-laundry2': [withRow(model.createFurniture('laundrywagon'), 1, 'door'), 'mv-laundry2', { x: 0, z: -40, rotation: 0 }],
  'mv-gap': [model.createFurniture('gapwagon'), 'mv-gap', { x: 0, z: -60, rotation: 0 }],
  // the handle 27 cm from the front wall; turned 90°, from the right wall
  'mv-wall': [WALL_GAP, 'mv-wall', { x: 0, z: ROOMS['mv-wall'].depth / 2 - 27 - handleFront(WALL_GAP), rotation: 0 }],
  'mv-turn': [TURN_GAP, 'mv-turn', { x: ROOMS['mv-turn'].width / 2 - 27 - handleFront(TURN_GAP), z: 0, rotation: 90 }],
  'mv-drawer': [withRow(model.createFurniture('gapwagon'), 3, 'drawer'), 'mv-drawer', { x: 0, z: -60, rotation: 0 }],
  // the handle 27 cm from the front wall, as mv-wall; another device writes its record while it is open
  'mv-remote': [REMOTE_GAP, 'mv-remote', { x: 0, z: ROOMS['mv-remote'].depth / 2 - 27 - handleFront(REMOTE_GAP), rotation: 0 }],
  // a board 3.3 and 2.3 cm deep: too shallow to slide (depth − 4 < 0)
  'mv-counter8': [{ ...model.createFurniture('kitchencounter'), depth: 8 }, 'mv-counter8', { x: 0, z: -60, rotation: 0 }],
  'mv-board5': [{ ...model.createFurniture('kitchenboard'), depth: 5 }, 'mv-board5', { x: 0, z: -60, rotation: 0 }],
};

function seed() {
  const rooms = {};
  Object.entries(ROOMS).forEach(([id, r], i) => {
    rooms[id] = { name: id, width: r.width, depth: r.depth, height: 240, floor: 'oak', wall: '#e6e3dc', order: i, createdAt: T, updatedAt: T };
  });
  const furniture = {};
  Object.entries(FURNITURE).forEach(([id, [f, roomId, pos]], i) => {
    furniture[id] = { ...f, name: id, roomId, ...pos, createdAt: T + i, updatedAt: T + i };
    const errors = model.validateFurniture(furniture[id]);
    if (errors.length) throw new Error(`${id}: ${errors[0]}`);
  });
  return { rooms, furniture, items: {} };
}

// ------------------------------------------------------------------------------------------- helpers
const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);
const settle = async (page) => {
  await page.waitForTimeout(60);
  await waitIdle(page, { timeout: 15000 });
};
// resolves after the scene has drawn at least one more frame
const frame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const record = (page, id) => act(page, 'return s.getState().furniture.find((x) => x.id === p[0]) ?? null;', id);
const selection = (page) => act(page, 'return s.getState().selection;');
const info = (page) => act(page, 'return s.scene.debugInfo();');
const openCell = (page) => act(page, 'return s.scene.debugInfo().openCellId;');
const moverBox = (page, fid, cid) => act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', fid, cid);
const motion = (page, fid, cid) => act(page, 'return s.scene.debugMotion(p[0], p[1]);', fid, cid);
const screenPoint = (page, fid, cid) => act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, cid);
const project = (page, pt) => act(page, 'return s.scene.debugProject(p[0]);', pt);
const contact = (page, id) => act(page, 'return s.scene.debugContact(p[0]);', id);
const seeded = (id) => ({ ...FURNITURE[id][0], ...FURNITURE[id][2], id });
const cellsOf = (id) => model.storageCells(seeded(id));
const near = (a, b, tol) => typeof a === 'number' && Number.isFinite(a) && Math.abs(a - b) <= tol;
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// every edge of box b within tol of a's
const within = (a, b, tol = 0.05) => !!a && !!b && Object.keys(a).every((k) => Math.abs(b[k] - a[k]) <= tol);
// b is box a moved by d (± tol) along axis, the other edges unchanged (± 0.05)
const moved = (a, b, d, axis = 'z', tol = 0.3) => !!a && !!b
  && Object.keys(a).every((k) => Math.abs(b[k] - a[k] - (k[0] === axis ? d : 0)) <= (k[0] === axis ? tol : 0.05));
const delta = (a, b) => (a && b ? Object.fromEntries(Object.keys(a).map((k) => [k, Math.round((b[k] - a[k]) * 100) / 100])) : { a, b });
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const cm2 = (v) => (typeof v === 'number' ? v.toFixed(2) : String(v));
// the measured numbers, for the record
const note = (text) => console.log(`  · ${text}`);

async function show(page, roomId, fid) {
  await act(page, 's.actions.switchRoom(p[0]);', roomId);
  await settle(page);
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);
}

// the piece selected again, nothing open
async function reselect(page, fid) {
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);
}

async function until(page, id, test, timeout = 5000) {
  try {
    await page.waitForFunction(([fid, src]) => {
      const f = window.__shimai.getState().furniture.find((x) => x.id === fid);
      return !!f && new Function('f', `return (${src});`)(f);
    }, [id, test], { timeout, polling: 50 });
    return true;
  } catch {
    return false;
  }
}

// a real tap on a compartment's front (debugScreenPoint) or on a room point (cm), then the end state
async function tapCell(page, mobile, fid, cid) {
  const pt = await screenPoint(page, fid, cid);
  if (pt) await tapAt(page, mobile, pt);
  await settle(page);
  return { pt, sel: await selection(page), open: await openCell(page) };
}
async function tapPoint(page, mobile, room) {
  const pt = await project(page, room);
  if (pt) await tapAt(page, mobile, pt);
  await settle(page);
  return { pt, sel: await selection(page), open: await openCell(page) };
}

async function idleRenders(page, ms = 1500) {
  const a = (await info(page)).renderCount;
  await page.waitForTimeout(ms);
  return (await info(page)).renderCount - a;
}

// ------------------------------------------------------------------------------------------- the checks
// キッチンカウンター: the スライド棚 on its runners, the drawer beside it, the doors below, the casters.
async function counter(page, name, mobile, anim) {
  const fid = 'mv-counter';
  const cells = cellsOf(fid);
  const tray = cells.find((c) => c.kind === 'tray');
  const drawer = cells.find((c) => c.kind === 'drawer');
  const doors = cells.filter((c) => c.kind === 'door');
  await show(page, 'mv-counter', fid);
  await shot(page, `${name}-counter`);
  const closed = await moverBox(page, fid, tray.id);
  check(`${name} kitchencounter: the closed スライド棚's board lies on its runners (y0 45.5)`, near(closed?.y0, 45.5, 0.3), closed);
  // 1. a tap on it opens it
  let r = await tapCell(page, mobile, fid, tray.id);
  check(`${name} kitchencounter: a tap on the スライド棚 selects and opens it`, r.sel.furnitureId === fid && r.sel.cellId === tray.id && r.open === tray.id, r);
  const mo = await motion(page, fid, tray.id);
  check(`${name} kitchencounter: debugMotion { kind: 'tray', amount: 25.36, keepHit: true }`,
    mo?.kind === 'tray' && near(mo.amount, 25.36, 0.005) && mo.keepHit === true && mo.grouped === 1 && mo.tub === null, mo);
  // 2. the board comes out on its runners
  const open = await moverBox(page, fid, tray.id);
  check(`${name} kitchencounter: the board comes out 25.36 (z1 +${(open?.z1 - closed?.z1).toFixed(2)})`, near(open?.z1 - closed?.z1, 25.36, 0.3), { closed, open });
  check(`${name} kitchencounter: …level, on its runners (y0 45.5)`, near(open?.y0, 45.5, 0.3), open);
  await shot(page, `${name}-counter-tray`);
  note(`${name} kitchencounter スライド棚: amount ${mo?.amount}, keepHit ${mo?.keepHit}, z1 +${cm2(open?.z1 - closed?.z1)}, y0 ${closed?.y0} → ${open?.y0}`);
  if (anim) {
    const n = await idleRenders(page);
    check(`${name} kitchencounter: no renders while idle with the board out (${n})`, n === 0, n);
  }
  // 3. a second tap at the opening keeps it
  r = await tapCell(page, mobile, fid, tray.id);
  check(`${name} kitchencounter: a second tap at the opening keeps it selected and open`,
    r.sel.cellId === tray.id && r.open === tray.id && within(open, await moverBox(page, fid, tray.id)), r);
  // 4. a tap on the lip pushes it back; the lip's top is the closed box's (the open box also holds the selection
  // volume, which rides on the board), the lip's front the open box's
  r = await tapPoint(page, mobile, { x: (closed.x0 + closed.x1) / 2, y: closed.y1 - 1, z: open.z1 - 0.3 });
  const back = await moverBox(page, fid, tray.id);
  check(`${name} kitchencounter: a tap on the lip closes it, the counter stays selected`, r.sel.furnitureId === fid && !r.sel.cellId && r.open === null, r);
  check(`${name} kitchencounter: …and the board is back at its closed box`, within(closed, back), { closed, back });
  // 5. the drawer beside it and the doors below
  const dc = await moverBox(page, fid, drawer.id);
  r = await tapCell(page, mobile, fid, drawer.id);
  const dopen = await moverBox(page, fid, drawer.id);
  check(`${name} kitchencounter: the drawer beside it opens by 22.8 (+${(dopen?.z1 - dc?.z1).toFixed(2)})`,
    r.sel.cellId === drawer.id && r.open === drawer.id && near(dopen?.z1 - dc?.z1, 22.8, 0.3), { r, dc, dopen });
  note(`${name} kitchencounter 引き出し: z1 +${cm2(dopen?.z1 - dc?.z1)}`);
  for (const d of doors) {
    await reselect(page, fid);
    const b0 = await moverBox(page, fid, d.id);
    r = await tapCell(page, mobile, fid, d.id);
    const b1 = await moverBox(page, fid, d.id);
    check(`${name} kitchencounter: the door ${d.label} opens`, r.sel.cellId === d.id && r.open === d.id && !!b0 && !!b1 && b1.z1 > b0.z1 + 5, { r, b0, b1 });
  }
  if (!anim) await shot(page, `${name}-counter-door`);
  await reselect(page, fid);
  // 6. the casters
  const grids = await contact(page, fid);
  check(`${name} kitchencounter: 4 contact grids (casters)`, grids?.length === 4, grids);
}

// キッチンボード: its スライド棚, and its レンジ台 made one.
async function board(page, name, mobile) {
  const fid = 'mv-board';
  const cells = cellsOf(fid);
  const tray = cells.find((c) => c.kind === 'tray');
  const range = cells.find((c) => c.label === 'レンジ台');
  await show(page, 'mv-board', fid);
  const closed = await moverBox(page, fid, tray.id);
  let r = await tapCell(page, mobile, fid, tray.id);
  const mo = await motion(page, fid, tray.id);
  const open = await moverBox(page, fid, tray.id);
  check(`${name} kitchenboard: a tap opens its スライド棚`, r.sel.cellId === tray.id && r.open === tray.id, r);
  check(`${name} kitchenboard: debugMotion { kind: 'tray', amount: 28.76, keepHit: true }`, mo?.kind === 'tray' && near(mo.amount, 28.76, 0.005) && mo.keepHit === true, mo);
  check(`${name} kitchenboard: the board travels 28.76 on its runners (z1 +${(open?.z1 - closed?.z1).toFixed(2)}, y0 ${open?.y0})`,
    near(open?.z1 - closed?.z1, 28.76, 0.3) && near(open?.y0, tray.y0 + 1, 0.3) && near(closed?.y0, tray.y0 + 1, 0.3), { closed, open });
  await shot(page, `${name}-board-tray`);
  r = await tapCell(page, mobile, fid, tray.id);
  check(`${name} kitchenboard: a second tap at the opening keeps it`, r.sel.cellId === tray.id && r.open === tray.id, r);
  r = await tapPoint(page, mobile, { x: (closed.x0 + closed.x1) / 2, y: closed.y1 - 1, z: open.z1 - 0.3 });
  check(`${name} kitchenboard: a tap on the lip closes it, the board stays selected`,
    r.sel.furnitureId === fid && !r.sel.cellId && r.open === null && within(closed, await moverBox(page, fid, tray.id)), r);
  // the レンジ台 made a スライド棚
  const f = await record(page, fid);
  const layout = { ...f.layout, rows: f.layout.rows.map((row) => ({ ...row, cells: row.cells.map((c) => (c.id === range.id ? { ...c, kind: 'tray' } : c)) })) };
  await act(page, 'return s.actions.updateFurniture(p[0], { layout: p[1] });', fid, layout);
  const changed = await until(page, fid, `f.layout.rows.some((r) => r.cells.some((c) => c.id === ${JSON.stringify(range.id)} && c.kind === 'tray'))`);
  await settle(page);
  check(`${name} kitchenboard: the レンジ台 made a スライド棚 (actions.updateFurniture)`, changed);
  await reselect(page, fid);
  const rc = await moverBox(page, fid, range.id);
  r = await tapCell(page, mobile, fid, range.id);
  const rm = await motion(page, fid, range.id);
  const ro = await moverBox(page, fid, range.id);
  check(`${name} kitchenboard: the new スライド棚 opens with a moving board (z1 +${(ro?.z1 - rc?.z1).toFixed(2)})`,
    r.sel.cellId === range.id && r.open === range.id && rm?.kind === 'tray' && near(rm.amount, 28.76, 0.005)
      && near(ro?.z1 - rc?.z1, 28.76, 0.3) && near(rc?.y0, range.y0 + 1, 0.3), { r, rm, rc, ro });
  await shot(page, `${name}-board-range`);
  note(`${name} kitchenboard スライド棚: amount ${mo?.amount}, z1 +${cm2(open?.z1 - closed?.z1)}, y0 ${open?.y0}; レンジ台 made one: amount ${rm?.amount}, z1 +${cm2(ro?.z1 - rc?.z1)}, y0 ${rc?.y0}`);
  await reselect(page, fid);
}

// おもちゃ収納: the bins, the ③ shelves, the contact shadow.
async function toyrack(page, name, mobile) {
  const fid = 'mv-toy';
  const f = seeded(fid);
  const cells = cellsOf(fid);
  const bins = cells.filter((c) => c.kind === 'drawer');
  const shelves = cells.filter((c) => c.kind === 'shelf');
  await show(page, 'mv-toy', fid);
  await shot(page, `${name}-toyrack`);
  const ms = [];
  for (const c of bins) ms.push(await motion(page, fid, c.id));
  check(`${name} toyrack: 6 bins with debugMotion tub 'bins', amount 26.04`,
    bins.length === 6 && ms.every((m) => m?.kind === 'drawer' && m.tub === 'bins' && near(m.amount, 26.04, 0.005)), ms);
  let first = true;
  const dzs = [];
  for (const c of bins) {
    await reselect(page, fid);
    const closed = await moverBox(page, fid, c.id);
    let r = await tapCell(page, mobile, fid, c.id);
    const open = await moverBox(page, fid, c.id);
    check(`${name} toyrack ${c.label}: a tap opens the bin`, r.sel.cellId === c.id && r.open === c.id, r);
    check(`${name} toyrack ${c.label}: it slides out 26.04 (z1 +${(open?.z1 - closed?.z1).toFixed(2)})`, near(open?.z1 - closed?.z1, 26.04, 0.3), { closed, open });
    dzs.push(cm2(open?.z1 - closed?.z1));
    if (first) await shot(page, `${name}-toyrack-open`);
    first = false;
    r = await tapCell(page, mobile, fid, c.id);
    check(`${name} toyrack ${c.label}: a second tap on its front closes it`,
      r.sel.furnitureId === fid && !r.sel.cellId && r.open === null && within(closed, await moverBox(page, fid, c.id)), r);
  }
  note(`${name} toyrack bins: amount ${[...new Set(ms.map((m) => m?.amount))].join('/')}, tub ${[...new Set(ms.map((m) => m?.tub))].join('/')}, z1 +${dzs.join(' +')}`);
  for (const c of shelves) {
    await reselect(page, fid);
    let r = await tapCell(page, mobile, fid, c.id);
    check(`${name} toyrack ${c.label}: a tap selects the shelf`, r.sel.cellId === c.id && r.open === c.id, r);
    r = await tapCell(page, mobile, fid, c.id);
    check(`${name} toyrack ${c.label}: a second tap keeps it`, r.sel.cellId === c.id && r.open === c.id, r);
  }
  await reselect(page, fid);
  // one shadow under the whole footprint (the v1 box path's: the footprint spread by a few cm)
  const grids = await contact(page, fid);
  const g = grids?.[0];
  const fp = { x0: f.x - f.width / 2, x1: f.x + f.width / 2, z0: f.z - f.depth / 2, z1: f.z + f.depth / 2 };
  check(`${name} toyrack: one contact shadow under the whole footprint`, grids?.length === 1
    && g.x0 <= fp.x0 && g.x1 >= fp.x1 && g.z0 <= fp.z0 && g.z1 >= fp.z1
    && fp.x0 - g.x0 <= 8 && g.x1 - fp.x1 <= 8 && fp.z0 - g.z0 <= 8 && g.z1 - fp.z1 <= 8, { grids, fp });
}

// ランドリーワゴン: the baskets on their casters, the hand space, and a copy with a door row.
async function laundry(page, name, mobile) {
  const fid = 'mv-laundry';
  const f = seeded(fid);
  const cells = cellsOf(fid);
  const top = cells.find((c) => c.label === '上のかご');
  const low = cells.find((c) => c.label === '下のかご');
  const voidId = f.layout.rows[1].cells[0].id;
  await show(page, 'mv-laundry', fid);
  await shot(page, `${name}-laundry`);
  const grids = await contact(page, fid);
  check(`${name} laundrywagon: 4 contact grids (casters)`, grids?.length === 4, grids);
  const tb = await moverBox(page, fid, top.id);
  check(`${name} laundrywagon: the closed 上のかご stands above the frame (y ${tb?.y0}–${tb?.y1}, want 67–93.5)`,
    near(tb?.y0, 67, 0.3) && near(tb?.y1, 93.5, 0.3), tb);
  const vp = await screenPoint(page, fid, voidId);
  const vm = await motion(page, fid, voidId);
  check(`${name} laundrywagon: the 「なし」 row is no compartment`, f.layout.rows[1].cells[0].kind === 'void' && vp === null && vm === null, { vp, vm });
  for (const c of [top, low]) {
    const mo = await motion(page, fid, c.id);
    check(`${name} laundrywagon ${c.label}: a basket (debugMotion tub 'laundry', amount 17.7)`,
      mo?.kind === 'drawer' && mo.tub === 'laundry' && near(mo.amount, 17.7, 0.005), mo);
    await reselect(page, fid);
    const closed = await moverBox(page, fid, c.id);
    let r = await tapCell(page, mobile, fid, c.id);
    const open = await moverBox(page, fid, c.id);
    check(`${name} laundrywagon ${c.label}: a tap opens it`, r.sel.cellId === c.id && r.open === c.id, r);
    check(`${name} laundrywagon ${c.label}: it slides 17.7 along +z only`, moved(closed, open, 17.7), delta(closed, open));
    await shot(page, `${name}-laundry-${c === top ? 'top' : 'low'}-open`);
    note(`${name} laundrywagon ${c.label}: amount ${mo?.amount}, tub ${mo?.tub}, closed y ${closed?.y0}–${closed?.y1}, moved ${JSON.stringify(delta(closed, open))}`);
    r = await tapCell(page, mobile, fid, c.id);
    check(`${name} laundrywagon ${c.label}: a second tap on its front closes it`,
      r.sel.furnitureId === fid && !r.sel.cellId && r.open === null && within(closed, await moverBox(page, fid, c.id)), r);
  }
  // with a door row the look's rule does not hold: a plain wagon, its drawers no baskets, its door a door
  const fid2 = 'mv-laundry2';
  const cells2 = cellsOf(fid2);
  await show(page, 'mv-laundry2', fid2);
  await shot(page, `${name}-laundry-door`);
  const ms = [];
  for (const c of cells2.filter((q) => q.kind === 'drawer')) ms.push(await motion(page, fid2, c.id));
  check(`${name} laundrywagon with a door row: its drawers are no tubs`, ms.length === 2 && ms.every((m) => m?.kind === 'drawer' && m.tub === null), ms);
  const door = cells2.find((c) => c.kind === 'door');
  const d0 = await moverBox(page, fid2, door.id);
  const r = await tapCell(page, mobile, fid2, door.id);
  const d1 = await moverBox(page, fid2, door.id);
  check(`${name} laundrywagon with a door row: its door opens`, r.sel.cellId === door.id && r.open === door.id && !!d0 && !!d1 && !within(d0, d1, 1), { r, d0, d1 });
  await shot(page, `${name}-laundry-door-open`);
  await reselect(page, fid2);
}

// すき間ワゴン: the whole wagon slides out for any shelf.
async function gapwagon(page, name, mobile, anim) {
  const fid = 'mv-gap';
  const room = ROOMS['mv-gap'];
  const shelves = cellsOf(fid);
  const [s1, s2, s3, s4, s5] = shelves;
  await show(page, 'mv-gap', fid);
  await shot(page, `${name}-gapwagon`);
  const closed = await moverBox(page, fid, s1.id);
  const boxes = [];
  for (const c of shelves) boxes.push(await moverBox(page, fid, c.id));
  check(`${name} gapwagon: closed, its 5 shelves have one box (the wagon)`, shelves.length === 5 && !!closed && boxes.every((b) => eq(b, closed)), boxes);
  const ms = [];
  for (const c of shelves) ms.push(await motion(page, fid, c.id));
  check(`${name} gapwagon: debugMotion grouped 5, amount 39.77`, ms.every((m) => m?.kind === 'shelf' && m.grouped === 5 && near(m.amount, 39.77, 0.005) && m.tub === null), ms);
  const cam = (await info(page)).camera;
  const az = Math.atan2(cam.x - cam.tx, cam.z - cam.tz) / DEG;
  check(`${name} gapwagon: the camera looks from the open side (azimuth ${az.toFixed(1)}°, want −50 ± 6)`, near(az, -50, 6), cam);
  const g0 = await contact(page, fid);

  // a tap on the 3rd shelf's strip: the wagon slides out
  let pt = await screenPoint(page, fid, s3.id);
  if (pt) await tapAt(page, mobile, pt);
  if (!anim) {
    await page.waitForTimeout(50);
    const i = await info(page);
    const b = await moverBox(page, fid, s3.id);
    check(`${name} gapwagon: with reduced motion it jumps out`, i.animating === false && moved(closed, b, 39.77), { animating: i.animating, d: delta(closed, b) });
  }
  await settle(page);
  let sel = await selection(page);
  check(`${name} gapwagon: a tap on the 3rd shelf selects and opens it`, sel.cellId === s3.id && (await openCell(page)) === s3.id, { pt, sel });
  const open = await moverBox(page, fid, s3.id);
  const all = [];
  for (const c of shelves) all.push(await moverBox(page, fid, c.id));
  check(`${name} gapwagon: every shelf's box is the closed box moved +39.77 in z`, all.every((b) => moved(closed, b, 39.77)), all.map((b) => delta(closed, b)));
  const g1 = await contact(page, fid);
  const dz = open && closed ? open.z1 - closed.z1 : NaN;
  check(`${name} gapwagon: its contact shadow moved with it (Δz ${dz.toFixed(2)})`, g0?.length === 4 && g1?.length === 4
    && g0.every((g, i) => near(g1[i].z0 - g.z0, dz, 0.05) && near(g1[i].z1 - g.z1, dz, 0.05) && near(g1[i].x0, g.x0, 0.05) && near(g1[i].x1, g.x1, 0.05)), { g0, g1 });
  check(`${name} gapwagon: slid out, it stays in the room`, !!open && open.x0 >= -room.width / 2 && open.x1 <= room.width / 2
    && open.z0 >= -room.depth / 2 && open.z1 <= room.depth / 2, open);
  await shot(page, `${name}-gapwagon-open`);
  note(`${name} gapwagon: grouped ${ms[0]?.grouped}, amount ${ms[0]?.amount}, slid z +${cm2(dz)}, contact z +${cm2(g1?.[0]?.z0 - g0?.[0]?.z0)}, camera azimuth ${az.toFixed(1)}°, box x ${open?.x0}…${open?.x1}`);
  if (anim) {
    const n = await idleRenders(page);
    check(`${name} gapwagon: no renders while idle with the wagon out (${n})`, n === 0, n);
  }

  // another shelf's strip: that shelf is selected, the wagon stays out
  pt = await screenPoint(page, fid, s1.id);
  if (pt) await tapAt(page, mobile, pt);
  await frame(page);
  const f1 = await moverBox(page, fid, s1.id);
  await settle(page);
  const f2 = await moverBox(page, fid, s1.id);
  sel = await selection(page);
  check(`${name} gapwagon: a tap on the 1st shelf's strip selects it`, sel.cellId === s1.id && (await openCell(page)) === s1.id, { pt, sel });
  check(`${name} gapwagon: …and the wagon stays out (one frame later and after settling)`, within(open, f1) && within(open, f2), { f1: delta(open, f1), f2: delta(open, f2) });

  // the open side (−x): the 1st shelf stays selected
  const zm = (open.z0 + open.z1) / 2;
  let r = await tapPoint(page, mobile, { x: open.x0 - 0.1, y: (s1.y0 + s1.y1) / 2, z: zm });
  check(`${name} gapwagon: a tap on the open side keeps the 1st shelf`, r.sel.cellId === s1.id && r.open === s1.id && within(open, await moverBox(page, fid, s1.id)), r);

  // the body: the piece is selected and the wagon goes back. The closed side panel (+x) faces away from the camera,
  // which looks from the open side, and every ray to it crosses the open side first; the body is tapped where the
  // camera sees it: the board between the 1st and 2nd shelves, at the open side (box.x0 is the open side's target,
  // 0.15 cm out of the body).
  pt = await project(page, { x: open.x0 + 0.17, y: (s2.y1 + s1.y0) / 2, z: zm });
  if (pt) await tapAt(page, mobile, pt);
  if (!anim) {
    await page.waitForTimeout(50);
    const i = await info(page);
    const b = await moverBox(page, fid, s1.id);
    check(`${name} gapwagon: with reduced motion it jumps back`, i.animating === false && within(closed, b), { animating: i.animating, d: delta(closed, b) });
  }
  await settle(page);
  sel = await selection(page);
  check(`${name} gapwagon: a tap on the body selects the piece`, sel.furnitureId === fid && !sel.cellId && (await openCell(page)) === null, { pt, sel });
  check(`${name} gapwagon: …and the wagon goes back`, within(closed, await moverBox(page, fid, s1.id)), delta(closed, await moverBox(page, fid, s1.id)));
  if (anim) {
    const n = await idleRenders(page);
    check(`${name} gapwagon: no renders while idle with the wagon back (${n})`, n === 0, n);
  }

  // the handle (the 4段目's front, y 39.98–59.98): closed, the shelf at the tap's height opens; open, it keeps the open
  // shelf
  for (const [y, want] of [[49.98, s4], [41, s5]]) {
    r = await tapPoint(page, mobile, { x: (closed.x0 + closed.x1) / 2, y, z: closed.z1 - 0.1 });
    const b = await moverBox(page, fid, want.id);
    check(`${name} gapwagon: a tap on the closed handle at y ${y} opens ${want.label}`, r.sel.cellId === want.id && r.open === want.id, r);
    check(`${name} gapwagon: …and the wagon slides out 39.77`, moved(closed, b, 39.77), delta(closed, b));
    if (y === 41) await shot(page, `${name}-gapwagon-handle`);
    pt = await project(page, { x: (b.x0 + b.x1) / 2, y, z: b.z1 - 0.1 });
    if (pt) await tapAt(page, mobile, pt);
    await frame(page);
    const h1 = await moverBox(page, fid, want.id);
    await settle(page);
    const h2 = await moverBox(page, fid, want.id);
    sel = await selection(page);
    check(`${name} gapwagon: a tap on the open wagon's handle at y ${y} keeps ${want.label}`, sel.cellId === want.id && (await openCell(page)) === want.id, { pt, sel });
    check(`${name} gapwagon: …and the wagon stays out (one frame later and after settling)`, within(b, h1) && within(b, h2), { h1: delta(b, h1), h2: delta(b, h2) });
    await reselect(page, fid);
    check(`${name} gapwagon: shut again`, (await openCell(page)) === null && within(closed, await moverBox(page, fid, want.id)));
  }
}

// すき間ワゴン 27 cm from the wall in front (and turned 90° to face the right wall): it stops 1 cm short of it.
async function wall(page, name, mobile) {
  for (const [fid, axis] of [['mv-wall', 'z'], ['mv-turn', 'x']]) {
    const rid = FURNITURE[fid][1];
    const room = ROOMS[rid];
    const wallAt = axis === 'z' ? room.depth / 2 : room.width / 2;
    const k1 = `${axis}1`;
    const s3 = cellsOf(fid)[2];
    await show(page, rid, fid);
    const closed = await moverBox(page, fid, s3.id);
    check(`${name} ${fid}: its handle is 27 cm from the wall (${(wallAt - closed?.[k1]).toFixed(2)})`, near(wallAt - closed?.[k1], 27, 0.1), closed);
    const r = await tapCell(page, mobile, fid, s3.id);
    const open = await moverBox(page, fid, s3.id);
    const mo = await motion(page, fid, s3.id);
    check(`${name} ${fid}: a tap on the 3rd shelf opens it`, r.sel.cellId === s3.id && r.open === s3.id, r);
    check(`${name} ${fid}: it slides 26 (${(open?.[k1] - closed?.[k1]).toFixed(2)}, debugMotion ${mo?.amount})`,
      moved(closed, open, 26, axis) && near(mo?.amount, 26, 0.3), { d: delta(closed, open), mo });
    check(`${name} ${fid}: its box ends 1 cm from the wall (${(wallAt - open?.[k1]).toFixed(2)})`, near(wallAt - open?.[k1], 1, 0.3), open);
    await shot(page, `${name}-${fid}-open`);
    note(`${name} ${fid}: handle ${cm2(wallAt - closed?.[k1])} from the wall, slid ${cm2(open?.[k1] - closed?.[k1])} (amount ${mo?.amount}), box ends ${cm2(wallAt - open?.[k1])} from it`);
    await reselect(page, fid);
  }
}

// すき間ワゴン open 1 cm short of the wall in front while another device writes its record or its room (straight to the
// mock db, so it arrives through onSnapshot): a colour change builds the piece again, a move places it again, a new
// room depth builds the room again. Each time it stays open and 1 cm short of the wall in front (fitSideSlide), also
// when the selection moves to another shelf (with motion, the shelf it leaves is still closing then) and, with motion,
// when the room changes while the wagon is still sliding out; moved back or the room as deep again, it slides out 26
// again. Nothing else changes the furniture or the room in view mode.
async function remote(page, name, mobile, anim) {
  const fid = 'mv-remote';
  const rid = FURNITURE[fid][1];
  const depth = ROOMS[rid].depth;
  let wallAt = depth / 2;
  const z0 = FURNITURE[fid][2].z;
  const [s1, , s3] = cellsOf(fid);
  const write = async (patch, test) => {
    await page.evaluate(async ([id, p]) => {
      const db = await window.claude.use('db');
      await db.doc(`furniture/${id}`).update({ ...p, updatedAt: Date.now() });
    }, [fid, patch]);
    const ok = await until(page, fid, test);
    await settle(page);
    return ok;
  };
  // the room's depth written by another device; the front wall is then at d / 2
  const roomShown = (d) => page.waitForFunction(([id, dd]) => {
    const st = window.__shimai.getState();
    return st.roomId === id && st.room?.depth === dd;
  }, [rid, d], { timeout: 5000, polling: 50 }).then(() => true, () => false);
  const writeRoom = async (d) => {
    await page.evaluate(async ([id, dd]) => {
      const db = await window.claude.use('db');
      await db.doc(`rooms/${id}`).update({ depth: dd, updatedAt: Date.now() });
    }, [rid, d]);
    const ok = await roomShown(d);
    await settle(page);
    wallAt = d / 2;
    return ok;
  };
  const state = async (cid) => {
    const box = await moverBox(page, fid, cid);
    const mo = await motion(page, fid, cid);
    return { amount: mo?.amount, gap: box ? Math.round((wallAt - box.z1) * 100) / 100 : null, box, sel: await selection(page), open: await openCell(page) };
  };
  await show(page, rid, fid);
  const closed = await moverBox(page, fid, s3.id);
  const r = await tapCell(page, mobile, fid, s3.id);
  let st = await state(s3.id);
  check(`${name} ${fid}: a tap on the 3rd shelf slides it 26, 1 cm short of the wall (${st.amount}, ${st.gap})`,
    r.open === s3.id && near(st.amount, 26, 0.3) && near(st.gap, 1, 0.3), st);
  const notes = [`slid ${st.amount} (${st.gap} from the wall)`];
  // 1. recoloured by another device: built again
  let ok = await write({ color: '#cfd3d6' }, "f.color === '#cfd3d6'");
  st = await state(s3.id);
  check(`${name} ${fid}: recoloured by another device, the 3rd shelf stays selected and open`, ok && st.sel.cellId === s3.id && st.open === s3.id, st);
  check(`${name} ${fid}: …and the wagon stays 1 cm short of the wall (${st.gap}, amount ${st.amount})`, near(st.amount, 26, 0.3) && near(st.gap, 1, 0.3), st);
  notes.push(`recoloured ${st.amount} (${st.gap})`);
  // 2. the 1st shelf's strip: selected, the wagon stays where it is (one frame later and after settling)
  const pt = await screenPoint(page, fid, s1.id);
  if (pt) await tapAt(page, mobile, pt);
  await frame(page);
  const f1 = await moverBox(page, fid, s1.id);
  await settle(page);
  st = await state(s1.id);
  check(`${name} ${fid}: then a tap on the 1st shelf's strip selects it`, st.sel.cellId === s1.id && st.open === s1.id, { pt, st });
  check(`${name} ${fid}: …and the wagon stays 1 cm short of the wall (${st.gap}, amount ${st.amount})`,
    near(st.amount, 26, 0.3) && near(st.gap, 1, 0.3) && within(f1, st.box), { f1: delta(f1, st.box), st });
  notes.push(`other shelf ${st.amount} (${st.gap})`);
  // 3. moved 10 cm toward the wall by another device: placed again, it slides 16
  ok = await write({ z: z0 + 10 }, `Math.abs(f.z - ${z0 + 10}) < 0.01`);
  st = await state(s1.id);
  check(`${name} ${fid}: moved 10 cm toward the wall by another device, the 1st shelf stays selected and open`, ok && st.sel.cellId === s1.id && st.open === s1.id, st);
  check(`${name} ${fid}: …and the wagon slides 16, 1 cm short of the wall (${st.gap}, amount ${st.amount})`, near(st.amount, 16, 0.3) && near(st.gap, 1, 0.3), st);
  notes.push(`moved +10 ${st.amount} (${st.gap})`);
  // 4. moved back: 26 again
  ok = await write({ z: z0 }, `Math.abs(f.z - ${z0}) < 0.01`);
  st = await state(s1.id);
  check(`${name} ${fid}: moved back, it slides 26 again, 1 cm short of the wall (${st.gap}, amount ${st.amount})`,
    ok && st.open === s1.id && near(st.amount, 26, 0.3) && near(st.gap, 1, 0.3), st);
  notes.push(`moved back ${st.amount} (${st.gap})`);
  await shot(page, `${name}-${fid}-open`);
  // 5. the room made 10 cm shallower by another device (its front wall 5 cm nearer): the room is built again, and the
  //    wagon slides 21
  ok = await writeRoom(depth - 10);
  st = await state(s1.id);
  check(`${name} ${fid}: the room made 10 cm shallower by another device, the 1st shelf stays selected and open`, ok && st.sel.cellId === s1.id && st.open === s1.id, st);
  check(`${name} ${fid}: …and the wagon slides 21, 1 cm short of the nearer wall (${st.gap}, amount ${st.amount})`, near(st.amount, 21, 0.3) && near(st.gap, 1, 0.3), st);
  notes.push(`room −10 ${st.amount} (${st.gap})`);
  await shot(page, `${name}-${fid}-room`);
  // 6. the room as deep again: 26 again
  ok = await writeRoom(depth);
  st = await state(s1.id);
  check(`${name} ${fid}: the room as deep again, it slides 26 again, 1 cm short of the wall (${st.gap}, amount ${st.amount})`,
    ok && st.sel.cellId === s1.id && st.open === s1.id && near(st.amount, 26, 0.3) && near(st.gap, 1, 0.3), st);
  notes.push(`room back ${st.amount} (${st.gap})`);
  if (anim) {
    // 7. with motion: shut, then the 3rd shelf selected and, in the first frame that has moved the wagon, the room made
    //    10 cm shallower: the wagon is still sliding out when the room comes (it moves on after), and the slide ends at
    //    21, 1 cm short of the nearer wall. Under load that first frame can come after the 420 ms slide has ended, and
    //    the room then comes too late to test anything: such a try is noted, the room is made as deep again and the
    //    wagon shut, and the step runs again (3 tries at most).
    const midSlide = (m, e) => m.from === depth && m.shown && m.slid > 0.05 && m.at < e - 0.3;
    let mid;
    let end = NaN;
    let tries = 0;
    while (tries < 3) {
      tries += 1;
      await reselect(page, fid);
      mid = await page.evaluate(async ([f, c, id, dd, z1, late]) => {
        const s = window.__shimai;
        const out = (b) => (b ? Math.round((b.z1 - z1) * 100) / 100 : null);
        const db = await window.claude.use('db');      // first: use() answers after a delay
        const from = s.getState().room?.depth;
        const t0 = performance.now();
        s.actions.selectCell(f, c);
        let box = s.scene.debugMoverBox(f, c);
        while (performance.now() - t0 < 400 && !(box && box.z1 - z1 > 0.05)) {
          // read after the frame (a task after the frame's callbacks, the scene's step among them)
          await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
          box = s.scene.debugMoverBox(f, c);
        }
        if (late) await new Promise((r) => setTimeout(r, late));      // lateroom=: as when the first frame comes late
        const t1 = performance.now();
        const w = db.doc(`rooms/${id}`).update({ depth: dd, updatedAt: Date.now() });
        while (performance.now() - t0 < 3000 && s.getState().room?.depth !== dd) await new Promise((r) => setTimeout(r, 0));
        const at = s.scene.debugMoverBox(f, c);
        const t2 = performance.now();
        await w;
        return { from, slid: out(box), at: out(at), written: Math.round(t1 - t0), shownAt: Math.round(t2 - t0), shown: s.getState().room?.depth === dd };
      }, [fid, s3.id, rid, depth - 10, closed.z1, tries === 1 ? lateRoom : 0]);
      await settle(page);
      wallAt = (depth - 10) / 2;
      st = await state(s3.id);
      end = st.box ? st.box.z1 - closed.z1 : NaN;
      if (midSlide(mid, end)) break;
      notes.push(`try ${tries}: the room came at ${mid.at} out (from ${mid.from}, written after ${mid.written} ms)`);
      if (tries < 3) await writeRoom(depth);
    }
    check(`${name} ${fid}: with motion, the room came while the wagon was still sliding out (try ${tries}: ${mid.at} cm out then, ${cm2(end)} at the end; written after ${mid.written} ms)`,
      midSlide(mid, end), { mid, end });
    check(`${name} ${fid}: …the 3rd shelf is selected and open, and the slide ends at 21, 1 cm short of the nearer wall (${st.gap}, amount ${st.amount})`,
      st.sel.cellId === s3.id && st.open === s3.id && near(st.amount, 21, 0.3) && near(st.gap, 1, 0.3), { mid, st });
    notes.push(`room −10 mid-slide (${mid.at} out when it came) ${st.amount} (${st.gap})`);
    ok = await writeRoom(depth);
    st = await state(s3.id);
    check(`${name} ${fid}: the room as deep again, it slides 26 again (${st.gap}, amount ${st.amount})`,
      ok && st.open === s3.id && near(st.amount, 26, 0.3) && near(st.gap, 1, 0.3), st);
  }
  await reselect(page, fid);
  check(`${name} ${fid}: shut again, at its closed box`, (await openCell(page)) === null && within(closed, await moverBox(page, fid, s3.id)));
  note(`${name} ${fid}: ${notes.join(', ')}`);
}

// a スライド棚 too shallow to slide (its board's depth − 4 cm is below 0): selected, it stays where it is — it never moves
// backwards into the piece.
async function shallow(page, name, mobile) {
  for (const fid of ['mv-counter8', 'mv-board5']) {
    const f = seeded(fid);
    const tray = cellsOf(fid).find((c) => c.kind === 'tray');
    await show(page, FURNITURE[fid][1], fid);
    const closed = await moverBox(page, fid, tray.id);
    const r = await tapCell(page, mobile, fid, tray.id);
    const mo = await motion(page, fid, tray.id);
    const open = await moverBox(page, fid, tray.id);
    check(`${name} ${fid} (${f.type}, D ${f.depth}): a tap selects its スライド棚`, r.sel.cellId === tray.id && r.open === tray.id, r);
    check(`${name} ${fid}: debugMotion amount 0, reach 0 (${mo?.amount}, ${mo?.reach})`, mo?.kind === 'tray' && mo.amount === 0 && mo.reach === 0, mo);
    check(`${name} ${fid}: the board stays where it is (z ${closed?.z0}…${closed?.z1} → ${open?.z0}…${open?.z1})`,
      near(open?.z0, closed?.z0, 0.05) && near(open?.z1, closed?.z1, 0.05), { closed, open });
    note(`${name} ${fid}: amount ${mo?.amount}, board z ${closed?.z0}…${closed?.z1} → ${open?.z0}…${open?.z1}`);
    await reselect(page, fid);
  }
}

// すき間ワゴン with a drawer row: a plain wagon (the look's rule does not hold); the drawer opens alone.
async function drawerRow(page, name, mobile) {
  const fid = 'mv-drawer';
  const cells = cellsOf(fid);
  const drawers = cells.filter((c) => c.kind === 'drawer');
  await show(page, 'mv-drawer', fid);
  await shot(page, `${name}-gapwagon-drawer`);
  const ms = [];
  for (const c of cells) ms.push(await motion(page, fid, c.id));
  check(`${name} gapwagon with a drawer row: nothing shares a mover`, ms.every((m) => m?.grouped === 1), ms);
  for (const c of drawers) {
    const mo = await motion(page, fid, c.id);
    check(`${name} gapwagon with a drawer row ${c.label}: debugMotion grouped 1, tub null, amount 25.8`,
      mo?.kind === 'drawer' && mo.grouped === 1 && mo.tub === null && near(mo.amount, 25.8, 0.005), mo);
    await reselect(page, fid);
    const before = {};
    for (const o of cells) before[o.id] = await moverBox(page, fid, o.id);
    const r = await tapCell(page, mobile, fid, c.id);
    const after = {};
    for (const o of cells) after[o.id] = await moverBox(page, fid, o.id);
    check(`${name} gapwagon with a drawer row ${c.label}: opens by 25.8 (+${(after[c.id]?.z1 - before[c.id]?.z1).toFixed(2)})`,
      r.sel.cellId === c.id && r.open === c.id && near(after[c.id]?.z1 - before[c.id]?.z1, 25.8, 0.3), { r, before: before[c.id], after: after[c.id] });
    check(`${name} gapwagon with a drawer row ${c.label}: …alone`, cells.every((o) => o.id === c.id || eq(before[o.id], after[o.id])), { before, after });
    await shot(page, `${name}-gapwagon-drawer-open`);
    note(`${name} gapwagon with a drawer row ${c.label}: ${JSON.stringify(mo)}, z1 +${cm2(after[c.id]?.z1 - before[c.id]?.z1)}`);
  }
  await reselect(page, fid);
  const cam = (await info(page)).camera;
  const az = Math.atan2(cam.x - cam.tx, cam.z - cam.tz) / DEG;
  check(`${name} gapwagon with a drawer row: framed as any piece, from 12° off its front (azimuth ${az.toFixed(1)}°)`, near(Math.abs(az), 12, 6), cam);
}

// すき間ワゴン dragged (edit mode) 40 cm to the right and put back: it is where it was, its shadow too, and it slides.
async function dragBack(page, name, mobile) {
  const fid = 'mv-gap';
  const s3 = cellsOf(fid)[2];
  await show(page, 'mv-gap', fid);
  const g0 = await contact(page, fid);
  await act(page, 's.actions.setMode("edit");');
  await settle(page);
  await act(page, 's.sceneCallbacks.onEditSelect(p[0]);', fid);
  await settle(page);
  const f0 = await record(page, fid);
  const y = f0.height / 2;
  const zf = f0.z + f0.depth / 2;
  const drag = mobile ? touchDrag : mouseDrag;
  const from = await project(page, { x: f0.x, y, z: zf });
  const to = await project(page, { x: f0.x + 40, y, z: zf });
  await drag(page, from, to, { steps: 12 });
  const went = await until(page, fid, `Math.abs(f.x - ${f0.x + 40}) <= 3`);
  await settle(page);
  const f1 = await record(page, fid);
  check(`${name} gapwagon: dragged 40 cm to the right`, went, f1 && { x: f1.x, z: f1.z });
  const from2 = await project(page, { x: f1.x, y, z: f1.z + f1.depth / 2 });
  const to2 = await project(page, { x: f0.x, y, z: f1.z + f1.depth / 2 });
  await drag(page, from2, to2, { steps: 12 });
  const back = await until(page, fid, `Math.abs(f.x - ${f0.x}) <= 3 && Math.abs(f.z - ${f0.z}) <= 3`);
  await settle(page);
  const f2 = await record(page, fid);
  check(`${name} gapwagon: put back where it was`, back && f2.rotation === f0.rotation && !f2.restsOn && !f2.restsIn, f2 && { x: f2.x, z: f2.z, from: { x: f0.x, z: f0.z } });
  const pose = await act(page, 'return s.scene.debugPiecePose(p[0]);', fid);
  check(`${name} gapwagon: drawn where its record is`, near(pose?.x, f2.x, 0.01) && near(pose?.z, f2.z, 0.01), pose);
  const g2 = await contact(page, fid);
  const dx = f2.x - f0.x;
  const dz = f2.z - f0.z;
  check(`${name} gapwagon: its shadow is back under its casters`, g0?.length === 4 && g2?.length === 4
    && g0.every((g, i) => near(g2[i].x0 - g.x0, dx, 0.05) && near(g2[i].z0 - g.z0, dz, 0.05)), { g0, g2, dx, dz });
  await act(page, 's.actions.setMode("view");');
  await settle(page);
  await reselect(page, fid);
  const closed = await moverBox(page, fid, s3.id);
  const r = await tapCell(page, mobile, fid, s3.id);
  const open = await moverBox(page, fid, s3.id);
  check(`${name} gapwagon after the drag: a shelf still slides it out 39.77`, r.open === s3.id && moved(closed, open, 39.77), { r, d: delta(closed, open) });
  note(`${name} gapwagon drag: x ${f0.x} → ${f1?.x} → ${f2?.x}, z ${f0.z} → ${f2?.z}; then slid z +${cm2(open?.z1 - closed?.z1)}`);
  await reselect(page, fid);
}

// renderThumbnail of the five pieces: an image that is not just the background.
async function thumbnails(page, name) {
  for (const key of ['kitchencounter', 'kitchenboard', 'toyrack', 'laundrywagon', 'gapwagon']) {
    const res = await page.evaluate(async (k) => {
      const { scene, model: m } = window.__shimai;
      const url = await scene.renderThumbnail(m.createFurniture(k), { size: 160, theme: 'light' });
      if (typeof url !== 'string' || !url.startsWith('data:image/png')) return { url: null, type: typeof url };
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (Math.abs(d[i] - d[0]) + Math.abs(d[i + 1] - d[1]) + Math.abs(d[i + 2] - d[2]) + Math.abs(d[i + 3] - d[3]) > 24) n += 1;
      }
      return { url, w: c.width, h: c.height, share: n / (d.length / 4) };
    }, key);
    check(`${name} thumbnail ${key}: an image (${res.w}×${res.h}, ${((res.share ?? 0) * 100).toFixed(1)} % drawn)`,
      !!res.url && res.w > 0 && res.share > 0.05, { ...res, url: res.url ? `${res.url.slice(0, 30)}…` : null });
    if (res.url) await writeFile(path.join(OUT, `${name}-thumb-${key}.png`), Buffer.from(res.url.split(',')[1], 'base64'));
  }
}

async function pass({ name, mobile, anim }) {
  console.log(`\n[${name}]`);
  const app = await launchScene({ mobile, reducedMotion: anim ? 'no-preference' : 'reduce', seed: seed() });
  const { page } = app;
  const section = async (key, fn) => {
    if (onlyArg && !onlyArg.includes(key)) return;
    try {
      await fn();
    } catch (error) {
      check(`${name} ${key}: ran to the end`, false, String(error?.stack ?? error).split('\n').slice(0, 4).join(' | '));
      await act(page, 's.actions.setMode("view");').catch(() => {});
    }
  };
  try {
    if (sceneFile) {
      // only for checking this test against another build of the scene
      const body = await readFile(path.resolve(sceneFile));
      await app.context.route('**/js/scene.js', (route) => route.fulfill({ status: 200, body, headers: { 'content-type': 'text/javascript; charset=utf-8' } }));
      await page.reload();
      await page.waitForFunction(() => window.__shimai?.scene?.debugInfo?.().warmed, null, { timeout: 60000, polling: 100 });
      app.consoleErrors.length = 0;
    }
    await cover(page, INSETS[mobile ? 'phone' : 'desktop'].half);
    await section('counter', () => counter(page, name, mobile, anim));
    if (!anim) await section('board', () => board(page, name, mobile));
    if (!anim) await section('toyrack', () => toyrack(page, name, mobile));
    if (!anim) await section('laundry', () => laundry(page, name, mobile));
    await section('gapwagon', () => gapwagon(page, name, mobile, anim));
    if (!anim) await section('wall', () => wall(page, name, mobile));
    await section('remote', () => remote(page, name, mobile, anim));
    if (!anim) await section('drawerrow', () => drawerRow(page, name, mobile));
    if (!anim) await section('drag', () => dragBack(page, name, mobile));
    if (!anim) await section('shallow', () => shallow(page, name, mobile));
    if (!anim && !mobile) await section('thumbnails', () => thumbnails(page, name));
    check(`[${name}] no console errors`, app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
  } finally {
    await app.close();
  }
}

await mkdir(OUT, { recursive: true });
for (const p of [{ name: 'desktop', mobile: false, anim: false }, { name: 'phone', mobile: true, anim: false }, { name: 'desktop-anim', mobile: false, anim: true }]) {
  if (passArg && !passArg.includes(p.name)) continue;
  const t0 = Date.now();
  await pass(p);
  console.log(`  (${p.name}: ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
console.log(`\n${checks - failures} of ${checks} checks passed`);
process.exitCode = failures ? 1 : 0;
