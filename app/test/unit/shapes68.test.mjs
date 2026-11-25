// Design 2026-11-06 (家じゅうの収納 第2弾) model, the shapes (M5, M6, M10–M12, §3.4–§3.6): the 洗面化粧台 as two parts
// (the base and its mirror cabinet), 部品 for the cabinet, its own サイズ, the counters of the システムキッチン and the
// 洗面化粧台, the vanity's leaves, the センターテーブル's table layout and the two racks' tops; and the 46 older presets,
// which get none of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../js/model.js';

const EPS = 1e-9;
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} ≉ ${b}`);
// The design's tables give cm to 0.01.
const near = (actual, expected, msg, tol = 0.01) => {
  assert.equal(actual.length, expected.length, msg);
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) <= tol + EPS, `${msg ?? ''} [${i}] ${v} ≉ ${expected[i]}`));
};
const boxOf = (p) => [p.x0, p.x1, p.y0, p.y1, p.z0, p.z1];
const frameOf = (fm) => [fm.left, fm.right, fm.top, fm.bottom, fm.back, fm.divider, fm.side];
const stripIds = (layout) => JSON.parse(JSON.stringify(layout, (k, v) => (k === 'id' ? undefined : v)));
const ROOM = { id: 'r1', width: 400, depth: 400, height: 240 };
const piece = (type, id = `f-${type}`, extra = {}) => ({ id, roomId: 'r1', ...m.createFurniture(type), x: 0, z: 0, rotation: 0, ...extra });

// The 洗面化粧台's cabinet block, its cells and its base's cells; 部品 for it; the vanity with its cabinet taken off.
const cabOf = (f) => f.layout.blocks?.find((b) => b.role === 'mirrorcab');
const cabCells = (f) => m.computeCells(f).filter((c) => c.partRole === 'mirrorcab');
const baseCells = (f) => m.computeCells(f).filter((c) => c.part === 'main');
const apply = (f, change) => m.applyVanityPart(f, { part: 'mirrorcab', ...change });
const withoutCab = (v) => ({ ...v, ...apply(v, { on: false }).patch });
// The front views' knob position (§3.8).
const kyOf = (l) => Math.round(((l.y1 - l.knob) / (l.y1 - l.y0)) * 1e4) / 1e4;

const OLD46 = [
  'flatdesk', 'desk', 'desk2', 'studydesk', 'ldesk', 'rackdesk', 'wagondesk', 'deskwagon', 'dresser',
  'bed', 'chestbed', 'slatbed', 'loftbed', 'liftbed', 'miyabed', 'pipebed', 'bunkbed',
  'bookshelf', 'colorbox', 'cubeshelf', 'steelrack', 'hangerrack', 'doorshelf', 'slimshelf', 'glasscase', 'shelfwagon', 'wallshelf',
  'chest', 'wardrobe', 'cabinet', 'wallunit', 'closet', 'lowchest', 'highchest', 'tallchest', 'nightstand', 'storagebench',
  'lidbox', 'basket', 'drawercase', 'clothcase', 'longcase', 'lettercase', 'openbox', 'filebox',
  'custom',
];
const NEW22 = [
  'cupboard', 'kitchenboard', 'systemkitchen', 'wallcabinet', 'kitchencounter', 'gapwagon', 'binrack', 'pantry',
  'vanity', 'laundryrack', 'sanitarychest', 'laundrywagon', 'toiletrack',
  'shoebox', 'tallshoebox', 'shoerack', 'umbrellastand',
  'tvboard', 'centertable', 'undercounter', 'randoseru', 'toyrack',
];

// kindsFor for every part of the 46, captured from the shipped model (more-furniture 3801073): the main part and each
// block by its role (and side). Their part views offer the same.
const ALL = 'drawer shelf door slide hang void';
const KINDS46 = {
  flatdesk: { main: ALL },
  desk: { main: ALL, 'pedestal:right': ALL },
  desk2: { main: ALL, 'pedestal:left': ALL, 'pedestal:right': ALL },
  studydesk: { main: ALL, 'wagon:right': ALL, hutch: ALL },
  ldesk: { main: ALL, 'pedestal:left': ALL, 'wing:right': ALL },
  rackdesk: { main: ALL, 'rack:right': ALL },
  wagondesk: { main: ALL, 'wagon:right': ALL },
  deskwagon: { main: 'drawer shelf door void' },
  dresser: { main: 'lid drawer shelf door void' },
  bed: { main: ALL },
  chestbed: { main: ALL },
  slatbed: { main: ALL },
  loftbed: { main: ALL },
  liftbed: { main: 'lid void', miya: 'shelf void' },
  miyabed: { main: 'shelf void', miya: 'shelf void' },
  pipebed: { main: 'shelf void' },
  bunkbed: { main: 'shelf void' },
  bookshelf: { main: ALL },
  colorbox: { main: ALL },
  cubeshelf: { main: ALL },
  steelrack: { main: ALL },
  hangerrack: { main: 'hang shelf void' },
  doorshelf: { main: ALL },
  slimshelf: { main: ALL },
  glasscase: { main: ALL },
  shelfwagon: { main: 'drawer shelf door void' },
  wallshelf: { main: ALL },
  chest: { main: ALL },
  wardrobe: { main: ALL },
  cabinet: { main: ALL },
  wallunit: { main: ALL },
  closet: { main: ALL },
  lowchest: { main: ALL },
  highchest: { main: ALL },
  tallchest: { main: ALL },
  nightstand: { main: ALL },
  storagebench: { main: 'lid shelf' },
  lidbox: { main: 'lid shelf' },
  basket: { main: 'lid shelf' },
  drawercase: { main: 'drawer shelf' },
  clothcase: { main: 'drawer shelf' },
  longcase: { main: 'drawer shelf' },
  lettercase: { main: 'drawer shelf' },
  openbox: { main: 'shelf' },
  filebox: { main: 'shelf' },
  custom: { main: ALL },
};
// The pieces of the 46 built from parts (hasParts, shipped): the parts desks and the parts beds.
const PARTS46 = ['flatdesk', 'desk', 'desk2', 'studydesk', 'ldesk', 'rackdesk', 'wagondesk', 'liftbed', 'miyabed'];
const partName = (p) => (p.role === 'main' ? 'main' : p.side ? `${p.role}:${p.side}` : p.role);

// Every [lo, hi] of a counter (the slab, the sink, the cooktop, the grill window, the faucet's height) runs forwards,
// every radius is positive, and the sink and the cooktop lie on the slab.
function checkRanges(L, msg) {
  const walk = (o, at) => {
    for (const [a, b] of [['x0', 'x1'], ['y0', 'y1'], ['z0', 'z1']]) {
      if (a in o || b in o) assert.ok(o[b] >= o[a] - EPS, `${msg} ${at} ${a}…${b}: ${o[a]}…${o[b]}`);
    }
    if ('r' in o) assert.ok(o.r > 0, `${msg} ${at} r ${o.r}`);
    for (const [k, v] of Object.entries(o)) if (v && typeof v === 'object') walk(v, `${at}.${k}`);
  };
  walk(L, 'counter');
  for (const k of ['sink', 'cooktop']) {
    const s = L[k];
    if (!s) continue;
    assert.ok(s.x0 >= L.x0 - EPS && s.x1 <= L.x1 + EPS && s.z0 >= L.z0 - EPS && s.z1 <= L.z1 + EPS, `${msg} the ${k} on the slab`);
  }
}

// ------------------------------------------------------------------------------------- the 46 older presets

test('older presets: no counter, no table layout, no vanity leaves, the same parts and kinds', () => {
  assert.deepEqual(m.PRESET_KEYS.slice(0, 46), OLD46);
  assert.deepEqual(Object.keys(KINDS46), OLD46);
  for (const key of OLD46) {
    const f = m.deepFreeze(piece(key));
    assert.equal(m.counterLayout(f), null, `${key} counterLayout`);
    assert.equal(m.tableLayout(f), null, `${key} tableLayout`);
    assert.equal(m.vanitySummary(f), null, `${key} vanitySummary`);
    assert.deepEqual(m.vanityLeaves(f), [], `${key} vanityLeaves`);
    assert.equal(m.isPartsVanity(f), false, `${key} isPartsVanity`);
    assert.equal(m.hasParts(f), PARTS46.includes(key), `${key} hasParts`);
    assert.equal(m.kindsFor(f).join(' '), KINDS46[key].main, `${key} kindsFor(f)`);
    const kinds = {};
    for (const p of m.furnitureParts(f)) {
      kinds[partName(p)] = m.kindsFor(f, p.key).join(' ');
      const view = m.partFurniture(f, p.key);
      assert.equal(m.kindsFor(view).join(' '), kinds[partName(p)], `${key} ${partName(p)} view`);
      assert.equal(m.hasParts(view), false, `${key} ${partName(p)} view hasParts`);
      assert.equal(m.counterLayout(view), null, `${key} ${partName(p)} view counterLayout`);
      assert.equal(m.tableLayout(view), null, `${key} ${partName(p)} view tableLayout`);
      assert.equal(m.vanitySummary(view), null, `${key} ${partName(p)} view vanitySummary`);
      assert.deepEqual(m.vanityLeaves(view), [], `${key} ${partName(p)} view vanityLeaves`);
    }
    assert.deepEqual(kinds, KINDS46[key], `${key} kindsFor(f, key)`);
  }
  // Of the 22, the システムキッチン and the 洗面化粧台 have a counter, the センターテーブル a table layout, and the
  // 洗面化粧台 alone a summary, leaves of its own and parts. (Design 2026-11-12's 20 follow the 68: presets88.)
  assert.equal(m.PRESET_KEYS.length, 93);   // + ハンガーラックの形 (design 2026-11-18)
  assert.deepEqual(m.PRESET_KEYS.slice(46, 68), NEW22);
  for (const key of NEW22) {
    const f = piece(key);
    assert.equal(m.counterLayout(f) !== null, key === 'systemkitchen' || key === 'vanity', `${key} counterLayout`);
    assert.equal(m.tableLayout(f) !== null, key === 'centertable', `${key} tableLayout`);
    assert.equal(m.vanitySummary(f) !== null, key === 'vanity', `${key} vanitySummary`);
    assert.equal(m.vanityLeaves(f).length > 0, key === 'vanity', `${key} vanityLeaves`);
    assert.equal(m.hasParts(f), key === 'vanity', `${key} hasParts`);
  }
});

// ------------------------------------------------------------------------- the 洗面化粧台 (M6, §3.4)

test('vanity: two parts, the base (洗面台の下) and the mirror cabinet (鏡の裏) on its counter', () => {
  const v = m.deepFreeze(piece('vanity'));
  const cab = cabOf(v);
  assert.equal(m.isPartsVanity(v), true);
  assert.equal(m.hasParts(v), true);
  const parts = m.furnitureParts(v);
  assert.deepEqual(parts.map((p) => [p.key, p.role, p.name]), [['main', 'main', '洗面台の下'], [cab.id, 'mirrorcab', '鏡の裏']]);
  near(boxOf(parts[0]), [-37.5, 37.5, 0, 85, -25, 25], 'the base');
  near(boxOf(parts[1]), [-37.5, 37.5, 85, 178, -25, -8], 'the cabinet');
  near(frameOf(parts[0].m), [1.8, 1.8, 12, 8, 0.6, 1.8, 1.8], 'the base frame');
  near(frameOf(parts[1].m), [1.5, 1.5, 8, 10, 1, 1.5, 1.5], 'the cabinet frame');
  const cells = m.computeCells(v);
  assert.deepEqual(cells.map((c) => [c.label, c.kind, c.part, c.partRole]), [
    ['洗面台の下・左', 'door', 'main', 'main'], ['洗面台の下・右', 'door', 'main', 'main'],
    ['鏡の裏・左', 'door', cab.id, 'mirrorcab'], ['鏡の裏・中', 'door', cab.id, 'mirrorcab'], ['鏡の裏・右', 'door', cab.id, 'mirrorcab'],
  ]);
  const want = [
    [-35.7, -0.9, 8, 73, -24.4, 25, 49.4], [0.9, 35.7, 8, 73, -24.4, 25, 49.4],
    [-36, -13, 95, 170, -24, -8, 16], [-11.5, 11.5, 95, 170, -24, -8, 16], [13, 36, 95, 170, -24, -8, 16],
  ];
  cells.forEach((c, i) => near([c.x0, c.x1, c.y0, c.y1, c.z0, c.z1, c.depth], want[i], c.label));
  // The cabinet's cell labels are the defaults (not stored); the base's are stored.
  assert.deepEqual(cab.rows[0].cells.map((c) => c.label), [undefined, undefined, undefined]);
  assert.deepEqual(v.layout.rows[0].cells.map((c) => c.label), ['洗面台の下・左', '洗面台の下・右']);
});

test('vanity: a small cabinet fits its frame by the half rule', () => {
  const v = m.deepFreeze(piece('vanity'));
  const r = apply(v, { d: 10, h: 30 });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.removed, []);
  assert.equal(r.note, 'ミラーキャビネットの大きさを変えたので、高さを115cmにしました');
  assert.equal(r.patch.height, 115);
  const s = { ...v, ...r.patch };
  assert.deepEqual(m.validateFurniture(s), []);
  assert.deepEqual(m.vanitySummary(s), { mirrorcab: { d: 10, h: 30 } });
  const cp = m.furnitureParts(s)[1];
  near(boxOf(cp), [-37.5, 37.5, 85, 115, -25, -15], 'the cabinet');
  near([cp.m.left, cp.m.right, cp.m.side, cp.m.top, cp.m.bottom, cp.m.back], [1.25, 1.25, 1.25, 6.67, 8.33, 0.83], 'its frame');
  const cells = cabCells(s);
  assert.equal(cells.length, 3);
  for (const c of cells) {
    near([c.y0, c.y1, c.y1 - c.y0, c.depth], [93.33, 108.33, 15, 9.17], c.label);
    near([c.z0, c.z1], [-24.17, -15], c.label);
  }
  near(baseCells(s).map((c) => c.y1), [73, 73], 'the base keeps its height');
});

test('a part view keeps its frame and cells', () => {
  const v = m.deepFreeze(piece('vanity'));
  const parts = m.furnitureParts(v);
  const key = cabOf(v).id;
  const view = m.partFurniture(v, key);
  assert.deepEqual([view.width, view.depth, view.height], [75, 17, 93]);
  assert.deepEqual([view.type, view.partKey, view.partRole, view.partName], ['vanity', key, 'mirrorcab', '鏡の裏']);
  assert.deepEqual(view.frame, parts[1].m);
  assert.deepEqual(m.frameMetrics(view), parts[1].m, 'the cabinet view refits to itself');
  assert.deepEqual(m.validateFurniture(view), []);
  assert.equal(m.isPartsVanity(view), false);
  assert.equal(m.hasParts(view), false);
  const cells = m.computeCells(view);
  assert.deepEqual(cells.map((c) => c.label), ['鏡の裏・左', '鏡の裏・中', '鏡の裏・右']);
  for (const c of cells) near([c.y0, c.y1, c.depth], [10, 85, 16], c.label);
  assert.deepEqual(cells.map((c) => c.id), cabCells(v).map((c) => c.id));
  // The base view: 75 × 50 × 85 with the base's frame, its doors at 8–73.
  const base = m.partFurniture(v, 'main');
  assert.deepEqual([base.width, base.depth, base.height, base.partRole, base.partName], [75, 50, 85, 'main', '洗面台の下']);
  assert.deepEqual(m.frameMetrics(base), parts[0].m);
  assert.deepEqual(m.validateFurniture(base), []);
  for (const c of m.computeCells(base)) near([c.y0, c.y1], [8, 73], c.label);
});

test('without its cabinet: one plain part with the preset frame', () => {
  const v = m.deepFreeze(piece('vanity'));
  const vo = m.deepFreeze(withoutCab(v));
  assert.equal(vo.height, 85);
  assert.equal('blocks' in vo.layout, false);
  assert.equal(m.isPartsVanity(vo), false);
  assert.equal(m.hasParts(vo), false);
  const parts = m.furnitureParts(vo);
  assert.deepEqual(parts.map((p) => [p.key, p.role, p.name]), [['main', 'main', '']]);
  near(boxOf(parts[0]), [-37.5, 37.5, 0, 85, -25, 25]);
  near(frameOf(parts[0].m), [1.8, 1.8, 12, 8, 0.6, 1.8, 1.8], 'the preset frame');
  assert.deepEqual(m.frameMetrics(vo), m.PRESETS.vanity.frame);
  const cells = m.computeCells(vo);
  assert.deepEqual(cells.map((c) => c.label), ['洗面台の下・左', '洗面台の下・右'], 'the stored labels stay');
  for (const c of cells) near([c.y0, c.y1], [8, 73], c.label);
  assert.deepEqual(m.validateFurniture(vo), []);
  assert.deepEqual(m.vanitySummary(vo), { mirrorcab: null });
});

test('kindsFor: the base, the cabinet and the table; the 宮棚 and the スライド棚 as before', () => {
  const v = m.deepFreeze(piece('vanity'));
  const key = cabOf(v).id;
  const BASE = ['door', 'drawer', 'shelf', 'void'];
  const CAB = ['door', 'shelf', 'void'];
  assert.deepEqual(m.kindsFor(v), BASE);
  assert.deepEqual(m.kindsFor(v, 'main'), BASE);
  assert.deepEqual(m.kindsFor(v, key), CAB);
  assert.deepEqual(m.kindsFor(m.partFurniture(v, 'main')), BASE);
  assert.deepEqual(m.kindsFor(m.partFurniture(v, key)), CAB);
  assert.deepEqual(m.kindsFor(withoutCab(v)), BASE);
  const ct = piece('centertable');
  assert.deepEqual(m.kindsFor(ct), ['drawer', 'shelf', 'void']);
  assert.deepEqual(m.kindsFor(m.partFurniture(ct, 'main')), ['drawer', 'shelf', 'void']);
  // The 宮棚 keeps its own offer, through its key and its view.
  for (const type of ['miyabed', 'liftbed']) {
    const bed = piece(type);
    const miya = bed.layout.blocks.find((b) => b.role === 'miya').id;
    assert.deepEqual(m.kindsFor(bed, miya), ['shelf', 'void'], type);
    assert.deepEqual(m.kindsFor(m.partFurniture(bed, miya)), ['shelf', 'void'], `${type} view`);
  }
  // The スライド棚 still goes in right after 棚 where the preset has `trays`.
  for (const type of ['kitchenboard', 'kitchencounter', 'binrack']) {
    const kinds = m.kindsFor(piece(type));
    assert.equal(kinds[kinds.indexOf('shelf') + 1], 'tray', type);
  }
  assert.equal(m.kindsFor(v).includes('tray'), false);
});

test('checkLayout: a mirror cabinet goes on a 洗面化粧台 only, once, with valid cells', () => {
  const v = m.createFurniture('vanity');
  const cab = cabOf(v);
  const baseId = v.layout.rows[0].cells[0].id;
  const withBlocks = (f, blocks) => ({ ...f, layout: { ...f.layout, blocks } });
  const blk = (over = {}) => ({ id: 'bx1', role: 'mirrorcab', d: 17, h: 93, rows: [{ h: 1, cells: [{ id: 'zz1', kind: 'door', w: 1 }] }], ...over });
  const cabRow = (cell) => ({ ...cab, rows: [{ h: 1, cells: [cell] }] });
  const only = (f, msg, what) => assert.deepEqual(m.validateFurniture(f), [msg], what);
  const desk = m.createFurniture('desk');
  const bed = m.createFurniture('liftbed');
  only(withBlocks(m.createFurniture('chest'), [blk()]), 'この家具にはミラーキャビネットを付けられません', 'a チェスト');
  only(withBlocks(desk, [...desk.layout.blocks, blk()]), 'この家具にはミラーキャビネットを付けられません', 'a parts desk');
  only(withBlocks(bed, [...bed.layout.blocks, blk()]), '部品の種類が正しくありません', 'a parts bed');
  only(withBlocks(v, [cab, { id: 'bp1', role: 'pedestal', side: 'left', rows: [{ h: 1, cells: [{ id: 'pp1', kind: 'drawer', w: 1 }] }] }]),
    '部品の種類が正しくありません', 'a vanity with a pedestal');
  only(withBlocks(v, [cab, { id: 'bm1', role: 'miya', rows: [{ h: 1, cells: [{ id: 'mm1', kind: 'shelf', w: 1 }] }] }]),
    '部品の種類が正しくありません', 'a vanity with a 宮棚');
  only(withBlocks(v, [cab, blk()]), '同じ部品が2つあります', 'two cabinets');
  only(withBlocks(v, [{ ...cab, d: -1 }]), '部品の大きさの値が正しくありません', 'd: -1');
  only(withBlocks(v, [cabRow({ id: 'q1', kind: 'zzz', w: 1 })]), '区画の種類が正しくありません', 'a cabinet cell of kind zzz');
  only(withBlocks(v, [cabRow({ id: baseId, kind: 'door', w: 1 })]), '区画のIDが正しくありません', 'a base cell id on the cabinet');
  // Validation does not restrict the cabinet's kinds (the editor offers its list).
  assert.deepEqual(m.validateFurniture(withBlocks(v, [cabRow({ id: 'q1', kind: 'tray', w: 1 })])), []);
  for (const key of m.PRESET_KEYS) assert.deepEqual(m.validateFurniture(m.createFurniture(key)), [], key);
  // Off and on again, the vanity stays valid.
  const vo = withoutCab(v);
  assert.deepEqual(m.validateFurniture(vo), []);
  assert.deepEqual(m.validateFurniture({ ...vo, ...apply(vo, { on: true }).patch }), []);
  // A stray cabinet block changes nothing in an older piece's parts or cells.
  for (const type of ['desk', 'studydesk', 'liftbed', 'miyabed', 'bed', 'chest']) {
    const f = m.createFurniture(type);
    const g = withBlocks(f, [...(f.layout.blocks ?? []), blk()]);
    assert.deepEqual(m.furnitureParts(g), m.furnitureParts(f), type);
    assert.deepEqual(m.computeCells(g), m.computeCells(f), type);
    assert.equal(m.isPartsBed(g), m.isPartsBed(f), type);
    assert.equal(m.isPartsVanity(g), false, type);
  }
});

test('applyVanityPart and vanitySummary: the results of §3.4, verbatim', () => {
  const v = m.deepFreeze(piece('vanity'));
  const key = cabOf(v).id;
  const cabIds = cabCells(v).map((c) => c.id);
  // Off: H 85, the cabinet's 3 cells removed, the base as it was.
  const off = apply(v, { on: false });
  assert.deepEqual(off.errors, []);
  assert.equal(off.patch.height, 85);
  assert.deepEqual(off.removed, cabIds);
  assert.equal(off.note, 'ミラーキャビネットを外したので、高さを85cmにしました');
  assert.equal('blocks' in off.patch.layout, false);
  assert.deepEqual(off.patch.layout.rows, v.layout.rows);
  const vo = m.deepFreeze({ ...v, ...off.patch });
  // On again: H 178, a new cabinet d 17 h 93 with 3 doors.
  const on = apply(vo, { on: true });
  assert.deepEqual(on.errors, []);
  assert.deepEqual(on.removed, []);
  assert.equal(on.patch.height, 178);
  assert.equal(on.note, 'ミラーキャビネットを付けたので、高さを178cmにしました');
  const blocks = on.patch.layout.blocks;
  assert.deepEqual(blocks.map((b) => [b.role, b.d, b.h, b.rows.length, b.rows[0].cells.map((c) => c.kind)]),
    [['mirrorcab', 17, 93, 1, ['door', 'door', 'door']]]);
  const vn = { ...vo, ...on.patch };
  assert.deepEqual(cabCells(vn).map((c) => c.label), ['鏡の裏・左', '鏡の裏・中', '鏡の裏・右']);
  assert.deepEqual(m.validateFurniture(vn), []);
  assert.deepEqual(m.vanitySummary(vn), { mirrorcab: { d: 17, h: 93 } });
  // Sizes: kept within MIRRORCAB_RANGE with a note; the cabinet and its cells keep their ids.
  const sized = (change, H, d, h, note) => {
    const r = apply(v, change);
    const at = JSON.stringify(change);
    assert.deepEqual(r.errors, [], at);
    assert.deepEqual(r.removed, [], at);
    assert.equal(r.patch.height, H, `${at} H`);
    const b = cabOf(r.patch);
    assert.deepEqual([b.id, b.d, b.h], [key, d, h], at);
    assert.deepEqual(m.layoutCellIds(r.patch.layout), m.layoutCellIds(v.layout), at);
    assert.equal(r.note, note, at);
  };
  sized({ h: 100 }, 185, 17, 100, 'ミラーキャビネットの高さを変えたので、高さを185cmにしました');
  sized({ h: 200 }, 205, 17, 120, '入る大きさに合わせて、高さを120cmにしました');
  sized({ d: 40 }, undefined, 30, 93, '入る大きさに合わせて、奥行きを30cmにしました');
  sized({ d: 12 }, undefined, 12, 93, '');
  // A narrower vanity gets fewer doors: W 50 two, W 40 one.
  const doors = (W) => cabCells({ ...vo, width: W, ...apply({ ...vo, width: W }, { on: true }).patch }).map((c) => c.label);
  assert.deepEqual(doors(50), ['鏡の裏・左', '鏡の裏・右']);
  assert.deepEqual(doors(40), ['鏡の裏']);
  assert.deepEqual([75, 70, 69.9, 45, 44.9].map(m.mirrorcabColumns), [3, 3, 2, 2, 1]);
  assert.deepEqual([m.MIRRORCAB_DEFAULT, m.MIRRORCAB_RANGE], [{ d: 17, h: 93 }, { d: [10, 30], h: [30, 120] }]);
  // Refusals: nothing changes.
  const refused = (f, change, msg, what) => assert.deepEqual(apply(f, change), { patch: null, removed: [], note: '', errors: [msg] }, what);
  refused({ ...vo, depth: 25 }, { on: true }, '洗面台が小さすぎるため、ミラーキャビネットを付けられません。', 'D 25');
  refused({ ...vo, height: 520 }, { on: true }, 'ミラーキャビネットを付けると高さが600cmを超えるため、付けられません。', 'H 520');
  refused(piece('chest'), { on: true }, 'この家具にはミラーキャビネットを付けられません', 'a チェスト');
  refused(m.partFurniture(v, key), { on: false }, 'この家具にはミラーキャビネットを付けられません', 'a part view');
  assert.deepEqual(m.applyVanityPart(v, { part: 'miya', on: true }).errors, ['部品の指定が正しくありません']);
  assert.deepEqual(m.applyVanityPart(v, null).errors, ['部品の指定が正しくありません']);
  // vanitySummary: the cabinet's size, null when it is off, and null for a part view and for anything else.
  assert.deepEqual(m.vanitySummary(v), { mirrorcab: { d: 17, h: 93 } });
  assert.deepEqual(m.vanitySummary(vo), { mirrorcab: null });
  assert.equal(m.vanitySummary(m.partFurniture(v, key)), null);
  assert.equal(m.vanitySummary(m.partFurniture(v, 'main')), null);
  for (const x of [piece('chest'), piece('systemkitchen'), piece('miyabed'), null, undefined, 'vanity']) assert.equal(m.vanitySummary(x), null);
});

test('vanity: its own サイズ (奥行き, 高さ) fits the stored cabinet to the piece', () => {
  const v = m.deepFreeze(piece('vanity'));
  // 奥行き: the cabinet keeps d 17 down to D 37, then D − 20; the stored d stays 17.
  for (const [D, d] of [[50, 17], [37, 17], [35, 15], [30, 10], [25, 5], [20, 0]]) {
    const f = { ...v, depth: D };
    close(m.vanityGeometry(f).d, d, `D ${D}`);
    assert.deepEqual(m.validateFurniture(f), [], `D ${D}`);
    assert.equal(cabOf(f).d, 17, `D ${D}`);
    assert.deepEqual(m.vanitySummary(f), { mirrorcab: { d, h: 93 } }, `D ${D}`);
  }
  near(cabCells({ ...v, depth: 25 }).map((c) => c.depth), [4, 4, 4], 'D 25 cells');
  near(cabCells({ ...v, depth: 20 }).map((c) => c.depth), [0, 0, 0], 'D 20 cells');
  // On a D 25 piece 部品 cannot resize or add the cabinet; a new h is taken.
  const v25 = m.deepFreeze({ ...v, depth: 25 });
  for (const change of [{ d: 5 }, { d: 10 }]) {
    assert.deepEqual(apply(v25, change), { patch: null, removed: [], note: '',
      errors: ['洗面台が小さすぎるため、ミラーキャビネットの大きさを変えられません。'] }, JSON.stringify(change));
  }
  const h80 = apply(v25, { h: 80 });
  assert.deepEqual(h80.errors, []);
  assert.equal(h80.patch.height, 165);
  assert.equal(h80.note, 'ミラーキャビネットの高さを変えたので、高さを165cmにしました');
  assert.deepEqual([cabOf(h80.patch).d, cabOf(h80.patch).h], [17, 80]);
  assert.deepEqual(apply({ ...withoutCab(v), depth: 25 }, { on: true }).errors, ['洗面台が小さすぎるため、ミラーキャビネットを付けられません。']);
  // 高さ moves the counter (H − h) while the base keeps 30 cm; below that the cabinet gets shorter.
  for (const [H, counter, h] of [[178, 85, 93], [200, 107, 93], [150, 57, 93], [123, 30, 93], [120, 30, 90], [100, 30, 70], [60, 30, 30], [50, 30, 20]]) {
    const f = { ...v, height: H };
    const g = m.vanityGeometry(f);
    close(g.counter, counter, `H ${H} counter`);
    close(g.h, h, `H ${H} h`);
    close(m.counterLayout(f).y1, counter, `H ${H} the slab's top`);
    near(boxOf(m.furnitureParts(f)[1]).slice(2, 4), [counter, H], `H ${H} the cabinet`);
    assert.deepEqual(m.vanitySummary(f), { mirrorcab: { d: 17, h } }, `H ${H}`);
    assert.deepEqual(m.validateFurniture(f), [], `H ${H}`);
    assert.equal(cabOf(f).h, 93, `H ${H} stored`);
  }
});

