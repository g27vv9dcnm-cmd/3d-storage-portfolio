// Room outlines (design 2026-11-05 §6–§7): the implicit rectangle, walls and angles, the check, templates, lengths and
// angles typed in, corners added and removed, comparing, snapping, what lies inside and clipping.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as s from '../../js/roomshape.js';

const M = s.SHAPE_MSG;
const corner = (id, x, z) => ({ id, x, z });
const freeze = (o) => Object.freeze(o.map((p) => Object.freeze({ ...p })));   // no function may change its input
// The fixtures of the plan (docs/superpowers/plans/2026-11-05-room-shape.md).
const R = freeze([corner('back', -180, -135), corner('right', 180, -135), corner('front', 180, 135), corner('left', -180, 135)]);
const L = freeze([corner('back', -180, -135), corner('right', 180, -135), corner('cl0001', 180, 25), corner('cl0002', 40, 25),
  corner('front', 40, 135), corner('left', -180, 135)]);
const T = freeze([corner('back', -180, -135), corner('right', 90, -135), corner('front', 180, 135), corner('left', -180, 135)]);
const C = freeze([corner('back', -180, -135), corner('right', 180, -135), corner('cc0001', 180, 55), corner('front', 100, 135),
  corner('left', -180, 135)]);
const BOUNDS = { x0: -180, x1: 180, z0: -135, z1: 135 };
const abc = (...pts) => freeze(pts.map(([x, z], i) => corner('abcdefghijklm'[i], x, z)));
const at = (o, id) => o.find((p) => p.id === id);
const pos = (o) => o.map(({ x, z }) => ({ x, z }));
// A fixed rand (a small LCG), so the new ids are the same on every run.
const seq = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// Numbers to 1e-6, at any depth.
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
// An edit's outline, with the corners that moved (by id) where expected and the others where they were.
function moved(result, before, changes, msg = '') {
  assert.ok(result.outline, `${msg}: ${JSON.stringify(result)}`);
  near(result.outline, before.map((p) => ({ ...p, ...(changes[p.id] ? { x: changes[p.id][0], z: changes[p.id][1] } : {}) })), msg);
}
const angles = (o) => o.map((_, k) => s.cornerAngle(o, k));

test('the implicit rectangle, its walls and corners', () => {
  near(s.rectOutline(360, 270), R);
  assert.equal(s.signedArea(R), 97200);
  const walls = s.wallsOf(R);
  assert.deepEqual(walls.map((w) => w.id), ['back', 'right', 'front', 'left']);
  assert.deepEqual(walls.map((w) => w.index), [0, 1, 2, 3]);
  near(walls.map((w) => w.length), [360, 270, 360, 270]);
  near({ ux: walls[0].ux, uz: walls[0].uz, nx: walls[0].nx, nz: walls[0].nz }, { ux: 1, uz: 0, nx: 0, nz: 1 }, 'back wall');
  near({ nx: walls[1].nx, nz: walls[1].nz }, { nx: -1, nz: 0 }, 'the right wall faces left');
  near(walls[1].a, R[1], 'a wall runs from its corner');
  near(walls[3].b, R[0], 'the last wall ends at the first corner');
  assert.equal(s.isRectOutline(R), true);
  near(angles(R), [90, 90, 90, 90]);
  near(s.outlineBounds(R), BOUNDS);
  assert.equal(s.outlineProblem(R), null);
});

test('rooms with and without an outline', () => {
  const plain = { width: 360, depth: 270 };
  assert.equal(s.isShaped(plain), false);
  assert.equal(s.isShaped({ ...plain, outline: L }), true);
  assert.equal(s.isShaped(null), false);
  near(s.roomOutline(plain), R);
  assert.equal(s.roomOutline({ ...plain, outline: L }), L, 'the outline itself');
  near(s.roomBounds({ width: 300, depth: 200 }), { x0: -150, x1: 150, z0: -100, z1: 100 });
  near(s.roomBounds({ ...plain, outline: freeze([corner('a', 0, -135), corner('b', 600, -135), corner('c', 600, 135), corner('d', 0, 135)]) }),
    { x0: 0, x1: 600, z0: -135, z1: 135 }, 'bounds away from the origin');
  assert.equal(s.isRectRoom(plain), true);
  assert.equal(s.isRectRoom({ ...plain, outline: R }), true);
  assert.equal(s.isRectRoom({ ...plain, outline: L }), false);
  assert.equal(s.isRectRoom({ ...plain, outline: T }), false, 'four corners, one wall slanted');
  assert.equal(s.isRectOutline(L), false);
  assert.equal(s.isRectOutline(freeze([corner('back', -180, -135), corner('right', 220, -135), corner('front', 220, 135), corner('left', -180, 135)])), true);
});

