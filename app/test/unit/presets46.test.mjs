// Design 2026-11-05 (部屋の家具を増やす 第1弾) model: the 22 new presets (24 → 46), the desk wagon's sizes, the 宮棚 as a
// bed part, wall pieces, and the new boxes in real compartments.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as m from '../../js/model.js';
import { OLD68 } from './keys-lib.mjs';

const EPS = 1e-9;
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} ≉ ${b}`);
const near = (actual, expected, msg) => {
  assert.equal(actual.length, expected.length, msg);
  actual.forEach((v, i) => close(v, expected[i], `${msg ?? ''} [${i}]`));
};
const boxOf = (p) => [p.x0, p.x1, p.y0, p.y1, p.z0, p.z1];
const stripIds = (layout) => JSON.parse(JSON.stringify(layout, (k, v) => (k === 'id' ? undefined : v)));
const ALL = ['drawer', 'shelf', 'door', 'slide', 'hang', 'void'];

const OLD = [
  'flatdesk', 'desk', 'desk2', 'studydesk', 'ldesk', 'rackdesk', 'bed', 'chestbed', 'slatbed', 'loftbed',
  'bookshelf', 'colorbox', 'cubeshelf', 'steelrack', 'hangerrack', 'chest', 'wardrobe', 'cabinet', 'wallunit',
  'closet', 'lidbox', 'basket', 'drawercase', 'custom',
];
const NEW = [
  'wagondesk', 'deskwagon', 'dresser', 'liftbed', 'miyabed', 'pipebed', 'bunkbed', 'doorshelf', 'slimshelf',
  'glasscase', 'shelfwagon', 'wallshelf', 'lowchest', 'highchest', 'tallchest', 'nightstand', 'storagebench',
  'clothcase', 'longcase', 'lettercase', 'openbox', 'filebox',
];
// Round 1's part of the catalog; design 2026-11-06 adds 22 more after these.
const ROUND1 = new Set([...OLD, ...NEW]);

// Every cell inside its part's box, every part inside the piece, no two cells of a part overlapping.
function checkNesting(f, label) {
  const W = f.width, H = f.height, D = f.depth;
  const parts = m.furnitureParts(f);
  assert.ok(parts.length >= 1, label);
  for (const p of parts) {
    assert.ok(p.x0 >= -W / 2 - EPS && p.x1 <= W / 2 + EPS && p.y0 >= -EPS && p.y1 <= H + EPS
      && p.z0 >= -D / 2 - EPS && p.z1 <= D / 2 + EPS, `${label}: ${p.role} inside the piece`);
    assert.ok(p.x0 <= p.x1 && p.y0 <= p.y1 && p.z0 <= p.z1, `${label}: ${p.role} not inverted`);
  }
  const cells = m.computeCells(f);
  for (const c of cells) {
    const p = parts.find((q) => q.key === c.part);
    assert.ok(p, `${label}: ${c.id} belongs to a part`);
    assert.equal(c.partRole, p.role);
    assert.ok(c.x0 >= p.x0 - EPS && c.x1 <= p.x1 + EPS && c.y0 >= p.y0 - EPS && c.y1 <= p.y1 + EPS
      && c.z0 >= p.z0 - EPS && c.z1 <= p.z1 + EPS, `${label}: ${c.label} inside ${p.role}`);
    assert.ok(c.x1 > c.x0 && c.y1 > c.y0 && c.depth > 0, `${label}: ${c.label} has a size`);
  }
  for (const p of parts) {
    const pc = cells.filter((c) => c.part === p.key);
    for (let i = 0; i < pc.length; i++) {
      for (let j = i + 1; j < pc.length; j++) {
        const a = pc[i], b = pc[j];
        const apart = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) <= EPS || Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) <= EPS;
        assert.ok(apart, `${label}: ${a.label} and ${b.label} overlap`);
      }
    }
  }
}

// The cells of every part fill it exactly: its frame at the edges, dividers between rows and between cells, row
// heights and cell widths in proportion to the stored weights, the depth less the back, fronts at the part's front.
function checkFill(f, label) {
  const cells = m.computeCells(f);
  for (const p of m.furnitureParts(f)) {
    const at = `${label} ${p.role}`;
    const pc = cells.filter((c) => c.part === p.key);
    assert.equal(pc.length, p.rows.reduce((s, r) => s + r.cells.length, 0), `${at}: a cell for each stored cell`);
    const sumH = p.rows.reduce((s, r) => s + r.h, 0);
    const availH = (p.y1 - p.m.top) - (p.y0 + p.m.bottom) - (p.rows.length - 1) * p.m.divider;
    let y1 = p.y1 - p.m.top;
    p.rows.forEach((row, ri) => {
      const rc = pc.filter((c) => c.row === ri);
      const h = (availH * row.h) / sumH;
      const sumW = row.cells.reduce((s, c) => s + c.w, 0);
      const availW = (p.x1 - p.m.right) - (p.x0 + p.m.left) - (row.cells.length - 1) * p.m.divider;
      let x0 = p.x0 + p.m.left;
      row.cells.forEach((cell, ci) => {
        const c = rc[ci];
        assert.equal(c.id, cell.id, `${at}: row ${ri} cell ${ci}`);
        close(c.y1, y1, `${at}: ${c.label} top`);
        close(c.y1 - c.y0, h, `${at}: ${c.label} height`);
        close(c.x0, x0, `${at}: ${c.label} left`);
        close(c.x1 - c.x0, (availW * cell.w) / sumW, `${at}: ${c.label} width`);
        close(c.depth, p.z1 - p.z0 - p.m.back, `${at}: ${c.label} depth`);
        close(c.z1, p.z1, `${at}: ${c.label} front`);
        x0 = c.x1 + p.m.divider;
      });
      close(x0 - p.m.divider, p.x1 - p.m.right, `${at}: row ${ri} reaches the right side`);
      y1 -= h + p.m.divider;
    });
    close(y1 + p.m.divider, p.y0 + p.m.bottom, `${at}: the bottom row stands on the bottom board`);
  }
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------------------------------ catalog (§1)

const DESK_WORDS = ['机', 'つくえ', 'デスク', 'ワークデスク'];
const SHELF_WORDS = ['棚', 'たな', 'ラック', 'シェルフ'];
const CLOTHES_WORDS = ['衣装', '洋服', '服', 'ふく'];
const BOX_WORDS = ['箱', 'はこ', 'ボックス', '収納ボックス', 'ケース'];
const BED_WORDS = ['ベッド', '寝台'];

test('catalog: 46 presets, each new one after the old ones of its category, in the order of design §1', () => {
  assert.deepEqual([...m.PRESET_KEYS.slice(0, 46)].sort(), [...OLD, ...NEW].sort());
  // Rounds 0–2 (the first 68 keys); design 2026-11-12's 20 follow them, each in its own category (presets88).
  assert.equal(m.PRESET_KEYS.length, 93);   // + ハンガーラックの形 (design 2026-11-18)
  assert.deepEqual(m.PRESET_KEYS.slice(0, 68), OLD68);
  const keysOf = (cat) => OLD68.filter((k) => m.PRESETS[k].category === cat);
  const byType = m.CATEGORIES.filter((c) => !c.place);   // design 2026-11-06 §2.1: the categories by place come after
  const counts = Object.fromEntries(byType.map((c) => [c.key, keysOf(c.key).length]));
  assert.deepEqual(counts, { desk: 9, bed: 8, shelf: 10, storage: 10, small: 8, other: 1 });
  for (const { key } of byType) {
    const keys = keysOf(key);
    const old = OLD.filter((k) => m.PRESETS[k].category === key);
    assert.deepEqual(keys, [...old, ...NEW.filter((k) => m.PRESETS[k].category === key)], key);
  }
  // Each category is one block of the catalog, in CATEGORIES order.
  const cats = OLD68.map((k) => m.PRESETS[k].category);
  assert.deepEqual(cats.filter((c, i) => i === 0 || c !== cats[i - 1]), m.CATEGORIES.map((c) => c.key));
  assert.ok(Object.isFrozen(m.PRESET_KEYS) && Object.isFrozen(m.PRESETS.wallshelf) && Object.isFrozen(m.PRESETS.liftbed.defaults.blocks));
});

test('the new presets: sizes, names and keywords of design §1', () => {
  const sizes = {
    wagondesk: ['デスク', 132, 58, 76], deskwagon: ['ワゴン', 36, 58, 76], dresser: ['ドレッサー', 45, 41, 46],
    liftbed: ['ベッド', 212, 120, 80], miyabed: ['ベッド', 232, 100, 73.5], pipebed: ['ベッド', 202, 98, 45],
    bunkbed: ['二段ベッド', 208, 106, 148], doorshelf: ['本棚', 80, 30, 180], slimshelf: ['本棚', 90, 17, 180],
    glasscase: ['コレクションケース', 78, 40, 180], shelfwagon: ['ワゴン', 45, 30, 71.5], wallshelf: ['壁の棚', 44, 15.5, 19],
    lowchest: ['チェスト', 75, 40, 80], highchest: ['チェスト', 99, 42, 131], tallchest: ['チェスト', 44, 40, 175],
    nightstand: ['ナイトテーブル', 45, 35, 55], storagebench: ['ベンチ', 76, 38, 38], clothcase: ['衣装ケース', 34, 44.5, 30],
    longcase: ['衣装ケース', 40, 65, 24], lettercase: ['書類ケース', 27.6, 33.5, 25.2], openbox: ['収納ボックス', 38.5, 26.4, 23.6],
    filebox: ['ファイルボックス', 10, 27.6, 31.8],
  };
  assert.deepEqual(Object.keys(sizes), NEW);
  for (const [key, [name, w, d, h]] of Object.entries(sizes)) {
    const f = m.createFurniture(key);
    assert.deepEqual([f.name, f.width, f.depth, f.height], [name, w, d, h], key);
  }
  const keywords = {
    wagondesk: [...DESK_WORDS, 'ワゴン', 'キャスター', 'パソコンデスク'],
    deskwagon: ['ワゴン', 'デスクワゴン', 'キャスター', '袖机', '引き出し', 'ひきだし'],
    dresser: ['ドレッサー', '鏡', 'かがみ', '化粧台', 'けしょうだい', 'メイク', 'ミラー'],
    liftbed: [...BED_WORDS, '跳ね上げ', 'はねあげ', '収納ベッド', '棚付き', '宮棚'],
    miyabed: [...BED_WORDS, '宮棚', 'みやだな', '宮付き', 'パイプベッド', 'ヘッドボード'],
    pipebed: [...BED_WORDS, 'パイプ', 'パイプベッド', '金属'],
    bunkbed: [...BED_WORDS, '二段ベッド', '2段ベッド', 'にだん', '子ども', 'はしご', '子供', 'こども', 'キッズ'],
    doorshelf: [...SHELF_WORDS, '本棚', 'ほんだな', '本', '扉', '書棚'],
    slimshelf: [...SHELF_WORDS, '本棚', 'ほんだな', '薄型', 'コミック', '文庫', 'マンガ'],
    glasscase: [...SHELF_WORDS, 'コレクション', 'ガラス', 'ショーケース', '飾り棚', 'かざりだな', 'フィギュア'],
    shelfwagon: [...SHELF_WORDS, 'ワゴン', 'キャスター', 'キッチンワゴン'],
    wallshelf: [...SHELF_WORDS, '壁', 'かべ', '壁付け', 'ウォールシェルフ', '吊り棚'],
    lowchest: [...CLOTHES_WORDS, 'チェスト', 'ローチェスト', 'たんす', '引き出し', 'ひきだし'],
    highchest: [...CLOTHES_WORDS, 'チェスト', 'ハイチェスト', 'たんす', '引き出し', 'ひきだし'],
    tallchest: ['チェスト', 'すき間', '隙間', 'すきま', 'スリム', '引き出し', '棚'],
    nightstand: ['ナイトテーブル', 'サイドテーブル', 'ベッドサイド', '引き出し', '棚'],
    storagebench: ['ベンチ', '収納ベンチ', 'スツール', 'いす', 'ふた', '蓋'],
    clothcase: [...BOX_WORDS, ...CLOTHES_WORDS, '衣装ケース', 'いしょうケース', '引き出し', 'クローゼット'],
    longcase: [...BOX_WORDS, ...CLOTHES_WORDS, '衣装ケース', 'いしょうケース', '押入れ', '押し入れ', '押入', 'おしいれ'],
    lettercase: [...BOX_WORDS, '書類', 'しょるい', 'レターケース', 'A4', '引き出し', '文具'],
    openbox: [...BOX_WORDS, 'インボックス', 'ふたなし', 'カラーボックス'],
    filebox: [...BOX_WORDS, 'ファイル', 'ファイルボックス', 'A4', '書類', 'しょるい'],
  };
  for (const [key, words] of Object.entries(keywords)) assert.deepEqual(m.PRESETS[key].keywords, words, key);
  // The new keywords feed searchPresets as they are. Round 1's presets keep their order; design 2026-11-06's
  // presets also match some words (ワゴン, キャスター, 壁, ガラス, チェスト, すきま), so those compare round 1's part —
  // and so do the words design 2026-11-12's presets match (宮棚, 押し入れ, ほんだな, おしいれ, いしょう, 棚).
  const round1 = (q) => m.searchPresets(q).filter((k) => ROUND1.has(k));
  assert.deepEqual(round1('宮棚'), ['miyabed', 'liftbed']);
  assert.deepEqual(m.searchPresets('みやだな'), ['miyabed']);
  assert.deepEqual(round1('ワゴン'), ['wagondesk', 'deskwagon', 'shelfwagon', 'studydesk']);
  assert.deepEqual(round1('キャスター'), ['wagondesk', 'deskwagon', 'shelfwagon']);
  assert.deepEqual(round1('壁'), ['wallshelf', 'wallunit']);
  assert.deepEqual(m.searchPresets('A4'), ['lettercase', 'filebox']);
  assert.deepEqual(round1('押し入れ'), ['closet', 'longcase']);
  assert.deepEqual(m.searchPresets('二段'), ['bunkbed']);
  assert.deepEqual(round1('ガラス'), ['glasscase']);
  assert.deepEqual(round1('チェスト'), ['chestbed', 'lowchest', 'highchest', 'tallchest', 'chest']);
  // Readings in hiragana, as the iPhone searches while a word is still being typed (the old presets carry theirs).
  assert.deepEqual(round1('ほんだな'), ['bookshelf', 'doorshelf', 'slimshelf']);
  assert.deepEqual(round1('おしいれ'), ['closet', 'longcase']);
  assert.deepEqual(round1('すきま'), ['tallchest']);
  assert.deepEqual(m.searchPresets('しょるい'), ['lettercase', 'filebox']);
  assert.deepEqual(m.searchPresets('けしょうだい'), ['dresser']);
  assert.deepEqual(m.searchPresets('かざりだな'), ['glasscase']);
  assert.deepEqual(round1('いしょう'), ['clothcase', 'longcase']);
  assert.deepEqual(round1('いしょうけーす'), ['clothcase', 'longcase']);
  // A label holding a word of its own category comes before one that only holds it: 本棚 before 宮棚付きベッド.
  assert.deepEqual(round1('棚').slice(0, 5), ['bookshelf', 'doorshelf', 'slimshelf', 'wallshelf', 'miyabed']);
});

test('every new preset: valid, its ids unique, its cells filling its parts exactly', () => {
  for (const key of NEW) {
    const f = m.createFurniture(key);
    assert.deepEqual(m.validateFurniture(f), [], key);
    assert.ok(m.storageCells(f).length >= 1, key);
    const ids = m.layoutCellIds(f.layout);
    assert.equal(new Set(ids).size, ids.length, `${key} ids unique across parts`);
    assert.deepEqual(m.computeCells(f).map((c) => c.id).sort(), [...ids].sort(), `${key} computeCells covers every part`);
    assert.deepEqual(m.normalizeLayout(f.layout), f.layout, `${key} already normalized`);
    checkNesting(f, key);
    checkFill(f, key);
  }
  // The old presets fill theirs exactly too (the 宮棚 changes nothing for them).
  for (const key of OLD) checkFill(m.createFurniture(key), key);
});

test('kindsFor: the new styles, and the 宮棚 part of a parts bed', () => {
  const expect = {
    wagondesk: ALL, deskwagon: ['drawer', 'shelf', 'door', 'void'], shelfwagon: ['drawer', 'shelf', 'door', 'void'],
    dresser: ['lid', 'drawer', 'shelf', 'door', 'void'], liftbed: ['lid', 'void'], miyabed: ['shelf', 'void'],
    pipebed: ['shelf', 'void'], bunkbed: ['shelf', 'void'], openbox: ['shelf'], filebox: ['shelf'],
    storagebench: ['lid', 'shelf'], clothcase: ['drawer', 'shelf'], longcase: ['drawer', 'shelf'], lettercase: ['drawer', 'shelf'],
    doorshelf: ALL, slimshelf: ALL, glasscase: ALL, wallshelf: ALL, lowchest: ALL, highchest: ALL, tallchest: ALL, nightstand: ALL,
  };
  assert.deepEqual(Object.keys(expect).sort(), [...NEW].sort());
  for (const [type, kinds] of Object.entries(expect)) {
    assert.deepEqual(m.kindsFor({ type }), kinds, type);
    assert.deepEqual(m.kindsFor(m.createFurniture(type)), kinds, `${type} piece`);
    assert.deepEqual(m.kindsFor(m.createFurniture(type), 'main'), kinds, `${type} main`);
  }
  for (const type of ['liftbed', 'miyabed']) {
    const f = m.createFurniture(type);
    const key = f.layout.blocks[0].id;
    assert.deepEqual(m.kindsFor(f, key), ['shelf', 'void'], `${type} 宮棚`);
    assert.deepEqual(m.kindsFor(m.partFurniture(f, key)), ['shelf', 'void'], `${type} 宮棚 view`);
    assert.deepEqual(m.kindsFor(m.partFurniture(f, 'main')), expect[type], `${type} main view`);
    assert.deepEqual(m.kindsFor(f, 'b-nothing'), expect[type], `${type}: an unknown part key is the style's list`);
  }
  // A plain bed with a 宮棚 put on: its 宮棚 offers shelf / void, the bed itself what style bed offers.
  const bed = m.createFurniture('bed');
  const res = m.applyBedPart(bed, { part: 'miya', on: true });
  const withMiya = { ...bed, ...res.patch };
  assert.deepEqual(m.kindsFor(withMiya, withMiya.layout.blocks[0].id), ['shelf', 'void']);
  assert.deepEqual(m.kindsFor(withMiya), ALL);
});

