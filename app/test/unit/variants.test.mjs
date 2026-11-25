// Design 2026-11-12 §2.1–§2.5, the rules behind the new fronts: flapRuns (フラップ扉), lidBedLayout and tidyLidRows
// (床板下のふた), slideFront and lookOf (スライド式本棚), foldRule (折れ戸), glassSlideRows (ガラスの引き戸). The worked numbers
// of the presets, the cases where a rule is off, odd input, the 68 older presets ([] / null for every rule), and what
// a build reads that does not know a kind or a type (§7). The catalog itself is in presets88.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../js/model.js';
import { OLD68, NEW20 } from './keys-lib.mjs';

const EPS = 1e-9;
// The tables give cm to 0.01; `exact` is for numbers the rules must not round.
const near = (actual, expected, msg, tol = 0.01) => {
  assert.equal(actual.length, expected.length, msg);
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) <= tol + EPS, `${msg ?? ''} [${i}] ${v} ≉ ${expected[i]}`));
};
const exact = (actual, expected, msg) => near(actual, expected, msg, 0);

const piece = (type, over = {}) => m.deepFreeze({ id: `f-${type}`, roomId: 'r1', ...m.createFurniture(type), x: 0, z: 0, rotation: 0, ...over });
// A row of the main part: its weight, its kinds left → right, and their widths (1 each when left out).
const R = (h, kinds, w) => ({ h, cells: kinds.map((kind, i) => ({ kind, w: w ? w[i] : 1 })) });
const withRows = (f, rows) => ({ ...f, layout: m.normalizeLayout({ ...f.layout, rows }) });
// The piece with every cell of its main part turned into one kind (ids and labels kept).
const allKind = (f, kind) => ({ ...f, layout: { ...f.layout, rows: f.layout.rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, kind })) })) } });
const labelOf = (f) => { const map = new Map(m.computeCells(f).map((c) => [c.id, c.label])); return (id) => map.get(id); };
const cellAt = (f, label) => m.computeCells(f).find((c) => c.label === label);

// ------------------------------------------------------------------------------------------------ flapRuns (§2.1)

const RUN_KEYS = ['key', 'part', 'cells', 'x0', 'x1', 'y0', 'y1', 'tilt'];
// A run as [labels top → bottom, x0, x1, y0, y1].
const runRows = (f, runs = m.flapRuns(f)) => runs.map((r) => [r.cells.map(labelOf(f)).join('+'), r.x0, r.x1, r.y0, r.y1]);

test('flapRuns: the three presets with a フラップ扉 — one flap, four tilting bins, one tall flap over two rows', () => {
  // レンジ台: one cell, one run.
  const range = piece('flaprange');
  const cell = cellAt(range, 'フラップ扉の中');
  const [run, ...more] = m.flapRuns(range);
  assert.deepEqual(more, []);
  assert.deepEqual(Object.keys(run), RUN_KEYS);
  assert.deepEqual([run.key, run.part, run.cells, run.tilt], [`flap:${cell.id}`, 'main', [cell.id], false]);
  exact([run.x0, run.x1, run.y0, run.y1], [cell.x0, cell.x1, cell.y0, cell.y1], 'the cell\'s own rectangle');
  near([run.x0, run.x1, run.y0, run.y1], [-28.2, 28.2, 6, 36.36], 'レンジ台');
  // フラップ式の下駄箱: every cell its own bin, each tilting (flapLook: 'tilt'); no tallDoors, so nothing merges though
  // the columns line up.
  const shoe = piece('flapshoebox');
  const bins = m.flapRuns(shoe);
  assert.deepEqual(bins.map((r) => [r.cells.length, r.tilt, r.part]), Array(4).fill([1, true, 'main']));
  assert.deepEqual(bins.map((r) => r.cells.map(labelOf(shoe))[0]), ['1段目・左', '1段目・右', '2段目・左', '2段目・右'], 'in cell order');
  const rows = runRows(shoe);
  near(rows.flatMap((r) => r.slice(1)), [-43.2, -0.75, 48.75, 88, 0.75, 43.2, 48.75, 88, -43.2, -0.75, 8, 47.25, 0.75, 43.2, 8, 47.25], '下駄箱');
  // テレビ台（フラップ扉）: tallDoors — the two flap cells of the middle column are one flap, the row line a shelf inside.
  const tv = piece('flaptvboard');
  const tall = m.flapRuns(tv);
  assert.equal(tall.length, 1);
  const top = cellAt(tv, 'フラップ扉の中・上'), bottom = cellAt(tv, 'フラップ扉の中・下');
  assert.deepEqual([tall[0].key, tall[0].part, tall[0].cells, tall[0].tilt], [`flap:${top.id}`, 'main', [top.id, bottom.id], false]);
  exact([tall[0].x0, tall[0].x1, tall[0].y0, tall[0].y1], [top.x0, top.x1, bottom.y0, top.y1], 'the top cell\'s columns, both rows high');
  near([tall[0].x0, tall[0].x1, tall[0].y0, tall[0].y1], [-29.4, 29.4, 5.5, 43.5], 'テレビ台');
  // None of the other 17 has a flap.
  for (const key of NEW20) assert.equal(m.flapRuns(piece(key)).length, { flaprange: 1, flapshoebox: 4, flaptvboard: 1 }[key] ?? 0, key);
  // A fresh result each time, and the piece is not touched (it is frozen).
  assert.notEqual(m.flapRuns(tv), m.flapRuns(tv));
  assert.deepEqual(m.flapRuns(tv), tall);
});

test('flapRuns: cells merge only on a tallDoors box, in consecutive rows, where x0 and x1 agree within LEAF_X_TOL', () => {
  assert.equal(m.LEAF_X_TOL, 0.5);
  const tv = piece('flaptvboard');
  const row = (w = [1, 1.4, 1], kinds = ['drawer', 'flap', 'drawer']) => R(1, kinds, w);
  const count = (rows) => m.flapRuns(withRows(tv, rows)).map((r) => r.cells.length);
  // Three rows: one flap over all three.
  const three = withRows(tv, [row(), row(), row()]);
  assert.deepEqual(runRows(three).map((r) => r[0]), ['1段目・中+2段目・中+3段目・中']);
  near(runRows(three)[0].slice(1), [-29.4, 29.4, 5.5, 43.5], 'the whole column');
  // A row between that is no flap: two flaps.
  const apart = withRows(tv, [row(), row(undefined, ['drawer', 'shelf', 'drawer']), row()]);
  assert.deepEqual(runRows(apart).map((r) => r[0]), ['1段目・中', '3段目・中']);
  near(runRows(apart).flatMap((r) => r.slice(3)), [32.03, 43.5, 5.5, 16.97], 'each its own row');
  // Columns that do not line up: two flaps. Within the tolerance: one, as wide as its top cell.
  const offBy = (rows) => {
    const cells = m.computeCells(withRows(tv, rows)).filter((c) => c.kind === 'flap');
    return Math.max(Math.abs(cells[0].x0 - cells[1].x0), Math.abs(cells[0].x1 - cells[1].x1));
  };
  const skew = [row(), row([1.1, 1.4, 1])], nudge = [row(), row([1.01, 1.4, 1])];
  assert.ok(offBy(skew) > m.LEAF_X_TOL && offBy(nudge) > 0 && offBy(nudge) <= m.LEAF_X_TOL, `${offBy(skew)} and ${offBy(nudge)} cm`);
  assert.deepEqual(count(skew), [1, 1]);
  assert.deepEqual(count(nudge), [2]);
  const nudged = withRows(tv, nudge);
  const topCell = m.computeCells(nudged).find((c) => c.kind === 'flap');
  exact([m.flapRuns(nudged)[0].x0, m.flapRuns(nudged)[0].x1], [topCell.x0, topCell.x1], 'the top cell gives the width');
  // Two columns of flaps: two tall flaps, in cell order; one wide flap over two: nothing merges.
  assert.deepEqual(runRows(withRows(tv, [row(undefined, ['flap', 'flap', 'drawer']), row(undefined, ['flap', 'flap', 'drawer'])])).map((r) => r[0]),
    ['1段目・左+2段目・左', '1段目・中+2段目・中']);
  assert.deepEqual(count([R(1, ['flap']), R(1, ['flap', 'flap'])]), [1, 1, 1]);
  // The same layouts without tallDoors (レンジ台) or with tilting bins (下駄箱): one cell, one run.
  for (const key of ['flaprange', 'flapshoebox']) {
    const f = withRows(piece(key), [R(1, ['flap']), R(1, ['flap']), R(1, ['flap'])]);
    assert.deepEqual(m.flapRuns(f).map((r) => r.cells.length), [1, 1, 1], key);
  }
});