test('wall lengths and corner angles of L, T and C', () => {
  near(s.wallsOf(L).map((w) => w.length), [360, 160, 140, 110, 220, 270]);
  near(angles(L), [90, 90, 90, 270, 90, 90]);
  near(s.wallsOf(T).map((w) => w.length), [270, 284.604989, 360, 270]);
  near(angles(T), [90, 108.434949, 71.565051, 90]);
  near(s.wallsOf(C)[2].length, 113.137085, 'the cut wall');
  near(angles(C), [90, 90, 135, 135, 90]);
  assert.equal(s.signedArea(L), 81800);
  for (const o of [L, T, C]) assert.equal(s.outlineProblem(o), null);
});

test('templateOutline: rectangle, L, trapezoid and cut corner over the bounds', () => {
  near(s.templateOutline('rect', BOUNDS).outline, R);
  const l = s.templateOutline('l', BOUNDS, { rand: seq() }).outline;
  near(pos(l), pos(L));
  const ids = l.map((p) => p.id);
  assert.deepEqual([ids[0], ids[1], ids[4], ids[5]], ['back', 'right', 'front', 'left']);
  for (const id of [ids[2], ids[3]]) assert.match(id, /^c[a-z0-9]{5}$/);
  assert.notEqual(ids[2], ids[3]);
  assert.equal(s.signedArea(l), 81800);
  near(s.templateOutline('trapezoid', BOUNDS).outline, T);
  const c = s.templateOutline('cut', BOUNDS, { rand: seq(11) }).outline;
  near(pos(c), pos(C));
  assert.deepEqual([c[0].id, c[1].id, c[3].id, c[4].id], ['back', 'right', 'front', 'left']);
  assert.match(c[2].id, /^c[a-z0-9]{5}$/);
  for (const o of [l, c, s.templateOutline('rect', BOUNDS).outline, s.templateOutline('trapezoid', BOUNDS).outline]) {
    assert.equal(s.outlineProblem(o), null);
  }
  // The same rand, the same ids.
  assert.deepEqual(s.templateOutline('l', BOUNDS, { rand: seq() }).outline.map((p) => p.id), ids);
  assert.deepEqual(s.TEMPLATES, [{ kind: 'rect', label: '長方形' }, { kind: 'l', label: 'L字' }, { kind: 'trapezoid', label: '台形' }, { kind: 'cut', label: '角が斜め' }]);
});

test('templateOutline: rooms too small for a shape', () => {
  const box = (w, d) => ({ x0: -w / 2, x1: w / 2, z0: -d / 2, z1: d / 2 });
  for (const [w, d] of [[55, 200], [200, 55]]) {
    assert.deepEqual(s.templateOutline('l', box(w, d)), { error: M.templateSmall }, `l ${w}×${d}`);
    assert.deepEqual(s.templateOutline('cut', box(w, d)), { error: M.templateSmall }, `cut ${w}×${d}`);
    const t = s.templateOutline('trapezoid', box(w, d));
    assert.ok(t.outline, `trapezoid ${w}×${d}`);
    assert.equal(s.outlineProblem(t.outline), null);
  }
  for (const kind of ['l', 'trapezoid', 'cut']) {
    const t = s.templateOutline(kind, box(60, 60), { rand: seq() });
    assert.ok(t.outline, `${kind} 60×60`);
    assert.equal(s.outlineProblem(t.outline), null, kind);
  }
  assert.deepEqual(s.templateOutline('round', BOUNDS), { error: M.data });
  assert.deepEqual(s.templateOutline('rect', box(2100, 300)), { error: M.size }, 'only outlines that pass');
});

