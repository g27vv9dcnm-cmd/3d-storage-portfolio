// Design 2026-11-06 (家じゅうの収納 第2弾) model, the fronts (M1–M4, §3.2, §3.8): one rule per preset (frontRule:
// tallDoors, look 'cupboard', mirrorDoors, closedVoids, and round 1's glass doors) and one list of leaves (leavesOf,
// doorLeaves, vanityLeaves) that the 3D view and the front views draw. Older pieces keep today's fronts.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../js/model.js';

const EPS = 1e-9;
// The design's tables give cm to 0.01.
const near = (actual, expected, msg, tol = 0.01) => {
  assert.equal(actual.length, expected.length, msg);
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) <= tol + EPS, `${msg ?? ''} [${i}] ${v} ≉ ${expected[i]}`));
};
// The front views' knob position: from the leaf's top, as a share of its height, to 1e-4.
const kyOf = (l) => Math.round(((l.y1 - l.knob) / (l.y1 - l.y0)) * 1e4) / 1e4;

const OLD46 = m.PRESET_KEYS.slice(0, 46);
const NEW22 = m.PRESET_KEYS.slice(46, 68);   // round 2's; round 3's 20 come after them (presets88, variants)
const RULE = { merge: false, glass: null, mirror: null, closed: false, mirrorFull: false, cx: 0, round1Glass: false };
const rule = (o = {}) => ({ ...RULE, ...o });

// A leaf as the tests read it: its cells by label, its face, hinge, box and knob.
function checkLeaves(f, leaves, want, msg) {
  const label = new Map(m.computeCells(f).map((c) => [c.id, c.label]));
  assert.equal(leaves.length, want.length, `${msg}: ${leaves.length} leaves`);
  leaves.forEach((l, i) => {
    const w = want[i];
    const at = `${msg} leaf ${i}`;
    assert.deepEqual(l.cells.map((id) => label.get(id)), w.cells, `${at} cells`);
    assert.equal(l.face, w.face, `${at} face`);
    assert.equal(l.hinge, w.hinge, `${at} hinge`);
    if (w.x) near([l.x0, l.x1], w.x, `${at} x`);
    near([l.y0, l.y1], w.y, `${at} y`);
    if (w.knob != null) near([l.knob], [w.knob], `${at} knob`);
    if (w.ky != null) assert.equal(kyOf(l), w.ky, `${at} ky`);
    assert.equal(l.full, w.full, `${at} full`);
    assert.equal(l.part, w.part ?? 'main', `${at} part`);
    assert.equal(l.key, `${l.part}:${l.cells[0]}`, `${at} key`);
  });
}

// Pieces edited the way 段と仕切り edits them (cells without an id get a fresh one).
const withRows = (f, rows) => ({ ...f, layout: m.normalizeLayout({ ...f.layout, rows }) });
const copyRow = (row, extra = {}) => ({ ...row, ...extra, cells: row.cells.map((c) => ({ ...c, id: undefined })) });
const oneCell = (row, kind) => ({ ...row, cells: [{ ...row.cells[0], kind, w: 1 }] });

// Hand-built cells (as the prototype built them): a stand-in part view with its own frame.
let seq = 0;
const make = (W, D, H, frame, rows) => ({
  id: 'f-hand', type: 'custom', name: 'x', width: W, depth: D, height: H, color: '#d9c3a0', frame, partKey: 'main', partName: '', partRole: 'main',
  layout: { rows: rows.map(([h, kinds, w]) => ({ h, cells: kinds.map((kind, i) => ({ id: `h${seq++}`, kind, w: w ? w[i] : 1 })) })) },
});
const SHOE = { side: 1.8, top: 2, bottom: 10, back: 0.6, divider: 1.5 };
const rowsOf = (n, kinds, w) => Array.from({ length: n }, () => [1, kinds, w]);
const leavesOfPiece = (f, r, hangY = 0) => m.leavesOf(m.computeCells(f), r, hangY);

// ------------------------------------------------------------------------------------------- frontRule

