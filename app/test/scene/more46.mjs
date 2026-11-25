// The other pieces of 2026-11-05 in the scene (design §4.1–§4.5, §4.10–§4.12), with reduced motion (end states at once):
//  - 壁に付ける棚 hanging at y 120: drawn there (debugPiecePose) without a floor shadow (debugContact); one over a desk
//    is not tinted as overlapping it (edit mode), and a drag keeps its height and puts it on no top; resting on the
//    desk level with where it hung it gets its shadow on the top, and taken off it again it floats (in place); let
//    down to the floor (y 0), held where it would stand on the desk it stays on the floor and is moved there.
//  - ワゴン, 3段ワゴン: contact grids under the four casters, not one footprint; ワゴン付きデスク: its wagon's casters stand
//    in its contact shadow.
//  - コレクションケース: one glass door per column (the cells of a column move one mover, the two columns not), hinged
//    on the outer side; a tap on another row of the open door's column selects it and leaves the door as it is; a
//    tap on a shut door's knob selects the row the knob is on (also with 4 rows, the knob on a shelf).
//  - 書類ケース: each of its 5 thin drawers selected by a tap and opening by more than half its depth.
//  - 収納ボックス, ファイルボックス: the compartment selected by a tap on the front wall and by one from above.
//  - ドレッサー flush with the back wall and turned against the right wall: the opened lid (its mirror toward the room)
//    hides the wall above the box and stays out of the wall.
//   node test/scene/more46.mjs                 desktop and phone
//   node test/scene/more46.mjs pass=desktop    one pass (desktop | phone)
//   node test/scene/more46.mjs scene=<file>    serve another js/scene.js (to check that this test sees what is missing)
// Screenshots: test/out/scene-v2/more46/<pass>-<name>.png. Exit code 1 on any failure.
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as model from '../../js/model.js';
import { launchScene, waitIdle, cover, tapAt, INSETS } from './lib.mjs';
import { touchDrag, mouseDrag } from './drag.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'out', 'scene-v2', 'more46');
const T = 1793368800000;
const WALL = '#2f5fb8';
const args = process.argv.slice(2);
const passArg = args.find((a) => a.startsWith('pass='))?.slice(5).split(',') ?? null;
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
// room ids → width × depth (cm), wall colour; every room is 240 cm high
const ROOMS = {
  'mr-wall': { width: 320, depth: 260 },
  'mr-cast': { width: 340, depth: 260 },
  'mr-glass': { width: 300, depth: 260 },
  'mr-glass4': { width: 300, depth: 260 },
  'mr-case': { width: 280, depth: 240 },
  'mr-bins': { width: 280, depth: 240 },
  'mr-dress': { width: 300, depth: 260, wall: WALL },
};
const at = (key, roomId, pos, extra = {}) => [{ ...model.createFurniture(key), ...extra }, roomId, pos];
const back = (roomId, f) => -ROOMS[roomId].depth / 2 + f.depth / 2; // z of a piece flush with the back wall
const SHELF = model.createFurniture('wallshelf');
const DESK = model.createFurniture('desk');
const DRESSER = model.createFurniture('dresser');
const GLASS = model.createFurniture('glasscase');
const GLASS4 = { ...GLASS, layout: { ...GLASS.layout, rows: GLASS.layout.rows.slice(1) } }; // 4 rows: the knobs on a shelf
const FURNITURE = {
  'mr-shelf': at('wallshelf', 'mr-wall', { x: -90, z: back('mr-wall', SHELF), rotation: 0 }),
  'mr-desk': at('desk', 'mr-wall', { x: 70, z: back('mr-wall', DESK), rotation: 0 }),
  'mr-shelf2': at('wallshelf', 'mr-wall', { x: 70, z: back('mr-wall', SHELF), rotation: 0 }), // over the desk
  'mr-wagon': at('deskwagon', 'mr-cast', { x: -120, z: -60, rotation: 0 }),
  'mr-cart': at('shelfwagon', 'mr-cast', { x: -50, z: -60, rotation: 0 }),
  'mr-wdesk': at('wagondesk', 'mr-cast', { x: 80, z: -60, rotation: 0 }),
  'mr-glass': at('glasscase', 'mr-glass', { x: 0, z: back('mr-glass', model.createFurniture('glasscase')) + 2, rotation: 0 }),
  'mr-glass4': at('glasscase', 'mr-glass4', { x: 0, z: back('mr-glass4', GLASS4) + 2, rotation: 0 }, { layout: GLASS4.layout }),
  'mr-letter': at('lettercase', 'mr-case', { x: 0, z: -60, rotation: 0 }),
  'mr-box': at('openbox', 'mr-bins', { x: -40, z: -60, rotation: 0 }),
  'mr-file': at('filebox', 'mr-bins', { x: 40, z: -60, rotation: 0 }),
  'mr-dback': at('dresser', 'mr-dress', { x: -60, z: back('mr-dress', DRESSER), rotation: 0 }),            // flush, back wall
  'mr-dright': at('dresser', 'mr-dress', { x: 150 - DRESSER.depth / 2, z: 30, rotation: 270 }),            // flush, right wall
};

