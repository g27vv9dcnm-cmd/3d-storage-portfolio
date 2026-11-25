// Furniture in a shaped room (design 2026-11-05 §7.6–§7.7): fit, clamp, free spots (a new wall piece from the wall
// that faces the front), fitsRoom, turns, the exact overlaps of turned pieces and their callers, 壁に沿わせる, the
// position labels, reshaping the room, and checking and normalising a room's outline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as m from '../../js/model.js';
import * as shape from '../../js/roomshape.js';
import { OLD68 } from './keys-lib.mjs';

const sample = JSON.parse(readFileSync(new URL('../fixtures/sample.json', import.meta.url), 'utf8'));
const withIds = (obj) => Object.entries(obj).map(([id, v]) => ({ ...v, id }));
// In state order, as js/store.js keeps it (createdAt, then id): ベッド, 本棚, タンス, 押し入れ, カラーボックス, デスク.
const byCreated = (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || String(a.id).localeCompare(String(b.id));
const RID = 'sample-room';
const ROOM = m.deepFreeze({ ...sample.rooms[RID], id: RID });
const SAMPLE = m.deepFreeze(withIds(sample.furniture).sort(byCreated));
const piece = (id, list = SAMPLE) => list.find((f) => f.id === id);
const chest = piece('f-chest');        // (45, −112.5) at 0°, 90×45×110
const desk = piece('f-desk');          // (150, 40) at 270°, 120×60×72
const cbox = piece('f-colorbox');      // (165.5, −49) at 270°, 42×29×88
const shelf = piece('f-bookshelf');    // (−55, −120) at 0°, 80×30×180

// The outlines of the plan (docs/superpowers/plans/2026-11-05-room-shape.md, fixtures).
const c = (id, x, z) => ({ id, x, z });
const O = m.deepFreeze({
  R: [c('back', -180, -135), c('right', 180, -135), c('front', 180, 135), c('left', -180, 135)],
  L: [c('back', -180, -135), c('right', 180, -135), c('cl0001', 180, 25), c('cl0002', 40, 25), c('front', 40, 135), c('left', -180, 135)],
  T: [c('back', -180, -135), c('right', 90, -135), c('front', 180, 135), c('left', -180, 135)],
  C: [c('back', -180, -135), c('right', 180, -135), c('cc0001', 180, 55), c('front', 100, 135), c('left', -180, 135)],
  N: [c('back', -180, -135), c('right', 180, -135), c('front', 180, -35), c('left', -180, -35)],
  F: [c('back', -180, -100), c('right', 180, -100), c('front', 180, 135), c('left', -180, 135)],
  F2: [c('back', -180, -100), c('right', 140, -100), c('front', 140, 135), c('left', -180, 135)],
  // No wall faces the front: the back wall slants.
  SL: [c('back', 0, -135), c('right', 600, -105), c('front', 600, 135), c('left', 0, 135)],
  // Two walls face the front: 140 cm at z −135, 220 cm at z −25.
  NB: [c('back', -180, -135), c('cb0001', -40, -135), c('cb0002', -40, -25), c('right', 180, -25), c('front', 180, 135), c('left', -180, 135)],
  crossing: [c('a', 0, 0), c('b', 300, 0), c('c', 300, 300), c('d', 0, 300), c('e', 400, 150)],
});
const RB400 = m.setWallLength(O.R, 'back', 400).outline;   // "R back 400": right (220, −135), front (220, 135)
const L100 = m.setWallLength(O.L, 'cl0001', 100).outline;  // L with 壁3 → 100: cl0002 (80, 25), front (80, 135)
const room = (outline) => ({ ...ROOM, outline });
const box = (width, depth) => ({ width, depth, height: 110, rotation: 0 });
const BOX = box(90, 45), BOARD = box(60, 30), SHELF = box(80, 30);   // 箱, 板, 棚
// Version 7's 壁に付ける棚: 壁の棚, 44 × 15.5 × 19 at y 120.
const w = (more = {}) => ({ ...m.createFurniture('wallshelf'), roomId: RID, ...more });
// The sample where reshapeRoom leaves it in L, T, C and F.
const at = (list, spots) => list.map((f) => (spots[f.id] ? { ...f, x: spots[f.id][0], z: spots[f.id][1] } : f));
const inL = at(SAMPLE, { 'f-desk': [150, -35] });
const inT = at(SAMPLE, { 'f-colorbox': [104, -28.5], 'f-desk': [103.5, 55.5] });
const inC = at(SAMPLE, { 'f-desk': [127.5, 17.5] });
const inF = at(SAMPLE, { 'f-bookshelf': [-55, -85], 'f-chest': [45, -77.5], 'f-closet': [-140, -15] });

// Numbers to 1e-6, at any depth (the same keys).
function near(actual, expected, msg = '') {
  if (typeof expected === 'number') {
    assert.ok(typeof actual === 'number' && Math.abs(actual - expected) <= 1e-6, `${msg} ${actual} ≉ ${expected}`);
  } else if (expected && typeof expected === 'object') {
    assert.ok(actual && typeof actual === 'object', `${msg}: ${JSON.stringify(actual)}`);
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), `${msg}: keys`);
    for (const k of Object.keys(expected)) near(actual[k], expected[k], `${msg}.${k}`);
  } else {
    assert.equal(actual, expected, msg);
  }
}
const movesOf = (r) => r.moves.map(({ f, ...p }) => [f.id, p]);