// Outlines that fail the check, with the sentence each gets (design §7.1, in the order of the checks).
const FAILING = [
  [null, M.corners, 'no array'],
  [abc([0, 0], [100, 0]), M.corners, '2 corners'],
  [freeze(Array.from({ length: 13 }, (_, i) => corner(`k${i}`, 100 * Math.cos(-i), 100 * Math.sin(-i)))), M.corners, '13 corners'],
  [[R[0], R[1], R[2], { ...R[3], id: 'back' }], M.data, 'a duplicate id'],
  [[R[0], R[1], R[2], { ...R[3], id: '' }], M.data, 'an empty id'],
  [[R[0], R[1], { ...R[2], x: 4001 }, R[3]], M.data, 'x 4001'],
  [[R[0], R[1], { ...R[2], x: NaN }, R[3]], M.data, 'x NaN'],
  [[R[0], R[1], { ...R[2], x: '10' }, R[3]], M.data, 'a numeric string'],
  [[...R].reverse(), M.data, 'counterclockwise'],
  [[R[0], null, R[2], R[3]], M.data, 'a corner that is no object'],
  [abc([0, 0], [29.9, 0], [29.9, 100], [0, 100]), M.wallShort, 'a wall of 29.9'],
  [abc([0, 0], [100, 0], [100, 100], [70.0001, 100], [0, 100]), M.wallShort, 'a wall of 29.9999'],
  [s.rectOutline(100, 45), M.size, '45 deep'],
  [s.rectOutline(2001, 300), M.size, '2001 wide'],
  [abc([0, 0], [300, 0], [300, 300], [0, 300], [400, 150]), M.cross, 'crossing walls'],
  [abc([0, 0], [300, 0], [300, 200], [300, 100], [0, 200]), M.cross, 'folds back'],
  [abc([0, 0], [200, 0], [200, 200], [100, 0.0000005], [0, 200]), M.cross, 'a corner on a wall'],
];

test('outlineProblem: the checks of design §7.1, in their order', () => {
  for (const [o, msg, label] of FAILING) assert.equal(s.outlineProblem(o), msg, label);
  assert.equal(s.outlineProblem(abc([0, 0], [100, 0], [100, 100], [70.0000001, 100], [0, 100])), null,
    'a wall of 29.9999999 and a 180° corner pass');
  assert.equal(s.outlineProblem(s.rectOutline(2000, 50)), null);
  assert.equal(s.outlineProblem(s.rectOutline(2000.0000004, 49.9999996)), null, 'width and depth as stored (to 1e-6)');
  assert.equal(s.outlineProblem(s.rectOutline(300, 49.999999)), M.size);
});

test('editProblem: an edit that turns the room inside out makes walls cross', () => {
  // 角3 of the sample dragged past 角1: its corners run the other way round.
  const past = [R[0], R[1], { ...R[2], x: -230, z: -180 }, R[3]];
  assert.equal(s.outlineProblem(past), M.data, 'the check itself is as design §7.1 has it');
  assert.equal(s.editProblem(past), M.cross);
  assert.equal(s.editProblem([...R].reverse()), M.cross, 'a rectangle the other way round');
  assert.equal(s.editProblem(abc([0, 0], [0, 100], [20, 100], [20, 0])), M.wallShort, 'the other checks, made on it turned back');
  assert.equal(s.editProblem(abc([0, 0], [100, 0], [200, 0])), M.cross, 'flat');
  for (const [o, msg, label] of FAILING.filter(([, , label]) => label !== 'counterclockwise')) assert.equal(s.editProblem(o), msg, label);
  assert.equal(s.editProblem([...[R[0], R[1], R[2], { ...R[3], id: 'back' }]].reverse()), M.data, 'a duplicate id the other way round');
  for (const o of [R, L, T, C]) assert.equal(s.editProblem(o), null);
});

test('normalizeOutline keeps { id, x, z } of an outline that passes, else null', () => {
  const extra = L.map((p, i) => (i === 2 ? { ...p, label: '窓の横' } : p));
  const n = s.normalizeOutline(extra);
  assert.deepEqual(n, L.map(({ id, x, z }) => ({ id, x, z })));
  assert.notEqual(n[0], L[0], 'copies');
  for (const [o, , label] of FAILING) assert.equal(s.normalizeOutline(o), null, label);
});

