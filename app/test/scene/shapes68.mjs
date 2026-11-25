// The shapes of 家じゅうの収納 in the scene (design 2026-11-06 §4.3, §4.4, §4.8, §4.9, §4.13, §7.2), with reduced
// motion (end states at once):
//  - システムキッチン: a counter instead of the top board (debugShapes): a deep sink over シンク前 with a gooseneck faucet
//    behind it, a cooktop with three burner rings over the grill column, the grill window on グリル's closed panel (a
//    tap on it opens nothing), the plinth set back 6 cm (kickZ), the extent reaching the faucet and the counter's
//    overhang;
//  - システムキッチン with シンク前 → 引き出し: the sink stays in the counter (shallow), and the new drawer opens below it;
//  - 洗面化粧台: two wooden doors and three full mirror doors (debugFronts), the basin and the wall faucet, the full
//    footprint's contact; every mirror door opens clear of the faucet; 鏡の裏・右 → なし is a fixed mirror (a tap opens
//    nothing); without its cabinet a deck faucet; its own サイズ (奥行き 40 and 20, 高さ 150) through the app;
//  - ランドリーラック: no wire shelf under the washer space, the posts to H with four top bars, contact under the posts;
//  - シューズラック: six wire shelves under a wooden top that holds a ファイルボックス turned 90° at 87 cm;
//  - センターテーブル: four legs (contact under them), a drawer that opens forwards, nothing in the open space below;
//  - ランドセルラック: two hooks on the right side, in the extent;
//  - a 吊り戸棚 added over a システムキッチン (both through the app): neither marked overlapping, the cabinet's bottom
//    above the faucet;
//  - thumbnails of the new shapes, more than 5 % of their pixels drawn; pictures of them in light and dark.
//   node test/scene/shapes68.mjs                     every pass (desktop, phone, desktop-dark)
//   node test/scene/shapes68.mjs pass=desktop        one pass (desktop | phone | desktop-dark)
//   node test/scene/shapes68.mjs only=kitchen,table  these sections only (kitchen, kitchengrill, kitchendrawer, vanity,
//                                                    mirrordoors, fixedmirror, vanityoff, vanitysize, laundryrack,
//                                                    shoerack, table, randoseru, overkitchen, thumbnails, pictures), in
//                                                    the passes that run them
//   node test/scene/shapes68.mjs scene=<file>        serve another js/scene.js (to check that this test sees what is missing)
// Screenshots: test/out/shapes68/<pass>-<name>.png. Exit code 1 on any failure.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as model from '../../js/model.js';
import { launchScene, waitIdle, cover, tapAt, INSETS } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'out', 'shapes68');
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
// one piece per room, 2 cm off the back wall; 'sh-over' starts empty (the app adds its pieces); every room 240 cm high
const ROOMS = {
  'sh-kit': { width: 460, depth: 300 },
  'sh-kit2': { width: 460, depth: 300 },
  'sh-laundry': { width: 300, depth: 260 },
  'sh-shoe': { width: 300, depth: 260 },
  'sh-table': { width: 300, depth: 260 },
  'sh-rando': { width: 300, depth: 260 },
  'sh-over': { width: 400, depth: 400 },
  'sh-van': { width: 300, depth: 260 },
  'sh-van2': { width: 300, depth: 260 },
  'sh-van3': { width: 300, depth: 260 },
  'sh-vanoff': { width: 300, depth: 260 },
};
const PIECES = {
  'sh-kit': ['systemkitchen', 'sh-kit'],
  'sh-kit2': ['systemkitchen', 'sh-kit2'],
  'sh-laundry': ['laundryrack', 'sh-laundry'],
  'sh-shoe': ['shoerack', 'sh-shoe'],
  'sh-table': ['centertable', 'sh-table'],
  'sh-rando': ['randoseru', 'sh-rando'],
  'sh-van': ['vanity', 'sh-van'],
  'sh-van2': ['vanity', 'sh-van2'],
  'sh-van3': ['vanity', 'sh-van3'],
  'sh-vanoff': ['vanity', 'sh-vanoff'],
};
// 'sh-vanoff' is a 洗面化粧台 without its mirror cabinet (部品: model.applyVanityPart, as the editor does)
function make(id, key) {
  const f = model.createFurniture(key);
  return id === 'sh-vanoff' ? { ...f, ...model.applyVanityPart(f, { part: 'mirrorcab', on: false }).patch } : f;
}
const FURNITURE = Object.fromEntries(Object.entries(PIECES).map(([id, [key, roomId]], i) => {
  const f = make(id, key);
  const z = -ROOMS[roomId].depth / 2 + f.depth / 2 + 2;
  return [id, { ...f, name: id, roomId, x: 0, z, rotation: 0, createdAt: T + i, updatedAt: T + i }];
}));
// a ファイルボックス turned 90° on the シューズラック's wooden top (design §1.6: 27.6 × 10 on the 66 × 25 board)
FURNITURE['sh-file'] = {
  ...model.createFurniture('filebox'), name: 'sh-file', roomId: 'sh-shoe', x: FURNITURE['sh-shoe'].x, z: FURNITURE['sh-shoe'].z,
  rotation: 90, restsOn: 'sh-shoe', createdAt: T + 50, updatedAt: T + 50,
};
// and one on the センターテーブル's top (design §4.9: the top holds things)
FURNITURE['sh-tbox'] = {
  ...model.createFurniture('filebox'), name: 'sh-tbox', roomId: 'sh-table', x: FURNITURE['sh-table'].x + 30, z: FURNITURE['sh-table'].z,
  rotation: 0, restsOn: 'sh-table', createdAt: T + 51, updatedAt: T + 51,
};
const cellsOf = (id) => model.computeCells(FURNITURE[id]);
const cellBy = (id, label) => cellsOf(id).find((c) => c.label === label);