test('frontRule: null for the older presets but the コレクションケース, for custom and for unknown types', () => {
  for (const key of OLD46) {
    const f = m.createFurniture(key);
    if (key === 'glasscase') continue;
    assert.equal(m.frontRule(f), null, key);
  }
  assert.deepEqual(m.frontRule(m.createFurniture('glasscase')),
    { merge: false, glass: 'all', mirror: null, closed: false, mirrorFull: false, cx: 0, round1Glass: true });
  assert.equal(m.frontRule(m.createFurniture('custom')), null);
  assert.equal(m.frontRule({ type: 'zzz' }), null);
  assert.equal(m.frontRule({}), null);
  assert.equal(m.frontRule(null), null);
});

test('frontRule: the rule of each flagged preset (§3.8)', () => {
  const rules = {
    cupboard: rule({ merge: true, glass: 'top' }),
    kitchenboard: rule({ merge: true }),
    systemkitchen: rule({ closed: true }),
    wallcabinet: rule({ merge: true }),
    sanitarychest: rule({ merge: true }),
    shoebox: rule({ merge: true }),
    tallshoebox: rule({ merge: true, mirror: 'left' }),
    tvboard: rule({ merge: true }),
  };
  for (const key of NEW22) assert.deepEqual(m.frontRule(m.createFurniture(key)), rules[key] ?? null, key);
  // Read from the preset only: a piece's own fields change nothing.
  assert.deepEqual(m.frontRule({ ...m.createFurniture('pantry'), tallDoors: true, look: 'cupboard' }), null);
  // The style gate, with a fake catalog.
  assert.equal(m.frontRule({ type: 'x' }, { x: { style: 'wagon', tallDoors: true }, custom: {} }), null);
  assert.deepEqual(m.frontRule({ type: 'x' }, { x: { tallDoors: true }, custom: {} }), rule({ merge: true }), 'no style is box');
  assert.deepEqual(m.frontRule({ type: 'x' }, { x: { style: 'box', mirrorDoors: 'all' }, custom: {} }), rule({ mirror: 'all' }));
  assert.equal(m.frontRule({ type: 'x' }, { x: { style: 'box', mirrorDoors: 'right' }, custom: {} }), null, 'only left or all');
});

test('the flags are valid: tallDoors and closedVoids true, mirrorDoors left or all, known looks, only on box', () => {
  const LOOKS = ['basket', 'glass', 'wood', 'file', 'cupboard', 'bins', 'laundry', 'side',
    'slidefront', 'tatami',    // design 2026-11-12 N3, N6
    'aframe', 'tension', 'wall', 'corner', 'cover'];   // ハンガーラックの形 (design 2026-11-18), on style hanger only
  for (const key of m.PRESET_KEYS) {
    const p = m.PRESETS[key];
    assert.ok(p.tallDoors === undefined || p.tallDoors === true, `${key} tallDoors`);
    assert.ok(p.closedVoids === undefined || p.closedVoids === true, `${key} closedVoids`);
    assert.ok(p.mirrorDoors === undefined || p.mirrorDoors === 'left' || p.mirrorDoors === 'all', `${key} mirrorDoors`);
    assert.ok(p.look === undefined || LOOKS.includes(p.look), `${key} look ${p.look}`);
    if ((p.style ?? 'box') !== 'box') {
      for (const flag of ['tallDoors', 'mirrorDoors', 'closedVoids']) assert.equal(p[flag], undefined, `${key} (${p.style}) ${flag}`);
      assert.notEqual(p.look, 'cupboard', `${key} (${p.style}) look`);
    }
  }
});

// ------------------------------------------------------------------------------- leaves (§3.8 leaves table)

