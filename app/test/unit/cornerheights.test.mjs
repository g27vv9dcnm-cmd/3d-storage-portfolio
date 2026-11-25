// 角の高さ (2026-11-20): a corner's top lowered; the ceiling is the upper hull of the corners' tops.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../js/model.js';

const rect = [{ id: 'back', x: -180, z: -135 }, { id: 'right', x: 180, z: -135 }, { id: 'front', x: 180, z: 135 }, { id: 'left', x: -180, z: 135 }];
const L = [{ id: 'a', x: -180, z: -135 }, { id: 'b', x: 180, z: -135 }, { id: 'c', x: 180, z: 25 }, { id: 'd', x: 80, z: 25 }, { id: 'e', x: 80, z: 135 }, { id: 'f', x: -180, z: 135 }];
const room = (cornerHeights, o = {}) => ({ id: 'r', name: 'テスト', width: 360, depth: 270, height: 240, outline: rect, cornerHeights, ...o });
const near = (a, b) => Math.abs(a - b) < 1e-6;

test('one corner lowered: its top there, the others and the far half flat', () => {
  const r = room([{ corner: 'right', height: 180 }]);
  assert.ok(near(m.cornerTop(r, 'right'), 180));
  for (const c of ['back', 'front', 'left']) assert.ok(near(m.cornerTop(r, c), 240));
  assert.ok(near(m.ceilingAt(r, 180, 0), 210), 'the right wall\'s middle, half way');
  assert.ok(near(m.ceilingAt(r, -100, 50), 240), 'past the diagonal: flat');
  assert.ok(m.shapedCeiling(r));
});

test('two opposite corners lowered: each reached, a ridge between', () => {
  const r = room([{ corner: 'right', height: 160 }, { corner: 'left', height: 200 }]);
  assert.ok(near(m.cornerTop(r, 'right'), 160));
  assert.ok(near(m.cornerTop(r, 'left'), 200));
  assert.ok(near(m.ceilingAt(r, 0, 0), 240), 'the ridge back–front stays at the room height');
});

test('a corner as high as the room or more: no planes', () => {
  assert.deepEqual(m.roomCornerPlanes(room([{ corner: 'right', height: 240 }])), []);
  assert.deepEqual(m.roomCornerPlanes(room([])), []);
});

test('ceilingOver and the hit test see a lowered corner', () => {
  const r = room([{ corner: 'right', height: 120 }]);
  const f = { id: 'f', roomId: 'r', type: 'custom', x: 150, z: -105, width: 40, depth: 40, height: 180, rotation: 0 };
  assert.ok(m.ceilingOver(r, f) < 180);
  assert.equal(m.hitsCeiling(f, r, new Map()), true);
});

test('an inner (dented) corner of an L cannot be lowered; the others can', () => {
  const ids = m.hullCornerIds(L);
  assert.deepEqual([...ids].sort(), ['a', 'b', 'c', 'e', 'f']);
  const r = { id: 'r', width: 360, depth: 270, height: 240, outline: L };
  assert.match(m.cornerHeightProblem(r, 'd', 150), /へこんだ角/);
  assert.equal(m.cornerHeightProblem(r, 'c', 150), null);
  assert.ok(near(m.cornerTop({ ...r, cornerHeights: [{ corner: 'c', height: 150 }] }, 'c'), 150));
});

test('limits: 30 cm up to the room height − 1; validateRoom asks for a room high enough', () => {
  assert.match(m.cornerHeightProblem(room(), 'right', 20), /30〜239cm/);
  assert.equal(m.cornerHeightProblem(room(), 'right', 239), null);
  assert.equal(m.cornerHeightMin([{ corner: 'right', height: 180.5 }]), 182);
  assert.ok(m.validateRoom(room([{ corner: 'right', height: 200 }], { height: 150 })).some((e) => e.includes('角の高さが200cm')));
  assert.deepEqual(m.validateRoom(room([{ corner: 'right', height: 200 }])), []);
});

test('normalizeCornerHeights keeps the corners of the outline, in its order', () => {
  assert.deepEqual(m.normalizeCornerHeights([{ corner: 'left', height: 100 }, { corner: 'gone', height: 100 }, { corner: 'back', height: 'x' }, { corner: 'right', height: 150 }, { corner: 'left', height: 50 }], rect),
    [{ corner: 'right', height: 150 }, { corner: 'left', height: 100 }]);
});

test('a reshape keeps the corners still on the hull, drops one dented in', () => {
  const r = room([{ corner: 'right', height: 150 }, { corner: 'left', height: 200 }]);
  const dented = [{ id: 'back', x: -180, z: -135 }, { id: 'right', x: 100, z: -60 }, { id: 'x', x: 180, z: -135 }, { id: 'front', x: 180, z: 135 }, { id: 'left', x: -180, z: 135 }];
  assert.deepEqual(m.cornerHeightsAfterReshape(r, dented), [{ corner: 'left', height: 200 }]);
  const { room: next } = m.reshapeRoom(r, dented, []);
  assert.deepEqual(next.cornerHeights, [{ corner: 'left', height: 200 }]);
});

test('a corner a hair off a straight wall is no hull corner', () => {
  const o = [{ id: 'a', x: -180, z: -135 }, { id: 'm', x: 0, z: -135.0005 }, { id: 'b', x: 180, z: -135 }, { id: 'c', x: 180, z: 135 }, { id: 'd', x: -180, z: 135 }];
  assert.equal(m.hullCornerIds(o).has('m'), false);
});
