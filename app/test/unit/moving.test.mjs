// Design 2026-11-06 (家じゅうの収納 第2弾) model, the parts that move (M7–M9, §3.1, §3.3): the スライド棚 kind (tray),
// offered only where a preset has one (trays), its validation and storage; the compartments that hold no boxes
// (holdsInCells: false, a tray, the bins and baskets); and the wagon looks (wagonLook, lookOf) of the すき間ワゴン and
// the ランドリーワゴン.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../js/model.js';

const EPS = 1e-9;
const near = (actual, expected, msg, tol = 1e-6) => {
  assert.equal(actual.length, expected.length, msg);
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) <= tol + EPS, `${msg ?? ''} [${i}] ${v} ≉ ${expected[i]}`));
};

const OLD46 = m.PRESET_KEYS.slice(0, 46);
const TRAYS = ['kitchenboard', 'kitchencounter', 'binrack'];
const piece = (type, id = `f-${type}`, extra = {}) => ({ id, roomId: 'r1', ...m.createFurniture(type), x: 0, z: 0, rotation: 0, ...extra });
const withRows = (f, rows) => ({ ...f, layout: m.normalizeLayout({ ...f.layout, rows }) });
const kindRow = (row, kind) => ({ ...row, cells: row.cells.map((c) => ({ ...c, kind })) });

// ------------------------------------------------------------------------------------------- the kind (§3.1)

test('the スライド棚 kind: CELL_KINDS.tray, kept by computeCells, labelled スライド棚 on its own', () => {
  assert.deepEqual(m.CELL_KINDS.tray, { label: 'スライド棚' });
  assert.deepEqual(Object.keys(m.CELL_KINDS), ['drawer', 'shelf', 'door', 'slide', 'hang', 'lid', 'tray', 'flap', 'void']);
  const kb = m.createFurniture('kitchenboard');
  const tray = m.computeCells(kb).filter((c) => c.kind === 'tray');
  assert.deepEqual(tray.map((c) => c.label), ['スライド棚']);
  assert.equal(m.defaultCellLabel(0, 1, 0, 1, 'tray'), 'スライド棚');
  assert.equal(m.defaultCellLabel(0, 2, 0, 1, 'tray'), '1段目', 'in a stack of rows: the row label as for any kind');
  assert.ok(m.storageCells(kb).some((c) => c.kind === 'tray'), 'a tray is a storage cell (things are recorded there)');
});

test('kindsFor: スライド棚 right after 棚 where the preset has trays, never elsewhere', () => {
  assert.deepEqual(m.kindsFor(m.createFurniture('kitchencounter')), ['drawer', 'shelf', 'tray', 'door', 'void']);
  for (const key of ['kitchenboard', 'binrack']) {
    assert.deepEqual(m.kindsFor(m.createFurniture(key)), ['drawer', 'shelf', 'tray', 'door', 'slide', 'hang', 'void'], key);
  }
  // trays is only ever true, and only these three have it (and round 3's レンジ台, design 2026-11-12 Appendix A);
  // every other key (the 46 older ones among them) and every part offers no tray.
  const withTrays = [...TRAYS, 'flaprange'];
  for (const key of m.PRESET_KEYS) {
    assert.equal(m.PRESETS[key].trays, withTrays.includes(key) ? true : undefined, `${key} trays`);
    const f = m.createFurniture(key);
    if (!withTrays.includes(key)) assert.equal(m.kindsFor(f).includes('tray'), false, key);
    for (const p of m.furnitureParts(f)) {
      if (p.key !== 'main') assert.equal(m.kindsFor(f, p.key).includes('tray'), false, `${key} ${p.role}`);
    }
  }
  for (const key of OLD46) assert.equal(m.kindsFor(m.createFurniture(key)).includes('tray'), false, key);
  // A fresh list each time.
  const f = m.createFurniture('kitchenboard');
  const a = m.kindsFor(f);
  a.push('zzz');
  assert.notEqual(m.kindsFor(f), m.kindsFor(f));
  assert.deepEqual(m.kindsFor(f), ['drawer', 'shelf', 'tray', 'door', 'slide', 'hang', 'void']);
  assert.ok(!Object.isFrozen(m.kindsFor(f)));
  // The parts with their own offers never offer it: the 宮棚 and the mirror cabinet.
  const lb = m.createFurniture('liftbed');
  const miya = m.furnitureParts(lb).find((p) => p.role === 'miya').key;
  assert.deepEqual(m.kindsFor(lb, miya), ['shelf', 'void']);
  assert.deepEqual(m.kindsFor(m.partFurniture(lb, miya)), ['shelf', 'void']);
  const v = m.createFurniture('vanity');
  const cab = m.furnitureParts(v).find((p) => p.role === 'mirrorcab').key;
  assert.deepEqual(m.kindsFor(v, cab), ['door', 'shelf', 'void']);
  assert.deepEqual(m.kindsFor(m.partFurniture(v, cab)), ['door', 'shelf', 'void']);
  // A part view of a trays preset keeps the offer (its main part).
  assert.deepEqual(m.kindsFor(m.partFurniture(f, 'main')), m.kindsFor(f));
});

