// Design 2026-11-06 (家じゅうの収納 第2弾) §6, §7.1.3: the front views of the 68 presets. Both painters (ui.js frontView
// and editor.js frontShapes) draw the same list for every preset and for edited variants; the 46 older presets draw
// what they drew (test/fixtures/views46.json, LOCK-VIEWS of §7.4); the 22 new ones draw §6.1's worked lists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as m from '../../js/model.js';
import { FIXTURE, OLD_COUNT, asJson, paint, stablePiece, withStableIds } from './views-lib.mjs';
import { OLD68 } from './keys-lib.mjs';

const OLD = m.PRESET_KEYS.slice(0, OLD_COUNT);
const NEW = m.PRESET_KEYS.slice(OLD_COUNT, 68);   // round 2's 22; round 3's 20 follow them (views88)
const EPS = 1e-9;
const near = (actual, expected, msg, tol = 0.01) => {
  assert.equal(actual.length, expected.length, `${msg}: ${JSON.stringify(actual)}`);
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) <= tol + EPS, `${msg} [${i}] ${v} ≉ ${expected[i]}`));
};

// ------------------------------------------------------------------------------------------ pieces

const rowsOf = (f) => m.normalizeLayout(f.layout).rows;
const withRows = (f, rows) => ({ ...f, layout: { ...m.normalizeLayout(f.layout), rows } });
const kindsTo = (cells, kind) => cells.map((c) => ({ ...c, kind }));
const fresh = (cells) => cells.map(({ id, ...c }) => c);           // new cells: the model mints their ids
// A variant with its ids stable again (new cells numbered in layout order), checked valid.
function variant(f, key) {
  const out = withStableIds({ ...f, layout: m.normalizeLayout(f.layout) }, key);
  assert.deepEqual(m.validateFurniture(out), [], `${key} is a valid piece`);
  return out;
}

const vanity = stablePiece(m, 'vanity');
const CAB = vanity.layout.blocks.find((b) => b.role === 'mirrorcab').id;   // 'vanity-b1'
const cabRows = () => m.partLayout(vanity.layout, CAB).rows;
const VARIANTS = (() => {
  const shoebox = stablePiece(m, 'shoebox');
  const cupboard = stablePiece(m, 'cupboard');
  const kitchen = stablePiece(m, 'systemkitchen');
  const tv = stablePiece(m, 'tvboard');
  const gap = stablePiece(m, 'gapwagon');
  const laundry = stablePiece(m, 'laundrywagon');
  const cb = rowsOf(cupboard);
  const r0 = cabRows()[0];
  const right = m.computeCells(vanity).find((c) => c.label === '鏡の裏・右').id;
  return {
    'shoebox, its 3rd row 棚': variant(withRows(shoebox, rowsOf(shoebox).map((r, i) => (i === 2 ? { ...r, cells: kindsTo(r.cells, 'shelf') } : r))), 'shoebox'),
    'cupboard, ④ in two rows': variant(withRows(cupboard, [...cb.slice(0, 3), { h: 2.8, cells: cb[3].cells }, { h: 2.8, cells: fresh(cb[3].cells) }]), 'cupboard'),
    'cupboard, ① = [door, shelf]': variant(withRows(cupboard, [{ ...cb[0], cells: [cb[0].cells[0], { ...cb[0].cells[1], kind: 'shelf' }] }, ...cb.slice(1)]), 'cupboard'),
    'systemkitchen, 調理台下・1段目 → なし': variant(withRows(kitchen, rowsOf(kitchen).map((r, i) => (i === 0
      ? { ...r, cells: r.cells.map((c) => (c.label === '調理台下・1段目' ? { ...c, kind: 'void' } : c)) } : r))), 'systemkitchen'),
    'tvboard, two rows': variant(withRows(tv, [rowsOf(tv)[0], { h: 1, cells: fresh(rowsOf(tv)[0].cells) }]), 'tvboard'),
    'gapwagon, a drawer row': variant(withRows(gap, rowsOf(gap).map((r, i, all) => (i === all.length - 1 ? { ...r, cells: kindsTo(r.cells, 'drawer') } : r))), 'gapwagon'),
    'gapwagon, two shelves in its top row': variant({ ...gap, layout: m.setRowColumns(gap.layout, 0, 2) }, 'gapwagon'),
    'gapwagon, one row 8 cm high': variant({ ...withRows(gap, [rowsOf(gap)[0]]), height: 8 }, 'gapwagon'),
    'laundrywagon, a door row': variant(withRows(laundry, rowsOf(laundry).map((r) => (r.cells[0].kind === 'void' ? { ...r, cells: kindsTo(r.cells, 'door') } : r))), 'laundrywagon'),
    'vanity without its cabinet': variant({ ...vanity, ...m.applyVanityPart(vanity, { part: 'mirrorcab', on: false }).patch }, 'vanity'),
    'vanity, the cabinet part view': m.partFurniture(vanity, CAB),
    'vanity, the base part view': m.partFurniture(vanity, 'main'),
    'vanity, 鏡の裏・右 → なし': variant({ ...vanity, layout: m.withPartLayout(vanity.layout, CAB,
      { rows: [{ ...r0, cells: r0.cells.map((c) => (c.id === right ? { ...c, kind: 'void' } : c)) }] }) }, 'vanity'),
    'vanity, a 5-column cabinet': variant({ ...vanity, layout: m.withPartLayout(vanity.layout, CAB,
      { rows: [{ h: 1, cells: Array.from({ length: 5 }, () => ({ kind: 'door', w: 1 })) }] }) }, 'vanity'),
  };
})();

