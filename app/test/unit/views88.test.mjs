// Design 2026-11-12 (収納のしかたがちがう家具 第3弾) §4.1, §5.1: the front views of the 88 presets. Both painters (ui.js
// frontView and editor.js frontShapes) draw the same list for every preset and for edited variants; the 68 older
// presets draw what BASE drew (test/fixtures/views68.json, written by BASE's own painters: views88-lib.mjs, LOCK-VIEWS
// of §5.3); the 20 new ones draw §4.1's lists, from the model's rules (flapRuns, lidBedLayout, foldRule, slideFront,
// glassSlideRows, lookOf).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as m from '../../js/model.js';
import { FIXTURE, asJson, paint, stablePiece, withStableIds } from './views-lib.mjs';
import { FIXTURE68 } from './views88-lib.mjs';
import { OLD68 } from './keys-lib.mjs';

const NEW = m.PRESET_KEYS.slice(68, 88);           // round 3's 20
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
// The piece with row `i` of its main rows turned into `kind` (every cell), or its cell `col` only.
const rowTo = (key, i, kind, col = null) => {
  const f = stablePiece(m, key);
  return variant(withRows(f, rowsOf(f).map((r, j) => (j !== i ? r
    : { ...r, cells: r.cells.map((c, k) => (col == null || k === col ? { ...c, kind } : c)) }))), key);
};
const partOn = (key, role) => {
  const f = stablePiece(m, key);
  return variant({ ...f, ...m.applyBedPart(f, { part: role, on: true }).patch }, key);
};
const partOff = (key, role) => {
  const f = stablePiece(m, key);
  return variant({ ...f, ...m.applyBedPart(f, { part: role, on: false }).patch }, key);
};

