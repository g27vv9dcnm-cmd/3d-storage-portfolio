// 壁を押し出す・角を斜めに切る (design 2026-11-15): pushWall and cutCorner.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as s from '../../js/roomshape.js';

const M = s.SHAPE_MSG;
const corner = (id, x, z) => ({ id, x, z });
const freeze = (o) => Object.freeze(o.map((p) => Object.freeze({ ...p })));
// 360 × 270, the sample room: back wall from (-180,-135) to (180,-135), out of the room is −z.
const R = freeze([corner('back', -180, -135), corner('right', 180, -135), corner('front', 180, 135), corner('left', -180, 135)]);
const L = freeze([corner('back', -180, -135), corner('right', 180, -135), corner('cl0001', 180, 25), corner('cl0002', 40, 25),
  corner('front', 40, 135), corner('left', -180, 135)]);
const AREA = 360 * 270;
const seq = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const area = (o) => Math.round(s.signedArea(o));
const xz = (o) => o.map(({ x, z }) => [x, z]);
const ok = (res) => {
  assert.ok(res.outline, `error: ${res.error}`);
  assert.equal(s.outlineProblem(res.outline), null);
  assert.equal(new Set(res.outline.map((p) => p.id)).size, res.outline.length, 'ids are unique');
  return res.outline;
};

test('pushWall: part of a wall out, parallel (a bump of four new corners)', () => {
  const o = ok(s.pushWall(R, 'back', { from: 120, width: 120, d1: 50, d2: 50 }, { rand: seq() }));
  assert.equal(o.length, 8);
  assert.equal(area(o), AREA + 120 * 50);
  assert.deepEqual(xz(o).slice(0, 6), [[-180, -135], [-60, -135], [-60, -185], [60, -185], [60, -135], [180, -135]]);
  assert.deepEqual(o.map((p) => p.id).filter((id) => ['back', 'right', 'front', 'left'].includes(id)), ['back', 'right', 'front', 'left']);
});

test('pushWall: different ends slant the moved part (イ)', () => {
  const o = ok(s.pushWall(R, 'back', { from: 120, width: 120, d1: 30, d2: 90 }));
  assert.equal(o.length, 8);
  assert.equal(area(o), AREA + 120 * 60);
  const slant = s.wallsOf(o)[2];
  assert.ok(Math.abs(slant.uz) > 0.1, 'the moved wall is not along x');
});

test('pushWall: the whole wall with one end only makes a slanted wall and no spur', () => {
  const o = ok(s.pushWall(R, 'back', { from: 0, width: 360, d1: 0, d2: 90 }));
  assert.equal(o.length, 4);
  assert.equal(area(o), AREA + (360 * 90) / 2);
  assert.deepEqual(xz(o), [[-180, -135], [180, -225], [180, 135], [-180, 135]]);
  assert.ok(o.some((p) => p.id === 'back'));
});

test('pushWall: the whole wall moved in stretches nothing it should not', () => {
  const o = ok(s.pushWall(R, 'front', { from: 0, width: 360, d1: -60, d2: -60 }));
  assert.equal(o.length, 4);
  assert.equal(area(o), AREA - 360 * 60);
});

test('pushWall: in, a dent', () => {
  const o = ok(s.pushWall(R, 'front', { from: 60, width: 240, d1: -40, d2: -40 }));
  assert.equal(o.length, 8);
  assert.equal(area(o), AREA - 240 * 40);
});

test('pushWall: no move is the same shape', () => {
  const res = s.pushWall(R, 'back', { from: 100, width: 100, d1: 0, d2: 0 });
  assert.equal(res.same, true);
  assert.equal(area(res.outline), AREA);
});

test('pushWall: refusals', () => {
  assert.equal(s.pushWall(R, 'back', { from: 0, width: 360, d1: 0, d2: -300 }).error, M.pushBad, 'past the far wall');
  assert.equal(s.pushWall(R, 'back', { from: 0, width: 360, d1: -270, d2: -270 }).error, M.pushBad, 'flat');
  assert.equal(s.pushWall(R, 'back', { from: 100, width: 20, d1: 50 }).error, M.wallShort, 'a part under 30 cm');
  assert.equal(s.pushWall(R, 'back', { from: 100, width: 100, d1: 20, d2: 'x' }).error, M.numberOnly);
  assert.equal(s.pushWall(R, 'nope', { from: 0, width: 100, d1: 20 }).error, M.data);
  assert.equal(s.pushWall(R, 'back', { from: 100, width: 100, d1: 10, d2: 10 }).error, M.pushBad, 'walls of 10 cm');
  // 6 corners and a bump of 4 make 10; another bump would make 14
  const once = ok(s.pushWall(L, 'back', { from: 100, width: 100, d1: 40 }));
  assert.equal(once.length, 10);
  assert.equal(s.pushWall(once, 'left', { from: 60, width: 100, d1: 40 }).error, M.cornersMax);
});