test('validation and storage: tray cells are valid and kept, as every kind is', () => {
  const bs = m.createFurniture('bookshelf');
  const cellId = bs.layout.rows[0].cells[0].id;
  const t = { ...bs, layout: m.setCellKind(bs.layout, cellId, 'tray') };
  assert.equal(m.findCell(t, cellId).kind, 'tray');
  assert.deepEqual(m.validateFurniture(t), [], 'any piece may store a tray (validation does not restrict kinds by style)');
  assert.deepEqual(m.setRowKind(bs.layout, 1, 'tray').rows[1].cells.map((c) => c.kind), ['tray']);
  assert.deepEqual(m.validateFurniture({ ...bs, layout: { rows: [{ h: 1, cells: [{ id: 'cz', kind: 'zzz', w: 1 }] }] } }), ['区画の種類が正しくありません']);
  // The 宮棚 keeps its one rule: a shelf (or nothing).
  const lb = m.createFurniture('liftbed');
  const blocks = lb.layout.blocks.map((b) => ({ ...b, rows: b.rows.map((r) => kindRow(r, 'tray')) }));
  assert.deepEqual(m.validateFurniture({ ...lb, layout: { ...lb.layout, blocks } }), ['区画の種類が正しくありません']);
  // Templates keep it, through the stored record too.
  for (const key of ['kitchenboard', 'kitchencounter']) {
    const f = { id: `f-${key}`, ...m.createFurniture(key) };
    const kinds = (x) => m.computeCells(x).map((c) => c.kind);
    const tpl = m.templateFromFurniture(f);
    assert.deepEqual(kinds(m.furnitureFromTemplate(tpl)), kinds(f), key);
    const stored = m.normalizeRecord('templates', { ...tpl, createdAt: 1, updatedAt: 1 });
    assert.deepEqual(stored.layout, tpl.layout, `${key} normalizeRecord`);
    assert.ok(kinds(m.furnitureFromTemplate(stored)).includes('tray'), key);
  }
  // The moving pieces store no look and no flag: they are the preset's.
  for (const key of ['kitchenboard', 'kitchencounter', 'gapwagon', 'laundrywagon', 'toyrack']) {
    const f = m.createFurniture(key);
    for (const flag of ['look', 'trays', 'holdsInCells', 'holdsOnTop', 'tallDoors']) assert.equal(flag in f, false, `${key} ${flag}`);
    assert.deepEqual(m.validateFurniture(f), [], key);
  }
});

// ------------------------------------------------------------------------------------------- boxes (§3.1)

test('boxes: no box in a tray, a bin, a basket or a すき間ワゴン; yes behind the カウンター doors and on the ③ shelves', () => {
  const kb = piece('kitchenboard');
  const kc = piece('kitchencounter');
  const toy = piece('toyrack');
  const lw = piece('laundrywagon');
  const gw = piece('gapwagon');
  const cells = (f) => m.computeCells(f);
  for (const f of [kb, kc]) for (const c of cells(f).filter((x) => x.kind === 'tray')) assert.equal(m.holdsInCell(f, c), false, `${f.type} ${c.label}`);
  for (const c of cells(toy)) assert.equal(m.holdsInCell(toy, c), c.kind === 'shelf', `おもちゃ収納 ${c.label}`);
  assert.deepEqual(m.holdingCells(toy).map((c) => c.label), ['3段目・左', '3段目・中', '3段目・右']);
  for (const c of cells(lw).filter((x) => x.kind !== 'void')) assert.equal(m.holdsInCell(lw, c), false, `ランドリーワゴン ${c.label}`);
  for (const c of cells(gw)) {
    assert.equal(c.kind, 'shelf');
    assert.equal(m.holdsInCell(gw, c), false, `すき間ワゴン ${c.label}`);
  }
  const doors = cells(kc).filter((c) => c.kind === 'door');
  assert.deepEqual(doors.map((c) => c.label), ['2段目・左', '2段目・右']);
  for (const c of doors) assert.equal(m.holdsInCell(kc, c), true, c.label);
  // The キッチンボード holds boxes behind its doors and on the レンジ台, not in the drawer or on the スライド棚.
  assert.deepEqual(m.holdingCells(kb).map((c) => c.label), ['1段目・左', '1段目・右', 'レンジ台', '4段目・左', '4段目・右']);
  const box = piece('openbox', 'f-box');
  const tray = cells(kc).find((c) => c.kind === 'tray');
  assert.equal(m.cellPlacementProblem(box, kc, tray, [kc, box]), '「キッチンカウンター」の「スライド棚」には置けません。');
});

