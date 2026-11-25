// Design 2026-11-18 (ハンガーラックの形) §4, §5: the front views of the 93 presets. Both painters (ui.js frontView and
// editor.js frontShapes) draw the same list for every preset and for edited racks; the 88 older presets draw what BASE
// drew (test/fixtures/views88.json, written by BASE's own painters: views93-lib.mjs); the five racks draw §4's lists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as m from '../../js/model.js';
import { asJson, paint, stablePiece, withStableIds } from './views-lib.mjs';
import { FIXTURE88 } from './views93-lib.mjs';
import { OLD88, NEW5 } from './keys-lib.mjs';

const EPS = 1e-9;
const near = (actual, expected, msg, tol = 0.01) => {
  assert.equal(actual.length, expected.length, `${msg}: ${JSON.stringify(actual)}`);
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) <= tol + EPS, `${msg} [${i}] ${v} ≉ ${expected[i]}`));
};
const box = (e) => [e.x0, e.x1, e.y0, e.y1];

function variant(f, key) {
  const out = withStableIds({ ...f, layout: m.normalizeLayout(f.layout) }, key);
  assert.deepEqual(m.validateFurniture(out), [], `${key} is a valid piece`);
  return out;
}
const edited = (key, edit, size = {}) => {
  const f = { ...stablePiece(m, key), ...size };
  return variant({ ...f, layout: edit ? edit(f.layout) : f.layout }, key);
};
const columns = (layout, n) => layout.rows.reduce((l, _, i) => m.setRowColumns(l, i, n), layout);

const VARIANTS = {
  'corner, one cell a row (off its rule)': edited('cornerhanger', (l) => columns(l, 1)),
  'corner, three columns': edited('cornerhanger', (l) => columns(l, 3), { width: 150 }),
  'corner, small': edited('cornerhanger', null, { width: 60, depth: 60 }),
  'A, a lower rail and a shelf': edited('ahanger', (l) => m.insertRow(m.insertRow(l, 1, { h: 1, kinds: ['hang'] }), 2, { h: 0.5, kinds: ['shelf'] })),
  '突っ張り, four rows': edited('tensionhanger', (l) => m.setRowCount(l, 4)),
  '突っ張り, 260 high': edited('tensionhanger', null, { height: 260 }),
  'cover, three rows': edited('coverhanger', (l) => m.setRowCount(l, 3)),
  'cover, two columns': edited('coverhanger', (l) => columns(l, 2)),
  '壁付け, two rows': edited('wallhanger', (l) => m.setRowCount(l, 2), { height: 40 }),
};

const listOf = (f) => asJson(paint(m, f)).ui.list;
const viewOf = (key) => listOf(stablePiece(m, key));
const shapes = (list, shape) => list.filter((e) => e.shape === shape);
const cellsIn = (list) => list.filter((e) => e.cell);

test('twins: frontView (ui.js) and frontShapes (editor.js) draw the same list for the 93 presets and the edited racks', () => {
  assert.equal(m.PRESET_KEYS.length, 93);
  assert.deepEqual(m.PRESET_KEYS.slice(0, 88), OLD88);
  assert.deepEqual(m.PRESET_KEYS.slice(88), NEW5);
  for (const key of m.PRESET_KEYS) {
    const { ui, editor } = asJson(paint(m, stablePiece(m, key)));
    assert.deepEqual(editor, ui, key);
  }
  for (const [name, f] of Object.entries(VARIANTS)) {
    const { ui, editor } = asJson(paint(m, f));
    assert.deepEqual(editor, ui, name);
    assert.ok(ui.list.length > 0, name);
  }
});

test('the 88 older presets draw what BASE drew (test/fixtures/views88.json, LOCK-VIEWS)', () => {
  const fixture = JSON.parse(readFileSync(FIXTURE88, 'utf8'));
  assert.deepEqual(Object.keys(fixture), OLD88);
  for (const key of OLD88) {
    const now = asJson(paint(m, stablePiece(m, key)));
    assert.deepEqual(now.ui, fixture[key].ui, `${key} (ui.js)`);
    assert.deepEqual(now.editor, fixture[key].editor, `${key} (editor.js)`);
  }
});

test('the ハンガーラック (no look) keeps its casters; none of the five has any', () => {
  assert.equal(shapes(viewOf('hangerrack'), 'caster').length, 2);
  for (const key of NEW5) assert.equal(shapes(viewOf(key), 'caster').length, 0, key);
  for (const f of Object.values(VARIANTS)) {
    assert.equal(shapes(listOf(f), 'caster').length, m.lookOf(f) ? 0 : 2, f.type);
  }
});