const VARIANTS = (() => {
  const shelf = stablePiece(m, 'slideshelf');
  const closet = stablePiece(m, 'foldcloset');
  const cup = stablePiece(m, 'slidecupboard');
  const tv = stablePiece(m, 'flaptvboard');
  const floor = stablePiece(m, 'floorbed');
  const desk = stablePiece(m, 'desk');
  const deskCells = m.computeCells(desk);
  const pedestal = deskCells.find((c) => c.partRole === 'pedestal');
  const vanity = stablePiece(m, 'vanity');
  const cab = vanity.layout.blocks.find((b) => b.role === 'mirrorcab').id;
  const out = {
    // スライド式本棚: its rule off and on
    'slideshelf, a drawer in its 3rd row': rowTo('slideshelf', 2, 'drawer', 0),
    'slideshelf, two columns': variant(withRows(shelf, rowsOf(shelf).map((r) => ({ ...r, cells: r.cells.slice(0, 2) }))), 'slideshelf'),
    'slideshelf, four columns': variant(withRows(shelf, rowsOf(shelf).map((r) => ({ ...r, cells: [...r.cells, ...fresh(r.cells.slice(0, 1))] }))), 'slideshelf'),
    'slideshelf, one row with two cells': variant({ ...shelf, layout: m.setRowColumns(shelf.layout, 4, 2) }, 'slideshelf'),
    // 折れ戸: off with a drawer, one pair when narrow, a 「なし」 beside the cells
    'foldcloset, the pipe row 引き出し': rowTo('foldcloset', 1, 'drawer'),
    'foldcloset, 100 cm wide': variant({ ...closet, width: 100 }, 'foldcloset'),
    'foldcloset, a なし in two columns below': variant(withRows(closet, [rowsOf(closet)[0],
      { ...rowsOf(closet)[1], cells: [rowsOf(closet)[1].cells[0], { kind: 'void', w: 1 }] }]), 'foldcloset'),
    // ガラスの引き戸: only the 引き戸 rows from the top
    'slidecupboard, every row 引き戸': rowTo('slidecupboard', 1, 'slide'),
    'slidecupboard, the top row 扉': rowTo('slidecupboard', 0, 'door'),
    'slidecupboard, the top row [引き戸, 棚]': variant(withRows(cup, rowsOf(cup).map((r, i) => (i ? r
      : { ...r, cells: [r.cells[0], { kind: 'shelf', w: 1 }] }))), 'slidecupboard'),
    // フラップ扉: runs of one, two and three cells; a door beside them; stored on pieces that do not offer it
    'flaptvboard, three rows': variant(withRows(tv, [...rowsOf(tv), { h: 1, cells: fresh(rowsOf(tv)[1].cells) }]), 'flaptvboard'),
    'flaptvboard, a 扉 column at the left': variant(withRows(tv, rowsOf(tv).map((r) => ({ ...r, cells: r.cells.map((c, i) => (i ? c : { ...c, kind: 'door' })) }))), 'flaptvboard'),
    'flapshoebox, its 2nd row 棚': rowTo('flapshoebox', 1, 'shelf'),
    'bookshelf, a stored フラップ扉 row': rowTo('bookshelf', 1, 'flap'),
    'shoebox (tallDoors), a フラップ扉 column': (() => {
      const f = stablePiece(m, 'shoebox');
      return variant(withRows(f, rowsOf(f).map((r) => ({ ...r, cells: r.cells.map((c, i) => (i ? c : { ...c, kind: 'flap' })) }))), 'shoebox');
    })(),
    'desk, a stored フラップ扉 in a part': variant({ ...desk, layout: m.withPartLayout(desk.layout, pedestal.part,
      m.setCellKind(m.partLayout(desk.layout, pedestal.part), pedestal.id, 'flap')) }, 'desk'),
    'bed (宮棚), a stored フラップ扉 under it': (() => {
      const f = partOn('bed', 'miya');
      return variant({ ...f, layout: m.setCellKind(f.layout, m.computeCells(f).find((c) => c.partRole === 'main').id, 'flap') }, 'bed');
    })(),
    'wagon, a stored フラップ扉': rowTo('wagon', 0, 'flap'),
    'vanity, a stored フラップ扉 in its cabinet': variant({ ...vanity, layout: m.withPartLayout(vanity.layout, cab,
      { rows: [{ h: 1, cells: m.partLayout(vanity.layout, cab).rows[0].cells.map((c, i) => (i ? c : { ...c, kind: 'flap' })) }] }) }, 'vanity'),
    'centertable, a stored フラップ扉': rowTo('centertable', 0, 'flap'),
    // 床板下のふた: with and without the 宮棚, a ふた that cannot open, a なし
    'floorbed without its 宮棚': partOff('floorbed', 'miya'),
    'tatamibed with a 宮棚': partOn('tatamibed', 'miya'),
    'lidbed with a 宮棚': partOn('lidbed', 'miya'),
    'floorbed, a ふた stored below the top row': rowTo('floorbed', 1, 'lid', 0),
    'floorbed, 34 cm deep': variant({ ...floor, depth: 34 }, 'floorbed'),
    'longchestbed, its 2nd row なし': rowTo('longchestbed', 1, 'void'),
    'floorbed, the main part view': m.partFurniture(floor, 'main'),
    'floorbed, the 宮棚 part view': m.partFurniture(floor, floor.layout.blocks[0].id),
    // tops
    'plasticchest, a 棚 row': rowTo('plasticchest', 0, 'shelf'),
    'tatamiunit, three rows': variant({ ...stablePiece(m, 'tatamiunit'), layout: m.insertRow(stablePiece(m, 'tatamiunit').layout, 2) }, 'tatamiunit'),
  };
  return out;
})();

// ------------------------------------------------------------------------------------------ lists

const ROUND3_SHAPES = ['flap', 'fold', 'unitbox', 'rail', 'tatami'];
const ROUND3_FACES = ['flap', 'closed', 'fold', 'back'];
const shapes = (list, shape) => list.filter((e) => e.shape === shape);
const cellEntries = (list) => list.filter((e) => e.cell);
const box = (e) => [e.x0, e.x1, e.y0, e.y1];
const marks = (list) => cellEntries(list).map((e) => (e.leaf ? `${e.leaf}/${e.face}` : e.face ?? '-'));
const order = (list) => list.map((e) => (e.cell ? e.cell.id.replace(/^.*-/, '') : e.shape));
const listOf = (f) => paint(m, f).ui.list;
const viewOf = (key) => listOf(stablePiece(m, key));
const v = (name) => listOf(VARIANTS[name]);
// Nothing of round 3 in a list (a glass face belongs to a door leaf's cell, as round 2 drew it).
function plain(list, msg) {
  for (const e of list) {
    assert.ok(!ROUND3_SHAPES.includes(e.shape), `${msg}: a ${e.shape} shape`);
    assert.ok(!ROUND3_FACES.includes(e.face), `${msg}: face ${e.face}`);
    assert.ok(!(e.cell && e.face === 'glass' && !e.leaf), `${msg}: a glass cell without a leaf`);
    assert.ok(!(e.cell && e.leaf && e.cell.kind !== 'door'), `${msg}: a leaf mark on a ${e.cell?.kind}`);
  }
}

