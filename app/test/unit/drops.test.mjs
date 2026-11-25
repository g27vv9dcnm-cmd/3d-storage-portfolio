// 下がり天井 (joined 2026-11-18): boxes that lower the ceiling over part of a room.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../js/model.js';

const outline = [{ id: 'back', x: -180, z: -135 }, { id: 'right', x: 180, z: -135 }, { id: 'front', x: 180, z: 135 }, { id: 'left', x: -180, z: 135 }];
const box = (o = {}) => ({ id: 'dabc12', x: 0, z: 0, width: 100, depth: 80, low: 200, ...o });
const room = (drops, o = {}) => ({ id: 'r', width: 360, depth: 270, height: 240, outline, drops, ...o });

test('normalizeDrops keeps good boxes, drops bad ones and repeats', () => {
  const out = m.normalizeDrops([box(), box(), { ...box(), id: 'd2', width: 5 }, { ...box(), id: 'd3', low: 'x' }, null, box({ id: 'd4', low: 10 })]);
  assert.deepEqual(out, [box()]);
  assert.equal(m.normalizeDrops([]), null);
  assert.equal(m.normalizeDrops('no'), null);
});

test('roomDrops clamps to the room bounds and skips boxes not below the ceiling', () => {
  const list = m.roomDrops(room([box({ x: 170, width: 100 }), box({ id: 'd2', low: 240 })]));
  assert.equal(list.length, 1);
  assert.equal(list[0].x1, 180);
  assert.equal(list[0].x0, 120);
});

test('ceilingAt is low under a box and the room height beside it', () => {
  const r = room([box()]);
  assert.equal(m.ceilingAt(r, 0, 0), 200);
  assert.equal(m.ceilingAt(r, 100, 0), 240);
  assert.equal(m.shapedCeiling(r), true);
  assert.equal(m.shapedCeiling(room(undefined)), false);
});

test('ceilingOver finds a box hanging over the middle of a big piece', () => {
  const r = room([box({ width: 20, depth: 20 })]);
  const f = { width: 200, depth: 60, height: 100, x: 0, z: 0, rotation: 0 };
  assert.equal(m.ceilingOver(r, f), 200);
  assert.equal(m.ceilingOver(r, f, 0, 100), 240);
});

test('dropProblem names what is wrong', () => {
  const r = room([]);
  assert.equal(m.dropProblem(r, box()), null);
  assert.match(m.dropProblem(r, box({ width: 5 })), /横幅/);
  assert.match(m.dropProblem(r, box({ depth: 3000 })), /奥行き/);
  assert.match(m.dropProblem(r, box({ low: 240 })), /30〜239cm/);
  assert.match(m.dropProblem(r, box({ x: 500 })), /部屋の外/);
  assert.match(m.dropProblem(r, { ...box(), id: '' }), /正しくありません/);
});

test('defaultDrop fits the room and is below its ceiling', () => {
  const r = room([]);
  const d = m.defaultDrop(r, { rand: () => 0.3 });
  assert.equal(m.dropProblem(r, d), null);
  assert.ok(d.low < 240);
  assert.match(d.id, /^d[a-z0-9]{5}$/);
});

test('dropsAfterReshape trims boxes to the new bounds and drops ones left outside', () => {
  const small = [{ id: 'a', x: -100, z: -60 }, { id: 'b', x: 100, z: -60 }, { id: 'c', x: 100, z: 60 }, { id: 'd', x: -100, z: 60 }];
  const out = m.dropsAfterReshape(room([box({ x: 90, width: 40 }), box({ id: 'd2', x: 160, width: 30 })]), small);
  assert.equal(out.length, 1);
  assert.equal(out[0].x + out[0].width / 2, 100);
  assert.equal(m.dropsAfterReshape(room(undefined), small), undefined);
});

test('a door under a box is made no higher than the box', () => {
  const r = room([box({ x: 0, z: -110, width: 360, depth: 50, low: 180 })], { openings: [] });
  const { opening } = m.fitOpening(r, 'back', 'door', { rand: () => 0.1 });
  assert.ok(opening && opening.height <= 180, JSON.stringify(opening));
  const flat = m.fitOpening(room(undefined, { openings: [] }), 'back', 'door', { rand: () => 0.1 }).opening;
  assert.ok(flat.height > 180);
});

test('validateRoom accepts drops and refuses a broken list', () => {
  assert.deepEqual(m.validateRoom({ name: 'a', ...room([box()]) }), []);
  assert.deepEqual(m.validateRoom({ name: 'a', ...room('x') }), ['下がり天井のデータが正しくありません']);
});

test('in an L-shaped room a box in the notch is outside, one across its corner sticks out, and a new box avoids the notch', () => {
  const L = [{ id: 'a', x: -180, z: -135 }, { id: 'b', x: 0, z: -135 }, { id: 'c', x: 0, z: 0 }, { id: 'e', x: 180, z: 0 }, { id: 'f', x: 180, z: 135 }, { id: 'g', x: -180, z: 135 }];
  const r = { id: 'r', width: 360, depth: 270, height: 240, outline: L, drops: [] };
  assert.match(m.dropProblem(r, box({ x: 90, z: -70, width: 60, depth: 60 })), /部屋の外/);
  assert.equal(m.dropProblem(r, box({ x: 0, z: 0, width: 60, depth: 60 })), null);
  assert.match(m.dropProblem(r, box({ x: 0, z: 0, width: 60, depth: 60 }), { strict: true }), /はみ出して/);
  assert.equal(m.roomDrops({ ...r, drops: [box({ x: 90, z: -70, width: 60, depth: 60 })] }).length, 0);
  const d = m.defaultDrop(r, { rand: () => 0.3 });
  assert.equal(m.dropProblem(r, d, { strict: true }), null, JSON.stringify(d));
});