test('newCornerId: c and five of [a-z0-9], unused in the outline', () => {
  const rand = seq(3);
  const taken = [...L];
  for (let i = 0; i < 50; i++) {
    const id = s.newCornerId(taken, rand);
    assert.match(id, /^c[a-z0-9]{5}$/);
    assert.ok(!taken.some((p) => p.id === id), id);
    taken.push(corner(id, i, i));
  }
  assert.equal(s.newCornerId(L, () => 0), 'caaaaa');
  const stuck = s.newCornerId([...L, corner('caaaaa', 0, 0)], () => 0);
  assert.match(stuck, /^c[a-z0-9]{5}$/, 'a rand that repeats itself still ends');
  assert.notEqual(stuck, 'caaaaa');
  assert.match(s.newCornerId(L), /^c[a-z0-9]{5}$/);
});

test('setWallLength: the end corner moves, the walls after it keep their directions', () => {
  moved(s.setWallLength(R, 'back', 400), R, { right: [220, -135], front: [220, 135] }, 'R back 400');
  moved(s.setWallLength(R, 'right', 300), R, { front: [180, 165], left: [-180, 165] }, 'R right 300');
  const t = s.setWallLength(T, 'right', 300);
  moved(t, T, { front: [184.86833, 149.604989], left: [-180, 149.604989] }, 'T right 300');
  near(angles(t.outline), angles(T), 'T keeps its angles');
  moved(s.setWallLength(L, 'cl0001', 100), L, { cl0002: [80, 25], front: [80, 135] }, 'L cl0001 100');
  moved(s.setWallLength(L, 'cl0001', 200), L, { cl0002: [-20, 25], front: [-20, 135] }, 'L cl0001 200');
  assert.deepEqual(s.setWallLength(L, 'cl0001', 340), { error: M.lengthBad }, 'the front wall would be 20');
  assert.deepEqual(s.setWallLength(L, 'cl0001', 400), { error: M.lengthBad }, 'the front wall would turn round');
  moved(s.setWallLength(L, 'cl0002', 50), L, { front: [40, 75], left: [-180, 75] }, 'L cl0002 50');
  const tri = abc([-100, -100], [100, -100], [0, 100]);
  moved(s.setWallLength(tri, 'a', 300), tri, { b: [200, -100], c: [80, 140] }, 'triangle a 300');
  assert.deepEqual(s.setWallLength(R, 'right', 2100), { error: M.lengthBad }, 'deeper than 2000');
  assert.deepEqual(s.setWallLength(R, 'back', 29), { error: M.wallShort });
  assert.deepEqual(s.setWallLength(R, 'back', NaN), { error: M.numberOnly });
  assert.deepEqual(s.setWallLength(R, 'back', 'abc'), { error: M.numberOnly });
  assert.deepEqual(s.setWallLength(R, 'back', ''), { error: M.numberOnly });
  moved(s.setWallLength(R, 'back', '400'), R, { right: [220, -135], front: [220, 135] }, 'a numeric string');
  assert.deepEqual(s.setWallLength(R, 'nowhere', 300), { error: M.data });
  moved(s.setWallLength(R, 'back', 360), R, {}, 'the same length');
});

test('setCornerAngle: the next wall turns, the walls after it keep their directions', () => {
  moved(s.setCornerAngle(T, 'right', 90), T, { front: [90, 149.604989], left: [-180, 149.604989] }, 'T right 90');
  const r100 = s.setCornerAngle(R, 'right', 100);
  moved(r100, R, { front: [226.885008, 130.898093], left: [-180, 130.898093] }, 'R right 100');
  near(angles(r100.outline), [90, 100, 80, 90]);
  const r400 = s.setWallLength(R, 'back', 400).outline;
  moved(s.setCornerAngle(r400, 'right', 100), r400, { front: [266.885008, 130.898093], left: [-180, 130.898093] }, 'R back 400, right 100');
  assert.deepEqual(s.setCornerAngle(R, 'right', 300), { error: M.angleBad });
  assert.deepEqual(s.setCornerAngle(R, 'right', 0), { error: M.angleRange });
  assert.deepEqual(s.setCornerAngle(R, 'right', 360), { error: M.angleRange });
  assert.deepEqual(s.setCornerAngle(R, 'right', NaN), { error: M.numberOnly });
  assert.deepEqual(s.setCornerAngle(R, 'nowhere', 90), { error: M.data });
  moved(s.setCornerAngle(L, 'cl0002', 270), L, {}, 'the same angle');
});

