// The editor's pure helpers: cm parsing and the cm → relative-size conversion used by row heights and cell widths.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCm, redistribute, toWeights } from '../../js/editor.js';
import * as m from '../../js/model.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

test('parseCm reads what people type', () => {
  assert.equal(parseCm('120'), 120);
  assert.equal(parseCm(' 120 '), 120);
  assert.equal(parseCm('１２０'), 120);
  assert.equal(parseCm('１２０．５'), 120.5);
  assert.equal(parseCm('120cm'), 120);
  assert.equal(parseCm('120 CM'), 120);
  assert.equal(parseCm('120センチ'), 120);
  assert.equal(parseCm('1,200'), 1200);
  assert.equal(parseCm('.5'), 0.5);
  assert.equal(parseCm('ー5'), -5);
  assert.equal(parseCm('12.345'), 12.3);
  for (const bad of ['', '   ', 'abc', '12a', '1-2', '--5', 'cm', null, undefined]) assert.ok(Number.isNaN(parseCm(bad)), String(bad));
});

test('redistribute keeps the total and lets the following sizes absorb the change', () => {
  const r = redistribute([20, 30, 50], 0, 30, 3);
  assert.ok(r.sizes);
  close(r.sizes[0], 30);
  close(r.sizes[1] + r.sizes[2], 70);
  close(r.sizes[1] / r.sizes[2], 30 / 50); // in proportion
  // The last one takes from the ones before it.
  const last = redistribute([20, 30, 50], 2, 40, 3);
  close(last.sizes[2], 40);
  close(last.sizes[0] + last.sizes[1], 60);
  close(last.sizes[0] / last.sizes[1], 20 / 30);
});

test('redistribute pins shares at the minimum and reports an impossible target', () => {
  const r = redistribute([10, 10, 80], 0, 90, 3);
  close(r.sizes[0], 90);
  assert.ok(r.sizes.every((s) => s >= 3 - 1e-9), JSON.stringify(r.sizes));
  close(r.sizes.reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(redistribute([10, 10, 80], 0, 96, 3).range, [3, 94]);
  assert.deepEqual(redistribute([10, 10, 80], 1, 1, 3).range, [3, 87]);
});

test('toWeights averages 1 and stays inside the model limits', () => {
  const w = toWeights([10, 20, 30], m.LIMITS);
  close(w.reduce((a, b) => a + b, 0) / 3, 1, 1e-3);
  close(w[1] / w[0], 2, 1e-3);
  const extreme = toWeights([1, 1000], m.LIMITS);
  assert.ok(extreme.every((x) => x >= m.LIMITS.weightMin && x <= m.LIMITS.weightMax), JSON.stringify(extreme));
});

test('a row height typed in cm comes out of computeCells', () => {
  const chest = m.createFurniture('chest');
  const rows = [];
  for (const c of m.computeCells(chest)) if (c.col === 0) rows[c.row] = c.y1 - c.y0;
  const r = redistribute(rows, 1, 30, m.LIMITS.minCell);
  const layout = m.normalizeLayout(chest.layout);
  toWeights(r.sizes, m.LIMITS).forEach((h, i) => { layout.rows[i].h = h; });
  const after = [];
  for (const c of m.computeCells({ ...chest, layout })) if (c.col === 0) after[c.row] = c.y1 - c.y0;
  close(after[1], 30, 0.05);
  close(after[0], rows[0], 0.05); // rows above are untouched
  assert.deepEqual(m.validateFurniture({ ...chest, layout }), []);
});