test('flapRuns: a stored flap is a flap on any piece — every style, parts, views — and on the cells it is given', () => {
  // On pieces whose preset has no `flaps` (a copy from an older tab, a restored backup): still a run, never tilting.
  for (const key of ['bookshelf', 'custom', 'chest', 'drawercase', 'bed', 'steelrack', 'closet', 'lidbed', 'plasticchest']) {
    const f = allKind(piece(key), 'flap');
    const cells = m.computeCells(f).filter((c) => c.kind === 'flap');
    assert.ok(cells.length >= 1, key);
    assert.deepEqual(m.flapRuns(f).map((r) => [r.key, r.cells, r.tilt]), cells.map((c) => [`flap:${c.id}`, [c.id], false]), key);
  }
  // On an older tallDoors box the rule is the tall doors': consecutive rows of one column are one front.
  const tvboard = allKind(piece('tvboard'), 'flap');
  assert.equal(m.PRESETS.tvboard.tallDoors, true);
  assert.equal(m.flapRuns(tvboard).length, new Set(m.computeCells(tvboard).map((c) => c.col)).size);
  // A flap in a part: the run names the part (its block id), in the piece's coordinates; a view of the part gives the
  // same run in the view's.
  const desk = piece('desk');
  const block = desk.layout.blocks[0];
  const flapDesk = { ...desk, layout: { ...desk.layout, blocks: [{ ...block, rows: block.rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, kind: 'flap' })) })) }] } };
  assert.deepEqual(m.validateFurniture(flapDesk), []);
  const runs = m.flapRuns(flapDesk);
  const ped = m.computeCells(flapDesk).filter((c) => c.partRole === 'pedestal');
  assert.deepEqual(runs.map((r) => [r.part, r.cells]), ped.map((c) => [block.id, [c.id]]));
  exact(runs.flatMap((r) => [r.x0, r.x1, r.y0, r.y1]), ped.flatMap((c) => [c.x0, c.x1, c.y0, c.y1]));
  const view = m.partFurniture(flapDesk, block.id);
  const inView = m.flapRuns(view);
  assert.deepEqual(inView.map((r) => r.cells), runs.map((r) => r.cells));
  exact(inView.flatMap((r) => [r.x1 - r.x0, r.y0, r.y1]), runs.flatMap((r) => [r.x1 - r.x0, r.y0, r.y1]), 'the same size in the view', 1e-9);
  // The view of a tallDoors box merges as the piece does.
  const tv = piece('flaptvboard');
  assert.deepEqual(m.flapRuns(m.partFurniture(tv, 'main')), m.flapRuns(tv));
  // The second argument is the cell list to read (the painters pass the one they already have).
  const shoe = piece('flapshoebox');
  const cells = m.computeCells(shoe);
  assert.deepEqual(m.flapRuns(shoe, cells), m.flapRuns(shoe));
  assert.deepEqual(m.flapRuns(shoe, cells.slice(2)).map((r) => r.cells[0]), cells.slice(2).map((c) => c.id));
  assert.deepEqual(m.flapRuns(shoe, []), []);
  assert.deepEqual(m.flapRuns(shoe, cells.map((c) => ({ ...c, kind: 'door' }))), [], 'the kind is read from the cells given');
});

test('flapRuns: every flap cell is in exactly one run, for all 88 presets with every cell a flap', () => {
  for (const key of m.PRESET_KEYS) {
    const made = piece(key);
    const flapped = (rows) => rows.map((r) => ({ ...r, cells: r.cells.map((c) => (c.kind === 'void' ? c : { ...c, kind: 'flap' })) }));
    const f = { ...made, layout: { ...made.layout, rows: flapped(made.layout.rows),
      ...(made.layout.blocks ? { blocks: made.layout.blocks.map((b) => ({ ...b, rows: flapped(b.rows) })) } : {}) } };
    const cells = m.computeCells(f);
    const flaps = cells.filter((c) => c.kind === 'flap');
    assert.equal(flaps.length, m.storageCells(made).length, `${key}: every storage cell a flap`);
    const runs = m.flapRuns(f);
    const ids = runs.flatMap((r) => r.cells);
    assert.equal(new Set(ids).size, ids.length, `${key}: no cell in two runs`);
    assert.deepEqual([...ids].sort(), flaps.map((c) => c.id).sort(), `${key}: every flap cell in a run`);
    const merges = m.PRESETS[key].tallDoors === true && m.styleOf(key) === 'box';
    const firsts = runs.map((r) => cells.findIndex((c) => c.id === r.cells[0]));
    assert.deepEqual(firsts, [...firsts].sort((a, b) => a - b), `${key}: runs in cell order`);
    for (const r of runs) {
      const cs = r.cells.map((id) => cells.find((c) => c.id === id));
      assert.deepEqual(Object.keys(r), RUN_KEYS, key);
      assert.equal(r.key, `flap:${r.cells[0]}`, key);
      assert.ok(cs.every((c) => c.part === r.part), `${key}: one part`);
      assert.equal(r.tilt, key === 'flapshoebox', `${key} tilt`);
      if (!merges) assert.equal(cs.length, 1, `${key}: one cell a run`);
      cs.forEach((c, i) => {
        if (!i) return;
        assert.equal(c.row, cs[i - 1].row + 1, `${key}: consecutive rows`);
        assert.ok(Math.abs(c.x0 - cs[i - 1].x0) <= m.LEAF_X_TOL && Math.abs(c.x1 - cs[i - 1].x1) <= m.LEAF_X_TOL, `${key}: one column`);
      });
      exact([r.x0, r.x1, r.y0, r.y1], [cs[0].x0, cs[0].x1, cs.at(-1).y0, cs[0].y1], `${key}: the top cell's width, top to bottom`);
    }
    // …and no two runs that the rule would have made one.
    if (merges) {
      for (const a of runs) {
        const last = cells.find((c) => c.id === a.cells.at(-1));
        for (const b of runs) {
          const first = cells.find((c) => c.id === b.cells[0]);
          const joins = a !== b && a.part === b.part && first.row === last.row + 1
            && Math.abs(first.x0 - last.x0) <= m.LEAF_X_TOL && Math.abs(first.x1 - last.x1) <= m.LEAF_X_TOL;
          assert.ok(!joins, `${key}: ${a.key} and ${b.key} are one flap`);
        }
      }
    }
  }
});

// ------------------------------------------------------------------------------- lidBedLayout, tidyLidRows (§2.2)

const LID_BEDS = ['floorbed', 'lidbed', 'longchestbed', 'tatamibed'];
// Per bed: top, u, drawerDepth, and each compartment under the deck as [label, x0, x1, y0, y1, z0, z1].
const LIDS = {
  floorbed: [50, 30, 48, [['床板下・足側', -101, -10, 2, 30, -47.5, -1], ['床板下・頭側', -8, 83, 2, 30, -47.5, -1]]],
  lidbed: [56, 40, null, [['床板下・足側', -95.5, -1, 2, 40, -47.5, 46.7], ['床板下・頭側', 1, 95.5, 2, 40, -47.5, 46.7]]],
  longchestbed: [58, 38, 49.5, [['長物収納', -103, 86, 2, 38, -49, -1]]],
  tatamibed: [45, 38, 48.5, [['畳の下・足側', -96, -1, 2, 38, -48, -1], ['畳の下・頭側', 1, 96, 2, 38, -48, -1]]],
};