test('setCornerAngle: the turned wall may turn by 90° or more; only the walls that stretch keep their way', () => {
  // L's notch (270°) made straight, 135° and 90°: the wall cl0002 turns by 90°, 135° and 180° (design §7.3 refuses a
  // wall that stretches the wrong way, not the wall the angle turns).
  const straight = s.setCornerAngle(L, 'cl0002', 180);
  moved(straight, L, { front: [-70, 25], left: [-180, 25] }, 'L cl0002 180: a 360 × 160 room');
  near(angles(straight.outline), [90, 90, 90, 180, 180, 90]);
  const slant = s.setCornerAngle(L, 'cl0002', 135);
  moved(slant, L, { front: [-37.781746, -52.781746], left: [-180, -52.781746] }, 'L cl0002 135');
  near(s.cornerAngle(slant.outline, 3), 135);
  const turned = s.setCornerAngle(L, 'cl0002', 90);
  moved(turned, L, { front: [40, -85], left: [-180, -85] }, 'L cl0002 90');
  near(angles(turned.outline), [90, 90, 90, 90, 270, 90]);
  for (const o of [straight, slant, turned]) assert.equal(s.outlineProblem(o.outline), null);
  // A wall that stretches still may not turn round: R's left wall would.
  assert.deepEqual(s.setCornerAngle(R, 'right', 200), { error: M.angleBad });
});

test('insertCorner and removeCorner', () => {
  const ins = s.insertCorner(R, 'back', { id: 'cab123' });
  assert.equal(ins.id, 'cab123');
  near(ins.outline, [R[0], corner('cab123', 0, -135), R[1], R[2], R[3]]);
  assert.equal(s.outlineProblem(ins.outline), null);
  const fresh = s.insertCorner(R, 'right');
  assert.match(fresh.id, /^c[a-z0-9]{5}$/);
  near(fresh.outline[2], corner(fresh.id, 180, 0));
  const twelve = freeze(Array.from({ length: 12 }, (_, i) => corner(`k${i}`, 300 * Math.cos((i * Math.PI) / 6), 300 * Math.sin((i * Math.PI) / 6))));
  assert.equal(s.outlineProblem(twelve), null);
  assert.deepEqual(s.insertCorner(twelve, 'k0', { id: 'cab123' }), { error: M.cornersMax });
  assert.deepEqual(s.insertCorner(s.rectOutline(59, 100), 'back'), { error: M.cantInsert });
  assert.deepEqual(s.insertCorner(R, 'nowhere'), { error: M.data });
  assert.deepEqual(s.insertCorner(abc([0, 0], [300, 0], [300, 300], [0, 300], [400, 150]), 'a', { id: 'cab123' }), { error: M.cross },
    'only outlines that pass');
  near(s.removeCorner(R, 'right'), { outline: [R[0], R[2], R[3]] });
  assert.deepEqual(s.removeCorner(abc([-100, -100], [100, -100], [0, 100]), 'a'), { error: M.cornersMin });
  assert.deepEqual(s.removeCorner(abc([0, 0], [100, 0], [100, 100], [90, 30], [80, 100], [0, 100]), 'd'), { error: M.wallShort });
  assert.deepEqual(s.removeCorner(R, 'nowhere'), { error: M.data });
  assert.deepEqual(s.removeCorner(abc([0, 0], [400, 0], [400, 400], [360, 400], [360, 40]), 'b'), { error: M.cross },
    'a thin hook turned inside out');
  near(s.removeCorner(ins.outline, 'cab123'), { outline: R }, 'back again');
});