function seed() {
  const rooms = {};
  Object.entries(ROOMS).forEach(([id, r], i) => {
    rooms[id] = { name: id, width: r.width, depth: r.depth, height: 240, floor: 'oak', wall: '#e6e3dc', order: i, createdAt: T, updatedAt: T };
  });
  for (const [id, f] of Object.entries(FURNITURE)) {
    const errors = model.validateFurniture(f);
    if (errors.length) throw new Error(`${id}: ${errors[0]}`);
  }
  return { rooms, furniture: structuredClone(FURNITURE), items: {} };
}

// ------------------------------------------------------------------------------------------- helpers
const act = (page, src, ...params) => page.evaluate(([s, p]) => new Function('s', 'p', s)(window.__shimai, p), [src, params]);
const settle = async (page) => {
  await page.waitForTimeout(60);
  await waitIdle(page, { timeout: 15000 });
};
const record = (page, id) => act(page, 'return s.getState().furniture.find((x) => x.id === p[0]) ?? null;', id);
const selection = (page) => act(page, 'return s.getState().selection;');
const info = (page) => act(page, 'return s.scene.debugInfo();');
const openCell = (page) => act(page, 'return s.scene.debugInfo().openCellId;');
const shapes = (page, fid) => act(page, 'return s.scene.debugShapes(p[0]);', fid);
const contact = (page, id) => act(page, 'return s.scene.debugContact(p[0]);', id);
const moverBox = (page, fid, cid) => act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', fid, cid);
const screenPoint = (page, fid, cid) => act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, cid);
const pose = (page, id) => act(page, 'return s.scene.debugPiecePose(p[0]);', id);
const near = (a, b, tol = 0.05) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol;
const nearAll = (a, b, tol = 0.05) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => near(v, b[i], tol));
const same = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
const centre = (g) => ({ x: (g.x0 + g.x1) / 2, z: (g.z0 + g.z1) / 2 });
const fronts = (page, fid) => act(page, 'return s.scene.debugFronts(p[0]);', fid);
const project = (page, pt) => act(page, 'return s.scene.debugProject(p[0]);', pt);
const visible = async (page, fid) => (await act(page, 'return s.scene.debugScreenRect(p[0]);', fid))?.visible ?? null;
const inside = (pt, v) => !!pt && !!v && pt.x > v.left + 2 && pt.x < v.right - 2 && pt.y > v.top + 2 && pt.y < v.bottom - 2;
const finiteBox = (b) => !!b && ['x0', 'x1', 'y0', 'y1', 'z0', 'z1'].every((k) => Number.isFinite(b[k]));
// two boxes (room cm) share some volume
const meets = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1 && a.z0 < b.z1 && b.z0 < a.z1;

async function show(page, fid) {
  await act(page, 's.actions.switchRoom(p[0]);', FURNITURE[fid].roomId);
  await settle(page);
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);
}

async function shoot(page, ctx, name) {
  await page.screenshot({ path: path.join(OUT, `${ctx.pass}-${name}.png`) });
}