// ------------------------------------------------------------------------------- fit rule (§2.1)

test('fit rule: the new bed styles keep their under-bed space, every other style one half-rule scale', () => {
  const cellsOf = (f) => m.computeCells(f).map((c) => [c.label, c.y0, c.y1]);
  const bunk = m.createFurniture('bunkbed');
  assert.deepEqual(cellsOf(bunk), [['ベッド下', 0, 28]], '二段ベッド: H 148, top 120 kept');
  assert.equal(m.frameMetrics(bunk).side, 5, 'the sides are not shrunk by the tall top');
  const lift = m.createFurniture('liftbed');
  const lids = m.computeCells(lift).filter((c) => c.partRole === 'main');
  assert.deepEqual(lids.map((c) => [c.label, c.kind, c.y0, c.y1]), [['足側', 'lid', 2, 38], ['頭側', 'lid', 2, 38]],
    '跳ね上げ式ベッド: deck 22 over its 60 cm main part (宮棚 h 20 on H 80)');
  assert.deepEqual(cellsOf(m.createFurniture('pipebed')), [['ベッド下', 0, 28]], 'パイプベッド: H 45, top 17');
  const miya = m.computeCells(m.createFurniture('miyabed'));
  assert.deepEqual(miya.map((c) => [c.label, c.partRole]), [['ベッド下', 'main'], ['宮棚', 'miya']]);
  near([miya[0].y0, miya[0].y1, miya[1].y0, miya[1].y1], [0, 34.5, 53, 71.7], '宮棚付きベッド: main 0–34.5, 宮棚 53–71.7');
  // Lower than its frame: only the vertical boards give way, and 8 cm stay under the bed.
  const low = m.createFurniture('bunkbed', { height: 100 });
  const [under] = m.computeCells(low);
  close(under.y1 - under.y0, 8, 'ベッド下 keeps 8 cm');
  const fm = m.frameMetrics(low);
  assert.deepEqual([fm.side, fm.back], [5, 1], 'sides and back as they are');
  close(fm.top, 92);
  // Every other style shrinks all its boards by one scale (the v1 rule, pinned), the three new bed styles per axis
  // (and design 2026-11-12's style lidbed: its four presets).
  const FREE = ['liftbed', 'pipebed', 'miyabed', 'bunkbed', 'floorbed', 'lidbed', 'longchestbed', 'tatamibed'];
  for (const key of m.PRESET_KEYS) {
    const p = m.PRESETS[key];
    const fm = m.frameMetrics(m.createFurniture(key, { width: 12, height: 12, depth: 6 }));
    const ratios = ['side', 'top', 'bottom', 'back', 'divider'].filter((k) => p.frame[k] > 0).map((k) => fm[k] / p.frame[k]);
    const one = ratios.every((r) => Math.abs(r - ratios[0]) < 1e-9);
    assert.equal(one, !FREE.includes(key), `${key}: ${ratios}`);
  }
});

// --------------------------------------------------------------------------- desk wagon sizes (§2.2)

const WAGON_DESK = {
  mode: 'parts', center: false, topH: 76, mainD: 58, pedestal: { left: null, right: null }, hutch: null,
  wagon: { side: 'right', n: 5 }, rack: null, wing: null,
};

