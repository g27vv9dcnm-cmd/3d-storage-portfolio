// Design 2026-11-12 (収納のしかたがちがう家具 第3弾: 68 → 88 presets) model, the catalog: the 20 presets after `toyrack`
// (Appendix A), their keywords and the searches, the flags read from the preset and never stored (§0, §1), their
// compartments, the offers (フラップ扉 only where the preset has it, ふた only in the top row of a 床板下のふた bed), the beds
// with a 宮棚, and この上に置く / この中に置く. The rules behind the new fronts are in variants.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../js/model.js';
import { OLD68, NEW20, OLD88, old68, old88 } from './keys-lib.mjs';

const EPS = 1e-9;
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} ≉ ${b}`);
// The tables give cm to 0.01.
const near = (actual, expected, msg, tol = 0.01) => {
  assert.equal(actual.length, expected.length, msg);
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) <= tol + EPS, `${msg ?? ''} [${i}] ${v} ≉ ${expected[i]}`));
};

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

const ROOM = { id: 'r1', width: 400, depth: 400, height: 240 };
const piece = (type, id = `f-${type}`, extra = {}) => ({ id, roomId: 'r1', ...m.createFurniture(type), x: 0, z: 0, rotation: 0, ...extra });
const withRows = (f, rows) => ({ ...f, layout: m.normalizeLayout({ ...f.layout, rows }) });
const miyaKey = (f) => m.furnitureParts(f).find((p) => p.role === 'miya').key;
const cabKey = (f) => m.furnitureParts(f).find((p) => p.role === 'mirrorcab').key;

// ----------------------------------------------------------------------------------------------- catalog (§2.6)

test('catalog: 88 presets, the 68 of Version 9 as they were, then the 20 of Appendix A in its order', () => {
  assert.equal(m.PRESET_KEYS.length, 93);           // + ハンガーラックの形 (design 2026-11-18), after these 88
  assert.deepEqual(m.PRESET_KEYS.slice(0, 68), OLD68);
  assert.deepEqual(m.PRESET_KEYS.slice(68, 88), NEW20);
  assert.deepEqual(Object.keys(m.PRESETS).slice(0, 88), [...OLD68, ...NEW20]);
  assert.equal(new Set(m.PRESET_KEYS).size, 93);
  // No new category: each of the 20 has one of the ten, and a category's presets keep their catalog order (the older
  // ones first, then round 3's as Appendix A lists them) — the order the catalog shows them in.
  assert.equal(m.CATEGORIES.length, 10);
  // (the 88 of Version 11; ハンガーラックの形 adds five to 棚・ラック after them: hangers93.test.mjs)
  const keysOf = (cat) => OLD88.filter((k) => m.PRESETS[k].category === cat);
  const counts = Object.fromEntries(m.CATEGORIES.map((c) => [c.key, keysOf(c.key).length]));
  assert.deepEqual(counts, { desk: 9, bed: 12, shelf: 11, storage: 13, small: 9, other: 1, kitchen: 12, washroom: 7, entrance: 6, living: 8 });
  const added = {
    bed: ['floorbed', 'lidbed', 'longchestbed', 'tatamibed'], storage: ['plasticchest', 'slidewardrobe', 'foldcloset'],
    small: ['oshiirechest'], shelf: ['slideshelf'], kitchen: ['doorkitchen', 'slidecupboard', 'flaprange', 'counterboard'],
    washroom: ['vanitydrawer', 'vanityslide'], entrance: ['flapshoebox', 'slideshoebox'],
    living: ['flaptvboard', 'drawertvboard', 'tatamiunit'], desk: [], other: [],
  };
  for (const { key } of m.CATEGORIES) {
    assert.deepEqual(keysOf(key), [...OLD68.filter((k) => m.PRESETS[k].category === key), ...added[key]], key);
  }
  assert.equal(Object.values(added).flat().length, 20);
  assert.ok(Object.isFrozen(m.PRESET_KEYS) && Object.isFrozen(m.PRESETS.floorbed) && Object.isFrozen(m.PRESETS.floorbed.defaults.blocks)
    && Object.isFrozen(m.PRESETS.slideshelf.defaults.rows[4].labels) && Object.isFrozen(m.PRESETS.flaptvboard.keywords));
});

test('label, name, category, style, size, colour and note (Appendix A)', () => {
  const table = {
    floorbed: ['床板下収納ベッド', 'ベッド', 'bed', 'lidbed', [210, 97, 83], '#b08a64', '引き出しの奥に、床板を上げて使う収納'],
    lidbed: ['フタ式収納ベッド', 'ベッド', 'bed', 'lidbed', [197, 97, 56], '#cfb592', '床板のふたを上げて、下ぜんぶが収納'],
    longchestbed: ['チェストベッド（長物収納）', 'ベッド', 'bed', 'lidbed', [214, 100, 80], '#8b6a4e', '引き出し4つと、奥に長い物の収納'],
    tatamibed: ['畳ベッド', '畳ベッド', 'bed', 'lidbed', [200, 98, 45], '#a67b5b', '畳の下に収納、横に引き出し'],
    plasticchest: ['プラスチックチェスト', 'チェスト', 'storage', 'case', [56, 41.5, 100], '#eef0f2', '木の天板・引き出し5段'],
    oshiirechest: ['押入れチェスト', '押入れチェスト', 'small', 'case', [39, 74, 54], '#eef0f2', '押し入れに入れる、奥に長い引き出し3段'],
    slidewardrobe: ['引き戸のワードローブ', 'ワードローブ', 'storage', 'box', [120, 62, 189], '#d9c3a0', '引き戸・中にハンガーや棚'],
    foldcloset: ['折れ戸のクローゼット', 'クローゼット', 'storage', 'box', [170, 60, 230], '#f2efe9', '折れ戸・枕棚とハンガーパイプ'],
    slideshelf: ['スライド式本棚', 'スライド式本棚', 'shelf', 'box', [90, 29, 92], '#f2f1ec', '前の棚を動かして、奥の棚も使う'],
    doorkitchen: ['システムキッチン（開き扉）', 'システムキッチン', 'kitchen', 'box', [255, 65, 85], '#efede8', 'シンク・コンロの下が開き扉'],
    slidecupboard: ['食器棚（引き戸）', '食器棚', 'kitchen', 'box', [90, 44, 182], '#6b4a33', '上はガラスの引き戸、下は木の引き戸'],
    flaprange: ['レンジ台', 'レンジ台', 'kitchen', 'box', [60, 45, 87], '#ebe6dd', 'スライド棚・引き出し・フラップ扉'],
    counterboard: ['カップボード', 'カップボード', 'kitchen', 'box', [180, 45, 235], '#efede8', '上は吊り戸、間はカウンター、下は引き出しと扉'],
    vanitydrawer: ['洗面化粧台（扉と引き出し）', '洗面台', 'washroom', 'vanity', [75, 50, 178], '#f4f4f2', '洗面台の下が、扉と引き出し2段'],
    vanityslide: ['洗面化粧台（引き出し）', '洗面台', 'washroom', 'vanity', [75, 50, 178], '#f4f4f2', '洗面台の下が、ぜんぶ引き出し'],
    flapshoebox: ['フラップ式の下駄箱', '下駄箱', 'entrance', 'box', [90, 33, 90], '#f2f1ec', '手前に倒して開ける・うすい'],
    slideshoebox: ['引き戸の下駄箱', '下駄箱', 'entrance', 'box', [80, 38, 95], '#b08a64', '引き戸・上に小さな引き出し'],
    flaptvboard: ['テレビ台（フラップ扉）', 'テレビ台', 'living', 'box', [150, 45, 46], '#4b3d33', '真ん中がフラップ扉・左右に引き出し'],
    drawertvboard: ['テレビ台（引き出し）', 'テレビ台', 'living', 'box', [180, 42, 36], '#d9c3a0', '横に並んだ引き出し3つ'],
    tatamiunit: ['畳ユニット', '畳ユニット', 'living', 'box', [60, 120, 40], '#b8936a', '小上がり・畳の下に引き出し2段'],
  };
  assert.deepEqual(Object.keys(table), NEW20);
  const labels = new Set(OLD68.map((k) => m.PRESETS[k].label));
  for (const [key, row] of Object.entries(table)) {
    const p = m.PRESETS[key];
    const f = m.createFurniture(key);
    assert.equal(f.type, key);
    assert.deepEqual([p.label, f.name, p.category, p.style, [f.width, f.depth, f.height], f.color, p.note], row, key);
    assert.equal(m.styleOf(f), row[3], `${key} styleOf`);
    assert.equal(m.styleOf(key), row[3], `${key} styleOf by key`);
    assert.ok(!labels.has(p.label), `${key}: a label of its own`);
    labels.add(p.label);
    assert.ok(m.textLength(p.label) <= 14 && m.textLength(p.note) <= 24, `${key}: a short label and note`);
    assert.match(f.color, /^#[0-9a-f]{6}$/, key);
    for (const d of [f.width, f.depth, f.height]) assert.ok(d >= m.LIMITS.dimMin && d <= m.LIMITS.dimMax, `${key} size`);
  }
});

// ---------------------------------------------------------------------------------------------- keywords (§2.6)

const BOX_WORDS = ['箱', 'はこ', 'ボックス', '収納ボックス', 'ケース'];
const SHELF_WORDS = ['棚', 'たな', 'ラック', 'シェルフ'];
const CLOTHES_WORDS = ['衣装', '洋服', '服', 'ふく'];
const BED_WORDS = ['ベッド', '寝台'];
const KITCHEN_WORDS = ['キッチン', '台所', 'だいどころ', 'キッチン収納'];
const WASH_WORDS = ['洗面所', 'せんめんじょ', '脱衣所', '洗面所収納', 'だついじょ'];
const ENTRANCE_WORDS = ['玄関', 'げんかん', '玄関収納'];
const SHOE_WORDS = ['靴', 'くつ', 'シューズ', '靴箱'];
const LIVING_WORDS = ['リビング', '居間', 'リビング収納'];
const TV_WORDS = ['テレビ', 'TV', 'テレビボード', 'ローボード', 'AVボード'];
const VANITY_WORDS = ['洗面台', '洗面', 'せんめんだい', '洗面化粧台', '鏡', 'かがみ', 'ミラー', '三面鏡', 'ミラーキャビネット', '引き出し'];

test('keywords: the place and kind words of the neighbours, kana readings, the words of the new fronts', () => {
  const keywords = {
    floorbed: [...BED_WORDS, '収納ベッド', '床板下', '床下収納', 'ゆかした', '長物収納', '引き出し', '宮棚', 'チェストベッド', 'ふた', '蓋',
      'マットレス下'],
    lidbed: [...BED_WORDS, '収納ベッド', 'フタ式', 'ふたしき', 'ふた', '蓋', '床板', '床下収納', 'ゆかした', 'ヘッドレス', '大容量', 'マットレス下'],
    longchestbed: [...BED_WORDS, 'チェストベッド', 'チェスト', '収納ベッド', '長物収納', 'ながもの', '引き出し', '床板下', 'ゆかした', '宮棚',
      'ふた', '蓋', 'マットレス下'],
    tatamibed: [...BED_WORDS, '畳', 'たたみ', '畳ベッド', '小上がり', 'こあがり', '収納ベッド', '引き出し', '和室', '布団', 'ふとん', '畳下収納'],
    plasticchest: [...CLOTHES_WORDS, 'チェスト', 'プラスチック', 'プラチェスト', '樹脂', '引き出し', 'ひきだし', '衣類', 'たんす', '衣装ケース',
      '収納ケース', '天板'],
    oshiirechest: [...BOX_WORDS, '押入れ', '押入', 'おしいれ', '押し入れ収納', 'チェスト', '引き出し', 'ひきだし', '衣装ケース',
      'いしょうケース', '衣類'],
    slidewardrobe: [...CLOTHES_WORDS, 'ワードローブ', 'クローゼット', '洋服タンス', '洋服だんす', '引き戸', 'ひきど', 'スライド', 'ハンガー'],
    foldcloset: [...CLOTHES_WORDS, 'クローゼット', '折れ戸', 'おれど', '折戸', '作り付け', '造り付け', 'つくりつけ', '枕棚', 'まくらだな',
      'ハンガーパイプ', 'ウォークイン'],
    slideshelf: [...SHELF_WORDS, '本棚', 'ほんだな', '書棚', 'スライド', 'スライド書棚', 'スライド本棚', 'コミック', '漫画', 'まんが', '文庫',
      '大容量'],
    doorkitchen: [...KITCHEN_WORDS, 'システムキッチン', 'シンク', 'コンロ', '流し台', 'ながしだい', '開き扉', '開き戸', 'ひらきど', '扉', '賃貸'],
    slidecupboard: [...KITCHEN_WORDS, '食器棚', 'しょっきだな', '食器', '引き戸', 'ひきど', 'ガラス', '水屋', 'みずや', 'カップボード'],
    flaprange: [...KITCHEN_WORDS, 'レンジ台', 'れんじだい', 'レンジボード', 'レンジラック', 'フラップ', 'フラップ扉', '家電', '炊飯器',
      'スライド棚', 'カウンター'],
    counterboard: [...KITCHEN_WORDS, 'カップボード', '食器棚', 'しょっきだな', '背面収納', 'キッチンボード', 'カウンター', '吊り戸', '家電'],
    vanitydrawer: [...WASH_WORDS, ...VANITY_WORDS, '扉'],
    vanityslide: [...WASH_WORDS, ...VANITY_WORDS, 'スライド収納'],
    flapshoebox: [...ENTRANCE_WORDS, ...SHOE_WORDS, 'げたばこ', 'シューズボックス', 'フラップ', 'フラップ扉', '薄型', 'うすがた', 'スリム',
      'げた箱', 'くつばこ', '靴入れ'],
    slideshoebox: [...ENTRANCE_WORDS, ...SHOE_WORDS, 'げたばこ', 'シューズボックス', '引き戸', 'ひきど', 'げた箱', 'くつばこ', '靴入れ'],
    flaptvboard: [...LIVING_WORDS, ...TV_WORDS, 'フラップ', 'フラップ扉', 'レコーダー', 'ゲーム機', 'TVボード', 'TV台', 'テレビラック',
      'てれびだい', '引き出し'],
    drawertvboard: [...LIVING_WORDS, ...TV_WORDS, 'TVボード', 'TV台', 'テレビラック', 'てれびだい', '引き出し', 'ひきだし'],
    tatamiunit: [...LIVING_WORDS, '畳', 'たたみ', '畳ユニット', '小上がり', 'こあがり', 'ユニット畳', '高床', '和室', '引き出し', '畳収納'],
  };
  assert.deepEqual(Object.keys(keywords), NEW20);
  for (const [key, words] of Object.entries(keywords)) {
    assert.deepEqual(m.PRESETS[key].keywords, words, key);
    assert.ok(words.length >= 7, `${key}: ${words.length} keywords`);
    assert.equal(new Set(words.map(m.normalizeText)).size, words.length, `${key}: no word twice (kana folded)`);
  }
  // No older preset's words change (their arrays are pinned in presets46 and presets68; here: by count).
  const count = (keys) => keys.reduce((s, k) => s + m.PRESETS[k].keywords.length, 0);
  assert.equal(count(OLD68), 638);
  assert.equal(count(NEW20), 285);
});

// ------------------------------------------------------------------------ rows, kinds and labels (Appendix A)

test('rows, weights, kinds and labels, and the parts: two 宮棚 and two mirror cabinets', () => {
  const comp = (k) => m.PRESETS[k].defaults.rows.map((r) => [r.h, (r.w ?? []).join(':'), r.kinds.join('+'), (r.labels ?? []).filter(Boolean).join('+')]);
  const blocks = (k) => (m.PRESETS[k].defaults.blocks ?? []).map((b) => [b.role, b.side ?? null, b.w ?? null, b.d ?? null, b.h ?? null,
    b.rows.map((r) => `${r.h}:${r.kinds.join('+')}:${(r.labels ?? []).join('+')}`)]);
  const drawer = (h, label = '') => [h, '', 'drawer', label];
  const two = (h, kind, a, b) => [h, '', `${kind}+${kind}`, a ? `${a}+${b}` : ''];
  assert.deepEqual(comp('floorbed'), [two(0.26, 'lid', '床板下・足側', '床板下・頭側'), two(0.74, 'drawer', '引き出し・足側', '引き出し・頭側')]);
  assert.deepEqual(comp('lidbed'), [two(1, 'lid', '床板下・足側', '床板下・頭側')]);
  assert.deepEqual(comp('longchestbed'), [[0.16, '', 'lid', '長物収納'], two(0.3, 'drawer', '浅い引き出し・足側', '浅い引き出し・頭側'),
    two(0.54, 'drawer', '深い引き出し・足側', '深い引き出し・頭側')]);
  assert.deepEqual(comp('tatamibed'), [two(0.2, 'lid', '畳の下・足側', '畳の下・頭側'), two(0.27, 'drawer', '浅い引き出し・足側', '浅い引き出し・頭側'),
    two(0.53, 'drawer', '深い引き出し・足側', '深い引き出し・頭側')]);
  assert.deepEqual(comp('plasticchest'), Array(5).fill(drawer(1)));
  assert.deepEqual(comp('oshiirechest'), Array(3).fill(drawer(1)));
  assert.deepEqual(comp('slidewardrobe'), [[1, '', 'slide', '引き戸の中']]);
  assert.deepEqual(comp('foldcloset'), [[0.2, '', 'shelf', '枕棚'], [0.8, '', 'hang', 'ハンガーパイプ']]);
  assert.deepEqual(comp('slideshelf'), [1, 2, 3, 4, 5].map((n) => [1, '', 'shelf+shelf+shelf', `前・左${n}段目+奥${n}段目+前・右${n}段目`]));
  assert.deepEqual(comp('doorkitchen'), [
    [1.5, '1.2:1.2:1', 'void+drawer+void', 'シンク前+調理台下の引き出し+グリル'],
    [5.6, '0.6:0.6:0.6:0.6:0.5:0.5', 'door+door+door+door+door+door', 'シンク下・左+シンク下・右+調理台下・左+調理台下・右+コンロ下・左+コンロ下・右'],
  ]);
  assert.deepEqual(comp('slidecupboard'), [[5, '', 'slide', '上の引き戸の中'], two(1.1, 'drawer'), [4.2, '', 'slide', '下の引き戸の中']]);
  assert.deepEqual(comp('flaprange'), [[3, '', 'tray', 'スライド棚'], drawer(1.4, '引き出し'), [3, '', 'flap', 'フラップ扉の中']]);
  assert.deepEqual(comp('counterboard'), [[7, '', 'door+door+door+door', ''], [8, '', 'shelf', 'カウンター'], two(1.6, 'drawer'),
    [5.7, '', 'door+door+door+door', '']]);
  assert.deepEqual(comp('vanitydrawer'), [[1, '', 'door+drawer', '扉の中・上+引き出し・上'], [1.2, '', 'door+drawer', '扉の中・下+引き出し・下']]);
  assert.deepEqual(comp('vanityslide'), [drawer(1, '引き出し・上'), drawer(1.2, '引き出し・下')]);
  assert.deepEqual(comp('flapshoebox'), [two(1, 'flap'), two(1, 'flap')]);
  assert.deepEqual(comp('slideshoebox'), [two(1, 'drawer'), [5, '', 'slide', '引き戸の中']]);
  assert.deepEqual(comp('flaptvboard'), [
    [1, '1:1.4:1', 'drawer+flap+drawer', '左の引き出し・上+フラップ扉の中・上+右の引き出し・上'],
    [1, '1:1.4:1', 'drawer+flap+drawer', '左の引き出し・下+フラップ扉の中・下+右の引き出し・下'],
  ]);
  assert.deepEqual(comp('drawertvboard'), [[1, '', 'drawer+drawer+drawer', '']]);
  assert.deepEqual(comp('tatamiunit'), [drawer(1), drawer(1)]);
  // The four with parts: a 宮棚 on two beds, the mirror cabinet (as the 洗面化粧台's: d 17, h 93, three doors) on two.
  const cab = [['mirrorcab', null, null, 17, 93, ['1:door+door+door:']]];
  const parts = { floorbed: [['miya', null, null, 18, 33, ['1:shelf:宮棚']]], longchestbed: [['miya', null, null, 17, 22, ['1:shelf:宮棚']]],
    vanitydrawer: cab, vanityslide: cab };
  for (const k of NEW20) assert.deepEqual(blocks(k), parts[k] ?? [], k);
  for (const k of ['vanitydrawer', 'vanityslide']) assert.deepEqual(m.PRESETS[k].defaults.blocks, m.PRESETS.vanity.defaults.blocks, k);
  // Every stored label fits a label field; no layout has more rows or cells than the editor makes.
  for (const k of NEW20) {
    const d = m.PRESETS[k].defaults;
    for (const r of [...d.rows, ...(d.blocks ?? []).flatMap((b) => b.rows)]) {
      assert.ok(r.kinds.length <= m.LIMITS.maxCols && r.kinds.every((kind) => kind in m.CELL_KINDS), `${k} kinds`);
      for (const label of r.labels ?? []) assert.ok(label.length <= m.LIMITS.labelMax, `${k} ${label}`);
      if (r.w) assert.equal(r.w.length, r.kinds.length, `${k}: a width for each cell`);
    }
    assert.ok(d.rows.length <= m.LIMITS.maxRows, k);
  }
});

// The cells of each new piece as the views list them: kinds and labels in cell order (parts in order).
const KINDS = {
  floorbed: 'lid lid drawer drawer shelf',
  lidbed: 'lid lid',
  longchestbed: 'lid drawer drawer drawer drawer shelf',
  tatamibed: 'lid lid drawer drawer drawer drawer',
  plasticchest: 'drawer drawer drawer drawer drawer',
  oshiirechest: 'drawer drawer drawer',
  slidewardrobe: 'slide',
  foldcloset: 'shelf hang',
  slideshelf: Array(15).fill('shelf').join(' '),
  doorkitchen: 'void drawer void door door door door door door',
  slidecupboard: 'slide drawer drawer slide',
  flaprange: 'tray drawer flap',
  counterboard: 'door door door door shelf drawer drawer door door door door',
  vanitydrawer: 'door drawer door drawer door door door',
  vanityslide: 'drawer drawer door door door',
  flapshoebox: 'flap flap flap flap',
  slideshoebox: 'drawer drawer slide',
  flaptvboard: 'drawer flap drawer drawer flap drawer',
  drawertvboard: 'drawer drawer drawer',
  tatamiunit: 'drawer drawer',
};
const LABELS = {
  floorbed: ['床板下・足側', '床板下・頭側', '引き出し・足側', '引き出し・頭側', '宮棚'],
  lidbed: ['床板下・足側', '床板下・頭側'],
  longchestbed: ['長物収納', '浅い引き出し・足側', '浅い引き出し・頭側', '深い引き出し・足側', '深い引き出し・頭側', '宮棚'],
  tatamibed: ['畳の下・足側', '畳の下・頭側', '浅い引き出し・足側', '浅い引き出し・頭側', '深い引き出し・足側', '深い引き出し・頭側'],
  plasticchest: ['1段目', '2段目', '3段目', '4段目', '5段目'],
  oshiirechest: ['1段目', '2段目', '3段目'],
  slidewardrobe: ['引き戸の中'],
  foldcloset: ['枕棚', 'ハンガーパイプ'],
  slideshelf: [1, 2, 3, 4, 5].flatMap((n) => [`前・左${n}段目`, `奥${n}段目`, `前・右${n}段目`]),
  doorkitchen: ['シンク前', '調理台下の引き出し', 'グリル', 'シンク下・左', 'シンク下・右', '調理台下・左', '調理台下・右', 'コンロ下・左', 'コンロ下・右'],
  slidecupboard: ['上の引き戸の中', '2段目・左', '2段目・右', '下の引き戸の中'],
  flaprange: ['スライド棚', '引き出し', 'フラップ扉の中'],
  counterboard: ['1段目・左から1', '1段目・左から2', '1段目・左から3', '1段目・左から4', 'カウンター', '3段目・左', '3段目・右',
    '4段目・左から1', '4段目・左から2', '4段目・左から3', '4段目・左から4'],
  vanitydrawer: ['扉の中・上', '引き出し・上', '扉の中・下', '引き出し・下', '鏡の裏・左', '鏡の裏・中', '鏡の裏・右'],
  vanityslide: ['引き出し・上', '引き出し・下', '鏡の裏・左', '鏡の裏・中', '鏡の裏・右'],
  flapshoebox: ['1段目・左', '1段目・右', '2段目・左', '2段目・右'],
  slideshoebox: ['1段目・左', '1段目・右', '引き戸の中'],
  flaptvboard: ['左の引き出し・上', 'フラップ扉の中・上', '右の引き出し・上', '左の引き出し・下', 'フラップ扉の中・下', '右の引き出し・下'],
  drawertvboard: ['左', '中', '右'],
  tatamiunit: ['1段目', '2段目'],
};

test('kinds and labels of the cells, as computeCells lists them', () => {
  assert.deepEqual(Object.keys(KINDS), NEW20);
  assert.deepEqual(Object.keys(LABELS), NEW20);
  for (const key of NEW20) {
    const cells = m.computeCells(m.createFurniture(key));
    assert.equal(cells.map((c) => c.kind).join(' '), KINDS[key], `${key} kinds`);
    assert.deepEqual(cells.map((c) => c.label), LABELS[key], `${key} labels`);
    const storage = m.storageCells(m.createFurniture(key)).map((c) => c.label);
    assert.equal(new Set(storage).size, storage.length, `${key}: a name of its own for every place a thing can be`);
  }
  // フラップ扉 on its own is labelled by its kind, like every kind.
  assert.deepEqual(m.CELL_KINDS.flap, { label: 'フラップ扉' });
  assert.deepEqual(Object.keys(m.CELL_KINDS), ['drawer', 'shelf', 'door', 'slide', 'hang', 'lid', 'tray', 'flap', 'void']);
  assert.equal(m.defaultCellLabel(0, 1, 0, 1, 'flap'), 'フラップ扉');
  assert.equal(m.defaultCellLabel(1, 2, 0, 2, 'flap'), '2段目・左');
  const one = withRows(m.createFurniture('flaprange'), [{ h: 1, cells: [{ kind: 'flap', w: 1 }] }]);
  assert.deepEqual(m.computeCells(one).map((c) => [c.kind, c.label]), [['flap', 'フラップ扉']]);
});

// -------------------------------------------------------------------------------------- flags and looks (§0, §1)

const FLAG_KEYS = ['look', 'tallDoors', 'mirrorDoors', 'closedVoids', 'top', 'openVoid', 'woodTop', 'hooks', 'wall', 'trays',
  'holdsOnTop', 'placeOnTop', 'holdsInCells', 'flaps', 'flapLook', 'foldDoors', 'glassSlides', 'headboard'];
// The flags per preset (left out = absent).
const FLAGS = {
  floorbed: { holdsOnTop: false },
  lidbed: { headboard: false, holdsOnTop: false },
  longchestbed: { holdsOnTop: false },
  tatamibed: { look: 'tatami', holdsOnTop: false },
  plasticchest: { woodTop: true },
  oshiirechest: { holdsOnTop: false, placeOnTop: true },
  slidewardrobe: {},
  foldcloset: { foldDoors: true, holdsOnTop: false },
  slideshelf: { look: 'slidefront', holdsInCells: false },
  doorkitchen: { top: 'kitchen', closedVoids: true },
  slidecupboard: { glassSlides: true },
  flaprange: { trays: true, flaps: true },
  counterboard: { tallDoors: true, holdsOnTop: false },
  vanitydrawer: { top: 'vanity', holdsOnTop: false },
  vanityslide: { top: 'vanity', holdsOnTop: false },
  flapshoebox: { flaps: true, flapLook: 'tilt' },
  slideshoebox: {},
  flaptvboard: { flaps: true, tallDoors: true },
  drawertvboard: {},
  tatamiunit: { look: 'tatami' },
};

test('frames, flags and looks: preset-level, never stored; the gates of §1 are on none of the 68', () => {
  const f = (side, top, bottom, back, divider) => ({ side, top, bottom, back, divider });
  const frames = {
    floorbed: f(4, 20, 2, 1, 2), lidbed: f(3, 16, 2, 1, 2), longchestbed: f(4, 20, 2, 1, 2), tatamibed: f(4, 7, 2, 1, 2),
    plasticchest: f(1.2, 2.6, 3, 0.8, 1), oshiirechest: f(0.8, 0.8, 0.8, 0.6, 0.5), slidewardrobe: f(2, 2.5, 6, 0.6, 2),
    foldcloset: f(3, 3, 1.5, 1, 2.5), slideshelf: f(1.5, 1.5, 4, 0.5, 1.5), doorkitchen: f(1.8, 4, 10, 8, 1),
    slidecupboard: f(1.8, 3, 9, 2.5, 2.5), flaprange: f(1.8, 2.5, 6, 1.5, 1.8), counterboard: f(1.8, 2.5, 8, 2, 3),
    vanitydrawer: f(1.8, 12, 8, 0.6, 1.8), vanityslide: f(1.8, 12, 8, 0.6, 1.8), flapshoebox: f(1.8, 2, 8, 0.6, 1.5),
    slideshoebox: f(1.8, 2, 8, 0.6, 1.5), flaptvboard: f(1.8, 2.5, 5.5, 3.2, 1.8), drawertvboard: f(1.8, 2.5, 6, 3, 1.8),
    tatamiunit: f(2, 6, 1.5, 58, 2),
  };
  assert.deepEqual(Object.keys(frames), NEW20);
  assert.deepEqual(Object.keys(FLAGS), NEW20);
  const KNOWN = ['label', 'category', 'note', 'keywords', 'style', 'frame', 'defaults', ...FLAG_KEYS];
  for (const key of NEW20) {
    const p = m.PRESETS[key];
    assert.deepEqual(p.frame, frames[key], `${key} frame`);
    for (const flag of FLAG_KEYS) assert.equal(p[flag], FLAGS[key][flag], `${key} ${flag}`);
    for (const k of Object.keys(p)) assert.ok(KNOWN.includes(k), `${key}: ${k} is a field the app knows`);
    assert.equal(m.isWallPiece(key), false, `${key}: stands on the floor`);
    assert.equal('y' in p.defaults, false, key);
    assert.equal('desk' in p.defaults, false, key);
  }
  // One gate per mechanism (§1), each on data the 68 older presets lack: the five new flags, the two looks, the style.
  for (const key of OLD68) {
    const p = m.PRESETS[key];
    for (const flag of ['flaps', 'flapLook', 'foldDoors', 'glassSlides', 'headboard']) assert.equal(p[flag], undefined, `${key} ${flag}`);
    assert.ok(p.look !== 'slidefront' && p.look !== 'tatami', `${key} look`);
    assert.notEqual(p.style, 'lidbed', `${key} style`);
    assert.ok(!(p.style === 'case' && p.woodTop), `${key}: no wooden top on an older case`);
    for (const r of [...p.defaults.rows, ...(p.defaults.blocks ?? []).flatMap((b) => b.rows)]) assert.ok(!r.kinds.includes('flap'), `${key}: no flap`);
  }
  // Where each gate is on, among all 88.
  const withFlag = (flag, value = true) => m.PRESET_KEYS.filter((k) => m.PRESETS[k][flag] === value);
  assert.deepEqual(withFlag('flaps'), ['flaprange', 'flapshoebox', 'flaptvboard']);
  assert.deepEqual(withFlag('flapLook', 'tilt'), ['flapshoebox']);
  assert.deepEqual(withFlag('foldDoors'), ['foldcloset']);
  assert.deepEqual(withFlag('glassSlides'), ['slidecupboard']);
  assert.deepEqual(withFlag('headboard', false), ['lidbed']);
  assert.deepEqual(withFlag('look', 'slidefront'), ['slideshelf']);
  assert.deepEqual(withFlag('look', 'tatami'), ['tatamibed', 'tatamiunit']);
  assert.deepEqual(withFlag('style', 'lidbed'), ['floorbed', 'lidbed', 'longchestbed', 'tatamibed']);
  assert.deepEqual(withFlag('woodTop'), ['shoerack', 'plasticchest']);
  for (const flag of ['flaps', 'foldDoors', 'glassSlides']) for (const k of m.PRESET_KEYS) assert.ok([undefined, true].includes(m.PRESETS[k][flag]), `${k} ${flag}`);
  // The flags that work on the v1 box path only are on style box only.
  for (const key of NEW20) {
    const p = m.PRESETS[key];
    if (p.style !== 'box') for (const flag of ['tallDoors', 'closedVoids', 'foldDoors', 'glassSlides', 'flapLook']) assert.equal(p[flag], undefined, `${key} ${flag}`);
    if (p.look === 'slidefront') assert.equal(p.style, 'box', key);
    if (p.flapLook) assert.equal(p.flaps, true, `${key}: a flap look only with flaps`);
  }
  // A piece, a template and a piece made from it carry none of them (§0: nothing but the kind `flap` is stored).
  const PIECE_KEYS = ['roomId', 'name', 'type', 'x', 'z', 'rotation', 'width', 'depth', 'height', 'color', 'layout'];
  for (const key of NEW20) {
    const made = m.createFurniture(key);
    assert.deepEqual(Object.keys(made).sort(), [...PIECE_KEYS].sort(), key);
    for (const flag of [...FLAG_KEYS, 'style']) assert.equal(flag in made, false, `${key} stores no ${flag}`);
    assert.deepEqual(m.validateFurniture(made), [], key);
    assert.deepEqual(Object.keys(made.layout).sort(), made.layout.blocks ? ['blocks', 'rows'] : ['rows'], `${key} layout`);
    const stored = m.normalizeRecord('furniture', { ...made, id: `f-${key}`, roomId: 'r1' });
    assert.equal(stored.type, key);
    assert.deepEqual(stored.layout, made.layout, `${key}: stored as made`);
    const t = m.templateFromFurniture({ id: `f-${key}`, ...made, x: 40, z: -20 });
    assert.deepEqual(Object.keys(t).sort(), ['color', 'depth', 'height', 'layout', 'name', 'type', 'width'], `${key} template`);
    assert.deepEqual(m.normalizeRecord('templates', t).type, key);
    const back = m.furnitureFromTemplate(t);
    for (const flag of FLAG_KEYS) assert.equal(flag in back, false, `${key} from a template: no ${flag}`);
    assert.equal(back.y, undefined, `${key}: no y from a template`);
    assert.deepEqual(m.validateFurniture(back), [], `${key} from a template`);
    assert.deepEqual(m.computeCells(back).map((c) => [c.kind, c.label]), m.computeCells(made).map((c) => [c.kind, c.label]), `${key} from a template`);
  }
  // A piece's own field switches nothing on: the gates read the preset.
  const plain = { ...m.createFurniture('bookshelf'), flaps: true, flapLook: 'tilt', foldDoors: true, glassSlides: true, look: 'slidefront', style: 'lidbed' };
  assert.equal(m.kindsFor(plain).includes('flap'), false);
  assert.equal(m.styleOf(plain), 'box');
  assert.equal(m.lookOf(plain), null);
  assert.deepEqual([m.foldRule(plain), m.slideFront(plain), m.lidBedLayout(plain), m.glassSlideRows(plain)], [null, null, null, []]);
});

// ------------------------------------------------------------------------------------- compartments (computed)

// Per preset: rows top → bottom (parts in order) as [y0, y1, [widths left → right]], and the depth (per part).
const COMPUTED = {
  floorbed: { rows: [[23.24, 30, [91, 91]], [2, 21.24, [91, 91]], [51.5, 81.2, [15.3]]], depth: [96, 95.5] },
  lidbed: { rows: [[2, 40, [94.5, 94.5]]], depth: 96 },
  longchestbed: { rows: [[32.88, 38, [189]], [21.28, 30.88, [93.5, 93.5]], [2, 19.28, [93.5, 93.5]], [59.5, 78.2, [14.3]]], depth: [99, 98.5] },
  tatamibed: { rows: [[31.6, 38, [95, 95]], [20.96, 29.6, [95, 95]], [2, 18.96, [95, 95]]], depth: 97 },
  plasticchest: { rows: [[79.32, 97.4, [53.6]], [60.24, 78.32, [53.6]], [41.16, 59.24, [53.6]], [22.08, 40.16, [53.6]], [3, 21.08, [53.6]]], depth: 40.7 },
  oshiirechest: { rows: [[36.07, 53.2, [37.4]], [18.43, 35.57, [37.4]], [0.8, 17.93, [37.4]]], depth: 73.4 },
  slidewardrobe: { rows: [[6, 186.5, [116]]], depth: 61.4 },
  foldcloset: { rows: [[182.4, 227, [164]], [1.5, 179.9, [164]]], depth: 59 },
  slideshelf: { rows: [[74.4, 90.5], [56.8, 72.9], [39.2, 55.3], [21.6, 37.7], [4, 20.1]].map(([a, b]) => [a, b, [28, 28, 28]]), depth: 28.5 },
  doorkitchen: { rows: [[66.21, 81, [88.02, 88.02, 73.35]], [10, 65.21, [43.48, 43.48, 43.48, 43.48, 36.24, 36.24]]], depth: 57 },
  slidecupboard: { rows: [[98.9, 179, [86.4]], [78.78, 96.4, [41.95, 41.95]], [9, 76.28, [86.4]]], depth: 41.5 },
  flaprange: { rows: [[54.14, 84.5, [56.4]], [38.16, 52.34, [56.4]], [6, 36.36, [56.4]]], depth: 43.5 },
  counterboard: { rows: [[164.85, 232.5, [41.85, 41.85, 41.85, 41.85]], [84.54, 161.85, [176.4]], [66.08, 81.54, [86.7, 86.7]],
    [8, 63.08, [41.85, 41.85, 41.85, 41.85]]], depth: 43 },
  vanitydrawer: { rows: [[44.27, 73, [34.8, 34.8]], [8, 42.47, [34.8, 34.8]], [95, 170, [23, 23, 23]]], depth: [49.4, 16] },
  vanityslide: { rows: [[44.27, 73, [71.4]], [8, 42.47, [71.4]], [95, 170, [23, 23, 23]]], depth: [49.4, 16] },
  flapshoebox: { rows: [[48.75, 88, [42.45, 42.45]], [8, 47.25, [42.45, 42.45]]], depth: 32.4 },
  slideshoebox: { rows: [[79.08, 93, [37.45, 37.45]], [8, 77.58, [76.4]]], depth: 37.4 },
  flaptvboard: { rows: [[25.4, 43.5, [42, 58.8, 42]], [5.5, 23.6, [42, 58.8, 42]]], depth: 41.8 },
  drawertvboard: { rows: [[6, 33.5, [57.6, 57.6, 57.6]]], depth: 39 },
  tatamiunit: { rows: [[18.75, 34, [56]], [1.5, 16.75, [56]]], depth: 62 },
};

test('computed compartments of the 20 (cm to 0.01)', () => {
  assert.deepEqual(Object.keys(COMPUTED), NEW20);
  for (const [key, want] of Object.entries(COMPUTED)) {
    const f = m.createFurniture(key);
    const parts = m.furnitureParts(f);
    const cells = m.computeCells(f);
    const rows = [...new Set(cells.map((c) => `${c.part}:${c.row}`))].map((rk) => cells.filter((c) => `${c.part}:${c.row}` === rk));
    assert.equal(rows.length, want.rows.length, `${key} rows`);
    rows.forEach((rc, i) => {
      const [y0, y1, widths] = want.rows[i];
      for (const c of rc) near([c.y0, c.y1], [y0, y1], `${key} row ${i} ${c.label} y`);
      near(rc.map((c) => c.x1 - c.x0), widths, `${key} row ${i} widths`);
      const pi = parts.findIndex((p) => p.key === rc[0].part);
      const depth = Array.isArray(want.depth) ? want.depth[pi] : want.depth;
      for (const c of rc) near([c.depth], [depth], `${key} ${c.label} depth`);
    });
  }
  const xs = (key, row) => m.computeCells(m.createFurniture(key)).filter((c) => c.partRole === 'main' && c.row === row).flatMap((c) => [c.x0, c.x1]);
  near(xs('slideshelf', 0), [-43.5, -15.5, -14, 14, 15.5, 43.5], 'スライド式本棚 columns');
  near(xs('slideshelf', 4), xs('slideshelf', 0), 'the same in every row');
  near(xs('flaptvboard', 0), [-73.2, -31.2, -29.4, 29.4, 31.2, 73.2], 'テレビ台（フラップ扉） columns');
  near(xs('doorkitchen', 0), [-125.7, -37.68, -36.68, 51.35, 52.35, 125.7], 'システムキッチン（開き扉）: the first row as the システムキッチン\'s');
  near(xs('doorkitchen', 0), xs('systemkitchen', 0), 'the same columns under the counter');
  near(xs('doorkitchen', 1), [-125.7, -82.22, -81.22, -37.74, -36.74, 6.75, 7.75, 51.23, 52.23, 88.46, 89.46, 125.7], 'two doors under each');
  near(xs('counterboard', 0), [-88.2, -46.35, -43.35, -1.5, 1.5, 43.35, 46.35, 88.2], 'カップボード: four doors');
  near(xs('counterboard', 3), xs('counterboard', 0), 'the lower doors under the upper ones');
  // The parts of the four pieces built from parts.
  const partBox = (key) => m.furnitureParts(m.createFurniture(key)).map((p) => [p.role, p.x0, p.x1, p.y0, p.y1, p.z0, p.z1]);
  assert.deepEqual(partBox('floorbed'), [['main', -105, 87, 0, 50, -48.5, 48.5], ['miya', 87, 105, 0, 83, -48.5, 48.5]]);
  assert.deepEqual(partBox('longchestbed'), [['main', -107, 90, 0, 58, -50, 50], ['miya', 90, 107, 0, 80, -50, 50]]);
  for (const key of ['vanitydrawer', 'vanityslide']) {
    assert.deepEqual(partBox(key), [['main', -37.5, 37.5, 0, 85, -25, 25], ['mirrorcab', -37.5, 37.5, 85, 178, -25, -8]], key);
  }
});

test('valid, ids unique, layout normalized, cells filling their parts, never under LIMITS.minCell', () => {
  for (const key of NEW20) {
    const f = m.createFurniture(key);
    assert.deepEqual(m.validateFurniture(f), [], key);
    assert.ok(m.storageCells(f).length >= 1, key);
    const ids = m.layoutCellIds(f.layout);
    assert.equal(new Set(ids).size, ids.length, `${key} cell ids unique`);
    assert.equal(ids.length, m.computeCells(f).length, `${key} a cell for each id`);
    const blockIds = (f.layout.blocks ?? []).map((b) => b.id);
    assert.equal(new Set([...blockIds, ...ids]).size, blockIds.length + ids.length, `${key} block ids unique`);
    assert.deepEqual(m.normalizeLayout(f.layout), f.layout, `${key} normalized`);
    assert.deepEqual(m.normalizeLayout(m.deepFreeze(structuredClone(f.layout))), f.layout, `${key} normalized from a frozen record`);
    checkNesting(f, key);
    checkFill(f, key);
    for (const c of m.computeCells(f)) {
      assert.ok(Math.min(c.x1 - c.x0, c.y1 - c.y0, c.depth) >= m.LIMITS.minCell, `${key} ${c.label} ≥ LIMITS.minCell`);
    }
    // Two pieces of one type never share an id.
    const again = m.layoutCellIds(m.createFurniture(key).layout);
    assert.equal(again.filter((id) => ids.includes(id)).length, 0, `${key}: fresh ids each time`);
  }
});

test('minimums: sides ≥ 9 cm and depth ≥ 20 cm, except the ふた bands of three beds and the mirror cabinets', () => {
  // A ふた cell of a bed with drawers is the band above them (its tap target); its compartment is lidBedLayout's.
  const CELL_MIN = { floorbed: { side: 6 }, longchestbed: { side: 5 }, tatamibed: { side: 6 }, vanitydrawer: { depth: 16 }, vanityslide: { depth: 16 } };
  const smallest = {};
  for (const key of NEW20) {
    const f = m.createFurniture(key);
    const min = { side: 9, depth: 20, ...CELL_MIN[key] };
    for (const c of m.storageCells(f)) {
      const w = c.x1 - c.x0, h = c.y1 - c.y0;
      assert.ok(w >= min.side && h >= min.side, `${key} ${c.label} ${w}×${h}`);
      assert.ok(c.depth >= min.depth, `${key} ${c.label} depth ${c.depth}`);
      smallest[key] = Math.min(smallest[key] ?? Infinity, w, h);
    }
  }
  near([smallest.floorbed, smallest.longchestbed, smallest.tatamibed], [6.76, 5.12, 6.4], 'the ふた bands');
  // …and the 畳ベッド's shallow drawers are 8.64 cm (three rows in a bed 45 cm high).
  const LOW = { floorbed: ['床板下・足側', '床板下・頭側'], longchestbed: ['長物収納'],
    tatamibed: ['畳の下・足側', '畳の下・頭側', '浅い引き出し・足側', '浅い引き出し・頭側'] };
  for (const key of ['floorbed', 'longchestbed', 'tatamibed']) {
    const f = m.createFurniture(key);
    assert.deepEqual(m.storageCells(f).filter((c) => c.y1 - c.y0 < 9).map((c) => c.label), LOW[key], `${key}: what is lower than 9 cm`);
    for (const lid of m.lidBedLayout(f).lids) assert.ok(lid.y1 - lid.y0 >= 28 && lid.z1 - lid.z0 >= 46, `${key}: the compartment under the deck is big`);
  }
});

// ---------------------------------------------------------------------------------------------- offers (§2.1, §2.2)

const OTHER = 'drawer shelf door slide hang void';
const OFFERS = {
  floorbed: 'lid drawer void', lidbed: 'lid drawer void', longchestbed: 'lid drawer void', tatamibed: 'lid drawer void',
  plasticchest: 'drawer shelf', oshiirechest: 'drawer shelf',
  slidewardrobe: OTHER, foldcloset: OTHER, slideshelf: OTHER, doorkitchen: OTHER, slidecupboard: OTHER,
  flaprange: 'drawer shelf tray door flap slide hang void',
  counterboard: OTHER,
  vanitydrawer: 'door drawer shelf void', vanityslide: 'door drawer shelf void',
  flapshoebox: 'drawer shelf door flap slide hang void',
  slideshoebox: OTHER,
  flaptvboard: 'drawer shelf door flap slide hang void',
  drawertvboard: OTHER, tatamiunit: OTHER,
};

test('kindsFor: フラップ扉 right after 扉 where the preset has flaps; ふた in the top row of a 床板下のふた bed only', () => {
  assert.deepEqual(Object.keys(OFFERS), NEW20);
  for (const key of NEW20) {
    const f = m.createFurniture(key);
    const lidbed = m.styleOf(f) === 'lidbed';
    assert.equal(m.kindsFor(f).join(' '), OFFERS[key], `${key}: no row asked for is the top row`);
    assert.equal(m.kindsFor(f, 'main').join(' '), OFFERS[key], key);
    assert.equal(m.kindsFor(f, 'main', 0).join(' '), OFFERS[key], `${key} row 0`);
    for (const row of [1, 2, 5, 11]) {
      assert.equal(m.kindsFor(f, 'main', row).join(' '), lidbed ? 'drawer void' : OFFERS[key], `${key} row ${row}`);
    }
    // Every kind a new preset is made of is one its own picker offers (in that row).
    for (const c of m.computeCells(f).filter((x) => x.partRole === 'main')) {
      assert.ok(m.kindsFor(f, 'main', c.row).includes(c.kind), `${key} ${c.label}: ${c.kind} is offered in row ${c.row}`);
    }
    // A view of the main part offers the same, row by row.
    const view = m.partFurniture(f, 'main');
    for (const row of [0, 1]) assert.deepEqual(m.kindsFor(view, 'main', row), m.kindsFor(f, 'main', row), `${key} view row ${row}`);
    // A fresh list each time.
    m.kindsFor(f).push('zzz');
    assert.equal(m.kindsFor(f).join(' '), OFFERS[key], key);
    assert.ok(!Object.isFrozen(m.kindsFor(f, 'main', 1)));
  }
  // An odd row index reads as the top row; a numeric string counts.
  const bed = m.createFurniture('lidbed');
  for (const row of [undefined, null, NaN, -1, 'x', {}]) assert.equal(m.kindsFor(bed, 'main', row).join(' '), 'lid drawer void', String(row));
  assert.equal(m.kindsFor(bed, 'main', '2').join(' '), 'drawer void');
  // flap: only with `flaps`, among all 88, in every row; never on a part with its own offers.
  for (const key of m.PRESET_KEYS) {
    const f = m.createFurniture(key);
    const has = m.PRESETS[key].flaps === true;
    for (const row of [0, 1, 3]) assert.equal(m.kindsFor(f, 'main', row).includes('flap'), has, `${key} row ${row}`);
    if (has) {
      const kinds = m.kindsFor(f);
      assert.equal(kinds[kinds.indexOf('door') + 1], 'flap', `${key}: right after 扉`);
    }
    for (const p of m.furnitureParts(f)) {
      if (p.key === 'main') continue;
      for (const row of [0, 1]) {
        assert.equal(m.kindsFor(f, p.key, row).includes('flap'), false, `${key} ${p.role}`);
        assert.equal(m.kindsFor(m.partFurniture(f, p.key), 'main', row).includes('flap'), false, `${key} ${p.role} view`);
      }
    }
    // lid below the top row: offered as it always was, except on the four beds of style lidbed.
    const kinds0 = m.kindsFor(f, 'main', 0), kinds1 = m.kindsFor(f, 'main', 1);
    if (m.styleOf(f) === 'lidbed') assert.deepEqual([kinds0.includes('lid'), kinds1.includes('lid')], [true, false], key);
    else assert.deepEqual(kinds1, kinds0, `${key}: the same list in every row`);
  }
  // The parts with their own offers keep them, in every row: the 宮棚 of a 床板下のふた bed, the mirror cabinets.
  for (const key of ['floorbed', 'longchestbed']) {
    const f = m.createFurniture(key);
    for (const row of [0, 1]) {
      assert.deepEqual(m.kindsFor(f, miyaKey(f), row), ['shelf', 'void'], `${key} 宮棚 row ${row}`);
      assert.deepEqual(m.kindsFor(m.partFurniture(f, miyaKey(f)), 'main', row), ['shelf', 'void'], `${key} 宮棚 view row ${row}`);
    }
  }
  for (const key of ['vanitydrawer', 'vanityslide']) {
    const f = m.createFurniture(key);
    assert.deepEqual(m.kindsFor(f, cabKey(f)), ['door', 'shelf', 'void'], key);
    assert.deepEqual(m.kindsFor(m.partFurniture(f, cabKey(f))), ['door', 'shelf', 'void'], `${key} view`);
  }
  // …and a view that says it is such a part offers the part's kinds whatever its type (the guard the スライド棚 has).
  assert.deepEqual(m.kindsFor({ ...m.createFurniture('flaprange'), partRole: 'mirrorcab' }), ['door', 'shelf', 'void']);
  assert.deepEqual(m.kindsFor({ ...m.createFurniture('flaprange'), partRole: 'miya' }), ['shelf', 'void']);
  // The レンジ台 has both additions: スライド棚 after 棚, フラップ扉 after 扉.
  assert.deepEqual(m.kindsFor(m.createFurniture('flaprange')), ['drawer', 'shelf', 'tray', 'door', 'flap', 'slide', 'hang', 'void']);
  // A style whose list has no 扉 would offer no flap even with the flag (as trays needs 棚): the gate is both.
  assert.equal(m.kindsFor({ type: 'zzz' }).includes('flap'), false, 'an unknown type is 自由な家具');
});

// ------------------------------------------------------------------------------------------------ searches (§2.6)

test('searchPresets: each of the 20 by its label, by a kana reading typed kana by kana, and by its words', () => {
  // The label finds its preset first; the label without its brackets too.
  for (const key of NEW20) {
    const label = m.PRESETS[key].label;
    assert.equal(m.searchPresets(label)[0], key, label);
    assert.ok(m.searchPresets(label.replace(/（.*）/, '')).includes(key), `${label} without its brackets`);
    assert.ok(m.searchPresets(m.PRESETS[key].defaults.name).includes(key), `${key} by its name ${m.PRESETS[key].defaults.name}`);
  }
  // A reading in hiragana: the search runs while the word is still unconverted kana, so the piece stays in the list
  // at every kana on the way.
  const READINGS = {
    floorbed: ['ゆかした', 'べっど'], lidbed: ['ふたしき', 'ゆかした'], longchestbed: ['ながもの', 'ちぇすとべっど'], tatamibed: ['たたみ', 'こあがり'],
    plasticchest: ['ぷらすちっく', 'たんす'], oshiirechest: ['おしいれ'], slidewardrobe: ['ひきど', 'わーどろーぶ'], foldcloset: ['おれど', 'くろーぜっと'],
    slideshelf: ['すらいど', 'ほんだな'], doorkitchen: ['ながしだい', 'ひらきど', 'だいどころ'], slidecupboard: ['しょっきだな', 'みずや', 'ひきど'],
    flaprange: ['れんじだい', 'ふらっぷ'], counterboard: ['かっぷぼーど', 'しょっきだな'], vanitydrawer: ['せんめんだい', 'かがみ'],
    vanityslide: ['せんめんだい', 'かがみ'], flapshoebox: ['げたばこ', 'ふらっぷ', 'うすがた'], slideshoebox: ['げたばこ', 'ひきど', 'くつばこ'],
    flaptvboard: ['てれびだい', 'ふらっぷ'], drawertvboard: ['てれびだい', 'ひきだし'], tatamiunit: ['たたみ', 'こあがり'],
  };
  assert.deepEqual(Object.keys(READINGS), NEW20);
  for (const [key, readings] of Object.entries(READINGS)) {
    for (const q of readings) {
      assert.match(q, /^[ぁ-んー]+$/, `${q} is hiragana`);
      for (let n = 1; n <= q.length; n++) {
        const typed = q.slice(0, n);
        assert.ok(m.searchPresets(typed).includes(key), `${typed} (on the way to ${q}) lists ${key}`);
      }
    }
  }
  // The whole results for the words of round 3 (best first, then catalog order).
  const SEARCHES = {
    フラップ: ['flapshoebox', 'flaptvboard', 'flaprange'],
    フラップ扉: ['flaptvboard', 'flaprange', 'flapshoebox'],
    ふた: ['lidbox', 'basket', 'lidbed', 'storagebench', 'floorbed', 'longchestbed', 'openbox'],
    蓋: ['storagebench', 'lidbox', 'basket', 'floorbed', 'lidbed', 'longchestbed'],
    畳: ['tatamibed', 'tatamiunit'],
    たたみ: ['tatamibed', 'tatamiunit'],
    小上がり: ['tatamibed', 'tatamiunit'],
    和室: ['closet', 'tatamibed', 'tatamiunit'],
    ゆかした: ['floorbed', 'lidbed', 'longchestbed'],
    マットレス: ['floorbed', 'lidbed', 'longchestbed'],
    長物: ['longchestbed', 'floorbed'],
    収納ベッド: ['bed', 'floorbed', 'lidbed', 'chestbed', 'liftbed', 'longchestbed', 'tatamibed'],
    チェストベッド: ['chestbed', 'longchestbed', 'floorbed'],
    ベッド: ['bed', 'chestbed', 'slatbed', 'loftbed', 'liftbed', 'miyabed', 'pipebed', 'bunkbed', 'floorbed', 'lidbed', 'longchestbed',
      'tatamibed', 'nightstand'],
    宮棚: ['miyabed', 'liftbed', 'floorbed', 'longchestbed'],
    チェスト: ['chestbed', 'longchestbed', 'lowchest', 'highchest', 'tallchest', 'sanitarychest', 'plasticchest', 'oshiirechest', 'chest',
      'floorbed'],
    プラスチック: ['plasticchest'],
    衣装ケース: ['clothcase', 'drawercase', 'longcase', 'plasticchest', 'oshiirechest'],
    押入れ: ['longcase', 'oshiirechest', 'closet'],
    おしいれ: ['closet', 'longcase', 'oshiirechest'],
    引き戸: ['slidewardrobe', 'slideshoebox', 'slidecupboard', 'toiletrack', 'undercounter'],
    ひきど: ['slidewardrobe', 'slidecupboard', 'slideshoebox'],
    折れ戸: ['foldcloset'],
    折戸: ['foldcloset'],
    クローゼット: ['wardrobe', 'foldcloset', 'clothcase', 'slidewardrobe'],
    ワードローブ: ['slidewardrobe', 'wardrobe'],
    スライド: ['slideshelf', 'slidewardrobe', 'flaprange', 'vanityslide', 'kitchenboard', 'kitchencounter'],
    本棚: ['bookshelf', 'doorshelf', 'slimshelf', 'slideshelf', 'wallunit'],
    ほんだな: ['bookshelf', 'doorshelf', 'slimshelf', 'slideshelf'],
    漫画: ['slideshelf'],
    まんが: ['slimshelf', 'slideshelf'],
    システムキッチン: ['systemkitchen', 'doorkitchen'],
    食器棚: ['cupboard', 'slidecupboard', 'kitchenboard', 'counterboard'],
    カップボード: ['counterboard', 'cupboard', 'slidecupboard'],
    レンジ台: ['flaprange', 'kitchenboard', 'kitchencounter', 'binrack'],
    家電: ['kitchenboard', 'flaprange', 'counterboard', 'kitchencounter'],
    ガラス: ['glasscase', 'cupboard', 'slidecupboard'],
    吊り戸: ['wallcabinet', 'counterboard'],
    洗面化粧台: ['vanity', 'vanitydrawer', 'vanityslide'],
    洗面台: ['vanity', 'vanitydrawer', 'vanityslide'],
    下駄箱: ['shoebox', 'tallshoebox', 'flapshoebox', 'slideshoebox'],
    げたばこ: ['shoebox', 'tallshoebox', 'flapshoebox', 'slideshoebox'],
    テレビ台: ['tvboard', 'flaptvboard', 'drawertvboard'],
    TV台: ['tvboard', 'flaptvboard', 'drawertvboard'],
    テレビ: ['tvboard', 'flaptvboard', 'drawertvboard'],
  };
  // (compared on the 88 of Version 11: a ハンガーラックの形 preset may match a word too, design 2026-11-18)
  for (const [q, want] of Object.entries(SEARCHES)) assert.deepEqual(old88(m.searchPresets(q)), want, q);
  // Each of the 20 is in one of those lists or more, and the older presets of each list keep their order.
  const listed = new Set(Object.values(SEARCHES).flat());
  for (const key of NEW20) assert.ok(listed.has(key), `${key} is pinned in a search`);
  for (const [q, want] of Object.entries(SEARCHES)) {
    const older = old68(want);
    assert.deepEqual(older, [...older].sort((a, b) => 0 || rank(q, b) - rank(q, a) || OLD68.indexOf(a) - OLD68.indexOf(b)), `${q}: catalog order on ties`);
  }
  // Several words: every one must match.
  assert.deepEqual(m.searchPresets('畳 ベッド'), ['tatamibed']);
  assert.deepEqual(m.searchPresets('引き戸 下駄箱'), ['slideshoebox']);
  assert.deepEqual(m.searchPresets('フラップ テレビ'), ['flaptvboard']);
  assert.deepEqual(m.searchPresets('洗面台 引き出し'), ['vanitydrawer', 'vanityslide']);
  assert.deepEqual(m.searchPresets('').slice(0, 88), [...OLD68, ...NEW20]);
});

// The score searchPresets gives one word for one preset (its rules, restated): only to check ties above.
function rank(q, key) {
  const t = m.normalizeText(q);
  const p = m.PRESETS[key];
  const label = m.normalizeText(p.label);
  const cat = m.CATEGORIES.find((c) => c.key === p.category).label;
  const words = p.keywords.map(m.normalizeText);
  if (label.startsWith(t)) return 100;
  if (label.includes(t)) return cat.split('・').map(m.normalizeText).includes(t) ? 81 : 80;
  if (words.includes(t)) return 70;
  if (words.some((k) => k.startsWith(t))) return 65;
  if (words.some((k) => k.includes(t))) return 60;
  if (m.normalizeText(cat).includes(t)) return 50;
  return m.normalizeText(p.note).includes(t) ? 40 : 0;
}

// ----------------------------------------------------------------------------- この上に置く, この中に置く (§2.1, §2.3)

// The compartments of the 20 that take boxes.
const HOLDING = {
  floorbed: ['宮棚'],
  lidbed: [],
  longchestbed: ['宮棚'],
  tatamibed: [],
  plasticchest: [],
  oshiirechest: [],
  slidewardrobe: ['引き戸の中'],
  foldcloset: ['枕棚', 'ハンガーパイプ'],
  slideshelf: [],
  doorkitchen: ['シンク下・左', 'シンク下・右', '調理台下・左', '調理台下・右', 'コンロ下・左', 'コンロ下・右'],
  slidecupboard: ['上の引き戸の中', '下の引き戸の中'],
  flaprange: [],
  counterboard: ['1段目・左から1', '1段目・左から2', '1段目・左から3', '1段目・左から4', 'カウンター', '4段目・左から1', '4段目・左から2',
    '4段目・左から3', '4段目・左から4'],
  vanitydrawer: ['扉の中・上', '扉の中・下', '鏡の裏・左', '鏡の裏・中', '鏡の裏・右'],
  vanityslide: ['鏡の裏・左', '鏡の裏・中', '鏡の裏・右'],
  flapshoebox: [],
  slideshoebox: ['引き戸の中'],
  flaptvboard: [],
  drawertvboard: [],
  tatamiunit: [],
};

test('この上に置く: holdsOnTop, placesOnTop and canHold for the 20, and the refusals', () => {
  const HOLD = ['plasticchest', 'slidewardrobe', 'slideshelf', 'doorkitchen', 'slidecupboard', 'flaprange', 'flapshoebox', 'slideshoebox',
    'flaptvboard', 'drawertvboard', 'tatamiunit'];
  for (const key of NEW20) {
    assert.equal(m.holdsOnTop(key), HOLD.includes(key), `${key} holdsOnTop`);
    assert.equal(m.placesOnTop(key), key === 'oshiirechest', `${key} placesOnTop`);
    assert.equal(m.canHold(piece(key), ROOM), HOLD.includes(key), `${key} canHold`);
  }
  const box = piece('openbox', 'f-box');
  const refusals = {
    floorbed: 'ベッド', lidbed: 'ベッド', longchestbed: 'ベッド', tatamibed: '畳ベッド', oshiirechest: '押入れチェスト', foldcloset: 'クローゼット',
    counterboard: 'カップボード', vanitydrawer: '洗面台', vanityslide: '洗面台',
  };
  assert.deepEqual(Object.keys(refusals), NEW20.filter((k) => !HOLD.includes(k)));
  for (const [key, name] of Object.entries(refusals)) {
    const s = piece(key);
    assert.equal(m.placementProblem(box, s, ROOM, [s, box]), `「${name}」の上には置けません。`, key);
  }
  // On the 畳ユニット (40 high) and on the プラスチックチェスト's wooden top (100): a box stands at its height.
  for (const [key, y] of [['tatamiunit', 40], ['plasticchest', 100], ['doorkitchen', 85], ['flaptvboard', 46]]) {
    const s = piece(key);
    const b = piece('filebox', 'f-file');
    assert.equal(m.placementProblem(b, s, ROOM, [s, b]), null, key);
    assert.deepEqual(m.findSpotOnTop([s], s, b), { x: 0, z: 0 }, key);
    assert.equal(m.effectiveY({ ...b, restsOn: s.id }, [s, b]), y, key);
  }
  // The 引き戸のワードローブ is 189 high: a box 51 cm or lower still fits under a 240 ceiling.
  const sw = piece('slidewardrobe');
  assert.equal(m.placementProblem(box, sw, ROOM, [sw, box]), null);
  assert.equal(m.placementProblem({ ...box, height: 52 }, sw, ROOM, [sw, box]), '「ワードローブ」の上に置くと天井（高さ240cm）にぶつかるため、載せられません。');
});

test('この中に置く: the compartments that take boxes; a flap, a lid, a drawer and a スライド式本棚 take none', () => {
  assert.deepEqual(Object.keys(HOLDING), NEW20);
  for (const key of NEW20) assert.deepEqual(m.holdingCells(piece(key)).map((c) => c.label), HOLDING[key], key);
  // Kind by kind over the 20: 棚, 扉, 引き戸 and ハンガー掛け hold boxes; フラップ扉, ふた, 引き出し, スライド棚 and なし never.
  for (const key of NEW20) {
    const s = piece(key);
    for (const c of m.computeCells(s)) {
      const takes = ['shelf', 'door', 'slide', 'hang'].includes(c.kind) && key !== 'slideshelf';
      assert.equal(m.holdsInCell(s, c), takes, `${key} ${c.label} (${c.kind})`);
    }
  }
  const box = piece('openbox', 'f-box');
  const refusal = (key, label) => {
    const s = piece(key);
    return m.cellPlacementProblem(box, s, m.computeCells(s).find((c) => c.label === label), [s, box]);
  };
  assert.equal(refusal('flaprange', 'フラップ扉の中'), '「レンジ台」の「フラップ扉の中」には置けません。');
  assert.equal(refusal('flapshoebox', '1段目・左'), '「下駄箱」の「1段目・左」には置けません。');
  assert.equal(refusal('lidbed', '床板下・足側'), '「ベッド」の「床板下・足側」には置けません。');
  assert.equal(refusal('slideshelf', '奥1段目'), '「スライド式本棚」の「奥1段目」には置けません。');
  assert.equal(refusal('slideshelf', '前・左3段目'), '「スライド式本棚」の「前・左3段目」には置けません。');
  // Only the スライド式本棚 says holdsInCells: false among the 20 (the units move).
  for (const key of NEW20) assert.equal(m.PRESETS[key].holdsInCells, key === 'slideshelf' ? false : undefined, key);
  // A box standing in a 扉 cell that is turned into a フラップ扉 stands on the floor from then on (the スライド棚 path).
  const tv = m.deepFreeze(piece('tvboard'));
  const left = m.computeCells(tv).find((c) => c.label === '左');
  const small = { ...piece('filebox', 'f-in'), restsOn: tv.id, restsIn: left.id, x: (left.x0 + left.x1) / 2, z: 0 };
  assert.equal(m.supportOf(small, [tv, small]), tv);
  const flapped = { ...tv, layout: m.setCellKind(tv.layout, left.id, 'flap') };
  assert.deepEqual(m.validateFurniture(flapped), []);
  assert.equal(m.findCell(flapped, left.id).kind, 'flap');
  assert.equal(m.supportOf(small, [flapped, small]), null, 'no support: the piece stands on the floor');
  assert.equal(m.effectiveY(small, [flapped, small]), 0);
  assert.equal(m.locationLabel(small, null, [flapped, small]).startsWith('テレビ台'), false);
  // The 押入れチェスト is a box for the 押し入れ: it goes on a top or into a compartment when added, and fits the 下段 and
  // the 上段 to the centimetre (74 deep behind the ふすま's 5 cm).
  const oc = piece('oshiirechest', 'f-oc');
  const closet = m.deepFreeze(piece('closet'));
  for (const label of ['上段', '下段']) {
    const cell = m.computeCells(closet).find((c) => c.label === label);
    assert.equal(m.cellPlacementProblem(oc, closet, cell, [closet, oc]), null, label);
    assert.ok(m.findSpotInCell([closet], closet, cell, oc), `a spot in the ${label}`);
    const sp = m.cellSpace(closet, cell);
    near([sp.z1 - sp.z0], [74], `${label}: 74 cm deep`);
  }
  assert.equal(m.fitsInCell(oc, closet, m.computeCells(closet).find((c) => c.label === '天袋')), false, 'too high for the 天袋');
  // …and nothing stands on or in it (a box itself).
  assert.deepEqual(m.holdingCells(oc), []);
  assert.equal(m.canHold(oc, ROOM), false);
  // Boxes in the new holding compartments: a 収納ボックス on the 枕棚 and under the rail of the 折れ戸のクローゼット, a
  // 衣装ケース behind the 引き戸 of the ワードローブ, a ファイルボックス under the シンク.
  const goesIn = (boxType, supType, label) => {
    const s = m.deepFreeze(piece(supType));
    const b = piece(boxType, `f-${boxType}-box`);
    const cell = m.computeCells(s).find((c) => c.label === label);
    const problem = m.cellPlacementProblem(b, s, cell, [s, b]);
    assert.equal(!!m.findSpotInCell([s], s, cell, b), problem === null, `${boxType} → ${supType} ${label}`);
    return problem;
  };
  assert.equal(goesIn('openbox', 'foldcloset', '枕棚'), null);
  assert.equal(goesIn('clothcase', 'foldcloset', 'ハンガーパイプ'), null);
  assert.equal(goesIn('clothcase', 'slidewardrobe', '引き戸の中'), null);
  assert.equal(goesIn('filebox', 'doorkitchen', 'シンク下・左'), null);
  assert.equal(goesIn('openbox', 'counterboard', 'カウンター'), null);
  assert.equal(goesIn('openbox', 'vanitydrawer', '扉の中・上'),
    '「収納ボックス」は「洗面台」の「扉の中・上」（幅34.8cm・奥行き47.4cm・高さ28.7cm）に入らないため、置けません。');
});

// ----------------------------------------------------------------------------------- the beds (§2.2, the bed rule)

test('床板下のふた beds: a 宮棚 like the other parts beds — parts, bedTop, 部品, validation, no legs', () => {
  // style lidbed takes a 宮棚; two of the four come with one.
  for (const key of ['floorbed', 'lidbed', 'longchestbed', 'tatamibed']) {
    const f = piece(key);
    const withMiya = key === 'floorbed' || key === 'longchestbed';
    assert.equal(m.takesMiya(key), true, key);
    assert.equal(m.takesMiya(f), true, key);
    assert.equal(m.isPartsBed(f), withMiya, `${key} isPartsBed`);
    assert.equal(m.hasParts(f), withMiya, `${key} hasParts`);
    assert.equal(m.isPartsDesk(f), false, key);
    assert.equal(m.isPartsVanity(f), false, key);
    assert.deepEqual(m.furnitureParts(f).map((p) => p.role), withMiya ? ['main', 'miya'] : ['main'], key);
    assert.deepEqual(m.bedLegs(f), [], `${key}: a closed base, no leg stands in a compartment`);
    assert.equal(m.deskSummary(f), null, key);
    assert.equal(m.vanitySummary(f), null, key);
    assert.equal(m.counterLayout(f), null, key);
    assert.equal(m.tableLayout(f), null, key);
    assert.equal(m.wagonLook(f), null, key);
    assert.equal(m.frontRule(f), null, key);
    assert.deepEqual(m.doorLeaves(f), [], key);
  }
  // Heights follow the app's bed rule: `height` is the mattress top, or the 宮棚's top on a parts bed (bedTop).
  assert.deepEqual(['floorbed', 'lidbed', 'longchestbed', 'tatamibed'].map((k) => m.bedTop(m.createFurniture(k))), [50, 56, 58, 45]);
  assert.deepEqual(m.bedSummary(m.createFurniture('floorbed')), { miya: { d: 18, h: 33 } });
  assert.deepEqual(m.bedSummary(m.createFurniture('longchestbed')), { miya: { d: 17, h: 22 } });
  assert.deepEqual(m.bedSummary(m.createFurniture('lidbed')), { miya: null });
  assert.deepEqual(m.bedSummary(m.createFurniture('tatamibed')), { miya: null });
  // The main part's name is no label prefix; the 宮棚's one cell is 宮棚.
  const fb = m.deepFreeze(piece('floorbed'));
  assert.deepEqual(m.furnitureParts(fb).map((p) => p.name), ['ベッド', '宮棚']);
  assert.equal(m.partFurniture(fb, 'main').partName, 'ベッド');
  // 部品: the 宮棚 comes off (W and H shrink by its size, the mattress stays where it is) and goes back on.
  const off = m.applyBedPart(fb, { part: 'miya', on: false });
  assert.deepEqual(off.errors, []);
  assert.deepEqual([off.patch.width, off.patch.height], [192, 50]);
  assert.equal(off.note, '宮棚を外したので、幅を192cm・高さを50cmにしました');
  assert.deepEqual(off.removed, [m.computeCells(fb).find((c) => c.partRole === 'miya').id]);
  const plain = m.deepFreeze({ ...fb, ...off.patch });
  assert.equal('blocks' in plain.layout, false, 'a plain bed again');
  assert.deepEqual(m.validateFurniture(plain), []);
  assert.equal(m.bedTop(plain), 50);
  // …and the cells of the bed itself do not move.
  const mainOf = (f) => m.computeCells(f).filter((c) => c.partRole === 'main').map((c) => [c.id, c.x0, c.x1, c.y0, c.y1, c.z0, c.z1]);
  assert.deepEqual(mainOf(plain).map(([id]) => id), mainOf(fb).map(([id]) => id));
  near(mainOf(plain).flatMap((c) => c.slice(3)), mainOf(fb).flatMap((c) => c.slice(3)), 'heights and depths as they were', 1e-9);
  near(mainOf(plain).flatMap((c) => [c[2] - c[1]]), mainOf(fb).flatMap((c) => [c[2] - c[1]]), 'widths as they were', 1e-9);
  assert.deepEqual(m.lidBedLayout(plain).lids.map((l) => [l.y0, l.y1, l.z0, l.z1]), m.lidBedLayout(fb).lids.map((l) => [l.y0, l.y1, l.z0, l.z1]));
  const on = m.applyBedPart(plain, { part: 'miya', on: true, d: 18, h: 33 });
  assert.deepEqual([on.patch.width, on.patch.height, on.errors], [210, 83, []]);
  const again = { ...plain, ...on.patch };
  assert.deepEqual(m.validateFurniture(again), []);
  assert.deepEqual(m.bedSummary(again), { miya: { d: 18, h: 33 } });
  assert.deepEqual(m.computeCells(again).map((c) => c.label), ['床板下・足側', '床板下・頭側', '引き出し・足側', '引き出し・頭側', '宮棚']);
  // The headless フタ式収納ベッド and the 畳ベッド get one too (default 24 × 22), and its size changes.
  for (const [key, w, h] of [['lidbed', 221, 78], ['tatamibed', 224, 67]]) {
    const f = m.deepFreeze(piece(key));
    const res = m.applyBedPart(f, { part: 'miya', on: true });
    assert.deepEqual(res.errors, [], key);
    assert.deepEqual([res.patch.width, res.patch.height], [w, h], key);
    assert.equal(res.note, `宮棚を付けたので、幅を${w}cm・高さを${h}cmにしました`, key);
    const next = m.deepFreeze({ ...f, ...res.patch });
    assert.deepEqual(m.validateFurniture(next), [], key);
    assert.equal(m.isPartsBed(next), true, key);
    assert.equal(m.bedTop(next), f.height, `${key}: the mattress stays at its height`);
    assert.deepEqual(m.bedSummary(next), { miya: { d: 24, h: 22 } }, key);
    assert.deepEqual(m.kindsFor(next, miyaKey(next)), ['shelf', 'void'], key);
    assert.deepEqual(m.kindsFor(next, 'main', 0), ['lid', 'drawer', 'void'], key);
    assert.deepEqual(m.kindsFor(next, 'main', 1), ['drawer', 'void'], key);
    const resized = m.applyBedPart(next, { part: 'miya', d: 30 });
    assert.deepEqual([resized.patch.width, resized.errors], [w + 6, []], key);
    // The compartments under the deck keep their place when the 宮棚 comes on: the bed is moved, not squeezed.
    const before = m.lidBedLayout(f), after = m.lidBedLayout(next);
    assert.deepEqual(after.lids.map((l) => l.id), before.lids.map((l) => l.id), key);
    near(after.lids.flatMap((l) => [l.x1 - l.x0, l.y0, l.y1, l.z0, l.z1]), before.lids.flatMap((l) => [l.x1 - l.x0, l.y0, l.y1, l.z0, l.z1]), key, 1e-9);
    assert.deepEqual([after.top, after.u, after.drawerDepth], [before.top, before.u, before.drawerDepth], key);
  }
  // Validation: one 宮棚 and nothing else; a desk part or a mirror cabinet on the bed is refused.
  const bad = (blocks) => m.validateFurniture({ ...fb, layout: { ...fb.layout, blocks } });
  const miya = fb.layout.blocks[0];
  assert.deepEqual(bad([miya, { ...miya, id: 'b-two' }]), ['同じ部品が2つあります', '区画のIDが正しくありません']);
  assert.deepEqual(bad([{ id: 'b-ped', role: 'pedestal', side: 'left', rows: [{ h: 1, cells: [{ id: 'c-p', kind: 'drawer', w: 1 }] }] }]), ['部品の種類が正しくありません']);
  assert.deepEqual(bad([{ id: 'b-cab', role: 'mirrorcab', rows: [{ h: 1, cells: [{ id: 'c-m', kind: 'door', w: 1 }] }] }]), ['部品の種類が正しくありません']);
  assert.deepEqual(bad([{ ...miya, rows: [{ h: 1, cells: [{ ...miya.rows[0].cells[0], kind: 'drawer' }] }] }]), ['区画の種類が正しくありません']);
  // A ふた below the top row is stored data the views draw closed: valid (validation never restricts kinds by row).
  const low = withRows(fb, [fb.layout.rows[1], fb.layout.rows[0]]);
  assert.deepEqual(m.validateFurniture(low), []);
  // この中に置く: only the 宮棚's shelf, as on the 跳ね上げ式ベッド.
  assert.deepEqual(m.holdingCells(fb).map((c) => c.label), ['宮棚']);
  assert.deepEqual(m.holdingCells(piece('liftbed')).map((c) => c.label), ['宮棚']);
});

test('fit rule: style lidbed fits each axis on its own and keeps 8 cm under a low bed', () => {
  // As made, no board is scaled.
  for (const key of ['floorbed', 'lidbed', 'longchestbed', 'tatamibed']) {
    const f = m.createFurniture(key);
    const main = m.furnitureParts(f)[0];
    const p = m.PRESETS[key].frame;
    assert.deepEqual([main.m.side, main.m.top, main.m.bottom, main.m.back, main.m.divider], [p.side, p.top, p.bottom, p.back, p.divider], key);
  }
  // Lower than its frame: only the vertical boards give way (the v1 rule would shrink every board by one scale).
  const low = m.createFurniture('lidbed', { height: 20 });
  const fm = m.frameMetrics(low);
  assert.deepEqual([fm.side, fm.back], [3, 1], 'sides and back as they are');
  close(fm.top + fm.bottom, 12, 'the vertical boards share what is left');
  const cells = m.computeCells(low);
  close(cells[0].y1 - cells[0].y0, 8, 'the compartment keeps 8 cm');
  assert.deepEqual(m.validateFurniture(low), []);
  // With three rows 8 cm are too little for them: the piece says so instead of drawing slivers.
  assert.deepEqual(m.validateFurniture(m.createFurniture('tatamibed', { height: 12 })), ['区画が小さすぎます。段や区画を減らすか、家具を大きくしてください']);
  // A parts bed fits its main part the same way (the 宮棚 keeps its exact frame).
  const fb = m.createFurniture('floorbed', { height: 60 });       // the mattress top at 27
  const main = m.furnitureParts(fb).find((p) => p.role === 'main');
  assert.equal(main.y1, 27);
  close(main.y1 - main.m.top - main.m.bottom - main.m.divider, 8, '8 cm for the two rows');
  assert.deepEqual([main.m.side, main.m.back], [4, 1]);
});

// --------------------------------------------------------------------- the pieces made of what exists (data only)

test('data-only presets: counters, mirror cabinets, tall doors and closed voids as the older pieces have them', () => {
  // システムキッチン（開き扉）: the システムキッチン's counter (sink over シンク前, cooktop and grill over グリル), closed voids,
  // plain doors below.
  const dk = m.deepFreeze(piece('doorkitchen'));
  const sk = piece('systemkitchen');
  const strip = (L) => JSON.parse(JSON.stringify(L));
  // (the bowl and the grill window end 1 and 3 cm above the first row's floor, which is 0.21 cm lower here)
  const flat = (L) => ({ ...strip(L), sink: { ...L.sink, y: null }, grill: { ...L.grill, y0: null } });
  assert.deepEqual(flat(m.counterLayout(dk)), flat(m.counterLayout(sk)), 'the same counter as the システムキッチン');
  near([m.counterLayout(dk).sink.y, m.counterLayout(dk).grill.y0], [67.21, 69.21], 'over the first row');
  assert.equal(m.counterLayout(dk).sink.deep, true, 'the bowl hangs into シンク前');
  assert.ok(m.counterLayout(dk).grill, 'a grill window in グリル');
  assert.deepEqual(m.frontRule(dk), { merge: false, glass: null, mirror: null, closed: true, mirrorFull: false, cx: 0, round1Glass: false });
  assert.deepEqual(m.doorLeaves(dk), [], 'today\'s plain doors');
  // 洗面化粧台（扉と引き出し）/（引き出し）: the 洗面化粧台's parts, counter and mirror leaves; under the counter one tall
  // wooden door over the two 扉 cells of its column (the shelf inside), and drawers.
  const v0 = piece('vanity');
  for (const key of ['vanitydrawer', 'vanityslide']) {
    const v = m.deepFreeze(piece(key));
    assert.equal(m.isPartsVanity(v), true, key);
    assert.deepEqual(m.vanitySummary(v), { mirrorcab: { d: 17, h: 93 } }, key);
    assert.deepEqual(strip(m.counterLayout(v)), strip(m.counterLayout(v0)), `${key}: the same counter as the 洗面化粧台`);
    const leaves = m.doorLeaves(v);
    const mirrors = leaves.filter((l) => l.face === 'mirror');
    assert.deepEqual(mirrors.map((l) => [l.cells.length, l.full, l.hinge]), [[1, true, 'left'], [1, true, 'left'], [1, true, 'right']], key);
    assert.deepEqual(mirrors.map((l) => [l.x0, l.x1, l.y0, l.y1]), m.doorLeaves(v0).filter((l) => l.face === 'mirror').map((l) => [l.x0, l.x1, l.y0, l.y1]), key);
    const wood = leaves.filter((l) => l.face === 'wood');
    if (key === 'vanityslide') assert.deepEqual(wood, [], 'all drawers under the counter');
    else {
      const label = new Map(m.computeCells(v).map((c) => [c.id, c.label]));
      assert.deepEqual(wood.map((l) => l.cells.map((id) => label.get(id))), [['扉の中・上', '扉の中・下']]);
      near([wood[0].x0, wood[0].x1, wood[0].y0, wood[0].y1], [-35.7, -0.9, 8, 73], 'one door, the counter down to the plinth');
      assert.equal(wood[0].hinge, 'left');
    }
    // Its cabinet comes off and goes back on like the 洗面化粧台's.
    const off = m.applyVanityPart(v, { part: 'mirrorcab', on: false });
    assert.deepEqual([off.patch.height, off.errors], [85, []], key);
    assert.deepEqual(m.validateFurniture({ ...v, ...off.patch }), [], key);
  }
  // カップボード (tallDoors): eight wooden one-cell leaves, hinged at the outer sides and in pairs.
  const cb = m.deepFreeze(piece('counterboard'));
  assert.deepEqual(m.frontRule(cb), { merge: true, glass: null, mirror: null, closed: false, mirrorFull: false, cx: 0, round1Glass: false });
  assert.deepEqual(m.doorLeaves(cb).map((l) => [l.cells.length, l.face, l.hinge]),
    [...Array(2).fill([1, 'wood', 'left']), ...Array(2).fill([1, 'wood', 'right']), ...Array(2).fill([1, 'wood', 'left']), ...Array(2).fill([1, 'wood', 'right'])]);
  // テレビ台（フラップ扉）(tallDoors, no 扉): no leaves; its flap is flapRuns' (variants.test.mjs).
  const tv = piece('flaptvboard');
  assert.equal(m.frontRule(tv).merge, true);
  assert.deepEqual(m.doorLeaves(tv), []);
  // The rest have today's fronts: no rule at all.
  for (const key of ['plasticchest', 'oshiirechest', 'slidewardrobe', 'foldcloset', 'slideshelf', 'slidecupboard', 'flaprange', 'flapshoebox',
    'slideshoebox', 'drawertvboard', 'tatamiunit']) {
    assert.equal(m.frontRule(piece(key)), null, key);
    assert.deepEqual(m.doorLeaves(piece(key)), [], key);
  }
  // None of the 20 has a wagon look, a table layout or a desk summary; counters only on the three above.
  for (const key of NEW20) {
    const f = piece(key);
    assert.equal(m.wagonLook(f), null, key);
    assert.equal(m.tableLayout(f), null, key);
    assert.equal(m.deskSummary(f), null, key);
    assert.equal(m.counterLayout(f) !== null, ['doorkitchen', 'vanitydrawer', 'vanityslide'].includes(key), `${key} counterLayout`);
    assert.equal(m.hasParts(f), ['floorbed', 'longchestbed', 'vanitydrawer', 'vanityslide'].includes(key), `${key} hasParts`);
    assert.equal(m.bedSummary(f) !== null, m.styleOf(f) === 'lidbed', `${key} bedSummary`);
    assert.equal(m.vanitySummary(f) !== null, m.styleOf(f) === 'vanity', `${key} vanitySummary`);
  }
});

// ------------------------------------------------------------------------------------------ in a room

test('in a room: every new piece finds a free spot, fits, and a second one stands beside the first', () => {
  for (const key of NEW20) {
    const f = piece(key);
    const spot = m.findFreeSpot([], ROOM, f);
    assert.ok(spot && m.fitsAt(f, ROOM, spot.x, spot.z), `${key}: ${JSON.stringify(spot)}`);
    const first = { ...f, ...spot };
    const next = m.findFreeSpot([first], ROOM, { ...f, id: `${f.id}-2` });
    assert.ok(next, `${key}: a second one`);
    assert.equal(m.overlaps(first, { ...f, id: `${f.id}-2`, ...next }), false, `${key}: beside the first`);
    assert.equal(m.effectiveY(first, [first]), 0, `${key} stands on the floor`);
    assert.equal(m.formatDims(f), `W${m.formatCm(f.width)} × D${m.formatCm(f.depth)} × H${m.formatCm(f.height)} cm`);
  }
});