test('leaves: 食器棚 — glass over two rows, the wood ④ one-cell leaves', () => {
  const f = m.createFurniture('cupboard');
  checkLeaves(f, m.doorLeaves(f), [
    { cells: ['1段目・左', '2段目・左'], face: 'glass', hinge: 'left', x: [-33.2, -1.25], y: [87.03, 198], knob: 142.51, ky: 0.5 },
    { cells: ['1段目・右', '2段目・右'], face: 'glass', hinge: 'right', x: [1.25, 33.2], y: [87.03, 198], knob: 142.51, ky: 0.5 },
    { cells: ['4段目・左'], face: 'wood', hinge: 'left', x: [-33.2, -1.25], y: [9, 69.14], knob: 59.93, ky: 0.1532 },
    { cells: ['4段目・右'], face: 'wood', hinge: 'right', x: [1.25, 33.2], y: [9, 69.14], knob: 59.93, ky: 0.1532 },
  ], '食器棚');
});

test('leaves: 食器棚 with ④ split into two rows — the wood merges, never with the glass', () => {
  const f0 = m.createFurniture('cupboard');
  const R = f0.layout.rows;
  const f = withRows(f0, [...R.slice(0, 3), { ...R[3], h: 2.8 }, copyRow(R[3], { h: 2.8 })]);
  checkLeaves(f, m.doorLeaves(f), [
    { cells: ['1段目・左', '2段目・左'], face: 'glass', hinge: 'left', y: [88.52, 198], knob: 143.26, ky: 0.5 },
    { cells: ['1段目・右', '2段目・右'], face: 'glass', hinge: 'right', y: [88.52, 198], knob: 143.26, ky: 0.5 },
    { cells: ['4段目・左', '5段目・左'], face: 'wood', hinge: 'left', y: [9, 70.81], knob: 61.43 },
    { cells: ['4段目・右', '5段目・右'], face: 'wood', hinge: 'right', y: [9, 70.81], knob: 61.43 },
  ], '食器棚 ④ split');
});

test('leaves: 食器棚 with ① = [door, shelf] — no glass (R1); tallDoors still makes wooden leaves', () => {
  const f0 = m.createFurniture('cupboard');
  const R = f0.layout.rows;
  const f = withRows(f0, [{ ...R[0], cells: [R[0].cells[0], { ...R[0].cells[1], kind: 'shelf' }] }, ...R.slice(1)]);
  checkLeaves(f, m.doorLeaves(f), [
    { cells: ['1段目・左', '2段目・左'], face: 'wood', hinge: 'left', y: [87.03, 198], knob: 101.28 },
    { cells: ['2段目・右'], face: 'wood', hinge: 'right', y: [87.03, 141.26], knob: 100 },
    { cells: ['4段目・左'], face: 'wood', hinge: 'left', y: [9, 69.14], knob: 59.93 },
    { cells: ['4段目・右'], face: 'wood', hinge: 'right', y: [9, 69.14], knob: 59.93 },
  ], '食器棚 ① [door, shelf]');
});

test('leaves: キッチンボード — one-cell wood leaves above and below', () => {
  const f = m.createFurniture('kitchenboard');
  checkLeaves(f, m.doorLeaves(f), [
    { cells: ['1段目・左'], face: 'wood', hinge: 'left', x: [-37.5, -1], y: [136, 189], knob: 144.5, ky: 0.8396 },
    { cells: ['1段目・右'], face: 'wood', hinge: 'right', x: [1, 37.5], y: [136, 189], knob: 144.5, ky: 0.8396 },
    { cells: ['4段目・左'], face: 'wood', hinge: 'left', x: [-37.5, -1], y: [8, 47], knob: 39.75, ky: 0.1859 },
    { cells: ['4段目・右'], face: 'wood', hinge: 'right', x: [1, 37.5], y: [8, 47], knob: 39.75, ky: 0.1859 },
  ], 'キッチンボード');
});

test('leaves: 吊り戸棚 (hangY 150) — one pair of doors over two rows, the handles at the lower edge', () => {
  const f = m.createFurniture('wallcabinet');
  assert.equal(m.wallY(f.type), 150);
  checkLeaves(f, m.doorLeaves(f), [
    { cells: ['1段目・左', '2段目・左'], face: 'wood', hinge: 'left', x: [-43.2, -0.9], y: [1.8, 48.2], knob: 9.64, ky: 0.831 },
    { cells: ['1段目・右', '2段目・右'], face: 'wood', hinge: 'right', x: [0.9, 43.2], y: [1.8, 48.2], knob: 9.64, ky: 0.831 },
  ], '吊り戸棚');
  // On the floor (hangY 0) the same doors would put the handle at their top.
  const low = m.leavesOf(m.computeCells(f), m.frontRule(f), 0);
  assert.ok(low[0].knob > 40, `${low[0].knob}`);
});