// A desk part change that must succeed (validated, removed ids checked).
function wagon(f, change) {
  const res = m.applyDeskPart(f, { part: 'wagon', ...change });
  assert.ok(res.patch, `${JSON.stringify(change)} refused: ${res.errors}`);
  assert.deepEqual(res.errors, []);
  const next = m.deepFreeze({ ...f, ...res.patch });
  assert.deepEqual(m.validateFurniture(next), [], JSON.stringify(change));
  assert.deepEqual(res.removed, m.removedCellIds(f.layout, next.layout));
  const block = next.layout.blocks.find((b) => b.role === 'wagon');
  return { ...res, f: next, block, box: m.wagonBox(next) };
}

test('wagon sizes: the ワゴン付きデスク, sizes stored and drawn, deskSummary as it was', () => {
  const alex = m.deepFreeze({ id: 'f-a', ...m.createFurniture('wagondesk') });
  assert.deepEqual(m.wagonBox(alex), { w: 36, d: 53, h: 71 }, 'stored 36 / 53 / 71 fits unclamped');
  assert.deepEqual(m.deskSummary(alex), WAGON_DESK);
  assert.equal(m.wagonBox(m.createFurniture('desk')), null, 'no wagon');
  assert.equal(m.wagonBox(m.createFurniture('bookshelf')), null, 'not a desk');
  // Round trip, one size at a time, nothing else changes.
  let r = wagon(alex, { w: 30 });
  assert.deepEqual([r.block.w, r.block.d, r.block.h, r.note], [30, 53, 71, '']);
  assert.deepEqual(r.patch, { layout: r.f.layout }, 'the desk keeps its size');
  assert.deepEqual(r.removed, []);
  r = wagon(r.f, { d: 40 });
  r = wagon(r.f, { h: 50 });
  assert.deepEqual(r.box, { w: 30, d: 40, h: 50 });
  assert.deepEqual([r.block.w, r.block.d, r.block.h], [30, 40, 50]);
  assert.deepEqual(m.deskSummary(r.f), WAGON_DESK, 'deskSummary keeps its shape');
  assert.equal(r.block.rows.length, 5);
  assert.deepEqual(r.block.rows.flatMap((x) => x.cells.map((c) => c.id)), alex.layout.blocks[0].rows.flatMap((x) => x.cells.map((c) => c.id)),
    'cells kept');
  // 0.1 cm, numeric strings too; a value that is no number is left out.
  assert.equal(wagon(alex, { h: '65.25' }).block.h, 65.3);
  r = wagon(alex, { w: 36.04 });
  assert.deepEqual([r.block.w, r.note], [36, ''], 'rounded is not clamped');
  assert.deepEqual(wagon(alex, { w: 'abc' }).block, alex.layout.blocks[0]);
  // The side moves with its sizes.
  r = wagon(alex, { side: 'left' });
  assert.deepEqual([r.block.side, r.block.w, r.block.d, r.block.h], ['left', 36, 53, 71]);
  assert.deepEqual(r.box, { w: 36, d: 53, h: 71 });
  const part = m.furnitureParts(r.f).find((p) => p.role === 'wagon');
  near([part.x0, part.z1], [-63, 28], 'against the left leg, 1 cm behind the front');
  r = wagon(alex, { side: 'left', w: 50 });
  assert.deepEqual([r.block.side, r.block.w], ['left', 50]);
  // Its wagon holds all its storage (the main part is knee space only), so it cannot go.
  assert.deepEqual(m.applyDeskPart(alex, { part: 'wagon', side: null }).errors, ['引き出しや棚など、物をしまえる区画を1つ以上作ってください']);
  // Off and on again (学習机): a new wagon has no stored sizes (40 × 45 × 60 drawn as far as the knee space allows).
  const study = m.deepFreeze(m.createFurniture('studydesk'));
  r = wagon(study, { side: null });
  assert.equal(r.block, undefined);
  assert.equal(r.removed.length, 3);
  assert.equal(m.deskSummary(r.f).wagon, null);
  assert.equal(m.wagonBox(r.f), null);
  r = wagon(r.f, { side: 'right' });
  assert.deepEqual(['w', 'd', 'h'].map((k) => r.block[k]), [undefined, undefined, undefined]);
  assert.deepEqual(r.box, { w: 40, d: 45, h: 54.9 });
  assert.deepEqual(m.deskSummary(r.f).wagon, { side: 'right', n: 3 });
});

test('wagon sizes: kept within what the knee space holds and the rows need, with a note', () => {
  const alex = m.deepFreeze(m.createFurniture('wagondesk'));
  const cases = [
    [{ w: 200 }, 'w', 126, '入る大きさに合わせて、幅を126cmにしました'],
    [{ w: 5 }, 'w', 15, '入る大きさに合わせて、幅を15cmにしました'],
    [{ w: 0 }, 'w', 15, '入る大きさに合わせて、幅を15cmにしました'],
    [{ d: 10 }, 'd', 20, '入る大きさに合わせて、奥行きを20cmにしました'],
    [{ d: 60 }, 'd', 53, '入る大きさに合わせて、奥行きを53cmにしました'],
    [{ h: 80 }, 'h', 71, '入る大きさに合わせて、高さを71cmにしました'],
    // 5 drawers of weights .8 / 1 / 1 / 1 / 1.1: 28.3 cm would leave the first 2.9 cm, so it grows to 31.7.
    [{ h: 10 }, 'h', 31.7, '入る大きさに合わせて、高さを31.7cmにしました'],
    [{ h: 31.6 }, 'h', 31.7, '入る大きさに合わせて、高さを31.7cmにしました'],
    [{ h: 31.7 }, 'h', 31.7, ''],
  ];
  for (const [change, k, v, note] of cases) {
    const r = wagon(alex, change);
    assert.deepEqual([r.block[k], r.box[k], r.note], [v, v, note], JSON.stringify(change));
    assert.equal(r.block.rows.length, 5, 'rows are never dropped');
  }
  // A flat desk: the センター引き出し sets the knee space's top (56.94 − 2), the default size of a new wagon is drawn
  // within it and stays unstored.
  const flat = m.deepFreeze(m.createFurniture('flatdesk'));
  let r = wagon(flat, { side: 'left' });
  assert.deepEqual(['w', 'd', 'h'].map((k) => r.block[k]), [undefined, undefined, undefined], 'nothing stored');
  assert.deepEqual(r.box, { w: 40, d: 45, h: 54.9 });
  r = wagon(flat, { side: 'right', w: 10, d: 10, h: 10 });
  assert.deepEqual([r.block.w, r.block.d, r.block.h], [15, 20, 19.9], '3 drawers need 19.9 cm');
  assert.equal(r.note, '入る大きさに合わせて、幅を15cm、奥行きを20cm、高さを19.9cmにしました');
  r = wagon(flat, { side: 'left', h: 80 });
  assert.deepEqual([r.block.h, r.box.h, r.note], [54.9, 54.9, '入る大きさに合わせて、高さを54.9cmにしました']);
  // 学習机: its stored h 58 is drawn 54.9 and stays stored; more rows make the wagon taller instead of fewer rows.
  const study = m.deepFreeze(m.createFurniture('studydesk'));
  assert.deepEqual(m.wagonBox(study), { w: 40, d: 45, h: 54.9 });
  r = wagon(study, { n: 6, h: 20 });
  assert.deepEqual([r.block.rows.length, r.block.h, r.note], [6, 32.5, '入る大きさに合わせて、高さを32.5cmにしました']);
  r = wagon(study, { h: 20 });
  assert.deepEqual([r.block.h, r.note], [20, '']);
  // An oversize stored wagon is drawn clamped, and nothing rewrites it.
  const big = m.deepFreeze({
    ...flat,
    layout: { ...flat.layout, blocks: [{ id: 'bw', role: 'wagon', side: 'right', w: 500, d: 500, h: 500, rows: [{ h: 1, cells: [{ id: 'w1', kind: 'drawer', w: 1 }] }] }] },
  });
  assert.deepEqual(m.validateFurniture(big), []);
  assert.deepEqual(m.wagonBox(big), { w: 114, d: 55, h: 54.9 });
  assert.deepEqual(m.normalizeLayout(big.layout).blocks[0], big.layout.blocks[0]);
  r = wagon(big, { n: 2 });
  assert.deepEqual([r.block.w, r.block.d, r.block.h, r.block.rows.length], [500, 500, 500, 2], 'another change keeps them');
  assert.deepEqual(m.deskSummary(big).wagon, { side: 'right', n: 1 });
});

test('wagon sizes: random changes give a valid desk (sizes drawn as stored) or errors', () => {
  const rnd = mulberry(20261105);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const size = () => pick([undefined, undefined, undefined, -5, 0, 'x', '33.33', 10, 15, 25.55, 40, 60, 80, 200]);
  const desks = ['wagondesk', 'flatdesk', 'studydesk', 'desk', 'desk2', 'rackdesk'];
  const keys = Object.keys(WAGON_DESK);
  let f = null;
  let ok = 0;
  for (let i = 0; i < 400; i++) {
    if (i % 25 === 0) f = m.deepFreeze({ id: 'f-w', ...m.createFurniture(pick(desks)) });
    const change = { part: 'wagon', side: pick([undefined, 'left', 'right', 'right']), n: pick([undefined, undefined, 1, 3, 6]), w: size(), d: size(), h: size() };
    const res = m.applyDeskPart(f, change);
    if (!res.patch) {
      assert.ok(res.errors.length, JSON.stringify(change));
      continue;
    }
    ok += 1;
    const next = m.deepFreeze({ ...f, ...res.patch });
    assert.deepEqual(m.validateFurniture(next), [], JSON.stringify(change));
    assert.deepEqual(Object.keys(m.deskSummary(next)), keys);
    for (const k of ['width', 'depth', 'height']) assert.equal(next[k], f[k], 'a wagon never changes the desk');
    const block = next.layout.blocks.find((b) => b.role === 'wagon');
    const box = m.wagonBox(next);
    assert.equal(!!block, !!box);
    if (!block) continue;
    for (const k of ['w', 'd', 'h']) {
      const asked = typeof change[k] === 'number' || (typeof change[k] === 'string' && Number.isFinite(Number(change[k])));
      if (!asked) continue;
      assert.equal(block[k], Math.round(block[k] * 10) / 10, `${k} at 0.1 cm`);
      assert.equal(box[k], block[k], `${k} drawn as stored: ${JSON.stringify(change)}`);
      const word = `${{ w: '幅', d: '奥行き', h: '高さ' }[k]}を${m.formatCm(block[k])}cm`;
      assert.equal(res.note.includes(word), block[k] !== Math.round(Number(change[k]) * 10) / 10, `${JSON.stringify(change)}: ${res.note}`);
    }
    assert.ok(box.w >= 15 && box.d >= 20, JSON.stringify(box));
    f = next;
  }
  assert.ok(ok > 200, `${ok} changes went through`);
});