test('normalizeLayout keeps the cabinet; templates, fresh ids, part layouts and part views', () => {
  const v = m.deepFreeze(piece('vanity', 'f-v', { x: 10, z: 20 }));
  const cab = cabOf(v);
  const key = cab.id;
  const baseIds = baseCells(v).map((c) => c.id);
  const cabIds = cabCells(v).map((c) => c.id);
  // createFurniture has it; normalize keeps it as it is (ids kept), and clamps its size to LIMITS.
  assert.deepEqual(stripIds(m.createFurniture('vanity').layout.blocks), [{ role: 'mirrorcab', d: 17, h: 93,
    rows: [{ h: 1, cells: [{ kind: 'door', w: 1 }, { kind: 'door', w: 1 }, { kind: 'door', w: 1 }] }] }]);
  assert.deepEqual(m.normalizeLayout(v.layout), v.layout);
  const clamped = m.normalizeLayout({ ...v.layout, blocks: [{ ...cab, d: 1e9, h: 1 }] });
  assert.deepEqual([clamped.blocks[0].id, clamped.blocks[0].d, clamped.blocks[0].h], [key, m.LIMITS.dimMax, m.LIMITS.dimMin]);
  assert.deepEqual(m.layoutCellIds(clamped), m.layoutCellIds(v.layout));
  // A stored record and a stored template come back as they are.
  assert.deepEqual(m.normalizeRecord('furniture', { ...v, createdAt: 1, updatedAt: 2 }).layout, v.layout);
  const t = m.templateFromFurniture(v);
  assert.deepEqual(t.layout, v.layout);
  assert.deepEqual(m.normalizeRecord('templates', { ...t, createdAt: 1, updatedAt: 1 }).layout, t.layout);
  // A piece from the template: the same cabinet with fresh ids.
  const g = m.furnitureFromTemplate(t, { roomId: 'r2' });
  assert.deepEqual(stripIds(g.layout), stripIds(v.layout));
  assert.equal(g.height, 178);
  assert.equal(m.isPartsVanity(g), true);
  assert.deepEqual(m.validateFurniture(g), []);
  assert.notEqual(g.layout.blocks[0].id, key);
  assert.ok(m.layoutCellIds(g.layout).every((id) => !m.layoutCellIds(v.layout).includes(id)), 'fresh cell ids');
  assert.deepEqual(m.vanitySummary(g), m.vanitySummary(v));
  const clone = m.cloneLayoutWithNewIds(v.layout);
  assert.deepEqual(stripIds(clone), stripIds(v.layout));
  assert.equal(new Set(m.layoutCellIds(clone)).size, 5);
  assert.match(clone.blocks[0].id, /^b[a-z0-9]{8}$/);
  // Ids of every part, in part order; removedCellIds sees the cabinet's go.
  assert.deepEqual(m.layoutCellIds(v.layout), [...baseIds, ...cabIds]);
  assert.deepEqual(m.removedCellIds(v.layout, { rows: v.layout.rows }), cabIds);
  // partLayout / withPartLayout: each part is edited on its own.
  assert.deepEqual(m.partLayout(v.layout, 'main'), { rows: v.layout.rows });
  assert.deepEqual(m.partLayout(v.layout, key), { rows: cab.rows });
  assert.equal(m.partLayout(v.layout, 'b-none'), null);
  const threeCols = { rows: [{ h: 1, cells: [...v.layout.rows[0].cells.map((c) => ({ ...c })), { id: cabIds[0], kind: 'shelf', w: 1 }] }] };
  const edited = m.withPartLayout(v.layout, 'main', threeCols);
  assert.deepEqual(edited.blocks, v.layout.blocks, 'the cabinet is untouched');
  assert.equal(edited.rows[0].cells.length, 3);
  assert.notEqual(edited.rows[0].cells[2].id, cabIds[0], 'an id the cabinet uses gets a fresh one');
  assert.equal(new Set(m.layoutCellIds(edited)).size, 6);
  assert.deepEqual(m.validateFurniture({ ...v, layout: edited }), []);
  const cabEdit = m.withPartLayout(v.layout, key, { rows: [{ h: 1, cells: [{ ...cab.rows[0].cells[0] }, { kind: 'shelf', w: 1 }] }] });
  assert.deepEqual(cabEdit.rows, v.layout.rows, 'the base is untouched');
  assert.deepEqual([cabEdit.blocks[0].id, cabEdit.blocks[0].role, cabEdit.blocks[0].d, cabEdit.blocks[0].h], [key, 'mirrorcab', 17, 93]);
  assert.deepEqual(cabEdit.blocks[0].rows[0].cells.map((c) => c.kind), ['door', 'shelf']);
  assert.deepEqual(m.validateFurniture({ ...v, layout: cabEdit }), []);
  // Part views: the size of their part, their cells those of the piece in the part's own frame.
  const cells = m.computeCells(v);
  for (const p of m.furnitureParts(v)) {
    const view = m.partFurniture(v, p.key);
    assert.deepEqual([view.partKey, view.partRole, view.partName], [p.key, p.role, p.role === 'main' ? '洗面台の下' : '鏡の裏']);
    near([view.width, view.height, view.depth], [p.x1 - p.x0, p.y1 - p.y0, p.z1 - p.z0], `${p.role} size`);
    assert.deepEqual(view.frame, p.m);
    assert.deepEqual(m.validateFurniture(view), [], `${p.role} view`);
    const own = cells.filter((c) => c.part === p.key);
    const vc = m.computeCells(view);
    assert.equal(vc.length, own.length);
    const cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2;
    vc.forEach((c, i) => {
      const o = own[i];
      assert.deepEqual([c.id, c.kind, c.label, c.part, c.partRole], [o.id, o.kind, o.label, o.part, o.partRole], c.label);
      near([c.x0 + cx, c.x1 + cx, c.y0 + p.y0, c.y1 + p.y0, c.z0 + cz, c.z1 + cz, c.depth], [o.x0, o.x1, o.y0, o.y1, o.z0, o.z1, o.depth], c.label, 1e-9);
    });
  }
});