// Taps a compartment's front (debugScreenPoint) and lets it settle; the selection after the tap.
async function tapCell(page, ctx, fid, cid) {
  const pt = await screenPoint(page, fid, cid);
  check(`${ctx.pass} ${fid}/${cid}: has a point to tap`, !!pt, pt);
  if (!pt) return null;
  await tapAt(page, ctx.mobile, pt);
  await settle(page);
  return selection(page);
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

// A tap at a room point on a body mesh (a closed panel, a fixed mirror, the grill window) selects the piece and opens
// nothing, from the piece selected and with another compartment (`other`) open.
async function tapsBody(page, ctx, fid, pt, label, other) {
  for (const from of ['the piece', 'an open compartment']) {
    await act(page, 's.actions.selectFurniture(p[0]);', fid);
    await settle(page);
    if (from === 'an open compartment') {
      const sel = await tapCell(page, ctx, fid, other.id);
      check(`${ctx.pass} ${label}: ${other.label} opens first`, sel?.cellId === other.id && (await openCell(page)) === other.id, sel);
    }
    if (!(await tapRoom(page, ctx, fid, pt, `${label} (from ${from})`))) continue;
    const sel = await selection(page);
    const i = await info(page);
    check(`${ctx.pass} ${label}: a tap (from ${from}) selects the piece and opens nothing`,
      sel.furnitureId === fid && !sel.cellId && i.openCellId === null && same(i.openCells, []) && same(i.volumes, []),
      { sel, openCellId: i.openCellId, openCells: i.openCells, volumes: i.volumes });
  }
}

// The wall faucet's box (room cm, the piece not turned; addCounterTop): the spout (r 1.1) from the cabinet's band out
// to its reach, the nozzle 2 cm down at its end, the lever up to y1.
function faucetBox(f, fa) {
  return { x0: f.x + fa.x - 1.2, x1: f.x + fa.x + 1.2, y0: fa.y0 - 2.1, y1: fa.y1, z0: f.z + fa.z, z1: f.z + fa.z + fa.reach + 0.1 };
}

// Four small contact grids, each centred within 6 cm of one of the room points `spots` (the legs or posts).
function smallGrids(p, label, grids, spots) {
  check(`${p} ${label}: four contact grids`, grids?.length === 4, grids);
  for (const g of grids ?? []) {
    const c = centre(g);
    const d = Math.min(...spots.map((s) => Math.hypot(s.x - c.x, s.z - c.z)));
    check(`${p} ${label}: a small grid under a leg or post`, g.x1 - g.x0 <= 16 && g.z1 - g.z0 <= 16 && d <= 6, { g, d });
  }
}

// ------------------------------------------------------------------------------------------- the checks
// システムキッチン: the counter replaces the top board (design §3.8, §4.3).
async function kitchen(page, ctx) {
  const fid = 'sh-kit';
  const p = ctx.pass;
  const f = FURNITURE[fid];
  const L = model.counterLayout(f);
  await show(page, fid);
  await shoot(page, ctx, 'systemkitchen');
  const S = await shapes(page, fid);
  const c = S?.counter;
  check(`${p} kitchen: a kitchen counter`, c?.kind === 'kitchen', c);
  const s = c?.sink;
  check(`${p} kitchen: the sink x −119.7…−43.68 over シンク前, its floor 67.42, deep`,
    near(s?.x0, -119.7) && near(s?.x1, -43.68) && near(s?.y, 67.42) && s?.deep === true, s);
  check(`${p} kitchen: the sink z −17.5…25.5, the drain at (−81.69, −7.5) r 3.5`, near(s?.z0, -17.5) && near(s?.z1, 25.5)
    && near(s?.drain?.x, -81.69) && near(s?.drain?.z, -7.5) && near(s?.drain?.r, 3.5), s);
  const fa = c?.faucet;
  check(`${p} kitchen: a gooseneck faucet behind the sink, y 85–110.2, reach 16`, fa?.type === 'gooseneck' && near(fa.x, -81.69)
    && near(fa.z, -22.5) && near(fa.y0, 85) && near(fa.y1, 110.2) && near(fa.reach, 16), fa);
  check(`${p} kitchen: the cooktop x 55.35…122.7, z −22.5…27.5, with 3 rings`, near(c?.cooktop?.x0, 55.35) && near(c?.cooktop?.x1, 122.7)
    && near(c?.cooktop?.z0, -22.5) && near(c?.cooktop?.z1, 27.5) && c?.rings === 3, { cooktop: c?.cooktop, rings: c?.rings });
  check(`${p} kitchen: the grill window x 58.35…119.7, y 69.42–77.5`, near(c?.grill?.x0, 58.35) && near(c?.grill?.x1, 119.7)
    && near(c?.grill?.y0, 69.42) && near(c?.grill?.y1, 77.5), c?.grill);
  check(`${p} kitchen: the plinth's kick set back 6 cm (kickZ 26.5)`, near(c?.kickZ, 26.5), c?.kickZ);
  check(`${p} kitchen: the counter is the model's (counterLayout)`, same(s, L.sink) && same(fa, L.faucet) && same(c?.grill, L.grill), { s, L });
  check(`${p} kitchen: the extent reaches the faucet's top (y1 110.2)`, near(S?.extent.y1, 110.2), S?.extent);
  // (design §4.3 says extent.z1 34, the counter's overhang; buildPiece's shipped handle margin, applied after it,
  // makes it zf + 3 = 35.5, which holds the overhang too)
  check(`${p} kitchen: the extent holds the counter's overhang (z1 ≥ 34; 35.5 with the shipped handle margin)`,
    near(L.z1, 34) && S?.extent.z1 >= L.z1 - 0.01 && near(S?.extent.z1, Math.max(L.z1, f.depth / 2 + 3)), { extent: S?.extent, z1: L.z1 });
  check(`${p} kitchen: no rack, no hooks`, S?.rack === null && S?.hooks === 0, S);
  // the drawers under the counter open as before
  const mid = cellBy(fid, '調理台下・1段目');
  const sel = await tapCell(page, ctx, fid, mid.id);
  check(`${p} kitchen: 調理台下・1段目 opens`, sel?.cellId === mid.id && (await openCell(page)) === mid.id, sel);
  await shoot(page, ctx, 'systemkitchen-open');
  await act(page, 's.actions.back();');
  await settle(page);
}

// システムキッチン: the grill window lies on グリル's closed panel (FRONTS' M4, which debugFronts lists); a tap on the
// window selects the piece and opens nothing, also with a drawer open.
async function kitchengrill(page, ctx) {
  const fid = 'sh-kit';
  const p = ctx.pass;
  const f = FURNITURE[fid];
  const grill = cellBy(fid, 'グリル');
  await show(page, fid);
  const S = await shapes(page, fid);
  const F = await fronts(page, fid);
  const g = S?.counter?.grill;
  check(`${p} kitchengrill: グリル's cell x 52.35…125.7, y 66.42…81`, near(grill.x0, 52.35) && near(grill.x1, 125.7) && near(grill.y0, 66.42)
    && near(grill.y1, 81), grill);
  check(`${p} kitchengrill: debugFronts lists グリル's closed panel`, !!F?.closed.find((c) => c.id === grill.id), F?.closed);
  // the panel's face is the cell less GAP (0.25) all round
  check(`${p} kitchengrill: the window lies on the panel's face`, !!g && g.x0 >= grill.x0 + 0.25 && g.x1 <= grill.x1 - 0.25
    && g.y0 >= grill.y0 + 0.25 && g.y1 <= grill.y1 - 0.25, { g, grill });
  if (!g) return;
  const at = { x: f.x + (g.x0 + g.x1) / 2, y: (g.y0 + g.y1) / 2, z: f.z + f.depth / 2 + 0.2 + 0.15 };
  await tapsBody(page, ctx, fid, at, 'kitchengrill: the grill window', cellBy(fid, '調理台下・1段目'));
  await shoot(page, ctx, 'systemkitchen-grill');
  await act(page, 's.actions.back();');
  await settle(page);
}

// システムキッチン with シンク前 changed to a drawer (through the app): the sink stays in the counter, 0.8 deep into the
// slab (floor 81.8), and the new drawer opens under it with its volume.
async function kitchendrawer(page, ctx) {
  const fid = 'sh-kit2';
  const p = ctx.pass;
  const sink = cellBy(fid, 'シンク前');
  await show(page, fid);
  const f = await record(page, fid);
  const layout = structuredClone(f.layout);
  const cell = layout.rows[0].cells.find((x) => x.id === sink.id);
  cell.kind = 'drawer';
  await act(page, 'return s.actions.updateFurniture(p[0], { layout: p[1] });', fid, layout);
  await settle(page);
  check(`${p} kitchendrawer: シンク前 is a drawer now`, (await record(page, fid))?.layout.rows[0].cells[0].kind === 'drawer');
  const S = await shapes(page, fid);
  const want = model.counterLayout({ ...f, layout });
  check(`${p} kitchendrawer: the sink stays in the counter, its floor 81.8, shallow`, S?.counter?.sink?.deep === false
    && near(S.counter.sink.y, 81.8) && same(S.counter.sink, want.sink), S?.counter?.sink);
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);
  const closed = await moverBox(page, fid, sink.id);
  const sel = await tapCell(page, ctx, fid, sink.id);
  const box = await moverBox(page, fid, sink.id);
  const i = await info(page);
  check(`${p} kitchendrawer: the new drawer opens`, sel?.cellId === sink.id && i.openCellId === sink.id
    && same(i.volumes, [`${fid}/${sink.id}`]), { sel, openCellId: i.openCellId, volumes: i.volumes });
  // (debugMoverBox holds the drawer's hit plane too, which reaches over the frame round the cell: up to 84)
  check(`${p} kitchendrawer: it slides forwards, nothing else`, !!box && !!closed && box.z1 > closed.z1 + 20 && near(box.y0, closed.y0, 0.3)
    && near(box.y1, closed.y1, 0.3) && near(box.x0, closed.x0, 0.3) && near(box.x1, closed.x1, 0.3), { closed, box });
  // the drawer and the volume shown in it lie in its cell, which ends below the sink's floor
  check(`${p} kitchendrawer: the drawer's cell (and so its volume) ends below the sink's floor (${sink.y1} ≤ 81.8)`,
    sink.y1 <= S.counter.sink.y, { cell: [sink.y0, sink.y1], floor: S?.counter?.sink?.y });
  await shoot(page, ctx, 'systemkitchen-drawer-open');
  await act(page, 's.actions.back();');
  await settle(page);
}