// --------------------------------------------------------------------------------------- 宮棚 (§2.3)

// A bed part change that must succeed (validated, removed ids checked); the input is frozen, so it is never mutated.
function miya(f, change) {
  const res = m.applyBedPart(m.deepFreeze(f), { part: 'miya', ...change });
  assert.ok(res.patch, `${JSON.stringify(change)} refused: ${res.errors}`);
  assert.deepEqual(res.errors, []);
  const next = m.deepFreeze({ ...f, ...res.patch });
  assert.deepEqual(m.validateFurniture(next), [], JSON.stringify(change));
  assert.deepEqual(res.removed, m.removedCellIds(f.layout, next.layout), 'removed = ids that disappear');
  return { ...res, f: next, block: (next.layout.blocks ?? []).find((b) => b.role === 'miya') };
}

test('宮棚 geometry: the bed itself and the 宮棚 at its head end, bedTop, partName', () => {
  const f = m.createFurniture('miyabed');
  assert.equal(m.isPartsBed(f), true);
  assert.equal(m.hasParts(f), true);
  assert.equal(m.isPartsDesk(f), false);
  const [main, shelf] = m.furnitureParts(f);
  assert.deepEqual([main.key, main.role, main.side, main.name], ['main', 'main', null, 'ベッド']);
  assert.deepEqual([shelf.key, shelf.role, shelf.side, shelf.name], [f.layout.blocks[0].id, 'miya', null, '宮棚']);
  near(boxOf(main), [-116, 86, 0, 51.5, -50, 50], 'the bed: W − d long, up to H − h');
  near(boxOf(shelf), [86, 116, 0, 73.5, -50, 50], 'the 宮棚: d long, floor to H');
  assert.deepEqual(shelf.m, { left: 1.2, right: 1.5, top: 1.8, bottom: 53, back: 1.5, divider: 1.5, side: 1.5 }, 'exact frame');
  assert.deepEqual(main.m, { left: 3, right: 3, top: 17, bottom: 0, back: 1, divider: 3, side: 3 }, 'the preset frame on the bed part');
  const cell = m.computeCells(f).find((c) => c.partRole === 'miya');
  assert.deepEqual([cell.label, cell.kind, cell.part], ['宮棚', 'shelf', shelf.key]);
  near([cell.x0, cell.x1, cell.y0, cell.y1, cell.z0, cell.z1, cell.depth], [87.2, 114.5, 53, 71.7, -48.5, 50, 98.5]);
  assert.equal(m.bedTop(f), 51.5, 'the mattress top is H − h');
  assert.equal(m.bedTop(m.createFurniture('liftbed')), 60);
  for (const k of ['bed', 'chestbed', 'slatbed', 'pipebed', 'loftbed', 'bunkbed']) {
    assert.equal(m.bedTop(m.createFurniture(k)), m.PRESETS[k].defaults.height, `${k}: H`);
    assert.equal(m.isPartsBed(m.createFurniture(k)), false, k);
  }
  assert.equal(m.partName('miya'), '宮棚');
  assert.equal(m.defaultCellLabel(0, 1, 0, 1, 'shelf', '宮棚'), '宮棚', 'an unlabelled 宮棚 cell is 宮棚');
  assert.equal(m.defaultCellLabel(0, 1, 1, 2, 'drawer', 'ベッド'), '右', 'the bed part gives its cells no prefix');
  assert.equal(m.defaultCellLabel(1, 2, 0, 1, 'drawer', 'ベッド'), '2段目');
  // A 宮棚 too big for the bed is drawn within 40 % of the length and 10 cm above the floor.
  const odd = { ...f, width: 60, height: 30, layout: { ...f.layout, blocks: [{ ...f.layout.blocks[0], d: 40, h: 40 }] } };
  const g = m.furnitureParts(odd)[1];
  near([g.x1 - g.x0, m.bedTop(odd)], [24, 10]);
  assert.deepEqual(m.bedSummary(odd), { miya: { d: 24, h: 20 } }, 'effective sizes');
});

test('bedSummary: null for what cannot have a 宮棚, else its effective size', () => {
  assert.deepEqual(m.bedSummary(m.createFurniture('liftbed')), { miya: { d: 16, h: 20 } });
  assert.deepEqual(m.bedSummary(m.createFurniture('miyabed')), { miya: { d: 30, h: 22 } });
  for (const k of ['bed', 'chestbed', 'slatbed', 'pipebed']) assert.deepEqual(m.bedSummary(m.createFurniture(k)), { miya: null }, k);
  for (const k of ['loftbed', 'bunkbed', 'desk', 'wagondesk', 'bookshelf', 'custom']) assert.equal(m.bedSummary(m.createFurniture(k)), null, k);
  const lift = m.createFurniture('liftbed');
  for (const p of m.furnitureParts(lift)) assert.equal(m.bedSummary(m.partFurniture(lift, p.key)), null, `view ${p.role}`);
  assert.equal(m.bedSummary(null), null);
  assert.equal(m.bedSummary('bed'), null);
  const sized = { ...lift, layout: { ...lift.layout, blocks: [{ ...lift.layout.blocks[0], d: 16.04, h: 19.96 }] } };
  assert.deepEqual(m.bedSummary(sized), { miya: { d: 16, h: 20 } }, 'rounded to 0.1');
});

test('applyBedPart: on and off move W and H by its size, the mattress stays as it is', () => {
  const bed = m.deepFreeze({ id: 'f-b', ...m.createFurniture('bed') });
  const on = miya(bed, { on: true });
  assert.deepEqual([on.patch.width, on.patch.height], [219, 67]);
  assert.deepEqual(Object.keys(on.patch).sort(), ['height', 'layout', 'width']);
  assert.equal(on.note, '宮棚を付けたので、幅を219cm・高さを67cmにしました');
  assert.deepEqual(on.removed, []);
  assert.match(on.block.id, /^b[a-z0-9]{8}$/);
  assert.deepEqual(stripIds(on.block), { role: 'miya', d: 24, h: 22, rows: [{ h: 1, cells: [{ kind: 'shelf', w: 1, label: '宮棚' }] }] });
  const miyaCell = on.block.rows[0].cells[0].id;
  assert.match(miyaCell, /^c[a-z0-9]{8}$/);
  assert.ok(!m.layoutCellIds(bed.layout).includes(miyaCell), 'a fresh cell id');
  assert.deepEqual(on.f.layout.rows, bed.layout.rows, 'the bed\'s own cells are kept');
  assert.deepEqual(m.bedSummary(on.f), { miya: { d: 24, h: 22 } });
  assert.equal(m.bedTop(on.f), 45, 'the mattress keeps its height');
  // The bed part is the bed as it was, moved 12 cm toward the foot end: the same cells, the same sizes.
  const before = m.computeCells(bed);
  const after = m.computeCells(on.f).filter((c) => c.partRole === 'main');
  assert.equal(after.length, before.length);
  after.forEach((c, i) => {
    near([c.x0, c.x1, c.y0, c.y1, c.z0, c.z1], [before[i].x0 - 12, before[i].x1 - 12, before[i].y0, before[i].y1, before[i].z0, before[i].z1], c.label);
    assert.equal(c.label, before[i].label);
  });
  const shelf = m.computeCells(on.f).find((c) => c.partRole === 'miya');
  near([shelf.x0, shelf.x1, shelf.y0, shelf.y1, shelf.depth], [86.7, 108, 46.5, 65.2, 93.5]);
  // On again: nothing to do.
  const again = miya(on.f, { on: true });
  assert.deepEqual([again.patch, again.note, again.removed], [{ layout: on.f.layout }, '', []]);
  // Off: back to the bed it was, with no blocks.
  const off = miya(on.f, { on: false });
  assert.deepEqual([off.patch.width, off.patch.height], [195, 45]);
  assert.equal(off.note, '宮棚を外したので、幅を195cm・高さを45cmにしました');
  assert.deepEqual(off.removed, [miyaCell]);
  assert.deepEqual(off.f.layout, bed.layout);
  assert.equal('blocks' in off.f.layout, false);
  assert.equal(m.isPartsBed(off.f), false);
  assert.deepEqual(m.bedSummary(off.f), { miya: null });
  const none = miya(bed, { on: false });
  assert.deepEqual([none.patch, none.note, none.removed], [{ layout: bed.layout }, '', []], 'off without one');
  // `on` left out: as it is.
  assert.deepEqual(miya(bed, {}).patch, { layout: bed.layout });
  assert.deepEqual(miya(on.f, {}).patch, { layout: on.f.layout });
  // Every bed style that takes one: on and off again give the bed back.
  for (const k of ['bed', 'chestbed', 'slatbed', 'pipebed']) {
    const f = m.deepFreeze(m.createFurniture(k));
    const r = miya(f, { on: true });
    assert.deepEqual([r.f.width, r.f.height, m.bedTop(r.f)], [f.width + 24, f.height + 22, f.height], k);
    checkNesting(r.f, k);
    checkFill(r.f, k);
    const back = miya(r.f, { on: false });
    assert.deepEqual([back.f.width, back.f.height, back.f.layout], [f.width, f.height, f.layout], k);
  }
  // The presets that come with one take it off and put it back on.
  for (const k of ['liftbed', 'miyabed']) {
    const f = m.deepFreeze(m.createFurniture(k));
    const { d, h } = m.bedSummary(f).miya;
    const r = miya(f, { on: false });
    assert.deepEqual([r.f.width, r.f.height, m.bedTop(r.f)], [f.width - d, f.height - h, m.bedTop(f)], k);
    assert.deepEqual(r.removed, [f.layout.blocks[0].rows[0].cells[0].id], k);
    assert.equal(miya(r.f, { on: true }).f.height, f.height - h + 22, `${k}: on again with the defaults`);
  }
  const liftOff = miya(m.createFurniture('liftbed'), { on: false });
  assert.equal(liftOff.note, '宮棚を外したので、幅を196cm・高さを60cmにしました');
  const miyaOff = miya(m.createFurniture('miyabed'), { on: false });
  assert.equal(miyaOff.note, '宮棚を外したので、幅を202cm・高さを51.5cmにしました');
});

