// The 床板下のふた beds and the tatami of 収納のしかたがちがう家具 in the scene (design 2026-11-12 §3.1, §5.2), with reduced
// motion (end states at once) except the pass that says otherwise:
//  - 床板下収納ベッド, フタ式収納ベッド, チェストベッド（長物収納）, 畳ベッド, each alone in a room with its back against the back
//    wall, and a 床板下収納ベッド turned, against the right wall: built as model.lidBedLayout says (debugBed: the levels,
//    the ふた with a compartment, the drawers' depth), the deck inside its rim with a gap in front that its lowest edge
//    needs to swing past the rim, a headboard 26 cm over the mattress (none on the フタ式, the 宮棚 instead where there
//    is one); closed and opened pictures;
//  - a real tap on every storage cell selects and opens it. A ふた lifts the one deck with the mattress and bedding
//    (the mats on the 畳ベッド) to 50°: inside the room, nothing behind the bed's back line, past its ends or into the
//    headboard / 宮棚; the compartment behind the drawers and the lifted deck are in the uncovered area; a second tap on
//    its band, a tap on the rim above it and a tap into the compartment keep it; a tap on another ふた moves the
//    selection and leaves the deck as it is; a tap on the lifted deck closes it. A drawer travels 0.6 of its own depth
//    (drawerDepth, not the bed's), ends in front of the partition, and closes on a second tap on its front. back()
//    closes everything; nothing is drawn under the floor;
//  - a drawer opened while the deck is up, and the deck while a drawer is out: the one closes as the other opens; with
//    motion (desktop-anim) both are seen moving at once, the drawer always below the deck;
//  - zoomed in toward the 床板下収納ベッド's front with the wheel, a ふた opened keeps the lifted deck and its compartment
//    in the uncovered area;
//  - 畳ユニット: one mat in a wooden rim, its cloth edges along the long sides, its top the piece's top (a ファイルボックス
//    stands on it at 40 cm); its two drawers open and close; 畳ベッド: two mats end to end that lift with the deck;
//  - beds edited by the owner still draw and answer taps: no ふた at all, one, three, a drawer beside a ふた in the top
//    row, only 「なし」 below, drawers in 1, 3 and 4 columns, without the 宮棚 (a headboard), a 宮棚 on the フタ式 and on the
//    畳ベッド, a ふた below the top row (closed: it selects, nothing moves), a bed too shallow for compartments (every ふた
//    closed), a small and a large one; and every size the limits allow (5 and 600 cm) draws as a thumbnail;
//  - thumbnails of the five pieces in light and dark, the tatami's green-beige and its dark edges in them; pictures
//    of the five in the dark theme.
//   node test/scene/lidbeds88.mjs                    every pass (desktop, phone, desktop-dark, desktop-anim)
//   node test/scene/lidbeds88.mjs pass=desktop       one pass (desktop | phone | desktop-dark | desktop-anim)
//   node test/scene/lidbeds88.mjs only=beds,unit     these sections only (beds, both, zoom, unit, variants, sizes,
//                                                    thumbnails, pictures), in the passes that run them
//   node test/scene/lidbeds88.mjs scene=<file>       serve another js/scene.js (to check that this test sees what is missing)
// Screenshots: test/out/lidbeds88/<pass>-<name>.png. Exit code 1 on any failure.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as model from '../../js/model.js';
import { launchScene, waitIdle, cover, tapAt, INSETS } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'out', 'lidbeds88');
const T = 1793368800000;
const DEG = Math.PI / 180;
const HEIGHT = 240;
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
const BEDS = { 'lb-floor': 'floorbed', 'lb-lid': 'lidbed', 'lb-long': 'longchestbed', 'lb-tatami': 'tatamibed' };
const cell = (id, kind) => ({ id, kind, w: 1 });
// preset `key` with its main rows replaced: one list of kinds per row (heights as the preset's rows have them)
function edited(name, key, rows, extra = {}) {
  const f = model.createFurniture(key);
  const was = f.layout.rows;
  const layout = {
    ...f.layout,
    rows: rows.map((kinds, i) => ({ h: was[Math.min(i, was.length - 1)].h, cells: kinds.map((k, j) => cell(`${name}-r${i}c${j}`, k)) })),
  };
  return { ...f, ...extra, layout };
}
// the 宮棚 put on or taken off as the editor does (model.applyBedPart)
function miya(key, on) {
  const f = model.createFurniture(key);
  const res = model.applyBedPart(f, { part: 'miya', on });
  if (!res.patch) throw new Error(`${key}: 宮棚 ${on}: ${res.errors?.[0]}`);
  return { ...f, ...res.patch };
}
const VARIANTS = {
  'lv-nolid': edited('nolid', 'floorbed', [['void', 'void'], ['drawer', 'drawer']]),         // no ふた at all
  'lv-one': edited('one', 'floorbed', [['lid'], ['drawer']]),                                // one ふた, one column
  'lv-three': edited('three', 'lidbed', [['lid', 'lid', 'lid']]),                            // three, no drawer
  'lv-mix': edited('mix', 'floorbed', [['lid', 'drawer'], ['drawer', 'void']]),              // a drawer beside the ふた
  'lv-void': edited('void', 'floorbed', [['lid', 'lid'], ['void', 'void']]),                 // only 「なし」 below
  'lv-cols': edited('cols', 'tatamibed', [['lid', 'lid', 'lid'], ['drawer', 'drawer', 'drawer', 'drawer'], ['drawer', 'drawer', 'drawer']]),
  'lv-nomiya': miya('floorbed', false),
  'lv-miya': miya('lidbed', true),
  'lv-tmiya': miya('tatamibed', true),
  'lv-closed': edited('closed', 'floorbed', [['lid', 'lid'], ['lid', 'drawer']]),            // a ふた below the top row
  'lv-shallow': { ...model.createFurniture('floorbed'), depth: 36 },                         // no room behind the drawers
  'lv-small': { ...model.createFurniture('longchestbed'), width: 150, depth: 60, height: 70 },
  'lv-large': { ...model.createFurniture('floorbed'), width: 300, depth: 200, height: 130 },
};
// what the model says of each variant: [ふた with a compartment, ふた without, drawerDepth]
const EXPECT = {
  'lv-nolid': [0, 0, 48], 'lv-one': [1, 0, 48], 'lv-three': [3, 0, null], 'lv-mix': [1, 0, 48], 'lv-void': [2, 0, null], 'lv-cols': [3, 0, 48.5],
  'lv-nomiya': [2, 0, 48], 'lv-miya': [2, 0, null], 'lv-tmiya': [2, 0, 48.5], 'lv-closed': [2, 1, 48], 'lv-shallow': [0, 2, 35],
  'lv-small': [1, 0, 29.5], 'lv-large': [2, 0, 99.5],
};