test('model.js re-exports the outline geometry of js/roomshape.js', () => {
  for (const [name, value] of Object.entries(shape)) assert.equal(m[name], value, name);
  assert.equal(Object.keys(shape).length, 32); // 28 + moveWall, wallReach (2026-11-11) + pushWall, cutCorner (2026-11-15)
});

test('fitsAt: the turned footprint inside the outline; a room without one as today', () => {
  const L = room(O.L);
  assert.equal(m.fitsAt(BOX, L, 100, 0), true);
  assert.equal(m.fitsAt(BOX, L, 100, 10), false);
  assert.equal(m.fitsAt(BOX, L, -5, 100), true, 'touching the notch');
  assert.equal(m.fitsAt({ ...BOX, x: 100, z: 0 }, L), true, 'at its own place');
  assert.equal(m.fitsAt(BOX, L, 157.5, -50, 90), true, 'turned 90 along the right wall');
  assert.equal(m.fitsAt(BOX, L, 157.5, 0, 90), false, 'into the notch');
  assert.equal(m.fitsAt(desk, L), false, 'the デスク of the sample is in the notch');
  assert.equal(m.fitsAt(chest, ROOM), true);
  assert.equal(m.fitsAt(chest, ROOM, 170, 0), false);
  assert.equal(m.fitsAt(chest, ROOM, 135, 112.5), true, 'in a corner');
  assert.equal(m.fitsAt(chest, ROOM, 45, -112.5, 90), false, 'turned through the back wall');
});

test('clampToRoom: inside the outline, nearest first; a room without one as today', () => {
  const L = room(O.L), T = room(O.T);
  near(m.clampToRoom(BOX, L, 100, 60), { x: 100, z: 2.5 });
  near(m.clampToRoom(BOARD, T, 150, 0), { x: 105, z: 15 });
  assert.deepEqual(m.clampToRoom(BOX, L, 100, 0), { x: 100, z: 0 }, 'a spot that fits comes back as it is');
  near(m.clampToRoom(desk, L, desk.x, desk.z), { x: 150, z: -35 });
  near(m.clampToRoom(cbox, T, cbox.x, cbox.z), { x: 104, z: -28.5 });
  near(m.clampToRoom(desk, T, desk.x, desk.z), { x: 103.5, z: 55.5 });
  near(m.clampToRoom(desk, room(O.C), desk.x, desk.z), { x: 127.5, z: 17.5 });
  near(m.clampToRoom({ width: 200, depth: 100, height: 40, rotation: 20 }, L, 120, 100), { x: 58, z: -35 }, 'the grid');
  for (const [x, z] of [[0, 0], [100, 50], [-300, 400]]) {
    near(m.clampToRoom({ width: 400, depth: 300, height: 40, rotation: 0 }, L, x, z), { x: 0, z: 0 }, 'bigger than the room');
  }
  for (const [x, z] of [[100, 60], [150, 0], [0, 200], [300, -300]]) {
    const p = m.clampToRoom({ ...BOX, rotation: 30 }, L, x, z);
    assert.ok(m.fitsAt({ ...BOX, rotation: 30 }, L, p.x, p.z), `30° from (${x}, ${z}) → ${JSON.stringify(p)}`);
  }
  // Today's results in the sample room.
  assert.deepEqual(m.clampToRoom(chest, ROOM, 170, 0), { x: 135, z: 0 });
  assert.deepEqual(m.clampToRoom(chest, ROOM, 45, -112.5), { x: 45, z: -112.5 });
});

