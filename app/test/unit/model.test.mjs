import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as m from '../../js/model.js';

const sample = JSON.parse(readFileSync(new URL('../fixtures/sample.json', import.meta.url), 'utf8'));
const withIds = (obj) => Object.entries(obj).map(([id, v]) => ({ ...v, id }));
const ROOM = withIds(sample.rooms)[0];
const FURNITURE = withIds(sample.furniture);
const ITEMS = withIds(sample.items);
const byId = Object.fromEntries(FURNITURE.map((f) => [f.id, f]));
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} ≉ ${b}`);
const frozenClone = (v) => m.deepFreeze(structuredClone(v));

test('constants follow SPEC §4', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(m.CELL_KINDS).map(([k, v]) => [k, v.label])),
    { drawer: '引き出し', shelf: '棚', door: '扉', slide: '引き戸', hang: 'ハンガー掛け', lid: 'ふた', tray: 'スライド棚',
      flap: 'フラップ扉', void: 'なし' });
  assert.deepEqual(m.FLOORS, { oak: 'フローリング', tatami: '畳', gray: 'グレーのカーペット' });
  // Catalog order (SPEC §13.2, design 2026-11-05 §1: each new key after its category's old ones); the sizes of the
  // original nine presets are unchanged. Design 2026-11-12 adds 20 after these 68 (presets88).
  assert.equal(m.PRESET_KEYS.length, 93);   // + ハンガーラックの形 (design 2026-11-18)
  assert.deepEqual(m.PRESET_KEYS.slice(0, 68), [
    'flatdesk', 'desk', 'desk2', 'studydesk', 'ldesk', 'rackdesk', 'wagondesk', 'deskwagon', 'dresser',
    'bed', 'chestbed', 'slatbed', 'loftbed', 'liftbed', 'miyabed', 'pipebed', 'bunkbed',
    'bookshelf', 'colorbox', 'cubeshelf', 'steelrack', 'hangerrack', 'doorshelf', 'slimshelf', 'glasscase', 'shelfwagon',
    'wallshelf',
    'chest', 'wardrobe', 'cabinet', 'wallunit', 'closet', 'lowchest', 'highchest', 'tallchest', 'nightstand', 'storagebench',
    'lidbox', 'basket', 'drawercase', 'clothcase', 'longcase', 'lettercase', 'openbox', 'filebox',
    'custom',
    // design 2026-11-06 §1.7: 家じゅうの収納 (キッチン, 洗面所・トイレ, 玄関, リビング), after custom
    'cupboard', 'kitchenboard', 'systemkitchen', 'wallcabinet', 'kitchencounter', 'gapwagon', 'binrack', 'pantry',
    'vanity', 'laundryrack', 'sanitarychest', 'laundrywagon', 'toiletrack',
    'shoebox', 'tallshoebox', 'shoerack', 'umbrellastand',
    'tvboard', 'centertable', 'undercounter', 'randoseru', 'toyrack',
  ]);
  const OLD_KEYS = ['bookshelf', 'colorbox', 'chest', 'closet', 'desk', 'wardrobe', 'cabinet', 'bed', 'custom'];
  const dims = Object.fromEntries(OLD_KEYS.map((k) => {
    const d = m.PRESETS[k].defaults;
    return [k, [d.width, d.depth, d.height]];
  }));
  assert.deepEqual(dims, {
    bookshelf: [80, 30, 180], colorbox: [42, 29, 88], chest: [90, 45, 110], closet: [170, 80, 240],
    desk: [120, 60, 72], wardrobe: [90, 58, 180], cabinet: [80, 40, 90], bed: [195, 95, 45], custom: [60, 40, 90],
  });
  assert.equal(m.PRESETS.custom.label, '自由な家具');
  assert.ok(Object.isFrozen(m.PRESETS.chest.defaults.rows[0].kinds));
  // Compositions as listed in SPEC §4 (rows top → bottom).
  const kinds = (k) => m.PRESETS[k].defaults.rows.map((r) => r.kinds.join('+'));
  assert.deepEqual(kinds('chest'), ['drawer+drawer', 'drawer', 'drawer', 'drawer']);
  assert.deepEqual(kinds('wardrobe'), ['door+door', 'drawer']);
  assert.deepEqual(kinds('cabinet'), ['door+door', 'drawer+drawer', 'shelf']);
  assert.deepEqual(kinds('bed'), ['drawer+drawer']);
  assert.deepEqual(kinds('custom'), ['shelf', 'shelf']);
});

test('newId: prefix + 8 chars of [a-z0-9]', () => {
  const ids = new Set();
  for (let i = 0; i < 2000; i++) {
    const id = m.newId('f');
    assert.match(id, /^f[a-z0-9]{8}$/);
    ids.add(id);
  }
  assert.equal(ids.size, 2000);
  assert.match(m.newId(), /^[a-z0-9]{8}$/);
});

test('defaultRoom and createFurniture', () => {
  assert.deepEqual(m.defaultRoom(), { name: 'わたしの部屋', width: 360, depth: 270, height: 240, floor: 'oak', wall: '#e6e3dc', order: 0 });
  assert.equal(m.defaultRoom({ name: '寝室', order: 3 }).order, 3);
  for (const type of m.PRESET_KEYS) {
    const f = m.createFurniture(type, { roomId: 'r1' });
    assert.equal(f.type, type);
    assert.equal(f.roomId, 'r1');
    assert.equal(f.id, undefined, 'no record id');
    assert.deepEqual(m.validateFurniture(f), [], type);
    const ids = m.layoutCellIds(f.layout);
    assert.equal(new Set(ids).size, ids.length, 'cell ids unique');
    const again = m.createFurniture(type);
    assert.notDeepEqual(m.layoutCellIds(again.layout), ids, 'fresh ids each time');
  }
  assert.equal(m.createFurniture('nope').type, 'custom');
  const closet = m.createFurniture('closet');
  assert.deepEqual(m.storageCells(closet).map((c) => c.label), ['天袋', '上段', '下段']);
  assert.ok(closet.layout.rows.every((r) => r.cells.every((c) => c.kind === 'slide')));
  // The desk is built from parts (SPEC §13.3): centre drawer + knee space, and a right pedestal of 3 drawers.
  const desk = m.createFurniture('desk');
  assert.deepEqual(desk.layout.rows.map((r) => r.cells.map((c) => c.kind)), [['drawer'], ['void']]);
  assert.deepEqual(desk.layout.blocks.map((b) => [b.role, b.side, b.rows.map((r) => r.cells.map((c) => c.kind))]),
    [['pedestal', 'right', [['drawer'], ['drawer'], ['drawer']]]]);
  assert.equal(m.cellLabel(desk, desk.layout.rows[0].cells[0].id), 'センター引き出し');
  const wardrobe = m.createFurniture('wardrobe');
  assert.deepEqual(wardrobe.layout.rows.map((r) => r.cells.map((c) => c.kind)), [['door', 'door'], ['drawer']]);
  const bed = m.createFurniture('bed');
  assert.deepEqual(m.storageCells(bed).map((c) => c.label), ['ベッド下・左', 'ベッド下・右']);
});

// The presets of the first catalog (SPEC §13.2), whose compartments keep the ≥ 9 cm / ≥ 20 cm rule.
const OLD_24 = [
  'flatdesk', 'desk', 'desk2', 'studydesk', 'ldesk', 'rackdesk', 'bed', 'chestbed', 'slatbed', 'loftbed',
  'bookshelf', 'colorbox', 'cubeshelf', 'steelrack', 'hangerrack', 'chest', 'wardrobe', 'cabinet', 'wallunit',
  'closet', 'lidbox', 'basket', 'drawercase', 'custom',
];
// Smallest compartment side / depth (cm) per preset: 9 / 20, except a few of design 2026-11-05 §1 that are sold that
// thin (a 17 cm 薄型本棚, a 15.5 cm 壁の棚, the 書類ケース's A4 drawers, a 10 cm ファイルボックス), and of design
// 2026-11-06 §1 (a 15.5 cm トイレラック, an 11.2 cm 傘立て, and the 洗面化粧台's 16 cm mirror cabinet), and of design
// 2026-11-12 (the same mirror cabinet on two more 洗面化粧台, and the ふた of three beds: its cell is the band above
// the drawers, its compartment the space under the deck — lidBedLayout).
const CELL_MIN = { slimshelf: { depth: 16 }, wallshelf: { depth: 15 }, lettercase: { side: 4 }, filebox: { side: 8 },
  toiletrack: { depth: 15 }, umbrellastand: { depth: 11 }, vanity: { depth: 16 },
  vanitydrawer: { depth: 16 }, vanityslide: { depth: 16 }, floorbed: { side: 6 }, longchestbed: { side: 5 }, tatamibed: { side: 6 } };

test('presets have realistic compartments (≥ 9 cm, inside the carcass)', () => {
  for (const type of OLD_24) assert.ok(m.PRESET_KEYS.includes(type) && !(type in CELL_MIN), type);
  for (const type of m.PRESET_KEYS) {
    const f = m.createFurniture(type);
    const min = { side: 9, depth: 20, ...CELL_MIN[type] };
    for (const c of m.storageCells(f)) {
      assert.ok(c.x1 - c.x0 >= min.side && c.y1 - c.y0 >= min.side, `${type} ${c.label} ${c.x1 - c.x0}×${c.y1 - c.y0}`);
      assert.ok(c.depth >= min.depth, `${type} depth ${c.depth}`);
      const small = Math.min(c.x1 - c.x0, c.y1 - c.y0, c.depth);
      assert.ok(small >= m.LIMITS.minCell, `${type} ${c.label} ≥ LIMITS.minCell`);
    }
  }
  // Desk: the knee space under the centre drawer reaches the floor and is tall enough to sit at.
  const desk = m.computeCells(m.createFurniture('desk'));
  const knee = desk.filter((c) => c.kind === 'void');
  assert.equal(Math.min(...knee.map((c) => c.y0)), 0);
  // (72 − 3 top board − 2 divider) × .82 = 54.94 cm (SPEC §13.2: centre drawer h .18, knee h .82).
  assert.ok(Math.max(...knee.map((c) => c.y1)) >= 54);
});

test('frameMetrics by type, scaled down for tiny pieces', () => {
  const desk = m.frameMetrics(byId['f-desk']);
  assert.equal(desk.bottom, 0);
  assert.equal(desk.top, 3);
  assert.equal(m.frameMetrics(byId['f-bed']).top, 15);
  for (const f of FURNITURE) {
    const fm = m.frameMetrics(f);
    for (const k of ['side', 'top', 'bottom', 'back', 'divider']) assert.ok(fm[k] >= 0 && Number.isFinite(fm[k]), `${f.id}.${k}`);
  }
  const tiny = { ...m.createFurniture('chest'), width: 6, height: 6, depth: 5 };
  const fm = m.frameMetrics(tiny);
  assert.ok(2 * fm.side + fm.divider <= 3 + 1e-9);
  assert.ok(fm.top + fm.bottom + 3 * fm.divider <= 3 + 1e-9);
  assert.ok(fm.back <= 2.5 + 1e-9);
  for (const c of m.computeCells(tiny)) assert.ok(c.x1 > c.x0 && c.y1 > c.y0 && c.depth > 0);
});

test('computeCells is exact: cells + carcass fill every row and column', () => {
  // Desks with parts are checked part by part in parts.test.mjs; flatdesk (no parts) still fills like a grid.
  // (the コーナーハンガーラック's cells are its L's arms, design 2026-11-18 §2: checked in hangers93.test.mjs)
  const all = [...FURNITURE, ...m.PRESET_KEYS.map((k) => m.createFurniture(k))]
    .filter((f) => !f.layout.blocks?.length && !m.cornerArm(f));
  for (const f of all) {
    const fm = m.frameMetrics(f);
    const cells = m.computeCells(f);
    const rows = f.layout.rows;
    assert.equal(cells.length, rows.reduce((s, r) => s + r.cells.length, 0), 'void cells included');
    let heights = 0;
    rows.forEach((row, ri) => {
      const rc = cells.filter((c) => c.row === ri);
      assert.deepEqual(rc.map((c) => c.id), row.cells.map((c) => c.id), 'row-major, left → right');
      const widths = rc.reduce((s, c) => s + (c.x1 - c.x0), 0);
      close(widths + 2 * fm.side + (rc.length - 1) * fm.divider, f.width, `${f.name} row ${ri} width`);
      close(rc[0].x0, -f.width / 2 + fm.side);
      close(rc[rc.length - 1].x1, f.width / 2 - fm.side);
      for (let i = 1; i < rc.length; i++) close(rc[i].x0 - rc[i - 1].x1, fm.divider, 'divider between cells');
      for (const c of rc) {
        assert.equal(c.rowCount, rows.length);
        assert.equal(c.colCount, rc.length);
        assert.equal(c.y0, rc[0].y0);
        assert.equal(c.y1, rc[0].y1);
        close(c.depth, f.depth - fm.back);
        close(c.z1, f.depth / 2);
      }
      heights += rc[0].y1 - rc[0].y0;
      if (ri > 0) close(cells.find((c) => c.row === ri - 1).y0 - rc[0].y1, fm.divider, 'divider between rows');
    });
    close(heights + fm.top + fm.bottom + (rows.length - 1) * fm.divider, f.height, `${f.name} height`);
    close(cells[0].y1, f.height - fm.top);
    close(cells[cells.length - 1].y0, fm.bottom);
  }
});

test('computeCells honours relative weights', () => {
  const chest = m.computeCells(byId['f-chest']);
  const small = chest[0].y1 - chest[0].y0;
  const big = chest[2].y1 - chest[2].y0;
  close(small / big, 0.75);
  const desk = m.computeCells(byId['f-desk']);
  close((desk[0].x1 - desk[0].x0) / (desk[1].x1 - desk[1].x0), 2);
  assert.deepEqual(m.computeCells(null), []);
  assert.deepEqual(m.computeCells({ width: 50, depth: 30, height: 50, layout: { rows: [] } }), []);
});

test('computeCells tolerates malformed layouts', () => {
  const f = { type: 'zzz', width: '80', depth: 30, height: 100, layout: { rows: [{ h: -1, cells: [{ kind: 'rocket', w: 'x' }, null] }, { cells: [] }, null] } };
  const cells = m.computeCells(f);
  assert.equal(cells.length, 1);
  assert.equal(cells[0].kind, 'shelf');
  assert.ok(cells[0].x1 > cells[0].x0);
});

test('defaultCellLabel follows the naming rules', () => {
  const L = m.defaultCellLabel;
  assert.equal(L(0, 1, 0, 1), '');
  assert.equal(L(0, 1, 0, 1, 'drawer'), '引き出し');
  assert.equal(L(0, 1, 0, 1, 'shelf'), '棚');
  assert.equal(L(1, 4, 0, 1), '2段目');
  assert.equal(L(0, 4, 0, 2), '1段目・左');
  assert.equal(L(0, 4, 1, 2), '1段目・右');
  assert.equal(L(2, 3, 0, 3), '3段目・左');
  assert.equal(L(2, 3, 1, 3), '3段目・中');
  assert.equal(L(2, 3, 2, 3), '3段目・右');
  assert.equal(L(0, 2, 3, 5), '1段目・左から4');
  assert.equal(L(0, 1, 0, 2), '左');
  assert.equal(L(0, 1, 1, 3), '中');
  assert.equal(L(0, 1, 2, 3), '右');
  assert.equal(L(0, 1, 3, 4), '左から4');
});

test('cellLabel / locationLabel / findCell', () => {
  const chest = byId['f-chest'];
  assert.deepEqual(m.computeCells(chest).map((c) => c.label), ['1段目・左', '1段目・右', '2段目', '3段目', '4段目']);
  assert.equal(m.locationLabel(chest, 'ch2'), 'タンス › 2段目');
  assert.equal(m.locationLabel(byId['f-desk'], 'dk1'), 'デスク › センター引き出し');
  assert.equal(m.locationLabel(byId['f-closet'], 'cl1'), '押し入れ › 天袋');
  assert.equal(m.locationLabel(chest, 'gone'), 'タンス › 場所が未設定');
  assert.equal(m.locationLabel(byId['f-desk'], 'dkv1'), 'デスク › 場所が未設定', 'a void cell is no place');
  assert.equal(m.locationLabel(null, 'x'), '場所が未設定');
  assert.equal(m.cellLabel(chest, 'nope'), '');
  assert.equal(m.findCell(chest, 'nope'), null);
  assert.equal(m.findCell(chest, 'ch3').label, '3段目');
  const single = m.createFurniture('custom', { layout: { rows: [{ h: 1, cells: [{ id: 'only', kind: 'door', w: 1 }] }] } });
  assert.equal(m.cellLabel(single, 'only'), '扉');
  assert.equal(m.formatDims(chest), 'W90 × D45 × H110 cm');
  assert.equal(m.formatDims({ width: 41.95, depth: 29, height: 87.8 }), 'W42 × D29 × H87.8 cm');
});

test('footprint, localToRoom and rotation conventions', () => {
  assert.deepEqual(m.footprint(byId['f-closet']), { x0: -180, x1: -100, z0: -135, z1: 35 });
  assert.deepEqual(m.footprint(byId['f-desk']), { x0: 120, x1: 180, z0: -20, z1: 100 });
  assert.deepEqual(m.footprint(byId['f-bed']), { x0: -180, x1: 15, z0: 40, z1: 135 });
  const f = { x: 10, z: 20, width: 100, depth: 40, rotation: 0 };
  assert.deepEqual(m.localToRoom(f, 0, 20), { x: 10, z: 40 }, 'rotation 0: front faces +z');
  assert.deepEqual(m.localToRoom({ ...f, rotation: 90 }, 0, 20), { x: 30, z: 20 }, '90: faces +x');
  assert.deepEqual(m.localToRoom({ ...f, rotation: 270 }, 0, 20), { x: -10, z: 20 }, '270: faces −x');
  assert.deepEqual(m.localToRoom({ ...f, rotation: 180 }, 0, 20), { x: 10, z: 0 }, '180: faces −z');
  assert.deepEqual(m.localToRoom({ ...f, rotation: 90 }, 50, 0), { x: 10, z: -30 }, 'local +x → (cos r, −sin r)');
  const fp45 = m.footprint({ ...f, rotation: 45 });
  close(fp45.x1 - fp45.x0, (100 + 40) * Math.SQRT1_2);
  assert.deepEqual(m.footprint({ ...f, rotation: -90 }), m.footprint({ ...f, rotation: 270 }));
  assert.equal(m.normalizeDeg(-90), 270);
  assert.equal(m.normalizeDeg(450), 90);
  assert.equal(m.normalizeDeg(359.99999999), 0);
});

test('sample furniture is inside the room and does not overlap', () => {
  for (const f of FURNITURE) {
    const fp = m.footprint(f);
    assert.ok(fp.x0 >= -ROOM.width / 2 && fp.x1 <= ROOM.width / 2 && fp.z0 >= -ROOM.depth / 2 && fp.z1 <= ROOM.depth / 2, f.id);
    assert.deepEqual(m.clampToRoom(f, ROOM, f.x, f.z), { x: f.x, z: f.z }, `${f.id} already inside`);
    for (const g of FURNITURE) if (g !== f) assert.equal(m.overlaps(f, g), false, `${f.id} × ${g.id}`);
  }
});

test('clampToRoom and overlaps', () => {
  const chest = byId['f-chest'];
  assert.deepEqual(m.clampToRoom(chest, ROOM, 1000, -1000), { x: 135, z: -112.5 });
  assert.deepEqual(m.clampToRoom({ ...chest, rotation: 90 }, ROOM, 1000, 1000), { x: 157.5, z: 90 });
  assert.deepEqual(m.clampToRoom({ ...chest, width: 500 }, ROOM, 50, 0), { x: 0, z: 0 }, 'too wide → centred');
  assert.deepEqual(m.clampToRoom(chest, ROOM, NaN, 5), { x: 0, z: 5 });
  const a = { x: 0, z: 0, width: 100, depth: 50, rotation: 0 };
  assert.equal(m.overlaps(a, { ...a, x: 100 }), false, 'touching is not overlapping');
  assert.equal(m.overlaps(a, { ...a, x: 99 }), true);
  assert.equal(m.overlaps(a, { ...a, x: 70, rotation: 90 }), true);
  assert.equal(m.overlaps(a, { ...a, x: 75.1, rotation: 90 }), false);
});

test('findFreeSpot finds a free place near the centre (or near an origin)', () => {
  const room = { ...ROOM };
  const shelf = m.createFurniture('bookshelf', { roomId: ROOM.id });
  const spot = m.findFreeSpot(FURNITURE, room, shelf);
  const placed = { ...shelf, ...spot };
  for (const g of FURNITURE) assert.equal(m.overlaps(placed, g), false, g.id);
  assert.deepEqual(m.clampToRoom(placed, room, spot.x, spot.z), spot);
  assert.ok(Math.hypot(spot.x, spot.z) < 60, 'close to the centre');
  const empty = m.findFreeSpot([], room, shelf);
  assert.deepEqual(empty, { x: 0, z: 0 });
  const near = m.findFreeSpot([placed], room, { ...shelf, id: 'copy' }, { x: placed.x, z: placed.z });
  assert.equal(m.overlaps({ ...shelf, ...near }, placed), false);
  assert.ok(Math.hypot(near.x - placed.x, near.z - placed.z) <= 50, 'close to the original');
  const ignoresOtherRooms = m.findFreeSpot([{ ...placed, roomId: 'elsewhere' }], room, shelf);
  assert.deepEqual(ignoresOtherRooms, { x: 0, z: 0 });
  const full = m.findFreeSpot([{ x: 0, z: 0, width: 360, depth: 270, rotation: 0 }], room, shelf);
  assert.deepEqual(full, { x: 0, z: 0 }, 'no free spot → centre');
});

test('normalizeText', () => {
  assert.equal(m.normalizeText('ハサミ'), 'はさみ');
  assert.equal(m.normalizeText('ﾊｻﾐ'), 'はさみ');
  assert.equal(m.normalizeText('乾電池（単3）'), '乾電池単3');
  assert.equal(m.normalizeText('ＡＢＣ　ｄｅｆ'), 'abcdef');
  assert.equal(m.normalizeText('Tシャツ'), 'tしゃつ');
  assert.equal(m.normalizeText('ヴァイオリン・ケース'), 'ゔぁいおりんけーす');
  assert.equal(m.normalizeText('漫画 1〜40巻'), '漫画140巻');
  assert.equal(m.normalizeText(null), '');
});

test('searchItems: name (strong), note (weak), furniture and compartment names', () => {
  const names = (q) => m.searchItems(ITEMS, byId, q).map((r) => r.item.name);
  assert.deepEqual(names('はさみ'), ['ハサミ']);
  assert.deepEqual(names('ﾊｻﾐ'), ['ハサミ']);
  assert.deepEqual(names('単3'), ['乾電池（単3）']);
  assert.deepEqual(names('てぃーしゃつ'), []);
  assert.deepEqual(names('tシャツ'), ['Tシャツ']);
  assert.deepEqual(new Set(names('押し入れ')), new Set(['扇風機', 'ひな人形', '来客用の布団', '掃除機', '加湿器']));
  assert.deepEqual(new Set(names('天袋')), new Set(['扇風機', 'ひな人形']));
  assert.deepEqual(names('青いファイル'), ['家電の取扱説明書']);
  assert.deepEqual(names('デスク はさみ'), ['ハサミ'], 'every word must match');
  assert.deepEqual(names('タンス　くつした'), [], 'full-width space splits words too');
  assert.deepEqual(names('   '), []);
  assert.deepEqual(names(''), []);
  const results = m.searchItems(ITEMS, byId, '家電');
  assert.deepEqual(results.map((r) => r.item.name).slice(0, 2).sort(), ['家電の保証書', '家電の取扱説明書'].sort());
  assert.ok(results.every((r, i) => i === 0 || results[i - 1].score >= r.score), 'best first');
  const noteVsName = m.searchItems([
    { id: 'a', name: 'ノート', note: '', updatedAt: 1 },
    { id: 'b', name: '箱', note: 'ノートが入っている', updatedAt: 2 },
  ], {}, 'のーと');
  assert.deepEqual(noteVsName.map((r) => r.item.id), ['a', 'b']);
  const viaMap = m.searchItems(ITEMS, new Map(Object.entries(byId)), '押し入れ');
  assert.equal(viaMap.length, 5, 'furnitureById may be a Map');
  const orphan = m.searchItems([{ id: 'o', name: 'ハサミ', furnitureId: 'gone', cellId: 'x' }], byId, 'はさみ');
  assert.equal(orphan.length, 1, 'orphans stay searchable');
});

test('itemCounts, isOrphan, effectiveRoomId', () => {
  const counts = m.itemCounts(ITEMS);
  assert.equal(counts['f-chest']._total, 5);
  assert.equal(counts['f-desk'].dk1, 2);
  assert.equal(counts['f-closet'].cl3, 2);
  assert.equal(Object.values(counts).reduce((s, c) => s + c._total, 0), 27);
  assert.equal(m.isOrphan(ITEMS[0], byId), false);
  assert.equal(m.isOrphan({ furnitureId: 'f-chest', cellId: 'zzz' }, byId), true);
  assert.equal(m.isOrphan({ furnitureId: 'f-desk', cellId: 'dkv1' }, byId), true);
  assert.equal(m.isOrphan({ furnitureId: null }, byId), true);
  assert.equal(m.effectiveRoomId({ furnitureId: 'f-chest', roomId: 'other' }, byId), 'sample-room');
  assert.equal(m.effectiveRoomId({ furnitureId: 'gone', roomId: 'r9' }, byId), 'r9');
});

test('sortRooms and uniqueName', () => {
  const rooms = [{ id: 'b', order: 1, createdAt: 1 }, { id: 'a', order: 0, createdAt: 5 }, { id: 'c', order: 0, createdAt: 2 }];
  assert.deepEqual(m.sortRooms(rooms).map((r) => r.id), ['c', 'a', 'b']);
  assert.equal(m.uniqueName('本棚', ['タンス']), '本棚');
  assert.equal(m.uniqueName('本棚', ['本棚']), '本棚 2');
  assert.equal(m.uniqueName('本棚', ['本棚', '本棚 2']), '本棚 3');
  assert.equal(m.uniqueName('本棚 2', ['本棚', '本棚 2']), '本棚 3');
});

test('validateFurniture', () => {
  for (const f of FURNITURE) assert.deepEqual(m.validateFurniture(f), [], f.id);
  const ok = m.createFurniture('chest');
  assert.deepEqual(m.validateFurniture({ ...ok, name: '  ' }), ['名前を入力してください']);
  assert.deepEqual(m.validateFurniture({ ...ok, width: 4 }), ['幅は5〜600cmの範囲で入力してください']);
  assert.deepEqual(m.validateFurniture({ ...ok, depth: 601 }), ['奥行きは5〜600cmの範囲で入力してください']);
  assert.deepEqual(m.validateFurniture({ ...ok, height: NaN }), ['高さを数字で入力してください']);
  assert.deepEqual(m.validateFurniture({ ...ok, color: 'red' }), ['色の値が正しくありません']);
  const allVoid = m.setRowKind(m.setRowCount(ok.layout, 1), 0, 'void');
  assert.deepEqual(m.validateFurniture({ ...ok, layout: allVoid }), ['引き出しや棚など、物をしまえる区画を1つ以上作ってください']);
  assert.deepEqual(m.validateFurniture({ ...ok, layout: { rows: [] } }), ['段を1つ以上作ってください']);
  const dup = { rows: [{ h: 1, cells: [{ id: 'a', kind: 'shelf', w: 1 }, { id: 'a', kind: 'shelf', w: 1 }] }] };
  assert.deepEqual(m.validateFurniture({ ...ok, layout: dup }), ['区画のIDが正しくありません']);
  const many = m.setRowCount(ok.layout, 12);
  assert.deepEqual(m.validateFurniture({ ...ok, layout: many, height: 40 }),
    ['区画が小さすぎます。段や区画を減らすか、家具を大きくしてください']);
  assert.deepEqual(m.validateFurniture({ ...ok, layout: { rows: Array(13).fill(ok.layout.rows[1]).map((r, i) => ({ ...r, cells: [{ id: `x${i}`, kind: 'drawer', w: 1 }] })) }, height: 600 }),
    ['段は12段までにしてください']);
  assert.ok(m.validateFurniture(null).length === 1);
});

test('validateRoom and validateItem', () => {
  assert.deepEqual(m.validateRoom(ROOM), []);
  assert.deepEqual(m.validateRoom(m.defaultRoom()), []);
  assert.deepEqual(m.validateRoom({ ...ROOM, width: 20 }), ['横幅は50〜2000cmの範囲で入力してください']);
  assert.deepEqual(m.validateRoom({ ...ROOM, height: 'x' }), ['天井の高さを数字で入力してください']);
  assert.deepEqual(m.validateRoom({ ...ROOM, floor: 'marble' }), ['床の種類が正しくありません']);
  assert.deepEqual(m.validateRoom({ ...ROOM, name: '' }), ['部屋の名前を入力してください']);
  assert.deepEqual(m.validateItem({ name: '靴下', note: '' }), []);
  assert.deepEqual(m.validateItem({ name: ' ' }), ['名前を入力してください']);
  assert.deepEqual(m.validateItem({ name: 'あ'.repeat(61) }), ['名前は60文字以内にしてください']);
  assert.deepEqual(m.validateItem({ name: 'a', note: 'x'.repeat(201) }), ['メモは200文字以内にしてください']);
});

test('layout helpers are immutable, keep ids and mint fresh ones', () => {
  const base = frozenClone(byId['f-chest'].layout);
  const ids = m.layoutCellIds(base);
  const check = (next) => {
    assert.notEqual(next, base);
    const all = m.layoutCellIds(next);
    assert.equal(new Set(all).size, all.length, 'unique ids');
    return next;
  };

  const more = check(m.setRowCount(base, 6));
  assert.equal(more.rows.length, 6);
  assert.deepEqual(m.layoutCellIds(more).slice(0, ids.length), ids, 'existing ids kept');
  assert.deepEqual(more.rows[5].cells.map((c) => c.kind), ['drawer']);
  const fewer = check(m.setRowCount(base, 2));
  assert.deepEqual(m.layoutCellIds(fewer), ['ch1l', 'ch1r', 'ch2']);
  assert.equal(m.setRowCount(base, 0).rows.length, 1);
  assert.equal(m.setRowCount(base, 99).rows.length, m.LIMITS.maxRows);

  const cols = check(m.setRowColumns(base, 1, 3));
  assert.equal(cols.rows[1].cells[0].id, 'ch2');
  assert.equal(cols.rows[1].cells.length, 3);
  assert.equal(m.setRowCells, m.setRowColumns);
  assert.deepEqual(m.setRowColumns(base, 0, 1).rows[0].cells.map((c) => c.id), ['ch1l']);
  assert.equal(m.setRowColumns(base, 0, 50).rows[0].cells.length, m.LIMITS.maxCols);

  assert.ok(check(m.setRowKind(base, 1, 'door')).rows[1].cells.every((c) => c.kind === 'door'));
  assert.deepEqual(m.setRowKind(base, 1, 'bogus').rows[1].cells.map((c) => c.kind), ['drawer']);
  assert.equal(m.findCell({ ...byId['f-chest'], layout: m.setCellKind(base, 'ch3', 'shelf') }, 'ch3').kind, 'shelf');

  const labelled = m.setCellLabel(base, 'ch2', '  靴下の段 ');
  assert.equal(labelled.rows[1].cells[0].label, '靴下の段');
  assert.equal('label' in m.setCellLabel(labelled, 'ch2', '').rows[1].cells[0], false, 'empty label → automatic');
  assert.equal(m.setCellLabel(base, 'ch2', 'あ'.repeat(40)).rows[1].cells[0].label.length, m.LIMITS.labelMax);

  assert.equal(m.setRowHeight(base, 0, 2).rows[0].h, 2);
  assert.equal(m.setRowHeight(base, 0, -5).rows[0].h, 1, 'invalid → 1');
  assert.equal(m.setRowHeight(base, 0, 1000).rows[0].h, m.LIMITS.weightMax);
  assert.equal(m.setCellWidth(base, 'ch1l', 3).rows[0].cells[0].w, 3);

  assert.deepEqual(m.layoutCellIds(m.moveRow(base, 0, 3)), ['ch2', 'ch3', 'ch4', 'ch1l', 'ch1r']);
  assert.deepEqual(m.layoutCellIds(m.moveRow(base, 3, -4)), ['ch4', 'ch1l', 'ch1r', 'ch2', 'ch3']);

  assert.deepEqual(m.layoutCellIds(m.removeRow(base, 1)), ['ch1l', 'ch1r', 'ch3', 'ch4']);
  const one = m.setRowCount(base, 1);
  assert.equal(m.removeRow(one, 0).rows.length, 1, 'the last row stays');

  const ins = check(m.insertRow(base, 0));
  assert.equal(ins.rows.length, 5);
  assert.deepEqual(ins.rows[0].cells.map((c) => c.kind), ['drawer', 'drawer'], 'copies the row it pushes down');
  assert.deepEqual(m.layoutCellIds(ins).slice(2), ids);
  const shelfRow = m.insertRow(base, 99, { kind: 'shelf', cols: 3, h: 0.5 });
  assert.deepEqual(shelfRow.rows[4].cells.map((c) => c.kind), ['shelf', 'shelf', 'shelf']);
  assert.equal(shelfRow.rows[4].h, 0.5);
  assert.deepEqual(m.insertRow(base, 1, { kinds: ['door', 'void'], w: [2, 1] }).rows[1].cells.map((c) => [c.kind, c.w]),
    [['door', 2], ['void', 1]]);
  assert.equal(m.insertRow(base, 1, { h: 2 }).rows[1].cells.length, 1, 'h-only template still copies the neighbour');
  assert.equal(m.insertRow(m.setRowCount(base, 12), 0).rows.length, 12, 'max rows respected');

  assert.deepEqual(m.layoutCellIds(m.removeCell(base, 'ch1r')), ['ch1l', 'ch2', 'ch3', 'ch4']);
  assert.deepEqual(m.layoutCellIds(m.removeCell(base, 'ch2')), ['ch1l', 'ch1r', 'ch3', 'ch4'], 'emptied row disappears');

  assert.deepEqual(m.removedCellIds(base, m.removeRow(base, 0)), ['ch1l', 'ch1r']);
  assert.deepEqual(m.removedCellIds(base, base), []);
  assert.equal(m.rowKind(base.rows[0]), 'drawer');
  assert.equal(m.rowKind(byId['f-desk'].layout.rows[1]), 'mixed');

  const cloned = m.cloneLayoutWithNewIds(base);
  assert.equal(cloned.rows.length, base.rows.length);
  assert.equal(m.layoutCellIds(cloned).filter((id) => ids.includes(id)).length, 0);
  assert.deepEqual(m.layoutCellIds(base), ids, 'input untouched');
});

test('normalizeLayout repairs bad data and keeps unknown fields', () => {
  const fixed = m.normalizeLayout({
    v: 2,
    rows: [{ h: 0, extra: true, cells: [{ id: 'a', kind: 'x', w: -1, label: '  ' }, { id: 'a', kind: 'door' }, { kind: 'shelf' }] }, { cells: [] }],
  });
  assert.equal(fixed.v, 2);
  assert.equal(fixed.rows.length, 1);
  assert.equal(fixed.rows[0].extra, true);
  const [a, b, c] = fixed.rows[0].cells;
  assert.equal(a.id, 'a');
  assert.equal(a.kind, 'shelf');
  assert.equal(a.w, 1);
  assert.equal('label' in a, false);
  assert.notEqual(b.id, 'a');
  assert.ok(c.id);
  assert.equal(fixed.rows[0].h, 1);
  assert.equal(m.normalizeLayout(null).rows.length, 1);
  assert.equal(m.normalizeLayout({ rows: [{ cells: [{ id: '_total', kind: 'shelf', w: 1 }] }] }).rows[0].cells[0].id === '_total', false);
});

test('fitsRoom and minRoomSize use the turned footprint', () => {
  const room = { width: 360, depth: 270 };
  const bed = { width: 195, depth: 95, rotation: 0 };
  assert.equal(m.fitsRoom(bed, room), true);
  assert.equal(m.fitsRoom({ ...bed, width: 361 }, room), false);
  assert.equal(m.fitsRoom({ ...bed, width: 300, rotation: 90 }, room), false, 'turned, the width runs along the depth');
  assert.equal(m.fitsRoom({ ...bed, width: 300, rotation: 0 }, room), true);
  const min = m.minRoomSize([{ id: 'a', width: 195, depth: 95, rotation: 0 }, { id: 'b', width: 90, depth: 45, rotation: 90 }]);
  assert.deepEqual([min.width, min.depth, min.wide.id, min.deep.id], [195, 95, 'a', 'a']);
  const tall = m.minRoomSize([{ id: 'c', width: 120, depth: 60, rotation: 90 }]);
  assert.deepEqual([tall.width, tall.depth], [60, 120]);
  assert.deepEqual(m.minRoomSize([]), { width: 0, depth: 0, wide: null, deep: null });
});

test('rotateInRoom keeps a side that was against a wall there', () => {
  const room = { width: 360, depth: 270 };
  let f = { ...byId['f-chest'], x: 45, z: -112.5, rotation: 0 }; // 90×45, back against the back wall
  const seen = [];
  for (let i = 0; i < 4; i += 1) {
    const rotation = m.normalizeDeg(f.rotation + 90);
    f = { ...f, rotation, ...m.rotateInRoom(f, room, rotation) };
    seen.push([f.x, f.z]);
    assert.equal(m.footprint(f).z0, -135, `turn ${i + 1}: still against the back wall`);
  }
  assert.deepEqual(seen.at(-1), [45, -112.5], 'four quarter turns bring it back');
  const corner = { width: 90, depth: 45, x: -135, z: 112.5, rotation: 0 }; // front-left corner
  const p = m.rotateInRoom(corner, room, 90);
  const fp = m.footprint({ ...corner, ...p, rotation: 90 });
  assert.deepEqual([fp.x0, fp.z1], [-180, 135], 'a corner piece stays in its corner');
  const free = { width: 90, depth: 45, x: 0, z: 0, rotation: 0 };
  assert.deepEqual(m.rotateInRoom(free, room, 90), { x: 0, z: 0 }, 'away from the walls it turns about its centre');
});

test('normalizeRecord repairs stored documents so every screen can show them', () => {
  const room = m.normalizeRecord('rooms', { name: 7, width: -100, depth: 'abc', height: '250', floor: 'toString', wall: 'red', extra: 1 });
  assert.deepEqual(room, { name: '7', width: 50, depth: 270, height: 250, floor: 'oak', wall: '#e6e3dc', order: 0, extra: 1, createdAt: 0, updatedAt: 0 });
  const f = m.normalizeRecord('furniture', { name: null, type: 'piano', x: null, z: 'a', rotation: 'abc', width: -50, depth: 0, height: 'tall', color: 'url(x)', layout: { rows: 'nope' } });
  assert.deepEqual([f.name, f.type, f.x, f.z, f.rotation, f.width, f.depth, f.height, f.color], ['', 'custom', 0, 0, 0, 5, 5, 90, '#c8a27c']);
  assert.deepEqual(f.layout, { rows: 'nope' }, 'layouts are left to the geometry and the editor');
  const item = m.normalizeRecord('items', { name: 42, note: { a: 1 }, roomId: '', furnitureId: 5, photo: '../../index.html', createdAt: 'yesterday', sample: true });
  assert.deepEqual(item, { name: '42', note: '', roomId: null, furnitureId: null, cellId: null, photo: null, status: null, lentTo: '', statusSince: 0, createdAt: 0, updatedAt: 0, sample: true });
  assert.equal(m.normalizeRecord('items', { photo: '0123456789abcdef0123456789abcdef' }).photo, '0123456789abcdef0123456789abcdef');
  const good = { name: 'タンス', type: 'chest', roomId: 'r', restsOn: null, restsIn: null, x: 10, y: 0, z: -5, rotation: 90, width: 90, depth: 45, height: 110, color: '#8b5e3c', createdAt: 1, updatedAt: 2 };
  assert.deepEqual(m.normalizeRecord('furniture', good), good, 'valid records come back unchanged');
  const { restsOn: _restsOn, restsIn: _restsIn, y: _y, ...older } = good;
  assert.deepEqual(m.normalizeRecord('furniture', older), good, 'a record from before restsOn / restsIn / y stands on the floor');
  assert.deepEqual(m.normalizeRecord('rooms', null).width, 360);
});