// ------------------------------------------------------------------------------------------- counters (M5, §3.5)

test('counterLayout(systemkitchen): the kitchen rows of the §3.8 counters table', () => {
  const sk = m.deepFreeze(piece('systemkitchen'));
  const L = m.counterLayout(sk);
  assert.equal(L.kind, 'kitchen');
  near([L.x0, L.x1, L.y0, L.y1, L.z0, L.z1], [-127.5, 127.5, 81, 85, -32.5, 34], 'the slab');
  near([L.sink.x0, L.sink.x1, L.sink.z0, L.sink.z1, L.sink.y], [-119.7, -43.68, -17.5, 25.5, 67.42], 'the sink');
  assert.equal(L.sink.deep, true);
  near([L.sink.drain.x, L.sink.drain.z, L.sink.drain.r], [-81.69, -7.5, 3.5], 'the drain');
  assert.equal(L.faucet.type, 'gooseneck');
  near([L.faucet.x, L.faucet.z, L.faucet.y0, L.faucet.y1, L.faucet.reach], [-81.69, -22.5, 85, 110.2, 16], 'the faucet');
  near([L.cooktop.x0, L.cooktop.x1, L.cooktop.z0, L.cooktop.z1], [55.35, 122.7, -22.5, 27.5], 'the cooktop');
  near(L.cooktop.burners.flatMap((b) => [b.x, b.z, b.r]), [70.84, 12.5, 9, 107.21, 12.5, 9, 89.02, -7.5, 6.3], 'the burners');
  near([L.grill.x0, L.grill.x1, L.grill.y0, L.grill.y1], [58.35, 119.7, 69.42, 77.5], 'the grill window');
  checkRanges(L, 'preset');
  // The deep bowl stands 1 cm above シンク前's bottom (clearing its divider, 65.42–66.42).
  const front = m.computeCells(sk).find((c) => c.label === 'シンク前');
  near([front.y0, front.y1, front.x0, front.x1], [66.42, 81, -125.7, -37.68], 'シンク前');
  // シンク前 → 引き出し: a shallow sink, 0.8 cm into the slab.
  const kindOf = (f, label, kind) => ({ ...f, layout: m.normalizeLayout({ ...f.layout,
    rows: f.layout.rows.map((r) => ({ ...r, cells: r.cells.map((c) => (c.label === label ? { ...c, kind } : c)) })) }) });
  const drawer = m.counterLayout(kindOf(sk, 'シンク前', 'drawer'));
  near([drawer.sink.x0, drawer.sink.x1, drawer.sink.z0, drawer.sink.z1, drawer.sink.y], [-119.7, -43.68, -17.5, 25.5, 81.8], 'shallow');
  assert.equal(drawer.sink.deep, false);
  // One row-0 cell: the sink over the left third, the cooktop over the right third.
  const [row0, ...rest] = sk.layout.rows;
  const one = { ...sk, layout: m.normalizeLayout({ ...sk.layout, rows: [{ ...row0, cells: [{ ...row0.cells[0], w: 1 }] }, ...rest] }) };
  assert.deepEqual(m.validateFurniture(one), []);
  const L1 = m.counterLayout(one);
  near([L1.sink.x0, L1.sink.x1], [-119.7, -48.5], 'the left third');
  near([L1.cooktop.x0, L1.cooktop.x1], [46.6, 121.6], 'the right third');
  checkRanges(L1, 'one row-0 cell');
  // W 120: the thirds are too narrow for a cooktop (33.65 − 6 < 28).
  const w120 = { ...sk, width: 120 };
  near(m.computeCells(w120).filter((c) => c.row === 0).map((c) => c.x1 - c.x0), [40.38, 40.38, 33.65], 'W 120 cells');
  const L120 = m.counterLayout(w120);
  near([L120.sink.x1 - L120.sink.x0], [28.38], 'W 120 sink');
  assert.equal(L120.cooktop, null);
  assert.equal(L120.grill, null);
  checkRanges(L120, 'W 120');
  // D 25: no sink, faucet, cooktop or grill, and nothing runs backwards.
  const L25 = m.counterLayout({ ...sk, depth: 25 });
  assert.deepEqual([L25.sink, L25.faucet, L25.cooktop, L25.grill], [null, null, null, null]);
  near([L25.y0, L25.y1, L25.z0, L25.z1], [81, 85, -12.5, 14], 'D 25 slab');
  for (const W of [60, 90, 120, 180, 255, 300]) {
    for (const D of [20, 25, 30, 35, 40, 45, 50, 65, 80]) checkRanges(m.counterLayout({ ...sk, width: W, depth: D }), `W ${W} D ${D}`);
  }
});