test('twins: frontView (ui.js) and frontShapes (editor.js) draw the same list for the 88 presets and the variants', () => {
  assert.equal(m.PRESET_KEYS.length, 93);   // + ハンガーラックの形 (design 2026-11-18)
  for (const key of m.PRESET_KEYS) {
    const { ui, editor } = asJson(paint(m, stablePiece(m, key)));
    assert.deepEqual(editor, ui, key);
  }
  for (const [name, f] of Object.entries(VARIANTS)) {
    const { ui, editor } = asJson(paint(m, f));
    assert.deepEqual(editor, ui, name);
    assert.ok(ui.list.length > 0, name);
  }
  // every part view the editor's 段と仕切り can show
  for (const key of m.PRESET_KEYS) {
    const f = stablePiece(m, key);
    if (!m.hasParts(f)) continue;
    for (const p of m.furnitureParts(f)) {
      const view = m.partFurniture(f, p.key);
      if (!view) continue;
      const { ui, editor } = asJson(paint(m, view));
      assert.deepEqual(editor, ui, `${key}, part ${p.role}`);
    }
  }
});

test('the 68 older presets draw what BASE drew (test/fixtures/views68.json, LOCK-VIEWS)', () => {
  const fixture = JSON.parse(readFileSync(FIXTURE68, 'utf8'));
  assert.deepEqual(Object.keys(fixture), OLD68);
  assert.deepEqual(m.PRESET_KEYS.slice(0, 68), OLD68);
  for (const key of OLD68) {
    const { ui, editor } = asJson(paint(m, stablePiece(m, key)));
    assert.deepEqual(ui, fixture[key].ui, `${key} (ui.js)`);
    assert.deepEqual(editor, fixture[key].editor, `${key} (editor.js)`);
  }
  // …and the fixture holds round 1's (views46.json) as it is
  const older = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  for (const key of Object.keys(older)) assert.deepEqual(fixture[key], older[key], `${key}: views46.json`);
});

test('older pieces never carry a round-3 entry, whatever their rows hold (but a stored フラップ扉)', () => {
  for (const key of OLD68) {
    const f = stablePiece(m, key);
    plain(listOf(f), key);
    for (const kind of ['shelf', 'drawer', 'door', 'slide', 'hang', 'lid', 'tray', 'void']) {
      const rows = rowsOf(f).map((r) => ({ ...r, cells: kindsTo(r.cells, kind) }));
      const piece = withStableIds(withRows(f, rows), key);          // (not every kind is offered there: stored anyway)
      const { ui, editor } = asJson(paint(m, piece));
      assert.deepEqual(editor, ui, `${key}, every row ${kind}: twins`);
      plain(ui.list, `${key}, every row ${kind}`);
    }
  }
});

// -------------------------------------------------------------------------------- the worked lists (§4.1)

test('worked lists: フラップ扉 — one panel per run right before its cells, the cells see-through', () => {
  const range = viewOf('flaprange');
  assert.deepEqual(order(range), ['c1', 'c2', 'flap', 'c3']);
  near(box(shapes(range, 'flap')[0]), [-28.2, 28.2, 6, 36.36], 'レンジ台');
  assert.deepEqual(marks(range), ['-', '-', 'one/flap']);

  const shoes = viewOf('flapshoebox');
  assert.deepEqual(order(shoes), ['flap', 'c1', 'flap', 'c2', 'flap', 'c3', 'flap', 'c4']);
  assert.deepEqual(marks(shoes), Array(4).fill('one/flap'));
  const cells = cellEntries(shoes).map((e) => e.cell);
  shapes(shoes, 'flap').forEach((s, i) => near(box(s), box(cells[i]), `下駄箱 flap ${i + 1}`));

  // テレビ台（フラップ扉）: tallDoors makes the middle column one flap over two cells, the shelf between them a line
  const tv = viewOf('flaptvboard');
  assert.deepEqual(order(tv), ['c1', 'flap', 'c2', 'c3', 'c4', 'c5', 'c6']);
  near(box(shapes(tv, 'flap')[0]), [-29.4, 29.4, 5.5, 43.5], 'テレビ台');
  assert.deepEqual(marks(tv), ['-', 'top/flap', '-', '-', 'bottom/flap', '-']);
  assert.equal(shapes(tv, 'leaf').length, 0, 'no door, no leaf');
  for (const key of ['flaprange', 'flapshoebox', 'flaptvboard']) {
    assert.deepEqual(shapes(viewOf(key), 'flap').map(box), m.flapRuns(stablePiece(m, key)).map(box), `${key}: model.flapRuns`);
  }
});