test('applyBedPart: d and h move W and H by the difference, kept within 10–40 cm and the bed', () => {
  const on = miya(m.createFurniture('bed'), { on: true }).f;
  let r = miya(on, { d: 30 });
  assert.deepEqual([r.patch.width, r.patch.height, r.block.d, r.block.h], [225, undefined, 30, 22]);
  assert.equal(r.note, '宮棚の奥行きを変えたので、幅を225cmにしました');
  assert.deepEqual(r.block.rows, on.layout.blocks[0].rows, 'its cell is kept');
  assert.deepEqual(r.removed, []);
  r = miya(on, { h: 30 });
  assert.deepEqual([r.patch.width, r.patch.height, m.bedTop(r.f)], [undefined, 75, 45]);
  assert.equal(r.note, '宮棚の高さを変えたので、高さを75cmにしました');
  r = miya(on, { d: 30, h: 30 });
  assert.deepEqual([r.f.width, r.f.height], [225, 75]);
  assert.equal(r.note, '宮棚の大きさを変えたので、幅を225cm・高さを75cmにしました');
  r = miya(on, { d: '20.04', h: 12.36 });
  assert.deepEqual([r.block.d, r.block.h, r.f.width, r.f.height], [20, 12.4, 215, 57.4], '0.1 cm, numeric strings too');
  r = miya(on, { d: 24 });
  assert.deepEqual([r.patch, r.note], [{ layout: on.layout }, ''], 'the same size');
  r = miya(on, { d: 'x' });
  assert.deepEqual(r.patch, { layout: on.layout }, 'no number: nothing to do');
  // Clamped, with the note on what was changed.
  r = miya(on, { h: 50 });
  assert.deepEqual([r.block.h, r.f.height], [40, 85]);
  assert.equal(r.note, '入る大きさに合わせて、高さを40cmにしました');
  r = miya(on, { d: 5, h: 5 });
  assert.deepEqual([r.block.d, r.block.h, r.f.width, r.f.height], [10, 10, 205, 55]);
  assert.equal(r.note, '入る大きさに合わせて、奥行きを10cm、高さを10cmにしました');
  r = miya(on, { d: 45 });
  assert.deepEqual([r.block.d, r.f.width, r.note], [40, 235, '入る大きさに合わせて、奥行きを40cmにしました']);
  // Put on with sizes: stored as asked, within the range.
  r = miya(m.createFurniture('bed'), { on: true, d: 50, h: 12.34 });
  assert.deepEqual([r.block.d, r.block.h, r.f.width, r.f.height], [40, 12.3, 235, 57.3]);
  assert.equal(r.note, '宮棚を付けたので、幅を235cm・高さを57.3cmにしました');
  // A short bed: at most ⅔ of its length (so the 宮棚 is ≤ 40 % of W), the default too.
  const short = m.createFurniture('bed', { width: 45 });
  r = miya(short, { on: true });
  assert.deepEqual([r.block.d, r.f.width], [24, 69]);
  r = miya(short, { on: true, d: 40 });
  assert.deepEqual([r.block.d, r.f.width, m.bedSummary(r.f).miya.d], [30, 75, 30]);
  r = miya(m.createFurniture('bed', { width: 30 }), { on: true });
  assert.deepEqual([r.block.d, r.f.width], [20, 50], 'the default is kept within it as well');
  // miyabed / liftbed: the existing one resized.
  r = miya(m.createFurniture('miyabed'), { h: 40 });
  assert.deepEqual([r.f.height, m.bedTop(r.f), r.note], [91.5, 51.5, '宮棚の高さを変えたので、高さを91.5cmにしました']);
  r = miya(m.createFurniture('liftbed'), { d: 30 });
  assert.deepEqual([r.f.width, r.note], [226, '宮棚の奥行きを変えたので、幅を226cmにしました']);
});

test('applyBedPart: refusals', () => {
  const refused = (f, change, errors) => {
    const res = m.applyBedPart(f, change);
    assert.deepEqual(res, { patch: null, removed: [], note: '', errors }, JSON.stringify(change));
  };
  const bed = m.createFurniture('bed');
  for (const k of ['loftbed', 'bunkbed', 'desk', 'bookshelf', 'lidbox']) {
    refused(m.createFurniture(k), { part: 'miya', on: true }, ['この家具には宮棚を付けられません']);
  }
  const lift = m.createFurniture('liftbed');
  refused(m.partFurniture(lift, 'main'), { part: 'miya', on: false }, ['この家具には宮棚を付けられません']);
  refused(null, { part: 'miya', on: true }, ['この家具には宮棚を付けられません']);
  refused(bed, { part: 'wagon', on: true }, ['部品の指定が正しくありません']);
  refused(bed, null, ['部品の指定が正しくありません']);
  // LIMITS: the piece's size stays within 5–600 cm.
  refused({ ...bed, height: 590 }, { part: 'miya', on: true }, ['宮棚を付けると高さが600cmを超えるため、付けられません。']);
  refused({ ...bed, width: 590 }, { part: 'miya', on: true }, ['宮棚を付けると幅が600cmを超えるため、付けられません。']);
  refused({ ...bed, width: 590, height: 590 }, { part: 'miya', on: true },
    ['宮棚を付けると幅が600cmを超えるため、付けられません。', '宮棚を付けると高さが600cmを超えるため、付けられません。']);
  const tall = { ...m.createFurniture('miyabed'), height: 590 };
  refused(tall, { part: 'miya', h: 40 }, ['宮棚の高さを変えると高さが600cmを超えるため、変えられません。']);
  refused({ ...tall, width: 590 }, { part: 'miya', d: 40, h: 40 }, ['宮棚の大きさを変えると高さが600cmを超えるため、変えられません。']);
  refused({ ...m.createFurniture('miyabed'), width: 595 }, { part: 'miya', d: 40 }, ['宮棚の奥行きを変えると幅が600cmを超えるため、変えられません。']);
  assert.equal(m.applyBedPart({ ...m.createFurniture('miyabed'), width: 590 }, { part: 'miya', d: 40 }).patch.width, 600, '600 is still in');
  const stub = {
    ...bed, width: 6, height: 50,
    layout: { rows: [{ h: 1, cells: [{ id: 'a', kind: 'shelf', w: 1 }] }], blocks: [{ id: 'b1', role: 'miya', d: 24, h: 22, rows: [{ h: 1, cells: [{ id: 'm1', kind: 'shelf', w: 1, label: '宮棚' }] }] }] },
  };
  refused(stub, { part: 'miya', on: false }, ['宮棚を外すと幅が5cmより小さくなるため、外せません。']);
  // A bed too low for any 宮棚 (its mattress top under 10 cm).
  refused({ ...bed, height: 8 }, { part: 'miya', on: true }, ['ベッドが小さすぎるため、宮棚を付けられません。']);
});

test('宮棚 validation: one block of one row and one cell, on a bed that can take one', () => {
  const errs = (f) => m.validateFurniture(f);
  const on = miya(m.createFurniture('bed'), { on: true }).f;
  const block = on.layout.blocks[0];
  const withBlocks = (f, blocks) => ({ ...f, layout: { ...f.layout, blocks } });
  const cellRows = (...cells) => [{ h: 1, cells }];
  assert.deepEqual(errs(on), []);
  assert.deepEqual(errs(withBlocks(on, [{ ...block, rows: cellRows({ id: 'x1', kind: 'void', w: 1 }) }])), [], 'なし');
  assert.deepEqual(errs(withBlocks(on, [{ ...block, rows: cellRows({ id: 'x1', kind: 'shelf', w: 1 }) }])), [], 'no label');
  assert.deepEqual(errs(withBlocks(m.createFurniture('bed'), [])), [], 'an empty list');
  assert.deepEqual(errs(withBlocks(on, [{ ...block, rows: cellRows({ id: 'x1', kind: 'drawer', w: 1 }) }])), ['区画の種類が正しくありません']);
  assert.deepEqual(errs(withBlocks(on, [{ ...block, rows: cellRows({ id: 'x1', kind: 'shelf', w: 1 }, { id: 'x2', kind: 'shelf', w: 1 }) }])),
    ['宮棚の段と区画は1つずつにしてください']);
  assert.deepEqual(errs(withBlocks(on, [{ ...block, rows: [...cellRows({ id: 'x1', kind: 'shelf', w: 1 }), ...cellRows({ id: 'x2', kind: 'shelf', w: 1 })] }])),
    ['宮棚の段と区画は1つずつにしてください']);
  assert.deepEqual(errs(withBlocks(on, [{ ...block, rows: [] }])), ['段のない部品があります']);
  assert.deepEqual(errs(withBlocks(on, [block, { ...block, id: 'b2', rows: cellRows({ id: 'x9', kind: 'shelf', w: 1 }) }])), ['同じ部品が2つあります']);
  assert.deepEqual(errs(withBlocks(on, [{ ...block, side: 'left' }])), ['部品の左右の指定が正しくありません']);
  assert.deepEqual(errs(withBlocks(on, [{ ...block, d: -1 }])), ['部品の大きさの値が正しくありません']);
  assert.deepEqual(errs(withBlocks(on, [{ ...block, id: '' }])), ['部品のIDが正しくありません']);
  const dup = on.layout.rows[0].cells[0].id;
  assert.deepEqual(errs(withBlocks(on, [{ ...block, rows: cellRows({ id: dup, kind: 'shelf', w: 1 }) }])), ['区画のIDが正しくありません'],
    'ids unique across the parts');
  // A desk part on a bed, a 宮棚 anywhere else.
  const wagonBlock = { id: 'bw', role: 'wagon', side: 'left', rows: cellRows({ id: 'cw', kind: 'drawer', w: 1 }) };
  assert.deepEqual(errs(withBlocks(m.createFurniture('bed'), [wagonBlock])), ['部品の種類が正しくありません']);
  assert.deepEqual(errs(withBlocks(on, [block, wagonBlock])), ['部品の種類が正しくありません']);
  for (const k of ['desk', 'flatdesk', 'loftbed', 'bunkbed', 'bookshelf', 'custom']) {
    const f = m.createFurniture(k);
    assert.deepEqual(errs(withBlocks(f, [...(f.layout.blocks ?? []), block])), ['この家具には宮棚を付けられません'], k);
  }
  // normalizeLayout has no style: it keeps a valid 宮棚 block anywhere (and validateFurniture refuses it there).
  const box = withBlocks(m.createFurniture('colorbox'), [block]);
  assert.deepEqual(m.normalizeLayout(box.layout).blocks, [block]);
  assert.deepEqual(m.normalizeLayout(on.layout), on.layout, 'already normalized');
  assert.deepEqual(m.furnitureParts(box).length, 1, 'a 宮棚 on a box is not drawn');
  const desk = m.createFurniture('desk');
  assert.deepEqual(m.furnitureParts(withBlocks(desk, [...desk.layout.blocks, block])).map((p) => p.role), ['main', 'pedestal'],
    'deskGeometry ignores it');
});

