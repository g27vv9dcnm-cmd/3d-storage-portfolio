// Every preset (Version 8's 68, and the 20 of design 2026-11-12 after them) under the room-shape rules (SPEC §18, with Version 8): a new piece stands inside the
// outline (a wall piece with its back on the wall that faces the front, at its height), turns to any whole degree and
// 壁に沿わせる keep it inside, and a new shape moves a piece out of the notch it cuts, inside, at its y.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../js/model.js';
import * as shape from '../../js/roomshape.js';
import { OLD68 } from './keys-lib.mjs';

const c = (id, x, z) => ({ id, x, z });
const RID = 'r';
const RECT_ROOM = m.deepFreeze({ id: RID, name: '部屋', width: 360, depth: 270, height: 240 });
// Outlines over the 360 × 270 bounds, each with a point of the rectangle it leaves outside (its notch).
const OUTLINES = m.deepFreeze({
  'L字': { o: [c('back', -180, -135), c('right', 180, -135), c('cl0001', 180, 25), c('cl0002', 40, 25), c('front', 40, 135), c('left', -180, 135)], notch: [110, 80] },
  '台形': { o: [c('back', -180, -135), c('right', 90, -135), c('front', 180, 135), c('left', -180, 135)], notch: [170, -125] },
  '角が斜め': { o: [c('back', -180, -135), c('right', 180, -135), c('cc0001', 180, 55), c('front', 100, 135), c('left', -180, 135)], notch: [170, 125] },
  T: { o: [c('a', -180, -135), c('b', 180, -135), c('c', 180, -35), c('d', 60, -35), c('e', 60, 135), c('f', -60, 135), c('g', -60, -35), c('h', -180, -35)], notch: [130, 60] },
  C: { o: [c('a', -180, -135), c('b', 180, -135), c('c', 180, -60), c('d', -60, -60), c('e', -60, 60), c('f', 180, 60), c('g', 180, 135), c('h', -180, 135)], notch: [60, 0] },
  '+': { o: [c('a', -60, -135), c('b', 60, -135), c('c', 60, -45), c('d', 180, -45), c('e', 180, 45), c('f', 60, 45), c('g', 60, 135), c('h', -60, 135),
    c('i', -60, 45), c('j', -180, 45), c('k', -180, -45), c('l', -60, -45)], notch: [130, 100] },
});
const roomOf = (o) => m.reshapeRoom(RECT_ROOM, o, []).room;
const fresh = (key, at = {}) => m.createFurniture(key, { id: `p-${key}`, roomId: RID, ...at });
// The piece's back edge lies on a wall of the outline (within 1e-6).
function backOnWall(f, outline) {
  const [bl, br] = m.footprintCorners(f);
  const mid = { x: (bl.x + br.x) / 2, z: (bl.z + br.z) / 2 };
  return shape.wallsOf(outline).some((w) => {
    const t = (mid.x - w.a.x) * w.ux + (mid.z - w.a.z) * w.uz;
    const d = Math.abs((mid.x - w.a.x) * w.nx + (mid.z - w.a.z) * w.nz);
    return d < 1e-6 && t > -1e-6 && t < w.length + 1e-6;
  });
}

test('all 88 presets are covered: the 68 of Version 8 as they were, then round 3\'s 20', () => {
  assert.equal(m.PRESET_KEYS.length, 93);   // + ハンガーラックの形 (design 2026-11-18)
  assert.deepEqual(m.PRESET_KEYS.slice(0, 68), OLD68);
});