test('a piece that fits only in a narrow place is still put inside it (a 345 cm shelf in T)', () => {
  // T is 270 cm wide at the back and 360 at the front: a shelf 345 × 38 fits only in a strip under 2.5 cm wide at the
  // front, which the 5 cm grid round (x, z) steps over. fitsRoom finds it, so a clamp, a turn, 壁に沿わせる, a free
  // spot and a reshape must put the shelf there too, not through the slanted wall.
  const T = room(O.T);
  const long = { id: 'f-long', roomId: RID, type: 'custom', name: '長い棚', width: 345, depth: 38, height: 40, rotation: 0, x: 0, z: -116 };
  assert.equal(m.fitsRoom(long, T), true);
  assert.equal(m.fitsAt(long, T), false);
  for (const [x, z] of [[0, -116], [66, -126], [1, 0], [2, 100]]) {
    const p = m.clampToRoom(long, T, x, z);
    assert.ok(m.fitsAt(long, T, p.x, p.z), `clamp from (${x}, ${z}) → ${JSON.stringify(p)}`);
  }
  const r = m.reshapeRoom(ROOM, O.T, [long]);
  assert.equal(r.stuck, null);
  assert.equal(r.moves.length, 1);
  assert.ok(m.fitsAt(long, r.room, r.moves[0].x, r.moves[0].z), `reshape → ${JSON.stringify(r.moves[0])}`);
  const t = m.rotateInRoom({ ...long, x: -150, z: 0, rotation: 90 }, T, 0);
  assert.ok(m.fitsAt(long, T, t.x, t.z), `turn → ${JSON.stringify(t)}`);
  const a = m.alignToWall({ ...long, x: 0, z: 100 }, T);
  assert.ok(m.fitsAt({ ...long, rotation: a.rotation }, T, a.x, a.z), `align → ${JSON.stringify(a)}`);
  const s = m.findFreeSpot([], T, long);
  assert.ok(m.fitsAt(long, T, s.x, s.z), `free spot → ${JSON.stringify(s)}`);
  // One that fits nowhere keeps today's rule for a piece bigger than the room: inside the bounds, an axis too big centred.
  assert.deepEqual(m.clampToRoom({ ...long, width: 361 }, T, 50, -200), { x: 0, z: -116 });
});

test('a piece pushed into a corner that is not square is stored inside the room', () => {
  // Pushed off two walls that meet at 85° or 88°, a piece can end within fitsAt's 1e-6 of one of them, and the spot
  // rounded to 1e-6 a little further: every spot clampToRoom gives must fit as it is stored, still flush.
  const r85 = m.reshapeRoom({ ...ROOM, id: 'r-new' }, m.setCornerAngle(O.R, 'back', 85).outline,
    [{ ...m.createFurniture('desk'), id: 'f-d', roomId: 'r-new', x: -120, z: -105 }]);
  const put = { ...r85.moves[0].f, x: r85.moves[0].x, z: r85.moves[0].z };   // 角1 85 moved the デスク out of the back wall
  const aligned = { ...put, ...m.alignToWall(put, r85.room) };
  assert.ok(m.fitsAt(aligned, r85.room), `壁に沿わせる in the back left corner → ${JSON.stringify(aligned)}`);
  const reach = (f, wallId) => {
    const wall = m.wallsOf(r85.room.outline).find((v) => v.id === wallId);
    return Math.min(...m.footprintCorners(f).map((p) => (p.x - wall.a.x) * wall.nx + (p.z - wall.a.z) * wall.nz));
  };
  for (const id of ['back', 'left']) assert.ok(Math.abs(reach(aligned, id)) <= 2e-6, `flush on ${id}: ${reach(aligned, id)}`);
  assert.equal(aligned.rotation, 355);
  // 壁2 10 cm longer grows the room away from it: nothing to move.
  const longer = m.setWallLength(r85.room.outline, 'right', m.wallsOf(r85.room.outline)[1].length + 10).outline;
  assert.deepEqual(m.reshapeRoom(r85.room, longer, [aligned]).moves, []);
  // Drags toward such corners (a sweep found them): from the dropped spot to the spot stored.
  const R2 = m.rectOutline(300, 400);
  for (const [O0, corner, deg, type, rotation, x, z] of [
    [O.R, 'back', 88, 'lowchest', 46, -158.6, -119.4], [O.R, 'back', 88, 'rackdesk', 5, -165.6, -116],
    [O.R, 'right', 88, 'colorbox', 155, 178.5, -114.3], [O.R, 'right', 88, 'rackdesk', 173, 136.9, -128.5],
    [O.R, 'right', 88, 'dresser', 45, 172.1, -150.1], [O.R, 'right', 88, 'desk2', 78, 153, -79.1],
    [O.R, 'front', 85, 'slimshelf', 4, 169.8, 115.7], [O.R, 'front', 88, 'studydesk', 340, 202.2, 109.8],
    [R2, 'right', 88, 'doorshelf', 42, 134.4, -209.5], [R2, 'left', 88, 'wallunit', 115, -125.5, 209.1],
  ]) {
    const f = { ...m.createFurniture(type), rotation }, X = room(m.setCornerAngle(O0, corner, deg).outline);
    const p = m.clampToRoom(f, X, x, z);
    assert.ok(m.fitsAt(f, X, p.x, p.z), `${type} at ${rotation}° from (${x}, ${z}) by 角 ${corner} ${deg} → ${JSON.stringify(p)}`);
  }
});