test('sameShape and orientClockwise', () => {
  const ids = ['p', 'q', 'r', 's'];
  const fromFront = [R[2], R[3], R[0], R[1]].map((p, i) => ({ ...p, id: ids[i] }));
  assert.equal(s.sameShape(R, fromFront), true);
  assert.equal(s.sameShape(R, R), true);
  assert.equal(s.sameShape(R, T), false);
  assert.equal(s.sameShape(R, [...R].reverse()), false, 'the other way round');
  assert.equal(s.sameShape(R, L), false);
  assert.equal(s.sameShape(R, R.map((p) => ({ ...p, x: p.x + 1e-7 }))), true, 'within 1e-6');
  const turned = s.orientClockwise([...R].reverse());
  assert.ok(s.signedArea(turned) > 0);
  assert.equal(s.sameShape(turned, R), true);
  near(s.orientClockwise(R), R, 'already clockwise');
});

test('snapCorner: whole cm, onto lines at multiples of 45° from the anchors', () => {
  assert.deepEqual(s.snapCorner({ x: 100.4, z: 3.2 }, [{ x: 0, z: 0 }]), { x: 100, z: 0 });
  assert.deepEqual(s.snapCorner({ x: 70, z: 73 }, [{ x: 0, z: 0 }]), { x: 72, z: 72 });
  assert.deepEqual(s.snapCorner({ x: 42, z: 23 }, [{ x: 180, z: 25 }, { x: 40, z: 300 }]), { x: 40, z: 25 });
  assert.deepEqual(s.snapCorner({ x: 100, z: 20 }, [{ x: 0, z: 0 }]), { x: 100, z: 20 });
  assert.deepEqual(s.snapCorner({ x: 10.6, z: -99.6 }, []), { x: 11, z: -100 });
  assert.deepEqual(s.snapCorner({ x: -3, z: 150 }, [{ x: 0, z: 0 }]), { x: 0, z: 150 }, 'straight down');
});

test('rectInOutline: a turned rectangle inside the outline (touching allowed)', () => {
  const box = (o, x, z, deg = 0) => s.rectInOutline(o, x, z, 45, 22.5, deg);
  assert.equal(box(L, 100, 0), true);
  assert.equal(box(L, 100, 10), false);
  assert.equal(box(L, 0, 100), false);
  assert.equal(box(L, -5, 100), true, 'touching the notch');
  const h = 42.426407 / 2;
  assert.equal(s.rectInOutline(L, 40, 25, h, h, 45), false, 'a square at 45° over the notch corner');
  for (const [x, z] of [[10, 25], [40, -5], [70, 25], [40, 55]]) {
    assert.ok(s.pointInOutline(L, x, z) || Math.abs(x - 40) < 1e-6 || Math.abs(z - 25) < 1e-6, `${x}, ${z}`);
  }
  assert.equal(s.rectInOutline(T, 100, 0, 30, 15, 0), true, 'a corner on the slanted wall');
  assert.equal(s.rectInOutline(T, 101, 0, 30, 15, 0), false);
  assert.equal(s.rectInOutline(R, 135, -112.5, 45, 22.5, 0), true, 'in a corner of the rectangle');
  assert.equal(s.rectInOutline(R, 157.5, 90, 45, 22.5, 90), true, 'turned 90 against the right wall');
  assert.equal(s.rectInOutline(R, 158, 90, 45, 22.5, 90), false);
});

test('pointInOutline and clipToOutline', () => {
  assert.equal(s.pointInOutline(L, 100, 80), false, 'in the notch');
  assert.equal(s.pointInOutline(L, 0, 0), true);
  assert.equal(s.pointInOutline(L, 40, 80), false, 'on a wall');
  assert.equal(s.pointInOutline(L, 200, 0), false);
  near(s.clipToOutline(L, -180, 50, 180, 50), [[-180, 50, 40, 50]]);
  near(s.clipToOutline(L, -300, 0, 300, 0), [[-180, 0, 180, 0]]);
  near(s.clipToOutline(L, 100, -200, 100, 200), [[100, -135, 100, 25]]);
  near(s.clipToOutline(L, -180, 25, 180, 25), [[-180, 25, 40, 25]], 'along the notch wall');
  near(s.clipToOutline(L, -200, 135, 200, 135), [], 'on the front wall');
  near(s.clipToOutline(T, -180, -100, 180, -100), [[-180, -100, 101.666667, -100]]);
});