// 洗面化粧台: two wooden doors in the base, three full mirror doors on the cabinet, a ceramic counter with its basin
// and the wall faucet, contact under the full footprint (design §3.4, §3.8, §4.4).
async function vanity(page, ctx) {
  const fid = 'sh-van';
  const p = ctx.pass;
  const f = FURNITURE[fid];
  const L = model.counterLayout(f);
  await show(page, fid);
  await shoot(page, ctx, 'vanity');
  const F = await fronts(page, fid);
  const leaves = F?.leaves ?? [];
  const wood = leaves.filter((l) => l.face === 'wood' && !l.full);
  const mirror = leaves.filter((l) => l.face === 'mirror' && l.full);
  check(`${p} vanity: 2 wooden leaves and 3 full mirror leaves`, leaves.length === 5 && wood.length === 2 && mirror.length === 3,
    leaves.map((l) => ({ key: l.key, face: l.face, full: l.full })));
  check(`${p} vanity: the mirror leaves' mirrors cast no shadow, each has a finger pull`, mirror.length === 3
    && mirror.every((l) => l.noShadow.includes('mirror') && l.mats.includes('pullDark')), mirror.map((l) => ({ mats: l.mats, noShadow: l.noShadow })));
  check(`${p} vanity: the mirror doors hinge left / left / right, their pulls at 105.7`, same(mirror.map((l) => l.hinge), ['left', 'left', 'right'])
    && mirror.every((l) => near(l.grip.y, 105.7)), mirror.map((l) => ({ hinge: l.hinge, grip: l.grip })));
  check(`${p} vanity: the base's doors have their handles at 63.3`, wood.length === 2 && wood.every((l) => near(l.grip.y, 63.3)), wood.map((l) => l.grip));
  check(`${p} vanity: no closed panels, no boards set back`, same(F?.closed, []) && F?.setBack === 0, { closed: F?.closed, setBack: F?.setBack });
  const S = await shapes(page, fid);
  const c = S?.counter;
  check(`${p} vanity: a vanity counter, the basin x ±29.7, z −4…20.5, floor 73.8, shallow`, c?.kind === 'vanity' && same(c.sink, L.sink)
    && near(c.sink.x0, -29.7) && near(c.sink.x1, 29.7) && near(c.sink.z0, -4) && near(c.sink.z1, 20.5) && near(c.sink.y, 73.8)
    && c.sink.deep === false, c?.sink);
  check(`${p} vanity: the wall faucet at z −8, y 89.5–92.5, reach 11`, c?.faucet?.type === 'wall' && same(c.faucet, L.faucet) && near(c.faucet.z, -8)
    && near(c.faucet.y0, 89.5) && near(c.faucet.y1, 92.5) && near(c.faucet.reach, 11), c?.faucet);
  check(`${p} vanity: the base's kick set back 6 cm (kickZ 19); no cooktop, no grill`, near(c?.kickZ, 19) && c?.cooktop === null
    && c?.grill === null && c?.rings === 0, c);
  check(`${p} vanity: the extent is the piece's height and holds the counter's overhang`, near(S?.extent.y1, 178) && S?.extent.z1 >= L.z1 - 0.01,
    S?.extent);
  const grids = await contact(page, fid);
  const g = grids?.[0];
  check(`${p} vanity: one contact grid, the full footprint (with the shipped 7 cm fade)`, grids?.length === 1
    && near(g.x0, f.x - f.width / 2 - 7) && near(g.x1, f.x + f.width / 2 + 7) && near(g.z0, f.z - f.depth / 2 - 7)
    && near(g.z1, f.z + f.depth / 2 + 7), grids);
  // the base's doors open as leaves
  const left = cellBy(fid, '洗面台の下・左');
  const sel = await tapCell(page, ctx, fid, left.id);
  check(`${p} vanity: 洗面台の下・左 opens`, sel?.cellId === left.id && (await openCell(page)) === left.id, sel);
  await shoot(page, ctx, 'vanity-base-open');
  await act(page, 's.actions.back();');
  await settle(page);
}

