// Doors and windows under sloped ceilings (joined 2026-11-18): placed, fitted and checked against the ceiling over them.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../js/model.js';

const outline = [{ id: 'back', x: -180, z: -135 }, { id: 'right', x: 180, z: -135 }, { id: 'front', x: 180, z: 135 }, { id: 'left', x: -180, z: 135 }];
const room = (openings = []) => ({ id: 'r', width: 360, depth: 270, height: 240, outline, slopes: [{ wall: 'back', low: 120, run: 140 }], openings });

test('a new window on the sloped wall is made lower to stay under its ceiling', () => {
  const { opening } = m.fitOpening(room(), 'back', 'window', { rand: () => 0.1 });
  assert.ok(opening);
  assert.ok(opening.sill + opening.height <= 120 + 1e-6, JSON.stringify(opening));
});

test('a door on the sloped wall is shortened to the low height', () => {
  const { opening } = m.fitOpening(room(), 'back', 'door', { rand: () => 0.1 });
  assert.equal(opening.height, 120);
});

test('an opening higher than the sloped ceiling over it is refused; on a flat wall it may be as high as the room', () => {
  const tall = { id: 'o1', kind: 'window', wall: 'back', offset: 100, width: 80, height: 110, sill: 90 };
  assert.equal(m.openingProblem(room(), tall), m.OPENING_MSG.ceiling);
  assert.equal(m.openingProblem(room(), { ...tall, wall: 'front' }), null);
  // on the side wall, near the back the ceiling is low, far from it the room's height
  const side = { id: 'o2', kind: 'tallWindow', wall: 'right', offset: 5, width: 60, height: 200, sill: 0 };
  assert.equal(m.openingProblem(room(), side), m.OPENING_MSG.ceiling);
  assert.equal(m.openingProblem(room(), { ...side, offset: 200 }), null);
});

test('one stored too high is shown cut at the sloped ceiling', () => {
  const o = { id: 'o1', kind: 'tallWindow', wall: 'back', offset: 100, width: 80, height: 180, sill: 0 };
  const [p] = m.placedOpenings(room([o]));
  assert.equal(p.y1, 120);
  assert.equal(p.clipped, true);
});