test('lidBedLayout: the four beds — the deck, the drawers\' depth, and the compartment under each ふた', () => {
  assert.deepEqual(Object.keys(LIDS), LID_BEDS);
  for (const key of LID_BEDS) {
    const f = piece(key);
    const L = m.lidBedLayout(f);
    const [top, u, drawerDepth, lids] = LIDS[key];
    assert.deepEqual(Object.keys(L), ['top', 'u', 'drawerDepth', 'lids', 'closed'], key);
    near([L.top, L.u], [top, u], `${key} top and u`, 1e-9);
    if (drawerDepth == null) assert.equal(L.drawerDepth, null, key);
    else near([L.drawerDepth], [drawerDepth], `${key} drawerDepth`, 1e-9);
    assert.deepEqual(L.closed, [], key);
    assert.deepEqual(L.lids.map((l) => Object.keys(l)), lids.map(() => ['id', 'x0', 'x1', 'y0', 'y1', 'z0', 'z1']), key);
    assert.deepEqual(L.lids.map((l) => labelOf(f)(l.id)), lids.map((l) => l[0]), key);
    near(L.lids.flatMap((l) => [l.x0, l.x1, l.y0, l.y1, l.z0, l.z1]), lids.flatMap((l) => l.slice(1)), key, 1e-9);
    // Where the numbers come from: the main part and its cells.
    const main = m.furnitureParts(f).find((p) => p.role === 'main');
    const cells = m.computeCells(f).filter((c) => c.partRole === 'main');
    exact([L.top, L.u], [main.y1, main.y1 - main.m.top], `${key}: the mattress top and the top of the base`);
    assert.equal(L.top, m.bedTop(f), `${key}: bedTop`);
    assert.equal(Math.max(...cells.map((c) => c.y1)), L.u, `${key}: the cells end at u`);
    const hasDrawers = cells.some((c) => c.kind === 'drawer');
    assert.equal(L.drawerDepth !== null, hasDrawers, key);
    for (const lid of L.lids) {
      const c = cells.find((x) => x.id === lid.id);
      assert.deepEqual([c.kind, c.row], ['lid', 0], key);
      exact([lid.x0, lid.x1, lid.z0], [c.x0, c.x1, c.z0], `${key}: as wide as its cell, from the back board`);
      exact([lid.y0, lid.y1], [main.y0 + main.m.bottom, L.u], `${key}: from the bottom board up to the deck`);
      exact([lid.z1], [hasDrawers ? main.z1 - L.drawerDepth - 1.5 : main.z1 - 1.8], `${key}: to the front board, or to the back of the drawers`);
      // The cell itself stays the band above the drawers (its tap target); the compartment is deeper than the band.
      assert.ok(lid.y1 - lid.y0 >= c.y1 - c.y0 - EPS, key);
    }
    // The cells' rectangles are computeCells' as ever: nothing of the layout moves them.
    assert.deepEqual(m.computeCells(f).map((c) => c.id), m.layoutCellIds(f.layout), key);
  }
  // Half the inner depth for the drawers: 96 / 2, 99 / 2, 97 / 2.
  assert.deepEqual(LID_BEDS.map((k) => m.lidBedLayout(piece(k)).drawerDepth), [48, null, 49.5, 48.5]);
  // Where the piece stands and how it is turned changes nothing; nothing is rounded.
  assert.deepEqual(m.lidBedLayout(piece('lidbed', { x: 55, z: -20, rotation: 90 })).lids.map((l) => [l.x0, l.x1, l.z0, l.z1]),
    m.lidBedLayout(piece('lidbed')).lids.map((l) => [l.x0, l.x1, l.z0, l.z1]));
  const odd = m.lidBedLayout(piece('lidbed', { width: 181.37, depth: 77.77, height: 43.21 }));
  near([odd.top, odd.u, odd.lids[0].x0, odd.lids[1].x1, odd.lids[0].z0, odd.lids[0].z1],
    [43.21, 27.21, -87.685, 87.685, -37.885, 37.085], 'to the hundredth of a millimetre', 1e-9);
});

test('lidBedLayout: the drawers take half the depth (20 cm or more); a cavity under 15 cm closes the lids', () => {
  // 畳ベッド at several depths: [depth, drawerDepth, the cavity z0 … z1 or null, closed lids].
  const table = [
    [200, 99.5, [-99, -1], 0],
    [98, 48.5, [-48, -1], 0],
    [60, 29.5, [-29, -1], 0],
    [45, 22, [-21.5, -1], 0],
    [40, 20, [-19, -1.5], 0],        // the drawers keep 20 cm; the cavity gives way
    [38, 20, [-18, -2.5], 0],        // 15.5 cm left
    [37, 36, null, 2],               // 14.5 cm would be left: the drawers take the whole depth, the lids are fixed
    [30, 29, null, 2],
    [20, 19, null, 2],
  ];
  for (const [depth, drawerDepth, cavity, closed] of table) {
    const f = piece('tatamibed', { depth });
    assert.deepEqual(m.validateFurniture(f), [], `depth ${depth}`);
    const L = m.lidBedLayout(f);
    near([L.drawerDepth], [drawerDepth], `depth ${depth}: drawerDepth`, 1e-9);
    assert.equal(L.closed.length, closed, `depth ${depth}: closed`);
    assert.equal(L.lids.length, cavity ? 2 : 0, `depth ${depth}: lids`);
    for (const lid of L.lids) {
      near([lid.z0, lid.z1], cavity, `depth ${depth}: the cavity`, 1e-9);
      assert.ok(lid.z1 - lid.z0 >= 15 - EPS, `depth ${depth}: 15 cm or more`);
    }
    if (!cavity) {
      assert.deepEqual(L.closed.map(labelOf(f)), ['畳の下・足側', '畳の下・頭側']);
      near([L.drawerDepth], [depth - 1], 'the whole inner depth', 1e-9);
    }
    // top and u do not depend on the depth.
    assert.deepEqual([L.top, L.u], [45, 38]);
  }
  // Without drawers there is no such rule: the compartment is the whole base, however shallow.
  for (const [depth, z0, z1] of [[97, -47.5, 46.7], [20, -9, 8.2], [5, -1.5, 0.7]]) {
    const L = m.lidBedLayout(piece('lidbed', { depth }));
    assert.deepEqual([L.drawerDepth, L.closed, L.lids.length], [null, [], 2], `depth ${depth}`);
    near([L.lids[0].z0, L.lids[0].z1], [z0, z1], `depth ${depth}`, 1e-9);
  }
  // A low bed (the fit rule shrinks the vertical boards): the compartment is what is left between them.
  const low = m.lidBedLayout(piece('lidbed', { height: 20 }));
  near([low.top, low.u, low.lids[0].y0, low.lids[0].y1], [20, 9.33, 1.33, 9.33], 'a bed 20 cm high');
});