test('宮棚 and the layout helpers: templates, fresh ids, part layouts and part views', () => {
  const f = m.deepFreeze({ id: 'f-m', roomId: 'r1', x: 10, z: 20, ...m.createFurniture('miyabed') });
  const key = f.layout.blocks[0].id;
  const miyaCell = f.layout.blocks[0].rows[0].cells[0].id;
  // Templates keep it (ids kept in the template, fresh ones in a new piece).
  const t = m.templateFromFurniture(f);
  assert.deepEqual(t.layout, f.layout);
  const g = m.furnitureFromTemplate(t, { roomId: 'r2' });
  assert.deepEqual(stripIds(g.layout), stripIds(f.layout));
  assert.equal(m.isPartsBed(g), true);
  assert.deepEqual(m.validateFurniture(g), []);
  assert.notEqual(g.layout.blocks[0].id, key);
  assert.ok(m.layoutCellIds(g.layout).every((id) => !m.layoutCellIds(f.layout).includes(id)), 'fresh cell ids');
  assert.deepEqual(m.bedSummary(g), m.bedSummary(f));
  const clone = m.cloneLayoutWithNewIds(f.layout);
  assert.equal(new Set(m.layoutCellIds(clone)).size, 2);
  assert.match(clone.blocks[0].id, /^b[a-z0-9]{8}$/);
  // Ids of every part, in part order; removedCellIds sees the 宮棚's cell go.
  assert.deepEqual(m.layoutCellIds(f.layout), [f.layout.rows[0].cells[0].id, miyaCell]);
  assert.deepEqual(m.removedCellIds(f.layout, { rows: f.layout.rows }), [miyaCell]);
  // partLayout / withPartLayout: the bed part is edited on its own, the 宮棚 stays.
  assert.deepEqual(m.partLayout(f.layout, 'main'), { rows: f.layout.rows });
  assert.deepEqual(m.partLayout(f.layout, key), { rows: f.layout.blocks[0].rows });
  assert.equal(m.partLayout(f.layout, 'b-none'), null);
  const twoCols = { rows: [{ h: 1, cells: [{ ...f.layout.rows[0].cells[0] }, { id: miyaCell, kind: 'shelf', w: 1 }] }] };
  const edited = m.withPartLayout(f.layout, 'main', twoCols);
  assert.deepEqual(edited.blocks, f.layout.blocks, 'the 宮棚 is untouched');
  assert.equal(edited.rows[0].cells.length, 2);
  assert.notEqual(edited.rows[0].cells[1].id, miyaCell, 'an id the 宮棚 uses gets a fresh one');
  assert.equal(new Set(m.layoutCellIds(edited)).size, 3);
  assert.deepEqual(m.validateFurniture({ ...f, layout: edited }), []);
  // Part views: the size of their part, their cells those of the piece in the part's own frame.
  for (const type of ['miyabed', 'liftbed']) {
    const piece = type === 'miyabed' ? f : m.createFurniture(type);
    const cells = m.computeCells(piece);
    for (const p of m.furnitureParts(piece)) {
      const view = m.partFurniture(piece, p.key);
      assert.deepEqual([view.partKey, view.partRole, view.partName], [p.key, p.role, p.role === 'main' ? 'ベッド' : '宮棚']);
      near([view.width, view.height, view.depth], [p.x1 - p.x0, p.y1 - p.y0, p.z1 - p.z0], `${type} ${p.role} size`);
      assert.deepEqual(view.frame, p.m);
      assert.deepEqual(m.validateFurniture(view), [], `${type} ${p.role} view`);
      const own = cells.filter((c) => c.part === p.key);
      const vc = m.computeCells(view);
      assert.equal(vc.length, own.length);
      const cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2;
      vc.forEach((c, i) => {
        const o = own[i];
        assert.deepEqual([c.id, c.kind, c.label, c.part, c.partRole], [o.id, o.kind, o.label, o.part, o.partRole], `${type} ${c.label}`);
        near([c.x0 + cx, c.x1 + cx, c.y0 + p.y0, c.y1 + p.y0, c.z0 + cz, c.z1 + cz, c.depth], [o.x0, o.x1, o.y0, o.y1, o.z0, o.z1, o.depth], `${type} ${c.label}`);
      });
    }
  }
});

test('宮棚: a shelf of a floor-standing piece, so boxes go in and come out with it', () => {
  const bed = m.deepFreeze({ id: 'f-m', roomId: 'r1', ...m.createFurniture('miyabed'), x: 0, z: 0, rotation: 0 });
  const cell = m.computeCells(bed).find((c) => c.partRole === 'miya');
  assert.deepEqual(m.holdingCells(bed).map((c) => c.label), ['ベッド下', '宮棚']);
  assert.deepEqual(m.holdingCells(m.createFurniture('liftbed')).map((c) => c.label), ['宮棚'], 'the lid cells hold no boxes');
  assert.equal(m.holdsInCell(bed, cell), true);
  assert.deepEqual(m.cellSpace(bed, cell), { x0: 87.2, x1: 114.5, z0: -48.5, z1: 50, y0: 53, height: 18.7 });
  // None of the preset boxes is low enough for it (18.7 cm); a small box (20 × 15 × 12) is.
  for (const k of ['lidbox', 'basket', 'drawercase', 'clothcase', 'longcase', 'lettercase', 'openbox', 'filebox']) {
    assert.equal(m.fitsInCell(m.createFurniture(k), bed, cell), false, k);
  }
  const small = { id: 'f-s', roomId: 'r1', ...m.createFurniture('custom', { name: '小物入れ', width: 20, depth: 15, height: 12 }), rotation: 0 };
  assert.equal(m.fitsInCell(small, bed, cell), true);
  assert.equal(m.cellPlacementProblem(small, bed, cell, [bed, small]), null);
  const spot = m.findSpotInCell([bed], bed, cell, small);
  assert.deepEqual(spot, { x: 100.85, z: 42.5 }, 'its front at the 宮棚\'s front, in the middle of its width');
  const placed = { ...small, ...spot, restsOn: bed.id, restsIn: cell.id };
  const list = [bed, placed];
  assert.equal(m.supportOf(placed, list), bed);
  assert.equal(m.placeKey(placed, list), `${bed.id}|${cell.id}`);
  assert.equal(m.effectiveY(placed, list), 53);
  assert.deepEqual(m.cellChildrenOf(bed, cell.id, list), [placed]);
  assert.equal(m.furnitureTitle(placed, list), '小物入れ（ベッドの宮棚）');
  // Taken off: its cell is among the removed ids, and the box no longer stands in anything.
  const off = miya(bed, { on: false });
  assert.deepEqual(off.removed, [cell.id]);
  assert.equal(m.supportOf(placed, [off.f, placed]), null);
});

// ------------------------------------------------------------------------- the middle legs of a long bed

// A すのこベッド or パイプベッド (宮棚付きベッド too) longer than 150 cm stands on a middle pair of legs as well, the
// すのこベッド also on a post under its centre beam (js/scene.js buildSlatBed, buildPipeBed). A box put into its ベッド下
// stands beside them; a box asked to stand there (a drag, a typed distance) still can.
const legRects = (f) => m.bedLegs(f).map((l) => [l.x0, l.z0, l.x1, l.z1, l.y1]).flat();
const hitsLeg = (bed, b) => {
  const { lx, lz } = m.toLocal(bed, b.x, b.z);
  const fp = m.footprint({ width: b.width, depth: b.depth, rotation: (b.rotation || 0) - (bed.rotation || 0), x: lx, z: lz });
  return m.bedLegs(bed).some((l) => fp.x0 < l.x1 - 1e-6 && fp.x1 > l.x0 + 1e-6 && fp.z0 < l.z1 - 1e-6 && fp.z1 > l.z0 + 1e-6);
};
const under = (bed) => m.holdingCells(bed).find((c) => c.label === 'ベッド下');

test('bedLegs: the middle legs the scene draws under a long bed, in the bed\'s own frame', () => {
  const slat = m.createFurniture('slatbed');               // 196 long: 5.6 cm square legs, a 4 cm post under the beam
  near(legRects(slat), [-2.8, -49, 2.8, -43.4, 23.1, -2.8, 43.4, 2.8, 49, 23.1, -2, -2, 2, 2, 25.5], 'すのこベッド');
  const pipe = m.createFurniture('pipebed');               // round legs (r 1.8) on caps 1.12 times as wide
  near(legRects(pipe), [-2.016, -49.216, 2.016, -45.184, 29.93, -2.016, 45.184, 2.016, 49.216, 29.93], 'パイプベッド');
  // A parts bed: in the middle of its main part (the bed without its 宮棚).
  const miya = m.createFurniture('miyabed');               // main part −116…86
  near(legRects(miya), [-17.016, -50.216, -12.984, -46.184, 36.43, -17.016, 46.184, -12.984, 50.216, 36.43], '宮棚付きベッド');
  const slatMiya = { ...slat, ...m.applyBedPart(slat, { part: 'miya', on: true }).patch };   // main part −110…86
  near(legRects(slatMiya), [-14.8, -49, -9.2, -43.4, 23.1, -14.8, 43.4, -9.2, 49, 23.1, -14, -2, -10, 2, 25.5], 'すのこベッド with a 宮棚');
  assert.deepEqual(m.bedLegs({ ...slat, width: 150 }), [], 'a すのこベッド 150 cm long has none');
  assert.equal(m.bedLegs({ ...slat, width: 151 }).length, 3);
  assert.deepEqual(m.bedLegs({ ...pipe, width: 150 }), [], 'nor a パイプベッド');
  for (const k of ['bed', 'chestbed', 'loftbed', 'liftbed', 'bunkbed', 'bookshelf', 'closet', 'custom', 'openbox']) {
    assert.deepEqual(m.bedLegs(m.createFurniture(k)), [], k);
  }
  assert.deepEqual(m.bedLegs(null), []);
  // Its numbers are the scene's, which draws the legs (and stays as it is): when these lines change, so must bedLegs.
  const scene = readFileSync(new URL('../../js/scene.js', import.meta.url), 'utf8');
  for (const line of [
    'const leg = clamp(m.side * 1.4, 3, 7);', 'const rh = clamp(deck * 0.3, 4, 11);', 'const ry = deck - rh;',
    'const long = x1 - x0 > 150;', 'for (const z0 of [zb, zf - leg]) {',
    "if (long) B('wood').box(xc - leg / 2, 0, z0, xc + leg / 2, ry, z0 + leg, 0, rnd(), rnd());",
    "if (long) B('inner').box(xc - 2, 0, -2, xc + 2, deck - 7.5, 2);",
    'const r = clamp(m.side * 0.6, 1.3, 2.1);', 'const rr = r * 0.85;', 'const ry = u + 0.4 + rr;', 'const zs = [zb + r, zf - r];',
    "B('foot').geometry(unitCyl, placeM(x, cap / 2, z, r * 1.12, cap, r * 1.12));", 'if (x1 - x0 > 150) leg(xc, z, ry);',
  ]) assert.ok(scene.includes(line), `js/scene.js no longer has: ${line}`);
});