test('counterLayout(vanity): the basin, the drain and the faucets, by depth', () => {
  const v = m.deepFreeze(piece('vanity'));
  const L = m.counterLayout(v);
  assert.equal(L.kind, 'vanity');
  near([L.x0, L.x1, L.y0, L.y1, L.z0, L.z1], [-37.5, 37.5, 73, 85, -25, 26], 'the slab');
  near([L.sink.x0, L.sink.x1, L.sink.z0, L.sink.z1, L.sink.y], [-29.7, 29.7, -4, 20.5, 73.8], 'the basin');
  assert.equal(L.sink.deep, false, 'doors under it');
  near([L.sink.drain.x, L.sink.drain.z, L.sink.drain.r], [22.7, 2, 1.8], 'the drain');
  assert.equal(L.faucet.type, 'wall');
  near([L.faucet.x, L.faucet.z, L.faucet.y0, L.faucet.y1, L.faucet.reach], [0, -8, 89.5, 92.5, 11], 'the wall faucet');
  assert.equal(L.cooktop, null);
  assert.equal(L.grill, null);
  checkRanges(L, 'preset');
  // Without its cabinet: the basin from 12 cm in front of the back, a deck faucet.
  const vo = m.deepFreeze(withoutCab(v));
  const Lo = m.counterLayout(vo);
  near([Lo.y0, Lo.y1, Lo.sink.z0, Lo.sink.z1, Lo.sink.drain.x, Lo.sink.drain.z], [73, 85, -13, 20.5, 22.7, -7], 'without');
  assert.equal(Lo.faucet.type, 'deck');
  near([Lo.faucet.x, Lo.faucet.z, Lo.faucet.y0, Lo.faucet.y1, Lo.faucet.reach], [0, -17, 85, 100.5, 9], 'the deck faucet');
  // By depth, with the cabinet (d 17): the basin from 4 cm in front of it, the wall faucet at its front.
  for (const [D, z0, z1, fz] of [[43.5, -0.75, 17.25, -4.75], [43, -0.5, 17, -4.5], [40, 1, 15.5, -3], [37.5, 2.25, 14.25, -1.75]]) {
    const c = m.counterLayout({ ...v, depth: D });
    near([c.sink.z0, c.sink.z1, c.faucet.z], [z0, z1, fz], `D ${D}`);
    assert.equal(c.faucet.type, 'wall', `D ${D}`);
    checkRanges(c, `D ${D}`);
  }
  for (const D of [37, 35]) {
    const c = m.counterLayout({ ...v, depth: D });
    assert.deepEqual([c.sink, c.faucet], [null, null], `D ${D}`);
    near([c.y0, c.y1], [73, 85], `D ${D} the slab stays`);
  }
  close(m.vanityGeometry({ ...v, depth: 35 }).d, 15);
  // Without it: a basin down to D 28.5.
  for (const [D, z0, z1, fz] of [[30, -3, 10.5, -7], [28.5, -2.25, 9.75, -6.25]]) {
    const c = m.counterLayout({ ...vo, depth: D });
    near([c.sink.z0, c.sink.z1, c.faucet.z], [z0, z1, fz], `without, D ${D}`);
    assert.equal(c.faucet.type, 'deck', `without, D ${D}`);
  }
  const c28 = m.counterLayout({ ...vo, depth: 28 });
  assert.deepEqual([c28.sink, c28.faucet], [null, null], 'without, D 28');
  // Part views: the cabinet's has no counter; the base's has the slab.
  assert.equal(m.counterLayout(m.partFurniture(v, cabOf(v).id)), null);
  const base = m.counterLayout(m.partFurniture(v, 'main'));
  near([base.y0, base.y1], [73, 85], 'the base view');
  for (const W of [30, 45, 60, 75, 120]) {
    for (const D of [20, 25, 30, 40, 50, 60]) {
      checkRanges(m.counterLayout({ ...v, width: W, depth: D }), `W ${W} D ${D}`);
      checkRanges(m.counterLayout({ ...vo, width: W, depth: D }), `without, W ${W} D ${D}`);
    }
  }
});