function seed() {
  const rooms = {};
  Object.entries(ROOMS).forEach(([id, r], i) => {
    rooms[id] = { name: id, width: r.width, depth: r.depth, height: 240, floor: 'oak', wall: r.wall ?? '#e6e3dc', order: i, createdAt: T, updatedAt: T };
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
const record = (page, id) => act(page, 'return s.getState().furniture.find((x) => x.id === p[0]) ?? null;', id);
const selection = (page) => act(page, 'return s.getState().selection;');
const openCell = (page) => act(page, 'return s.scene.debugInfo().openCellId;');
const moverBox = (page, fid, cid) => act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', fid, cid);
const screenPoint = (page, fid, cid) => act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, cid);
const project = (page, pt) => act(page, 'return s.scene.debugProject(p[0]);', pt);
const pose = (page, id) => act(page, 'return s.scene.debugPiecePose(p[0]);', id);
const contact = (page, id) => act(page, 'return s.scene.debugContact(p[0]);', id);
const same = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
const centre = (b) => ({ x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2 });
// a point of piece f's frame (cm) in room cm
const roomPoint = (f, lx, y, lz) => ({ ...model.localToRoom(f, lx, lz), y });
const seeded = (id) => ({ ...FURNITURE[id][0], ...FURNITURE[id][2], id });
const inGrid = (pt, g) => pt.x >= g.x0 && pt.x <= g.x1 && pt.z >= g.z0 && pt.z <= g.z1;
const pct = (v) => (v == null ? '-' : `${(v * 100).toFixed(1)} %`);

async function show(page, roomId, fid) {
  await act(page, 's.actions.switchRoom(p[0]);', roomId);
  await settle(page);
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

// Share of the pixels in a CSS-px rect of a PNG screenshot that pass `test` (r, g, b): the wall-blue ones (as
// test/scene/lid-wall.mjs), or the mirror's light, cool grey (the wood around it is warmer).
const WALL_PX = 'return b > 90 && b - r > 55 && b - g > 30;';
const MIRROR_PX = 'return Math.min(r, g, b) > 140 && b >= r - 6;';
function share(page, png, rect, test) {
  return page.evaluate(async ([url, r, src]) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = img.naturalWidth / window.innerWidth;
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const x0 = Math.max(0, Math.round(r.x0 * k));
    const y0 = Math.max(0, Math.round(r.y0 * k));
    const x1 = Math.min(c.width, Math.round(r.x1 * k));
    const y1 = Math.min(c.height, Math.round(r.y1 * k));
    if (x1 - x0 < 2 || y1 - y0 < 2) return null;
    const d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data;
    const pass = new Function('r', 'g', 'b', src);
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (pass(d[i], d[i + 1], d[i + 2])) n += 1;
    return n / (d.length / 4);
  }, [`data:image/png;base64,${png.toString('base64')}`, rect, test]);
}

// ------------------------------------------------------------------------------------------- the checks
// 壁に付ける棚: its pose and shadow, no overlap tint over the desk, and a drag that keeps it on the wall.
async function wallShelves(page, name, mobile) {
  await show(page, 'mr-wall', 'mr-shelf');
  await page.screenshot({ path: path.join(OUT, `${name}-wallshelf.png`) });
  for (const id of ['mr-shelf', 'mr-shelf2']) {
    const p = await pose(page, id);
    check(`${name} ${id}: drawn at y 120`, p?.y === 120, p);
    const grids = await contact(page, id);
    check(`${name} ${id}: no floor shadow`, Array.isArray(grids) && grids.length === 0, grids);
  }
  const desk = await contact(page, 'mr-desk');
  check(`${name} mr-desk: its floor shadow is drawn`, Array.isArray(desk) && desk.length > 0, desk);
  await act(page, 's.actions.setMode("edit");');
  await settle(page);
  for (const id of ['mr-shelf2', 'mr-desk']) {
    await act(page, 's.sceneCallbacks.onEditSelect(p[0]);', id);
    await settle(page);
    const info = await act(page, 'return s.scene.debugInfo();');
    check(`${name} ${id} selected in edit mode: not tinted as overlapping (shelf over the desk)`, info.selectedOverlap === false, info.selectedOverlap);
  }
  await page.screenshot({ path: path.join(OUT, `${name}-wallshelf-edit.png`) });
  // drag the shelf over the desk 40 cm to the left by the middle of its top, still over the desk
  await act(page, 's.sceneCallbacks.onEditSelect("mr-shelf2");');
  await settle(page);
  const f = await record(page, 'mr-shelf2');
  const from = await project(page, { x: f.x, y: 120 + f.height, z: f.z });
  const to = await project(page, { x: f.x - 40, y: 120 + f.height, z: f.z });
  const drag = mobile ? touchDrag : mouseDrag;
  await drag(page, from, to, { steps: 12, hold: true });
  await page.waitForTimeout(80);
  const held = await pose(page, 'mr-shelf2');
  const heldGrids = await contact(page, 'mr-shelf2');
  check(`${name} held: the shelf keeps its height`, held?.y === 120, held);
  check(`${name} held: it moved with the pointer`, held && Math.abs(held.x - (f.x - 40)) <= 3, { held, want: f.x - 40 });
  check(`${name} held: still no floor shadow`, Array.isArray(heldGrids) && heldGrids.length === 0, heldGrids);
  await drag.release(page, to);
  const moved = await until(page, 'mr-shelf2', `Math.abs(f.x - ${f.x - 40}) <= 3`);
  await settle(page);
  const after = await record(page, 'mr-shelf2');
  check(`${name} dropped: moved`, moved, after && { x: after.x, z: after.z });
  check(`${name} dropped: still on the wall at y 120, on nothing`, after?.y === 120 && !after.restsOn && !after.restsIn,
    after && { y: after.y, restsOn: after.restsOn ?? null, restsIn: after.restsIn ?? null });
  const p2 = await pose(page, 'mr-shelf2');
  check(`${name} dropped: drawn at y 120`, p2?.y === 120, p2);
  const info = await act(page, 'return s.scene.debugInfo();');
  check(`${name} dropped: not tinted as overlapping`, info.selectedOverlap === false, info.selectedOverlap);
  await act(page, 's.actions.setMode("view");');
  await settle(page);
  // hanging level with the desk top, then resting on it in the same place, then off it again: it floats, stands on
  // the top (its shadow there) and floats again without moving (records fed to the scene as the controller would)
  const room = await act(page, 'return s.getState().roomFurniture;');
  const deskRec = room.find((x) => x.id === 'mr-desk');
  const level = { ...room.find((x) => x.id === 'mr-shelf2'), y: deskRec.height };
  const feed = (rec) => act(page, 's.scene.setFurniture(p[0]);', rec ? room.map((x) => (x.id === rec.id ? rec : x)) : room);
  const grids = [];
  for (const rec of [level, { ...level, restsOn: 'mr-desk' }, level]) {
    await feed(rec);
    grids.push(await contact(page, 'mr-shelf2'));
  }
  await feed(null);
  await settle(page);
  check(`${name} mr-shelf2 hanging level with the desk top: no shadow`, Array.isArray(grids[0]) && grids[0].length === 0, grids[0]);
  check(`${name} mr-shelf2 put on the desk there: its shadow on the top`, Array.isArray(grids[1]) && grids[1].length > 0, grids[1]);
  check(`${name} mr-shelf2 taken off it again: no shadow`, Array.isArray(grids[2]) && grids[2].length === 0, grids[2]);

  // let down to the floor (y 0) a wall shelf still goes onto no top: held where it would stand on the desk, it stays
  // on the floor, and dropped there it is moved (not lifted onto the desk and then refused and put back)
  await act(page, 'return s.actions.updateFurniture(p[0], { y: 0 });', 'mr-shelf');
  const lowered = await until(page, 'mr-shelf', 'f.y === 0');
  await act(page, 's.actions.setMode("edit");');
  await settle(page);
  await act(page, 's.sceneCallbacks.onEditSelect("mr-shelf");');
  await settle(page);
  const low = await record(page, 'mr-shelf');
  check(`${name} mr-shelf let down to the floor`, lowered && (await pose(page, 'mr-shelf'))?.y === 0, low && { y: low.y });
  const grab = await project(page, { x: low.x, y: low.height, z: low.z });
  const onDesk = await project(page, { x: deskRec.x - 20, y: deskRec.height + low.height, z: deskRec.z });
  await drag(page, grab, onDesk, { steps: 12, hold: true });
  await page.waitForTimeout(80);
  const floor = await pose(page, 'mr-shelf');
  check(`${name} held over the desk, the shelf let down stays on the floor`, floor?.y === 0, floor);
  check(`${name} …and it moved with the pointer`, floor && Math.abs(floor.x - low.x) > 20, { floor, from: low.x });
  await drag.release(page, onDesk);
  const went = floor ? await until(page, 'mr-shelf', `Math.abs(f.x - ${floor.x}) <= 1 && Math.abs(f.z - ${floor.z}) <= 1`) : false;
  await settle(page);
  const dropped = await record(page, 'mr-shelf');
  check(`${name} dropped there: moved where it was held, on the floor and on nothing`,
    went && dropped?.y === 0 && !dropped.restsOn && !dropped.restsIn,
    dropped && { x: dropped.x, z: dropped.z, y: dropped.y, restsOn: dropped.restsOn ?? null, held: floor });
  check(`${name} dropped there: drawn on the floor`, (await pose(page, 'mr-shelf'))?.y === 0);
  await act(page, 's.actions.setMode("view");');
  await settle(page);
}

// The casters' contact grids.
async function casters(page, name) {
  await show(page, 'mr-cast', 'mr-wagon');
  await page.screenshot({ path: path.join(OUT, `${name}-casters.png`) });
  for (const id of ['mr-wagon', 'mr-cart']) {
    const f = seeded(id);
    const grids = await contact(page, id);
    check(`${name} ${id}: four contact grids`, grids?.length === 4, grids);
    if (!grids?.length) continue;
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => ({ x: f.x + (sx * f.width) / 2, z: f.z + (sz * f.depth) / 2 }));
    for (const g of grids) {
      const c = centre(g);
      const near = Math.min(...corners.map((k) => Math.hypot(k.x - c.x, k.z - c.z)));
      check(`${name} ${id}: a small grid by a corner (a caster)`, g.x1 - g.x0 <= 16 && g.z1 - g.z0 <= 16 && near <= 6, { g, near });
    }
    check(`${name} ${id}: nothing under the middle`, !grids.some((g) => inGrid(f, g)), grids);
  }
  // the ワゴン付きデスク keeps the desk's shadow; its wagon's casters stand in it
  const f = seeded('mr-wdesk');
  const wagon = model.furnitureParts(f).find((q) => q.role === 'wagon');
  const grids = await contact(page, 'mr-wdesk');
  check(`${name} mr-wdesk: has a wagon part and contact grids`, !!wagon && grids?.length > 0, { wagon: !!wagon, grids });
  if (wagon && grids?.length) {
    for (const [lx, lz] of [[wagon.x0 + 3, wagon.z0 + 3], [wagon.x1 - 3, wagon.z0 + 3], [wagon.x0 + 3, wagon.z1 - 3], [wagon.x1 - 3, wagon.z1 - 3]]) {
      const pt = roomPoint(f, lx, 0, lz);
      check(`${name} mr-wdesk: the wagon's caster at (${lx}, ${lz}) stands in a contact grid`, grids.some((g) => inGrid(pt, g)), { pt, grids });
    }
  }
}

// コレクションケース: the doors' groups and hinges.
async function glassDoors(page, name, mobile) {
  const fid = 'mr-glass';
  const f = seeded(fid);
  await show(page, 'mr-glass', fid);
  await page.screenshot({ path: path.join(OUT, `${name}-glass.png`) });
  const cells = model.storageCells(f).filter((c) => c.kind === 'door');
  const cols = [...new Set(cells.map((c) => c.col))].sort((a, b) => a - b);
  check(`${name} glass: 10 door cells in 2 columns`, cells.length === 10 && cols.length === 2, { cells: cells.length, cols });
  const closed = {};
  for (const c of cells) closed[c.id] = await moverBox(page, fid, c.id);
  const byCol = cols.map((k) => cells.filter((c) => c.col === k).sort((a, b) => a.row - b.row));
  for (const list of byCol) {
    check(`${name} glass column ${list[0].col}: one door for its ${list.length} cells`, list.every((c) => same(closed[c.id], closed[list[0].id])),
      list.map((c) => closed[c.id]));
  }
  check(`${name} glass: the two columns have their own doors`, !same(closed[byCol[0][0].id], closed[byCol[1][0].id]));
  for (const list of byCol) {
    const left = list[0].col === 0;
    const top = list[0];
    const c0 = closed[top.id];
    await act(page, 's.actions.selectCell(p[0], p[1]);', fid, top.id);
    await settle(page);
    check(`${name} glass ${top.id}: opens`, (await openCell(page)) === top.id);
    const open = await moverBox(page, fid, top.id);
    const w = c0.x1 - c0.x0;
    const dx = centre(open).x - centre(c0).x;
    check(`${name} glass column ${top.col}: the door swings out on the ${left ? 'left' : 'right'} (outer) side`,
      (left ? dx < -0.3 * w : dx > 0.3 * w) && open.z1 > c0.z1 + 0.6 * w, { closed: c0, open });
    const rest = [];
    for (const c of list) rest.push(same(await moverBox(page, fid, c.id), open));
    check(`${name} glass column ${top.col}: every cell of the column has the opened door`, rest.every(Boolean), rest);
    const other = byCol.find((l) => l !== list)[0];
    check(`${name} glass column ${top.col}: the other column's door stays shut`, same(await moverBox(page, fid, other.id), closed[other.id]));
    if (left) await page.screenshot({ path: path.join(OUT, `${name}-glass-open.png`) });
    // a tap on a lower row of this column (behind the open door) selects it; the door stays as it is
    const low = list[2];
    const pt = await screenPoint(page, fid, low.id);
    await tapAt(page, mobile, pt);
    await settle(page);
    const sel = await selection(page);
    check(`${name} glass ${top.id} → ${low.id}: a tap on the row below selects it`, sel.cellId === low.id && (await openCell(page)) === low.id, { pt, sel });
    check(`${name} glass ${top.id} → ${low.id}: the door stays open as it is`, same(await moverBox(page, fid, low.id), open));
    await act(page, 's.actions.back();');
    await settle(page);
    check(`${name} glass column ${top.col}: the door shuts on back()`, same(await moverBox(page, fid, top.id), c0));
    await act(page, 's.actions.selectFurniture(p[0]);', fid);
    await settle(page);
  }
}

// コレクションケース: a tap on a shut door's knob (half way up the tall door, standing out in front of the rows' targets)
// selects the row the knob is on, not the top row the door is built with; with an even number of rows the knob is
// on a shelf, between two rows: one of those two.
async function glassKnobs(page, name, mobile) {
  for (const fid of ['mr-glass', 'mr-glass4']) {
    const f = seeded(fid);
    await show(page, FURNITURE[fid][1], fid);
    const doors = model.storageCells(f).filter((c) => c.kind === 'door');
    for (const col of [0, 1]) {
      const list = doors.filter((c) => c.col === col).sort((a, b) => a.row - b.row);
      const top = list[0];
      // the knob (js/scene.js buildGlassDoor): on the door's free side (the outer columns hinge on the outer side),
      // half way up the door, 1.6 cm in front of it
      const x0 = top.x0 + 0.25;
      const x1 = top.x1 - 0.25;
      const sw = Math.min(3.2, Math.max(2.2, (x1 - x0) * 0.08));
      const kx = col === 0 ? x1 - sw / 2 : x0 + sw / 2;
      const ky = (list[list.length - 1].y0 + top.y1) / 2;
      const by = list.filter((c) => ky >= c.y0 - 1.5 && ky <= c.y1 + 1.5);
      const pt = await project(page, roomPoint(f, kx, ky, f.depth / 2 + 0.2 + 1.6));
      if (pt) await tapAt(page, mobile, pt);
      await settle(page);
      const sel = await selection(page);
      check(`${name} ${fid} column ${col}: a tap on the shut door's knob selects the row it is on (${by.map((c) => c.id).join(' or ')})`,
        !!pt && sel.furnitureId === fid && by.some((c) => c.id === sel.cellId) && (await openCell(page)) === sel.cellId,
        { pt, sel, top: top.id });
      await act(page, 's.actions.selectFurniture(p[0]);', fid);
      await settle(page);
    }
  }
}

// 書類ケース: every thin drawer by a real tap, opening by more than half its depth.
async function letterCase(page, name, mobile) {
  const fid = 'mr-letter';
  const f = seeded(fid);
  await show(page, 'mr-case', fid);
  const cells = model.storageCells(f);
  check(`${name} lettercase: 5 drawers`, cells.length === 5 && cells.every((c) => c.kind === 'drawer'), cells.map((c) => c.kind));
  let shot = true;
  for (const c of cells) {
    await act(page, 's.actions.selectFurniture(p[0]);', fid);
    await settle(page);
    const closed = await moverBox(page, fid, c.id);
    const pt = await screenPoint(page, fid, c.id);
    await tapAt(page, mobile, pt);
    await settle(page);
    const sel = await selection(page);
    check(`${name} lettercase ${c.id}: a tap selects it`, sel.cellId === c.id && (await openCell(page)) === c.id, { pt, sel });
    const open = await moverBox(page, fid, c.id);
    const out = open && closed ? open.z1 - closed.z1 : null;
    check(`${name} lettercase ${c.id}: opens by more than half its depth (${out?.toFixed(1)} of ${(c.z1 - c.z0).toFixed(1)} cm)`,
      out != null && out > (c.z1 - c.z0) / 2, { closed, open });
    if (shot) await page.screenshot({ path: path.join(OUT, `${name}-lettercase-open.png`) });
    shot = false;
    await act(page, 's.actions.back();');
    await settle(page);
  }
}

// 収納ボックス / ファイルボックス: a tap on the front wall, and one from above into the box.
async function bins(page, name, mobile) {
  for (const fid of ['mr-box', 'mr-file']) {
    const f = seeded(fid);
    const [c] = model.storageCells(f);
    await show(page, 'mr-bins', fid);
    await page.screenshot({ path: path.join(OUT, `${name}-${fid}.png`) });
    const pt = await screenPoint(page, fid, c.id);
    await tapAt(page, mobile, pt);
    await settle(page);
    let sel = await selection(page);
    check(`${name} ${fid}: a tap on the front selects the compartment`, sel.cellId === c.id && (await openCell(page)) === c.id, { pt, sel });
    await page.screenshot({ path: path.join(OUT, `${name}-${fid}-open.png`) });
    await act(page, 's.actions.back();');
    await settle(page);
    // from above: the middle of the opening, higher on the screen than the top of the front wall's target
    await act(page, 's.actions.selectFurniture(p[0]);', fid);
    await settle(page);
    const lx = (c.x0 + c.x1) / 2;
    const rim = await project(page, roomPoint(f, lx, f.height - 0.3, (c.z0 + c.z1) / 2 - 1));
    const front = await project(page, roomPoint(f, lx, f.height, f.depth / 2 + 0.4));
    check(`${name} ${fid}: the opening shows above the front`, rim && front && rim.y < front.y - 4, { rim, front });
    await tapAt(page, mobile, rim);
    await settle(page);
    sel = await selection(page);
    check(`${name} ${fid}: a tap from above selects the compartment`, sel.cellId === c.id && (await openCell(page)) === c.id, { rim, sel });
    await act(page, 's.actions.back();');
    await settle(page);
  }
}

// ドレッサー: the opened lid hides the wall above the box and stays out of the wall.
async function dressers(page, name) {
  const room = ROOMS['mr-dress'];
  for (const fid of ['mr-dback', 'mr-dright']) {
    const f = seeded(fid);
    const [lid] = model.storageCells(f).filter((c) => c.kind === 'lid');
    await show(page, 'mr-dress', fid);
    await page.screenshot({ path: path.join(OUT, `${name}-${fid}-closed.png`) });
    await act(page, 's.actions.selectCell(p[0], p[1]);', fid, lid.id);
    await settle(page);
    check(`${name} ${fid}: the lid opens`, (await openCell(page)) === lid.id);
    const png = await page.screenshot({ path: path.join(OUT, `${name}-${fid}-open.png`) });
    const { piece: b } = await act(page, 'return s.scene.debugScreenRect(p[0]);', fid);
    const front = await screenPoint(page, fid, lid.id);
    const w = b.right - b.left;
    const h = b.bottom - b.top;
    const above = front && { x0: front.x - 0.2 * w, x1: front.x + 0.2 * w, y0: b.top - 0.45 * h, y1: b.top - 0.12 * h };
    const wall = above ? await share(page, png, above, WALL_PX) : null;
    check(`${name} ${fid}: the opened lid hides the wall (${pct(wall)} wall)`, wall != null && wall < 0.03, { wall });
    const mirror = above ? await share(page, png, above, MIRROR_PX) : null;
    check(`${name} ${fid}: the mirror on the opened lid faces the room (${pct(mirror)} mirror)`, mirror != null && mirror > 0.25, { mirror });
    console.log(`  ${name} ${fid} opened: ${pct(wall)} wall, ${pct(mirror)} mirror above the box`);
    const box = await moverBox(page, fid, lid.id);
    const inside = box && box.x0 >= -room.width / 2 - 0.05 && box.x1 <= room.width / 2 + 0.05 && box.z0 >= -room.depth / 2 - 0.05 && box.z1 <= room.depth / 2 + 0.05;
    check(`${name} ${fid}: the opened lid stays out of the wall`, inside, box);
    check(`${name} ${fid}: the opened lid stands up (its top ≥ 30 cm over the box)`, box && box.y1 >= f.height + 30, box);
    await act(page, 's.actions.back();');
    await settle(page);
    check(`${name} ${fid}: closes on back()`, (await openCell(page)) === null);
  }
}

async function pass({ name, mobile }) {
  console.log(`\n[${name}]`);
  const app = await launchScene({ mobile, reducedMotion: 'reduce', seed: seed() });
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
    await cover(page, INSETS[mobile ? 'phone' : 'desktop'].half);
    await wallShelves(page, name, mobile);
    await casters(page, name);
    await glassDoors(page, name, mobile);
    await glassKnobs(page, name, mobile);
    await letterCase(page, name, mobile);
    await bins(page, name, mobile);
    await dressers(page, name);
    check(`[${name}] no console errors`, app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
  } finally {
    await app.close();
  }
}

await mkdir(OUT, { recursive: true });
for (const p of [{ name: 'desktop', mobile: false }, { name: 'phone', mobile: true }]) {
  if (passArg && !passArg.includes(p.name)) continue;
  const t0 = Date.now();
  await pass(p);
  console.log(`  (${p.name}: ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
console.log(`\n${checks - failures} of ${checks} checks passed`);
process.exitCode = failures ? 1 : 0;