// one piece per room, its back against the back wall; 'lb-turn' is turned, its back against the right wall
const ROOMS = {};
const FURNITURE = {};
let order = 0;
function place(id, f, { turned = false, height = HEIGHT } = {}) {
  const roomId = `r-${id}`;
  const room = turned
    ? { width: 260, depth: Math.max(320, Math.ceil((f.width + 110) / 10) * 10), height }
    : { width: Math.max(320, Math.ceil((f.width + 110) / 10) * 10), depth: Math.max(240, Math.ceil((f.depth + 150) / 10) * 10), height };
  ROOMS[roomId] = room;
  const at = turned ? { x: room.width / 2 - f.depth / 2, z: 0, rotation: 270 } : { x: 0, z: -room.depth / 2 + f.depth / 2, rotation: 0 };
  FURNITURE[id] = { ...f, name: id, roomId, ...at, createdAt: T + order, updatedAt: T + order };
  order += 1;
}
for (const [id, key] of Object.entries(BEDS)) place(id, model.createFurniture(key));
place('lb-turn', model.createFurniture('floorbed'), { turned: true });
place('lb-unit', model.createFurniture('tatamiunit'));
// (a deck 190 cm deep lifts to 246 cm: the large bed stands under a higher ceiling)
for (const [id, f] of Object.entries(VARIANTS)) place(id, f, { height: id === 'lv-large' ? 300 : HEIGHT });
// a ファイルボックス on the 畳ユニット's mat
FURNITURE['lb-ubox'] = {
  ...model.createFurniture('filebox'), name: 'lb-ubox', roomId: 'r-lb-unit', x: FURNITURE['lb-unit'].x, z: FURNITURE['lb-unit'].z,
  rotation: 0, restsOn: 'lb-unit', createdAt: T + 90, updatedAt: T + 90,
};