test('findFreeSpot in a shaped room: from the bounds\' centre on a grid that fits the outline', () => {
  near(m.findFreeSpot(inL, room(O.L), BOX), { x: 0, z: 0 });
  near(m.findFreeSpot(inL, room(O.L), box(120, 60)), { x: 0, z: -5 });
  near(m.findFreeSpot([], room(O.F), BOX), { x: 0, z: 17.5 }, 'the bounds\' centre');
  // An outline that is still an axis-aligned rectangle keeps 64d0870's clamped candidates: a 47 cm strip along the
  // back wall of room(R).
  const big = { id: 'f-big', roomId: RID, type: 'custom', name: '大きな台', width: 360, depth: 223, height: 80, rotation: 0, x: 0, z: 23.5 };
  near(m.findFreeSpot([big], room(O.R), BOX), { x: 0, z: -112.5 });
  near(m.findFreeSpot([big], ROOM, BOX), { x: 0, z: -112.5 }, 'as without an outline');
  for (const X of [O.L, O.T, O.C, O.N, O.SL, O.NB]) {
    const p = m.findFreeSpot(SAMPLE.filter((f) => m.fitsAt(f, room(X))), room(X), BOX);
    assert.ok(m.fitsAt(BOX, room(X), p.x, p.z), JSON.stringify(p));
  }
});

test('D1: a new wall piece starts from the wall that faces the front, and keeps to its line', () => {
  const first = (x, z) => w({ id: 'f-wall', x, z });
  // The sample room (no outline): 64d0870.
  near(m.findFreeSpot([], ROOM, w()), { x: 0, z: -127.25 });
  near(m.findFreeSpot(SAMPLE, ROOM, w()), { x: 10, z: -127.25 }, 'clear of the 本棚');
  near(m.findFreeSpot([...SAMPLE, first(10, -127.25)], ROOM, w()), { x: 55, z: -127.25 }, 'beside the first');
  for (const [name, X, list, empty] of [['L', O.L, inL, 0], ['T', O.T, inT, -45], ['C', O.C, inC, 0]]) {
    near(m.findFreeSpot([], room(X), w()), { x: empty, z: -127.25 }, `${name} empty`);
    near(m.findFreeSpot(list, room(X), w()), { x: 10, z: -127.25 }, `${name} with the sample`);
    near(m.findFreeSpot([...list, first(10, -127.25)], room(X), w()), { x: 55, z: -127.25 }, `${name} beside the first`);
  }
  // room(F) is an axis-aligned rectangle: 64d0870's code in its bounds' frame, the back on F's back wall at z −100.
  near(m.findFreeSpot(inF, room(O.F), w()), { x: 10, z: -92.25 });
  near(m.findFreeSpot([], room(O.L), w({ rotation: 90 })), { x: 0, z: -113 }, 'turned 90');
  near(m.findFreeSpot([...inL, first(10, -127.25)], room(O.L), w({ id: 'f-copy', x: 10, z: -127.25 }), { x: 10, z: -127.25 }),
    { x: 55, z: -127.25 }, 'a copy with the first one\'s spot as origin');
  // No wall faces the front: the bounds' centre and no line.
  near(m.findFreeSpot([], room(O.SL), w()), { x: 300, z: 0 });
  near(m.findFreeSpot([first(300, 0)], room(O.SL), w()), { x: 300, z: -20 });
  // The farthest back before the longest.
  near(m.findFreeSpot([], room(O.NB), w()), { x: -110, z: -127.25 });
  // y is the caller's: the result is x and z only.
  assert.deepEqual(Object.keys(m.findFreeSpot(inL, room(O.L), w())).sort(), ['x', 'z']);
});

test('a wall piece turned off the right angles keeps to its own line (a copy on a slanted wall)', () => {
  const T = room(O.T);
  const aligned = w({ id: 'f-wall', x: 124.147704, z: -8.049235, rotation: 288.434949 });
  assert.equal(m.fitsAt(aligned, T), true);
  near(m.findFreeSpot([...inT, aligned], T, { ...aligned, id: 'f-copy' }, { x: aligned.x, z: aligned.z }),
    { x: 109.917454, z: -50.739983 });
});