// The mirror doors open clear of the wall faucet: for each of 鏡の裏・左/中/右, opened by a tap, the door's box does not
// meet the faucet's box and its lowest point stays at 95 or higher (design §4.4, Clearance).
async function mirrordoors(page, ctx) {
  await openMirrorDoors(page, ctx, 'sh-van', 'mirrordoors', 'vanity-mirror-open');
}

async function openMirrorDoors(page, ctx, fid, label, shot) {
  const p = ctx.pass;
  const f = await record(page, fid);
  await show(page, fid);
  const fa = (await shapes(page, fid))?.counter?.faucet;
  check(`${p} ${label}: a wall faucet`, fa?.type === 'wall', fa);
  if (!fa) return;
  const box = faucetBox(f, fa);
  const cells = model.computeCells(f);
  for (const name of ['鏡の裏・左', '鏡の裏・中', '鏡の裏・右']) {
    const c = cells.find((x) => x.label === name);
    await act(page, 's.actions.selectFurniture(p[0]);', fid);
    await settle(page);
    const shut = await moverBox(page, fid, c.id);
    const sel = await tapCell(page, ctx, fid, c.id);
    const open = await moverBox(page, fid, c.id);
    check(`${p} ${label} ${name}: opens`, sel?.cellId === c.id && (await openCell(page)) === c.id && !!open && !!shut
      && Math.abs(open.z1 - shut.z1) > 10, { sel, shut, open });
    check(`${p} ${label} ${name}: the opened door does not meet the faucet`, finiteBox(open) && !meets(open, box), { open, faucet: box });
    check(`${p} ${label} ${name}: the door's lowest point is at 95 or higher`, !!open && open.y0 >= 95 - 0.01, open);
    if (name === '鏡の裏・中') await shoot(page, ctx, shot);
  }
  await act(page, 's.actions.back();');
  await settle(page);
}

// 鏡の裏・右 → なし (through the app): a fixed mirror on a closed panel, which debugFronts lists; a tap at its centre
// selects the vanity and opens nothing.
async function fixedmirror(page, ctx) {
  const fid = 'sh-van3';
  const p = ctx.pass;
  const right = cellBy(fid, '鏡の裏・右');
  await show(page, fid);
  const f = await record(page, fid);
  const layout = structuredClone(f.layout);
  layout.blocks.find((b) => b.role === 'mirrorcab').rows[0].cells.find((x) => x.id === right.id).kind = 'void';
  await act(page, 'return s.actions.updateFurniture(p[0], { layout: p[1] });', fid, layout);
  await settle(page);
  check(`${p} fixedmirror: 鏡の裏・右 is なし now`, model.computeCells(await record(page, fid)).find((c) => c.id === right.id)?.kind === 'void');
  const F = await fronts(page, fid);
  check(`${p} fixedmirror: debugFronts lists 鏡の裏・右 as a closed panel (the only one)`, same(F?.closed.map((c) => c.id), [right.id]), F?.closed);
  check(`${p} fixedmirror: two mirror doors left, and the two wooden ones`, (F?.leaves ?? []).filter((l) => l.face === 'mirror').length === 2
    && (F?.leaves ?? []).filter((l) => l.face === 'wood').length === 2, F?.leaves.map((l) => l.key));
  const panel = F?.closed[0];
  // the panel's face: the cell's centre on the cabinet's front (−25 + 17 = −8) + PROUD
  const want = { x: f.x + (right.x0 + right.x1) / 2, y: (right.y0 + right.y1) / 2, z: f.z - f.depth / 2 + 17 + 0.2 };
  check(`${p} fixedmirror: the panel's face centre`, !!panel && near(panel.center.x, want.x) && near(panel.center.y, want.y)
    && near(panel.center.z, want.z), { panel, want });
  await shoot(page, ctx, 'vanity-fixedmirror');
  if (!panel) return;
  await tapsBody(page, ctx, fid, { ...panel.center, z: panel.center.z + 0.05 }, 'fixedmirror: the fixed mirror', cellBy(fid, '鏡の裏・左'));
  await act(page, 's.actions.back();');
  await settle(page);
}

// A 洗面化粧台 without its cabinet (seeded through applyVanityPart): H 85, a deck faucet behind the basin, the extent up
// to the faucet, no mirror door.
async function vanityoff(page, ctx) {
  const fid = 'sh-vanoff';
  const p = ctx.pass;
  const f = FURNITURE[fid];
  await show(page, fid);
  await shoot(page, ctx, 'vanity-off');
  const S = await shapes(page, fid);
  const F = await fronts(page, fid);
  const fa = S?.counter?.faucet;
  check(`${p} vanityoff: H 85, one part`, f.height === 85 && model.furnitureParts(f).length === 1, f.height);
  check(`${p} vanityoff: a deck faucet at (0, −17), y 85–100.5`, fa?.type === 'deck' && near(fa.x, 0) && near(fa.z, -17) && near(fa.y0, 85)
    && near(fa.y1, 100.5), fa);
  check(`${p} vanityoff: the extent reaches the faucet's top (y1 100.5)`, near(S?.extent.y1, 100.5), S?.extent);
  check(`${p} vanityoff: the basin z −13…20.5`, near(S?.counter?.sink?.z0, -13) && near(S?.counter?.sink?.z1, 20.5), S?.counter?.sink);
  check(`${p} vanityoff: two wooden doors, no mirror door`, (F?.leaves ?? []).length === 2 && !F.leaves.some((l) => l.face === 'mirror'),
    F?.leaves.map((l) => l.face));
}

