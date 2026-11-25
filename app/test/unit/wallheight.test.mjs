// この壁の高さ (2026-11-19): a flat wall made lower slopes the ceiling from it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../js/model.js';

const outline = [{ id: 'back', x: -180, z: -135 }, { id: 'right', x: 180, z: -135 }, { id: 'front', x: 180, z: 135 }, { id: 'left', x: -180, z: 135 }];
const room = (o = {}) => ({ id: 'r', width: 360, depth: 270, height: 240, outline, ...o });

test('a flat wall made lower slopes across the room', () => {
  assert.deepEqual(m.wallHeightSlope(room(), 'back', 180), { low: 180, run: 270 });
  assert.deepEqual(m.wallHeightSlope(room(), 'right', 200), { low: 200, run: 360 });
});

test('a sloped wall keeps its 斜めの幅', () => {
  assert.deepEqual(m.wallHeightSlope(room({ slopes: [{ wall: 'back', low: 120, run: 140 }] }), 'back', 150), { low: 150, run: 140 });
});

test('as high as the ceiling or higher: no slope', () => {
  assert.equal(m.wallHeightSlope(room(), 'back', 240), null);
  assert.equal(m.wallHeightSlope(room(), 'back', 300), null);
});

test('the slope made is one the room accepts', () => {
  const s = m.wallHeightSlope(room(), 'back', 180);
  assert.equal(m.slopeProblem(room(), { wall: 'back', ...s }), null);
});