test('every preset finds a place in L, T and C', () => {
  const wallAt = { L: { x: 0, z: -127.25 }, T: { x: -45, z: -127.25 }, C: { x: 0, z: -127.25 } };
  assert.equal(m.PRESET_KEYS.length, 93);   // + ハンガーラックの形 (design 2026-11-18)
  assert.deepEqual(m.PRESET_KEYS.slice(0, 68), OLD68);
  for (const name of ['L', 'T', 'C']) {
    for (const key of m.PRESET_KEYS) {
      const f = m.createFurniture(key);
      const p = m.findFreeSpot([], room(O[name]), f);
      assert.ok(m.fitsAt(f, room(O[name]), p.x, p.z), `${key} in ${name}: ${JSON.stringify(p)}`);
      if (key === 'wallshelf') near(p, wallAt[name], `壁の棚 in ${name}`);
    }
  }
});

test('fitsRoom in a shaped room: somewhere inside as it is turned', () => {
  const L = room(O.L);
  assert.equal(m.fitsRoom(box(200, 200), L), true);
  assert.equal(m.fitsRoom(box(300, 200), L), false);
  assert.equal(m.fitsRoom(box(360, 160), L), true);
  assert.equal(m.fitsRoom(box(361, 160), L), false);
  assert.equal(m.fitsRoom({ ...box(160, 360), rotation: 90 }, L), true, 'turned');
  assert.equal(m.fitsRoom(piece('f-closet'), room(O.N)), false);
  assert.equal(m.fitsRoom(box(360, 270), ROOM), true, 'today');
  assert.equal(m.fitsRoom(box(361, 10), ROOM), false, 'today');
});

test('rotateInRoom: a centre turn kept in the outline; an axis-aligned rectangle as today', () => {
  near(m.rotateInRoom({ ...desk, x: 150, z: -35 }, room(O.L), 30), { x: 113.038476, z: -35 });
  near(m.rotateInRoom(chest, room(O.T), 45), { x: 45, z: -87.270292 });
  near(m.rotateInRoom(chest, ROOM, 30), { x: 45, z: -93.014428 }, 'today\'s code');
  for (const [name, X] of [['R', O.R], ['R back 400', RB400]]) {
    const p90 = m.rotateInRoom(shelf, room(X), 90);
    near(p90, { x: -55, z: -95 }, `${name}: 本棚 to 90`);
    near(m.rotateInRoom({ ...shelf, ...p90, rotation: 90 }, room(X), 180), { x: -55, z: -120 }, `${name}: then to 180`);
  }
  near(m.rotateInRoom(chest, room(O.R), 30), { x: 45, z: -93.014428 });
});

test('overlaps: turned pieces by their own rectangles (separating axes)', () => {
  const diag = { width: 100, depth: 50, height: 10, rotation: 45, x: 0, z: 0 };
  const square = (x) => ({ width: 20, depth: 20, height: 10, rotation: 0, x, z: 0 });
  assert.equal(m.overlaps(diag, square(60)), false, 'their bounding boxes overlap');
  assert.equal(m.overlaps(square(60), diag), false);
  assert.equal(m.overlaps(diag, square(55)), true);
  assert.equal(m.overlaps(diag, null), false);
  // Right angles: today's computation (touching is no overlap).
  const a = { width: 90, depth: 45, rotation: 90, x: 0, z: 0 };
  assert.equal(m.overlaps(a, { width: 90, depth: 45, rotation: 0, x: 67.5, z: 0 }), false);
  assert.equal(m.overlaps(a, { width: 90, depth: 45, rotation: 180, x: 67, z: 0 }), true);
  assert.equal(m.overlaps({ ...a, rotation: 450 }, { width: 90, depth: 45, rotation: -90, x: 45, z: 45 }), false);
  assert.equal(m.overlaps({ ...a, rotation: 450 }, { width: 90, depth: 45, rotation: -90, x: 44, z: 45 }), true);
});