test('leaves: サニタリーチェスト — the doors of ① as one-cell leaves', () => {
  const f = m.createFurniture('sanitarychest');
  checkLeaves(f, m.doorLeaves(f), [
    { cells: ['1段目・左'], face: 'wood', hinge: 'left', x: [-20.7, -0.75], y: [122.14, 178.2], knob: 130.95, ky: 0.8429 },
    { cells: ['1段目・右'], face: 'wood', hinge: 'right', x: [0.75, 20.7], y: [122.14, 178.2], knob: 130.95, ky: 0.8429 },
  ], 'サニタリーチェスト');
});

test('leaves: 下駄箱 — one tall door per column over five rows', () => {
  const f = m.createFurniture('shoebox');
  const col = (side) => [1, 2, 3, 4, 5].map((r) => `${r}段目・${side}`);
  checkLeaves(f, m.doorLeaves(f), [
    { cells: col('左'), face: 'wood', hinge: 'left', x: [-35.8, -0.75], y: [10, 99], knob: 86.9, ky: 0.136 },
    { cells: col('右'), face: 'wood', hinge: 'right', x: [0.75, 35.8], y: [10, 99], knob: 86.9, ky: 0.136 },
  ], '下駄箱');
});

test('leaves: 下駄箱 with its 3rd row 棚 — four leaves', () => {
  const f0 = m.createFurniture('shoebox');
  const f = withRows(f0, f0.layout.rows.map((r, i) => (i === 2 ? oneCell(r, 'shelf') : r)));
  checkLeaves(f, m.doorLeaves(f), [
    { cells: ['1段目・左', '2段目・左'], face: 'wood', hinge: 'left', y: [64.3, 99], knob: 91.75 },
    { cells: ['1段目・右', '2段目・右'], face: 'wood', hinge: 'right', y: [64.3, 99], knob: 91.75 },
    { cells: ['4段目・左', '5段目・左'], face: 'wood', hinge: 'left', y: [10, 44.7], knob: 37.45 },
    { cells: ['4段目・右', '5段目・右'], face: 'wood', hinge: 'right', y: [10, 44.7], knob: 37.45 },
  ], '下駄箱 3段目 棚');
});

test('leaves: 背の高い下駄箱 — the left door a full-height mirror', () => {
  const f = m.createFurniture('tallshoebox');
  const col = (side) => [1, 2, 3, 4, 5, 6, 7, 8].map((r) => `${r}段目・${side}`);
  checkLeaves(f, m.doorLeaves(f), [
    { cells: col('左'), face: 'mirror', hinge: 'left', x: [-35.8, -0.75], y: [10, 182.5], knob: 100, ky: 0.4783 },
    { cells: col('右'), face: 'wood', hinge: 'right', x: [0.75, 35.8], y: [10, 182.5], knob: 100, ky: 0.4783 },
  ], '背の高い下駄箱');
});

test('leaves: 背の高い下駄箱 コの字 (its 5th row 棚) — four leaves, both left ones mirrors', () => {
  const f0 = m.createFurniture('tallshoebox');
  const f = withRows(f0, f0.layout.rows.map((r, i) => (i === 4 ? oneCell(r, 'shelf') : r)));
  checkLeaves(f, m.doorLeaves(f), [
    { cells: ['1段目・左', '2段目・左', '3段目・左', '4段目・左'], face: 'mirror', hinge: 'left', y: [97, 182.5], knob: 108.75 },
    { cells: ['1段目・右', '2段目・右', '3段目・右', '4段目・右'], face: 'wood', hinge: 'right', y: [97, 182.5], knob: 108.75 },
    { cells: ['6段目・左', '7段目・左', '8段目・左'], face: 'mirror', hinge: 'left', y: [10, 73.75], knob: 64.18 },
    { cells: ['6段目・右', '7段目・右', '8段目・右'], face: 'wood', hinge: 'right', y: [10, 73.75], knob: 64.18 },
  ], 'コの字');
});