test('findSpotInCell: a box put into a long bed\'s ベッド下 stands beside the front middle leg, its front at the front', () => {
  const box = { ...m.createFurniture('openbox'), id: 'f-b', roomId: 'r1', rotation: 0 };    // 38.5 × 26.4
  const pipe = m.deepFreeze({ ...m.createFurniture('pipebed'), id: 'f-p', roomId: 'r1', x: 30, z: -40, rotation: 0 });
  const cell = under(pipe);
  // As near the middle as clears the leg (2.016 + 19.25 to either side): the grid's nearest, the foot end's side first.
  const spot = m.findSpotInCell([pipe], pipe, cell, box);
  assert.deepEqual(spot, { x: 8, z: -4.2 }, 'パイプベッド');
  assert.equal(hitsLeg(pipe, { ...box, ...spot }), false);
  const first = { ...box, ...spot, restsOn: pipe.id, restsIn: cell.id };
  assert.deepEqual(m.findSpotInCell([pipe, first], pipe, cell, { ...box, id: 'f-b2' }), { x: 52, z: -4.2 },
    'a second one on the other side of the leg');
  // Asked for (a drag, a typed distance, as moveFurniture takes it): there, as clampInCell puts it, legs or not.
  assert.deepEqual(m.findSpotInCell([pipe], pipe, cell, box, { x: 30, z: 0 }), { x: 30, z: -4.2 });
  assert.deepEqual(m.clampInCell(box, pipe, cell, 30, 0), { x: 30, z: -4.2 });
  // Turned 90°: the same spot in the bed's frame.
  const turned = m.deepFreeze({ ...pipe, x: 40, z: 20, rotation: 90 });
  const t = m.findSpotInCell([turned], turned, under(turned), { ...box, rotation: 90 });
  assert.deepEqual(t, { x: 75.8, z: 42 }, 'turned 90°');
  near(Object.values(m.toLocal(turned, t.x, t.z)), [-22, 35.8]);
  // 宮棚付きベッド: beside the leg in the middle of its main part (−15).
  const miya = m.deepFreeze({ ...m.createFurniture('miyabed'), id: 'f-m', roomId: 'r1', x: 0, z: 0, rotation: 0 });
  assert.deepEqual(m.findSpotInCell([miya], miya, under(miya), box), { x: -37, z: 36.8 }, '宮棚付きベッド');
  // すのこベッド: beside the front leg; a deep 衣装ケース (ロング) beside the post under the beam too.
  const slat = m.deepFreeze({ ...m.createFurniture('slatbed'), id: 'f-s', roomId: 'r1', x: 0, z: 0, rotation: 0 });
  assert.deepEqual(m.findSpotInCell([slat], slat, under(slat), box), { x: -24, z: 35.8 }, 'すのこベッド');
  const deep = { ...m.createFurniture('longcase'), id: 'f-l', roomId: 'r1', rotation: 0 };   // 40 × 65
  const d = m.findSpotInCell([slat], slat, under(slat), deep);
  assert.deepEqual(d, { x: -24, z: 16.5 });
  assert.equal(hitsLeg(slat, { ...deep, ...d }), false);
  // A short すのこベッド has no middle legs: the middle of the front, as before.
  const short = m.deepFreeze({ ...slat, width: 140 });
  assert.deepEqual(m.findSpotInCell([short], short, under(short), box), { x: 0, z: 35.8 }, 'すのこベッド 140 cm');
});

test('findSpotInCell: a long bed\'s ベッド下 filled box by box, none through a leg or another box', () => {
  for (const type of ['pipebed', 'slatbed', 'miyabed']) {
    const bed = m.deepFreeze({ ...m.createFurniture(type), id: 'f-bed', roomId: 'r1', x: 0, z: 0, rotation: 0 });
    const cell = under(bed);
    const list = [bed];
    for (let k = 0; k < 40; k += 1) {
      const b = { ...m.createFurniture('openbox'), id: `b${k}`, roomId: 'r1', rotation: 0, restsOn: bed.id, restsIn: cell.id };
      const spot = m.findSpotInCell(list, bed, cell, b);
      if (!spot) break;
      list.push({ ...b, ...spot });
    }
    const boxes = list.slice(1);
    assert.ok(boxes.length >= 10, `${type}: ${boxes.length}`);
    assert.ok(boxes.every((b) => !hitsLeg(bed, b)), `${type}: through a leg`);
    assert.ok(boxes.every((b, i) => boxes.every((o, j) => i === j || !m.overlaps(b, o))), `${type}: overlapping`);
  }
});

// ------------------------------------------------------------------------------- wall pieces (§2.4)

const ROOM = { id: 'r1', width: 360, depth: 300, height: 240 };
const WALL = m.deepFreeze({ id: 'f-wall', roomId: 'r1', ...m.createFurniture('wallshelf') });
const DESK = m.deepFreeze({ id: 'f-desk', roomId: 'r1', ...m.createFurniture('desk'), x: 0, z: -120 });   // against the back wall

test('wall pieces: isWallPiece, wallY, createFurniture and templates write y', () => {
  assert.equal(m.isWallPiece('wallshelf'), true);
  assert.equal(m.isWallPiece(WALL), true);
  for (const k of [...OLD, ...NEW.filter((x) => x !== 'wallshelf'), 'zzz']) assert.equal(m.isWallPiece(k), false, k);
  assert.equal(m.isWallPiece(null), false);
  assert.equal(m.wallY('wallshelf'), 120);
  assert.equal(m.wallY('bookshelf'), 0);
  assert.equal(m.wallY('zzz'), 0);
  assert.equal(WALL.y, 120);
  assert.equal(m.createFurniture('wallshelf', { y: 80 }).y, 80, 'an override wins');
  for (const k of [...OLD, ...NEW.filter((x) => x !== 'wallshelf')]) assert.equal('y' in m.createFurniture(k), false, k);
  assert.deepEqual(m.validateFurniture(WALL), []);
  // A template drops y (a place field), a piece made from it hangs where a new one does.
  const t = m.templateFromFurniture({ ...WALL, y: 150 });
  assert.equal('y' in t, false);
  assert.equal(m.furnitureFromTemplate(t).y, 120);
  assert.equal(m.furnitureFromTemplate(t, { y: 50 }).y, 50);
  assert.equal('y' in m.furnitureFromTemplate(m.templateFromFurniture({ ...m.createFurniture('bookshelf'), y: 30 })), false);
  assert.equal(m.effectiveY(WALL, [WALL]), 120);
  // maxY / clampY: between the floor and the ceiling.
  assert.equal(m.maxY(WALL, ROOM), 221);
  assert.equal(m.maxY({ height: 300 }, ROOM), 0);
  assert.equal(m.clampY(WALL, ROOM, 500), 221);
  assert.equal(m.clampY(WALL, ROOM, 100.25), 100.25);
  assert.equal(m.clampY(WALL, ROOM, '50'), 50);
  for (const y of [-5, 'x', NaN, undefined, null]) assert.equal(m.clampY(WALL, ROOM, y), 0, String(y));
});

test('wall pieces: overlaps count their heights on the floor level only', () => {
  const shelf = { ...WALL, x: 0, z: -142.25 };                          // over the desk, at y 120
  const list = [DESK, shelf];
  assert.equal(m.overlaps(shelf, DESK), true, 'the footprints overlap');
  assert.equal(m.conflicts(shelf, DESK, list), false, 'above the desk');
  assert.equal(m.conflicts(DESK, shelf, list), false);
  assert.equal(m.conflicts({ ...shelf, y: 72 }, DESK, list), false, 'its bottom at the desk top');
  assert.equal(m.conflicts({ ...shelf, y: 71.9 }, DESK, list), true);
  assert.equal(m.conflicts({ ...shelf, y: 60 }, DESK, list), true);
  assert.equal(m.conflicts({ ...shelf, y: 0 }, DESK, list), true, 'let down to the floor');
  assert.equal(m.conflicts(shelf, { ...shelf, id: 'f-wall2', y: 130 }, list), true, 'two shelves at overlapping heights');
  assert.equal(m.conflicts(shelf, { ...shelf, id: 'f-wall2', y: 139 }, list), false, 'one right above the other');
  // Pieces all on the floor conflict whatever their heights (as before heights counted).
  const thin = { ...DESK, id: 'f-thin', height: 1e-7 };
  assert.equal(m.conflicts(thin, DESK, [thin, DESK]), true);
  assert.equal(m.conflicts({ ...DESK, id: 'f-d2', height: 'x' }, DESK, [DESK]), true);
  // On a top or in a compartment: today's rules (the place key alone).
  const chest = { id: 'f-ch', roomId: 'r1', ...m.createFurniture('chest'), x: 100, z: 0 };
  const a = { id: 'f-a', roomId: 'r1', ...m.createFurniture('lidbox'), x: 100, z: 0, restsOn: chest.id };
  const b = { ...a, id: 'f-b', x: 105 };
  const on = [chest, a, b];
  assert.equal(m.conflicts(a, b, on), true);
  assert.equal(m.conflicts(a, { ...b, y: 300 }, on), true, 'y is ignored on a top');
  // A shelf hanging through the box on the top (lidbox 110–135, shelf 120–139) is in its way, in both directions.
  assert.equal(m.conflicts(a, { ...WALL, x: 100, z: 0 }, [...on, WALL]), true, 'a hanging shelf through a box on a top');
  assert.equal(m.conflicts({ ...WALL, x: 100, z: 0 }, a, [...on, WALL]), true);
});

test('wall pieces: a piece hanging above the floor meets the boxes on tops and in compartments at its height', () => {
  const chest = { id: 'f-ch', roomId: 'r1', ...m.createFurniture('chest'), x: 0, z: -127.5 };   // against the back wall
  const box = { id: 'f-dc', roomId: 'r1', ...m.createFurniture('drawercase'), x: 0, z: -127.5, restsOn: chest.id };
  const shelf = { ...WALL, x: 0, z: -142.25 };                            // y 120–139, over the box (110–140)
  const list = [chest, box, shelf];
  assert.equal(m.effectiveY(box, list), 110);
  assert.equal(m.conflicts(shelf, box, list), true, 'through the box');
  assert.equal(m.conflicts(box, shelf, list), true);
  assert.equal(m.conflicts(shelf, chest, list), false, 'above the タンス itself');
  assert.equal(m.conflicts({ ...shelf, y: 140 }, box, list), false, 'right above the box');
  assert.equal(m.conflicts({ ...shelf, y: 139.9 }, box, list), true);
  assert.equal(m.conflicts({ ...shelf, y: 90 }, box, list), false, 'below the box (inside the タンス: that one conflicts)');
  assert.equal(m.conflicts({ ...shelf, y: 90 }, chest, list), true);
  assert.equal(m.conflicts({ ...shelf, x: 40 }, box, list), false, 'beside it');
  // On the floor (y 0), as before heights counted: a piece on the floor and a box on a top are in different places.
  assert.equal(m.conflicts({ ...shelf, y: 0 }, box, list), false, 'a wall piece let down to the floor');
  const low = { id: 'f-low', roomId: 'r1', ...m.createFurniture('lowchest'), x: 0, z: -127.5 };
  assert.equal(m.conflicts(low, box, [...list, low]), false, 'a floor piece and a box on a top');
  assert.equal(m.conflicts(box, low, [...list, low]), false);
  // In a compartment: where the box stands in it.
  const bs = { id: 'f-bs', roomId: 'r1', ...m.createFurniture('bookshelf'), x: -100, z: -135 };
  const top = m.holdingCells(bs).reduce((a, c) => (c.y0 > a.y0 ? c : a));
  const basket = { id: 'f-bk', roomId: 'r1', ...m.createFurniture('basket'), x: -100, z: -135, restsOn: bs.id, restsIn: top.id };
  const inCell = [bs, basket];
  assert.equal(m.cellOf(basket, inCell)?.id, top.id);
  const by = (y) => ({ ...WALL, x: -100, z: -142.25, y });
  assert.equal(m.conflicts(by(top.y0 + 10), basket, inCell), true, 'in front of the box in the top shelf');
  assert.equal(m.conflicts(basket, by(top.y0 + 10), inCell), true);
  assert.equal(m.conflicts(by(top.y0 + 24), basket, inCell), false, 'above the box');
  assert.equal(m.conflicts(by(top.y0 - 19), basket, inCell), false, 'below it');
  assert.equal(m.conflicts(by(0), basket, inCell), false, 'on the floor: another place, as before');
});