test('worked lists: 床板下のふた beds — the mattress (or the mats) on the base, ふた strips over the drawers', () => {
  const floor = paint(m, stablePiece(m, 'floorbed')).ui;
  assert.equal(floor.parts, true);
  assert.deepEqual(floor.list.filter((e) => e.shape).map((e) => [e.shape, e.role ?? null]), [['part', 'main'], ['mattress', null], ['part', 'miya']]);
  near(box(shapes(floor.list, 'mattress')[0]), [-105, 87, 30, 50], '床板下収納ベッド: u 30 … top 50');
  assert.deepEqual(cellEntries(floor.list).map((e) => e.cell.kind), ['lid', 'lid', 'drawer', 'drawer', 'shelf']);
  assert.deepEqual(marks(floor.list), Array(5).fill('-'), 'its ふた open: no closed face');
  near(cellEntries(floor.list).slice(0, 2).flatMap((e) => [e.cell.y0, e.cell.y1]), [23.24, 30, 23.24, 30], 'the ふた strips');

  const lid = paint(m, stablePiece(m, 'lidbed')).ui;
  assert.equal(lid.parts, false);
  assert.deepEqual(order(lid.list), ['mattress', 'c1', 'c2']);
  near(box(shapes(lid.list, 'mattress')[0]), [-98.5, 98.5, 40, 56], 'フタ式収納ベッド: u 40 … top 56');

  const long = viewOf('longchestbed');
  near(box(shapes(long, 'mattress')[0]), [-107, 90, 38, 58], 'チェストベッド: u 38 … top 58');
  assert.deepEqual(cellEntries(long).map((e) => e.cell.kind), ['lid', 'drawer', 'drawer', 'drawer', 'drawer', 'shelf']);

  const tatami = viewOf('tatamibed');
  assert.deepEqual(order(tatami), ['tatami', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
  near(box(shapes(tatami, 'tatami')[0]), [-100, 100, 38, 45], '畳ベッド: u 38 … top 45');
  assert.equal(shapes(tatami, 'mattress').length, 0, 'mats, no mattress');
  for (const key of ['floorbed', 'lidbed', 'longchestbed', 'tatamibed']) {
    const f = stablePiece(m, key);
    const lay = m.lidBedLayout(f);
    const zone = listOf(f).find((e) => e.shape === 'mattress' || e.shape === 'tatami');
    near([zone.y0, zone.y1], [lay.u, lay.top], `${key}: model.lidBedLayout's u … top`);
    assert.deepEqual(lay.closed, [], `${key}: no closed ふた`);
  }
});

test('worked lists: 折れ戸のクローゼット — two pairs meeting in the middle, the cells behind them', () => {
  const list = viewOf('foldcloset');
  assert.deepEqual(order(list), ['fold', 'fold', 'c1', 'c2']);
  const [L, R] = shapes(list, 'fold');
  near(box(L), [-82, 0, 1.5, 227], 'fold:L');
  near(box(R), [0, 82, 1.5, 227], 'fold:R');
  assert.deepEqual([L.side, R.side], ['end', 'start'], 'hinged left, hinged right');
  near([L.ky, R.ky], [0.5721, 0.5721], 'the knobs 98 cm above the floor', 0.0001);
  assert.deepEqual(marks(list), ['fold', 'fold']);
});

test('worked lists: スライド式本棚 — rails, a unit round each front column, the back shelf set back', () => {
  const f = stablePiece(m, 'slideshelf');
  const list = listOf(f);
  assert.deepEqual(order(list).slice(0, 7), ['rail', 'rail', 'unitbox', 'c1', 'c2', 'unitbox', 'c3']);
  assert.deepEqual(order(list).slice(7), Array.from({ length: 12 }, (_, i) => `c${i + 4}`));
  const [top, bottom] = shapes(list, 'rail');
  near(box(top), [-43.5, 43.5, 90, 90.5], 'the top rail');
  near(box(bottom), [-43.5, 43.5, 4, 4.5], 'the bottom rail');
  const [left, right] = shapes(list, 'unitbox');
  near(box(left), [-43.5, -15.5, 4, 90.5], 'the left unit');
  near(box(right), [15.5, 43.5, 4, 90.5], 'the right unit (the mover)');
  assert.deepEqual(marks(list), Array(5).fill(['-', 'back', '-']).flat());
  const sf = m.slideFront(f);
  assert.deepEqual(cellEntries(list).filter((e) => e.face === 'back').map((e) => e.cell.id), sf.back.cells);
  assert.equal(m.lookOf(f), 'slidefront');
});

test('worked lists: 食器棚（引き戸） — glass on the 引き戸 row at the top only', () => {
  const list = viewOf('slidecupboard');
  assert.deepEqual(marks(list), ['glass', '-', '-', '-']);
  assert.deepEqual(list.filter((e) => e.shape), []);
});

test('worked lists: プラスチックチェスト and 畳ユニット — the top band', () => {
  const chest = viewOf('plasticchest');
  assert.deepEqual(order(chest), ['top', 'c1', 'c2', 'c3', 'c4', 'c5']);
  near(box(shapes(chest, 'top')[0]), [-28, 28, 97.4, 100], 'the wooden top');
  const unit = viewOf('tatamiunit');
  assert.deepEqual(order(unit), ['tatami', 'c1', 'c2']);
  near(box(shapes(unit, 'tatami')[0]), [-30, 30, 34, 40], 'the mat');
  assert.equal(m.lookOf(stablePiece(m, 'tatamiunit')), 'tatami');
});

test('worked lists: the rest draw nothing of round 3 (drawers, doors and 引き戸 as before)', () => {
  const done = new Set(['flaprange', 'flapshoebox', 'flaptvboard', 'floorbed', 'lidbed', 'longchestbed', 'tatamibed', 'foldcloset',
    'slideshelf', 'slidecupboard', 'plasticchest', 'tatamiunit']);
  const rest = NEW.filter((k) => !done.has(k) && k in m.PRESETS && m.PRESET_KEYS.indexOf(k) < 88);
  assert.deepEqual(rest, ['oshiirechest', 'slidewardrobe', 'doorkitchen', 'counterboard', 'vanitydrawer', 'vanityslide', 'slideshoebox', 'drawertvboard']);
  for (const key of rest) plain(viewOf(key), key);
  // what they do draw is round 2's: the counter band and closed 「なし」, tall wooden leaves, the mirror cabinet
  const kitchen = stablePiece(m, 'doorkitchen');
  near(box(shapes(listOf(kitchen), 'top')[0]), [-127.5, 127.5, 81, 85], 'システムキッチン（開き扉）: the counter');
  assert.equal(m.frontRule(kitchen).closed, true);
  assert.equal(shapes(viewOf('counterboard'), 'leaf').length, 8, 'カップボード: 8 one-cell leaves');
  assert.deepEqual(shapes(viewOf('vanitydrawer'), 'leaf').map((e) => e.face), ['wood', 'mirror', 'mirror', 'mirror']);
  assert.deepEqual(marks(viewOf('vanitydrawer')).slice(0, 4), ['top/wood', '-', 'bottom/wood', '-'], '洗面化粧台（扉と引き出し）: one leaf over two rows');
  assert.deepEqual(shapes(viewOf('vanityslide'), 'leaf').map((e) => e.face), ['mirror', 'mirror', 'mirror']);
});

// ------------------------------------------------------------------------------------------ variants

test('variants: スライド式本棚 — plain when its rule is off, the gap and the units by the columns', () => {
  for (const name of ['slideshelf, a drawer in its 3rd row', 'slideshelf, one row with two cells']) {
    assert.equal(m.lookOf(VARIANTS[name]), null, name);
    plain(v(name), name);
  }
  // two columns: column 1 is the back shelf, column 0 the one unit
  const two = v('slideshelf, two columns');
  assert.equal(shapes(two, 'unitbox').length, 1);
  assert.deepEqual(marks(two), Array(5).fill(['-', 'back']).flat());
  assert.ok(shapes(two, 'unitbox')[0].x1 < 0, 'the unit is the left column');
  // four columns: g = 2 is the back shelf, three units
  const four = v('slideshelf, four columns');
  assert.equal(m.lookOf(VARIANTS['slideshelf, four columns']), 'slidefront');
  assert.equal(shapes(four, 'unitbox').length, 3);
  assert.deepEqual(marks(four).slice(0, 4), ['-', '-', 'back', '-']);
  assert.equal(shapes(four, 'rail').length, 2);
});

test('variants: 折れ戸 — off with a drawer, one pair on a narrow closet, a 「なし」 stays as it is', () => {
  const off = 'foldcloset, the pipe row 引き出し';
  assert.equal(m.foldRule(VARIANTS[off]), null);
  plain(v(off), off);
  const narrow = v('foldcloset, 100 cm wide');
  assert.deepEqual(shapes(narrow, 'fold').map((e) => e.side), ['end'], 'one pair, hinged left');
  near(box(shapes(narrow, 'fold')[0]).slice(0, 2), [-47, 47], 'over the whole front');
  const gap = v('foldcloset, a なし in two columns below');
  assert.equal(shapes(gap, 'fold').length, 2);
  assert.deepEqual(marks(gap), ['fold', 'fold', '-']);
  assert.equal(cellEntries(gap)[2].cell.kind, 'void');
});

test('variants: ガラスの引き戸 — the rows of 引き戸 from the top, and only those', () => {
  assert.deepEqual(marks(v('slidecupboard, every row 引き戸')), ['glass', 'glass', 'glass', 'glass']);
  plain(v('slidecupboard, the top row 扉'), 'the top row 扉');
  plain(v('slidecupboard, the top row [引き戸, 棚]'), 'the top row mixed');
});

test('variants: フラップ扉 — runs follow the cells; a stored one is drawn on any piece, right before its cell', () => {
  const three = v('flaptvboard, three rows');
  assert.equal(shapes(three, 'flap').length, 1);
  assert.deepEqual(marks(three).filter((x) => x !== '-'), ['top/flap', 'mid/flap', 'bottom/flap']);
  // doors and flaps side by side: the doors' leaves first (round 2), each flap right before its top cell
  const doors = v('flaptvboard, a 扉 column at the left');
  assert.deepEqual(shapes(doors, 'leaf').map((e) => e.face), ['wood']);
  assert.deepEqual(marks(doors), ['top/wood', 'top/flap', '-', 'bottom/wood', 'bottom/flap', '-']);
  assert.deepEqual(order(doors).slice(0, 3), ['leaf', 'c1', 'flap']);
  // a 棚 row under flaps: two one-cell flaps left
  assert.deepEqual(marks(v('flapshoebox, its 2nd row 棚')), ['one/flap', 'one/flap', '-', '-']);
  // stored where it is not offered: one-cell runs without tallDoors, merged with it
  assert.ok(!m.kindsFor(stablePiece(m, 'bookshelf')).includes('flap'));
  const book = v('bookshelf, a stored フラップ扉 row');
  assert.equal(shapes(book, 'flap').length, cellEntries(book).filter((e) => e.face === 'flap').length);
  assert.ok(cellEntries(book).filter((e) => e.face === 'flap').every((e) => e.leaf === 'one'));
  const shoe = v('shoebox (tallDoors), a フラップ扉 column');
  assert.equal(shapes(shoe, 'flap').length, 1, 'one flap over the column');
  assert.equal(shapes(shoe, 'leaf').length, 1, 'the other column keeps its door leaf');
  assert.deepEqual(marks(shoe).filter((_, i) => i % 2 === 0), ['top/flap', 'mid/flap', 'mid/flap', 'mid/flap', 'bottom/flap']);
  // in a piece of parts the flap comes after its part's box and right before its cell
  for (const name of ['desk, a stored フラップ扉 in a part', 'bed (宮棚), a stored フラップ扉 under it', 'wagon, a stored フラップ扉',
    'vanity, a stored フラップ扉 in its cabinet', 'centertable, a stored フラップ扉']) {
    const list = v(name);
    const flaps = shapes(list, 'flap');
    assert.ok(flaps.length >= 1, `${name}: a flap shape`);
    for (const s of flaps) {
      const i = list.indexOf(s);
      const next = list[i + 1];
      assert.ok(next.cell && next.face === 'flap', `${name}: the flap is right before its cell`);
      near(box(s), box(next.cell), `${name}: over its cell`);
      const cover = list.slice(0, i).findLast((e) => e.shape === 'part');
      if (cover) assert.ok(cover.x0 <= s.x0 + EPS && cover.x1 >= s.x1 - EPS, `${name}: after its part's box`);
    }
  }
});

test('variants: 床板下のふた — without and with a 宮棚, a ふた that cannot open, a 「なし」, the part views', () => {
  // without the 宮棚 the bed is one box under the mattress (the 宮棚's 18 cm gone, its height the mattress top)
  const bare = paint(m, VARIANTS['floorbed without its 宮棚']).ui;
  assert.equal(bare.parts, false);
  assert.deepEqual([VARIANTS['floorbed without its 宮棚'].width, VARIANTS['floorbed without its 宮棚'].height], [192, 50]);
  assert.deepEqual(bare.list.filter((e) => e.shape).map((e) => e.shape), ['mattress']);
  near(box(shapes(bare.list, 'mattress')[0]), [-96, 96, 30, 50], 'the mattress');
  // a 畳ベッド with a 宮棚: mats on the main part, the 宮棚 a box at the head end
  const tm = paint(m, VARIANTS['tatamibed with a 宮棚']).ui;
  assert.equal(tm.parts, true);
  assert.deepEqual(tm.list.filter((e) => e.shape).map((e) => [e.shape, e.role ?? null]), [['part', 'main'], ['tatami', null], ['part', 'miya']]);
  const main = shapes(tm.list, 'part')[0];
  near(box(shapes(tm.list, 'tatami')[0]), [main.x0, main.x1, 38, 45], 'the mats over the main part');
  assert.equal(shapes(paint(m, VARIANTS['lidbed with a 宮棚']).ui.list, 'mattress').length, 1);
  // a ふた stored below the top row is drawn closed; the top row's stay open
  const low = 'floorbed, a ふた stored below the top row';
  assert.deepEqual(marks(v(low)), ['-', '-', 'closed', '-', '-']);
  assert.deepEqual(m.lidBedLayout(VARIANTS[low]).closed, [cellEntries(v(low))[2].cell.id]);
  // a bed too shallow for a compartment behind its drawers: every ふた closed
  const shallow = 'floorbed, 34 cm deep';
  assert.deepEqual(m.lidBedLayout(VARIANTS[shallow]).lids, []);
  assert.deepEqual(marks(v(shallow)).slice(0, 2), ['closed', 'closed']);
  // 「なし」 keeps its plain entry (data-voids says it is a closed board)
  assert.deepEqual(marks(v('longchestbed, its 2nd row なし')), Array(6).fill('-'));
  // the part view 段と仕切り shows (the bed without its 宮棚); the 宮棚's own view, which no screen shows, has no ふた
  const part = paint(m, VARIANTS['floorbed, the main part view']).ui.list;
  assert.deepEqual(part.filter((e) => e.shape).map((e) => e.shape), ['mattress']);
  near(box(shapes(part, 'mattress')[0]), [-96, 96, 30, 50], 'the part view is the bed without its 宮棚, 192 × 50');
  assert.deepEqual(cellEntries(part).map((e) => e.cell.kind), ['lid', 'lid', 'drawer', 'drawer']);
  const miya = paint(m, VARIANTS['floorbed, the 宮棚 part view']).ui.list;
  plain(miya, 'the 宮棚 part view');
  assert.equal(m.lidBedLayout(VARIANTS['floorbed, the 宮棚 part view']), null);
});

test('variants: the top bands stay whatever the rows hold', () => {
  assert.equal(shapes(v('plasticchest, a 棚 row'), 'top').length, 1);
  const unit = v('tatamiunit, three rows');
  assert.equal(shapes(unit, 'tatami').length, 1);
  assert.equal(cellEntries(unit).length, 3);
});