// ------------------------------------------------------------------------------------------ lists

const shapes = (list, shape) => list.filter((e) => e.shape === shape);
const cellEntries = (list) => list.filter((e) => e.cell);
const box = (e) => [e.x0, e.x1, e.y0, e.y1];
const leafRows = (list) => shapes(list, 'leaf').map((e) => [e.face, e.side, e.full ?? false]);
const marks = (list) => cellEntries(list).map((e) => (e.leaf ? `${e.leaf}/${e.face}` : e.face ?? '-'));
const viewOf = (key) => paint(m, stablePiece(m, key)).ui.list;

test('twins: frontView (ui.js) and frontShapes (editor.js) draw the same list for every preset (88) and the variants', () => {
  assert.equal(m.PRESET_KEYS.length, 93);   // + ハンガーラックの形 (design 2026-11-18)
  assert.deepEqual(m.PRESET_KEYS.slice(0, 68), OLD68);
  for (const key of m.PRESET_KEYS) {
    const { ui, editor } = asJson(paint(m, stablePiece(m, key)));
    assert.deepEqual(editor, ui, key);
  }
  for (const [name, f] of Object.entries(VARIANTS)) {
    const { ui, editor } = asJson(paint(m, f));
    assert.deepEqual(editor, ui, name);
  }
});

test('the 46 older presets draw what they drew (test/fixtures/views46.json, LOCK-VIEWS)', () => {
  const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  assert.deepEqual(Object.keys(fixture), OLD);
  for (const key of OLD) {
    const { ui, editor } = asJson(paint(m, stablePiece(m, key)));
    assert.deepEqual(ui, fixture[key].ui, `${key} (ui.js)`);
    assert.deepEqual(editor, fixture[key].editor, `${key} (editor.js)`);
  }
});

test('older pieces never carry a round-2 entry', () => {
  for (const key of OLD) {
    const { ui } = paint(m, stablePiece(m, key));
    for (const e of ui.list) {
      assert.ok(!['leaf', 'bar', 'handle'].includes(e.shape), `${key}: a ${e.shape} shape`);
      assert.equal(e.leaf, undefined, `${key}: a leaf mark`);
      assert.ok(e.face == null || (e.cell && e.face === 'panel'), `${key}: face ${e.face}`);
      assert.equal(e.full, undefined, `${key}: full`);
    }
    assert.equal(m.lookOf(stablePiece(m, key)), m.PRESETS[key].look ?? null, `${key}: lookOf is the preset's look`);
    const rule = m.frontRule(stablePiece(m, key));
    assert.ok(!rule || rule.round1Glass, `${key}: no round-2 front rule`);
    assert.ok(!rule?.closed, `${key}: no closed voids`);
  }
});

// -------------------------------------------------------------------------------- the worked lists (§6.1)