test('wall pieces: findFreeSpot keeps a hanging piece clear of the boxes at its height', () => {
  const chest = { id: 'f-ch', roomId: 'r1', ...m.createFurniture('chest'), x: 0, z: -127.5 };
  const box = { id: 'f-dc', roomId: 'r1', ...m.createFurniture('drawercase'), x: 0, z: -127.5, restsOn: chest.id };
  const list = [chest, box];
  assert.deepEqual(m.findFreeSpot(list, ROOM, WALL), { x: -35, z: -142.25 }, 'beside the box (26 wide) on the タンス');
  assert.equal(m.conflicts({ ...WALL, x: -35, z: -142.25 }, box, [...list, WALL]), false);
  assert.deepEqual(m.findFreeSpot(list, ROOM, { ...WALL, y: 150 }), { x: 0, z: -142.25 }, 'above the box');
  assert.deepEqual(m.findFreeSpot([chest], ROOM, WALL), { x: 0, z: -142.25 }, 'above the タンス');
  // A piece on the floor still takes no notice of the boxes on tops (as before).
  for (const key of ['bookshelf', 'desk', 'lowchest']) {
    const f = { ...m.createFurniture(key), id: 'f-new', roomId: 'r1' };
    assert.deepEqual(m.findFreeSpot(list, ROOM, f), m.findFreeSpot([chest], ROOM, f), key);
    assert.deepEqual(m.findFreeSpot(list, ROOM, f, { x: 0, z: -127.5 }), m.findFreeSpot([chest], ROOM, f, { x: 0, z: -127.5 }), key);
  }
  assert.deepEqual(m.findFreeSpot(list, ROOM, { ...WALL, y: 0 }), m.findFreeSpot([chest], ROOM, { ...WALL, y: 0 }), 'a wall piece at y 0');
});

test('wall pieces: findFreeSpot starts at the middle of the back wall and skips only pieces at their height', () => {
  assert.deepEqual(m.findFreeSpot([], ROOM, WALL), { x: 0, z: -142.25 }, 'its back against the back wall');
  assert.deepEqual(m.findFreeSpot([DESK], ROOM, WALL), { x: 0, z: -142.25 }, 'above the desk');
  assert.deepEqual(m.findFreeSpot([DESK], ROOM, WALL, { x: 50, z: 50 }), { x: 50, z: 50 }, 'an origin wins');
  assert.deepEqual(m.findFreeSpot([DESK], ROOM, { ...WALL, y: 30 }), { x: -85, z: -142.25 }, 'a low one beside the desk, on the wall');
  assert.deepEqual(m.findFreeSpot([], ROOM, { ...WALL, rotation: 90 }), { x: 0, z: -128 }, 'turned: its turned footprint');
  // It keeps to the line its back is on: a second shelf goes beside the first, a copy of a turned one stays on its
  // wall; a wall taken from end to end leaves the nearest spot.
  const first = { ...WALL, x: 0, z: -142.25 };
  assert.deepEqual(m.findFreeSpot([first], ROOM, { ...WALL, id: 'f-w2' }), { x: -45, z: -142.25 });
  const left = { ...WALL, rotation: 90, x: -172.25, z: 0 };
  assert.deepEqual(m.findFreeSpot([left], ROOM, { ...left, id: 'f-w3' }, { x: left.x, z: left.z }), { x: -172.25, z: -45 });
  const wallToWall = { id: 'f-long', roomId: 'r1', ...m.createFurniture('custom', { width: 360, depth: 30, height: 200 }), x: 0, z: -135 };
  assert.deepEqual(m.findFreeSpot([wallToWall], ROOM, WALL), { x: 0, z: -112.25 });
  // Floor pieces still start at the centre; a shelf hanging there blocks only what reaches up to it.
  const centre = { ...WALL, id: 'f-c', x: 0, z: 0 };
  const desk = { ...m.createFurniture('desk'), id: 'f-new', roomId: 'r1' };
  assert.deepEqual(m.findFreeSpot([], ROOM, desk), { x: 0, z: 0 });
  assert.deepEqual(m.findFreeSpot([centre], ROOM, desk), { x: 0, z: 0 }, 'a 72 cm desk goes under it');
  const robe = { ...m.createFurniture('wardrobe'), id: 'f-robe', roomId: 'r1' };
  const spot = m.findFreeSpot([centre], ROOM, robe);
  assert.notDeepEqual(spot, { x: 0, z: 0 }, 'a 180 cm wardrobe does not');
  assert.equal(m.overlaps({ ...robe, ...spot }, centre), false);
  assert.deepEqual(m.findFreeSpot([DESK], ROOM, m.createFurniture('bookshelf'), null), m.findFreeSpot([DESK], ROOM, m.createFurniture('bookshelf')),
    'null is the default origin');
});

test('wall pieces: never on or in another piece, and they hold nothing', () => {
  const chest = { id: 'f-ch', roomId: 'r1', ...m.createFurniture('chest'), x: 100, z: 0 };
  const shelf = { id: 'f-bs', roomId: 'r1', ...m.createFurniture('bookshelf'), x: -100, z: 0 };
  const list = [chest, shelf, WALL];
  const refusal = '「壁の棚」は壁に付ける家具のため、ほかの家具の上や中には置けません。';
  assert.equal(m.placementProblem(WALL, chest, ROOM, list), refusal);
  assert.equal(m.cellPlacementProblem(WALL, shelf, m.holdingCells(shelf)[0], list), refusal);
  assert.equal(m.placementProblem({ ...WALL, name: '飾り棚' }, chest, ROOM, list), '「飾り棚」は壁に付ける家具のため、ほかの家具の上や中には置けません。');
  assert.equal(m.placementProblem({ ...WALL, y: 0 }, chest, ROOM, list), refusal, 'at any height');
  assert.equal(m.placementProblem(WALL, null, ROOM, list), '置き場所の家具が見つかりませんでした。', 'a missing support first');
  assert.equal(m.cellPlacementProblem(WALL, shelf, null, list), '置き場所の段が見つかりませんでした。');
  // As a support: nothing on it, nothing in it, hanging or let down to the floor.
  const box = { id: 'f-box', roomId: 'r1', ...m.createFurniture('openbox', { width: 10, depth: 10, height: 10 }) };
  for (const wall of [WALL, { ...WALL, y: 0 }]) {
    assert.deepEqual(m.holdingCells(wall), [], `y ${wall.y}`);
    assert.equal(m.canHold(wall, ROOM), false);
    assert.equal(m.placementProblem(box, wall, ROOM, [wall, box]), '「壁の棚」の上には置けません。');
    const [cell] = m.computeCells(wall);
    assert.equal(m.holdsInCell(wall, cell), false);
    assert.equal(m.cellPlacementProblem(box, wall, cell, [wall, box]), '「壁の棚」の「棚」には置けません。');
  }
});

// ---------------------------------------------------------------------------- boxes in real compartments

test('the new boxes in matching compartments of the catalog\'s pieces', () => {
  const sup = (type) => m.deepFreeze({ id: `f-${type}`, roomId: 'r1', ...m.createFurniture(type), x: 0, z: 0, rotation: 0 });
  const boxIn = (type) => ({ id: `f-${type}-box`, roomId: 'r1', ...m.createFurniture(type), rotation: 0 });
  const goesIn = (boxType, supType, label) => {
    const s = sup(supType), b = boxIn(boxType);
    const cell = m.holdingCells(s).find((c) => c.label === label);
    assert.ok(cell, `${supType} ${label}`);
    const problem = m.cellPlacementProblem(b, s, cell, [s, b]);
    const spot = m.findSpotInCell([s], s, cell, b);
    assert.equal(!!spot, problem === null, `${boxType} → ${supType} ${label}`);
    return { fits: m.fitsInCell(b, s, cell), problem, spot };
  };
  for (const box of ['clothcase', 'longcase', 'lettercase', 'openbox', 'filebox']) {
    assert.equal(m.placesOnTop(box), true, box);
    assert.equal(m.holdsOnTop(box), false, box);
    assert.deepEqual(m.holdingCells(m.createFurniture(box)), [], `${box} holds nothing`);
  }
  // 押入れ用ケース 40 × 65 × 24 in the 押し入れ's 下段 (74 cm deep in front of the slide).
  assert.equal(goesIn('longcase', 'closet', '下段').fits, true);
  // 衣装ケース 34 × 44.5 × 30 in the 押し入れ and behind a クローゼット door.
  assert.equal(goesIn('clothcase', 'closet', '下段').fits, true);
  assert.equal(goesIn('clothcase', 'wardrobe', '1段目・左').fits, true);
  // ファイルボックス 10 × 27.6 × 31.8 on every 本棚 shelf (29.4 deep, 33 high), not in the 17 cm 薄型本棚.
  for (const row of ['1段目', '2段目', '3段目', '4段目', '5段目']) assert.equal(goesIn('filebox', 'bookshelf', row).fits, true, row);
  assert.equal(goesIn('filebox', 'slimshelf', '1段目').problem,
    '「ファイルボックス」は「本棚」の「1段目」（幅87cm・奥行き16.5cm・高さ20.5cm）に入らないため、置けません。');
  // 書類ケース 27.6 × 33.5 × 25.2: its drawers are deeper than a 本棚 shelf; it goes into a オープンシェルフ square or
  // behind a コレクションケース door.
  assert.equal(goesIn('lettercase', 'bookshelf', '5段目').problem,
    '「書類ケース」は「本棚」の「5段目」（幅76.4cm・奥行き29.4cm・高さ33cm）に入らないため、置けません。');
  assert.equal(goesIn('lettercase', 'cubeshelf', '1段目・左から1').fits, true);
  assert.equal(goesIn('lettercase', 'glasscase', '1段目・左').fits, true);
  // 収納ボックス 38.5 × 26.4 × 23.6 in each カラーボックス cell (39 × 28.7 × 26.8).
  for (const row of ['1段目', '2段目', '3段目']) assert.equal(goesIn('openbox', 'colorbox', row).fits, true, row);
  assert.deepEqual(goesIn('openbox', 'colorbox', '3段目').spot, { x: 0, z: 1.3 }, 'its front at the front of the cell');
});