function seed() {
  const rooms = {};
  Object.entries(ROOMS).forEach(([id, r], i) => {
    rooms[id] = { name: id, width: r.width, depth: r.depth, height: r.height, floor: 'oak', wall: '#e6e3dc', order: i, createdAt: T, updatedAt: T };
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
const selection = (page) => act(page, 'return s.getState().selection;');
const openCell = (page) => act(page, 'return s.scene.debugInfo().openCellId;');
const moverBox = (page, fid, cid) => act(page, 'return s.scene.debugMoverBox(p[0], p[1]);', fid, cid);
const screenPoint = (page, fid, cid) => act(page, 'return s.scene.debugScreenPoint(p[0], p[1]);', fid, cid);
const project = (page, pt) => act(page, 'return s.scene.debugProject(p[0]);', pt);
const bedInfo = (page, fid) => act(page, 'return s.scene.debugBed(p[0]);', fid);
const screenRect = (page, fid) => act(page, 'return s.scene.debugScreenRect(p[0]);', fid);
const same = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
const near = (a, b, tol = 0.01) => typeof a === 'number' && Number.isFinite(a) && Math.abs(a - b) <= tol;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const cm2 = (v) => (typeof v === 'number' ? v.toFixed(2) : String(v));
const shoot = (page, ctx, name) => page.screenshot({ path: path.join(OUT, `${ctx.pass}-${name}.png`) });
// a point of piece f's frame (cm) in room cm
const roomPoint = (f, lx, y, lz) => ({ ...model.localToRoom(f, lx, lz), y });
const roomOf = (fid) => ROOMS[FURNITURE[fid].roomId];
const mainPart = (f) => model.furnitureParts(f).find((q) => q.role === 'main');

async function show(page, fid) {
  await act(page, 's.actions.switchRoom(p[0]);', FURNITURE[fid].roomId);
  await settle(page);
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);
}

// the piece selected again, nothing open
async function reselect(page, fid) {
  await act(page, 's.actions.selectFurniture(p[0]);', fid);
  await settle(page);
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

// A room-cm box (an axis-aligned debugMoverBox) in the frame of piece f, which is turned by a multiple of 90°.
function localBox(f, b) {
  const xs = [];
  const zs = [];
  for (const x of [b.x0, b.x1]) {
    for (const z of [b.z0, b.z1]) {
      const l = model.toLocal(f, x, z);
      xs.push(l.lx);
      zs.push(l.lz);
    }
  }
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), y0: b.y0, y1: b.y1 };
}

// The angle (°) the deck is lifted by, from its lowest point: the back-bottom edge of the deck board, `top − u` below
// the hinge line when shut, comes up to top − (top − u)·cos a (debugBed's levels B, the lifted deck's box lo).
const deckAngle = (B, lo) => Math.acos(clamp((B.top - lo.y0) / (B.top - B.u), -1, 1)) / DEG;

// How far (cm) the deck's lowest front edge comes forward of the rim's inner face while it is still below the rim's
// top, lifting from 0 to 50° about its hinge line (debugBed's numbers): 0 or less means it never touches the rim.
function rimOverlap(B) {
  const L = B.deck.z1 - B.deck.z0;
  const t = B.top - B.u;
  let worst = -Infinity;
  for (let a = 0; a <= 50.001; a += 0.05) {
    const r = a * DEG;
    const y = B.top - t * Math.cos(r) + L * Math.sin(r);
    if (y >= B.rim.top) continue;
    worst = Math.max(worst, B.hinge.z + L * Math.cos(r) + t * Math.sin(r) - B.rim.z1);
  }
  return worst;
}

// a drawer `depth` deep travels this far (js/scene.js buildDrawer)
const travelOf = (depth) => Math.min(depth * 0.6, Math.max(2, depth - clamp(depth * 0.05, 1.2, 1.9) - 1.2));

// ------------------------------------------------------------------------------------------- the checks
// What debugBed says of a bed against the model, and where its deck lies. Returns { f, B, L, lids, drawers }.
async function built(page, p, name, fid) {
  const f = FURNITURE[fid];
  const L = model.lidBedLayout(f);
  const info = await bedInfo(page, fid);
  const B = info?.lidBed;
  check(`${p} ${name}: built as a 床板下のふた bed`, !!B, info);
  if (!B) return null;
  const main = mainPart(f);
  check(`${p} ${name}: the mattress top ${L.top} and the base's top ${cm2(L.u)} as the model has them`, near(B.top, L.top) && near(B.u, L.u), { top: B.top, u: B.u });
  check(`${p} ${name}: ${L.lids.length} ふた with a compartment, ${L.closed.length} without, drawers ${L.drawerDepth} deep`,
    same(B.lids, L.lids.map((q) => q.id)) && same(B.closed, L.closed) && B.drawerDepth === L.drawerDepth, { lids: B.lids, closed: B.closed, dd: B.drawerDepth });
  const d = B.deck;
  check(`${p} ${name}: the deck lies inside its rim, hinged at its top-back edge`,
    d.x0 > B.rim.x0 && d.x1 < B.rim.x1 && d.z0 > B.rim.z0 && d.z1 < B.rim.z1 && near(B.hinge.z, d.z0) && near(B.hinge.y, B.top), { deck: d, rim: B.rim, hinge: B.hinge });
  const over = rimOverlap(B);
  check(`${p} ${name}: lifting, the deck's lowest edge stays ${cm2(-over)} cm off the rim (gap ${cm2(B.gap)})`, over <= 0 && B.gap >= B.swing, { over, gap: B.gap, swing: B.swing });
  const preset = model.PRESETS[f.type];
  const headless = model.isPartsBed(f) || preset.headboard === false;
  check(`${p} ${name}: ${headless ? 'no headboard: the head end is as low as the rim' : 'a headboard 26 cm over the mattress'}`,
    near(B.head, headless ? B.rim.top : B.top + 26), { head: B.head, rim: B.rim.top, top: B.top });
  check(`${p} ${name}: the rim's top ${cm2(B.rim.top)} is below the ${preset.look === 'tatami' ? 'mats' : 'mattress'}' top and not below the base`,
    B.rim.top < B.top && B.rim.top >= B.u, { rim: B.rim.top, top: B.top, u: B.u });
  check(`${p} ${name}: the 畳 only on look tatami`, preset.look === 'tatami' ? info.tatami?.length > 0 : info.tatami == null, info.tatami);
  check(`${p} ${name}: nothing drawn under the floor`, info.drawn.y0 >= -0.01, info.drawn);
  const cells = model.computeCells(f).filter((c) => c.part === main.key);
  return { f, B, L, main, lids: cells.filter((c) => c.kind === 'lid'), drawers: cells.filter((c) => c.kind === 'drawer') };
}

// A ふた with a compartment, tapped on its band: the deck lifts, the compartment shows. `closed`: the deck's box shut.
async function openLid(page, ctx, name, fid, S, c, closed) {
  const { pass: p, mobile } = ctx;
  const { f, B, L } = S;
  const room = roomOf(fid);
  const q = L.lids.find((x) => x.id === c.id);
  const r = await tapCell(page, mobile, fid, c.id);
  check(`${p} ${name}: a tap on ${c.label} selects and opens it`, r.sel.furnitureId === fid && r.sel.cellId === c.id && r.open === c.id, r);
  if (r.open !== c.id) return null;
  const open = await moverBox(page, fid, c.id);
  check(`${p} ${name}: ${c.label} lifts the deck`, !!open && !same(open, closed), { open, closed });
  if (!open) return null;
  const inRoom = open.x0 >= -room.width / 2 && open.x1 <= room.width / 2 && open.z0 >= -room.depth / 2 && open.z1 <= room.depth / 2 && open.y1 <= room.height;
  check(`${p} ${name}: the lifted deck stays inside the room`, inRoom, { open, room });
  const lc = localBox(f, closed);
  const lo = localBox(f, open);
  check(`${p} ${name}: nothing of it behind the bed's back line, past the ends it lay between, or into the head end`,
    lo.z0 >= -f.depth / 2 && lo.x0 >= lc.x0 - 0.01 && lo.x1 <= lc.x1 + 0.01 && lo.x1 <= B.rim.x1, { lo, lc, rim: B.rim });
  const angle = deckAngle(B, lo);
  check(`${p} ${name}: the deck opens to 50° (${angle.toFixed(2)}°)`, Math.abs(angle - 50) <= 0.3, { angle, lc, lo });
  check(`${p} ${name}: its front edge lifted, its back edge not under the base's top`,
    lo.y1 - lc.y1 > 0.55 * (lc.z1 - lc.z0) * Math.sin(50 * DEG) && lo.y0 >= B.u - 0.01, { lo, lc, u: B.u });
  const drawn = (await bedInfo(page, fid)).drawn;
  check(`${p} ${name}: nothing under the floor with the deck up`, drawn.y0 >= -0.01, drawn);
  // framing: the compartment (its floor too) and the lifted deck in the uncovered area
  const { visible: v } = await screenRect(page, fid);
  const inside = (pt) => !!pt && pt.x >= v.left - 2 && pt.x <= v.right + 2 && pt.y >= v.top - 2 && pt.y <= v.bottom + 2;
  const corners = [];
  for (const x of [q.x0, q.x1]) for (const y of [q.y0, q.y1]) for (const z of [q.z0, q.z1]) corners.push(await project(page, roomPoint(f, x, y, z)));
  check(`${p} ${name}: ${c.label}'s compartment is in the uncovered area`, corners.every(inside), { corners, v });
  const m = await act(page, 'return s.scene.debugMoverScreenRect(p[0], p[1]);', fid, c.id);
  check(`${p} ${name}: and so is the lifted deck`, !!m && !m.behind && m.mover.top >= v.top - 2 && m.mover.left >= v.left - 2 && m.mover.right <= v.right + 2, m);
  return { open, lo, lc, q };
}

// One of the four beds: everything a tap does on it.
async function bed(page, ctx, fid) {
  const { pass: p, mobile } = ctx;
  const name = FURNITURE[fid].type + (fid === 'lb-turn' ? '-turned' : '');
  await show(page, fid);
  const S = await built(page, p, name, fid);
  if (!S) return;
  const { f, B, L, lids, drawers } = S;
  const tatami = model.PRESETS[f.type].look === 'tatami';
  check(`${p} ${name}: ${lids.length} ふた in the top row, all with a compartment`, lids.length > 0 && lids.every((c) => c.row === 0) && L.lids.length === lids.length, lids.map((c) => c.label));
  const closed = await moverBox(page, fid, lids[0].id);
  check(`${p} ${name}: every ふた has the one deck`, !!closed && (await Promise.all(lids.map((c) => moverBox(page, fid, c.id)))).every((b) => same(b, closed)), closed);
  const lc = localBox(f, closed);
  check(`${p} ${name}: the closed deck lies on the bed, ${tatami ? 'the mats level with the bed\'s top' : 'its bedding over the mattress top'}`,
    lc.x0 >= -f.width / 2 && lc.x1 <= f.width / 2 && lc.z0 >= -f.depth / 2 && lc.z1 <= f.depth / 2
    && (tatami ? near(lc.y1, B.top, 0.02) : lc.y1 > B.top && lc.y1 <= B.top + 10) && near(lc.y0, B.u, 0.02), { lc, top: B.top, u: B.u });
  if (tatami) {
    const mats = (await bedInfo(page, fid)).tatami;
    check(`${p} ${name}: two mats end to end along the bed, on the deck`, mats.length === 2 && near(mats[0].x1 + 0.2, (B.deck.x0 + B.deck.x1) / 2, 0.01)
      && mats.every((q) => q.x0 >= B.deck.x0 - 0.01 && q.x1 <= B.deck.x1 + 0.01 && near(q.z0, B.deck.z0) && near(q.z1, B.deck.z1)), { mats, deck: B.deck });
  }
  await shoot(page, ctx, `${name}-closed`);

  // every ふた: a tap opens it; taps while it is open
  let first = true;
  for (const c of lids) {
    await reselect(page, fid);
    const o = await openLid(page, ctx, name, fid, S, c, closed);
    if (!o) continue;
    if (first) await shoot(page, ctx, `${name}-open`);
    const again = await tapCell(page, mobile, fid, c.id);
    check(`${p} ${name}: a second tap on ${c.label}'s band keeps it`, again.sel.cellId === c.id && again.open === c.id && same(await moverBox(page, fid, c.id), o.open), again);
    // the rim above the band is its tap target too
    const rim = await tapPoint(page, mobile, roomPoint(f, (c.x0 + c.x1) / 2, (B.u + B.rim.top) / 2, f.depth / 2));
    check(`${p} ${name}: a tap on the rim over ${c.label} keeps it`, rim.sel.cellId === c.id && rim.open === c.id, rim);
    const into = await tapPoint(page, mobile, roomPoint(f, (o.q.x0 + o.q.x1) / 2, o.q.y1 - 0.3, (o.q.z0 + o.q.z1) / 2));
    check(`${p} ${name}: a tap into ${c.label}'s compartment keeps it`, into.sel.furnitureId === fid && into.sel.cellId === c.id && into.open === c.id, into);
    const other = lids.find((x) => x.id !== c.id);
    if (first && other) {
      const sib = await tapCell(page, mobile, fid, other.id);
      check(`${p} ${name}: a tap on ${other.label} selects it`, sib.sel.cellId === other.id && sib.open === other.id, sib);
      check(`${p} ${name}: …and the deck stays up as it was`, same(await moverBox(page, fid, other.id), o.open), { open: o.open, now: await moverBox(page, fid, other.id) });
      await shoot(page, ctx, `${name}-open-other`);
    }
    if (first) {
      // the lifted deck's underside, half way up it: a tap there puts the deck down (the bed stays selected)
      const t = B.top - B.u;
      const half = (B.deck.z1 - B.deck.z0) / 2;
      const under = roomPoint(f, (B.deck.x0 + B.deck.x1) / 2, B.top - t * Math.cos(50 * DEG) + half * Math.sin(50 * DEG),
        B.hinge.z + half * Math.cos(50 * DEG) + t * Math.sin(50 * DEG));
      const down = await tapPoint(page, mobile, under);
      check(`${p} ${name}: a tap on the lifted deck puts it down`, down.sel.furnitureId === fid && !down.sel.cellId && down.open === null
        && same(await moverBox(page, fid, c.id), closed), down);
    }
    first = false;
    await act(page, 's.actions.back();');
    await settle(page);
    check(`${p} ${name}: back() closes ${c.label} and the deck`, (await openCell(page)) === null && same(await moverBox(page, fid, c.id), closed), await moverBox(page, fid, c.id));
  }

  // the mattress is no ふた: a tap on it leaves the bed selected with nothing open
  await reselect(page, fid);
  const onTop = await tapPoint(page, mobile, roomPoint(f, B.deck.x0 + (B.deck.x1 - B.deck.x0) * 0.3, B.top, 0));
  check(`${p} ${name}: a tap on the ${tatami ? 'mats' : 'bedding'} opens nothing`, onTop.sel.furnitureId === fid && !onTop.sel.cellId && same(await moverBox(page, fid, lids[0].id), closed), onTop);

  // every drawer: a real drawer, as deep as its space
  const back = f.depth / 2 - L.drawerDepth;       // the partition's front, in the bed's frame
  for (const c of drawers) {
    await reselect(page, fid);
    const shut = await moverBox(page, fid, c.id);
    const r = await tapCell(page, mobile, fid, c.id);
    check(`${p} ${name}: a tap on ${c.label} selects and opens it`, r.sel.furnitureId === fid && r.sel.cellId === c.id && r.open === c.id, r);
    const out = await moverBox(page, fid, c.id);
    const ls = localBox(f, shut);
    const lo = localBox(f, out);
    const want = travelOf(L.drawerDepth);
    check(`${p} ${name}: ${c.label} travels ${cm2(want)} (0.6 of its ${L.drawerDepth} cm, not of the bed's ${cm2(c.depth)})`,
      near(lo.z1 - ls.z1, want, 0.05) && near(lo.z0 - ls.z0, want, 0.05) && near(lo.x0, ls.x0, 0.02) && near(lo.y0, ls.y0, 0.02), { ls, lo, want });
    check(`${p} ${name}: shut, it ends in front of the partition (${cm2(back)}); out, part of it is still in the bed`,
      ls.z0 >= back && ls.z0 <= back + 3 && lo.z0 < f.depth / 2 - 4, { ls, lo, back });
    check(`${p} ${name}: the deck stays down, and the drawer is below it`, same(await moverBox(page, fid, lids[0].id), closed) && lo.y1 <= B.u, { lo, u: B.u });
    if (c === drawers[0]) await shoot(page, ctx, `${name}-drawer`);
    const again = await tapCell(page, mobile, fid, c.id);
    check(`${p} ${name}: a second tap on ${c.label}'s front closes it`, again.sel.furnitureId === fid && !again.sel.cellId && same(await moverBox(page, fid, c.id), shut), again);
  }

  // the 宮棚's shelf opens like any shelf
  for (const c of model.storageCells(f).filter((x) => x.part !== S.main.key)) {
    await reselect(page, fid);
    const r = await tapCell(page, mobile, fid, c.id);
    check(`${p} ${name}: a tap on ${c.label} selects and opens it`, r.sel.cellId === c.id && r.open === c.id, r);
    const again = await tapCell(page, mobile, fid, c.id);
    check(`${p} ${name}: a second tap keeps ${c.label}`, again.sel.cellId === c.id, again);
  }
  await reselect(page, fid);
}

// A drawer opened while the deck is up and the deck while a drawer is out. With reduced motion the one is shut when
// the other is open; with motion both move at once for a moment, and the drawer is below the deck in every frame.
async function both(page, ctx, fid) {
  const { pass: p, mobile, anim } = ctx;
  const name = FURNITURE[fid].type;
  await show(page, fid);
  const f = FURNITURE[fid];
  const main = mainPart(f);
  const cells = model.computeCells(f).filter((c) => c.part === main.key);
  const lid = cells.find((c) => c.kind === 'lid');
  const drawer = cells.find((c) => c.kind === 'drawer');
  const deck0 = await moverBox(page, fid, lid.id);
  const drawer0 = await moverBox(page, fid, drawer.id);
  // frames from the tap on, until the scene is idle again: the deck's and the drawer's boxes
  const frames = async (pt) => {
    await page.evaluate(([id, a, b]) => {
      const s = window.__shimai;
      const rec = (window.__frames = []);
      const t0 = performance.now();
      const step = () => {
        rec.push({ t: Math.round(performance.now() - t0), deck: s.scene.debugMoverBox(id, a), drawer: s.scene.debugMoverBox(id, b) });
        if (performance.now() - t0 < 4000 && window.__frames === rec) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }, [fid, lid.id, drawer.id]);
    await tapAt(page, mobile, pt);
    await settle(page);
    return page.evaluate(() => {
      const rec = window.__frames;
      window.__frames = null;
      return rec;
    });
  };
  const moving = (rec) => rec.filter((r) => r.deck.y1 > deck0.y1 + 1 && Math.abs(r.drawer.z1 - drawer0.z1) + Math.abs(r.drawer.x1 - drawer0.x1) > 1);
  const below = (rec) => rec.every((r) => r.drawer.y1 <= r.deck.y0 + 0.01);

  const up = await tapCell(page, mobile, fid, lid.id);
  const deck1 = await moverBox(page, fid, lid.id);
  check(`${p} ${name}: ${lid.label} lifts the deck`, up.open === lid.id && !same(deck1, deck0), up);
  let rec = await frames(await screenPoint(page, fid, drawer.id));
  let sel = await selection(page);
  check(`${p} ${name}: with the deck up, a tap on ${drawer.label} selects and opens it`, sel.cellId === drawer.id && (await openCell(page)) === drawer.id
    && !same(await moverBox(page, fid, drawer.id), drawer0), sel);
  check(`${p} ${name}: …and the deck is down again`, same(await moverBox(page, fid, lid.id), deck0), await moverBox(page, fid, lid.id));
  check(`${p} ${name}: the drawer is below the deck in every frame (${rec.length})`, rec.length > 0 && below(rec), rec.find((r) => r.drawer.y1 > r.deck.y0 + 0.01));
  if (anim) check(`${p} ${name}: deck coming down and drawer going out were both moving (${moving(rec).length} frames)`, moving(rec).length > 0, rec.map((r) => r.t));
  await shoot(page, ctx, `${name}-deck-to-drawer`);

  const drawer1 = await moverBox(page, fid, drawer.id);
  rec = await frames(await screenPoint(page, fid, lid.id));
  sel = await selection(page);
  check(`${p} ${name}: with the drawer out, a tap on ${lid.label} selects it and lifts the deck`, sel.cellId === lid.id && (await openCell(page)) === lid.id
    && same(await moverBox(page, fid, lid.id), deck1), { sel, deck: await moverBox(page, fid, lid.id), deck1 });
  check(`${p} ${name}: …and the drawer is back in`, same(await moverBox(page, fid, drawer.id), drawer0), { now: await moverBox(page, fid, drawer.id), drawer0, drawer1 });
  check(`${p} ${name}: the drawer is below the deck in every frame (${rec.length})`, rec.length > 0 && below(rec), rec.find((r) => r.drawer.y1 > r.deck.y0 + 0.01));
  if (anim) check(`${p} ${name}: drawer going in and deck going up were both moving (${moving(rec).length} frames)`, moving(rec).length > 0, rec.map((r) => r.t));
  await shoot(page, ctx, `${name}-drawer-to-deck`);
  if (anim) {
    const a = (await act(page, 'return s.scene.debugInfo();')).renderCount;
    await page.waitForTimeout(600);
    check(`${p} ${name}: nothing renders while idle afterwards`, (await act(page, 'return s.scene.debugInfo();')).renderCount === a);
  }
  await act(page, 's.actions.back();');
  await settle(page);
  check(`${p} ${name}: back() puts both away`, same(await moverBox(page, fid, lid.id), deck0) && same(await moverBox(page, fid, drawer.id), drawer0));
}

// The viewer zooms in toward the bed's front (the wheel: the camera is theirs from then on), then opens a ふた: the
// camera stays only while the lifted deck and the compartment stay in the uncovered area, else it frames the bed again
// (test/scene/beds46.mjs does the same for the 跳ね上げ bed). On a desktop in a wide window.
async function zoom(page, ctx) {
  const { pass: p } = ctx;
  const fid = 'lb-floor';
  const f = FURNITURE[fid];
  const L = model.lidBedLayout(f);
  const q = L.lids[0];
  await page.setViewportSize({ width: 1920, height: 1080 });
  await show(page, fid);
  const cut = [];
  for (const steps of [4, 7, 10]) {
    await act(page, 's.actions.selectFurniture(null);');
    await settle(page);
    await reselect(page, fid);
    const at = await project(page, roomPoint(f, 0, 0, f.depth / 2));
    await page.mouse.move(at.x, at.y);
    for (let i = 0; i < steps; i++) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(30);
    }
    await settle(page);
    const zoomed = (await act(page, 'return s.scene.debugInfo();')).camera;
    await act(page, 's.actions.selectCell(p[0], p[1]);', fid, q.id);
    await settle(page);
    const r = await act(page, 'return s.scene.debugMoverScreenRect(p[0], p[1]);', fid, q.id);
    const v = r?.visible;
    const pts = [];
    for (const x of [q.x0, q.x1]) for (const y of [q.y0, q.y1]) for (const z of [q.z0, q.z1]) pts.push(await project(page, roomPoint(f, x, y, z)));
    const inside = (pt) => !!pt && pt.x >= v.left - 1 && pt.x <= v.right + 1 && pt.y >= v.top - 1 && pt.y <= v.bottom + 1;
    if (!r || r.behind || r.mover.top < v.top - 1 || !pts.every(inside)) {
      cut.push({ steps, kept: same(zoomed, (await act(page, 'return s.scene.debugInfo();')).camera), top: r?.mover.top, v, pts });
    }
    if (steps === 7) await shoot(page, ctx, 'floorbed-zoomed-open');
    await act(page, 's.actions.back();');
    await settle(page);
  }
  check(`${p} floorbed: zoomed in toward its front (4–10 steps), a ふた opened keeps the lifted deck and its compartment in view`, cut.length === 0, cut);
  await page.setViewportSize({ width: 1440, height: 900 });
  await settle(page);
}

// 畳ユニット: a box whose top is a mat.
async function unit(page, ctx) {
  const { pass: p, mobile } = ctx;
  const fid = 'lb-unit';
  const f = FURNITURE[fid];
  await show(page, fid);
  const info = await bedInfo(page, fid);
  const mats = info?.tatami ?? [];
  check(`${p} tatamiunit: no 床板下のふた bed; one mat`, !!info && info.lidBed === null && mats.length === 1, info);
  const m = mats[0];
  if (m) {
    check(`${p} tatamiunit: the mat lies along the depth (${cm2(m.z1 - m.z0)} × ${cm2(m.x1 - m.x0)}), inside a rim all round`,
      m.z1 - m.z0 > m.x1 - m.x0 && m.x0 > -f.width / 2 && m.x1 < f.width / 2 && m.z0 > -f.depth / 2 && m.z1 < f.depth / 2
      && near(m.x0 + m.x1, 0) && near(m.z0 + m.z1, 0), { m });
  }
  check(`${p} tatamiunit: drawn from the floor to its height, the mat's top (${f.height})`, near(info.drawn.y0, 0, 0.1) && near(info.drawn.y1, f.height, 0.01), info.drawn);
  const box = await act(page, 'return s.scene.debugPiecePose(p[0]);', 'lb-ubox');
  check(`${p} tatamiunit: a ファイルボックス stands on the mat at ${f.height} cm`, near(box?.y, f.height), box);
  await shoot(page, ctx, 'tatamiunit-closed');
  const drawers = model.storageCells(f);
  check(`${p} tatamiunit: two drawers`, drawers.length === 2 && drawers.every((c) => c.kind === 'drawer'), drawers.map((c) => c.kind));
  for (const c of drawers) {
    await reselect(page, fid);
    const shut = await moverBox(page, fid, c.id);
    const r = await tapCell(page, mobile, fid, c.id);
    const out = await moverBox(page, fid, c.id);
    check(`${p} tatamiunit: a tap on ${c.label} selects and opens it`, r.sel.cellId === c.id && r.open === c.id, r);
    check(`${p} tatamiunit: ${c.label} travels ${cm2(travelOf(c.depth))} (its ${cm2(c.depth)} cm)`, near(out.z1 - shut.z1, travelOf(c.depth), 0.05), { shut, out });
    if (c === drawers[0]) await shoot(page, ctx, 'tatamiunit-open');
    const again = await tapCell(page, mobile, fid, c.id);
    check(`${p} tatamiunit: a second tap on ${c.label}'s front closes it`, !again.sel.cellId && same(await moverBox(page, fid, c.id), shut), again);
  }
  await reselect(page, fid);
}

// Beds edited by the owner: each draws, and every storage cell answers a tap.
async function variants(page, ctx) {
  const { pass: p, mobile } = ctx;
  for (const fid of Object.keys(VARIANTS)) {
    const name = fid.slice(3);
    await show(page, fid);
    const S = await built(page, p, name, fid);
    if (!S) continue;
    const { f, B, L } = S;
    const [open, shut, dd] = EXPECT[fid];
    check(`${p} ${name}: ${open} ふた with a compartment, ${shut} without, drawers ${dd}`, L.lids.length === open && L.closed.length === shut && L.drawerDepth === dd,
      { lids: L.lids.length, closed: L.closed.length, dd: L.drawerDepth });
    await shoot(page, ctx, `v-${name}`);
    const still = (await bedInfo(page, fid)).drawn;
    let deck = null;                                   // the deck's box, shut
    let shot = false;
    for (const c of model.storageCells(f)) {
      await reselect(page, fid);
      const what = `${c.label} (${c.kind})`;
      if (c.part !== S.main.key || (c.kind !== 'lid' && c.kind !== 'drawer')) {
        const r = await tapCell(page, mobile, fid, c.id);
        check(`${p} ${name}: a tap on ${what} selects and opens it`, r.sel.cellId === c.id && r.open === c.id, r);
        continue;
      }
      if (c.kind === 'drawer') {
        const a = await moverBox(page, fid, c.id);
        const r = await tapCell(page, mobile, fid, c.id);
        const b = await moverBox(page, fid, c.id);
        check(`${p} ${name}: a tap on ${what} selects and opens it`, r.sel.cellId === c.id && r.open === c.id, r);
        check(`${p} ${name}: ${what} travels ${cm2(travelOf(dd))}`, near(b.z1 - a.z1, travelOf(dd), 0.05), { a, b });
        const again = await tapCell(page, mobile, fid, c.id);
        check(`${p} ${name}: a second tap on ${what} closes it`, !again.sel.cellId && same(await moverBox(page, fid, c.id), a), again);
        continue;
      }
      if (L.closed.includes(c.id)) {
        // a closed board: it selects, and keeps on a second tap; nothing moves
        const r = await tapCell(page, mobile, fid, c.id);
        check(`${p} ${name}: a tap on the closed ${what} selects it`, r.sel.furnitureId === fid && r.sel.cellId === c.id && r.open === c.id, r);
        check(`${p} ${name}: …and nothing moves`, (await moverBox(page, fid, c.id)) === null && same((await bedInfo(page, fid)).drawn, still), await bedInfo(page, fid));
        const again = await tapCell(page, mobile, fid, c.id);
        check(`${p} ${name}: a second tap keeps the closed ${what}`, again.sel.cellId === c.id, again);
        await act(page, 's.actions.back();');
        await settle(page);
        check(`${p} ${name}: back() lets go of it`, (await openCell(page)) === null);
        continue;
      }
      deck ??= await moverBox(page, fid, c.id);
      const o = await openLid(page, ctx, name, fid, S, c, deck);
      if (!o) continue;
      if (!shot) await shoot(page, ctx, `v-${name}-open`);
      shot = true;
      const again = await tapCell(page, mobile, fid, c.id);
      check(`${p} ${name}: a second tap on ${what} keeps it`, again.sel.cellId === c.id && again.open === c.id, again);
      const into = await tapPoint(page, mobile, roomPoint(f, (o.q.x0 + o.q.x1) / 2, o.q.y1 - 0.3, (o.q.z0 + o.q.z1) / 2));
      check(`${p} ${name}: a tap into ${what}'s compartment keeps it`, into.sel.cellId === c.id && into.open === c.id, into);
      await act(page, 's.actions.back();');
      await settle(page);
      check(`${p} ${name}: back() closes ${what}`, (await openCell(page)) === null && same(await moverBox(page, fid, c.id), deck));
    }
    if (!L.lids.length) {
      // no ふた opens: the deck is there, and nothing a tap does lifts it
      check(`${p} ${name}: its deck never lifts (no cell has it)`, B.lids.length === 0 && same((await bedInfo(page, fid)).drawn, still));
    }
    await reselect(page, fid);
  }
}

// Every size the limits allow, and the sizes between, as thumbnails: each draws (a PNG with something in it).
const SIZES = [[5, 5, 5], [600, 600, 600], [600, 5, 60], [5, 600, 60], [60, 60, 600], [100, 36, 30], [30, 30, 30], [250, 160, 45]];
async function sizes(page, ctx, app) {
  const p = ctx.pass;
  const list = [];
  for (const key of [...Object.values(BEDS), 'tatamiunit']) {
    for (const [w, d, h] of SIZES) list.push([`${key} ${w}×${d}×${h}`, { ...model.createFurniture(key), width: w, depth: d, height: h }]);
  }
  // and the edited beds at odd sizes
  for (const [id, f] of Object.entries(VARIANTS)) list.push([`${id} 90×40×40`, { ...f, width: 90, depth: 40, height: 40 }], [`${id} 500×300×200`, { ...f, width: 500, depth: 300, height: 200 }]);
  const out = await thumbs(page, list.map(([name, f]) => [name, f, 'light']), 96);
  for (const r of out) check(`${p} sizes: ${r.name} draws (${((r.drawn ?? 0) * 100).toFixed(0)} % of the picture)`, r.png && r.drawn > 0.01, { type: r.type, drawn: r.drawn });
  await sheet(app, out, path.join(OUT, `${p}-sizes.png`), 96);
  check(`${p} sizes: no console errors`, app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
}

// renderThumbnail of each [name, furniture, theme] at `size` px: whether it is a PNG, how much of it is drawn (the
// background is transparent), and how much of what is drawn is the mats' green-beige and their dark cloth edges.
function thumbs(page, list, size = 160) {
  return page.evaluate(async ([todo, px]) => {
    const s = window.__shimai;
    const res = [];
    for (const [name, f, theme] of todo) {
      const url = await s.scene.renderThumbnail({ ...f, id: `thumb-${name}` }, { size: px, theme });
      const r = { name, theme, url, type: typeof url, png: typeof url === 'string' && url.startsWith('data:image/png;base64,'), drawn: null, mat: null, edge: null };
      if (r.png) {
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
        let mat = 0;
        let edge = 0;
        for (let i = 0; i < a.length; i += 4) {
          if (a[i + 3] < 200) continue;
          n += 1;
          const [R, G, B] = [a[i] / 255, a[i + 1] / 255, a[i + 2] / 255];
          const max = Math.max(R, G, B);
          const d = max - Math.min(R, G, B);
          // hue (°) between red (0) and green (120): wood is 20–40 in both themes, rush 40–90 (lamp light warms it),
          // and so is the dark cloth of the edges
          const hue = d < 0.02 || max === B ? -1 : max === R ? 60 * ((G - B) / d) : 60 * (2 + (B - R) / d);
          if (hue >= 40 && hue < 90 && d / max > 0.2 && max > 0.39) mat += 1;
          else if (hue >= 40 && hue < 150 && d / max > 0.08 && max <= 0.39) edge += 1;
        }
        r.drawn = n / (c.width * c.height);
        r.mat = n ? mat / n : 0;
        r.edge = n ? edge / n : 0;
      }
      res.push(r);
    }
    return res;
  }, [list, size]);
}

// a contact sheet of thumbnails to look at
async function sheet(app, out, file, px = 160, theme = 'light') {
  const tiles = out.filter((r) => r.png);
  if (!tiles.length) return;
  const pg = await app.context.newPage();
  const bg = theme === 'dark' ? '#1a1f27' : '#fbfcfd';
  const ink = theme === 'dark' ? '#e6e9ee' : '#1d2430';
  await pg.setContent(`<body style="margin:0;background:${bg};font:11px sans-serif;color:${ink}">
    <div style="display:grid;grid-template-columns:repeat(8,${px + 10}px);gap:6px;padding:8px">${tiles.map((r) => `
      <figure style="margin:0;text-align:center"><img src="${r.url}" width="${px}" height="${px}" style="border:1px solid #8884;border-radius:8px">
      <figcaption>${r.name}</figcaption></figure>`).join('')}</div></body>`);
  await pg.screenshot({ path: file, fullPage: true });
  await pg.close();
}

// The five pieces and the edited beds as thumbnails, light and dark; the tatami shows in them.
async function thumbnails(page, ctx, app) {
  const p = ctx.pass;
  const five = [...Object.values(BEDS), 'tatamiunit'];
  const list = [];
  for (const theme of ['light', 'dark']) {
    for (const key of five) list.push([key, model.createFurniture(key), theme]);
    for (const [id, f] of Object.entries(VARIANTS)) list.push([id, f, theme]);
  }
  const out = await thumbs(page, list);
  for (const r of out) {
    check(`${p} thumbnail of ${r.name} (${r.theme}) is a PNG`, r.png, r.type);
    check(`${p} thumbnail of ${r.name} (${r.theme}): more than 5 % of the pixels drawn`, r.drawn > 0.05, r.drawn);
    const f = list.find(([name]) => name === r.name)[1];
    const tatami = model.PRESETS[f.type].look === 'tatami';
    if (tatami) {
      check(`${p} thumbnail of ${r.name} (${r.theme}): the mats' green-beige (${((r.mat ?? 0) * 100).toFixed(0)} %) and dark edges (${((r.edge ?? 0) * 100).toFixed(1)} %)`,
        r.mat > 0.15 && r.edge > 0.008, { mat: r.mat, edge: r.edge });
    } else {
      check(`${p} thumbnail of ${r.name} (${r.theme}): no tatami on it (${((r.mat ?? 0) * 100).toFixed(1)} %)`, r.mat < 0.03, { mat: r.mat });
    }
    if (r.png && five.includes(r.name)) await writeFile(path.join(OUT, `${p}-thumb-${r.name}-${r.theme}.png`), Buffer.from(r.url.split(',')[1], 'base64'));
  }
  for (const theme of ['light', 'dark']) await sheet(app, out.filter((r) => r.theme === theme), path.join(OUT, `${p}-thumbs-${theme}.png`), 160, theme);
  check(`${p} thumbnails: no console errors`, app.consoleErrors.length === 0, app.consoleErrors.slice(0, 5));
}

// Pictures to look at (the dark pass): each of the five shut, with its first ふた open and with a drawer out.
async function pictures(page, ctx) {
  for (const fid of [...Object.keys(BEDS), 'lb-unit']) {
    const f = FURNITURE[fid];
    await show(page, fid);
    await shoot(page, ctx, `${f.type}-closed`);
    const cells = model.storageCells(f);
    for (const kind of ['lid', 'drawer']) {
      const c = cells.find((x) => x.kind === kind);
      if (!c) continue;
      await act(page, 's.actions.selectCell(p[0], p[1]);', fid, c.id);
      await settle(page);
      check(`${ctx.pass} ${f.type}: ${c.label} opens`, (await openCell(page)) === c.id);
      await shoot(page, ctx, `${f.type}-${kind === 'lid' ? 'open' : 'drawer'}`);
      await act(page, 's.actions.back();');
      await settle(page);
    }
  }
}

const SECTIONS = {
  beds: async (page, ctx) => {
    for (const fid of [...Object.keys(BEDS), 'lb-turn']) {
      if (ctx.mobile && fid === 'lb-turn') continue;
      await bed(page, ctx, fid);
    }
  },
  both: async (page, ctx) => {
    for (const fid of ctx.anim ? ['lb-floor', 'lb-tatami'] : ['lb-floor', 'lb-long', 'lb-tatami']) await both(page, ctx, fid);
  },
  zoom, unit, variants, sizes, thumbnails, pictures,
};
const PASSES = [
  { pass: 'desktop', mobile: false, theme: 'light', anim: false, sections: ['beds', 'both', 'zoom', 'unit', 'variants', 'sizes', 'thumbnails'] },
  { pass: 'phone', mobile: true, theme: 'light', anim: false, sections: ['beds', 'both', 'unit'] },
  { pass: 'desktop-dark', mobile: false, theme: 'dark', anim: false, sections: ['pictures'] },
  { pass: 'desktop-anim', mobile: false, theme: 'light', anim: true, sections: ['both'] },
];

async function run(ctx) {
  console.log(`\n[${ctx.pass}]`);
  const app = await launchScene({ mobile: ctx.mobile, colorScheme: ctx.theme, reducedMotion: ctx.anim ? 'no-preference' : 'reduce', seed: seed() });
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