test('worked lists: 食器棚 — glass leaves over ①②, wood leaves on ④', () => {
  const list = viewOf('cupboard');
  assert.deepEqual(leafRows(list), [['glass', 'end', false], ['glass', 'start', false], ['wood', 'end', false], ['wood', 'start', false]]);
  near(shapes(list, 'leaf').map((e) => e.ky), [0.5, 0.5, 0.1532, 0.1532], 'ky');
  assert.deepEqual(marks(list), ['top/glass', 'top/glass', 'bottom/glass', 'bottom/glass', '-', 'one/wood', 'one/wood']);
  // each leaf is the union of its cells
  const cells = cellEntries(list).map((e) => e.cell);
  near(box(shapes(list, 'leaf')[0]), [cells[0].x0, cells[0].x1, cells[2].y0, cells[0].y1], 'the left glass leaf');
});

test('worked lists: キッチンボード — four wooden one-cell leaves on ① and ④', () => {
  const list = viewOf('kitchenboard');
  assert.deepEqual(leafRows(list), Array(4).fill(null).map((_, i) => ['wood', i % 2 ? 'start' : 'end', false]));
  near(shapes(list, 'leaf').map((e) => e.ky), [0.8396, 0.8396, 0.1859, 0.1859], 'ky');
  assert.deepEqual(marks(list), ['one/wood', 'one/wood', '-', '-', '-', 'one/wood', 'one/wood']);
});

test('worked lists: システムキッチン — the counter band, closed voids, no leaves', () => {
  const f = stablePiece(m, 'systemkitchen');
  const list = paint(m, f).ui.list;
  assert.equal(shapes(list, 'leaf').length, 0);
  assert.equal(shapes(list, 'top').length, 1);
  near(box(shapes(list, 'top')[0]), [-127.5, 127.5, 81, 85], 'the counter band');
  assert.equal(m.frontRule(f).closed, true, 'data-voids="closed"');
  assert.deepEqual(marks(list), Array(9).fill('-'));
});

test('worked lists: 吊り戸棚 — two wooden leaves of two cells', () => {
  const list = viewOf('wallcabinet');
  assert.deepEqual(leafRows(list), [['wood', 'end', false], ['wood', 'start', false]]);
  near(shapes(list, 'leaf').map((e) => e.ky), [0.831, 0.831], 'ky');
  assert.deepEqual(marks(list), ['top/wood', 'top/wood', 'bottom/wood', 'bottom/wood']);
});

test('worked lists: すき間ワゴン — the wagon branch and a handle', () => {
  const list = viewOf('gapwagon');
  assert.deepEqual(list.filter((e) => e.shape).map((e) => e.shape), ['open', 'part', 'caster', 'caster', 'handle']);
  near(box(shapes(list, 'handle')[0]), [-0.72, 0.72, 39.98, 59.98], 'the handle');
});

test('worked lists: ランドリーワゴン — the wagon branch and six bars', () => {
  const list = viewOf('laundrywagon');
  assert.deepEqual(list.filter((e) => e.shape).map((e) => e.shape), ['open', 'part', 'caster', 'caster', ...Array(6).fill('bar')]);
  const bars = shapes(list, 'bar');
  near(bars.slice(0, 2).flatMap((b) => [b.y0, b.y1]), [4, 69.65, 4, 69.65], 'the posts');
  near(bars.slice(2).map((b) => b.y1), [5.03, 8, 67, 69.65], 'the bars');
  near(bars.slice(2).flatMap((b) => [b.x0, b.x1]), [-20.5, 20.5, -20.5, 20.5, -20.5, 20.5, -20.5, 20.5], 'full width');
});