test('lidBedLayout: ふた below the top row are closed, drawers and なし have no compartment; views; null elsewhere', () => {
  const fb = piece('floorbed');
  // The rows swapped (drawers on top, ふた below): stored data the views draw closed.
  const swapped = withRows(fb, [fb.layout.rows[1], fb.layout.rows[0]]);
  let L = m.lidBedLayout(swapped);
  assert.deepEqual([L.top, L.u, L.drawerDepth, L.lids], [50, 30, 48, []]);
  assert.deepEqual(L.closed.map(labelOf(swapped)), ['床板下・足側', '床板下・頭側']);
  // ふた beside a drawer and a なし in the top row, and one more below: one compartment, one closed.
  const mixed = withRows(fb, [R(0.26, ['lid', 'drawer', 'void']), R(0.74, ['lid', 'drawer'])]);
  L = m.lidBedLayout(mixed);
  assert.deepEqual(L.lids.map((l) => labelOf(mixed)(l.id)), ['1段目・左']);
  near(Object.values(L.lids[0]).slice(1), [-101, -41, 2, 30, -47.5, -1], 'under the left third of the deck', 1e-9);
  assert.deepEqual(L.closed.map(labelOf(mixed)), ['2段目・左']);
  // Only drawers: a chest bed with a fixed deck. Only なし: nothing at all.
  assert.deepEqual(m.lidBedLayout(withRows(fb, [R(1, ['drawer', 'drawer'])])), { top: 50, u: 30, drawerDepth: 48, lids: [], closed: [] });
  assert.deepEqual(m.lidBedLayout(withRows(piece('lidbed'), [R(1, ['void'])])), { top: 56, u: 40, drawerDepth: null, lids: [], closed: [] });
  // Every lid cell of the main part is in `lids` or in `closed`, never in both.
  for (const f of [fb, swapped, mixed, piece('tatamibed', { depth: 30 }), allKind(piece('tatamibed'), 'lid')]) {
    const lay = m.lidBedLayout(f);
    const lidIds = m.computeCells(f).filter((c) => c.partRole === 'main' && c.kind === 'lid').map((c) => c.id);
    assert.deepEqual([...lay.lids.map((l) => l.id), ...lay.closed].sort(), [...lidIds].sort());
  }
  assert.deepEqual(m.lidBedLayout(allKind(piece('tatamibed'), 'lid')).closed.length, 4, 'the two rows below');
  // The 宮棚 is no part of it: its shelf is never a lid, and a view of it has no layout.
  for (const key of ['floorbed', 'longchestbed']) {
    const f = piece(key);
    const miya = m.furnitureParts(f).find((p) => p.role === 'miya');
    assert.equal(m.lidBedLayout(m.partFurniture(f, miya.key)), null, `${key}: the 宮棚 alone`);
    // A view of the bed itself (the editor's): the same layout around the view's own centre.
    const main = m.furnitureParts(f).find((p) => p.role === 'main');
    const cx = (main.x0 + main.x1) / 2;
    const whole = m.lidBedLayout(f), view = m.lidBedLayout(m.partFurniture(f, 'main'));
    assert.deepEqual([view.top, view.u, view.drawerDepth, view.closed], [whole.top, whole.u, whole.drawerDepth, whole.closed], key);
    assert.deepEqual(view.lids.map((l) => l.id), whole.lids.map((l) => l.id), key);
    near(view.lids.flatMap((l) => [l.x0, l.x1, l.y0, l.y1, l.z0, l.z1]), whole.lids.flatMap((l) => [l.x0 - cx, l.x1 - cx, l.y0, l.y1, l.z0, l.z1]), key, 1e-9);
  }
  for (const key of ['lidbed', 'tatamibed']) {
    const f = piece(key);
    assert.deepEqual(m.lidBedLayout(m.partFurniture(f, 'main')), m.lidBedLayout(f), `${key}: a bed without parts is its own view`);
  }
  // null for every piece that is no 床板下のふた bed — the 跳ね上げ式ベッド and the other beds included.
  for (const key of NEW20) assert.equal(m.lidBedLayout(piece(key)) === null, !LID_BEDS.includes(key), key);
  for (const key of ['liftbed', 'chestbed', 'miyabed', 'bed', 'storagebench', 'lidbox']) assert.equal(m.lidBedLayout(piece(key)), null, key);
});

test('tidyLidRows: ふた below the top row become 引き出し; the same object when there is nothing to change', () => {
  // Every preset as made: nothing to change.
  for (const key of m.PRESET_KEYS) {
    const f = piece(key);
    assert.equal(m.tidyLidRows(f.layout), f.layout, key);
  }
  // The rows of a 床板下収納ベッド swapped: the ふた row is below now.
  const fb = piece('floorbed');
  const swapped = m.deepFreeze(withRows(fb, [fb.layout.rows[1], fb.layout.rows[0]]));
  const tidy = m.tidyLidRows(swapped.layout);
  assert.notEqual(tidy, swapped.layout);
  assert.deepEqual(tidy.rows.map((r) => r.cells.map((c) => c.kind)), [['drawer', 'drawer'], ['drawer', 'drawer']]);
  assert.equal(tidy.rows[0], swapped.layout.rows[0], 'a row without a change is the same row');
  assert.equal(tidy.blocks, swapped.layout.blocks, 'the 宮棚 is not touched');
  assert.deepEqual(tidy.rows[1], { ...swapped.layout.rows[1], cells: swapped.layout.rows[1].cells.map((c) => ({ ...c, kind: 'drawer' })) }, 'ids, labels, widths and the row height stay');
  assert.deepEqual(swapped.layout.rows[1].cells.map((c) => c.kind), ['lid', 'lid'], 'the layout given is not changed');
  assert.deepEqual(m.validateFurniture({ ...swapped, layout: tidy }), []);
  assert.equal(m.tidyLidRows(tidy), tidy, 'once is enough');
  // Three rows of ふた: the top row keeps them. A ふた beside other kinds: only it changes.
  const kinds = (layout) => layout.rows.map((r) => r.cells.map((c) => c.kind).join('+'));
  const tb = piece('tatamibed');
  assert.deepEqual(kinds(m.tidyLidRows(allKind(tb, 'lid').layout)), ['lid+lid', 'drawer+drawer', 'drawer+drawer']);
  const mixed = withRows(tb, [R(1, ['drawer', 'lid']), R(1, ['void', 'lid', 'drawer']), R(1, ['lid'])]);
  assert.deepEqual(kinds(m.tidyLidRows(mixed.layout)), ['drawer+lid', 'void+drawer+drawer', 'drawer']);
  // After it, every cell's kind is one its row offers.
  for (const f of [swapped, allKind(tb, 'lid'), mixed]) {
    const next = { ...f, layout: m.tidyLidRows(f.layout) };
    for (const c of m.computeCells(next).filter((x) => x.partRole === 'main')) assert.ok(m.kindsFor(next, 'main', c.row).includes(c.kind), `${c.label}: ${c.kind} in row ${c.row}`);
    assert.deepEqual(m.lidBedLayout(next).closed, [], 'no closed lid is left');
  }
  // Rows are counted as computeCells counts them: a row without cells is no row.
  const gap = { rows: [{ h: 1, cells: [] }, R(1, ['lid']), R(1, ['lid'])] };
  assert.deepEqual(kinds(m.tidyLidRows(gap)), ['', 'lid', 'drawer']);
  // A layout only: no piece, no style (the editor asks for it on a 床板下のふた bed only). Odd input comes back as it is.
  for (const x of [null, undefined, 'x', 3, {}, [], { rows: 'x' }, { rows: [] }, { rows: [null, 3, { cells: 'x' }] }]) assert.equal(m.tidyLidRows(x), x, JSON.stringify(x));
  assert.deepEqual(m.tidyLidRows({ rows: [null, { h: 1, cells: [null, { kind: 'lid' }] }, { cells: [{ kind: 'lid' }, 'x'] }] }),
    { rows: [null, { h: 1, cells: [null, { kind: 'lid' }] }, { cells: [{ kind: 'drawer' }, 'x'] }] });
});

// ---------------------------------------------------------------------------------------- slideFront, lookOf (§2.3)

// A front as [k, gap column, gap x0, gap x1, mover, dx, [col, x0, x1, moves] per unit].
const frontOf = (s) => [s.k, s.gap.col, s.gap.x0, s.gap.x1, s.mover, s.dx, ...s.units.flatMap((u) => [u.col, u.x0, u.x1, u.moves ? 1 : 0])];