test('leaves: テレビ台 — the side doors; split into two rows, 2-cell side leaves and the centre shelves apart', () => {
  const f = m.createFurniture('tvboard');
  checkLeaves(f, m.doorLeaves(f), [
    { cells: ['左'], face: 'wood', hinge: 'left', x: [-73.2, -37.5], y: [5.5, 28.6], knob: 21.35, ky: 0.3139 },
    { cells: ['右'], face: 'wood', hinge: 'right', x: [37.5, 73.2], y: [5.5, 28.6], knob: 21.35, ky: 0.3139 },
  ], 'テレビ台');
  const split = withRows(f, [f.layout.rows[0], copyRow(f.layout.rows[0])]);
  checkLeaves(split, m.doorLeaves(split), [
    { cells: ['1段目・左', '2段目・左'], face: 'wood', hinge: 'left', y: [5.5, 28.6], knob: 21.35 },
    { cells: ['1段目・右', '2段目・右'], face: 'wood', hinge: 'right', y: [5.5, 28.6], knob: 21.35 },
  ], 'テレビ台 split');
  assert.deepEqual(m.computeCells(split).filter((c) => c.kind === 'shelf').map((c) => c.label), ['1段目・中', '2段目・中']);
});

test('leaves: 洗面化粧台 — wooden doors under the counter, full mirrors on the cabinet', () => {
  const f = m.createFurniture('vanity');
  const cab = m.furnitureParts(f).find((p) => p.role === 'mirrorcab').key;
  const want = [
    { cells: ['洗面台の下・左'], face: 'wood', hinge: 'left', x: [-35.7, -0.9], y: [8, 73], knob: 63.3, ky: 0.1492 },
    { cells: ['洗面台の下・右'], face: 'wood', hinge: 'right', x: [0.9, 35.7], y: [8, 73], knob: 63.3, ky: 0.1492 },
    { cells: ['鏡の裏・左'], face: 'mirror', hinge: 'left', x: [-36, -13], y: [95, 170], knob: 105.7, ky: 0.8573, full: true, part: cab },
    { cells: ['鏡の裏・中'], face: 'mirror', hinge: 'left', x: [-11.5, 11.5], y: [95, 170], knob: 105.7, ky: 0.8573, full: true, part: cab },
    { cells: ['鏡の裏・右'], face: 'mirror', hinge: 'right', x: [13, 36], y: [95, 170], knob: 105.7, ky: 0.8573, full: true, part: cab },
  ];
  checkLeaves(f, m.doorLeaves(f), want, '洗面化粧台');
  checkLeaves(f, m.vanityLeaves(f), want, 'vanityLeaves');
  // 鏡の裏・右 → なし: two cabinet leaves, both hinged left.
  const blocks = f.layout.blocks.map((b) => ({ ...b, rows: [{ ...b.rows[0], cells: b.rows[0].cells.map((c, i) => (i === 2 ? { ...c, kind: 'void' } : c)) }] }));
  const noRight = { ...f, layout: m.normalizeLayout({ ...f.layout, blocks }) };
  const leaves = m.doorLeaves(noRight).filter((l) => l.part === cab);
  assert.deepEqual(leaves.map((l) => [l.face, l.hinge]), [['mirror', 'left'], ['mirror', 'left']]);
  // The cabinet's part view: the same leaves in its own coordinates (knob 20.7).
  const view = m.partFurniture(f, cab);
  assert.deepEqual(m.doorLeaves(view).map((l) => [l.face, l.full, l.hinge, Math.round(l.knob * 100) / 100]),
    [['mirror', true, 'left', 20.7], ['mirror', true, 'left', 20.7], ['mirror', true, 'right', 20.7]]);
});