// The vanity's own サイズ through actions.updateFurniture (design §3.4): 奥行き 40 (the basin and the faucet move, the
// mirror doors still miss the faucet), 奥行き 20 (the cabinet 0 deep: no basin, nothing breaks, a door opens from its
// pull), 高さ 150 (the counter moves down to 45–57, the mirror doors above it).
async function vanitysize(page, ctx, app) {
  const fid = 'sh-van2';
  const p = ctx.pass;
  await show(page, fid);
  const set = async (patch) => {
    await act(page, 'return s.actions.updateFurniture(p[0], p[1]);', fid, patch);
    await settle(page);
    return record(page, fid);
  };
  // 奥行き 40
  let f = await set({ depth: 40 });
  check(`${p} vanitysize: 奥行き 40`, f?.depth === 40, f?.depth);
  let S = await shapes(page, fid);
  check(`${p} vanitysize D 40: the basin z 1…15.5, the wall faucet at z −3`, near(S?.counter?.sink?.z0, 1) && near(S?.counter?.sink?.z1, 15.5)
    && S?.counter?.faucet?.type === 'wall' && near(S.counter.faucet.z, -3), S?.counter);
  await show(page, fid);
  await shoot(page, ctx, 'vanity-d40');
  await openMirrorDoors(page, ctx, fid, 'vanitysize D 40', 'vanity-d40-open');
  // 奥行き 20
  const errors0 = app.consoleErrors.length;
  f = await set({ depth: 20 });
  check(`${p} vanitysize: 奥行き 20`, f?.depth === 20, f?.depth);
  const cab = model.furnitureParts(f).find((q) => q.role === 'mirrorcab');
  S = await shapes(page, fid);
  check(`${p} vanitysize D 20: the cabinet is 0 deep, no basin`, !!cab && cab.z1 - cab.z0 === 0 && S?.counter?.sink === null,
    { cab: cab && [cab.z0, cab.z1], counter: S?.counter });
  await show(page, fid);
  await shoot(page, ctx, 'vanity-d20');
  const boxes = {};
  for (const c of model.computeCells(f)) if (c.kind !== 'void') boxes[c.label] = await moverBox(page, fid, c.id);
  check(`${p} vanitysize D 20: every compartment's mover box is finite`, Object.keys(boxes).length === 5 && Object.values(boxes).every(finiteBox), boxes);
  const leaf = ((await fronts(page, fid))?.leaves ?? []).find((l) => l.full);
  check(`${p} vanitysize D 20: a mirror leaf to tap`, !!leaf);
  if (leaf && (await tapRoom(page, ctx, fid, leaf.grip, 'vanitysize D 20: a mirror leaf\'s pull'))) {
    const open = await openCell(page);
    check(`${p} vanitysize D 20: a tap on the mirror leaf's pull opens it`, leaf.cells.includes(open), { open, leaf: leaf.cells });
    await shoot(page, ctx, 'vanity-d20-open');
  }
  check(`${p} vanitysize D 20: no console errors`, app.consoleErrors.length === errors0, app.consoleErrors.slice(errors0, errors0 + 5));
  await act(page, 's.actions.back();');
  await settle(page);
  // 高さ 150 (奥行き back to 50)
  f = await set({ depth: 50, height: 150 });
  check(`${p} vanitysize: 奥行き 50, 高さ 150`, f?.depth === 50 && f?.height === 150, f && [f.depth, f.height]);
  const L = model.counterLayout(f);
  S = await shapes(page, fid);
  check(`${p} vanitysize H 150: the slab at y 45–57, the basin's floor at 45.8`, near(L.y0, 45) && near(L.y1, 57) && same(S?.counter?.sink, L.sink)
    && near(S?.counter?.sink?.y, 45.8), { L: [L.y0, L.y1], sink: S?.counter?.sink });
  await show(page, fid);
  await shoot(page, ctx, 'vanity-h150');
  const mirrors = model.vanityLeaves(f, model.computeCells(f)).filter((l) => l.face === 'mirror');
  const shut = [];
  for (const l of mirrors) shut.push(await moverBox(page, fid, l.cells[0]));
  check(`${p} vanitysize H 150: every mirror door's closed box is above the counter (57)`, mirrors.length === 3
    && shut.every((b) => finiteBox(b) && b.y0 > 57), shut);
}

// ランドリーラック (openVoid): wire shelves at the two shelves' bottoms only, the posts to 183 with four top bars.
async function laundryrack(page, ctx) {
  const fid = 'sh-laundry';
  const p = ctx.pass;
  const f = FURNITURE[fid];
  await show(page, fid);
  await shoot(page, ctx, 'laundryrack');
  const S = await shapes(page, fid);
  check(`${p} laundryrack: wire shelves at [154.5, 133.5] only`, nearAll(S?.rack?.levels, [154.5, 133.5]), S?.rack);
  check(`${p} laundryrack: the posts to 183, four top bars, no wooden top`, near(S?.rack?.postTop, 183) && S?.rack?.topBars === 4
    && S?.rack?.woodTop === null, S?.rack);
  const r = 1.25;
  const spots = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => ({ x: f.x + sx * (f.width / 2 - r), z: f.z + sz * (f.depth / 2 - r) }));
  smallGrids(p, 'laundryrack', await contact(page, fid), spots);
  // the washer space holds no compartment; the shelves keep
  const washer = cellBy(fid, '洗濯機');
  check(`${p} laundryrack: the washer space has no compartment`, (await screenPoint(page, fid, washer.id)) === null);
  const upper = cellBy(fid, '上の棚');
  const sel = await tapCell(page, ctx, fid, upper.id);
  check(`${p} laundryrack: 上の棚 is selected`, sel?.cellId === upper.id, sel);
  await act(page, 's.actions.back();');
  await settle(page);
}

