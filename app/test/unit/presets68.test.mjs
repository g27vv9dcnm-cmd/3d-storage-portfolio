// Design 2026-11-06 (家じゅうの収納 第2弾: 46 → 68 presets) model, the catalog: the 22 presets by place after `custom`
// and the categories by place (§1.1–§1.4, §1.7, §2.1, Appendix A), their keywords and the searches (§1.5), the flags
// read from the preset and never stored (§0), their compartments (§1's computed tables, CELL_MIN), この上に置く,
// この中に置く and the boxes that fit (§1.6), and the 吊り戸棚 as a wall piece at 150 cm (M12).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../js/model.js';
import { OLD68, old68 } from './keys-lib.mjs';

const EPS = 1e-9;
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} ≉ ${b}`);
// The design's tables give cm to 0.01.
const near = (actual, expected, msg, tol = 0.01) => {
  assert.equal(actual.length, expected.length, msg);
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) <= tol + EPS, `${msg ?? ''} [${i}] ${v} ≉ ${expected[i]}`));
};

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

// ------------------------------------------------------------------------------------- catalog (§1.7, §2.1)

// (Design 2026-11-12 adds 20 after these 68, each in its own category: presets88. The blocks and counts here are
// those of the 68.)
test('catalog: 68 presets, the 22 of round 2 after custom in four place blocks', () => {
  assert.equal(m.PRESET_KEYS.length, 93);   // + ハンガーラックの形 (design 2026-11-18)
  assert.deepEqual(m.PRESET_KEYS.slice(0, 68), OLD68);
  assert.deepEqual(m.PRESET_KEYS.slice(0, 46), OLD46);
  assert.deepEqual(m.PRESET_KEYS.slice(46, 68), NEW22);
  assert.deepEqual(m.CATEGORIES.slice(6), [
    { key: 'kitchen', label: 'キッチン', place: true }, { key: 'washroom', label: '洗面所・トイレ', place: true },
    { key: 'entrance', label: '玄関', place: true }, { key: 'living', label: 'リビング', place: true },
  ]);
  assert.equal(m.CATEGORIES.length, 10);
  for (const c of m.CATEGORIES.slice(0, 6)) assert.equal('place' in c, false, c.key);
  const counts = Object.fromEntries(m.CATEGORIES.map((c) => [c.key, OLD68.filter((k) => m.PRESETS[k].category === c.key).length]));
  assert.deepEqual(counts, { desk: 9, bed: 8, shelf: 10, storage: 10, small: 8, other: 1, kitchen: 8, washroom: 5, entrance: 4, living: 5 });
  // Each category is one block of the catalog, in CATEGORIES order.
  const cats = OLD68.map((k) => m.PRESETS[k].category);
  assert.deepEqual(cats.filter((c, i) => i === 0 || c !== cats[i - 1]), m.CATEGORIES.map((c) => c.key));
  assert.ok(Object.isFrozen(m.PRESET_KEYS) && Object.isFrozen(m.CATEGORIES) && Object.isFrozen(m.CATEGORIES[6]));
  assert.ok(Object.isFrozen(m.PRESETS.vanity.defaults.blocks) && Object.isFrozen(m.PRESETS.vanity.defaults.blocks[0].rows[0].kinds));
});

test('label, name, category, style, size, colour and note (Appendix A)', () => {
  const table = {
    cupboard: ['食器棚', '食器棚', 'kitchen', 'box', [70, 45, 201], '#4f3a2c', 'ガラス扉・引き出し・下に扉'],
    kitchenboard: ['キッチンボード', 'キッチンボード', 'kitchen', 'box', [80, 45, 195], '#ebe6dd', 'レンジ台・スライド棚付き'],
    systemkitchen: ['システムキッチン', 'システムキッチン', 'kitchen', 'box', [255, 65, 85], '#efede8', 'シンク・コンロの下に引き出し'],
    wallcabinet: ['吊り戸棚', '吊り戸棚', 'kitchen', 'box', [90, 37.5, 50], '#efede8', '壁の高いところに付ける戸棚'],
    kitchencounter: ['キッチンカウンター', 'キッチンカウンター', 'kitchen', 'wagon', [80, 45, 85], '#f1f1ee', '天板に家電・スライド棚付き'],
    gapwagon: ['すき間ワゴン', 'すき間ワゴン', 'kitchen', 'wagon', [18, 48.5, 171.5], '#f3f2ee', '幅18cm・すき間から引き出す'],
    binrack: ['ゴミ箱上ラック', 'ゴミ箱上ラック', 'kitchen', 'box', [80, 46, 180], '#5b4033', '下にゴミ箱・上にレンジ'],
    pantry: ['パントリー収納', 'パントリー収納', 'kitchen', 'box', [60, 43, 180], '#4e3b2f', '食品や日用品のストックに'],
    vanity: ['洗面化粧台', '洗面台', 'washroom', 'vanity', [75, 50, 178], '#f4f4f2', '鏡の裏と洗面台の下に収納'],
    laundryrack: ['ランドリーラック', 'ランドリーラック', 'washroom', 'rack', [75, 55, 183], '#f0f0ee', '洗濯機の上に棚2段'],
    sanitarychest: ['サニタリーチェスト', 'サニタリーチェスト', 'washroom', 'box', [45, 30, 180], '#f2f1ec', '奥行き30cm・引き出し4段'],
    laundrywagon: ['ランドリーワゴン', 'ランドリーワゴン', 'washroom', 'wagon', [41, 30, 93.5], '#f2f2f0', 'キャスター付き・かご2段'],
    toiletrack: ['トイレラック', 'トイレラック', 'washroom', 'box', [40, 16, 60], '#f4f2ee', '奥行き16cm・引き戸'],
    shoebox: ['下駄箱', '下駄箱', 'entrance', 'box', [75.2, 35, 101], '#f2f1ec', '開き戸・靴が約15足'],
    tallshoebox: ['背の高い下駄箱', '下駄箱', 'entrance', 'box', [75.2, 35, 184.5], '#7a5a43', '左の扉が姿見・靴が約25足'],
    shoerack: ['シューズラック', 'シューズラック', 'entrance', 'rack', [66, 25, 87], '#f2f2f0', '6段・天板に鍵を置ける'],
    umbrellastand: ['傘立て', '傘立て', 'entrance', 'bin', [22, 12, 50], '#f3f3f0', '長傘を立てて入れる'],
    tvboard: ['テレビ台', 'テレビ台', 'living', 'box', [150, 29.6, 31.1], '#4b3d33', '真ん中が棚・左右に扉'],
    centertable: ['センターテーブル', 'センターテーブル', 'living', 'table', [100, 45, 38], '#b8936a', '引き出し付きの低いテーブル'],
    undercounter: ['カウンター下収納', 'カウンター下収納', 'living', 'box', [75, 29.6, 84.9], '#d9c3a0', '奥行き約30cm・引き戸'],
    randoseru: ['ランドセルラック', 'ランドセルラック', 'living', 'box', [46, 28.7, 76.3], '#93785f', '上にランドセル・教科書の棚'],
    toyrack: ['おもちゃ収納', 'おもちゃ収納', 'living', 'box', [99, 44, 56], '#f2f1ec', 'ボックスを引き出す3列'],
  };
  assert.deepEqual(Object.keys(table), NEW22);
  for (const [key, row] of Object.entries(table)) {
    const p = m.PRESETS[key];
    const f = m.createFurniture(key);
    assert.equal(f.type, key);
    assert.deepEqual([p.label, f.name, p.category, p.style, [f.width, f.depth, f.height], f.color, p.note], row, key);
    assert.equal(m.styleOf(f), row[3], `${key} styleOf`);
  }
});

// ------------------------------------------------------------------------------------------ keywords (§1.5)

const DESK_WORDS = ['机', 'つくえ', 'デスク', 'ワークデスク'];
const SHELF_WORDS = ['棚', 'たな', 'ラック', 'シェルフ'];
const BED_WORDS = ['ベッド', '寝台'];
const KITCHEN_WORDS = ['キッチン', '台所', 'だいどころ', 'キッチン収納'];
const WASH_WORDS = ['洗面所', 'せんめんじょ', '脱衣所', '洗面所収納', 'だついじょ'];
const ENTRANCE_WORDS = ['玄関', 'げんかん', '玄関収納'];
const SHOE_WORDS = ['靴', 'くつ', 'シューズ', '靴箱'];
const LIVING_WORDS = ['リビング', '居間', 'リビング収納'];
const KIDS = ['子供', 'こども', 'キッズ'];

test('keywords, and the additions to キャビネット, スチールラック, 学習机 and 二段ベッド', () => {
  const keywords = {
    cupboard: [...KITCHEN_WORDS, '食器棚', 'しょっきだな', '食器', 'カップボード', 'ガラス', '引き出し'],
    kitchenboard: [...KITCHEN_WORDS, 'キッチンボード', 'レンジ台', 'レンジボード', '食器棚', '家電', '引き出し'],
    systemkitchen: [...KITCHEN_WORDS, 'システムキッチン', 'シンク', 'コンロ', '流し台', 'ながしだい', '作り付け', '引き出し'],
    wallcabinet: [...KITCHEN_WORDS, '吊り戸棚', '吊戸棚', 'つりとだな', 'アッパーキャビネット', 'トイレの吊り戸棚', '壁', 'つり戸棚'],
    kitchencounter: [...KITCHEN_WORDS, 'キッチンカウンター', 'カウンター', 'レンジ台', 'キャスター', '間仕切り', '引き出し'],
    gapwagon: [...KITCHEN_WORDS, 'すき間', '隙間', 'すきま', 'スリム', 'キャスター', '冷蔵庫', '調味料', '洗面所のすき間', '隙間ワゴン',
      'すきまワゴン', '隙間収納', 'すき間収納'],
    binrack: [...KITCHEN_WORDS, ...SHELF_WORDS, 'ゴミ箱', 'ごみ箱', 'ダストボックス', 'レンジ台', 'レンジラック', '分別', 'ごみばこ'],
    pantry: [...KITCHEN_WORDS, 'パントリー', 'キッチンストッカー', 'ストッカー', 'ストック', '食品', '戸棚'],
    vanity: [...WASH_WORDS, '洗面台', '洗面', '鏡', 'かがみ', 'ミラー', '三面鏡', 'ミラーキャビネット', 'せんめんだい'],
    laundryrack: [...WASH_WORDS, ...SHELF_WORDS, 'ランドリー', '洗濯機', 'せんたくき', '洗濯機ラック', '洗濯'],
    sanitarychest: [...WASH_WORDS, 'サニタリー', 'タオル', '下着', '洗剤', 'スリム', '引き出し', 'サニタリー収納', 'タオル収納'],
    laundrywagon: [...WASH_WORDS, 'ランドリー', '洗濯かご', 'ランドリーバスケット', 'かご', 'バスケット', 'キャスター', '脱衣かご',
      'だついかご'],
    toiletrack: ['トイレ', 'お手洗い', 'トイレットペーパー', 'ペーパー', '薄型', '引き戸', '掃除用品', 'トイレ収納', 'トイレ棚'],
    shoebox: [...ENTRANCE_WORDS, ...SHOE_WORDS, 'げたばこ', 'シューズボックス', '扉', 'げた箱', 'くつばこ', '靴入れ'],
    tallshoebox: [...ENTRANCE_WORDS, ...SHOE_WORDS, 'げたばこ', 'シューズボックス', '鏡', '姿見', 'ミラー', 'げた箱', 'くつばこ', '靴入れ'],
    shoerack: [...ENTRANCE_WORDS, ...SHOE_WORDS, ...SHELF_WORDS, '靴棚', 'くつだな'],
    umbrellastand: [...ENTRANCE_WORDS, '傘', 'かさ', 'かさたて', '傘立', 'アンブレラ', '傘たて', 'かさ立て'],
    tvboard: [...LIVING_WORDS, 'テレビ', 'TV', 'テレビボード', 'ローボード', 'AVボード', 'レコーダー', 'ゲーム機', 'TVボード', 'TV台',
      'テレビラック', 'てれびだい'],
    centertable: [...LIVING_WORDS, 'テーブル', 'ローテーブル', 'リビングテーブル', 'ちゃぶ台', 'リモコン', 'ちゃぶだい'],
    undercounter: [...LIVING_WORDS, 'カウンター', 'カウンター下', 'キッチンカウンター', 'ダイニング', '引き戸', '薄型'],
    randoseru: [...LIVING_WORDS, ...SHELF_WORDS, 'ランドセル', '教科書', '学校', '子ども', '学用品', 'リビング学習', ...KIDS],
    toyrack: [...LIVING_WORDS, 'おもちゃ', '玩具', 'おもちゃ箱', 'トイラック', '子ども', 'ボックス', ...KIDS],
  };
  assert.deepEqual(Object.keys(keywords), NEW22);
  for (const [key, words] of Object.entries(keywords)) {
    assert.deepEqual(m.PRESETS[key].keywords, words, key);
    assert.ok(words.length >= 7, `${key}: ${words.length} keywords`);
  }
  // The four older presets that get words (appended at the end of their arrays); studydesk's are pinned here only.
  assert.deepEqual(m.PRESETS.studydesk.keywords, [...DESK_WORDS, '勉強机', '学習デスク', '子ども', '上棚', 'ワゴン', ...KIDS]);
  assert.deepEqual(m.PRESETS.bunkbed.keywords, [...BED_WORDS, '二段ベッド', '2段ベッド', 'にだん', '子ども', 'はしご', ...KIDS]);
  assert.deepEqual(m.PRESETS.steelrack.keywords, [...SHELF_WORDS, 'メタルラック', 'スチール', 'パイプ', 'キッチンラック']);
  assert.deepEqual(m.PRESETS.cabinet.keywords, ['戸棚', '収納棚', 'サイドボード', '扉', '引き出し', '棚', 'たな', 'リビングボード', 'リビング収納']);
  const ends = { studydesk: KIDS, bunkbed: KIDS, steelrack: ['キッチンラック'], cabinet: ['リビングボード', 'リビング収納'] };
  for (const [key, tail] of Object.entries(ends)) assert.deepEqual(m.PRESETS[key].keywords.slice(-tail.length), tail, key);
});

// ------------------------------------------------------------------------- rows and flags (§1.1–§1.4, §0)

test('rows, weights, kinds and labels, and the 洗面化粧台\'s mirror cabinet', () => {
  const comp = (k) => m.PRESETS[k].defaults.rows.map((r) => [r.h, (r.w ?? []).join(':'), r.kinds.join('+'), (r.labels ?? []).filter(Boolean).join('+')]);
  const blocks = (k) => (m.PRESETS[k].defaults.blocks ?? []).map((b) => [b.role, b.side ?? null, b.w ?? null, b.d ?? null, b.h ?? null, b.rows.map((r) => `${r.h}:${r.kinds.join('+')}`)]);
  const doors = (h) => [h, '', 'door+door', ''];
  const shelf = (h, label = '') => [h, '', 'shelf', label];
  const drawer = (h, label = '') => [h, '', 'drawer', label];
  assert.deepEqual(comp('cupboard'), [doors(5.05), doors(5.05), drawer(1.2), doors(5.6)]);
  assert.deepEqual(comp('kitchenboard'), [doors(5.3), shelf(4.9, 'レンジ台'), [3.4, '', 'drawer+tray', '引き出し+スライド棚'], doors(3.9)]);
  assert.deepEqual(comp('systemkitchen'), [
    [1.5, '1.2:1.2:1', 'void+drawer+void', 'シンク前+調理台下・1段目+グリル'],
    [2.4, '1.2:1.2:1', 'drawer+drawer+drawer', 'シンク下・上+調理台下・2段目+コンロ下・上'],
    [3.2, '1.2:1.2:1', 'drawer+drawer+drawer', 'シンク下・下+調理台下・3段目+コンロ下・下'],
  ]);
  assert.deepEqual(comp('wallcabinet'), [doors(1), doors(1)]);
  assert.deepEqual(comp('kitchencounter'), [[3.8, '2:1', 'tray+drawer', 'スライド棚+引き出し'], [3.6, '2:1', 'door+door', '']]);
  assert.deepEqual(comp('gapwagon'), [shelf(3.65), shelf(3.65), shelf(1.85), shelf(1.9), shelf(3.45)]);
  assert.deepEqual(comp('binrack'), [[4.1, '2:1', 'door+door', ''], shelf(4.9, '電子レンジ'), [8.3, '', 'void', 'ゴミ箱']]);
  assert.deepEqual(comp('pantry'), [doors(9.5), doors(7)]);
  assert.deepEqual(comp('vanity'), [[1, '', 'door+door', '洗面台の下・左+洗面台の下・右']]);
  assert.deepEqual(comp('laundryrack'), [shelf(2.65, '上の棚'), shelf(1.9, '下の棚'), [12.95, '', 'void', '洗濯機']]);
  assert.deepEqual(comp('sanitarychest'), [doors(5.5), shelf(3.8), ...Array(4).fill(drawer(1.6)), shelf(0.9, '体重計')]);
  assert.deepEqual(comp('laundrywagon'), [drawer(2.65, '上のかご'), [2, '', 'void', ''], drawer(3.9, '下のかご')]);
  assert.deepEqual(comp('toiletrack'), [[1, '', 'slide', '引き戸の中']]);
  assert.deepEqual(comp('shoebox'), Array(5).fill(doors(1)));
  assert.deepEqual(comp('tallshoebox'), Array(8).fill(doors(1)));
  assert.deepEqual(comp('shoerack'), Array(6).fill(shelf(1)));
  assert.deepEqual(comp('umbrellastand'), [shelf(1, '傘立ての中')]);
  assert.deepEqual(comp('tvboard'), [[1, '1:2:1', 'door+shelf+door', '']]);
  assert.deepEqual(comp('centertable'), [drawer(0.3, '引き出し'), [0.7, '', 'void', '']]);
  assert.deepEqual(comp('undercounter'), [[1, '', 'slide', '引き戸の中']]);
  assert.deepEqual(comp('randoseru'), [[3.24, '', 'shelf+shelf+shelf', ''], drawer(1.05), shelf(2.31)]);
  assert.deepEqual(comp('toyrack'), [[1.1, '', 'drawer+drawer+drawer', ''], [2.4, '', 'drawer+drawer+drawer', ''], [1.2, '', 'shelf+shelf+shelf', '']]);
  // The one preset of the 22 with parts: the mirror cabinet, a block of role mirrorcab (d 17, h 93, three doors).
  for (const k of NEW22) assert.deepEqual(blocks(k), k === 'vanity' ? [['mirrorcab', null, null, 17, 93, ['1:door+door+door']]] : [], k);
  assert.equal(m.PRESETS.vanity.defaults.blocks[0].rows[0].labels, undefined, 'the cabinet keeps its default labels, not stored ones');
  const v = m.createFurniture('vanity');
  assert.equal(v.layout.blocks.length, 1);
  assert.equal(v.layout.blocks[0].role, 'mirrorcab');
  assert.deepEqual(m.computeCells(v).map((c) => c.label), ['洗面台の下・左', '洗面台の下・右', '鏡の裏・左', '鏡の裏・中', '鏡の裏・右']);
});

const FLAG_KEYS = ['look', 'tallDoors', 'mirrorDoors', 'closedVoids', 'top', 'openVoid', 'woodTop', 'hooks', 'wall', 'trays',
  'holdsOnTop', 'placeOnTop', 'holdsInCells'];
// The flags of §0 per preset (left out = absent).
const FLAGS = {
  cupboard: { look: 'cupboard', tallDoors: true },
  kitchenboard: { tallDoors: true, trays: true },
  systemkitchen: { top: 'kitchen', closedVoids: true },
  wallcabinet: { wall: true, tallDoors: true, holdsOnTop: false },
  kitchencounter: { trays: true },
  gapwagon: { look: 'side', holdsOnTop: false, holdsInCells: false },
  binrack: { trays: true },
  pantry: {},
  vanity: { top: 'vanity', holdsOnTop: false },
  laundryrack: { openVoid: true, holdsOnTop: false },
  sanitarychest: { tallDoors: true },
  laundrywagon: { look: 'laundry', holdsOnTop: false },
  toiletrack: {},
  shoebox: { tallDoors: true },
  tallshoebox: { tallDoors: true, mirrorDoors: 'left' },
  shoerack: { woodTop: true },
  umbrellastand: { holdsOnTop: false, holdsInCells: false },
  tvboard: { tallDoors: true },
  centertable: {},
  undercounter: {},
  randoseru: { hooks: 2 },
  toyrack: { look: 'bins' },
};

test('frames, flags and looks: preset-level, never stored', () => {
  const f = (side, top, bottom, back, divider) => ({ side, top, bottom, back, divider });
  const frames = {
    cupboard: f(1.8, 3, 9, 2.5, 2.5), kitchenboard: f(2.5, 6, 8, 2, 2), systemkitchen: f(1.8, 4, 10, 8, 1),
    wallcabinet: f(1.8, 1.8, 1.8, 0.6, 1.8), kitchencounter: f(1.5, 2.5, 7, 7, 1.5), gapwagon: f(2.25, 2, 10.5, 5.5, 3),
    binrack: f(2, 2, 1, 3, 2), pantry: f(1.8, 2, 8, 0.6, 1.8), vanity: f(1.8, 12, 8, 0.6, 1.8),
    laundryrack: f(2, 2, 2, 0.3, 2), sanitarychest: f(1.8, 1.8, 0, 0.6, 1.5), laundrywagon: f(0.5, 0, 8, 0.5, 0),
    toiletrack: f(1.5, 1.8, 2.2, 0.5, 1.5), shoebox: f(1.8, 2, 10, 0.6, 1.5), tallshoebox: f(1.8, 2, 10, 1.5, 1.5),
    shoerack: f(2, 1.8, 3, 0.3, 1.2), umbrellastand: f(0.8, 0, 0.8, 0.8, 0.8), tvboard: f(1.8, 2.5, 5.5, 3.2, 1.8),
    centertable: f(4, 2.5, 0, 1, 1.5), undercounter: f(1.5, 2.5, 3, 0.6, 1.5), randoseru: f(1.5, 1.8, 5.5, 1.5, 1.5),
    toyrack: f(1.8, 1.8, 3.6, 0.6, 1.8),
  };
  assert.deepEqual(Object.keys(frames), NEW22);
  assert.deepEqual(Object.keys(FLAGS), NEW22);
  for (const key of NEW22) {
    const p = m.PRESETS[key];
    assert.deepEqual(p.frame, frames[key], `${key} frame`);
    for (const flag of FLAG_KEYS) assert.equal(p[flag], FLAGS[key][flag], `${key} ${flag}`);
    assert.equal(p.placeOnTop, undefined, `${key}: nothing of round 2 goes on a top`);
  }
  // The flags round 2 adds are on none of the 46 older presets.
  for (const key of OLD46) {
    for (const flag of ['tallDoors', 'mirrorDoors', 'closedVoids', 'top', 'openVoid', 'woodTop', 'hooks', 'trays', 'holdsInCells']) {
      assert.equal(m.PRESETS[key][flag], undefined, `${key} ${flag}`);
    }
  }
  // A piece, a template and a piece made from it carry none of them; only the 吊り戸棚 gets y (its place field).
  const PIECE_KEYS = ['roomId', 'name', 'type', 'x', 'z', 'rotation', 'width', 'depth', 'height', 'color', 'layout'];
  for (const key of NEW22) {
    const piece = m.createFurniture(key);
    assert.deepEqual(Object.keys(piece).sort(), [...PIECE_KEYS, ...(key === 'wallcabinet' ? ['y'] : [])].sort(), key);
    for (const flag of FLAG_KEYS) assert.equal(flag in piece, false, `${key} stores no ${flag}`);
    assert.deepEqual(m.validateFurniture(piece), [], key);
    const t = m.templateFromFurniture({ id: `f-${key}`, ...piece, x: 40, z: -20 });
    assert.deepEqual(Object.keys(t).sort(), ['color', 'depth', 'height', 'layout', 'name', 'type', 'width'], `${key} template`);
    const back = m.furnitureFromTemplate(t);
    for (const flag of FLAG_KEYS) assert.equal(flag in back, false, `${key} from a template: no ${flag}`);
    assert.equal(back.y, key === 'wallcabinet' ? 150 : undefined, `${key} y from a template`);
    assert.deepEqual(m.validateFurniture(back), [], `${key} from a template`);
  }
  // The looks: preset-level (lookOf reads them; nothing is written to the piece).
  const looks = Object.fromEntries(NEW22.filter((k) => m.PRESETS[k].look).map((k) => [k, m.PRESETS[k].look]));
  assert.deepEqual(looks, { cupboard: 'cupboard', gapwagon: 'side', laundrywagon: 'laundry', toyrack: 'bins' });
  for (const key of NEW22) assert.equal(m.lookOf(m.createFurniture(key)), m.PRESETS[key].look ?? null, `${key} lookOf`);
});

// ------------------------------------------------------------------------------ compartments (§1 tables)

// Per preset: rows top → bottom (parts in order) as [y0, y1, [widths left → right]], and the depth (per part).
const COMPUTED = {
  cupboard: { rows: [[143.76, 198, [31.95, 31.95]], [87.03, 141.26, [31.95, 31.95]], [71.64, 84.53, [66.4]], [9, 69.14, [31.95, 31.95]]], depth: 42.5 },
  kitchenboard: { rows: [[136, 189, [36.5, 36.5]], [85, 134, [75]], [49, 83, [36.5, 36.5]], [8, 47, [36.5, 36.5]]], depth: 43 },
  systemkitchen: { rows: [[66.42, 81, [88.02, 88.02, 73.35]], [42.1, 65.42, [88.02, 88.02, 73.35]], [10, 41.1, [88.02, 88.02, 73.35]]], depth: 57 },
  wallcabinet: { rows: [[25.9, 48.2, [42.3, 42.3]], [1.8, 24.1, [42.3, 42.3]]], depth: 36.9 },
  kitchencounter: { rows: [[44.5, 82.5, [50.33, 25.17]], [7, 43, [50.33, 25.17]]], depth: 38 },
  gapwagon: { rows: [[132.5, 169.5, [13.5]], [92.49, 129.5, [13.5]], [70.74, 89.49, [13.5]], [48.48, 67.74, [13.5]], [10.5, 45.48, [13.5]]], depth: 43 },
  binrack: { rows: [[137, 178, [49.33, 24.67]], [86, 135, [76]], [1, 84, [76]]], depth: 43 },
  pantry: { rows: [[81.16, 178, [27.3, 27.3]], [8, 79.36, [27.3, 27.3]]], depth: 42.4 },
  vanity: { rows: [[8, 73, [34.8, 34.8]], [95, 170, [23, 23, 23]]], depth: [49.4, 16] },
  laundryrack: { rows: [[154.5, 181, [71]], [133.5, 152.5, [71]], [2, 131.5, [71]]], depth: 54.7 },
  sanitarychest: { rows: [[122.14, 178.2, [19.95, 19.95]], [81.91, 120.64, [41.4]], [64.1, 80.41, [41.4]], [46.29, 62.6, [41.4]],
    [28.48, 44.79, [41.4]], [10.67, 26.98, [41.4]], [0, 9.17, [41.4]]], depth: 29.4 },
  laundrywagon: { rows: [[67, 93.5, [40]], [47, 67, [40]], [8, 47, [40]]], depth: 29.5 },
  toiletrack: { rows: [[2.2, 58.2, [37]]], depth: 15.5 },
  shoebox: { rows: [[82.4, 99], [64.3, 80.9], [46.2, 62.8], [28.1, 44.7], [10, 26.6]].map(([a, b]) => [a, b, [35.05, 35.05]]), depth: 34.4 },
  tallshoebox: { rows: Array.from({ length: 8 }, (_, i) => [162.25 - 21.75 * i, 182.5 - 21.75 * i, [35.05, 35.05]]), depth: 33.5 },
  shoerack: { rows: Array.from({ length: 6 }, (_, i) => [72.5 - 13.9 * i, 85.2 - 13.9 * i, [62]]), depth: 24.7 },
  umbrellastand: { rows: [[0.8, 50, [20.4]]], depth: 11.2 },
  tvboard: { rows: [[5.5, 28.6, [35.7, 71.4, 35.7]]], depth: 26.4 },
  centertable: { rows: [[25.3, 35.5, [92]], [0, 23.8, [92]]], depth: 44 },
  undercounter: { rows: [[3, 82.4, [72]]], depth: 29 },
  randoseru: { rows: [[42.1, 74.5, [13.33, 13.33, 13.33]], [30.1, 40.6, [43]], [5.5, 28.6, [43]]], depth: 27.2 },
  toyrack: { rows: [[43.2, 54.2, [30.6, 30.6, 30.6]], [17.4, 41.4, [30.6, 30.6, 30.6]], [3.6, 15.6, [30.6, 30.6, 30.6]]], depth: 43.4 },
};

test('computed compartments: the tables of §1.1–§1.4', () => {
  assert.deepEqual(Object.keys(COMPUTED), NEW22);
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
  // The x ranges the tables give.
  const sk = m.computeCells(m.createFurniture('systemkitchen')).filter((c) => c.row === 0);
  near(sk.flatMap((c) => [c.x0, c.x1]), [-125.7, -37.68, -36.68, 51.35, 52.35, 125.7], 'システムキッチン columns');
  const sb = m.computeCells(m.createFurniture('shoebox')).filter((c) => c.row === 0);
  near(sb.flatMap((c) => [c.x0, c.x1]), [-35.8, -0.75, 0.75, 35.8], '下駄箱 columns');
  const tv = m.computeCells(m.createFurniture('tvboard'));
  assert.deepEqual(tv.map((c) => c.label), ['左', '中', '右']);
  // The 吊り戸棚 in the room: 151.8–198.2 (it hangs at 150).
  const wc = piece('wallcabinet');
  const y = m.effectiveY(wc, [wc]);
  const wcCells = m.computeCells(wc);
  near([y + Math.min(...wcCells.map((c) => c.y0)), y + Math.max(...wcCells.map((c) => c.y1))], [151.8, 198.2], '吊り戸棚 in the room');
});

test('valid, ids unique, layout normalized, cells filling their parts', () => {
  for (const key of NEW22) {
    const f = m.createFurniture(key);
    assert.deepEqual(m.validateFurniture(f), [], key);
    const ids = m.layoutCellIds(f.layout);
    assert.equal(new Set(ids).size, ids.length, `${key} cell ids unique`);
    assert.equal(ids.length, m.computeCells(f).length, `${key} a cell for each id`);
    const blockIds = (f.layout.blocks ?? []).map((b) => b.id);
    assert.equal(new Set([...blockIds, ...ids]).size, blockIds.length + ids.length, `${key} block ids unique`);
    assert.deepEqual(m.normalizeLayout(f.layout), f.layout, `${key} normalized`);
    checkNesting(f, key);
    checkFill(f, key);
  }
});

test('minimums: sides ≥ 9 cm and depth ≥ 20 cm, except the トイレラック, the 傘立て and the mirror cabinet', () => {
  const CELL_MIN = { toiletrack: { depth: 15 }, umbrellastand: { depth: 11 }, vanity: { depth: 16 } };
  const smallest = {};
  for (const key of NEW22) {
    const f = m.createFurniture(key);
    const min = { side: 9, depth: 20, ...CELL_MIN[key] };
    for (const c of m.storageCells(f)) {
      const w = c.x1 - c.x0, h = c.y1 - c.y0;
      assert.ok(w >= min.side && h >= min.side, `${key} ${c.label} ${w}×${h}`);
      assert.ok(c.depth >= min.depth, `${key} ${c.label} depth ${c.depth}`);
      smallest[key] = Math.min(smallest[key] ?? Infinity, c.depth);
    }
    for (const c of m.computeCells(f)) assert.ok(Math.min(c.x1 - c.x0, c.y1 - c.y0, c.depth) >= m.LIMITS.minCell, `${key} ${c.label} ≥ LIMITS.minCell`);
  }
  // The exceptions are what is sold: a 15.5 cm トイレラック, an 11.2 cm 傘立て, the 16 cm mirror cabinet.
  near([smallest.toiletrack, smallest.umbrellastand, smallest.vanity], [15.5, 11.2, 16], 'the thin ones');
  for (const key of NEW22.filter((k) => !(k in CELL_MIN))) assert.ok(smallest[key] >= 20, key);
});

// ------------------------------------------------------------------------------------------ searches (§1.5)

test('searchPresets: the searches of §1.5, the たな additions and the unchanged queries', () => {
  const SEARCHES = {
    箱: ['lidbox', 'binrack', 'shoebox', 'tallshoebox', 'basket', 'drawercase', 'clothcase', 'longcase', 'lettercase', 'openbox',
      'filebox', 'bookshelf', 'shoerack', 'toyrack'],
    ワゴン: ['wagondesk', 'deskwagon', 'shelfwagon', 'gapwagon', 'laundrywagon', 'studydesk'],
    キャスター: ['wagondesk', 'deskwagon', 'shelfwagon', 'kitchencounter', 'gapwagon', 'laundrywagon'],
    壁: ['wallshelf', 'wallunit', 'wallcabinet'],
    ガラス: ['glasscase', 'cupboard'],
    チェスト: ['chestbed', 'lowchest', 'highchest', 'tallchest', 'sanitarychest', 'chest'],
    ラック: ['rackdesk', 'steelrack', 'hangerrack', 'binrack', 'laundryrack', 'toiletrack', 'shoerack', 'randoseru', 'bookshelf',
      'colorbox', 'cubeshelf', 'doorshelf', 'slimshelf', 'glasscase', 'shelfwagon', 'wallshelf', 'tvboard', 'toyrack', 'ldesk'],
    キッチン: ['kitchenboard', 'kitchencounter', 'systemkitchen', 'cupboard', 'wallcabinet', 'gapwagon', 'binrack', 'pantry',
      'steelrack', 'shelfwagon', 'undercounter'],
    リビング: ['tvboard', 'centertable', 'undercounter', 'randoseru', 'toyrack', 'cabinet', 'wallunit'],
    鏡: ['dresser', 'vanity', 'tallshoebox'],
    すき間: ['gapwagon', 'tallchest'],
    戸棚: ['wallcabinet', 'cabinet', 'pantry'],
    テーブル: ['nightstand', 'centertable', 'flatdesk'],
    かご: ['basket', 'laundrywagon'],
    ストッカー: ['lidbox', 'pantry'],
    子ども: ['studydesk', 'bunkbed', 'randoseru', 'toyrack'],
    台所: ['cupboard', 'kitchenboard', 'systemkitchen', 'wallcabinet', 'kitchencounter', 'gapwagon', 'binrack', 'pantry'],
    洗面所: ['vanity', 'laundryrack', 'sanitarychest', 'laundrywagon', 'gapwagon', 'toiletrack'],
    トイレ: ['toiletrack', 'wallcabinet', 'vanity', 'laundryrack', 'sanitarychest', 'laundrywagon'],
    玄関: ['shoebox', 'tallshoebox', 'shoerack', 'umbrellastand'],
    靴: ['shoebox', 'tallshoebox', 'shoerack'],
    テレビ: ['tvboard'],
    レンジ: ['kitchenboard', 'kitchencounter', 'binrack'],
    スライド棚: ['kitchenboard', 'kitchencounter'],
    カウンター: ['undercounter', 'kitchencounter'],
    ゴミ箱: ['binrack'],
    傘: ['umbrellastand'],
    食器棚: ['cupboard', 'kitchenboard'],
    ランドリー: ['laundryrack', 'laundrywagon'],
    引き戸: ['toiletrack', 'undercounter'],
    キッチン収納: ['cupboard', 'kitchenboard', 'systemkitchen', 'wallcabinet', 'kitchencounter', 'gapwagon', 'binrack', 'pantry'],
    洗面所収納: ['vanity', 'laundryrack', 'sanitarychest', 'laundrywagon'],
    玄関収納: ['shoebox', 'tallshoebox', 'shoerack', 'umbrellastand'],
    リビング収納: ['cabinet', 'wallunit', 'tvboard', 'centertable', 'undercounter', 'randoseru', 'toyrack'],
    つり戸棚: ['wallcabinet'],
    脱衣かご: ['laundrywagon'],
  };
  // Rows of the table that give one result for each of several queries.
  const EACH = [
    [['隙間ワゴン', 'すきまワゴン', 'すき間ワゴン', '隙間収納', 'すき間収納'], ['gapwagon']],
    [['トイレ収納', 'トイレ棚'], ['toiletrack']],
    [['サニタリー収納', 'タオル収納'], ['sanitarychest']],
    [['げた箱', 'くつばこ', '靴入れ'], ['shoebox', 'tallshoebox']],
    [['TVボード', 'TV台', 'テレビラック'], ['tvboard']],
    [['子供', 'こども', 'キッズ'], ['studydesk', 'bunkbed', 'randoseru', 'toyrack']],
    [['傘たて', 'かさ立て'], ['umbrellastand']],
  ];
  // The 68 older keys of each result (design 2026-11-12 §2.6: a round-3 preset may match these words; the older
  // presets keep their order among themselves). presets88 pins whole results.
  const search = (q) => old68(m.searchPresets(q));
  assert.deepEqual(m.searchPresets(''), [...m.PRESET_KEYS]);
  for (const [q, want] of Object.entries(SEARCHES)) assert.deepEqual(search(q), want, q);
  for (const [qs, want] of EACH) for (const q of qs) assert.deepEqual(search(q), want, q);
  // ラック: the older pins hold (label prefix first, a note match last).
  assert.deepEqual(search('ラック').slice(0, 3), ['rackdesk', 'steelrack', 'hangerrack']);
  assert.equal(m.searchPresets('ラック').at(-1), 'ldesk');
  // たな: four more, the older ones in their order.
  const tana = m.searchPresets('たな');
  for (const k of ['binrack', 'laundryrack', 'shoerack', 'randoseru']) assert.ok(tana.includes(k), `たな ${k}`);
  assert.deepEqual(tana.filter((k) => OLD46.includes(k)), ['rackdesk', 'bookshelf', 'colorbox', 'cubeshelf', 'steelrack', 'doorshelf',
    'slimshelf', 'glasscase', 'shelfwagon', 'wallshelf', 'cabinet', 'wallunit', 'openbox']);
  // Unchanged by round 2.
  const UNCHANGED = {
    机: ['flatdesk', 'studydesk', 'desk', 'desk2', 'ldesk', 'rackdesk', 'wagondesk', 'deskwagon'],
    ベッド: ['bed', 'chestbed', 'slatbed', 'loftbed', 'liftbed', 'miyabed', 'pipebed', 'bunkbed', 'nightstand'],
    べっど: ['bed', 'chestbed', 'slatbed', 'loftbed', 'liftbed', 'miyabed', 'pipebed', 'bunkbed', 'nightstand'],
    'ふた かご': ['basket'],
    小物: ['drawercase', 'lidbox', 'basket', 'clothcase', 'longcase', 'lettercase', 'openbox', 'filebox'],
    服: ['hangerrack', 'chest', 'wardrobe', 'lowchest', 'highchest', 'clothcase', 'longcase'],
    ｌ字: ['ldesk'],
    すのこ: ['slatbed'],
    zzz: [],
    宮棚: ['miyabed', 'liftbed'],
    みやだな: ['miyabed'],
    A4: ['lettercase', 'filebox'],
    押し入れ: ['closet', 'longcase'],
    二段: ['bunkbed'],
    つくえ: ['flatdesk', 'desk', 'desk2', 'studydesk', 'ldesk', 'rackdesk', 'wagondesk'],
    '机 引き出し': ['desk', 'desk2', 'deskwagon', 'flatdesk'],
    たんす: ['chest', 'lowchest', 'highchest'],
    カラー: ['colorbox', 'openbox'],
    ぞう: [],
  };
  for (const [q, want] of Object.entries(UNCHANGED)) assert.deepEqual(search(q), want, q);
  for (const q of ['zzz', 'ぞう']) assert.deepEqual(m.searchPresets(q), [], `${q}: nothing at all`);
});

// The hiragana readings of six words in the new names and keywords (洗面台, テレビ台, ゴミ箱, 脱衣所, 脱衣かご, ちゃぶ台;
// review 11-06, D1). The search runs while a word is still unconverted kana, on a phone and on a PC, so each reading typed
// kana by kana keeps its pieces in the list at every step. They do not cover whole compound names (ごみばこう… finds
// nothing yet, as the 46's かたそで does). せんめんけしょうだい is left out on purpose: it would add the 洗面化粧台 to
// round 1's けしょうだい row (the ドレッサー only, presets46).
test('searchPresets: the readings of six words in the new names and keywords, typed kana by kana', () => {
  const READINGS = {
    せんめんだい: ['vanity'],
    てれびだい: ['tvboard'],
    ごみばこ: ['binrack'],
    だついじょ: ['vanity', 'laundryrack', 'sanitarychest', 'laundrywagon'],
    だついかご: ['laundrywagon'],
    ちゃぶだい: ['centertable'],
  };
  for (const [q, want] of Object.entries(READINGS)) {
    assert.deepEqual(old68(m.searchPresets(q)), want, q);   // round 3's 洗面化粧台 and テレビ台 carry these readings too
    for (let n = 1; n < q.length; n++) {
      const typed = q.slice(0, n), got = m.searchPresets(typed);
      for (const k of want) assert.ok(got.includes(k), `${typed} (on the way to ${q}) lists ${k}: ${JSON.stringify(got)}`);
    }
  }
  assert.deepEqual(m.searchPresets('けしょうだい'), ['dresser'], 'round 1\'s row stays');
});

// --------------------------------------------------------------------------------------- placement (§1.6)

test('この上に置く: canHold for the 22, and the 「…」の上には置けません。 refusals', () => {
  const HOLD = ['cupboard', 'kitchenboard', 'systemkitchen', 'kitchencounter', 'binrack', 'pantry', 'sanitarychest', 'toiletrack',
    'shoebox', 'tallshoebox', 'shoerack', 'tvboard', 'centertable', 'undercounter', 'randoseru', 'toyrack'];
  assert.equal(HOLD.length, 16);
  for (const key of NEW22) assert.equal(m.canHold(piece(key), ROOM), HOLD.includes(key), key);
  const box = piece('openbox', 'f-box');
  const refusals = {
    wallcabinet: '「吊り戸棚」の上には置けません。', gapwagon: '「すき間ワゴン」の上には置けません。', vanity: '「洗面台」の上には置けません。',
    laundryrack: '「ランドリーラック」の上には置けません。', laundrywagon: '「ランドリーワゴン」の上には置けません。',
    umbrellastand: '「傘立て」の上には置けません。',
  };
  assert.deepEqual(Object.keys(refusals), NEW22.filter((k) => !HOLD.includes(k)));
  for (const [key, text] of Object.entries(refusals)) {
    const s = piece(key);
    assert.equal(m.placementProblem(box, s, ROOM, [s, box]), text, key);
  }
  // システムキッチン keeps holdsOnTop: a box stands on the counter at 85, the default spot the centre (the 調理台).
  const sk = piece('systemkitchen');
  assert.equal(m.placementProblem(box, sk, ROOM, [sk, box]), null);
  assert.deepEqual(m.findSpotOnTop([sk], sk, box), { x: 0, z: 0 });
  assert.equal(m.effectiveY({ ...box, restsOn: sk.id }, [sk, box]), 85);
});

// この中に置く (§1.6): the compartments of the 22 that take boxes.
const HOLDING = {
  cupboard: ['1段目・左', '1段目・右', '2段目・左', '2段目・右', '4段目・左', '4段目・右'],
  kitchenboard: ['1段目・左', '1段目・右', 'レンジ台', '4段目・左', '4段目・右'],
  systemkitchen: [],
  wallcabinet: [],
  kitchencounter: ['2段目・左', '2段目・右'],
  gapwagon: [],
  binrack: ['1段目・左', '1段目・右', '電子レンジ'],
  pantry: ['1段目・左', '1段目・右', '2段目・左', '2段目・右'],
  vanity: ['洗面台の下・左', '洗面台の下・右', '鏡の裏・左', '鏡の裏・中', '鏡の裏・右'],
  laundryrack: ['上の棚', '下の棚'],
  sanitarychest: ['1段目・左', '1段目・右', '2段目', '体重計'],
  laundrywagon: [],
  toiletrack: ['引き戸の中'],
  shoebox: [1, 2, 3, 4, 5].flatMap((r) => [`${r}段目・左`, `${r}段目・右`]),
  tallshoebox: [1, 2, 3, 4, 5, 6, 7, 8].flatMap((r) => [`${r}段目・左`, `${r}段目・右`]),
  shoerack: [1, 2, 3, 4, 5, 6].map((r) => `${r}段目`),
  umbrellastand: [],
  tvboard: ['左', '中', '右'],
  centertable: [],
  undercounter: ['引き戸の中'],
  randoseru: ['1段目・左', '1段目・中', '1段目・右', '3段目'],
  toyrack: ['3段目・左', '3段目・中', '3段目・右'],
};

// holdingCells of the 46 older presets, as the shipped model gave them (labels).
const HOLDING46 = {
  flatdesk: [], desk: [], desk2: [],
  studydesk: ['上棚・左', '上棚・右'],
  ldesk: ['左袖・1段目', '左袖・2段目', 'L字側・1段目', 'L字側・2段目'],
  rackdesk: ['右ラック・1段目', '右ラック・2段目', '右ラック・3段目', '右ラック・4段目'],
  wagondesk: [], deskwagon: [],
  dresser: ['3段目'],
  bed: [], chestbed: [],
  slatbed: ['ベッド下'], loftbed: ['ベッド下'], liftbed: ['宮棚'], miyabed: ['ベッド下', '宮棚'], pipebed: ['ベッド下'], bunkbed: ['ベッド下'],
  bookshelf: ['1段目', '2段目', '3段目', '4段目', '5段目'],
  colorbox: ['1段目', '2段目', '3段目'],
  cubeshelf: [1, 2, 3, 4].flatMap((r) => [1, 2, 3, 4].map((c) => `${r}段目・左から${c}`)),
  steelrack: ['1段目', '2段目', '3段目', '4段目', '5段目'],
  hangerrack: ['下の棚'],
  doorshelf: ['1段目', '2段目', '3段目', '4段目', '5段目・左', '5段目・右'],
  slimshelf: ['1段目', '2段目', '3段目', '4段目', '5段目', '6段目', '7段目', '8段目'],
  glasscase: [1, 2, 3, 4, 5].flatMap((r) => [`${r}段目・左`, `${r}段目・右`]),
  shelfwagon: ['1段目', '2段目', '3段目'],
  wallshelf: [],
  chest: [],
  wardrobe: ['1段目・左', '1段目・右'],
  cabinet: ['1段目・左', '1段目・右', '3段目'],
  wallunit: ['1段目・左', '1段目・右', '2段目・左', '2段目・右'],
  closet: ['天袋', '上段', '下段'],
  lowchest: [], highchest: [],
  tallchest: ['1段目', '2段目'],
  nightstand: ['2段目'],
  storagebench: [], lidbox: [], basket: [], drawercase: [], clothcase: [], longcase: [], lettercase: [], openbox: [], filebox: [],
  custom: ['1段目', '2段目'],
};

test('holdsInCells: false: the すき間ワゴン and the 傘立て hold no boxes; the 46 hold what they held', () => {
  for (const key of ['gapwagon', 'umbrellastand']) {
    const s = piece(key);
    assert.deepEqual(m.holdingCells(s), [], key);
    for (const c of m.computeCells(s)) assert.equal(m.holdsInCell(s, c), false, `${key} ${c.label}`);
  }
  const box = piece('openbox', 'f-box');
  const gap = piece('gapwagon');
  const umb = piece('umbrellastand');
  assert.equal(m.cellPlacementProblem(box, gap, m.computeCells(gap)[0], [gap, box]), '「すき間ワゴン」の「1段目」には置けません。');
  assert.equal(m.cellPlacementProblem(box, umb, m.computeCells(umb)[0], [umb, box]), '「傘立て」の「傘立ての中」には置けません。');
  // Only those two say so; the 46 never do.
  for (const key of NEW22) assert.equal(m.PRESETS[key].holdsInCells, ['gapwagon', 'umbrellastand'].includes(key) ? false : undefined, key);
  for (const key of OLD46) assert.equal(m.PRESETS[key].holdsInCells, undefined, key);
  assert.deepEqual(Object.keys(HOLDING46), OLD46);
  for (const key of OLD46) assert.deepEqual(m.holdingCells(piece(key)).map((c) => c.label), HOLDING46[key], key);
});

test('boxes in the new compartments: この中に置く, the fits and spots of §1.6 and the refusals', () => {
  assert.deepEqual(Object.keys(HOLDING), NEW22);
  for (const key of NEW22) assert.deepEqual(m.holdingCells(piece(key)).map((c) => c.label), HOLDING[key], key);
  const goesIn = (boxType, supType, label) => {
    const s = m.deepFreeze(piece(supType));
    const b = piece(boxType, `f-${boxType}-box`);
    const cell = m.computeCells(s).find((c) => c.label === label);
    assert.ok(cell, `${supType} ${label}`);
    const problem = m.cellPlacementProblem(b, s, cell, [s, b]);
    const spot = m.findSpotInCell([s], s, cell, b);
    assert.equal(!!spot, problem === null, `${boxType} → ${supType} ${label}`);
    return { fits: m.fitsInCell(b, s, cell), problem, spot };
  };
  const fits = [
    ['openbox', 'kitchenboard', 'レンジ台', { x: 0, z: 9.3 }],
    ['openbox', 'binrack', '電子レンジ', { x: 0, z: 9.8 }],
    ['openbox', 'sanitarychest', '2段目', { x: 0, z: 1.8 }],
    ['lettercase', 'laundryrack', '上の棚', { x: 0, z: 10.75 }],
    ['filebox', 'pantry', '1段目・左', { x: -14.55, z: 5.7 }],
    ['openbox', 'kitchencounter', '2段目・左', { x: -13.333333, z: 7.3 }],
  ];
  for (const [box, sup, label, spot] of fits) {
    const r = goesIn(box, sup, label);
    assert.equal(r.fits, true, `${box} → ${sup} ${label}`);
    assert.equal(r.problem, null);
    assert.deepEqual(r.spot, spot, `${box} → ${sup} ${label} spot`);
  }
  assert.equal(goesIn('clothcase', 'kitchenboard', 'レンジ台').problem,
    '「衣装ケース」は「キッチンボード」の「レンジ台」（幅75cm・奥行き43cm・高さ49cm）に入らないため、置けません。');
  // The vanity's base doors (34.8 × 47.4 × 65) take a 引き出しケース, a ファイルボックス and a 書類ケース, not a 収納ボックス.
  for (const box of ['drawercase', 'filebox', 'lettercase']) assert.equal(goesIn(box, 'vanity', '洗面台の下・左').fits, true, box);
  assert.equal(goesIn('openbox', 'vanity', '洗面台の下・左').problem,
    '「収納ボックス」は「洗面台」の「洗面台の下・左」（幅34.8cm・奥行き47.4cm・高さ65cm）に入らないため、置けません。');
  // Nothing in the catalog fits behind a mirror door (23 × 14 × 75).
  assert.equal(goesIn('drawercase', 'vanity', '鏡の裏・左').problem,
    '「引き出しケース」は「洗面台」の「鏡の裏・左」（幅23cm・奥行き14cm・高さ75cm）に入らないため、置けません。');
  // The compartments that hold nothing: a wall piece, a スライド棚.
  const box = piece('openbox', 'f-box');
  const wc = piece('wallcabinet');
  assert.equal(m.cellPlacementProblem(box, wc, m.computeCells(wc)[0], [wc, box]), '「吊り戸棚」の「1段目・左」には置けません。');
  const kc = piece('kitchencounter');
  const tray = m.computeCells(kc).find((c) => c.kind === 'tray');
  assert.equal(m.cellPlacementProblem(box, kc, tray, [kc, box]), '「キッチンカウンター」の「スライド棚」には置けません。');
  // On the シューズラック's wooden top (87): a ファイルボックス turned 90° fits, a ふた付きの箱 does not.
  const rack = piece('shoerack');
  const file = piece('filebox', 'f-file', { rotation: 90 });
  assert.equal(m.placementProblem(file, rack, ROOM, [rack, file]), null);
  assert.equal(m.effectiveY({ ...file, restsOn: rack.id }, [rack, file]), 87);
  const lid = piece('lidbox', 'f-lid');
  assert.equal(m.placementProblem(lid, rack, ROOM, [rack, lid]),
    '「ふた付きの箱」は「シューズラック」の天板（幅66cm・奥行き25cm）からはみ出すため、載せられません。');
});

// ------------------------------------------------------------------------------------- the 吊り戸棚 (M12)

test('the 吊り戸棚 hangs at 150 cm like the 壁に付ける棚', () => {
  const WC = m.deepFreeze({ ...m.createFurniture('wallcabinet'), id: 'f-wc', roomId: 'r1' });
  assert.equal(WC.y, 150);
  assert.equal(m.PRESETS.wallcabinet.defaults.y, 150);
  assert.equal(m.isWallPiece('wallcabinet'), true);
  assert.equal(m.isWallPiece(WC), true);
  for (const key of NEW22.filter((k) => k !== 'wallcabinet')) assert.equal(m.isWallPiece(key), false, key);
  assert.equal(m.wallY('wallcabinet'), 150);
  assert.equal(m.effectiveY(WC, [WC]), 150);
  assert.equal(m.maxY(WC, ROOM), 190);
  // A template drops y (a place field); a piece made from it hangs where a new one does.
  const t = m.templateFromFurniture({ ...WC, y: 120 });
  assert.equal('y' in t, false);
  assert.equal(m.furnitureFromTemplate(t).y, 150);
  // findFreeSpot in a 400 × 400 × 240 room: the middle of the back wall, its back against it.
  const spot = { x: 0, z: -181.25 };
  assert.deepEqual(m.findFreeSpot([], ROOM, WC), spot, 'alone');
  const shelf = { ...m.createFurniture('wallshelf'), id: 'f-ws', roomId: 'r1', x: 0, z: -192.25 };   // y 120–139
  assert.deepEqual(m.findFreeSpot([shelf], ROOM, WC), spot, 'over a 壁に付ける棚');
  const counter = { ...m.createFurniture('kitchencounter'), id: 'f-kc', roomId: 'r1', x: 0, z: -177.5 };
  const kitchen = { ...m.createFurniture('systemkitchen'), id: 'f-sk', roomId: 'r1', x: 0, z: -167.5 };
  assert.deepEqual(m.findFreeSpot([counter], ROOM, WC), spot, 'over a キッチンカウンター');
  assert.deepEqual(m.findFreeSpot([kitchen], ROOM, WC), spot, 'over a システムキッチン');
  const hung = { ...WC, ...spot };
  for (const low of [counter, kitchen]) {
    assert.equal(m.overlaps(hung, low), true, `${low.type}: the footprints overlap`);
    assert.equal(m.conflicts(hung, low, [hung, low]), false, `${low.type}: [150, 200] against [0, 85]`);
    assert.equal(m.conflicts(low, hung, [hung, low]), false, `${low.type}: both ways`);
  }
  assert.deepEqual(m.findFreeSpot([hung], ROOM, { ...WC, id: 'f-wc2' }), { x: -90, z: -181.25 }, 'a second cabinet beside the first');
  const pantry = { ...m.createFurniture('pantry'), id: 'f-pt', roomId: 'r1', x: 0, z: -178.5 };      // 180 tall
  assert.deepEqual(m.findFreeSpot([pantry], ROOM, WC), { x: -75, z: -181.25 }, 'beside a パントリー収納');
  // Let down to 60 over the kitchen it is in the way (the editor's ほかの家具と重なっています warning).
  assert.equal(m.conflicts({ ...hung, y: 60 }, kitchen, [hung, kitchen]), true);
  assert.equal(m.conflicts(kitchen, { ...hung, y: 60 }, [hung, kitchen]), true);
  // Never on or in another piece.
  const refusal = '「吊り戸棚」は壁に付ける家具のため、ほかの家具の上や中には置けません。';
  const chest = { ...m.createFurniture('chest'), id: 'f-ch', roomId: 'r1', x: 100, z: 0 };
  const books = { ...m.createFurniture('bookshelf'), id: 'f-bs', roomId: 'r1', x: -100, z: 0 };
  assert.equal(m.placementProblem(WC, chest, ROOM, [chest, books, WC]), refusal);
  assert.equal(m.cellPlacementProblem(WC, books, m.holdingCells(books)[0], [chest, books, WC]), refusal);
});
