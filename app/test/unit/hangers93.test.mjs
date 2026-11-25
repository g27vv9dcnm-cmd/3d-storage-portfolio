// Design 2026-11-18 (ハンガーラックの形: 88 → 93 presets) §1, §2: the five racks in the catalog, their cells, offers,
// searches and places, and the コーナーハンガーラック's L (cornerArm) — its numbers, its off cases, odd input — and that
// none of it reaches the 88 older presets.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../js/model.js';
import { OLD88, NEW5 } from './keys-lib.mjs';

const EPS = 1e-9;
const close = (a, b, msg, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} ≉ ${b}`);
const columns = (layout, n) => layout.rows.reduce((l, _, i) => m.setRowColumns(l, i, n), layout);

test('catalog: 93 presets, the 88 of Version 11 as they were, then the five racks at the end of 棚・ラック', () => {
  assert.equal(m.PRESET_KEYS.length, 93);
  assert.deepEqual(m.PRESET_KEYS.slice(0, 88), OLD88);
  assert.deepEqual(m.PRESET_KEYS.slice(88), NEW5);
  const shelf = m.PRESET_KEYS.filter((k) => m.PRESETS[k].category === 'shelf');
  assert.deepEqual(shelf.slice(-5), NEW5, 'the five come last in 棚・ラック, after the older ones');
  assert.equal(shelf.length, 16);
  assert.ok(Object.isFrozen(m.PRESETS.cornerhanger.defaults.rows[1].labels) && Object.isFrozen(m.PRESETS.coverhanger.keywords));
});

test('label, name, style, look, size, colour, note and flags', () => {
  const table = {
    ahanger: ['A型ハンガーラック', 'A型ハンガー', 'aframe', [100, 60, 155], '#c9a77f', '横から見るとA字・パイプ1本'],
    tensionhanger: ['突っ張りハンガーラック', '突っ張りハンガー', 'tension', [90, 40, 240], '#f2f1ec', '床と天井に突っ張る・上の棚とパイプ2本'],
    wallhanger: ['壁付けハンガー', '壁付けハンガー', 'wall', [80, 30, 20], '#3e4249', '壁に付けるハンガーパイプ'],
    cornerhanger: ['コーナーハンガーラック', 'コーナーハンガー', 'corner', [110, 110, 175], '#3e4249', '部屋の角に置くL字・パイプ2本'],
    coverhanger: ['カバー付きハンガーラック', 'カバー付きハンガー', 'cover', [90, 50, 156], '#c9c2b6', '布のカバーで包む・前を巻き上げて開ける'],
  };
  assert.deepEqual(Object.keys(table), NEW5);
  for (const [key, [label, name, look, size, color, note]] of Object.entries(table)) {
    const p = m.PRESETS[key];
    assert.equal(p.label, label, key);
    assert.equal(p.defaults.name, name, key);
    assert.equal(p.style, 'hanger', key);
    assert.equal(p.look, look, key);
    assert.deepEqual([p.defaults.width, p.defaults.depth, p.defaults.height], size, key);
    assert.equal(p.defaults.color, color, key);
    assert.equal(p.note, note, key);
    assert.equal(p.holdsOnTop, false, `${key}: nothing goes on its top`);
    assert.equal(p.wall === true, key === 'wallhanger', `${key} wall`);
    assert.equal(p.ceiling === true, key === 'tensionhanger', `${key} ceiling`);
  }
  assert.equal(m.PRESETS.wallhanger.defaults.y, 160);
  assert.equal(m.createFurniture('wallhanger').y, 160);
  assert.equal(m.isWallPiece(m.createFurniture('wallhanger')), true);
  // the gates are theirs alone: no older preset has these looks or `ceiling`
  for (const key of OLD88) {
    const p = m.PRESETS[key];
    assert.ok(!['aframe', 'tension', 'wall', 'corner', 'cover'].includes(p.look), key);
    assert.equal(p.ceiling, undefined, key);
  }
});

test('every one validates, normalises, offers what a hanger rack offers, and has its rows', () => {
  const rows = {
    ahanger: [['hang']], tensionhanger: [['shelf'], ['hang'], ['hang']], wallhanger: [['hang']],
    cornerhanger: [['hang', 'hang'], ['shelf', 'shelf']], coverhanger: [['hang'], ['shelf']],
  };
  const labels = {
    ahanger: ['ハンガー'], tensionhanger: ['上の棚', '上のパイプ', '下のパイプ'], wallhanger: ['ハンガー'],
    cornerhanger: ['横のパイプ', '奥のパイプ', '横の下の棚', '奥の下の棚'], coverhanger: ['カバーの中', '下の棚'],
  };
  for (const key of NEW5) {
    const f = m.createFurniture(key);
    assert.deepEqual(m.validateFurniture(f), [], key);
    assert.deepEqual(m.normalizeLayout(f.layout), f.layout, `${key} normalised`);
    assert.deepEqual(f.layout.rows.map((r) => r.cells.map((c) => c.kind)), rows[key], key);
    assert.deepEqual(m.computeCells(f).map((c) => c.label), labels[key], key);
    assert.deepEqual(m.kindsFor(f), ['hang', 'shelf', 'void'], key);
    assert.equal(m.styleOf(f), 'hanger');
    for (const c of m.storageCells(f)) {
      assert.ok(c.x1 - c.x0 >= 9 && c.y1 - c.y0 >= 9 && c.depth >= 9, `${key} ${c.label} is usable`);
      assert.ok(c.x0 >= -f.width / 2 - EPS && c.x1 <= f.width / 2 + EPS && c.z0 >= -f.depth / 2 - EPS && c.z1 <= f.depth / 2 + EPS
        && c.y0 >= -EPS && c.y1 <= f.height + EPS, `${key} ${c.label} inside the piece`);
    }
    // a template and back
    const t = m.templateFromFurniture({ ...f, id: 'x' });
    const back = m.furnitureFromTemplate(t);
    assert.equal(back.type, key);
    assert.deepEqual(m.validateFurniture(back), [], `${key} from its template`);
  }
});

test('cornerArm: the L of a コーナーハンガーラック (110 × 110: arms 45 cm thick)', () => {
  const f = m.createFurniture('cornerhanger');
  assert.deepEqual(m.cornerArm(f), { t: 45, x0: -55, x1: -10, z0: -55, z1: -10 });
  assert.equal(m.lookOf(f), 'corner');
  const [sideHang, backHang, sideShelf, backShelf] = m.computeCells(f);
  // frame side 2.5, back 0.3, divider 3
  for (const c of [sideHang, sideShelf]) {
    close(c.x0, -52.5, `${c.label} x0`);
    close(c.x1, -10, `${c.label} x1`);
    close(c.z0, -10, `${c.label} z0`);
    close(c.z1, 55, `${c.label} z1`);
    close(c.depth, 65, `${c.label} depth`);
  }
  for (const c of [backHang, backShelf]) {
    close(c.x0, -7, `${c.label} x0`);
    close(c.x1, 52.5, `${c.label} x1`);
    close(c.z0, -54.7, `${c.label} z0`);
    close(c.z1, -10, `${c.label} z1`);
    close(c.depth, 44.7, `${c.label} depth`);
  }
  // rows keep the plain rack's heights
  const plain = m.computeCells({ ...f, layout: columns(f.layout, 1) });
  close(sideHang.y0, plain[0].y0, 'row 0 bottom');
  close(sideHang.y1, plain[0].y1, 'row 0 top');
  close(backShelf.y0, plain[1].y0, 'row 1 bottom');
  // the cell panel's 内寸 is the arm's
  assert.deepEqual(m.cellInnerSize(f, backShelf), { w: backShelf.x1 - backShelf.x0, h: backShelf.y1 - backShelf.y0, d: backShelf.depth });
  // three columns: the side arm, then the back arm split by the widths
  const three = { ...f, width: 150, layout: columns(f.layout, 3) };
  const arm = m.cornerArm(three);
  assert.deepEqual(arm, { t: 45, x0: -75, x1: -30, z0: -55, z1: -10 });
  const row0 = m.computeCells(three).filter((c) => c.row === 0);
  close(row0[0].x1, -30, 'side arm');
  close(row0[1].x0, -27, 'back arm starts after a divider');
  close(row0[1].x1 - row0[1].x0, row0[2].x1 - row0[2].x0, 'the back arm split evenly');
  close(row0[2].x1, 72.5, 'to the right side');
  close(row0[2].x0 - row0[1].x1, 3, 'a divider between');
  // a small one: the arms are half of the smaller side
  assert.equal(m.cornerArm({ ...f, width: 60, depth: 80 }).t, 30);
});

test('cornerArm: off cases and odd input', () => {
  const f = m.createFurniture('cornerhanger');
  const one = { ...f, layout: columns(f.layout, 1) };
  assert.equal(m.cornerArm(one), null, 'a row of one cell');
  assert.equal(m.lookOf(one), null, 'drawn as a plain rack');
  const mixed = { ...f, layout: m.setRowColumns(f.layout, 1, 1) };
  assert.equal(m.cornerArm(mixed), null, 'any row of one cell');
  assert.equal(m.cornerArm({ ...f, width: 8, depth: 8 }), null, 'arms too thin for a cell');
  for (const odd of [null, undefined, 0, 'cornerhanger', {}, [], { type: 'cornerhanger' }, { type: 'cornerhanger', layout: { rows: 'x' } },
    { type: 'cornerhanger', width: 'a', depth: -1, layout: f.layout }]) {
    const out = m.cornerArm(odd);
    assert.ok(out === null || (Number.isFinite(out.t) && out.t > 0), JSON.stringify(odd));
  }
  // a part view, another style, the other racks
  assert.equal(m.cornerArm({ ...f, frame: { side: 1 }, partKey: 'main' }), null);
  for (const key of m.PRESET_KEYS) {
    if (key === 'cornerhanger') continue;
    const g = m.createFurniture(key);
    assert.equal(m.cornerArm(g), null, key);
    assert.equal(m.cornerArm({ ...g, layout: columns(g.layout, 2) }), null, `${key} with two columns`);
  }
  // whenever the rule holds, every cell is a box inside the piece, at least minCell, the cells apart
  for (const [W, D] of [[5, 5], [10, 10], [20, 30], [40, 25], [60, 60], [110, 110], [300, 80], [600, 600]]) {
    for (const n of [2, 3, 6]) {
      const g = { ...f, width: W, depth: D, layout: columns(f.layout, n) };
      if (!m.cornerArm(g)) continue;
      assert.deepEqual(m.validateFurniture(g), [], `${W}×${D}, ${n} columns`);
      const cells = m.computeCells(g);
      for (const c of cells) {
        assert.ok(c.x1 - c.x0 >= m.LIMITS.minCell - EPS && c.z1 - c.z0 >= m.LIMITS.minCell - EPS, `${W}×${D}: ${c.label}`);
        assert.ok(c.x0 >= -W / 2 - EPS && c.x1 <= W / 2 + EPS && c.z0 >= -D / 2 - EPS && c.z1 <= D / 2 + EPS, `${W}×${D}: ${c.label} inside`);
      }
      for (let i = 0; i < cells.length; i++) {
        for (let j = i + 1; j < cells.length; j++) {
          const a = cells[i], b = cells[j];
          const apart = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) <= EPS || Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) <= EPS
            || Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) <= EPS;
          assert.ok(apart, `${W}×${D}: ${a.label} and ${b.label} overlap`);
        }
      }
    }
  }
});

test('lookOf: the five looks as they are (the corner only while its L holds); the older presets as before', () => {
  assert.deepEqual(NEW5.map((k) => m.lookOf(m.createFurniture(k))), ['aframe', 'tension', 'wall', 'corner', 'cover']);
  assert.equal(m.lookOf(m.createFurniture('hangerrack')), null);
});

test('places: boxes stand on the racks\' shelves (both arms of the corner), never in a hanging space or on the wall hanger', () => {
  const R = 'r';
  const room = { id: R, ...m.defaultRoom({ width: 400, depth: 400 }) };
  for (const key of NEW5) {
    const s = { ...m.createFurniture(key), id: `s-${key}`, roomId: R, x: 0, z: 0 };
    for (const c of m.computeCells(s)) {
      const holds = m.holdsInCell(s, c);
      assert.equal(holds, c.kind === 'shelf' && key !== 'wallhanger', `${key} ${c.label}`);
      if (!holds) continue;
      const box = { ...m.createFurniture('filebox'), height: 20, id: 'b', roomId: R };
      const spot = m.findSpotInCell([s], s, c, box);
      assert.ok(spot, `${key} ${c.label}: a low ファイルボックス (20 cm) finds a spot`);
      const { lx, lz } = m.toLocal(s, spot.x, spot.z);
      assert.ok(lx >= c.x0 - EPS && lx <= c.x1 + EPS && lz >= c.z0 - EPS && lz <= c.z1 + EPS, `${key} ${c.label}: the spot is in the cell`);
      const placed = { ...box, ...spot, restsOn: s.id, restsIn: c.id };
      assert.equal(m.cellPlacementProblem(placed, s, c, [s]), null, `${key} ${c.label}`);
      assert.equal(m.cellOf(placed, [s, placed])?.id, c.id);
    }
    assert.equal(m.canHold(s, room), false, `${key}: nothing on its top`);
  }
});

test('カバー付き: a box on 下の棚 stands behind the shut cover\'s front panel (keepFront 2 cm); no other preset keeps it', () => {
  const s = { ...m.createFurniture('coverhanger'), id: 's', roomId: 'r', x: 0, z: 0 };
  const shelf = m.computeCells(s).find((c) => c.kind === 'shelf');
  assert.equal(m.PRESETS.coverhanger.keepFront, 2);
  close(m.cellSpace(s, shelf).z1, Math.max(shelf.z0, shelf.z1 - 2), 'the shelf cell keeps 2 cm in front');
  for (const type of ['openbox', 'filebox']) {
    const box = { ...m.createFurniture(type), height: 20, id: 'b', roomId: 'r' };
    const spot = m.findSpotInCell([s], s, shelf, box);
    assert.ok(spot, `${type} finds a spot`);
    const { lz } = m.toLocal(s, spot.x, spot.z);
    const front = lz + (Math.abs(Math.sin((spot.rotation ?? box.rotation ?? 0) * Math.PI / 180)) > 0.5 ? box.width : box.depth) / 2;
    // the front panel's inner face is at D/2 - 0.3 (scene buildCoverRack)
    assert.ok(front <= s.depth / 2 - 0.3 - 1, `${type}: its front ${front} stays behind the cover`);
  }
  for (const key of [...OLD88, ...NEW5.filter((k) => k !== 'coverhanger')]) assert.equal(m.PRESETS[key].keepFront, undefined, key);
  const plain = { ...m.createFurniture('hangerrack'), id: 'h', roomId: 'r', x: 0, z: 0 };
  for (const c of m.computeCells(plain).filter((c) => c.kind === 'shelf')) close(m.cellSpace(plain, c).z1, c.z1, 'ハンガーラック as before');
});

test('searchPresets: each rack by its label, its name and its words; the older presets keep their order', () => {
  for (const key of NEW5) {
    const p = m.PRESETS[key];
    assert.equal(m.searchPresets(p.label)[0], key, p.label);
    assert.ok(m.searchPresets(p.defaults.name).includes(key), `${key} by its name`);
  }
  const READINGS = { ahanger: ['えーがた'], tensionhanger: ['つっぱり'], wallhanger: ['かべつけ', 'かべ'], cornerhanger: ['すみ'], coverhanger: ['ふく'] };
  for (const [key, list] of Object.entries(READINGS)) {
    for (const q of list) for (let n = 1; n <= q.length; n++) assert.ok(m.searchPresets(q.slice(0, n)).includes(key), `${q.slice(0, n)} lists ${key}`);
  }
  assert.deepEqual(m.searchPresets('ハンガー').slice(0, 6), ['hangerrack', ...NEW5]);
  assert.deepEqual(m.searchPresets('ハンガーラック'), ['hangerrack', 'ahanger', 'tensionhanger', 'cornerhanger', 'coverhanger'], 'the 壁付けハンガー is no ラック');
  assert.deepEqual(m.searchPresets('突っ張り'), ['tensionhanger']);
  assert.deepEqual(m.searchPresets('コーナー'), ['cornerhanger', 'ldesk']);
  assert.deepEqual(m.searchPresets('A型'), ['ahanger']);
  assert.ok(m.searchPresets('L字').includes('cornerhanger') && m.searchPresets('L字').includes('ldesk'));
  assert.deepEqual(m.searchPresets('カバー'), ['coverhanger']);
  assert.ok(m.searchPresets('壁').includes('wallhanger'));
  // older words: the 88 older presets keep their order among themselves
  for (const q of ['ハンガー', '壁', '服', 'ラック', 'パイプ', 'L字', 'コート']) {
    const older = m.searchPresets(q).filter((k) => OLD88.includes(k));
    const before = [...older].sort((a, b) => m.searchPresets(q).indexOf(a) - m.searchPresets(q).indexOf(b));
    assert.deepEqual(older, before, q);
  }
});

test('the 88 older presets: their cells are exactly the plain grid (no L), whatever their columns', () => {
  for (const key of OLD88) {
    const f = m.createFurniture(key);
    assert.equal(m.cornerArm(f), null, key);
    for (const c of m.computeCells(f)) {
      const parts = m.furnitureParts(f);
      const p = parts.find((q) => q.key === c.part);
      close(c.z1, p.z1, `${key} ${c.label} front`);
    }
  }
});