test('D4: the exact overlaps reach every caller', () => {
  // Two 30×25 boxes at 30° whose centres are 30 (touching) and 31 apart along their own x.
  const a = { id: 'f-a', roomId: RID, type: 'custom', name: 'A', width: 30, depth: 25, height: 20, rotation: 30, x: 0, z: 0 };
  const along = (gap) => ({ ...a, id: 'f-b', name: 'B', ...m.localToRoom(a, 30 + gap, 0) });
  assert.equal(m.overlaps(a, along(0)), false, 'touching (64d0870: true)');
  assert.equal(m.overlaps(a, along(1)), false, '1 cm apart (64d0870: true)');
  assert.equal(m.overlaps(a, along(-1)), true);
  // conflicts: two 60×40 pieces on the floor at 30°, side by side.
  const p = { id: 'f-p', roomId: RID, type: 'custom', name: 'P', width: 60, depth: 40, height: 70, rotation: 30, x: 0, z: 0 };
  const q = (gap) => ({ ...p, id: 'f-q', name: 'Q', ...m.localToRoom(p, 60 + gap, 0) });
  assert.equal(m.conflicts(p, q(0), [p, q(0)]), false, 'touching (64d0870: true)');
  assert.equal(m.conflicts(p, q(-1), [p, q(-1)]), true, '1 cm into each other');
  // With the heights: a 壁の棚 turned 30° at the デスク's place.
  const hung = (y) => w({ id: 'f-wall', x: 150, z: 40, rotation: 30, y });
  assert.equal(m.conflicts(hung(120), desk, [...SAMPLE, hung(120)]), false, 'above the デスク');
  assert.equal(m.conflicts(hung(50), desk, [...SAMPLE, hung(50)]), true, 'at the デスク\'s height');
  // findSpotOnTop: a second box beside the first on a タンス turned 30°.
  const sup = { ...chest, x: 0, z: 0, rotation: 30 };
  const onTop = (id, more = {}) => ({ id, roomId: RID, type: 'custom', name: id, width: 30, depth: 25, height: 20, rotation: 30, restsOn: 'f-chest', ...more });
  const first = onTop('f-a', m.localToRoom(sup, -30, 0));
  near({ x: first.x, z: first.z }, { x: -25.980762, z: 15 });
  near(m.findSpotOnTop([sup, first], sup, onTop('f-b')), { x: 0, z: 0 }, 'against the first (64d0870: (12.776279, 0.129165))');
  // findSpotInCell: two boxes in the 5段目 of a 本棚 turned 30°.
  const bs = { ...shelf, x: 0, z: 0, rotation: 30 };
  const bs5 = m.findCell(bs, 'bs5');
  const inCell = (id) => ({ id, roomId: RID, type: 'custom', name: id, width: 25, depth: 20, height: 15, rotation: 30, restsOn: bs.id, restsIn: 'bs5' });
  const one = m.findSpotInCell([bs], bs, bs5, inCell('f-c1'));
  near(one, { x: 2.5, z: 4.330127 });
  near(m.findSpotInCell([bs, { ...inCell('f-c1'), ...one }], bs, bs5, inCell('f-c2')), { x: -19.32384, z: 16.930127 },
    'beside the first (64d0870: null)');
  // findFreeSpot in the sample room without an outline: a copy of the タンス turned 30°.
  const chest30 = { ...chest, rotation: 30, ...m.rotateInRoom(chest, ROOM, 30) };
  near({ x: chest30.x, z: chest30.z }, { x: 45, z: -93.014428 });
  const list = SAMPLE.map((f) => (f.id === 'f-chest' ? chest30 : f));
  near(m.findFreeSpot(list, ROOM, { ...chest30, id: 'f-copy' }, { x: chest30.x, z: chest30.z }), { x: 75, z: -58.014428 },
    '64d0870: (45, −8.014428)');
});

test('alignToWall: the back on the nearest wall, facing into the room', () => {
  const T = room(O.T), L = room(O.L);
  near(m.alignToWall({ ...SHELF, x: 100, z: 0 }, T), { x: 117.269751, z: -5.756584, rotation: 288.434949 });
  near(m.alignToWall({ ...cbox, x: 104, z: -28.5 }, T), { x: 109.594092, z: -30.364697, rotation: 288.434949 });
  near(m.alignToWall({ ...BOX, x: 100, z: 0 }, L), { x: 100, z: 2.5, rotation: 180 });
  near(m.alignToWall({ ...chest, x: 45, z: -100, rotation: 30 }, ROOM), { x: 45, z: -112.5, rotation: 0 }, 'no outline');
  near(m.alignToWall({ ...desk, x: 113.038476, z: -35, rotation: 30 }, L), { x: 113.038476, z: -5, rotation: 180 });
  near(m.alignToWall({ ...desk, x: 113.038476, z: -35, rotation: 30 }, room(L100)), { x: 120, z: -5, rotation: 180 },
    'a wall shorter than the desk: its middle, then off the right wall');
  near(m.alignToWall({ ...BOX, x: 0, z: 0 }, ROOM), { x: 0, z: -112.5, rotation: 0 }, 'a tie keeps the earlier wall');
  near(m.alignToWall({ ...BOX, x: 170, z: 0 }, ROOM), { x: 157.5, z: 0, rotation: 270 });
  // D2: a wall piece too, and only x, z and rotation come back: its y stays.
  const hung = m.alignToWall(w({ x: 100, z: 0, y: 150 }), T);
  near(hung, { x: 124.147704, z: -8.049235, rotation: 288.434949 });
  assert.equal('y' in hung, false);
});