test('worked lists: A型, 突っ張り, 壁付け', () => {
  // A型 100 × 60 × 155, frame side 3, top 4, bottom 4: open under the one hanging space, then the cell
  const a = viewOf('ahanger');
  assert.deepEqual(a.map((e) => e.shape ?? e.cell.kind), ['open', 'hang']);
  near(box(a[0]), [-47, 47, 0, 2.2], 'A: open under the board');
  near(box(a[1].cell), [-47, 47, 4, 151], 'A: the hanging space');
  // 突っ張り 90 × 40 × 240, side 3.2, top 4, bottom 4: open at the floor and the ceiling, a pad at each end of each pole
  const t = viewOf('tensionhanger');
  assert.deepEqual(t.map((e) => e.shape ?? e.cell.kind), ['open', 'open', 'bar', 'bar', 'bar', 'bar', 'shelf', 'hang', 'hang']);
  near(box(t[0]), [-41.8, 41.8, 0, 4], '突っ張り: open at the floor');
  near(box(t[1]), [-41.8, 41.8, 236, 240], '突っ張り: open at the ceiling');
  near(box(t[2]), [-45, -38.6, 0, 2], '突っ張り: the left pole\'s floor pad');
  near(box(t[3]), [-45, -38.6, 238, 240], '突っ張り: its ceiling pad');
  near(box(t[4]), [38.6, 45, 0, 2], '突っ張り: the right pole\'s floor pad');
  near(box(t[5]), [38.6, 45, 238, 240], '突っ張り: its ceiling pad');
  assert.deepEqual(cellsIn(t).map((e) => e.cell.label), ['上の棚', '上のパイプ', '下のパイプ']);
  // 壁付け: its frame and the bar's hanging space, nothing else
  const w = viewOf('wallhanger');
  assert.deepEqual(w.map((e) => e.shape ?? e.cell.kind), ['hang']);
  near(box(w[0].cell), [-38.5, 38.5, 1, 18.5], '壁付け: the hanging space');
});

test('worked lists: コーナー (the side arm the narrow left column) and カバー付き (the cover over every cell)', () => {
  const c = viewOf('cornerhanger');
  assert.deepEqual(c.map((e) => e.shape ?? e.cell.label), ['open', '横のパイプ', '奥のパイプ', '横の下の棚', '奥の下の棚']);
  near(box(c[0]), [-52.5, 52.5, 0, 3.3], 'corner: open under the shelves');
  near(box(c[1].cell), [-52.5, -10, 36, 171], 'corner: the side arm, seen end-on (45 cm thick)');
  near(box(c[2].cell), [-7, 52.5, 36, 171], 'corner: the back arm');
  near([c[1].cell.z0, c[1].cell.z1, c[2].cell.z0, c[2].cell.z1], [-10, 55, -54.7, -10], 'corner: the arms\' depths');
  assert.ok(cellsIn(c).every((e) => !e.face), 'corner: plain cells');
  // off its rule: the plain rack's list (with casters), the cells across the whole width
  const off = listOf(VARIANTS['corner, one cell a row (off its rule)']);
  assert.equal(m.lookOf(VARIANTS['corner, one cell a row (off its rule)']), null);
  near(box(cellsIn(off)[0].cell), [-52.5, 52.5, 36, 171], 'corner off its rule: one hanging space across');
  assert.equal(shapes(off, 'caster').length, 2);

  const k = viewOf('coverhanger');
  assert.deepEqual(k.map((e) => e.shape ?? e.cell.kind), ['open', 'cover', 'hang', 'shelf']);
  near(box(k[0]), [-43.5, 43.5, 0, 2.75], 'cover: the feet under it');
  near(box(k[1]), [-45, 45, 2.75, 156], 'cover: the cover, the whole width, from its hem to the top');
  assert.ok(cellsIn(k).every((e) => e.face === 'cover'), 'cover: the cells behind it see-through');
  const three = listOf(VARIANTS['cover, three rows']);
  assert.equal(shapes(three, 'cover').length, 1);
  assert.equal(three.findIndex((e) => e.shape === 'cover'), three.findIndex((e) => e.cell) - 1, 'cover: right before the first cell');
  assert.ok(cellsIn(three).length === 3 && cellsIn(three).every((e) => e.face === 'cover'));
});

test('no older preset gets a ハンガーラックの形 shape or face', () => {
  for (const key of OLD88) {
    for (const e of viewOf(key)) {
      assert.notEqual(e.shape, 'cover', key);
      assert.notEqual(e.face, 'cover', key);
    }
  }
});