// ------------------------------------------------------------------------------------- the vanity's leaves

test('vanityLeaves(vanity): wooden doors under the counter, full mirrors on the cabinet', () => {
  const v = m.deepFreeze(piece('vanity'));
  const key = cabOf(v).id;
  const doorIds = m.computeCells(v).map((c) => c.id);
  const leaves = m.vanityLeaves(v);
  assert.deepEqual(m.doorLeaves(v), leaves);
  assert.deepEqual(leaves.map((l) => [l.part, l.face, l.hinge, l.full ?? false, l.cells.map((c) => c.id ?? c)]), [
    ['main', 'wood', 'left', false, [doorIds[0]]], ['main', 'wood', 'right', false, [doorIds[1]]],
    [key, 'mirror', 'left', true, [doorIds[2]]], [key, 'mirror', 'left', true, [doorIds[3]]], [key, 'mirror', 'right', true, [doorIds[4]]],
  ]);
  near(leaves.flatMap((l) => [l.x0, l.x1, l.y0, l.y1, l.knob, kyOf(l)]), [
    -35.7, -0.9, 8, 73, 63.3, 0.1492, 0.9, 35.7, 8, 73, 63.3, 0.1492,
    -36, -13, 95, 170, 105.7, 0.8573, -11.5, 11.5, 95, 170, 105.7, 0.8573, 13, 36, 95, 170, 105.7, 0.8573,
  ], 'the leaves', 1e-4);
  const cab = (f) => m.vanityLeaves(f).filter((l) => l.part === key);
  // A second row on the cabinet: still 3 leaves, each 2 cells high.
  const rows = cabOf(v).rows;
  const two = { ...v, layout: m.withPartLayout(v.layout, key, { rows: [rows[0], { h: 1, cells: rows[0].cells.map((c) => ({ kind: c.kind, w: c.w })) }] }) };
  assert.deepEqual(m.validateFurniture(two), []);
  assert.deepEqual(cab(two).map((l) => [l.face, l.full, l.hinge, l.cells.length]), [['mirror', true, 'left', 2], ['mirror', true, 'left', 2], ['mirror', true, 'right', 2]]);
  near(cab(two).flatMap((l) => [l.y0, l.y1, l.knob]), [95, 170, 105.7, 95, 170, 105.7, 95, 170, 105.7], 'merged');
  // 鏡の裏・右 → なし: two leaves, both hinged left (the 「なし」 is a fixed mirror, not a leaf).
  const rightId = cabCells(v).find((c) => c.label === '鏡の裏・右').id;
  const noRight = { ...v, layout: m.withPartLayout(v.layout, key, { rows: [{ h: 1, cells: rows[0].cells.map((c) => (c.id === rightId ? { ...c, kind: 'void' } : c)) }] }) };
  assert.deepEqual(cab(noRight).map((l) => [l.face, l.full, l.hinge]), [['mirror', true, 'left'], ['mirror', true, 'left']]);
  // Five columns, 13.2 cm wide (narrower than a round-1 mirror door may be): still mirrors.
  const five = { ...v, layout: m.withPartLayout(v.layout, key, { rows: [{ h: 1, cells: Array.from({ length: 5 }, () => ({ kind: 'door', w: 1 })) }] }) };
  assert.deepEqual(m.validateFurniture(five), []);
  assert.deepEqual(cab(five).map((l) => [l.face, l.full]), Array(5).fill(['mirror', true]));
  near(cab(five).map((l) => l.x1 - l.x0), [13.2, 13.2, 13.2, 13.2, 13.2], 'five columns');
  // Without the cabinet: the two wooden doors; part views keep their part's rule (the view's own frame).
  assert.deepEqual(m.vanityLeaves(withoutCab(v)).map((l) => [l.face, l.hinge, l.knob]), [['wood', 'left', 63.3], ['wood', 'right', 63.3]]);
  const cabView = m.vanityLeaves(m.partFurniture(v, key));
  assert.deepEqual(cabView.map((l) => [l.face, l.full, l.hinge]), [['mirror', true, 'left'], ['mirror', true, 'left'], ['mirror', true, 'right']]);
  near(cabView.flatMap((l) => [l.y0, l.y1, l.knob]), [10, 85, 20.7, 10, 85, 20.7, 10, 85, 20.7], 'the cabinet view');
  assert.deepEqual(m.vanityLeaves(m.partFurniture(v, 'main')).map((l) => [l.face, l.hinge, l.knob]), [['wood', 'left', 63.3], ['wood', 'right', 63.3]]);
  assert.deepEqual(m.vanityLeaves(null), []);
});