// The shipped glass-door runs of round 1 (scene.js glassDoorRuns and buildGlassDoor's hinge, design 2026-11-05 §4.3),
// kept here as the reference: the 3D view now draws the コレクションケース from doorLeaves.
function glassDoorRuns(cells) {
  const runs = new Map();
  const doors = cells.filter((c) => c.kind === 'door').sort((a, b) => a.row - b.row);
  for (const c of doors) {
    const above = doors.find((q) => q.row === c.row - 1 && Math.abs(q.x0 - c.x0) <= 0.5 && Math.abs(q.x1 - c.x1) <= 0.5);
    const run = above ? runs.get(above.id) : { cells: [], group: null };
    run.cells.push(c);
    runs.set(c.id, run);
  }
  return runs;
}
const shippedHingeLeft = (top) => {
  const outer = top.colCount > 1 && (top.col === 0 || top.col === top.colCount - 1);
  return outer ? top.col === 0 : (top.x0 + top.x1) / 2 <= 0.5;
};

test('leaves: コレクションケース (round1Glass) — the shipped glassDoorRuns, its hinges, knob 91.75', () => {
  const f = m.createFurniture('glasscase');
  const col = (side) => [1, 2, 3, 4, 5].map((r) => `${r}段目・${side}`);
  checkLeaves(f, m.doorLeaves(f), [
    { cells: col('左'), face: 'glass', hinge: 'left', y: [6, 177.5], knob: 91.75, ky: 0.5 },
    { cells: col('右'), face: 'glass', hinge: 'right', y: [6, 177.5], knob: 91.75, ky: 0.5 },
  ], 'コレクションケース');
  // The same runs and hinges as the shipped code, also on edited cases (a 3-door row, a shelf row, one door).
  const R = f.layout.rows;
  const three = { ...R[2], cells: [...R[2].cells, { kind: 'door', w: 1 }] };
  const variants = [f, withRows(f, R.map((r, i) => (i === 2 ? three : r))), withRows(f, R.map((r, i) => (i === 1 ? oneCell(r, 'shelf') : r))),
    withRows(f, R.map((r, i) => (i === 3 ? oneCell(r, 'door') : r)))];
  for (const [i, g] of variants.entries()) {
    const cells = m.computeCells(g);
    const shipped = [...new Set(glassDoorRuns(cells).values())];
    const leaves = m.doorLeaves(g, cells);
    assert.deepEqual(leaves.map((l) => l.cells), shipped.map((r) => r.cells.map((c) => c.id)), `variant ${i} runs`);
    assert.deepEqual(leaves.map((l) => l.hinge), shipped.map((r) => (shippedHingeLeft(r.cells[0]) ? 'left' : 'right')), `variant ${i} hinges`);
    for (const l of leaves) assert.equal(l.face, 'glass');
  }
});

// ------------------------------------------------------------------- rule cases on hand-built cells (§3.8)

test('rule case: 3 columns × 3 rows hinge left / left (the middle by today\'s rule) / right', () => {
  const f = make(120, 40, 180, SHOE, rowsOf(3, ['door', 'door', 'door']));
  const leaves = leavesOfPiece(f, rule({ merge: true }));
  assert.deepEqual(leaves.map((l) => [l.hinge, l.cells.length]), [['left', 3], ['left', 3], ['right', 3]]);
});

test('rule case: columns w 2:1:1 — the middle column (x 0…28.4) hinges right', () => {
  const f = make(120, 40, 180, SHOE, rowsOf(2, ['door', 'door', 'door'], [2, 1, 1]));
  const leaves = leavesOfPiece(f, rule({ merge: true }));
  assert.deepEqual(leaves.map((l) => l.hinge), ['left', 'right', 'right']);
  near([leaves[1].x0, leaves[1].x1], [0, 28.35], 'the middle column');
});

test('rule case: rows [door × 3] over [door × 2] — five one-cell leaves, nothing merged', () => {
  const f = make(120, 40, 180, SHOE, [[1, ['door', 'door', 'door']], [1, ['door', 'door']]]);
  const leaves = leavesOfPiece(f, rule({ merge: true }));
  assert.equal(leaves.length, 5);
  for (const l of leaves) assert.equal(l.cells.length, 1);
  assert.deepEqual(leaves.map((l) => l.hinge), ['left', 'left', 'right', 'left', 'right']);
});