test('worked lists: 洗面化粧台 — its parts, the band, wooden and mirror leaves; part views; a fixed mirror', () => {
  const list = paint(m, vanity).ui.list;
  assert.deepEqual(shapes(list, 'part').map((e) => e.role), ['main', 'mirrorcab']);
  assert.equal(shapes(list, 'top').length, 1);
  near(box(shapes(list, 'top')[0]).slice(2), [73, 85], 'the band');
  assert.deepEqual(leafRows(list), [['wood', 'end', false], ['wood', 'start', false],
    ['mirror', 'end', true], ['mirror', 'end', true], ['mirror', 'start', true]]);
  near(shapes(list, 'leaf').map((e) => e.ky), [0.1492, 0.1492, 0.8573, 0.8573, 0.8573], 'ky');
  assert.deepEqual(marks(list), ['one/wood', 'one/wood', 'one/mirror', 'one/mirror', 'one/mirror']);
  assert.equal(paint(m, vanity).ui.parts, true);

  const cab = paint(m, VARIANTS['vanity, the cabinet part view']).ui;
  assert.deepEqual(shapes(cab.list, 'part').map((e) => e.role), ['mirrorcab']);
  assert.equal(shapes(cab.list, 'top').length, 0, 'no band on the cabinet');
  assert.deepEqual(leafRows(cab.list), [['mirror', 'end', true], ['mirror', 'end', true], ['mirror', 'start', true]]);
  near(shapes(cab.list, 'leaf').map((e) => e.ky), [0.8573, 0.8573, 0.8573], 'ky');

  const base = paint(m, VARIANTS['vanity, the base part view']).ui.list;
  assert.deepEqual(shapes(base, 'part').map((e) => e.role), ['main']);
  assert.equal(shapes(base, 'top').length, 1);
  assert.deepEqual(leafRows(base), [['wood', 'end', false], ['wood', 'start', false]]);

  const without = paint(m, VARIANTS['vanity without its cabinet']).ui.list;
  assert.deepEqual(shapes(without, 'part').map((e) => e.role), ['main']);
  assert.deepEqual(leafRows(without), [['wood', 'end', false], ['wood', 'start', false]]);

  const v = VARIANTS['vanity, 鏡の裏・右 → なし'];
  const noRight = paint(m, v).ui.list;
  const right = m.computeCells(v).find((c) => c.label === '鏡の裏・右');
  const fixed = shapes(noRight, 'leaf').filter((e) => e.side == null);
  assert.equal(fixed.length, 1, 'one fixed mirror');
  assert.deepEqual([fixed[0].face, fixed[0].full, fixed[0].ky], ['mirror', true, null]);
  near(box(fixed[0]), box(right), 'over the 「なし」 cell');
  assert.ok(!cellEntries(noRight).some((e) => e.cell.id === right.id), 'no cell entry for it');
  assert.deepEqual(leafRows(noRight).filter(([, side]) => side), [['wood', 'end', false], ['wood', 'start', false],
    ['mirror', 'end', true], ['mirror', 'end', true]]);

  const five = paint(m, VARIANTS['vanity, a 5-column cabinet']).ui.list;
  assert.deepEqual(leafRows(five).filter(([face]) => face === 'mirror').map(([, , full]) => full), Array(5).fill(true));
});

test('worked lists: ランドリーラック, シューズラック — an open floor, a wooden top', () => {
  const lr = viewOf('laundryrack');
  assert.deepEqual(shapes(lr, 'open').map((e) => [e.y0, e.y1]), [[0, 2]]);
  const sr = viewOf('shoerack');
  assert.equal(shapes(sr, 'top').length, 1);
  near(box(shapes(sr, 'top')[0]).slice(2), [85.2, 87], 'the top band');
});

test('worked lists: 下駄箱 and 背の高い下駄箱 — two tall leaves, the tall one\'s left a mirror', () => {
  const sb = viewOf('shoebox');
  assert.deepEqual(leafRows(sb), [['wood', 'end', false], ['wood', 'start', false]]);
  near(shapes(sb, 'leaf').map((e) => e.ky), [0.136, 0.136], 'ky');
  assert.deepEqual(marks(sb), ['top/wood', 'top/wood', ...Array(6).fill('mid/wood'), 'bottom/wood', 'bottom/wood']);
  const tall = viewOf('tallshoebox');
  assert.deepEqual(leafRows(tall), [['mirror', 'end', false], ['wood', 'start', false]]);
  near(shapes(tall, 'leaf').map((e) => e.ky), [0.4783, 0.4783], 'ky');
  assert.equal(cellEntries(tall).length, 16);
  assert.deepEqual(marks(tall).filter((_, i) => i % 2 === 0), ['top/mirror', ...Array(6).fill('mid/mirror'), 'bottom/mirror']);
});

test('worked lists: サニタリーチェスト, テレビ台 — two wooden one-cell leaves', () => {
  for (const [key, ky] of [['sanitarychest', 0.8429], ['tvboard', 0.3139]]) {
    const list = viewOf(key);
    assert.deepEqual(leafRows(list), [['wood', 'end', false], ['wood', 'start', false]], key);
    near(shapes(list, 'leaf').map((e) => e.ky), [ky, ky], `${key} ky`);
    assert.equal(marks(list).filter((x) => x === 'one/wood').length, 2, key);
  }
});