test('slideFront: the スライド式本棚 — the back shelf behind the middle, two front units, the right one travels left', () => {
  const f = piece('slideshelf');
  const s = m.slideFront(f);
  const label = labelOf(f);
  assert.deepEqual(Object.keys(s), ['k', 'gap', 'mover', 'dx', 'zSplit', 'back', 'units']);
  assert.deepEqual([s.k, s.mover], [3, 2]);
  assert.deepEqual(Object.keys(s.gap), ['col', 'x0', 'x1']);
  near([s.gap.col, s.gap.x0, s.gap.x1, s.dx, s.zSplit], [1, -14, 14, -29.5, 0.25], 'gap, travel and split', 1e-9);
  // The back shelf: the whole inner width, named by the gap column's cells.
  assert.deepEqual(Object.keys(s.back), ['x0', 'x1', 'cells']);
  near([s.back.x0, s.back.x1], [-43.5, 43.5], 'the back shelf', 1e-9);
  assert.deepEqual(s.back.cells.map(label), ['奥1段目', '奥2段目', '奥3段目', '奥4段目', '奥5段目']);
  // The front units: one tall unit per other column, its cells top → bottom.
  assert.deepEqual(s.units.map((u) => Object.keys(u)), Array(2).fill(['col', 'x0', 'x1', 'cells', 'moves']));
  assert.deepEqual(s.units.map((u) => [u.col, u.moves]), [[0, false], [2, true]]);
  near(s.units.flatMap((u) => [u.x0, u.x1]), [-43.5, -15.5, 15.5, 43.5], 'the units', 1e-9);
  assert.deepEqual(s.units.map((u) => u.cells.map(label)), [
    ['前・左1段目', '前・左2段目', '前・左3段目', '前・左4段目', '前・左5段目'],
    ['前・右1段目', '前・右2段目', '前・右3段目', '前・右4段目', '前・右5段目'],
  ]);
  // Moved, the unit's left edge stands on the gap's left edge: the gap is covered, the right third of the back shelf
  // is free.
  const mover = s.units.find((u) => u.moves);
  exact([mover.x0 + s.dx], [s.gap.x0]);
  assert.ok(mover.x1 + s.dx <= s.gap.x1 + m.LEAF_X_TOL);
  // Where the numbers come from: the cells (the closed piece shows exactly computeCells' rectangles).
  const cells = m.computeCells(f);
  const first = cells.filter((c) => c.row === 0);
  exact([s.gap.x0, s.gap.x1, s.back.x0, s.back.x1], [first[1].x0, first[1].x1, first[0].x0, first[2].x1]);
  exact([s.zSplit], [first[0].z0 + first[0].depth / 2], 'half the depth: the back shelf behind, the units in front');
  assert.deepEqual([...s.back.cells, ...s.units.flatMap((u) => u.cells)].sort(), cells.map((c) => c.id).sort(), 'every cell is the back shelf\'s or a unit\'s');
  // lookOf says 'slidefront' while the rule holds; the view of the piece reads the same.
  assert.equal(m.lookOf(f), 'slidefront');
  const view = m.partFurniture(f, 'main');
  assert.deepEqual(frontOf(m.slideFront(view)), frontOf(s));
  assert.equal(m.lookOf(view), 'slidefront');
  // The second argument is the cell list to read.
  assert.deepEqual(m.slideFront(f, cells), s);
  assert.equal(m.slideFront(f, cells.map((c) => ({ ...c, kind: c.row === 2 ? 'drawer' : c.kind }))), null);
  assert.equal(m.slideFront(f, []), null);
  // Only the main part's cells are read: a cell of another part in the list changes nothing.
  assert.deepEqual(m.slideFront(f, [...cells, { ...cells[0], id: 'c-other', part: 'b-other', partRole: 'miya', kind: 'drawer' }]), s);
  // The size of the piece changes the numbers, not the rule; nothing is rounded.
  const wide = m.slideFront(piece('slideshelf', { width: 121.3, depth: 33.3, height: 180 }));
  near(frontOf(wide), [3, 1, -19.2167, 19.2167, 2, -39.9333, 0, -59.15, -20.7167, 0, 2, 20.7167, 59.15, 1], 'a wider one', 1e-4);
  near([wide.zSplit], [-16.65 + 0.5 + (33.3 - 0.5) / 2], 'half its depth', 1e-9);
});

test('slideFront: the gap is column max(1, k − 2); the mover is the column right of it, or the left one of two', () => {
  const f = piece('slideshelf');
  const shelves = (k, rows = 2) => withRows(f, Array.from({ length: rows }, () => R(1, Array(k).fill('shelf'))));
  // [k, gap column, gap x0, gap x1, mover, dx, units…]
  const table = {
    2: [2, 1, 0.75, 43.5, 0, 44.25, 0, -43.5, -0.75, 1],
    3: [3, 1, -14, 14, 2, -29.5, 0, -43.5, -15.5, 0, 2, 15.5, 43.5, 1],
    4: [4, 2, 0.75, 21.375, 3, -22.125, 0, -43.5, -22.875, 0, 1, -21.375, -0.75, 0, 3, 22.875, 43.5, 1],
    5: [5, 3, 9.6, 25.8, 4, -17.7, 0, -43.5, -27.3, 0, 1, -25.8, -9.6, 0, 2, -8.1, 8.1, 0, 4, 27.3, 43.5, 1],
    6: [6, 4, 15.5, 28.75, 5, -14.75, 0, -43.5, -30.25, 0, 1, -28.75, -15.5, 0, 2, -14, -0.75, 0, 3, 0.75, 14, 0, 5, 30.25, 43.5, 1],
  };
  for (const [k, want] of Object.entries(table)) {
    const g = shelves(Number(k));
    const s = m.slideFront(g);
    near(frontOf(s), want, `${k} columns`, 1e-9);
    assert.equal(m.lookOf(g), 'slidefront', `${k} columns`);
    assert.equal(s.gap.col, Math.max(1, k - 2));
    assert.deepEqual(s.units.map((u) => u.col), [...Array(Number(k)).keys()].filter((i) => i !== s.gap.col), 'a unit for every other column');
    assert.equal(s.units.filter((u) => u.moves).length, 1, 'one unit moves');
    assert.equal(s.units.find((u) => u.moves).col, s.mover);
    assert.deepEqual(s.units.map((u) => u.cells.length), s.units.map(() => 2), 'both rows');
    assert.equal(s.back.cells.length, 2);
    // The mover ends with its far edge on the gap's far edge.
    const unit = s.units.find((u) => u.moves);
    if (s.mover > s.gap.col) { assert.ok(s.dx < 0); exact([unit.x0 + s.dx], [s.gap.x0], `${k}: travels left`); }
    else { assert.ok(s.dx > 0); exact([unit.x1 + s.dx], [s.gap.x1], `${k}: travels right`); }
  }
  // One row is enough; ten rows work the same.
  for (const rows of [1, 10]) near(frontOf(m.slideFront(shelves(3, rows))), table[3], `${rows} rows`, 1e-9);
  assert.equal(m.slideFront(shelves(3, 10)).back.cells.length, 10);
  // Unequal widths: a narrower mover still ends on the gap's far edge.
  const narrow = m.slideFront(withRows(f, [R(1, ['shelf', 'shelf', 'shelf'], [1, 1.2, 1])]));
  near(frontOf(narrow), [3, 1, -15.75, 15.75, 2, -33, 0, -43.5, -17.25, 0, 2, 17.25, 43.5, 1], 'a wide gap', 1e-9);
  const two = m.slideFront(withRows(f, [R(1, ['shelf', 'shelf'], [1, 1.3])]));
  near(frontOf(two), [2, 1, -4.826, 43.5, 0, 49.826, 0, -43.5, -6.326, 1], 'two columns, the gap wider', 1e-3);
});

test('slideFront: off — one column, another kind, rows that differ, a mover wider than the gap, another preset', () => {
  const f = piece('slideshelf');
  const S3 = ['shelf', 'shelf', 'shelf'];
  const off = {
    'one column': [R(1, ['shelf']), R(1, ['shelf'])],
    'a drawer': [R(1, S3), R(1, ['shelf', 'drawer', 'shelf'])],
    'a 扉': [R(1, ['door', 'shelf', 'shelf'])],
    'a なし': [R(1, S3), R(1, ['shelf', 'shelf', 'void'])],
    'a フラップ扉': [R(1, ['shelf', 'shelf', 'flap'])],
    'two cells under three': [R(1, S3), R(1, ['shelf', 'shelf'])],
    'columns that do not line up': [R(1, S3), R(1, S3, [1, 1.2, 1])],
    'the mover wider than the gap': [R(1, S3, [1, 1, 1.2])],
    'two columns, the mover wider': [R(1, ['shelf', 'shelf'], [1.3, 1])],
  };
  for (const [name, rows] of Object.entries(off)) {
    const g = withRows(f, rows);
    assert.deepEqual(m.validateFurniture(g), [], name);
    assert.equal(m.slideFront(g), null, name);
    assert.equal(m.lookOf(g), null, `${name}: a plain bookcase`);
  }
  // Within the tolerance both hold: columns 0.1 cm off across the rows, a mover 0.3 cm wider than the gap.
  const within = {
    'columns within the tolerance': [R(1, S3), R(1, S3, [1, 1.01, 1])],
    'the mover a little wider': [R(1, S3, [1, 1, 1.01])],
  };
  for (const [name, rows] of Object.entries(within)) {
    const g = withRows(f, rows);
    assert.ok(m.slideFront(g), name);
    assert.equal(m.lookOf(g), 'slidefront', name);
  }
  const s = m.slideFront(withRows(f, within['the mover a little wider']));
  const unit = s.units.find((u) => u.moves);
  assert.ok(unit.x1 - unit.x0 > s.gap.x1 - s.gap.x0 && unit.x1 - unit.x0 <= s.gap.x1 - s.gap.x0 + m.LEAF_X_TOL);
  // The look is the preset's: the same shelves on another piece are a plain bookcase, whatever the piece says.
  for (const key of ['bookshelf', 'colorbox', 'cubeshelf', 'custom', 'slidecupboard', 'foldcloset']) {
    const g = { ...withRows(piece(key), [R(1, S3), R(1, S3)]), look: 'slidefront' };
    assert.equal(m.slideFront(g), null, key);
    assert.equal(m.lookOf(g), null, key);
  }
  // …and the スライド式本棚 keeps this-in-nothing whether the rule holds or not (holdsInCells: false is the preset's).
  const plain = withRows(f, off['a drawer']);
  assert.deepEqual(m.holdingCells(plain), []);
});