// ------------------------------------------------------------------------------- the センターテーブル (M11, §3.6)

test('tableLayout(centertable): the top, the apron round the top row and four legs', () => {
  const ct = m.deepFreeze(piece('centertable'));
  const T = m.tableLayout(ct);
  near([T.top.y0, T.top.y1, T.apron.y0, T.apron.y1], [35.5, 38, 23.8, 35.5], 'the top and the apron');
  assert.equal(T.legs.length, 4);
  near(T.legs.flatMap((g) => [g.x0, g.x1, g.z0, g.z1]),
    [-50, -46, -22.5, -18.5, 46, 50, -22.5, -18.5, -50, -46, 18.5, 22.5, 46, 50, 18.5, 22.5], 'the legs');
  near(T.legs.flatMap((g) => [g.x1 - g.x0, g.z1 - g.z0, (g.x0 + g.x1) / 2, (g.z0 + g.z1) / 2]),
    [4, 4, -48, -20.5, 4, 4, 48, -20.5, 4, 4, -48, 20.5, 4, 4, 48, 20.5], '4 × 4 at the corners');
  const cells = m.computeCells(ct);
  assert.deepEqual(cells.map((c) => [c.label, c.kind]), [['引き出し', 'drawer'], ['2段目', 'void']]);
  near(cells.flatMap((c) => [c.x0, c.x1, c.y0, c.y1, c.depth]), [-46, 46, 25.3, 35.5, 44, -46, 46, 0, 23.8, 44], 'the cells');
  assert.equal(m.canHold(ct, ROOM), true);
  assert.deepEqual(m.holdingCells(ct), []);
  // A box on it stands on the top board.
  const box = piece('openbox', 'f-box');
  assert.equal(m.placementProblem(box, ct, ROOM, [ct, box]), null);
  assert.equal(m.effectiveY({ ...box, restsOn: ct.id }, [ct, box]), 38);
  // A 棚 in the lower row keeps the apron to the top row.
  const shelf = { ...ct, layout: m.normalizeLayout({ ...ct.layout, rows: [ct.layout.rows[0], { ...ct.layout.rows[1], cells: [{ ...ct.layout.rows[1].cells[0], kind: 'shelf' }] }] }) };
  near([m.tableLayout(shelf).apron.y0, m.tableLayout(shelf).apron.y1], [23.8, 35.5], 'with a 棚');
  for (const x of [null, undefined, piece('desk'), piece('tvboard'), piece('undercounter')]) assert.equal(m.tableLayout(x), null);
});