// シューズラック (woodTop): six wire shelves, the posts under a wooden top that holds a ファイルボックス turned 90°.
async function shoerack(page, ctx) {
  const fid = 'sh-shoe';
  const p = ctx.pass;
  const f = FURNITURE[fid];
  await show(page, fid);
  await shoot(page, ctx, 'shoerack');
  const S = await shapes(page, fid);
  check(`${p} shoerack: six wire shelves at [72.5, 58.6, 44.7, 30.8, 16.9, 3]`, nearAll(S?.rack?.levels, [72.5, 58.6, 44.7, 30.8, 16.9, 3]), S?.rack);
  check(`${p} shoerack: the wooden top 85.2–87 over the posts' tops (85.2), no top bars`, nearAll(S?.rack?.woodTop, [85.2, 87])
    && near(S?.rack?.postTop, 85.2) && S?.rack?.topBars === 0, S?.rack);
  check(`${p} shoerack: the extent is the piece (the top board is its top)`, near(S?.extent.y1, 87), S?.extent);
  const r = 0.75;
  const spots = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => ({ x: f.x + sx * (f.width / 2 - r), z: f.z + sz * (f.depth / 2 - r) }));
  smallGrids(p, 'shoerack', await contact(page, fid), spots);
  const box = await pose(page, 'sh-file');
  check(`${p} shoerack: the ファイルボックス turned 90° stands on the top at 87`, near(box?.y, 87, 0.01) && near(box?.rotation, 90, 0.01), box);
  const top = cellBy(fid, '1段目');
  const sel = await tapCell(page, ctx, fid, top.id);
  check(`${p} shoerack: 1段目 (under the top) is selected`, sel?.cellId === top.id, sel);
  await act(page, 's.actions.back();');
  await settle(page);
}

// センターテーブル (style table): four legs, a drawer that opens forwards, the open space below it no compartment.
async function table(page, ctx) {
  const fid = 'sh-table';
  const p = ctx.pass;
  const f = FURNITURE[fid];
  const T = model.tableLayout(f);
  await show(page, fid);
  await shoot(page, ctx, 'centertable');
  const spots = T.legs.map((l) => ({ x: f.x + (l.x0 + l.x1) / 2, z: f.z + (l.z0 + l.z1) / 2 }));
  check(`${p} table: the legs' centres ±48, ±20.5`, spots.every((s) => near(Math.abs(s.x - f.x), 48) && near(Math.abs(s.z - f.z), 20.5)), spots);
  smallGrids(p, 'table', await contact(page, fid), spots);
  const box = await pose(page, 'sh-tbox');
  check(`${p} table: a ファイルボックス put on the top stands at 38`, near(box?.y, 38, 0.01), box);
  const drawer = cellBy(fid, '引き出し');
  const space = cellsOf(fid).find((c) => c.kind === 'void');
  check(`${p} table: the open space below has no compartment`, (await screenPoint(page, fid, space.id)) === null);
  const closed = await moverBox(page, fid, drawer.id);
  const sel = await tapCell(page, ctx, fid, drawer.id);
  const open = await moverBox(page, fid, drawer.id);
  const i = await info(page);
  check(`${p} table: 引き出し opens`, sel?.cellId === drawer.id && i.openCellId === drawer.id, { sel, openCellId: i.openCellId });
  check(`${p} table: the drawer moves forwards (z only)`, !!open && !!closed && open.z1 > closed.z1 + 15 && near(open.x0, closed.x0, 0.3)
    && near(open.x1, closed.x1, 0.3) && near(open.y0, closed.y0, 0.3), { closed, open });
  check(`${p} table: the drawer is the only volume (nothing in the space below)`, same(i.volumes, [`${fid}/${drawer.id}`]), i.volumes);
  // (debugMoverBox holds the drawer's hit plane, which reaches over the top board's edge: up to 38)
  check(`${p} table: the closed drawer lies in the apron, under the top (y 23.8–38)`, !!closed && closed.y0 >= T.apron.y0 - 0.3
    && closed.y1 <= T.top.y1 + 0.3, closed);
  if (!ctx.mobile) await shoot(page, ctx, 'centertable-open');
  await act(page, 's.actions.back();');
  await settle(page);
}

// ランドセルラック (hooks: 2): two bag hooks on the right side, 4.3 cm out of it (in the extent, not in the footprint).
async function randoseru(page, ctx) {
  const fid = 'sh-rando';
  const p = ctx.pass;
  await show(page, fid);
  await shoot(page, ctx, 'randoseru');
  const S = await shapes(page, fid);
  check(`${p} randoseru: two hooks`, S?.hooks === 2, S?.hooks);
  check(`${p} randoseru: the extent reaches the hooks (x1 27.3), the left side and the rest as the piece`, near(S?.extent.x1, 27.3)
    && near(S?.extent.x0, -23) && near(S?.extent.y1, 76.3), S?.extent);
  check(`${p} randoseru: no counter, no rack`, S?.counter === null && S?.rack === null, S);
  // the footprint stays the piece's own (design §4.9): the contact shadow is the box's
  const grids = await contact(page, fid);
  check(`${p} randoseru: one contact grid, the footprint's`, grids?.length === 1, grids);
}