// --------------------------------------------------------------------------------------------------- foldRule (§2.4)

test('foldRule: the 折れ戸のクローゼット — one opening over 枕棚 and ハンガーパイプ, two pairs meeting in the middle', () => {
  const f = piece('foldcloset');
  const rule = m.foldRule(f);
  assert.deepEqual(Object.keys(rule), ['x0', 'x1', 'y0', 'y1', 'cells', 'pairs']);
  near([rule.x0, rule.x1, rule.y0, rule.y1], [-82, 82, 1.5, 227], 'the opening', 1e-9);
  assert.deepEqual(rule.cells.map(labelOf(f)), ['枕棚', 'ハンガーパイプ']);
  assert.deepEqual(rule.pairs, [{ key: 'fold:L', x0: -82, x1: 0, hinge: 'left' }, { key: 'fold:R', x0: 0, x1: 82, hinge: 'right' }]);
  // The hull of the storage cells: the row line between them is inside it.
  const cells = m.computeCells(f);
  exact([rule.x0, rule.x1, rule.y0, rule.y1], [cells[0].x0, cells[0].x1, cells[1].y0, cells[0].y1]);
  // Two pairs from 110 cm of opening (a piece 116 wide), one pair below; the pairs fill the opening.
  for (const [width, pairs] of [[170, 2], [116.5, 2], [116, 2], [115.99, 1], [115, 1], [60, 1]]) {
    const r = m.foldRule(piece('foldcloset', { width }));
    near([r.x0, r.x1], [-(width - 6) / 2, (width - 6) / 2], `width ${width}`, 1e-9);
    assert.deepEqual(r.pairs.map((p) => [p.key, p.hinge]), pairs === 2 ? [['fold:L', 'left'], ['fold:R', 'right']] : [['fold:L', 'left']], `width ${width}`);
    exact([r.pairs[0].x0, r.pairs.at(-1).x1], [r.x0, r.x1], `width ${width}: from side to side`);
    if (pairs === 2) exact([r.pairs[0].x1, r.pairs[1].x0], [(r.x0 + r.x1) / 2, (r.x0 + r.x1) / 2], `width ${width}: meeting in the middle`);
  }
  // 棚 and ハンガー掛け in any arrangement; なし cells are left out of the opening.
  const more = withRows(f, [R(0.2, ['shelf']), R(0.8, ['hang', 'shelf', 'hang'])]);
  assert.deepEqual(m.foldRule(more).cells.map(labelOf(more)), ['1段目', '2段目・左', '2段目・中', '2段目・右']);
  near([m.foldRule(more).y0, m.foldRule(more).y1], [1.5, 227], 'the same opening', 1e-9);
  const voidTop = withRows(f, [R(0.2, ['void']), R(0.8, ['hang'])]);
  assert.deepEqual(m.foldRule(voidTop).cells.map(labelOf(voidTop)), ['2段目']);
  near([m.foldRule(voidTop).x0, m.foldRule(voidTop).x1, m.foldRule(voidTop).y0, m.foldRule(voidTop).y1], [-82, 82, 1.5, 179.9], 'the doors end under the なし');
  const voidBeside = withRows(f, [R(0.2, ['shelf']), R(0.8, ['void', 'hang'], [1, 3])]);
  assert.deepEqual(m.foldRule(voidBeside).cells.map(labelOf(voidBeside)), ['1段目', '2段目・右']);
  // The view of the piece reads the same; the second argument is the cell list.
  assert.deepEqual(m.foldRule(m.partFurniture(f, 'main')), rule);
  assert.deepEqual(m.foldRule(f, cells), rule);
  assert.deepEqual(m.foldRule(f, cells.slice(1)).cells, [cells[1].id]);
  assert.equal(m.foldRule(f, []), null);
  // Only the main part's cells are read: a drawer of another part in the list changes nothing.
  assert.deepEqual(m.foldRule(f, [...cells, { ...cells[0], id: 'c-other', part: 'b-other', partRole: 'miya', kind: 'drawer' }]), rule);
});

test('foldRule: off — a kind with a front of its own, nothing to store, another preset', () => {
  const f = piece('foldcloset');
  for (const kind of ['drawer', 'door', 'slide', 'lid', 'tray', 'flap']) {
    const g = withRows(f, [R(0.2, ['shelf']), R(0.6, ['hang']), R(0.2, [kind])]);
    assert.equal(m.foldRule(g), null, `a ${kind} cell: today's fronts`);
  }
  assert.equal(m.foldRule(withRows(f, [R(1, ['void'])])), null, 'only なし');
  // The flag is the preset's: a wardrobe with 棚 and ハンガー掛け has no fold doors, whatever the piece says.
  for (const key of ['wardrobe', 'closet', 'hangerrack', 'custom', 'slidewardrobe', 'slideshelf']) {
    const g = { ...withRows(piece(key), [R(0.2, ['shelf']), R(0.8, ['hang'])]), foldDoors: true };
    assert.equal(m.foldRule(g), null, key);
  }
  // No front rule, door leaf or look comes with it: the doors are the 3D task's, the cells stay 棚 and ハンガー掛け.
  assert.equal(m.frontRule(f), null);
  assert.deepEqual(m.doorLeaves(f), []);
  assert.equal(m.lookOf(f), null);
  assert.deepEqual(m.holdingCells(f).map((c) => c.label), ['枕棚', 'ハンガーパイプ'], 'boxes still go in');
});

// --------------------------------------------------------------------------------------------- glassSlideRows (§2.5)

test('glassSlideRows: the rows of 引き戸 from the top down — the 食器棚（引き戸）\'s upper cabinet', () => {
  const f = piece('slidecupboard');
  assert.deepEqual(m.glassSlideRows(f), [0], 'the upper 引き戸; the lower one (under the drawers) is wood');
  const rows = (...list) => m.glassSlideRows(withRows(f, list));
  assert.deepEqual(rows(R(1, ['slide']), R(1, ['slide', 'slide']), R(1, ['slide'])), [0, 1, 2], 'all of them');
  assert.deepEqual(rows(R(1, ['slide']), R(1, ['slide', 'slide']), R(1, ['drawer']), R(1, ['slide'])), [0, 1], 'down to the first other row');
  assert.deepEqual(rows(R(1, ['shelf']), R(1, ['slide'])), [], 'the top row is no 引き戸');
  assert.deepEqual(rows(R(1, ['slide', 'drawer']), R(1, ['slide'])), [], 'a row counts when every cell is a 引き戸');
  assert.deepEqual(rows(R(1, ['slide', 'void']), R(1, ['slide'])), []);
  assert.deepEqual(rows(R(1, ['drawer'])), []);
  // The view of the piece reads the same; the second argument is the cell list.
  assert.deepEqual(m.glassSlideRows(m.partFurniture(f, 'main')), [0]);
  const cells = m.computeCells(f);
  assert.deepEqual(m.glassSlideRows(f, cells), [0]);
  assert.deepEqual(m.glassSlideRows(f, cells.map((c) => ({ ...c, kind: 'slide' }))), [0, 1, 2]);
  assert.deepEqual(m.glassSlideRows(f, []), []);
  // Only the main part's cells are read: a cell of another part in the list changes nothing.
  assert.deepEqual(m.glassSlideRows(f, [...cells, { ...cells[1], id: 'c-other', part: 'b-other', partRole: 'miya', row: 0 }]), [0]);
  // The flag is the preset's: the other pieces with 引き戸 keep their wooden ones.
  for (const key of ['slidewardrobe', 'slideshoebox', 'cupboard', 'closet', 'toiletrack', 'undercounter', 'custom']) {
    const g = { ...allKind(piece(key), 'slide'), glassSlides: true };
    assert.ok(m.computeCells(g).some((c) => c.kind === 'slide'), key);
    assert.deepEqual(m.glassSlideRows(g), [], key);
  }
  // Nothing else about the piece changes: no front rule, no look; boxes go behind both 引き戸.
  assert.equal(m.frontRule(f), null);
  assert.equal(m.lookOf(f), null);
  assert.deepEqual(m.holdingCells(f).map((c) => c.label), ['上の引き戸の中', '下の引き戸の中']);
});