test('boxes: a box standing on a shelf that becomes a スライド棚 no longer rests there', () => {
  const kb = piece('kitchenboard');
  const cell = m.computeCells(kb).find((c) => c.label === 'レンジ台');
  const box = piece('openbox', 'f-box');
  const spot = m.findSpotInCell([kb], kb, cell, box);
  assert.deepEqual(spot, { x: 0, z: 9.3 });
  const inShelf = { ...box, ...spot, restsOn: kb.id, restsIn: cell.id };
  assert.equal(m.supportOf(inShelf, [kb, inShelf])?.id, kb.id);
  assert.equal(m.cellOf(inShelf, [kb, inShelf])?.label, 'レンジ台');
  assert.deepEqual(m.childrenOf(kb, [kb, inShelf]).map((c) => c.id), [box.id]);
  const turned = { ...kb, layout: m.setCellKind(kb.layout, cell.id, 'tray') };
  assert.equal(m.findCell(turned, cell.id).kind, 'tray');
  assert.equal(m.supportOf(inShelf, [turned, inShelf]), null);
  assert.equal(m.cellOf(inShelf, [turned, inShelf]), null);
  assert.deepEqual(m.childrenOf(turned, [turned, inShelf]), []);
  // The shipped flow (main.js childrenFollow) asks this and sends the box to the floor.
  assert.equal(m.cellPlacementProblem(inShelf, turned, m.findCell(turned, cell.id), [turned, inShelf]), '「キッチンボード」の「レンジ台」には置けません。');
});

// ---------------------------------------------------------------------------------------- wagon looks (§3.3)

test('wagonLook: the すき間ワゴン\'s side handle and the ランドリーワゴン\'s frame and rings', () => {
  const gw = m.wagonLook(m.createFurniture('gapwagon'));
  assert.equal(gw.look, 'side');
  near([gw.handle.y0, gw.handle.y1], [39.976, 59.976], 'the handle', 0.001);
  assert.deepEqual(Object.keys(gw), ['look', 'handle']);
  const lw = m.wagonLook(m.createFurniture('laundrywagon'));
  assert.deepEqual(Object.keys(lw), ['look', 'frameTop', 'rings']);
  assert.equal(lw.look, 'laundry');
  near([lw.frameTop], [69.65], 'the frame top');
  near(lw.rings, [8, 67], 'the rings');
});

test('wagonLook and lookOf: a すき間ワゴン with a drawer row, a ランドリーワゴン with a door row are plain wagons', () => {
  const g = m.createFurniture('gapwagon');
  const gd = withRows(g, g.layout.rows.map((r, i) => (i === 4 ? kindRow(r, 'drawer') : r)));
  assert.equal(m.wagonLook(gd), null);
  assert.equal(m.lookOf(gd), null);
  const l = m.createFurniture('laundrywagon');
  const ld = withRows(l, l.layout.rows.map((r, i) => (i === 2 ? kindRow(r, 'door') : r)));
  assert.equal(m.wagonLook(ld), null);
  assert.equal(m.lookOf(ld), null);
  // A ランドリーワゴン with shelves in place of baskets keeps its frame (rings at the shelves); one whose top row is not
  // a basket ends its frame at H.
  const ls = withRows(l, l.layout.rows.map((r, i) => (i === 0 ? kindRow(r, 'shelf') : r)));
  assert.equal(m.lookOf(ls), 'laundry');
  near([m.wagonLook(ls).frameTop], [93.5], 'no basket on top');
  // Nothing but 「なし」: no look at all.
  const lv = withRows(l, l.layout.rows.map((r) => kindRow(r, 'void')));
  assert.equal(m.wagonLook(lv), null);
});