test('roomGaps: the footprint against the room\'s bounds', () => {
  assert.deepEqual(m.roomGaps({ ...BOX, x: 100, z: 0 }, room(O.L)), { left: 235, back: 112.5, right: 35, front: 112.5 });
  assert.deepEqual(m.roomGaps(chest, ROOM), { left: 180, back: 0, right: 90, front: 225 }, 'today\'s editor values');
  const W = ROOM.width / 2, D = ROOM.depth / 2;
  for (const f of SAMPLE) {
    const fp = m.footprint(f);
    assert.deepEqual(m.roomGaps(f, ROOM), { left: fp.x0 + W, back: fp.z0 + D, right: W - fp.x1, front: D - fp.z1 }, f.name);
  }
  near(m.roomGaps({ ...BOX, x: 300, z: 0 }, room(O.SL)), { left: 255, back: 112.5, right: 255, front: 112.5 }, 'bounds away from 0');
});

test('reshapeRoom: the pieces resting on nothing that no longer fit move inside; stuck when one fits nowhere', () => {
  const l = m.reshapeRoom(ROOM, O.L, SAMPLE);
  assert.deepEqual(l.room, { ...ROOM, outline: O.L, width: 360, depth: 270 });
  near(movesOf(l), [['f-desk', { x: 150, z: -35 }]]);
  assert.equal(l.moves[0].f, desk, 'the piece itself');
  assert.equal(l.stuck, null);
  near(movesOf(m.reshapeRoom(ROOM, O.T, SAMPLE)), [['f-colorbox', { x: 104, z: -28.5 }], ['f-desk', { x: 103.5, z: 55.5 }]]);
  near(movesOf(m.reshapeRoom(ROOM, O.C, SAMPLE)), [['f-desk', { x: 127.5, z: 17.5 }]]);
  const n = m.reshapeRoom(ROOM, O.N, SAMPLE);
  assert.equal(n.stuck?.id, 'f-closet');
  near(n.room.depth, 100);
  // The 小物ケース on the タンス (test/browser.mjs sampleWithCase) follows its support: no move of its own.
  const caseBox = {
    id: 'f-case', roomId: RID, type: 'custom', name: '小物ケース', x: 60, z: -105, rotation: 0, width: 30, depth: 25, height: 20,
    restsOn: 'f-chest', layout: { rows: [{ h: 1, cells: [{ id: 'cs1', kind: 'drawer', w: 1 }] }, { h: 1, cells: [{ id: 'cs2', kind: 'drawer', w: 1 }] }] },
  };
  const f = m.reshapeRoom(ROOM, O.F, [...SAMPLE, caseBox]);
  near(movesOf(f), [['f-bookshelf', { x: -55, z: -85 }], ['f-chest', { x: 45, z: -77.5 }], ['f-closet', { x: -140, z: -15 }]]);
  assert.equal(f.stuck, null);
  near({ width: f.room.width, depth: f.room.depth }, { width: 360, depth: 235 });
  near(movesOf(m.reshapeRoom(ROOM, O.F2, SAMPLE)), [
    ['f-bookshelf', { x: -55, z: -85 }], ['f-chest', { x: 45, z: -77.5 }], ['f-closet', { x: -140, z: -15 }],
    ['f-colorbox', { x: 125.5, z: -49 }], ['f-desk', { x: 110, z: 40 }],
  ]);
  // Pieces of another room are not this room's.
  assert.deepEqual(m.reshapeRoom(ROOM, O.N, SAMPLE.map((p) => ({ ...p, roomId: 'room-2' }))), { room: { ...ROOM, outline: O.N, width: 360, depth: 100 }, moves: [], stuck: null });
});

test('D3: wall pieces and lifted pieces move too, at their y', () => {
  const lift = { ...shelf, id: 'f-lift', x: 125, z: -120, y: 50 };
  const list = [...SAMPLE, w({ id: 'f-wall', x: 10, z: -127.25 }), lift];
  const r = m.reshapeRoom(ROOM, O.F, list);
  near(movesOf(r), [
    ['f-bookshelf', { x: -55, z: -85 }], ['f-chest', { x: 45, z: -77.5 }], ['f-closet', { x: -140, z: -15 }],
    ['f-wall', { x: 10, z: -92.25 }], ['f-lift', { x: 125, z: -85 }],
  ]);
  for (const mv of r.moves) assert.deepEqual(Object.keys(mv).sort(), ['f', 'x', 'z'], 'no y');
  assert.equal(r.moves[3].f.y, 120);
  assert.equal(r.moves[4].f.y, 50);
  assert.equal(r.stuck, null);
});