// The fixed boards behind the glass 引き戸 (review R2-1): the 3D view draws glassBoardsIn, and a box stands under the
// lowest one (cellSpace), so a ファイルボックス (H31.8) or an 引き出しケース (H30) no longer fits the 80 cm compartment.
test('glassBoardsOf: the boards behind the 食器棚（引き戸）\'s glass panels keep a box under the lowest one', () => {
  const f = piece('slidecupboard');
  const top = cellAt(f, '上の引き戸の中');
  const low = cellAt(f, '下の引き戸の中');
  const hgt = top.y1 - top.y0;
  const bt = Math.min(1.8, Math.max(1, hgt * 0.02));
  const n = Math.min(4, Math.max(0, Math.round(hgt / 28) - 1));
  const boards = m.glassBoardsOf(f, top);
  assert.ok(n >= 1 && boards.length === n, `${n} boards in ${hgt} cm`);
  boards.forEach((b, i) => {
    const y = top.y0 + (hgt * (i + 1)) / (n + 1);
    exact([b.y0, b.y1], [y - bt / 2, y + bt / 2], `board ${i}`);
  });
  assert.deepEqual(m.glassBoardsIn(top), boards);
  assert.deepEqual(m.glassBoardsOf(f, low), [], 'the wooden 引き戸 below has no boards');
  for (const c of m.computeCells(f).filter((c) => c.id !== top.id)) assert.deepEqual(m.glassBoardsOf(f, c), [], c.label);
  const sp = m.cellSpace(f, top);
  assert.ok(Math.abs(sp.y0 + sp.height - boards[0].y0) < 1e-5, 'up to the lowest board');
  assert.equal(m.cellSpace(f, low).height, Math.round((low.y1 - low.y0) * 1e6) / 1e6, 'the wooden one: its whole height');
  assert.ok(Math.abs(m.cellInnerSize(f, top).h - (boards[0].y0 - top.y0)) < 1e-9, '内寸: the same height');
  const box = (type) => ({ id: `b-${type}`, roomId: 'r1', ...m.createFurniture(type), x: 0, z: 0, rotation: 0 });
  assert.equal(m.fitsInCell(box('filebox'), f, top), false, 'a ファイルボックス would pass through the lower board');
  assert.equal(m.fitsInCell(box('drawercase'), f, top), false, 'an 引き出しケース too');
  assert.equal(m.fitsInCell(box('filebox'), f, low), true, 'it fits behind the wooden 引き戸');
  // the same panels on another piece (no glassSlides) and any older piece: no boards, the whole height
  for (const key of OLD68) {
    const g = piece(key);
    for (const c of m.computeCells(g)) assert.deepEqual(m.glassBoardsOf(g, c), [], `${key} ${c.label}`);
  }
});

// The cell panel's 内寸 (review R2-2): the space that is really there.
test('cellInnerSize: a 床板下のふた\'s compartment and drawers, the スライド式本棚\'s back shelf and units, else the cell', () => {
  const size = (f, label) => { const s = m.cellInnerSize(f, cellAt(f, label)); return [s.w, s.h, s.d]; };
  for (const key of ['longchestbed', 'floorbed', 'lidbed', 'tatamibed']) {
    const f = piece(key);
    const lay = m.lidBedLayout(f);
    for (const lid of lay.lids) {
      const s = m.cellInnerSize(f, m.findCell(f, lid.id));
      exact([s.w, s.h, s.d], [lid.x1 - lid.x0, lid.y1 - lid.y0, lid.z1 - lid.z0], `${key} ふた`);
    }
    for (const c of m.computeCells(f).filter((c) => c.kind === 'drawer' && c.partRole === 'main')) {
      exact(size(f, c.label), [c.x1 - c.x0, c.y1 - c.y0, lay.drawerDepth], `${key} ${c.label}`);
    }
  }
  near(size(piece('longchestbed'), '長物収納'), [189, 36, 48], 'the long ふた', 0.5);
  near(size(piece('floorbed'), '床板下・足側'), [91, 28, 46.5], 'the floorbed ふた', 0.5);
  const shelf = piece('slideshelf');
  const sf = m.slideFront(shelf);
  const back = size(shelf, '奥1段目'), front = size(shelf, '前・左1段目');
  const c = cellAt(shelf, '奥1段目');
  assert.equal(back[0], sf.back.x1 - sf.back.x0, 'the back shelf: the whole width');
  assert.ok(back[2] < c.depth * 0.55 && back[2] > c.depth * 0.4, `about half the depth: ${back[2]}`);
  assert.ok(front[2] < c.depth * 0.55 && front[2] > c.depth * 0.4, `a front unit, too: ${front[2]}`);
  assert.equal(front[0], cellAt(shelf, '前・左1段目').x1 - cellAt(shelf, '前・左1段目').x0);
  // a plain bookcase (the rule off): the cell
  const plain = withRows(shelf, [R(1, ['shelf', 'shelf', 'shelf']), R(1, ['shelf', 'shelf'])]);
  assert.equal(m.slideFront(plain), null);
  for (const p of m.computeCells(plain)) exact(size(plain, p.label), [p.x1 - p.x0, p.y1 - p.y0, p.depth], p.label);
  // the 68 older presets: the cell rectangle, as before
  for (const key of OLD68) {
    const g = piece(key);
    for (const p of m.computeCells(g)) exact(size(g, p.label), [p.x1 - p.x0, p.y1 - p.y0, p.depth], `${key} ${p.label}`);
  }
});

// ------------------------------------------------------------------------------------------------------- lookOf

test('lookOf: tatami as the preset says, slidefront while its rule holds, null for the other 17', () => {
  const LOOKS = { tatamibed: 'tatami', slideshelf: 'slidefront', tatamiunit: 'tatami' };
  for (const key of NEW20) {
    assert.equal(m.lookOf(piece(key)), LOOKS[key] ?? null, key);
    // By its key alone there are no cells to hold a rule (as for the wagons' looks): only 畳 is read.
    assert.equal(m.lookOf(key), LOOKS[key] === 'tatami' ? 'tatami' : null, `${key} by its key`);
    assert.equal(m.wagonLook(piece(key)), null, key);
  }
  // 畳 does not depend on the layout: the 畳ユニット with shelves and doors, the 畳ベッド with drawers only.
  assert.equal(m.lookOf(withRows(piece('tatamiunit'), [R(1, ['shelf', 'door'])])), 'tatami');
  assert.equal(m.lookOf(withRows(piece('tatamibed'), [R(1, ['drawer'])])), 'tatami');
  assert.equal(m.lookOf(m.partFurniture(piece('tatamibed'), 'main')), 'tatami');
  // The piece's own field is not read.
  assert.equal(m.lookOf({ ...piece('bookshelf'), look: 'tatami' }), null);
  assert.equal(m.lookOf({ ...piece('tatamiunit'), look: 'slidefront' }), 'tatami');
});

// ------------------------------------------------------------------------------------- the 68 older presets (§0)