// ---------------------------------------------------------------------------------------- the racks (M10)

test('M10: the シューズラック holds things on its wooden top; the ランドリーラック holds nothing on top', () => {
  const rack = m.deepFreeze(piece('shoerack'));
  assert.equal(m.canHold(rack, ROOM), true);
  assert.deepEqual(m.holdingCells(rack).map((c) => c.label), ['1段目', '2段目', '3段目', '4段目', '5段目', '6段目']);
  const file = piece('filebox', 'f-file', { rotation: 90 });
  assert.equal(m.placementProblem(file, rack, ROOM, [rack, file]), null);
  assert.equal(m.effectiveY({ ...file, restsOn: rack.id }, [rack, file]), 87);
  const lid = piece('lidbox', 'f-lid');
  assert.equal(m.placementProblem(lid, rack, ROOM, [rack, lid]),
    '「ふた付きの箱」は「シューズラック」の天板（幅66cm・奥行き25cm）からはみ出すため、載せられません。');
  const laundry = m.deepFreeze(piece('laundryrack'));
  assert.equal(m.canHold(laundry, ROOM), false);
  assert.deepEqual(m.holdingCells(laundry).map((c) => c.label), ['上の棚', '下の棚']);
  const box = piece('openbox', 'f-box');
  assert.equal(m.placementProblem(box, laundry, ROOM, [laundry, box]), '「ランドリーラック」の上には置けません。');
});