// A 吊り戸棚 added over a システムキッチン, both through the app: the cabinet hangs at 150 at the back wall's middle, over
// the kitchen, and neither is marked as overlapping the other; the cabinet's bottom is above the faucet's top.
async function overkitchen(page, ctx) {
  const p = ctx.pass;
  const room = 'sh-over';
  await act(page, 's.actions.switchRoom(p[0]);', room);
  await settle(page);
  const kid = await act(page, 'return s.actions.addFurniture("systemkitchen");');
  await settle(page);
  await act(page, 'return s.actions.moveFurniture(p[0], { x: 0, z: p[1] });', kid, -ROOMS[room].depth / 2 + 65 / 2);
  await settle(page);
  const wid = await act(page, 'return s.actions.addFurniture("wallcabinet");');
  await settle(page);
  const k = await record(page, kid);
  const w = await record(page, wid);
  check(`${p} overkitchen: the kitchen stands at the back wall`, near(k?.z, -167.5, 0.01) && near(k?.x, 0, 0.01), k && { x: k.x, z: k.z });
  check(`${p} overkitchen: the 吊り戸棚 hangs at 150 at the back wall's middle`, w?.y === 150 && near(w?.x, 0, 0.01) && near(w?.z, -181.25, 0.01),
    w && { x: w.x, z: w.z, y: w.y });
  check(`${p} overkitchen: over the kitchen (the footprints overlap)`, model.overlaps(w, k));
  const wp = await pose(page, wid);
  const S = await shapes(page, kid);
  check(`${p} overkitchen: the cabinet's bottom (150) is above the faucet's top (110.2)`, near(wp?.y, 150, 0.01)
    && near(S?.counter?.faucet?.y1, 110.2) && wp.y > S.counter.faucet.y1, { pose: wp, faucet: S?.counter?.faucet });
  await shoot(page, ctx, 'overkitchen');
  await act(page, 's.actions.setMode("edit");');
  await settle(page);
  for (const [id, name] of [[kid, 'システムキッチン'], [wid, '吊り戸棚']]) {
    await act(page, 's.actions.selectFurniture(p[0]);', id);
    await settle(page);
    const i = await info(page);
    check(`${p} overkitchen: the ${name} is not marked as overlapping`, i.mode === 'edit' && i.selectedFurnitureId === id && i.selectedOverlap === false,
      { mode: i.mode, selected: i.selectedFurnitureId, overlap: i.selectedOverlap });
    if (id === wid) await shoot(page, ctx, 'overkitchen-edit');
  }
  await act(page, 's.actions.setMode("view");');
  await settle(page);
  // (the pieces stay: the dark pass draws them again)
}

// renderThumbnail of the new shapes (light and dark): PNG data URLs with more than 5 % of the pixels drawn (the
// background is transparent).
const THUMBS = ['systemkitchen', 'vanity', 'laundryrack', 'shoerack', 'centertable', 'randoseru'];
async function thumbnails(page, ctx, app) {
  const p = ctx.pass;
  const list = THUMBS.flatMap((key) => [[key, 'light'], [key, 'dark']]);
  const out = await page.evaluate(async (todo) => {
    const s = window.__shimai;
    const res = [];
    for (const [key, theme] of todo) {
      const f = { ...s.model.createFurniture(key), id: `thumb-${key}` };
      const url = await s.scene.renderThumbnail(f, { size: 160, theme });
      let drawn = null;
      if (typeof url === 'string') {
        const img = new Image();
        img.src = url;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const a = g.getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 3; i < a.length; i += 4) if (a[i] > 0) n += 1;
        drawn = n / (c.width * c.height);
      }
      res.push({ key, theme, url, drawn });
    }
    return res;
  }, list);
  for (const r of out) {
    const ok = typeof r.url === 'string' && r.url.startsWith('data:image/png;base64,');
    check(`${p} thumbnail of ${r.key} (${r.theme}) is a PNG`, ok, typeof r.url);
    check(`${p} thumbnail of ${r.key} (${r.theme}): more than 5 % of the pixels drawn`, r.drawn > 0.05, r.drawn);
    if (ok) await writeFile(path.join(OUT, `${p}-thumb-${r.key}-${r.theme}.png`), Buffer.from(r.url.split(',')[1], 'base64'));
  }
  check(`${p} thumbnails: no console errors`, app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
}

// Pictures to look at (the dark pass): each shape as seeded, shut and with its first drawer or door open.
const PICTURES = {
  'sh-kit': 'systemkitchen', 'sh-van': 'vanity', 'sh-vanoff': 'vanity-off', 'sh-laundry': 'laundryrack', 'sh-shoe': 'shoerack',
  'sh-table': 'centertable', 'sh-rando': 'randoseru',
};
async function pictures(page, ctx) {
  for (const [fid, name] of Object.entries(PICTURES)) {
    await show(page, fid);
    await shoot(page, ctx, name);
    const first = cellsOf(fid).find((c) => c.kind === 'drawer' || c.kind === 'door');
    if (!first) continue;
    await act(page, 's.actions.selectCell(p[0], p[1]);', fid, first.id);
    await settle(page);
    await shoot(page, ctx, `${name}-open`);
    await act(page, 's.actions.back();');
    await settle(page);
  }
}

const SECTIONS = {
  kitchen, kitchengrill, kitchendrawer, vanity, mirrordoors, fixedmirror, vanityoff, vanitysize, laundryrack, shoerack, table, randoseru,
  overkitchen, thumbnails, pictures,
};
const PASSES = [
  { pass: 'desktop', mobile: false, theme: 'light', motion: 'reduce',
    sections: ['kitchen', 'kitchengrill', 'kitchendrawer', 'vanity', 'mirrordoors', 'fixedmirror', 'vanityoff', 'vanitysize', 'laundryrack',
      'shoerack', 'table', 'randoseru', 'overkitchen', 'thumbnails'] },
  { pass: 'phone', mobile: true, theme: 'light', motion: 'reduce', sections: ['kitchen', 'kitchengrill', 'vanity', 'mirrordoors', 'table'] },
  { pass: 'desktop-dark', mobile: false, theme: 'dark', motion: 'reduce', sections: ['pictures', 'mirrordoors', 'fixedmirror'] },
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