test('the 68 older presets: [] / null from every new rule — as made and with every row turned to each kind', () => {
  const KINDS = ['shelf', 'slide', 'hang', 'lid', 'door', 'drawer', 'tray', 'flap', 'void'];
  let pieces = 0;
  for (const key of OLD68) {
    const made = piece(key);
    for (const f of [made, ...KINDS.map((kind) => allKind(made, kind))]) {
      pieces += 1;
      const at = `${key} ${f === made ? 'as made' : m.computeCells(f)[0]?.kind}`;
      assert.equal(m.lidBedLayout(f), null, `${at} lidBedLayout`);
      assert.equal(m.slideFront(f), null, `${at} slideFront`);
      assert.equal(m.foldRule(f), null, `${at} foldRule`);
      assert.deepEqual(m.glassSlideRows(f), [], `${at} glassSlideRows`);
      assert.ok(!['slidefront', 'tatami'].includes(m.lookOf(f)), `${at} lookOf`);
      // A flap only where one is stored (none of the 68 offers it).
      const stored = m.computeCells(f).filter((c) => c.kind === 'flap').length;
      assert.equal(m.flapRuns(f).length > 0, stored > 0, `${at} flapRuns`);
      if (f === made) assert.equal(stored, 0, `${key}: no flap as made`);
      for (const part of m.furnitureParts(f)) {
        const view = m.partFurniture(f, part.key);
        assert.deepEqual([m.lidBedLayout(view), m.slideFront(view), m.foldRule(view), m.glassSlideRows(view)], [null, null, null, []], `${at} view of ${part.role}`);
        for (const row of [0, 1]) assert.equal(m.kindsFor(f, part.key, row).includes('flap'), false, `${at}: no flap offered`);
      }
    }
    assert.deepEqual(m.flapRuns(made), [], key);
    assert.equal(m.tidyLidRows(made.layout), made.layout, `${key} tidyLidRows`);
  }
  assert.equal(pieces, 680);
  // …and by key alone (the catalog's thumbnails ask by key).
  for (const key of OLD68) {
    assert.deepEqual([m.flapRuns(key), m.lidBedLayout(key), m.slideFront(key), m.foldRule(key), m.glassSlideRows(key)], [[], null, null, null, []], key);
  }
});

// ----------------------------------------------------------------------------------------------------- odd input

test('odd input: no rule throws; [] / null, or a layout of nothing', () => {
  const odd = [null, undefined, 'x', 3, NaN, true, {}, [], { type: 'zzz' }, { type: 'lidbed' }, { type: 'flaprange' }, { type: 'slideshelf' },
    { type: 'foldcloset' }, { type: 'slidecupboard' }, { type: 'lidbed', layout: 'x' }, { type: 'slideshelf', layout: { rows: 'x' } },
    { type: 'foldcloset', width: 'x', height: null, depth: -3, layout: { rows: [null, { h: 'x', cells: [null, 3, { kind: 'hang' }] }] } },
    { type: 'lidbed', width: 'x', layout: { rows: [null, { h: 'x', cells: [null, 3, { kind: 'lid' }] }] } }];
  const oddCells = [null, 'x', 3, {}, [null, 3, 'x', {}], [{ kind: 'flap' }], [{ kind: 'shelf', row: 0, col: 0 }, { kind: 'shelf', row: 0, col: 1 }],
    [{ kind: 'slide', row: 0 }], [{ kind: 'hang' }]];
  for (const f of odd) {
    const at = JSON.stringify(f) ?? String(f);
    assert.doesNotThrow(() => {
      const bed = m.lidBedLayout(f);
      // A piece that is no 床板下のふた bed has no layout; one that names the type gets one, however little it holds.
      if (f?.type === 'lidbed') assert.deepEqual(Object.keys(bed), ['top', 'u', 'drawerDepth', 'lids', 'closed'], at);
      else assert.equal(bed, null, at);
      assert.ok(Array.isArray(m.flapRuns(f)) && Array.isArray(m.glassSlideRows(f)), at);
      assert.ok([null, 'slidefront'].includes(m.lookOf(f)), at);
      m.slideFront(f);
      m.foldRule(f);
      m.kindsFor(f, 'main', 1);
      for (const cells of oddCells) {
        assert.ok(Array.isArray(m.flapRuns(f, cells)), at);
        assert.ok(Array.isArray(m.glassSlideRows(f, cells)), at);
        m.slideFront(f, cells);
        m.foldRule(f, cells);
      }
    }, at);
  }
  // Without a piece (or with one that names no preset with the gate) the gated rules are off for any cells.
  for (const f of [null, undefined, 'x', {}, { type: 'zzz' }, { type: 'bookshelf' }]) {
    for (const cells of oddCells) {
      assert.equal(m.slideFront(f, cells), null);
      assert.equal(m.foldRule(f, cells), null);
      assert.deepEqual(m.glassSlideRows(f, cells), []);
      // flapRuns is not gated: a flap among the cells is a run.
      assert.equal(m.flapRuns(f, cells).length, Array.isArray(cells) && cells.some((c) => c?.kind === 'flap') ? 1 : 0);
    }
  }
  // A cell list with holes: the cells that are cells count.
  const shoe = piece('flapshoebox');
  const cells = m.computeCells(shoe);
  assert.deepEqual(m.flapRuns(shoe, [null, cells[0], 3, 'x', cells[3]]).map((r) => r.cells[0]), [cells[0].id, cells[3].id]);
});

// ----------------------------------------------------------------------------- an older build's reading (§2.1, §7)

test('a build that does not know a kind reads 棚, one that does not know a type reads 自由な家具 — as Version 9 reads round 3', () => {
  // The mechanism, with a kind and a type this build does not know either (Version 9 reads `flap` and `flaprange`
  // through the same lines; the comparison with its model.js is in the round's report).
  const range = piece('flaprange');
  const future = { ...range, type: 'futurerack', layout: { rows: range.layout.rows.map((r) => ({ ...r, cells: r.cells.map((c) => (c.kind === 'flap' ? { ...c, kind: 'zzz' } : c)) })) } };
  assert.deepEqual(m.computeCells(future).map((c) => [c.kind, c.label]), [['tray', 'スライド棚'], ['drawer', '引き出し'], ['shelf', 'フラップ扉の中']], 'drawn and listed as 棚, under its label');
  assert.deepEqual(m.normalizeLayout(future.layout).rows.map((r) => r.cells[0].kind), ['tray', 'drawer', 'shelf'], 'and stored as 棚 once its layout is saved');
  assert.equal(m.styleOf(future), 'box');
  assert.deepEqual(m.kindsFor(future), ['drawer', 'shelf', 'door', 'slide', 'hang', 'void'], 'the 自由な家具\'s kinds');
  assert.equal(m.normalizeRecord('furniture', { ...future, layout: range.layout }).type, 'custom');
  assert.equal(m.lookOf(future), null);
  assert.deepEqual([m.lidBedLayout(future), m.slideFront(future), m.foldRule(future), m.glassSlideRows(future)], [null, null, null, []]);
  // This build keeps a stored フラップ扉 through every normaliser, on any type — a 自由な家具 included — and reads it as
  // a storage cell that takes no boxes.
  for (const key of ['flaprange', 'custom', 'bookshelf', 'tvboard']) {
    const made = piece(key);
    const id = made.layout.rows[0].cells[0].id;
    const f = { ...made, layout: m.setCellKind(made.layout, id, 'flap') };
    assert.deepEqual(m.validateFurniture(f), [], key);
    assert.equal(m.normalizeLayout(f.layout).rows[0].cells[0].kind, 'flap', key);
    assert.equal(m.normalizeRecord('furniture', f).layout.rows[0].cells[0].kind, 'flap', key);
    assert.equal(m.templateFromFurniture(f).layout.rows[0].cells[0].kind, 'flap', key);
    assert.equal(m.furnitureFromTemplate(m.templateFromFurniture(f)).layout.rows[0].cells[0].kind, 'flap', `${key} from a template`);
    const cell = m.findCell(f, id);
    assert.equal(cell.kind, 'flap', key);
    assert.ok(m.storageCells(f).some((c) => c.id === id), `${key}: things can be registered in it`);
    assert.equal(m.holdsInCell(f, cell), false, `${key}: no box stands in it`);
    assert.equal(m.flapRuns(f).filter((r) => r.cells.includes(id)).length, 1, key);
  }
  // A kind that is no kind is still refused when a piece is saved.
  assert.deepEqual(m.validateFurniture(future), ['区画の種類が正しくありません']);
});