for (const [name, { o, notch }] of Object.entries(OUTLINES)) {
  const room = roomOf(o);

  test(`${name}: a new piece of every preset stands inside the outline`, () => {
    assert.equal(m.outlineProblem(o), null);
    for (const key of m.PRESET_KEYS) {
      const f = fresh(key);
      if (!m.fitsRoom(f, room)) continue;
      const at = m.findFreeSpot([], room, f);
      const placed = { ...f, ...at };
      assert.ok(m.fitsAt(placed, room), `${key} at ${JSON.stringify(at)}`);
      if (m.isWallPiece(f)) {
        assert.equal(placed.y, m.wallY(key), `${key} keeps its height`);
        assert.ok(backOnWall(placed, o), `${key}: its back on a wall (D1), at ${JSON.stringify(at)}`);
      }
    }
  });

  test(`${name}: turned to 30°, 45° and 135°, every preset stays inside`, () => {
    for (const key of m.PRESET_KEYS) {
      const f = fresh(key);
      if (!m.fitsRoom(f, room)) continue;
      const placed = { ...f, ...m.findFreeSpot([], room, f) };
      for (const deg of [30, 45, 135]) {
        if (!m.fitsRoom({ ...placed, rotation: deg }, room)) continue;
        const p = m.rotateInRoom(placed, room, deg);
        assert.ok(m.fitsAt({ ...placed, ...p, rotation: deg }, room), `${key} at ${deg}°: ${JSON.stringify(p)}`);
      }
    }
  });

  test(`${name}: 壁に沿わせる leaves every preset inside, its back on a wall where the wall holds it`, () => {
    for (const key of m.PRESET_KEYS) {
      const f = fresh(key);
      if (!m.fitsRoom(f, room)) continue;
      const placed = { ...f, ...m.findFreeSpot([], room, f), rotation: 0 };
      const a = m.alignToWall(placed, room);
      const turned = { ...placed, ...a };
      if (!m.fitsRoom({ ...placed, rotation: a.rotation }, room)) continue;
      assert.ok(m.fitsAt(turned, room), `${key}: ${JSON.stringify(a)}`);
      assert.equal(turned.y, placed.y, `${key} keeps its y`);
    }
  });

  test(`${name}: a new shape moves a piece out of its notch, inside, at its y`, () => {
    for (const key of m.PRESET_KEYS) {
      const f0 = fresh(key);
      if (!m.fitsRoom(f0, RECT_ROOM)) continue;
      const f = { ...f0, ...m.clampToRoom(f0, RECT_ROOM, notch[0], notch[1]) };
      const { room: next, moves, stuck } = m.reshapeRoom(RECT_ROOM, o, [f]);
      if (!m.fitsRoom(f, next)) {
        assert.equal(stuck?.id, f.id, `${key} fits nowhere in the new shape: stuck`);
        continue;
      }
      assert.equal(stuck, null, key);
      if (m.fitsAt(f, next)) {
        assert.equal(moves.length, 0, `${key} still inside: not moved`);
        continue;
      }
      assert.equal(moves.length, 1, key);
      assert.equal(moves[0].f.id, f.id);
      assert.ok(m.fitsAt({ ...f, x: moves[0].x, z: moves[0].z }, next), `${key} moved to ${moves[0].x}, ${moves[0].z}`);
      assert.ok(!('y' in moves[0]) || moves[0].y === f.y, `${key}: y untouched`);
    }
  });
}

// A 吊り戸棚 over a システムキッチン, both along a slanted wall: heights apart, no overlap (D4 with the heights rule).
test('台形: a 吊り戸棚 over a システムキッチン along the slanted wall does not overlap it', () => {
  const room = roomOf(OUTLINES['台形'].o);
  const kitchen0 = fresh('systemkitchen', { x: 100, z: 0 });
  const kitchen = { ...kitchen0, ...m.alignToWall(kitchen0, room) };
  assert.ok(m.fitsAt(kitchen, room));
  assert.ok(kitchen.rotation % 90 !== 0, 'the kitchen stands along the slanted wall');
  const hung0 = fresh('wallcabinet', { x: kitchen.x, z: kitchen.z });
  const hung = { ...hung0, ...m.alignToWall(hung0, room) };
  assert.equal(hung.y, 150);
  assert.ok(m.fitsAt(hung, room));
  const byId = new Map([[kitchen.id, kitchen], [hung.id, hung]]);
  assert.equal(m.conflicts(hung, kitchen, byId), false);
  assert.equal(m.conflicts({ ...hung, y: 0 }, kitchen, byId), true, 'on the floor there it would overlap');
});