test('a room 2000 cm across with 60 pieces: each search answers within 200 ms', () => {
  // An L and a cross of 12 corners, both 2000 × 2000, with 60 pieces placed one by one; each call timed as the best of
  // three. Pieces that fit nowhere, or nowhere free, are the slow cases of a search over the whole grid.
  const L = m.templateOutline('l', { x0: -1000, x1: 1000, z0: -1000, z1: 1000 }, { rand: () => 0.5 }).outline;
  const X = [[-300, -1000], [300, -1000], [300, -300], [1000, -300], [1000, 300], [300, 300], [300, 1000], [-300, 1000],
    [-300, 300], [-1000, 300], [-1000, -300], [-300, -300]].map(([x, z], i) => c(`k${i}`, x, z));
  const sizes = [[90, 45], [120, 60], [80, 30], [195, 95], [170, 80], [42, 29], [44, 15.5], [60, 40]];
  for (const [name, outline, other] of [['L', L, X], ['cross', X, L]]) {
    const big = { ...ROOM, outline, width: 2000, depth: 2000 };
    const list = [];
    for (let k = 0; k < 60; k++) {
      const [width, depth] = sizes[k % sizes.length];
      const g = k % 9 === 8 ? w({ id: `p${k}` })
        : { id: `p${k}`, roomId: RID, type: 'custom', name: `P${k}`, width, depth, height: 100, rotation: [0, 90, 30, 270, 45][k % 5] };
      list.push({ ...g, ...m.findFreeSpot(list, big, g) });
    }
    const quick = (label, fn) => {
      const ms = Math.min(...[0, 1, 2].map(() => {
        const t0 = performance.now();
        fn();
        return performance.now() - t0;
      }));
      assert.ok(ms < 200, `${name}, ${label}: ${ms.toFixed(1)} ms`);
    };
    quick('findFreeSpot', () => m.findFreeSpot(list, big, { ...BOX, id: 'n', roomId: RID }));
    quick('findFreeSpot at 30°', () => m.findFreeSpot(list, big, { ...BOX, id: 'n', roomId: RID, rotation: 30 }));
    quick('findFreeSpot, a wall piece', () => m.findFreeSpot(list, big, w({ id: 'n' })));
    quick('findFreeSpot, free nowhere', () => m.findFreeSpot(list, big, { ...box(1000, 900), id: 'n', roomId: RID }));
    quick('clampToRoom from outside', () => m.clampToRoom({ ...BOX, rotation: 30 }, big, 1500, 1500));
    for (const [width, depth, rotation] of [[2100, 50, 0], [1500, 900, 37], [700, 700, 0]]) {
      quick(`clampToRoom ${width} × ${depth}`, () => m.clampToRoom({ width, depth, rotation }, big, 900, 900));
      quick(`fitsRoom ${width} × ${depth}`, () => m.fitsRoom({ width, depth, rotation }, big));
    }
    quick('reshapeRoom', () => m.reshapeRoom(big, other, list));
  }
});

test('validateRoom checks an outline when there is one', () => {
  assert.ok(m.validateRoom({ ...ROOM, outline: O.crossing }).includes('壁どうしが交差しない形にしてください'));
  assert.deepEqual(m.validateRoom({ ...ROOM, outline: O.L }), []);
  assert.deepEqual(m.validateRoom({ ...ROOM, outline: [O.L[0], O.L[1]] }), ['角は3〜12個にしてください']);
  assert.deepEqual(m.validateRoom(ROOM), []);
});

test('normalizeRecord(rooms) keeps an outline that passes, with width and depth from it, and drops one that fails', () => {
  const extra = O.L.map((p, i) => (i === 2 ? { ...p, label: '窓の横' } : p));
  const n = m.normalizeRecord('rooms', { ...ROOM, outline: extra, width: 1, depth: 1 });
  assert.deepEqual(n.outline, O.L);
  assert.equal(n.width, 360);
  assert.equal(n.depth, 270);
  const today = m.normalizeRecord('rooms', { ...ROOM, width: 1, depth: 1 });
  for (const bad of [O.crossing, [], null, 'L', [O.L[0], O.L[1]]]) {
    const r = m.normalizeRecord('rooms', { ...ROOM, outline: bad, width: 1, depth: 1 });
    assert.equal('outline' in r, false, JSON.stringify(bad));
    assert.equal(r.width, today.width);
    assert.equal(r.depth, today.depth);
  }
  const f = m.normalizeRecord('rooms', { ...ROOM, outline: O.F });
  assert.deepEqual([f.width, f.depth], [360, 235]);
  assert.equal('outline' in m.normalizeRecord('rooms', ROOM), false, 'a room without one stays without one');
  assert.deepEqual(m.normalizeRecord('rooms', { ...ROOM, outline: O.L }), m.normalizeRecord('rooms', m.normalizeRecord('rooms', { ...ROOM, outline: O.L })));
});