test('pushWall: the input is not changed', () => {
  const before = JSON.stringify(R);
  s.pushWall(R, 'back', { from: 120, width: 120, d1: 30, d2: 90 });
  assert.equal(JSON.stringify(R), before);
});

test('cutCorner: a right-angle corner, equal sides (ア)', () => {
  const o = ok(s.cutCorner(R, 'right', 60, 60, { rand: seq() }));
  assert.equal(o.length, 5);
  assert.equal(area(o), AREA - 1800);
  assert.deepEqual(xz(o), [[-180, -135], [120, -135], [180, -75], [180, 135], [-180, 135]]);
  assert.equal(o[2].id, 'right', 'the wall after the corner keeps its name');
});

test('cutCorner: different sides change the slant', () => {
  const o = ok(s.cutCorner(R, 'right', 90, 30));
  assert.equal(area(o), AREA - 1350);
});

test('cutCorner: a notch is filled on a slant', () => {
  const o = ok(s.cutCorner(L, 'cl0002', 60, 60));
  assert.equal(o.length, 7);
  assert.equal(area(o), area(L) + 1800);
});

test('cutCorner: lengths are kept to the walls; the whole wall merges into its far corner', () => {
  const o = ok(s.cutCorner(R, 'right', 999, 60));
  assert.equal(o.length, 4);
  assert.equal(area(o), AREA - (360 * 60) / 2);
});

test('cutCorner: nothing cut, refusals', () => {
  assert.equal(s.cutCorner(R, 'right', 0, 0).same, true);
  assert.equal(s.cutCorner(R, 'right', 20, 20).error, M.cutBad, 'a slant of 28 cm');
  assert.equal(s.cutCorner(R, 'right', 'a', 20).error, M.numberOnly);
  assert.equal(s.cutCorner(R, 'nope', 20, 20).error, M.data);
  const tri = ok(s.cutCorner(R, 'right', 360, 270));
  assert.equal(tri.length, 3, 'both sides the whole wall: a triangle');
});

// Review fixes (2026-11-15)
const T = freeze([corner('back', -180, -135), corner('right', 180, -135), corner('front', 120, 135), corner('left', -120, 135)]);
const S = freeze([corner('back', -180, -135), corner('right', 180, -135), corner('mid', 180, 0), corner('front', 180, 135),
  corner('left', -180, 135)]);

test('pushWall: the whole wall keeps every id and moves its corners along slanted walls beside it', () => {
  const o = ok(s.pushWall(T, 'front', { from: 0, width: 240, d1: -60, d2: -60 }));
  assert.deepEqual(o.map((p) => p.id), ['back', 'right', 'front', 'left']);
  const [, , f, l] = xz(o).map(([x, z]) => [Math.round(x * 100) / 100, z]);
  assert.equal(f[1], 75); assert.equal(l[1], 75);
  assert.ok(f[0] > 120 && l[0] < -120, 'the corners slid out along the slanted walls');
  const r = ok(s.pushWall(R, 'back', { from: 0, width: 360, d1: 50, d2: 50 }));
  assert.deepEqual(r.map((p) => p.id), ['back', 'right', 'front', 'left']);
});

test('pushWall: the whole wall may move under 30 cm', () => {
  const o = ok(s.pushWall(R, 'back', { from: 0, width: 360, d1: 10, d2: 10 }));
  assert.equal(area(o), AREA + 3600);
});

test('pushWall and cutCorner: a straight corner a person added stays', () => {
  const o = ok(s.pushWall(S, 'right', { from: 0, width: 60, d1: 40, d2: 40 }));
  assert.ok(o.some((p) => p.id === 'mid'));
  const c = ok(s.cutCorner(S, 'right', 60, 60));
  assert.ok(c.some((p) => p.id === 'mid'));
});

test('cutCorner: the whole length of a wall keeps the far corner id', () => {
  const o = ok(s.cutCorner(R, 'right', 60, 999));
  assert.equal(o.length, 4);
  assert.ok(o.some((p) => p.id === 'front'));
});