test('wagonLook and lookOf: a すき間ワゴン with a 仕切り in a row is a plain wagon (one shelf per row)', () => {
  const g = m.createFurniture('gapwagon');
  // the editor's 区画 stepper (model.setRowColumns): two shelves side by side in the top row; the right one would be
  // shut in by the closed side, the front panel and the back board
  for (const width of [18, 24, 30, 40]) {
    const split = { ...g, width, layout: m.setRowColumns(m.normalizeLayout(g.layout), 0, 2) };
    assert.deepEqual(m.validateFurniture(split), [], `W ${width}: a valid piece`);
    assert.deepEqual(m.computeCells(split).filter((c) => c.row === 0).map((c) => [c.kind, c.colCount]), [['shelf', 2], ['shelf', 2]]);
    assert.equal(m.wagonLook(split), null, `W ${width}`);
    assert.equal(m.lookOf(split), null, `W ${width}`);
  }
  // a shelf beside a 「なし」 is in a divided row too
  const half = withRows(g, g.layout.rows.map((r, i) => (i === 0 ? { ...r, cells: [r.cells[0], { kind: 'void', w: 1 }] } : r)));
  assert.deepEqual(m.validateFurniture(half), []);
  assert.equal(m.lookOf(half), null);
  // one shelf in the row again: the look, and the handle where it was
  const split = { ...g, layout: m.setRowColumns(m.normalizeLayout(g.layout), 2, 3) };
  const back = { ...g, layout: m.setRowColumns(split.layout, 2, 1) };
  assert.equal(m.lookOf(split), null);
  assert.equal(m.lookOf(back), 'side');
  assert.deepEqual(m.wagonLook(back), m.wagonLook(g));
});

test('wagonLook: a low すき間ワゴン keeps its handle on its front, above the floor; from 16 cm high it is where it was', () => {
  const g = m.createFurniture('gapwagon');
  const one = withRows(g, [g.layout.rows[0]]);
  // under 16 cm the 8 cm handle and its 4 cm margins do not fit: it is centred, and under 12 cm it is H − 4 long
  // (2 cm from the floor and from the top)
  const want = { 6: [2, 4], 7: [2, 5], 8: [2, 6], 10: [2, 8], 11: [2, 9], 12: [2, 10], 13: [2.5, 10.5], 14: [3, 11], 15: [3.5, 11.5] };
  for (const [H, span] of Object.entries(want)) {
    const f = { ...one, height: Number(H) };
    assert.deepEqual(m.validateFurniture(f), [], `H ${H}: a valid piece`);
    const wl = m.wagonLook(f);
    near([wl.handle.y0, wl.handle.y1], span, `H ${H}`);
  }
  for (const rows of [1, 2]) {
    for (let H = 6; H <= 40; H += 0.25) {
      const f = { ...withRows(g, g.layout.rows.slice(0, rows)), height: H };
      if (m.validateFurniture(f).length) continue;   // two rows need 12 cm
      const { y0, y1 } = m.wagonLook(f).handle;
      assert.ok(y0 >= 2 - EPS && y1 <= H - 2 + EPS && y1 - y0 >= 2 - EPS, `${rows} rows, H ${H}: ${y0}…${y1}`);
    }
  }
  // the shipped rule (design §3.3 as first written), which holds from 16 cm: the same numbers, for 1, 2 and 5 rows
  const shipped = (f) => {
    const H = f.height;
    const low = m.computeCells(f).filter((c) => c.kind !== 'void').reduce((a, c) => (c.y0 < a.y0 ? c : a));
    const len = Math.min(20, Math.max(8, H * 0.12));
    const y = Math.min(H - len / 2 - 4, Math.max(len / 2 + 4, low.y1 + 4.5));
    return { y0: y - len / 2, y1: y + len / 2 };
  };
  let n = 0;
  for (const rows of [1, 2, 5]) {
    for (let H = 16; H <= 240; H += 0.5) {
      const f = { ...withRows(g, g.layout.rows.slice(0, rows)), height: H };
      if (m.validateFurniture(f).length) continue;
      assert.deepEqual(m.wagonLook(f).handle, shipped(f), `${rows} rows, H ${H}`);
      n += 1;
    }
  }
  assert.ok(n > 1000, `${n} pieces compared`);
  assert.deepEqual(m.wagonLook(g).handle, shipped(g), 'the default (39.98…59.98)');
});

test('lookOf is the preset\'s look for every other piece; wagonLook is null but on the two wagons', () => {
  for (const key of m.PRESET_KEYS) {
    const f = m.createFurniture(key);
    assert.equal(m.lookOf(f), m.PRESETS[key].look ?? null, key);
    const wl = m.wagonLook(f);
    if (key === 'gapwagon' || key === 'laundrywagon') assert.ok(wl, key);
    else assert.equal(wl, null, key);
  }
  assert.equal(m.lookOf({ type: 'zzz' }), null);
  assert.equal(m.lookOf(m.createFurniture('custom')), null);
  // The round-1 wagons and the キッチンカウンター (a wagon without a look) are plain.
  for (const key of ['deskwagon', 'shelfwagon', 'kitchencounter']) {
    assert.equal(m.styleOf(m.createFurniture(key)), 'wagon', key);
    assert.equal(m.wagonLook(m.createFurniture(key)), null, key);
  }
  // The bins look is read from the preset (no rule of the cells).
  const toy = m.createFurniture('toyrack');
  assert.equal(m.lookOf(withRows(toy, toy.layout.rows.map((r) => kindRow(r, 'shelf')))), 'bins');
});