test('worked lists: センターテーブル — two legs, the apron and the top', () => {
  const { parts, list } = paint(m, stablePiece(m, 'centertable')).ui;
  assert.equal(parts, true);
  assert.deepEqual(list.filter((e) => e.shape).map((e) => [e.shape, e.role ?? null]),
    [['part', 'leg'], ['part', 'leg'], ['part', 'main'], ['top', null]]);
  near(box(shapes(list, 'part')[2]).slice(2), [23.8, 35.5], 'the apron');
  near(box(shapes(list, 'top')[0]).slice(2), [35.5, 38], 'the top');
  near(shapes(list, 'part').slice(0, 2).flatMap((e) => [e.y0, e.y1]), [0, 35.5, 0, 35.5], 'the legs');
});

test('worked lists: the rest draw nothing new', () => {
  const done = new Set(['cupboard', 'kitchenboard', 'systemkitchen', 'wallcabinet', 'gapwagon', 'laundrywagon', 'vanity',
    'laundryrack', 'shoerack', 'shoebox', 'tallshoebox', 'sanitarychest', 'tvboard', 'centertable']);
  const rest = NEW.filter((k) => !done.has(k));
  assert.deepEqual(rest, ['kitchencounter', 'binrack', 'pantry', 'toiletrack', 'umbrellastand', 'undercounter', 'randoseru', 'toyrack']);
  for (const key of rest) {
    for (const e of viewOf(key)) {
      assert.ok(!['leaf', 'bar', 'handle', 'top'].includes(e.shape), `${key}: a ${e.shape} shape`);
      assert.equal(e.leaf, undefined, `${key}: a leaf mark`);
      assert.ok(e.face == null || e.face === 'panel', `${key}: face ${e.face}`);
    }
  }
});

test('variants: the leaves follow the kinds, a wagon look its rule', () => {
  const v = (name) => paint(m, VARIANTS[name]).ui.list;
  // 下駄箱 with a 棚 row: the doors above and below are two leaves each
  assert.equal(shapes(v('shoebox, its 3rd row 棚'), 'leaf').length, 4);
  // 食器棚 ④ in two rows: one leaf of two cells per column; ① = [door, shelf]: ① is no longer glass
  const split = v('cupboard, ④ in two rows');
  assert.deepEqual(leafRows(split), [['glass', 'end', false], ['glass', 'start', false], ['wood', 'end', false], ['wood', 'start', false]]);
  assert.deepEqual(marks(split).slice(-4), ['top/wood', 'top/wood', 'bottom/wood', 'bottom/wood']);
  assert.ok(!leafRows(v('cupboard, ① = [door, shelf]')).some(([face]) => face === 'glass'), 'no glass leaf');
  // システムキッチン with a void under the counter: still the band, still closed
  assert.equal(shapes(v('systemkitchen, 調理台下・1段目 → なし'), 'top').length, 1);
  // テレビ台 in two rows: two wooden leaves of two cells
  const tv = v('tvboard, two rows');
  assert.deepEqual(leafRows(tv), [['wood', 'end', false], ['wood', 'start', false]]);
  assert.equal(marks(tv).filter((x) => x === 'top/wood').length, 2);
  // a wagon look whose rule does not hold is a plain wagon
  assert.equal(m.lookOf(VARIANTS['gapwagon, a drawer row']), null);
  assert.equal(shapes(v('gapwagon, a drawer row'), 'handle').length, 0);
  // …and so is a すき間ワゴン with a 仕切り in a row; a low one keeps its handle on its front, above the floor line
  assert.equal(m.lookOf(VARIANTS['gapwagon, two shelves in its top row']), null);
  assert.equal(shapes(v('gapwagon, two shelves in its top row'), 'handle').length, 0);
  near(box(shapes(v('gapwagon, one row 8 cm high'), 'handle')[0]).slice(2), [2, 6], 'the handle of a one-row すき間ワゴン 8 cm high');
  assert.equal(m.lookOf(VARIANTS['laundrywagon, a door row']), null);
  assert.equal(shapes(v('laundrywagon, a door row'), 'bar').length, 0);
});