test('rule case: the column tolerance — x1 0.38 apart merges, 0.57 apart does not', () => {
  const at = (dw) => make(100, 35, 120, SHOE, [[1, ['door', 'door'], [50, 50]], [1, ['door', 'door'], [50 + dw, 50 - dw]]]);
  const apart = (f) => { const c = m.computeCells(f); return Math.round((c[2].x1 - c[0].x1) * 100) / 100; };
  const a = at(0.4), b = at(0.6);
  assert.equal(apart(a), 0.38);
  assert.equal(apart(b), 0.57);
  assert.deepEqual(leavesOfPiece(a, rule({ merge: true })).map((l) => l.cells.length), [2, 2]);
  assert.deepEqual(leavesOfPiece(b, rule({ merge: true })).map((l) => l.cells.length), [1, 1, 1, 1]);
  assert.equal(m.LEAF_X_TOL, 0.5);
});

test('rule case: a mirror leaf under 20 × 30 stays wood (a full mirror does not)', () => {
  // 23 cm wide doors: 61.5 tall ones become mirrors, 20.5 tall ones stay wood (and, without merge, plain doors).
  const f = make(75, 17, 93, { side: 1.5, top: 8, bottom: 1.5, back: 0.6, divider: 1.5 }, [[60, ['door', 'door', 'door']], [20, ['door', 'door', 'door']]]);
  const cells = m.computeCells(f);
  near([cells[3].y1 - cells[3].y0], [20.5], 'the low doors');
  const plain = m.leavesOf(cells, rule({ mirror: 'all' }));
  assert.deepEqual(plain.map((l) => [l.face, l.cells.length, l.full]), [['mirror', 1, undefined], ['mirror', 1, undefined], ['mirror', 1, undefined]]);
  // Merged with the doors above, the low ones are part of tall mirrors; on their own (tallDoors) they stay wood.
  const merged = m.leavesOf(cells, rule({ merge: true, mirror: 'all' }));
  assert.deepEqual(merged.map((l) => [l.face, l.cells.length]), Array(3).fill(['mirror', 2]));
  const low = make(75, 17, 30, { side: 1.5, top: 8, bottom: 1.5, back: 0.6, divider: 1.5 }, [[1, ['door', 'door', 'door']]]);
  const lc = m.computeCells(low);
  near([lc[0].x1 - lc[0].x0, lc[0].y1 - lc[0].y0], [23, 20.5], 'a low door');
  assert.deepEqual(m.leavesOf(lc, rule({ merge: true, mirror: 'all' })).map((l) => l.face), ['wood', 'wood', 'wood']);
  const full = m.leavesOf(cells, rule({ mirror: 'all', mirrorFull: true }));
  assert.deepEqual(full.map((l) => [l.face, l.full]), Array(6).fill(['mirror', true]));
  // A full mirror's finger pull sits at its lower edge.
  near([full[0].knob, full[3].knob], [32.85, 8.75], 'full mirror knobs');
  // A narrow door (under 20 cm) stays wood too.
  const narrow = make(60, 35, 120, SHOE, rowsOf(2, ['door', 'door', 'door']));
  const nc = m.computeCells(narrow);
  assert.ok(nc[0].x1 - nc[0].x0 < 20);
  assert.deepEqual(m.leavesOf(nc, rule({ merge: true, mirror: 'all' })).map((l) => l.face), ['wood', 'wood', 'wood']);
});

test('rule case: mirrorDoors \'all\' and \'left\', and glass winning over a mirror', () => {
  const f = make(75.2, 35, 184.5, SHOE, rowsOf(2, ['door', 'door']));
  const cells = m.computeCells(f);
  assert.deepEqual(m.leavesOf(cells, rule({ merge: true, mirror: 'all' })).map((l) => [l.face, l.hinge]), [['mirror', 'left'], ['mirror', 'right']]);
  assert.deepEqual(m.leavesOf(cells, rule({ merge: true, mirror: 'left' })).map((l) => [l.face, l.hinge]), [['mirror', 'left'], ['wood', 'right']]);
  const glass = m.leavesOf(cells, rule({ glass: 'all', mirror: 'all' }));
  assert.deepEqual(glass.map((l) => [l.face, l.cells.length]), [['glass', 2], ['glass', 2]]);
  near([glass[0].knob], [(10 + 182.5) / 2], 'a glass knob at the middle');
});

test('rule case: a very short door has its knob at the middle; no rule or no door gives no leaves', () => {
  const f = make(80, 35, 16, { side: 1.8, top: 1.8, bottom: 1.8, back: 0.6, divider: 1.8 }, [[1, ['door', 'door']]]);
  const cells = m.computeCells(f);
  near([cells[0].y1 - cells[0].y0], [12.4], 'the door');
  for (const l of m.leavesOf(cells, rule({ merge: true }))) near([l.knob], [(l.y0 + l.y1) / 2], 'middle');
  assert.deepEqual(m.leavesOf(cells, null), []);
  assert.deepEqual(leavesOfPiece(make(80, 35, 60, SHOE, [[1, ['shelf', 'drawer']]]), rule({ merge: true })), []);
  // Without merge a one-cell wooden door is today's plain door, not a leaf.
  assert.deepEqual(m.leavesOf(cells, rule()), []);
});

// ------------------------------------------------------------------------------ doorLeaves, nothing stored

test('doorLeaves: [] for the older presets but the コレクションケース; else leavesOf with the rule and wallY', () => {
  for (const key of OLD46) {
    const f = m.createFurniture(key);
    if (key === 'glasscase') assert.equal(m.doorLeaves(f).length, 2);
    else assert.deepEqual(m.doorLeaves(f), [], key);
  }
  for (const key of NEW22) {
    const f = m.createFurniture(key);
    const cells = m.computeCells(f);
    if (key === 'vanity') assert.deepEqual(m.doorLeaves(f), m.vanityLeaves(f), key);
    else assert.deepEqual(m.doorLeaves(f), m.leavesOf(cells, m.frontRule(f), m.wallY(f.type)), key);
    assert.deepEqual(m.doorLeaves(f, cells), m.doorLeaves(f), `${key}: the cells passed in`);
  }
  // The flagged pieces that have leaves, and those that have none (システムキッチン: no doors; its voids are closed).
  const withLeaves = NEW22.filter((k) => m.doorLeaves(m.createFurniture(k)).length);
  assert.deepEqual(withLeaves, ['cupboard', 'kitchenboard', 'wallcabinet', 'vanity', 'sanitarychest', 'shoebox', 'tallshoebox', 'tvboard']);
  assert.deepEqual(m.doorLeaves(m.createFurniture('systemkitchen')), []);
  assert.deepEqual(m.vanityLeaves(m.createFurniture('shoebox')), []);
});

test('nothing is stored: the flagged pieces carry no flag, validate, and a template keeps only the type', () => {
  const FLAGGED = ['cupboard', 'kitchenboard', 'systemkitchen', 'wallcabinet', 'sanitarychest', 'shoebox', 'tallshoebox', 'tvboard', 'glasscase'];
  for (const key of FLAGGED) {
    const f = m.createFurniture(key);
    for (const flag of ['tallDoors', 'look', 'mirrorDoors', 'closedVoids']) assert.equal(flag in f, false, `${key} ${flag}`);
    assert.deepEqual(m.validateFurniture(f), [], key);
    const t = m.templateFromFurniture({ id: `f-${key}`, ...f });
    for (const flag of ['tallDoors', 'look', 'mirrorDoors', 'closedVoids']) assert.equal(flag in t, false, `${key} template ${flag}`);
    const back = m.furnitureFromTemplate(t);
    assert.equal(back.type, key);
    assert.deepEqual(m.frontRule(back), m.frontRule(f), `${key}: the type carries the rule`);
    assert.equal(m.doorLeaves(back).length, m.doorLeaves(f).length, `${key}: the same leaves`);
  }
});
