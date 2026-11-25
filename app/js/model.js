// Pure data helpers for しまいどころ: presets, layout math, labels, search and validation.
// No DOM and no THREE here, so all of it runs under `node --test`.
// Units are centimetres. Furniture-local frame: x left→right seen from the front, y up from the floor,
// z toward the front; the openings are at z = +depth/2. Rotation r maps local +z to room (sin r, 0, cos r).

// Room outlines (design 2026-11-05 §6–§7) live in js/roomshape.js; the model passes all of it on.
import {
  isShaped, isRectRoom, roomOutline, outlineBounds, roomBounds, wallsOf, rectInOutline, outlineProblem, normalizeOutline,
  pointInOutline, wallReach,
} from './roomshape.js';
export * from './roomshape.js';
// Doors and windows (design 2026-11-12) live in js/openings.js; the model passes all of it on, too.
import { normalizeOpenings, swingHit } from './openings.js';
export * from './openings.js';

export function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) {
    const v = value[key];
    if (v && typeof v === 'object' && !Object.isFrozen(v)) deepFreeze(v);
  }
  return value;
}

const has = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key);

export const LIMITS = deepFreeze({
  dimMin: 5, dimMax: 600,                       // furniture W/D/H
  roomMin: 50, roomMax: 2000,                   // room width/depth
  roomHeightMin: 100, roomHeightMax: 500,
  maxRows: 12, maxCols: 6,
  weightMin: 0.05, weightMax: 20,               // relative row heights / cell widths
  nameMax: 40, itemNameMax: 60, noteMax: 200, labelMax: 20,
  lentToMax: 30,                                // 貸し出し中: the name of the person it is lent to
  minCell: 3,                                   // smallest usable compartment side
  maxBlocks: 8,                                 // desk parts besides the main one (SPEC §13.3)
  partRowsMax: 6,                               // 段数 a desk part change may ask for
});

export const CELL_KINDS = deepFreeze({
  drawer: { label: '引き出し' },
  shelf: { label: '棚' },
  door: { label: '扉' },
  slide: { label: '引き戸' },
  hang: { label: 'ハンガー掛け' },               // rail across the top of the cell, opens like a shelf
  lid: { label: 'ふた' },                       // lifted around its back edge
  tray: { label: 'スライド棚' },                 // an open shelf whose board slides out (design 2026-11-06 M7)
  flap: { label: 'フラップ扉' },                 // a door hinged at its bottom edge, dropping forward (design 2026-11-12 N1)
  void: { label: 'なし' },
});

export const FLOORS = deepFreeze({ oak: 'フローリング', tatami: '畳', gray: 'グレーのカーペット' });

// Catalog sections, in order (SPEC §13.2). `place: true` marks a category by place (家じゅうの収納, design 2026-11-06
// §2.1) rather than by kind; only the editor reads it (searchPresets uses the label).
export const CATEGORIES = deepFreeze([
  { key: 'desk', label: 'デスク' },
  { key: 'bed', label: 'ベッド' },
  { key: 'shelf', label: '棚・ラック' },
  { key: 'storage', label: '収納家具' },
  { key: 'small', label: '小物入れ' },
  { key: 'other', label: 'その他' },
  { key: 'kitchen', label: 'キッチン', place: true },
  { key: 'washroom', label: '洗面所・トイレ', place: true },
  { key: 'entrance', label: '玄関', place: true },
  { key: 'living', label: 'リビング', place: true },
]);

export const UNPLACED = '場所が未設定';
export const SEP = ' › ';

// The furniture catalog (SPEC §13.2), keys in catalog order. `style` decides how a piece is built and edited;
// `frame` is its carcass in cm (`bottom` = plinth + bottom board, `back` = depth not usable for storage).
// Rows are listed top → bottom; `w` (optional) gives relative cell widths, `labels` custom cell labels.
// Parts-mode desks also list their parts (`blocks`, SPEC §13.3) and `desk` sizes. `holdsOnTop` (omitted = true)
// and `placeOnTop` (omitted = false) are for placing furniture on furniture.
const DESK_FRAME = { side: 2, top: 3, bottom: 0, back: 6, divider: 2 };   // knee space reaches the floor
const CENTER_ROW = { h: 0.18, kinds: ['drawer'], labels: ['センター引き出し'] };
const KNEE_ROW = { h: 0.82, kinds: ['void'] };
const stack = (kind, hs) => hs.map((h) => ({ h, kinds: [kind] }));
const DESK_WORDS = ['机', 'つくえ', 'デスク', 'ワークデスク'];
const SHELF_WORDS = ['棚', 'たな', 'ラック', 'シェルフ'];
const CLOTHES_WORDS = ['衣装', '洋服', '服', 'ふく'];
const BOX_WORDS = ['箱', 'はこ', 'ボックス', '収納ボックス', 'ケース'];
const BED_WORDS = ['ベッド', '寝台'];
const KITCHEN_WORDS = ['キッチン', '台所', 'だいどころ', 'キッチン収納'];
const WASH_WORDS = ['洗面所', 'せんめんじょ', '脱衣所', '洗面所収納', 'だついじょ'];
const ENTRANCE_WORDS = ['玄関', 'げんかん', '玄関収納'];
const SHOE_WORDS = ['靴', 'くつ', 'シューズ', '靴箱'];
const LIVING_WORDS = ['リビング', '居間', 'リビング収納'];
const LID_FRAME = { side: 0.9, top: 2, bottom: 0.9, back: 0.9, divider: 0.9 };

export const PRESETS = deepFreeze({
  flatdesk: {
    label: '平机', category: 'desk', note: '引き出し1つ・足元が広い',
    keywords: [...DESK_WORDS, '平机', 'パソコンデスク', 'テーブル'], style: 'desk', frame: { ...DESK_FRAME },
    defaults: {
      name: 'デスク', width: 120, depth: 60, height: 72, color: '#c9b08f',
      rows: [CENTER_ROW, KNEE_ROW], blocks: [],
    },
  },
  desk: {
    label: '片袖デスク', category: 'desk', note: '右に引き出し3段',
    keywords: [...DESK_WORDS, '片袖机', '袖机', '事務机', '引き出し'], style: 'desk', frame: { ...DESK_FRAME },
    defaults: {
      name: 'デスク', width: 120, depth: 60, height: 72, color: '#d4b48c',
      rows: [CENTER_ROW, KNEE_ROW],
      blocks: [{ role: 'pedestal', side: 'right', w: 40, rows: stack('drawer', [1, 1, 1.3]) }],
    },
  },
  desk2: {
    label: '両袖デスク', category: 'desk', note: '左右に引き出し',
    keywords: [...DESK_WORDS, '両袖机', '袖机', '事務机', '引き出し'], style: 'desk', frame: { ...DESK_FRAME },
    defaults: {
      name: 'デスク', width: 140, depth: 70, height: 72, color: '#8b6a4e',
      rows: [CENTER_ROW, KNEE_ROW],
      blocks: [
        { role: 'pedestal', side: 'left', w: 40, rows: stack('drawer', [1, 1, 1.3]) },
        { role: 'pedestal', side: 'right', w: 40, rows: stack('drawer', [1, 1, 1.3]) },
      ],
    },
  },
  studydesk: {
    label: '学習机', category: 'desk', note: '上棚・ワゴン付き',
    keywords: [...DESK_WORDS, '勉強机', '学習デスク', '子ども', '上棚', 'ワゴン', '子供', 'こども', 'キッズ'], style: 'desk',
    frame: { ...DESK_FRAME },
    defaults: {
      name: '学習机', width: 100, depth: 60, height: 120, color: '#e3d3b8',
      rows: [CENTER_ROW, KNEE_ROW], desk: { topH: 72 },
      blocks: [
        { role: 'wagon', side: 'right', w: 40, d: 45, h: 58, rows: stack('drawer', [1, 1, 1]) },
        { role: 'hutch', d: 25, rows: [{ h: 1, kinds: ['shelf', 'shelf'] }] },
      ],
    },
  },
  ldesk: {
    label: 'L字デスク', category: 'desk', note: 'L字・足元ラック付き',
    keywords: [...DESK_WORDS, 'L字', 'コーナーデスク', 'パソコンデスク'], style: 'desk', frame: { ...DESK_FRAME },
    defaults: {
      name: 'L字デスク', width: 140, depth: 100, height: 72, color: '#6f5644',
      rows: [{ h: 1, kinds: ['void'] }], desk: { mainD: 60 },
      blocks: [
        { role: 'pedestal', side: 'left', w: 35, rows: stack('shelf', [1, 1]) },
        { role: 'wing', side: 'right', w: 45, rows: stack('shelf', [1, 1]) },
      ],
    },
  },
  rackdesk: {
    label: 'ラック付きデスク', category: 'desk', note: '横に4段のラック',
    keywords: [...DESK_WORDS, ...SHELF_WORDS, 'パソコンデスク'], style: 'desk', frame: { ...DESK_FRAME },
    defaults: {
      name: 'ラック付きデスク', width: 120, depth: 60, height: 108, color: '#ecebe6',
      rows: [{ h: 1, kinds: ['void'] }], desk: { topH: 70 },
      blocks: [{ role: 'rack', side: 'right', w: 30, rows: stack('shelf', [1, 1, 1, 1]) }],
    },
  },
  wagondesk: {
    label: 'ワゴン付きデスク', category: 'desk', note: 'キャスター付きの大きなワゴン',
    keywords: [...DESK_WORDS, 'ワゴン', 'キャスター', 'パソコンデスク'], style: 'desk', frame: { ...DESK_FRAME },
    defaults: {
      name: 'デスク', width: 132, depth: 58, height: 76, color: '#f1f1ee',
      rows: [{ h: 1, kinds: ['void'] }],
      blocks: [{ role: 'wagon', side: 'right', w: 36, d: 53, h: 71, rows: stack('drawer', [0.8, 1, 1, 1, 1.1]) }],
    },
  },
  deskwagon: {
    label: 'ワゴン', category: 'desk', note: 'キャスター付き・引き出し5段',
    keywords: ['ワゴン', 'デスクワゴン', 'キャスター', '袖机', '引き出し', 'ひきだし'], style: 'wagon',
    frame: { side: 1.5, top: 1.5, bottom: 7, back: 0.6, divider: 1.2 },   // bottom: casters
    defaults: {
      name: 'ワゴン', width: 36, depth: 58, height: 76, color: '#f1f1ee',
      rows: stack('drawer', [0.8, 1, 1, 1, 1.1]),
    },
  },
  dresser: {
    label: 'ドレッサー', category: 'desk', note: '天板の裏に鏡・引き出し',
    keywords: ['ドレッサー', '鏡', 'かがみ', '化粧台', 'けしょうだい', 'メイク', 'ミラー'], style: 'dresser',
    frame: { side: 1.8, top: 2, bottom: 4, back: 0.6, divider: 1.5 },      // top = the lid with the mirror under it
    holdsOnTop: false,   // its top is a lid
    defaults: {
      name: 'ドレッサー', width: 45, depth: 41, height: 46, color: '#d9c3a0',
      rows: [
        { h: 0.32, kinds: ['lid'], labels: ['天板の下'] },
        { h: 0.3, kinds: ['drawer'] },
        { h: 0.38, kinds: ['shelf'] },
      ],
    },
  },
  bed: {
    label: '収納ベッド', category: 'bed', note: '下に引き出し2つ',
    keywords: [...BED_WORDS, '収納ベッド', 'シングルベッド', '引き出し'], style: 'bed',
    frame: { side: 5, top: 15, bottom: 3, back: 30, divider: 3 },   // top = mattress zone, drawers ~65 cm deep
    holdsOnTop: false,
    defaults: {
      name: 'ベッド', width: 195, depth: 95, height: 45, color: '#a67b5b',
      rows: [{ h: 1, kinds: ['drawer', 'drawer'], labels: ['ベッド下・左', 'ベッド下・右'] }],
    },
  },
  chestbed: {
    label: 'チェストベッド', category: 'bed', note: '下に引き出し6つ',
    keywords: [...BED_WORDS, 'チェスト', '収納ベッド', '引き出し'], style: 'bed',
    frame: { side: 5, top: 26, bottom: 3, back: 30, divider: 3 },   // top = mattress + deck
    holdsOnTop: false,
    defaults: {
      name: 'ベッド', width: 200, depth: 100, height: 88, color: '#b08a64',
      rows: [1, 1].map((h) => ({ h, kinds: ['drawer', 'drawer', 'drawer'] })),
    },
  },
  slatbed: {
    label: 'すのこベッド', category: 'bed', note: '下に収納ケースを置ける',
    keywords: [...BED_WORDS, 'すのこ', 'ベッド下', '収納ケース'], style: 'slatbed',
    frame: { side: 4, top: 22, bottom: 0, back: 1, divider: 3 },    // open below the slatted deck
    holdsOnTop: false,
    defaults: {
      name: 'ベッド', width: 196, depth: 98, height: 55, color: '#cfb592',
      rows: [{ h: 1, kinds: ['shelf'], labels: ['ベッド下'] }],
    },
  },
  loftbed: {
    label: 'ロフトベッド', category: 'bed', note: '上で寝て、下を使える',
    keywords: [...BED_WORDS, 'ロフト', 'ハイベッド', 'はしご'], style: 'loftbed',
    frame: { side: 5, top: 46, bottom: 0, back: 1, divider: 3 },    // top = deck + mattress + guard
    holdsOnTop: false,
    defaults: {
      name: 'ロフトベッド', width: 205, depth: 105, height: 180, color: '#e8e6e1',
      rows: [{ h: 1, kinds: ['shelf'], labels: ['ベッド下'] }],
    },
  },
  liftbed: {
    label: '跳ね上げ式ベッド', category: 'bed', note: '床板が上がり、下が大きな収納',
    keywords: [...BED_WORDS, '跳ね上げ', 'はねあげ', '収納ベッド', '棚付き', '宮棚'], style: 'liftbed',
    frame: { side: 4, top: 22, bottom: 2, back: 1, divider: 2 },     // top = mattress + deck
    holdsOnTop: false,
    defaults: {
      name: 'ベッド', width: 212, depth: 120, height: 80, color: '#8b6a4e',
      rows: [{ h: 1, kinds: ['lid', 'lid'], labels: ['足側', '頭側'] }],
      blocks: [{ role: 'miya', d: 16, h: 20, rows: [{ h: 1, kinds: ['shelf'], labels: ['宮棚'] }] }],
    },
  },
  miyabed: {
    label: '宮棚付きベッド', category: 'bed', note: '頭の側に棚・下が空いている',
    keywords: [...BED_WORDS, '宮棚', 'みやだな', '宮付き', 'パイプベッド', 'ヘッドボード'], style: 'pipebed',
    frame: { side: 3, top: 17, bottom: 0, back: 1, divider: 3 },     // top = mattress + deck, open below
    holdsOnTop: false,
    defaults: {
      name: 'ベッド', width: 232, depth: 100, height: 73.5, color: '#3a3a3c',
      rows: [{ h: 1, kinds: ['shelf'], labels: ['ベッド下'] }],
      blocks: [{ role: 'miya', d: 30, h: 22, rows: [{ h: 1, kinds: ['shelf'], labels: ['宮棚'] }] }],
    },
  },
  pipebed: {
    label: 'パイプベッド', category: 'bed', note: '金属の脚・下が空いている',
    keywords: [...BED_WORDS, 'パイプ', 'パイプベッド', '金属'], style: 'pipebed',
    frame: { side: 3, top: 17, bottom: 0, back: 1, divider: 3 },     // top = mattress + deck, open below
    holdsOnTop: false,
    defaults: {
      name: 'ベッド', width: 202, depth: 98, height: 45, color: '#ecebe7',
      rows: [{ h: 1, kinds: ['shelf'], labels: ['ベッド下'] }],
    },
  },
  bunkbed: {
    label: '二段ベッド', category: 'bed', note: '上と下に寝床・下に収納ケース',
    keywords: [...BED_WORDS, '二段ベッド', '2段ベッド', 'にだん', '子ども', 'はしご', '子供', 'こども', 'キッズ'], style: 'bunkbed',
    frame: { side: 5, top: 120, bottom: 0, back: 1, divider: 3 },    // top = both bunks and the upper guard
    holdsOnTop: false,
    defaults: {
      name: '二段ベッド', width: 208, depth: 106, height: 148, color: '#c9a27c',
      rows: [{ h: 1, kinds: ['shelf'], labels: ['ベッド下'] }],
    },
  },
  bookshelf: {
    label: '本棚', category: 'shelf', note: '5段',
    keywords: [...SHELF_WORDS, '本', '書棚', '本箱', 'ほんだな', 'ブックシェルフ'], style: 'box',
    frame: { side: 1.8, top: 1.8, bottom: 6, back: 0.6, divider: 1.8 },
    defaults: {
      name: '本棚', width: 80, depth: 30, height: 180, color: '#b98a5e',
      rows: [1, 1, 1, 1, 1].map((h) => ({ h, kinds: ['shelf'] })),
    },
  },
  colorbox: {
    label: 'カラーボックス', category: 'shelf', note: '3段',
    keywords: [...SHELF_WORDS, 'ボックス', 'カラボ', '収納ボックス'], style: 'box',
    frame: { side: 1.5, top: 1.5, bottom: 3, back: 0.3, divider: 1.5 },
    defaults: {
      name: 'カラーボックス', width: 42, depth: 29, height: 88, color: '#f2f1ec',
      rows: [1, 1, 1].map((h) => ({ h, kinds: ['shelf'] })),
    },
  },
  cubeshelf: {
    label: 'オープンシェルフ', category: 'shelf', note: 'マス目の棚（4×4）',
    keywords: [...SHELF_WORDS, 'オープンラック', 'キューブ', 'マス目', '飾り棚'], style: 'box',
    frame: { side: 1.6, top: 1.6, bottom: 1.6, back: 0.6, divider: 1.6 },
    defaults: {
      name: 'オープンシェルフ', width: 147, depth: 39, height: 147, color: '#f2f1ec',
      rows: [1, 1, 1, 1].map((h) => ({ h, kinds: ['shelf', 'shelf', 'shelf', 'shelf'] })),
    },
  },
  steelrack: {
    label: 'スチールラック', category: 'shelf', note: 'パイプの棚（5段）',
    keywords: [...SHELF_WORDS, 'メタルラック', 'スチール', 'パイプ', 'キッチンラック'], style: 'rack',
    frame: { side: 2, top: 2, bottom: 8, back: 0.3, divider: 2 },
    holdsOnTop: false,   // its top shelf is the floor of the open top row, far below its height: a box would float
    defaults: {
      name: 'スチールラック', width: 90, depth: 45, height: 180, color: '#c9ccd1',
      rows: [1, 1, 1, 1, 1].map((h) => ({ h, kinds: ['shelf'] })),
    },
  },
  hangerrack: {
    label: 'ハンガーラック', category: 'shelf', note: '服を掛けるパイプ・下に棚',
    keywords: [...CLOTHES_WORDS, 'ハンガー', 'ラック', 'パイプ', 'コート'], style: 'hanger',
    frame: { side: 2.5, top: 5, bottom: 9, back: 0.3, divider: 3 },
    holdsOnTop: false,
    defaults: {
      name: 'ハンガーラック', width: 110, depth: 50, height: 170, color: '#ecebe7',
      rows: [{ h: 5, kinds: ['hang'], labels: ['ハンガー'] }, { h: 1, kinds: ['shelf'], labels: ['下の棚'] }],
    },
  },
  doorshelf: {
    label: '扉付き本棚', category: 'shelf', note: '上が棚・下が扉',
    keywords: [...SHELF_WORDS, '本棚', 'ほんだな', '本', '扉', '書棚'], style: 'box',
    frame: { side: 1.8, top: 1.8, bottom: 6, back: 0.6, divider: 1.8 },
    defaults: {
      name: '本棚', width: 80, depth: 30, height: 180, color: '#d9c3a0',
      rows: [...stack('shelf', [1, 1, 1, 1]), { h: 1.6, kinds: ['door', 'door'] }],
    },
  },
  slimshelf: {
    label: '薄型本棚', category: 'shelf', note: '奥行き17cm・8段',
    keywords: [...SHELF_WORDS, '本棚', 'ほんだな', '薄型', 'コミック', '文庫', 'マンガ'], style: 'box',
    frame: { side: 1.5, top: 1.5, bottom: 4, back: 0.5, divider: 1.5 },
    defaults: {
      name: '本棚', width: 90, depth: 17, height: 180, color: '#f2f1ec',
      rows: stack('shelf', [1, 1, 1, 1, 1, 1, 1, 1]),
    },
  },
  glasscase: {
    label: 'コレクションケース', category: 'shelf', note: 'ガラスの扉・5段',
    keywords: [...SHELF_WORDS, 'コレクション', 'ガラス', 'ショーケース', '飾り棚', 'かざりだな', 'フィギュア'], style: 'box',
    look: 'glass',       // the doors are glass doors, one per column
    frame: { side: 1.8, top: 2.5, bottom: 6, back: 0.6, divider: 1.2 },
    defaults: {
      name: 'コレクションケース', width: 78, depth: 40, height: 180, color: '#5a4636',
      rows: [1, 1, 1, 1, 1].map((h) => ({ h, kinds: ['door', 'door'] })),
    },
  },
  shelfwagon: {
    label: '3段ワゴン', category: 'shelf', note: 'キャスター付き・3段の棚',
    keywords: [...SHELF_WORDS, 'ワゴン', 'キャスター', 'キッチンワゴン'], style: 'wagon',
    frame: { side: 1.5, top: 1.5, bottom: 7, back: 0.6, divider: 1.5 },   // bottom: casters
    defaults: {
      name: 'ワゴン', width: 45, depth: 30, height: 71.5, color: '#f2f1ec',
      rows: stack('shelf', [1, 1, 1]),
    },
  },
  wallshelf: {
    label: '壁に付ける棚', category: 'shelf', note: '床から浮かせて壁に付ける',
    keywords: [...SHELF_WORDS, '壁', 'かべ', '壁付け', 'ウォールシェルフ', '吊り棚'], style: 'box',
    wall: true,          // hangs on a wall at defaults.y (cm from the floor to its bottom), rests on nothing
    frame: { side: 1.2, top: 1.2, bottom: 1.2, back: 0.5, divider: 1.2 },
    holdsOnTop: false,
    defaults: {
      name: '壁の棚', width: 44, depth: 15.5, height: 19, color: '#b98a5e', y: 120,
      rows: [{ h: 1, kinds: ['shelf'] }],
    },
  },
  chest: {
    label: 'タンス', category: 'storage', note: '引き出し5つ',
    keywords: [...CLOTHES_WORDS, 'たんす', '箪笥', 'チェスト', '引き出し', 'ひきだし', '衣類'], style: 'box',
    frame: { side: 2, top: 2.5, bottom: 7, back: 0.6, divider: 1.5 },
    defaults: {
      name: 'タンス', width: 90, depth: 45, height: 110, color: '#8b5e3c',
      rows: [
        { h: 0.75, kinds: ['drawer', 'drawer'] },
        { h: 1, kinds: ['drawer'] },
        { h: 1, kinds: ['drawer'] },
        { h: 1, kinds: ['drawer'] },
      ],
    },
  },
  wardrobe: {
    label: 'クローゼット', category: 'storage', note: '扉と引き出し',
    keywords: [...CLOTHES_WORDS, 'ワードローブ', '洋服だんす', 'ハンガー', '扉'], style: 'box',
    frame: { side: 1.8, top: 2, bottom: 6, back: 0.6, divider: 1.8 },
    defaults: {
      name: 'クローゼット', width: 90, depth: 58, height: 180, color: '#d9c3a0',
      rows: [
        { h: 5, kinds: ['door', 'door'] },
        { h: 1, kinds: ['drawer'] },
      ],
    },
  },
  cabinet: {
    label: 'キャビネット', category: 'storage', note: '扉・引き出し・棚',
    keywords: ['戸棚', '収納棚', 'サイドボード', '扉', '引き出し', '棚', 'たな', 'リビングボード', 'リビング収納'], style: 'box',
    frame: { side: 1.8, top: 2.2, bottom: 5, back: 0.6, divider: 1.8 },
    defaults: {
      name: 'キャビネット', width: 80, depth: 40, height: 90, color: '#6e5242',
      rows: [
        { h: 1.5, kinds: ['door', 'door'] },
        { h: 0.7, kinds: ['drawer', 'drawer'] },
        { h: 1, kinds: ['shelf'] },
      ],
    },
  },
  wallunit: {
    label: '壁面収納', category: 'storage', note: '扉・棚・引き出し',
    keywords: ['収納棚', 'リビング収納', '本棚', '扉', '棚', 'たな', '引き出し'], style: 'box',
    frame: { side: 1.8, top: 2, bottom: 6, back: 0.6, divider: 1.8 },
    defaults: {
      name: '壁面収納', width: 120, depth: 40, height: 180, color: '#d9c3a0',
      rows: [
        { h: 1.6, kinds: ['door', 'door'] },
        { h: 1.2, kinds: ['shelf', 'shelf'] },
        { h: 0.8, kinds: ['drawer', 'drawer'] },
      ],
    },
  },
  closet: {
    label: '押し入れ', category: 'storage', note: '天袋・上段・下段',
    keywords: ['押入れ', '押入', 'おしいれ', '天袋', 'ふすま', '布団', '和室'], style: 'closet',
    frame: { side: 4, top: 4, bottom: 4, back: 1, divider: 4 },          // pillars, 鴨居, 敷居, 中段
    defaults: {
      name: '押し入れ', width: 170, depth: 80, height: 240, color: '#c9a97e',
      rows: [
        { h: 0.2, kinds: ['slide'], labels: ['天袋'] },
        { h: 0.42, kinds: ['slide'], labels: ['上段'] },
        { h: 0.38, kinds: ['slide'], labels: ['下段'] },
      ],
    },
  },
  lowchest: {
    label: 'ローチェスト', category: 'storage', note: '引き出し4段・上に物を置ける',
    keywords: [...CLOTHES_WORDS, 'チェスト', 'ローチェスト', 'たんす', '引き出し', 'ひきだし'], style: 'box',
    frame: { side: 2, top: 2.5, bottom: 7, back: 0.6, divider: 1.5 },
    defaults: {
      name: 'チェスト', width: 75, depth: 40, height: 80, color: '#b98a5e',
      rows: [{ h: 0.8, kinds: ['drawer', 'drawer'] }, ...stack('drawer', [1, 1, 1.1])],
    },
  },
  highchest: {
    label: 'ハイチェスト', category: 'storage', note: '引き出し6段',
    keywords: [...CLOTHES_WORDS, 'チェスト', 'ハイチェスト', 'たんす', '引き出し', 'ひきだし'], style: 'box',
    frame: { side: 2, top: 2.5, bottom: 7, back: 0.6, divider: 1.5 },
    defaults: {
      name: 'チェスト', width: 99, depth: 42, height: 131, color: '#d9c3a0',
      rows: [
        ...stack('drawer', [0.8, 0.8]),
        { h: 0.9, kinds: ['drawer', 'drawer'] },
        ...stack('drawer', [1, 1, 1.1]),
      ],
    },
  },
  tallchest: {
    label: '細長いチェスト', category: 'storage', note: '上が棚・下に引き出し4段',
    keywords: ['チェスト', 'すき間', '隙間', 'すきま', 'スリム', '引き出し', '棚'], style: 'box',
    frame: { side: 1.8, top: 1.8, bottom: 6, back: 0.6, divider: 1.5 },
    defaults: {
      name: 'チェスト', width: 44, depth: 40, height: 175, color: '#f2f1ec',
      rows: [...stack('shelf', [1.2, 1.2]), ...stack('drawer', [0.8, 0.8, 0.8, 0.9])],
    },
  },
  nightstand: {
    label: 'ナイトテーブル', category: 'storage', note: '引き出しと棚',
    keywords: ['ナイトテーブル', 'サイドテーブル', 'ベッドサイド', '引き出し', '棚'], style: 'box',
    frame: { side: 1.8, top: 2, bottom: 5, back: 0.6, divider: 1.5 },
    defaults: {
      name: 'ナイトテーブル', width: 45, depth: 35, height: 55, color: '#b08a64',
      rows: [{ h: 0.4, kinds: ['drawer'] }, { h: 0.6, kinds: ['shelf'] }],
    },
  },
  storagebench: {
    label: '収納ベンチ', category: 'storage', note: '座れる・ふたを開けて使う',
    keywords: ['ベンチ', '収納ベンチ', 'スツール', 'いす', 'ふた', '蓋'], style: 'lidbox',
    look: 'wood',        // wooden walls and lid
    frame: { side: 1.5, top: 2.5, bottom: 1.5, back: 1.5, divider: 1.5 },
    holdsOnTop: false,   // its top is a lid
    defaults: {
      name: 'ベンチ', width: 76, depth: 38, height: 38, color: '#a67b5b',
      rows: [{ h: 1, kinds: ['lid'], labels: ['ベンチの中'] }],
    },
  },
  lidbox: {
    label: 'ふた付きの箱', category: 'small', note: 'ふたを開けて使う箱',
    keywords: [...BOX_WORDS, 'ふた', '蓋', 'ストッカー'], style: 'lidbox', frame: { ...LID_FRAME },
    holdsOnTop: false, placeOnTop: true,
    defaults: {
      name: 'ふた付きの箱', width: 40, depth: 30, height: 25, color: '#e8e2d6',
      rows: [{ h: 1, kinds: ['lid'], labels: ['箱の中'] }],
    },
  },
  basket: {
    label: 'ふた付きのかご', category: 'small', note: '編んだかご',
    keywords: [...BOX_WORDS, 'かご', '籠', 'バスケット', 'ふた', '蓋'], style: 'lidbox', frame: { ...LID_FRAME },
    look: 'basket', holdsOnTop: false, placeOnTop: true,
    defaults: {
      name: 'ふた付きのかご', width: 38, depth: 27, height: 24, color: '#b98c58',
      rows: [{ h: 1, kinds: ['lid'], labels: ['かごの中'] }],
    },
  },
  drawercase: {
    label: '引き出しケース', category: 'small', note: '小物用・3段',
    keywords: [...BOX_WORDS, '引き出し', 'ひきだし', '収納ケース', '衣装ケース', '小物'], style: 'case',
    frame: { side: 0.8, top: 0.8, bottom: 0.8, back: 0.6, divider: 0.5 },
    holdsOnTop: false, placeOnTop: true,
    defaults: {
      name: '引き出しケース', width: 26, depth: 35, height: 30, color: '#eef0f2',
      rows: [1, 1, 1].map((h) => ({ h, kinds: ['drawer'] })),
    },
  },
  clothcase: {
    label: '衣装ケース', category: 'small', note: '深い引き出し1つ',
    keywords: [...BOX_WORDS, ...CLOTHES_WORDS, '衣装ケース', 'いしょうケース', '引き出し', 'クローゼット'], style: 'case',
    frame: { side: 0.8, top: 0.8, bottom: 0.8, back: 0.6, divider: 0.5 },
    holdsOnTop: false, placeOnTop: true,
    defaults: {
      name: '衣装ケース', width: 34, depth: 44.5, height: 30, color: '#eef0f2',
      rows: [{ h: 1, kinds: ['drawer'] }],
    },
  },
  longcase: {
    label: '押入れ用ケース', category: 'small', note: '奥行き65cm・押し入れ向き',
    keywords: [...BOX_WORDS, ...CLOTHES_WORDS, '衣装ケース', 'いしょうケース', '押入れ', '押し入れ', '押入', 'おしいれ'], style: 'case',
    frame: { side: 0.8, top: 0.8, bottom: 0.8, back: 0.6, divider: 0.5 },
    holdsOnTop: false, placeOnTop: true,
    defaults: {
      name: '衣装ケース', width: 40, depth: 65, height: 24, color: '#eef0f2',
      rows: [{ h: 1, kinds: ['drawer'] }],
    },
  },
  lettercase: {
    label: '書類ケース', category: 'small', note: 'A4の引き出し5段',
    keywords: [...BOX_WORDS, '書類', 'しょるい', 'レターケース', 'A4', '引き出し', '文具'], style: 'case',
    frame: { side: 0.8, top: 0.8, bottom: 0.8, back: 0.6, divider: 0.4 },
    holdsOnTop: false, placeOnTop: true,
    defaults: {
      name: '書類ケース', width: 27.6, depth: 33.5, height: 25.2, color: '#e9eaec',
      rows: stack('drawer', [1, 1, 1, 1, 1]),
    },
  },
  openbox: {
    label: '収納ボックス', category: 'small', note: 'ふたなし・棚に入れて使う',
    keywords: [...BOX_WORDS, 'インボックス', 'ふたなし', 'カラーボックス'], style: 'bin',
    frame: { side: 0.8, top: 0, bottom: 0.8, back: 0.8, divider: 0.8 },  // open top
    holdsOnTop: false, placeOnTop: true,
    defaults: {
      name: '収納ボックス', width: 38.5, depth: 26.4, height: 23.6, color: '#e9e7e2',
      rows: [{ h: 1, kinds: ['shelf'], labels: ['箱の中'] }],
    },
  },
  filebox: {
    label: 'ファイルボックス', category: 'small', note: 'A4を立てて入れる',
    keywords: [...BOX_WORDS, 'ファイル', 'ファイルボックス', 'A4', '書類', 'しょるい'], style: 'bin',
    look: 'file',        // the sides are cut on a slant, the front is lower
    frame: { side: 0.8, top: 0, bottom: 0.8, back: 0.8, divider: 0.8 },  // open top
    holdsOnTop: false, placeOnTop: true,
    defaults: {
      name: 'ファイルボックス', width: 10, depth: 27.6, height: 31.8, color: '#f3f3f0',
      rows: [{ h: 1, kinds: ['shelf'], labels: ['箱の中'] }],
    },
  },
  custom: {
    label: '自由な家具', category: 'other', note: '段や区画を自由に作る',
    keywords: ['自由', 'その他', '家具', 'カスタム', '収納'], style: 'box',
    frame: { side: 1.8, top: 1.8, bottom: 3, back: 0.6, divider: 1.8 },
    defaults: {
      name: '家具', width: 60, depth: 40, height: 90, color: '#c8a27c',
      rows: [{ h: 1, kinds: ['shelf'] }, { h: 1, kinds: ['shelf'] }],
    },
  },
  // ---- 家じゅうの収納 (round 2, design 2026-11-06): キッチン, 洗面所・トイレ, 玄関, リビング, after `custom`
  cupboard: {
    label: '食器棚', category: 'kitchen', note: 'ガラス扉・引き出し・下に扉',
    keywords: [...KITCHEN_WORDS, '食器棚', 'しょっきだな', '食器', 'カップボード', 'ガラス', '引き出し'], style: 'box',
    look: 'cupboard',    // the door rows at the top are glass doors, one per column; the lower doors stay wood (M2)
    tallDoors: true,     // the wooden doors below stay one door per column when a row is split (M1)
    frame: { side: 1.8, top: 3, bottom: 9, back: 2.5, divider: 2.5 },
    defaults: {
      name: '食器棚', width: 70, depth: 45, height: 201, color: '#4f3a2c',
      rows: [
        { h: 5.05, kinds: ['door', 'door'] },
        { h: 5.05, kinds: ['door', 'door'] },
        { h: 1.2, kinds: ['drawer'] },
        { h: 5.6, kinds: ['door', 'door'] },
      ],
    },
  },
  kitchenboard: {
    label: 'キッチンボード', category: 'kitchen', note: 'レンジ台・スライド棚付き',
    keywords: [...KITCHEN_WORDS, 'キッチンボード', 'レンジ台', 'レンジボード', '食器棚', '家電', '引き出し'], style: 'box',
    tallDoors: true,     // M1: a door row split to show its inner shelf keeps one door per column
    trays: true,
    frame: { side: 2.5, top: 6, bottom: 8, back: 2, divider: 2 },
    defaults: {
      name: 'キッチンボード', width: 80, depth: 45, height: 195, color: '#ebe6dd',
      rows: [
        { h: 5.3, kinds: ['door', 'door'] },
        { h: 4.9, kinds: ['shelf'], labels: ['レンジ台'] },
        { h: 3.4, kinds: ['drawer', 'tray'], labels: ['引き出し', 'スライド棚'] },
        { h: 3.9, kinds: ['door', 'door'] },
      ],
    },
  },
  systemkitchen: {
    label: 'システムキッチン', category: 'kitchen', note: 'シンク・コンロの下に引き出し',
    keywords: [...KITCHEN_WORDS, 'システムキッチン', 'シンク', 'コンロ', '流し台', 'ながしだい', '作り付け', '引き出し'],
    style: 'box',
    top: 'kitchen',      // a sink in the top over the first column, a cooktop over the last, a recessed plinth (M5)
    closedVoids: true,   // the sink front and the grill are closed panels, not open holes (M4)
    frame: { side: 1.8, top: 4, bottom: 10, back: 8, divider: 1 },   // top: the counter; bottom: the plinth
    defaults: {
      name: 'システムキッチン', width: 255, depth: 65, height: 85, color: '#efede8',
      rows: [
        { h: 1.5, w: [1.2, 1.2, 1], kinds: ['void', 'drawer', 'void'], labels: ['シンク前', '調理台下・1段目', 'グリル'] },
        { h: 2.4, w: [1.2, 1.2, 1], kinds: ['drawer', 'drawer', 'drawer'], labels: ['シンク下・上', '調理台下・2段目', 'コンロ下・上'] },
        { h: 3.2, w: [1.2, 1.2, 1], kinds: ['drawer', 'drawer', 'drawer'], labels: ['シンク下・下', '調理台下・3段目', 'コンロ下・下'] },
      ],
    },
  },
  wallcabinet: {
    label: '吊り戸棚', category: 'kitchen', note: '壁の高いところに付ける戸棚',
    keywords: [...KITCHEN_WORDS, '吊り戸棚', '吊戸棚', 'つりとだな', 'アッパーキャビネット', 'トイレの吊り戸棚', '壁',
      'つり戸棚'],
    style: 'box',
    wall: true,          // hangs on a wall at defaults.y, rests on nothing (M12, design 2026-11-05 §2.4)
    tallDoors: true,     // the two rows (the inner shelf) behind one pair of doors (M1)
    frame: { side: 1.8, top: 1.8, bottom: 1.8, back: 0.6, divider: 1.8 },
    holdsOnTop: false,
    defaults: {
      name: '吊り戸棚', width: 90, depth: 37.5, height: 50, color: '#efede8', y: 150,
      rows: [{ h: 1, kinds: ['door', 'door'] }, { h: 1, kinds: ['door', 'door'] }],
    },
  },
  kitchencounter: {
    label: 'キッチンカウンター', category: 'kitchen', note: '天板に家電・スライド棚付き',
    keywords: [...KITCHEN_WORDS, 'キッチンカウンター', 'カウンター', 'レンジ台', 'キャスター', '間仕切り', '引き出し'],
    style: 'wagon',
    trays: true,
    frame: { side: 1.5, top: 2.5, bottom: 7, back: 7, divider: 1.5 },   // bottom: casters
    defaults: {
      name: 'キッチンカウンター', width: 80, depth: 45, height: 85, color: '#f1f1ee',
      rows: [
        { h: 3.8, w: [2, 1], kinds: ['tray', 'drawer'], labels: ['スライド棚', '引き出し'] },
        { h: 3.6, w: [2, 1], kinds: ['door', 'door'] },
      ],
    },
  },
  gapwagon: {
    label: 'すき間ワゴン', category: 'kitchen', note: '幅18cm・すき間から引き出す',
    keywords: [...KITCHEN_WORDS, 'すき間', '隙間', 'すきま', 'スリム', 'キャスター', '冷蔵庫', '調味料', '洗面所のすき間',
      '隙間ワゴン', 'すきまワゴン', '隙間収納', 'すき間収納'],
    style: 'wagon',
    look: 'side',        // a closed front with a handle, the shelves open on the side, the whole wagon slides out (M9)
    frame: { side: 2.25, top: 2, bottom: 10.5, back: 5.5, divider: 3 },   // bottom: casters; back: front panel + back
    holdsOnTop: false, holdsInCells: false,   // the whole wagon slides out when a shelf is tapped: nothing on or in it
    defaults: {
      name: 'すき間ワゴン', width: 18, depth: 48.5, height: 171.5, color: '#f3f2ee',
      rows: stack('shelf', [3.65, 3.65, 1.85, 1.9, 3.45]),
    },
  },
  binrack: {
    label: 'ゴミ箱上ラック', category: 'kitchen', note: '下にゴミ箱・上にレンジ',
    keywords: [...KITCHEN_WORDS, ...SHELF_WORDS, 'ゴミ箱', 'ごみ箱', 'ダストボックス', 'レンジ台', 'レンジラック', '分別', 'ごみばこ'],
    style: 'box',
    trays: true,
    frame: { side: 2, top: 2, bottom: 1, back: 3, divider: 2 },   // bottom: adjusters; the trash space reaches the floor
    defaults: {
      name: 'ゴミ箱上ラック', width: 80, depth: 46, height: 180, color: '#5b4033',
      rows: [
        { h: 4.1, w: [2, 1], kinds: ['door', 'door'] },
        { h: 4.9, kinds: ['shelf'], labels: ['電子レンジ'] },
        { h: 8.3, kinds: ['void'], labels: ['ゴミ箱'] },
      ],
    },
  },
  pantry: {
    label: 'パントリー収納', category: 'kitchen', note: '食品や日用品のストックに',
    keywords: [...KITCHEN_WORDS, 'パントリー', 'キッチンストッカー', 'ストッカー', 'ストック', '食品', '戸棚'], style: 'box',
    frame: { side: 1.8, top: 2, bottom: 8, back: 0.6, divider: 1.8 },
    defaults: {
      name: 'パントリー収納', width: 60, depth: 43, height: 180, color: '#4e3b2f',
      rows: [{ h: 9.5, kinds: ['door', 'door'] }, { h: 7, kinds: ['door', 'door'] }],
    },
  },
  vanity: {
    label: '洗面化粧台', category: 'washroom', note: '鏡の裏と洗面台の下に収納',
    keywords: [...WASH_WORDS, '洗面台', '洗面', '鏡', 'かがみ', 'ミラー', '三面鏡', 'ミラーキャビネット', 'せんめんだい'], style: 'vanity',
    top: 'vanity',       // a basin and a faucet in the counter (M5)
    frame: { side: 1.8, top: 12, bottom: 8, back: 0.6, divider: 1.8 },  // the base cabinet: top = the counter
    holdsOnTop: false,   // its top is the mirror cabinet's, 17 cm deep at the back
    defaults: {
      name: '洗面台', width: 75, depth: 50, height: 178, color: '#f4f4f2',
      rows: [{ h: 1, kinds: ['door', 'door'], labels: ['洗面台の下・左', '洗面台の下・右'] }],
      blocks: [{
        role: 'mirrorcab', d: 17, h: 93,
        rows: [{ h: 1, kinds: ['door', 'door', 'door'] }],
      }],
    },
  },
  laundryrack: {
    label: 'ランドリーラック', category: 'washroom', note: '洗濯機の上に棚2段',
    keywords: [...WASH_WORDS, ...SHELF_WORDS, 'ランドリー', '洗濯機', 'せんたくき', '洗濯機ラック', '洗濯'], style: 'rack',
    openVoid: true,      // the washer space (a void row) gets no wire shelf at its bottom (M10)
    frame: { side: 2, top: 2, bottom: 2, back: 0.3, divider: 2 },
    holdsOnTop: false,   // like the スチールラック: the top row is the space on the upper shelf
    defaults: {
      name: 'ランドリーラック', width: 75, depth: 55, height: 183, color: '#f0f0ee',
      rows: [
        { h: 2.65, kinds: ['shelf'], labels: ['上の棚'] },
        { h: 1.9, kinds: ['shelf'], labels: ['下の棚'] },
        { h: 12.95, kinds: ['void'], labels: ['洗濯機'] },
      ],
    },
  },
  sanitarychest: {
    label: 'サニタリーチェスト', category: 'washroom', note: '奥行き30cm・引き出し4段',
    keywords: [...WASH_WORDS, 'サニタリー', 'タオル', '下着', '洗剤', 'スリム', '引き出し', 'サニタリー収納', 'タオル収納'],
    style: 'box',
    tallDoors: true,     // M1, as for the キッチンボード
    frame: { side: 1.8, top: 1.8, bottom: 0, back: 0.6, divider: 1.5 },   // bottom 0: the lowest space is on the floor
    defaults: {
      name: 'サニタリーチェスト', width: 45, depth: 30, height: 180, color: '#f2f1ec',
      rows: [
        { h: 5.5, kinds: ['door', 'door'] },
        { h: 3.8, kinds: ['shelf'] },
        ...stack('drawer', [1.6, 1.6, 1.6, 1.6]),
        { h: 0.9, kinds: ['shelf'], labels: ['体重計'] },
      ],
    },
  },
  laundrywagon: {
    label: 'ランドリーワゴン', category: 'washroom', note: 'キャスター付き・かご2段',
    keywords: [...WASH_WORDS, 'ランドリー', '洗濯かご', 'ランドリーバスケット', 'かご', 'バスケット', 'キャスター', '脱衣かご', 'だついかご'],
    style: 'wagon',
    look: 'laundry',     // the drawers are open baskets in a thin steel frame (M8)
    frame: { side: 0.5, top: 0, bottom: 8, back: 0.5, divider: 0 },   // bottom: casters; the upper basket is the top
    holdsOnTop: false,   // an open basket
    defaults: {
      name: 'ランドリーワゴン', width: 41, depth: 30, height: 93.5, color: '#f2f2f0',
      rows: [
        { h: 2.65, kinds: ['drawer'], labels: ['上のかご'] },
        { h: 2, kinds: ['void'] },
        { h: 3.9, kinds: ['drawer'], labels: ['下のかご'] },
      ],
    },
  },
  toiletrack: {
    label: 'トイレラック', category: 'washroom', note: '奥行き16cm・引き戸',
    keywords: ['トイレ', 'お手洗い', 'トイレットペーパー', 'ペーパー', '薄型', '引き戸', '掃除用品', 'トイレ収納', 'トイレ棚'],
    style: 'box',
    frame: { side: 1.5, top: 1.8, bottom: 2.2, back: 0.5, divider: 1.5 },
    defaults: {
      name: 'トイレラック', width: 40, depth: 16, height: 60, color: '#f4f2ee',
      rows: [{ h: 1, kinds: ['slide'], labels: ['引き戸の中'] }],
    },
  },
  shoebox: {
    label: '下駄箱', category: 'entrance', note: '開き戸・靴が約15足',
    keywords: [...ENTRANCE_WORDS, ...SHOE_WORDS, 'げたばこ', 'シューズボックス', '扉', 'げた箱', 'くつばこ', '靴入れ'],
    style: 'box',
    tallDoors: true,     // the doors of a column are one tall door (M1)
    frame: { side: 1.8, top: 2, bottom: 10, back: 0.6, divider: 1.5 },   // bottom: the legs
    defaults: {
      name: '下駄箱', width: 75.2, depth: 35, height: 101, color: '#f2f1ec',
      rows: [1, 1, 1, 1, 1].map((h) => ({ h, kinds: ['door', 'door'] })),
    },
  },
  tallshoebox: {
    label: '背の高い下駄箱', category: 'entrance', note: '左の扉が姿見・靴が約25足',
    keywords: [...ENTRANCE_WORDS, ...SHOE_WORDS, 'げたばこ', 'シューズボックス', '鏡', '姿見', 'ミラー', 'げた箱', 'くつばこ',
      '靴入れ'], style: 'box',
    tallDoors: true,     // M1
    mirrorDoors: 'left', // the left door's front is a full-length mirror (M3)
    frame: { side: 1.8, top: 2, bottom: 10, back: 1.5, divider: 1.5 },   // bottom: the legs
    defaults: {
      name: '下駄箱', width: 75.2, depth: 35, height: 184.5, color: '#7a5a43',
      rows: [1, 1, 1, 1, 1, 1, 1, 1].map((h) => ({ h, kinds: ['door', 'door'] })),
    },
  },
  shoerack: {
    label: 'シューズラック', category: 'entrance', note: '6段・天板に鍵を置ける',
    keywords: [...ENTRANCE_WORDS, ...SHOE_WORDS, ...SHELF_WORDS, '靴棚', 'くつだな'], style: 'rack',
    woodTop: true,       // a wooden top board that holds things (M10)
    frame: { side: 2, top: 1.8, bottom: 3, back: 0.3, divider: 1.2 },
    defaults: {
      name: 'シューズラック', width: 66, depth: 25, height: 87, color: '#f2f2f0',
      rows: stack('shelf', [1, 1, 1, 1, 1, 1]),
    },
  },
  umbrellastand: {
    label: '傘立て', category: 'entrance', note: '長傘を立てて入れる',
    keywords: [...ENTRANCE_WORDS, '傘', 'かさ', 'かさたて', '傘立', 'アンブレラ', '傘たて', 'かさ立て'], style: 'bin',
    frame: { side: 0.8, top: 0, bottom: 0.8, back: 0.8, divider: 0.8 },  // open top
    holdsOnTop: false, holdsInCells: false,   // umbrellas go in, boxes do not; it stands on the floor (no placeOnTop)
    defaults: {
      name: '傘立て', width: 22, depth: 12, height: 50, color: '#f3f3f0',
      rows: [{ h: 1, kinds: ['shelf'], labels: ['傘立ての中'] }],
    },
  },
  tvboard: {
    label: 'テレビ台', category: 'living', note: '真ん中が棚・左右に扉',
    keywords: [...LIVING_WORDS, 'テレビ', 'TV', 'テレビボード', 'ローボード', 'AVボード', 'レコーダー', 'ゲーム機', 'TVボード',
      'TV台', 'テレビラック', 'てれびだい'], style: 'box',
    tallDoors: true,     // M1: split into two rows, the side doors stay single and the centre shows its movable shelf
    frame: { side: 1.8, top: 2.5, bottom: 5.5, back: 3.2, divider: 1.8 },
    defaults: {
      name: 'テレビ台', width: 150, depth: 29.6, height: 31.1, color: '#4b3d33',
      rows: [{ h: 1, w: [1, 2, 1], kinds: ['door', 'shelf', 'door'] }],
    },
  },
  centertable: {
    label: 'センターテーブル', category: 'living', note: '引き出し付きの低いテーブル',
    keywords: [...LIVING_WORDS, 'テーブル', 'ローテーブル', 'リビングテーブル', 'ちゃぶ台', 'リモコン', 'ちゃぶだい'], style: 'table',
    frame: { side: 4, top: 2.5, bottom: 0, back: 1, divider: 1.5 },   // side: the legs; open below the drawer (M11)
    defaults: {
      name: 'センターテーブル', width: 100, depth: 45, height: 38, color: '#b8936a',
      rows: [{ h: 0.3, kinds: ['drawer'], labels: ['引き出し'] }, { h: 0.7, kinds: ['void'] }],
    },
  },
  undercounter: {
    label: 'カウンター下収納', category: 'living', note: '奥行き約30cm・引き戸',
    keywords: [...LIVING_WORDS, 'カウンター', 'カウンター下', 'キッチンカウンター', 'ダイニング', '引き戸', '薄型'], style: 'box',
    frame: { side: 1.5, top: 2.5, bottom: 3, back: 0.6, divider: 1.5 },
    defaults: {
      name: 'カウンター下収納', width: 75, depth: 29.6, height: 84.9, color: '#d9c3a0',
      rows: [{ h: 1, kinds: ['slide'], labels: ['引き戸の中'] }],
    },
  },
  randoseru: {
    label: 'ランドセルラック', category: 'living', note: '上にランドセル・教科書の棚',
    keywords: [...LIVING_WORDS, ...SHELF_WORDS, 'ランドセル', '教科書', '学校', '子ども', '学用品', 'リビング学習', '子供',
      'こども', 'キッズ'], style: 'box',
    hooks: 2,            // two bag hooks on the right side, drawn only (M11)
    frame: { side: 1.5, top: 1.8, bottom: 5.5, back: 1.5, divider: 1.5 },
    defaults: {
      name: 'ランドセルラック', width: 46, depth: 28.7, height: 76.3, color: '#93785f',
      rows: [
        { h: 3.24, kinds: ['shelf', 'shelf', 'shelf'] },
        { h: 1.05, kinds: ['drawer'] },
        { h: 2.31, kinds: ['shelf'] },
      ],
    },
  },
  toyrack: {
    label: 'おもちゃ収納', category: 'living', note: 'ボックスを引き出す3列',
    keywords: [...LIVING_WORDS, 'おもちゃ', '玩具', 'おもちゃ箱', 'トイラック', '子ども', 'ボックス', '子供', 'こども', 'キッズ'],
    style: 'box',
    look: 'bins',        // the drawers are front-less plastic boxes on rails (M8)
    frame: { side: 1.8, top: 1.8, bottom: 3.6, back: 0.6, divider: 1.8 },
    defaults: {
      name: 'おもちゃ収納', width: 99, depth: 44, height: 56, color: '#f2f1ec',
      rows: [
        { h: 1.1, kinds: ['drawer', 'drawer', 'drawer'] },
        { h: 2.4, kinds: ['drawer', 'drawer', 'drawer'] },
        { h: 1.2, kinds: ['shelf', 'shelf', 'shelf'] },
      ],
    },
  },
  // ---- 収納のしかたがちがう家具 (round 3, design 2026-11-12): 20 more after `toyrack`, each in its own category
  floorbed: {
    label: '床板下収納ベッド', category: 'bed', note: '引き出しの奥に、床板を上げて使う収納',
    keywords: [...BED_WORDS, '収納ベッド', '床板下', '床下収納', 'ゆかした', '長物収納', '引き出し', '宮棚', 'チェストベッド', 'ふた', '蓋',
      'マットレス下'],
    style: 'lidbed',
    frame: { side: 4, top: 20, bottom: 2, back: 1, divider: 2 },     // top = mattress + deck
    holdsOnTop: false,
    defaults: {
      name: 'ベッド', width: 210, depth: 97, height: 83, color: '#b08a64',
      rows: [
        { h: 0.26, kinds: ['lid', 'lid'], labels: ['床板下・足側', '床板下・頭側'] },
        { h: 0.74, kinds: ['drawer', 'drawer'], labels: ['引き出し・足側', '引き出し・頭側'] },
      ],
      blocks: [{ role: 'miya', d: 18, h: 33, rows: [{ h: 1, kinds: ['shelf'], labels: ['宮棚'] }] }],
    },
  },
  lidbed: {
    label: 'フタ式収納ベッド', category: 'bed', note: '床板のふたを上げて、下ぜんぶが収納',
    keywords: [...BED_WORDS, '収納ベッド', 'フタ式', 'ふたしき', 'ふた', '蓋', '床板', '床下収納', 'ゆかした', 'ヘッドレス', '大容量',
      'マットレス下'],
    style: 'lidbed',
    headboard: false,
    frame: { side: 3, top: 16, bottom: 2, back: 1, divider: 2 },
    holdsOnTop: false,
    defaults: {
      name: 'ベッド', width: 197, depth: 97, height: 56, color: '#cfb592',
      rows: [{ h: 1, kinds: ['lid', 'lid'], labels: ['床板下・足側', '床板下・頭側'] }],
    },
  },
  longchestbed: {
    label: 'チェストベッド（長物収納）', category: 'bed', note: '引き出し4つと、奥に長い物の収納',
    keywords: [...BED_WORDS, 'チェストベッド', 'チェスト', '収納ベッド', '長物収納', 'ながもの', '引き出し', '床板下', 'ゆかした', '宮棚', 'ふた',
      '蓋', 'マットレス下'],
    style: 'lidbed',
    frame: { side: 4, top: 20, bottom: 2, back: 1, divider: 2 },
    holdsOnTop: false,
    defaults: {
      name: 'ベッド', width: 214, depth: 100, height: 80, color: '#8b6a4e',
      rows: [
        { h: 0.16, kinds: ['lid'], labels: ['長物収納'] },
        { h: 0.3, kinds: ['drawer', 'drawer'], labels: ['浅い引き出し・足側', '浅い引き出し・頭側'] },
        { h: 0.54, kinds: ['drawer', 'drawer'], labels: ['深い引き出し・足側', '深い引き出し・頭側'] },
      ],
      blocks: [{ role: 'miya', d: 17, h: 22, rows: [{ h: 1, kinds: ['shelf'], labels: ['宮棚'] }] }],
    },
  },
  tatamibed: {
    label: '畳ベッド', category: 'bed', note: '畳の下に収納、横に引き出し',
    keywords: [...BED_WORDS, '畳', 'たたみ', '畳ベッド', '小上がり', 'こあがり', '収納ベッド', '引き出し', '和室', '布団', 'ふとん', '畳下収納'],
    style: 'lidbed',
    look: 'tatami',      // tatami mats instead of a mattress
    frame: { side: 4, top: 7, bottom: 2, back: 1, divider: 2 },      // top = the mat + deck
    holdsOnTop: false,
    defaults: {
      name: '畳ベッド', width: 200, depth: 98, height: 45, color: '#a67b5b',
      rows: [
        { h: 0.2, kinds: ['lid', 'lid'], labels: ['畳の下・足側', '畳の下・頭側'] },
        { h: 0.27, kinds: ['drawer', 'drawer'], labels: ['浅い引き出し・足側', '浅い引き出し・頭側'] },
        { h: 0.53, kinds: ['drawer', 'drawer'], labels: ['深い引き出し・足側', '深い引き出し・頭側'] },
      ],
    },
  },
  plasticchest: {
    label: 'プラスチックチェスト', category: 'storage', note: '木の天板・引き出し5段',
    keywords: [...CLOTHES_WORDS, 'チェスト', 'プラスチック', 'プラチェスト', '樹脂', '引き出し', 'ひきだし', '衣類', 'たんす', '衣装ケース',
      '収納ケース', '天板'],
    style: 'case',
    woodTop: true,       // a wooden top board on the plastic body
    frame: { side: 1.2, top: 2.6, bottom: 3, back: 0.8, divider: 1 },
    defaults: {
      name: 'チェスト', width: 56, depth: 41.5, height: 100, color: '#eef0f2',
      rows: [1, 1, 1, 1, 1].map((h) => ({ h, kinds: ['drawer'] })),
    },
  },
  oshiirechest: {
    label: '押入れチェスト', category: 'small', note: '押し入れに入れる、奥に長い引き出し3段',
    keywords: [...BOX_WORDS, '押入れ', '押入', 'おしいれ', '押し入れ収納', 'チェスト', '引き出し', 'ひきだし', '衣装ケース', 'いしょうケース',
      '衣類'],
    style: 'case',
    frame: { side: 0.8, top: 0.8, bottom: 0.8, back: 0.6, divider: 0.5 },
    holdsOnTop: false, placeOnTop: true,
    defaults: {
      name: '押入れチェスト', width: 39, depth: 74, height: 54, color: '#eef0f2',
      rows: [1, 1, 1].map((h) => ({ h, kinds: ['drawer'] })),
    },
  },
  slidewardrobe: {
    label: '引き戸のワードローブ', category: 'storage', note: '引き戸・中にハンガーや棚',
    keywords: [...CLOTHES_WORDS, 'ワードローブ', 'クローゼット', '洋服タンス', '洋服だんす', '引き戸', 'ひきど', 'スライド', 'ハンガー'],
    style: 'box',
    frame: { side: 2, top: 2.5, bottom: 6, back: 0.6, divider: 2 },
    defaults: {
      name: 'ワードローブ', width: 120, depth: 62, height: 189, color: '#d9c3a0',
      rows: [{ h: 1, kinds: ['slide'], labels: ['引き戸の中'] }],
    },
  },
  foldcloset: {
    label: '折れ戸のクローゼット', category: 'storage', note: '折れ戸・枕棚とハンガーパイプ',
    keywords: [...CLOTHES_WORDS, 'クローゼット', '折れ戸', 'おれど', '折戸', '作り付け', '造り付け', 'つくりつけ', '枕棚', 'まくらだな',
      'ハンガーパイプ', 'ウォークイン'],
    style: 'box',
    foldDoors: true,     // two-panel folding doors over the whole front
    frame: { side: 3, top: 3, bottom: 1.5, back: 1, divider: 2.5 },
    holdsOnTop: false,
    defaults: {
      name: 'クローゼット', width: 170, depth: 60, height: 230, color: '#f2efe9',
      rows: [
        { h: 0.2, kinds: ['shelf'], labels: ['枕棚'] },
        { h: 0.8, kinds: ['hang'], labels: ['ハンガーパイプ'] },
      ],
    },
  },
  slideshelf: {
    label: 'スライド式本棚', category: 'shelf', note: '前の棚を動かして、奥の棚も使う',
    keywords: [...SHELF_WORDS, '本棚', 'ほんだな', '書棚', 'スライド', 'スライド書棚', 'スライド本棚', 'コミック', '漫画', 'まんが', '文庫',
      '大容量'],
    style: 'box',
    look: 'slidefront',  // front units on rails before a full-width back shelf
    holdsInCells: false,
    frame: { side: 1.5, top: 1.5, bottom: 4, back: 0.5, divider: 1.5 },
    defaults: {
      name: 'スライド式本棚', width: 90, depth: 29, height: 92, color: '#f2f1ec',
      rows: [1, 2, 3, 4, 5].map((n) => ({
        h: 1, kinds: ['shelf', 'shelf', 'shelf'], labels: [`前・左${n}段目`, `奥${n}段目`, `前・右${n}段目`],
      })),
    },
  },
  doorkitchen: {
    label: 'システムキッチン（開き扉）', category: 'kitchen', note: 'シンク・コンロの下が開き扉',
    keywords: [...KITCHEN_WORDS, 'システムキッチン', 'シンク', 'コンロ', '流し台', 'ながしだい', '開き扉', '開き戸', 'ひらきど', '扉', '賃貸'],
    style: 'box',
    top: 'kitchen',
    closedVoids: true,
    frame: { side: 1.8, top: 4, bottom: 10, back: 8, divider: 1 },
    defaults: {
      name: 'システムキッチン', width: 255, depth: 65, height: 85, color: '#efede8',
      rows: [
        { h: 1.5, w: [1.2, 1.2, 1], kinds: ['void', 'drawer', 'void'], labels: ['シンク前', '調理台下の引き出し', 'グリル'] },
        { h: 5.6, w: [0.6, 0.6, 0.6, 0.6, 0.5, 0.5], kinds: ['door', 'door', 'door', 'door', 'door', 'door'],
          labels: ['シンク下・左', 'シンク下・右', '調理台下・左', '調理台下・右', 'コンロ下・左', 'コンロ下・右'] },
      ],
    },
  },
  slidecupboard: {
    label: '食器棚（引き戸）', category: 'kitchen', note: '上はガラスの引き戸、下は木の引き戸',
    keywords: [...KITCHEN_WORDS, '食器棚', 'しょっきだな', '食器', '引き戸', 'ひきど', 'ガラス', '水屋', 'みずや', 'カップボード'],
    style: 'box',
    glassSlides: true,   // the slide rows at the top have glass panels
    frame: { side: 1.8, top: 3, bottom: 9, back: 2.5, divider: 2.5 },
    defaults: {
      name: '食器棚', width: 90, depth: 44, height: 182, color: '#6b4a33',
      rows: [
        { h: 5, kinds: ['slide'], labels: ['上の引き戸の中'] },
        { h: 1.1, kinds: ['drawer', 'drawer'] },
        { h: 4.2, kinds: ['slide'], labels: ['下の引き戸の中'] },
      ],
    },
  },
  flaprange: {
    label: 'レンジ台', category: 'kitchen', note: 'スライド棚・引き出し・フラップ扉',
    keywords: [...KITCHEN_WORDS, 'レンジ台', 'れんじだい', 'レンジボード', 'レンジラック', 'フラップ', 'フラップ扉', '家電', '炊飯器', 'スライド棚',
      'カウンター'],
    style: 'box',
    trays: true,
    flaps: true,
    frame: { side: 1.8, top: 2.5, bottom: 6, back: 1.5, divider: 1.8 },
    defaults: {
      name: 'レンジ台', width: 60, depth: 45, height: 87, color: '#ebe6dd',
      rows: [
        { h: 3, kinds: ['tray'], labels: ['スライド棚'] },
        { h: 1.4, kinds: ['drawer'], labels: ['引き出し'] },
        { h: 3, kinds: ['flap'], labels: ['フラップ扉の中'] },
      ],
    },
  },
  counterboard: {
    label: 'カップボード', category: 'kitchen', note: '上は吊り戸、間はカウンター、下は引き出しと扉',
    keywords: [...KITCHEN_WORDS, 'カップボード', '食器棚', 'しょっきだな', '背面収納', 'キッチンボード', 'カウンター', '吊り戸', '家電'],
    style: 'box',
    tallDoors: true,
    frame: { side: 1.8, top: 2.5, bottom: 8, back: 2, divider: 3 },
    holdsOnTop: false,
    defaults: {
      name: 'カップボード', width: 180, depth: 45, height: 235, color: '#efede8',
      rows: [
        { h: 7, kinds: ['door', 'door', 'door', 'door'] },
        { h: 8, kinds: ['shelf'], labels: ['カウンター'] },
        { h: 1.6, kinds: ['drawer', 'drawer'] },
        { h: 5.7, kinds: ['door', 'door', 'door', 'door'] },
      ],
    },
  },
  vanitydrawer: {
    label: '洗面化粧台（扉と引き出し）', category: 'washroom', note: '洗面台の下が、扉と引き出し2段',
    keywords: [...WASH_WORDS, '洗面台', '洗面', 'せんめんだい', '洗面化粧台', '鏡', 'かがみ', 'ミラー', '三面鏡', 'ミラーキャビネット', '引き出し',
      '扉'],
    style: 'vanity',
    top: 'vanity',
    frame: { side: 1.8, top: 12, bottom: 8, back: 0.6, divider: 1.8 },
    holdsOnTop: false,
    defaults: {
      name: '洗面台', width: 75, depth: 50, height: 178, color: '#f4f4f2',
      rows: [
        { h: 1, kinds: ['door', 'drawer'], labels: ['扉の中・上', '引き出し・上'] },
        { h: 1.2, kinds: ['door', 'drawer'], labels: ['扉の中・下', '引き出し・下'] },
      ],
      blocks: [{ role: 'mirrorcab', d: 17, h: 93, rows: [{ h: 1, kinds: ['door', 'door', 'door'] }] }],
    },
  },
  vanityslide: {
    label: '洗面化粧台（引き出し）', category: 'washroom', note: '洗面台の下が、ぜんぶ引き出し',
    keywords: [...WASH_WORDS, '洗面台', '洗面', 'せんめんだい', '洗面化粧台', '鏡', 'かがみ', 'ミラー', '三面鏡', 'ミラーキャビネット', '引き出し',
      'スライド収納'],
    style: 'vanity',
    top: 'vanity',
    frame: { side: 1.8, top: 12, bottom: 8, back: 0.6, divider: 1.8 },
    holdsOnTop: false,
    defaults: {
      name: '洗面台', width: 75, depth: 50, height: 178, color: '#f4f4f2',
      rows: [
        { h: 1, kinds: ['drawer'], labels: ['引き出し・上'] },
        { h: 1.2, kinds: ['drawer'], labels: ['引き出し・下'] },
      ],
      blocks: [{ role: 'mirrorcab', d: 17, h: 93, rows: [{ h: 1, kinds: ['door', 'door', 'door'] }] }],
    },
  },
  flapshoebox: {
    label: 'フラップ式の下駄箱', category: 'entrance', note: '手前に倒して開ける・うすい',
    keywords: [...ENTRANCE_WORDS, ...SHOE_WORDS, 'げたばこ', 'シューズボックス', 'フラップ', 'フラップ扉', '薄型', 'うすがた', 'スリム', 'げた箱',
      'くつばこ', '靴入れ'],
    style: 'box',
    flaps: true,
    flapLook: 'tilt',    // the flap tilts forward with a bin for the shoes
    frame: { side: 1.8, top: 2, bottom: 8, back: 0.6, divider: 1.5 },
    defaults: {
      name: '下駄箱', width: 90, depth: 33, height: 90, color: '#f2f1ec',
      rows: [1, 1].map((h) => ({ h, kinds: ['flap', 'flap'] })),
    },
  },
  slideshoebox: {
    label: '引き戸の下駄箱', category: 'entrance', note: '引き戸・上に小さな引き出し',
    keywords: [...ENTRANCE_WORDS, ...SHOE_WORDS, 'げたばこ', 'シューズボックス', '引き戸', 'ひきど', 'げた箱', 'くつばこ', '靴入れ'],
    style: 'box',
    frame: { side: 1.8, top: 2, bottom: 8, back: 0.6, divider: 1.5 },
    defaults: {
      name: '下駄箱', width: 80, depth: 38, height: 95, color: '#b08a64',
      rows: [
        { h: 1, kinds: ['drawer', 'drawer'] },
        { h: 5, kinds: ['slide'], labels: ['引き戸の中'] },
      ],
    },
  },
  flaptvboard: {
    label: 'テレビ台（フラップ扉）', category: 'living', note: '真ん中がフラップ扉・左右に引き出し',
    keywords: [...LIVING_WORDS, 'テレビ', 'TV', 'テレビボード', 'ローボード', 'AVボード', 'フラップ', 'フラップ扉', 'レコーダー',
      'ゲーム機', 'TVボード', 'TV台', 'テレビラック', 'てれびだい', '引き出し'],
    style: 'box',
    flaps: true,
    tallDoors: true,     // the two flap cells of the middle column are one flap with a shelf inside
    frame: { side: 1.8, top: 2.5, bottom: 5.5, back: 3.2, divider: 1.8 },
    defaults: {
      name: 'テレビ台', width: 150, depth: 45, height: 46, color: '#4b3d33',
      rows: [
        { h: 1, w: [1, 1.4, 1], kinds: ['drawer', 'flap', 'drawer'], labels: ['左の引き出し・上', 'フラップ扉の中・上', '右の引き出し・上'] },
        { h: 1, w: [1, 1.4, 1], kinds: ['drawer', 'flap', 'drawer'], labels: ['左の引き出し・下', 'フラップ扉の中・下', '右の引き出し・下'] },
      ],
    },
  },
  drawertvboard: {
    label: 'テレビ台（引き出し）', category: 'living', note: '横に並んだ引き出し3つ',
    keywords: [...LIVING_WORDS, 'テレビ', 'TV', 'テレビボード', 'ローボード', 'AVボード', 'TVボード', 'TV台', 'テレビラック', 'てれびだい',
      '引き出し', 'ひきだし'],
    style: 'box',
    frame: { side: 1.8, top: 2.5, bottom: 6, back: 3, divider: 1.8 },
    defaults: {
      name: 'テレビ台', width: 180, depth: 42, height: 36, color: '#d9c3a0',
      rows: [{ h: 1, kinds: ['drawer', 'drawer', 'drawer'] }],
    },
  },
  tatamiunit: {
    label: '畳ユニット', category: 'living', note: '小上がり・畳の下に引き出し2段',
    keywords: [...LIVING_WORDS, '畳', 'たたみ', '畳ユニット', '小上がり', 'こあがり', 'ユニット畳', '高床', '和室', '引き出し', '畳収納'],
    style: 'box',
    look: 'tatami',      // the top is a tatami mat
    frame: { side: 2, top: 6, bottom: 1.5, back: 58, divider: 2 },   // top = the mat; drawers ~60 cm deep
    defaults: {
      name: '畳ユニット', width: 60, depth: 120, height: 40, color: '#b8936a',
      rows: [1, 1].map((h) => ({ h, kinds: ['drawer'] })),
    },
  },
  // ハンガーラックの形 (design 2026-11-18): five racks whose shape differs from the ハンガーラック. Style hanger; the look
  // decides the frame (scene buildHangerLook), the front views and, for 'corner', where the cells are (cornerArm).
  ahanger: {
    label: 'A型ハンガーラック', category: 'shelf', note: '横から見るとA字・パイプ1本',
    keywords: [...CLOTHES_WORDS, 'ハンガー', 'ハンガーラック', 'ラック', 'A型', 'A字', 'えーがた', '木製', 'コート', 'パイプ'],
    style: 'hanger',
    look: 'aframe',      // side frames shaped like an A: the legs splay toward the floor, front and back
    frame: { side: 3, top: 4, bottom: 4, back: 0.3, divider: 3 },
    holdsOnTop: false,
    defaults: {
      name: 'A型ハンガー', width: 100, depth: 60, height: 155, color: '#c9a77f',
      rows: [{ h: 1, kinds: ['hang'], labels: ['ハンガー'] }],
    },
  },
  tensionhanger: {
    label: '突っ張りハンガーラック', category: 'shelf', note: '床と天井に突っ張る・上の棚とパイプ2本',
    keywords: [...CLOTHES_WORDS, 'ハンガー', 'ハンガーラック', 'ラック', '突っ張り', 'つっぱり', '突っ張り棒', '天井', 'ポール', 'パイプ'],
    style: 'hanger',
    look: 'tension',     // two poles pressed between the floor and the ceiling; no base, no feet
    ceiling: true,       // a new one is as high as its room (main.js newPiece)
    frame: { side: 3.2, top: 4, bottom: 4, back: 0.3, divider: 2.5 },
    holdsOnTop: false,
    defaults: {
      name: '突っ張りハンガー', width: 90, depth: 40, height: 240, color: '#f2f1ec',
      rows: [
        { h: 0.9, kinds: ['shelf'], labels: ['上の棚'] },
        { h: 1.9, kinds: ['hang'], labels: ['上のパイプ'] },
        { h: 2, kinds: ['hang'], labels: ['下のパイプ'] },
      ],
    },
  },
  wallhanger: {
    label: '壁付けハンガー', category: 'shelf', note: '壁に付けるハンガーパイプ',
    keywords: [...CLOTHES_WORDS, 'ハンガー', 'ハンガーバー', 'ハンガーパイプ', '壁', 'かべ', '壁付け', 'かべつけ', '壁掛け', 'コート', 'パイプ'],
    style: 'hanger',
    look: 'wall',        // a bar on two brackets fixed to the wall
    wall: true,          // hangs on a wall at defaults.y (cm from the floor to its bottom), rests on nothing
    frame: { side: 1.5, top: 1.5, bottom: 1, back: 1, divider: 1.5 },
    holdsOnTop: false,
    defaults: {
      name: '壁付けハンガー', width: 80, depth: 30, height: 20, color: '#3e4249', y: 160,
      rows: [{ h: 1, kinds: ['hang'], labels: ['ハンガー'] }],
    },
  },
  cornerhanger: {
    label: 'コーナーハンガーラック', category: 'shelf', note: '部屋の角に置くL字・パイプ2本',
    keywords: [...CLOTHES_WORDS, 'ハンガー', 'ハンガーラック', 'ラック', 'コーナー', 'L字', 'エル字', '角', 'すみ', 'パイプ'],
    style: 'hanger',
    look: 'corner',      // L-shaped: a rail along the back and one along the left side (cornerArm)
    frame: { side: 2.5, top: 4, bottom: 6, back: 0.3, divider: 3 },
    holdsOnTop: false,
    defaults: {
      name: 'コーナーハンガー', width: 110, depth: 110, height: 175, color: '#3e4249',
      rows: [
        { h: 5, kinds: ['hang', 'hang'], labels: ['横のパイプ', '奥のパイプ'] },
        { h: 1, kinds: ['shelf', 'shelf'], labels: ['横の下の棚', '奥の下の棚'] },
      ],
    },
  },
  coverhanger: {
    label: 'カバー付きハンガーラック', category: 'shelf', note: '布のカバーで包む・前を巻き上げて開ける',
    keywords: [...CLOTHES_WORDS, 'ハンガー', 'ハンガーラック', 'ラック', 'カバー', 'カバー付き', 'ほこり', 'ファンシーケース',
      'クローゼットハンガー', '洋服掛け', 'ファスナー'],
    style: 'hanger',
    look: 'cover',       // a fabric cover round the frame; its front rolls up while a cell is open
    frame: { side: 1.5, top: 3, bottom: 5, back: 0.5, divider: 2 },
    holdsOnTop: false,
    keepFront: 2,        // cm kept free in front of a box in every cell, so the shut cover's front hides it (cellSpace)
    defaults: {
      name: 'カバー付きハンガー', width: 90, depth: 50, height: 156, color: '#c9c2b6',
      rows: [{ h: 5, kinds: ['hang'], labels: ['カバーの中'] }, { h: 1, kinds: ['shelf'], labels: ['下の棚'] }],
    },
  },
});

export const PRESET_KEYS = Object.freeze(Object.keys(PRESETS));

export const COLOR_SWATCHES = deepFreeze([
  { color: '#d9c3a0', label: 'ナチュラル' },
  { color: '#b98a5e', label: 'オーク' },
  { color: '#8b5e3c', label: 'ブラウン' },
  { color: '#5b4033', label: 'ウォルナット' },
  { color: '#f2f1ec', label: 'ホワイト' },
  { color: '#a3a7ad', label: 'グレー' },
  { color: '#3e4249', label: 'チャコール' },
]);

// ----------------------------------------------------------------------------------------- catalog

// The preset a piece (or a type key) belongs to; unknown types are `custom`.
function presetOf(f) {
  const type = typeof f === 'string' ? f : f?.type;
  return PRESETS[has(PRESETS, type) ? type : 'custom'];
}

// A preset's carcass thickness; a preset without its own frame (e.g. one a test adds) is built like 自由な家具.
const presetFrame = (f) => presetOf(f).frame ?? PRESETS.custom.frame;

// How a piece is built: 'box' | 'desk' | 'bed' | 'slatbed' | 'loftbed' | 'rack' | 'hanger' | 'closet' | 'lidbox' | 'case'
// | 'wagon' | 'dresser' | 'liftbed' | 'pipebed' | 'bunkbed' | 'bin' | 'vanity' | 'table' | 'lidbed'.
export function styleOf(f) {
  return presetOf(f).style ?? 'box';
}

const KIND_OFFERS = deepFreeze({
  lidbox: ['lid', 'shelf'],
  case: ['drawer', 'shelf'],
  hanger: ['hang', 'shelf', 'void'],
  wagon: ['drawer', 'shelf', 'door', 'void'],
  bin: ['shelf'],
  liftbed: ['lid', 'void'],
  lidbed: ['lid', 'drawer', 'void'],                  // ふた in the top row only (kindsFor; design 2026-11-12 §2.2)
  pipebed: ['shelf', 'void'],
  bunkbed: ['shelf', 'void'],
  dresser: ['lid', 'drawer', 'shelf', 'door', 'void'],
  miya: ['shelf', 'void'],                            // the 宮棚 part of a parts bed (any bed style)
  vanity: ['door', 'drawer', 'shelf', 'void'],        // 洗面台の下 (design 2026-11-06 §3.1)
  mirrorcab: ['door', 'shelf', 'void'],               // 扉 = a mirror door, 棚 = an open niche, なし = a fixed mirror
  table: ['drawer', 'shelf', 'void'],                 // センターテーブル
  other: ['drawer', 'shelf', 'door', 'slide', 'hang', 'void'],
});

// Part roles with their own offers; other parts take the style's.
const OWN_OFFERS = new Set(['miya', 'mirrorcab']);

// 'miya' / 'mirrorcab' when `f` is a partFurniture view of that part, or `partKey` names it on a parts bed / vanity;
// else null.
function offersRole(f, partKey) {
  if (OWN_OFFERS.has(f?.partRole)) return f.partRole;
  if (partKey === 'main' || !(isPartsBed(f) || isPartsVanity(f))) return null;
  const role = furnitureParts(f).find((p) => p.key === partKey)?.role;
  return OWN_OFFERS.has(role) ? role : null;
}

// The cell kinds the editor offers for a piece (SPEC §13.1). A stored kind outside the list still renders.
// The style decides, except for the 宮棚 of a parts bed and the mirror cabinet of a parts vanity (`partKey` names it,
// or `f` is its partFurniture view). `rowIdx` (0 = the top row of the part) matters for a 床板下のふた bed only: its
// ふた is the deck over the top row, so the rows below offer none.
export function kindsFor(f, partKey = 'main', rowIdx = 0) {
  const role = offersRole(f, partKey);
  const style = role ?? styleOf(f);
  const kinds = [...(has(KIND_OFFERS, style) ? KIND_OFFERS[style] : KIND_OFFERS.other)];
  if (style === 'lidbed' && rowIdx > 0) kinds.splice(kinds.indexOf('lid'), 1);
  // スライド棚: offered only where the preset has one (M7), right after 棚, never on a part with its own offers
  if (!role && presetOf(f).trays === true && kinds.includes('shelf')) kinds.splice(kinds.indexOf('shelf') + 1, 0, 'tray');
  // フラップ扉: the same way, right after 扉 (design 2026-11-12 N1)
  if (!role && presetOf(f).flaps === true && kinds.includes('door')) kinds.splice(kinds.indexOf('door') + 1, 0, 'flap');
  return kinds;
}

let presetIndex = null;

// Preset keys matching every word of `query` in their label, keywords, category label or note (normalizeText),
// best first: label prefix > label (a word of the preset's category first: 本棚 before 宮棚付きベッド for 棚) > keyword
// (whole > prefix > part of one) > category > note, then catalog order. Empty query → every key.
export function searchPresets(query) {
  const tokens = String(query ?? '').normalize('NFKC').split(/\s+/).map(normalizeText).filter(Boolean);
  if (!tokens.length) return [...PRESET_KEYS];
  presetIndex ??= PRESET_KEYS.map((key) => {
    const p = PRESETS[key];
    return {
      key, label: normalizeText(p.label), note: normalizeText(p.note), keywords: (p.keywords ?? []).map(normalizeText),
      category: normalizeText(CATEGORIES.find((c) => c.key === p.category)?.label),
      catWords: String(CATEGORIES.find((c) => c.key === p.category)?.label ?? '').split('・').map(normalizeText),
    };
  });
  const hits = [];
  presetIndex.forEach((p, order) => {
    let score = 0;
    for (const t of tokens) {
      let s = 0;
      if (p.label.startsWith(t)) s = 100;
      else if (p.label.includes(t)) s = p.catWords.includes(t) ? 81 : 80;
      else if (p.keywords.includes(t)) s = 70;
      else if (p.keywords.some((k) => k.startsWith(t))) s = 65;
      else if (p.keywords.some((k) => k.includes(t))) s = 60;
      else if (p.category.includes(t)) s = 50;
      else if (p.note.includes(t)) s = 40;
      if (!s) { score = 0; break; }
      score += s;
    }
    if (score > 0) hits.push({ key: p.key, score, order });
  });
  hits.sort((a, b) => b.score - a.score || a.order - b.order);
  return hits.map((h) => h.key);
}

// ---------------------------------------------------------------------------------------------- ids

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

export function newId(prefix = '') {
  const head = prefix == null ? '' : String(prefix);
  let out = '';
  const buf = new Uint8Array(16);
  while (out.length < 8) {
    globalThis.crypto.getRandomValues(buf);
    for (const b of buf) {
      if (b < 252) out += ID_CHARS[b % 36]; // 252 = 7 × 36: rejection keeps the alphabet uniform
      if (out.length === 8) break;
    }
  }
  return head + out;
}

function mintCellId(taken) {
  let id;
  do id = newId('c'); while (taken.has(id));
  taken.add(id);
  return id;
}

function mintBlockId(taken) {
  let id;
  do id = newId('b'); while (taken.has(id));
  taken.add(id);
  return id;
}

const validCellId = (id) => typeof id === 'string' && id !== '' && id !== '_total';
const validBlockId = (id) => typeof id === 'string' && id !== '' && id !== 'main';

// ------------------------------------------------------------------------------------ small helpers

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const dimOf = (v) => (Number.isFinite(+v) && +v > 0 ? +v : 1);
const weightOf = (v) => (Number.isFinite(+v) && +v > 0 ? +v : 1);
const kindOf = (k) => (has(CELL_KINDS, k) ? k : 'shelf');
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clampInt = (v, lo, hi) => clamp(Math.round(Number.isFinite(+v) ? +v : lo), lo, hi);
const clampWeight = (v) => clamp(weightOf(v), LIMITS.weightMin, LIMITS.weightMax);
const round1 = (v) => Math.round(v * 10) / 10;
// A finite number (numeric strings too) or null.
function numOf(v) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}
const sizeOf = (v) => { const n = numOf(v); return n != null && n > 0 ? n : null; };

function lookupFn(src) {
  if (!src) return () => undefined;
  if (src instanceof Map) return (id) => src.get(id);
  if (Array.isArray(src)) return (id) => src.find((f) => f && f.id === id);
  return (id) => (has(src, id) ? src[id] : undefined);
}

export function normalizeDeg(deg) {
  const d = Number.isFinite(+deg) ? +deg : 0;
  const r = ((d % 360) + 360) % 360;
  return Math.round(r * 1e6) / 1e6 % 360;
}

function rotCS(deg) {
  const d = normalizeDeg(deg);
  if (d === 0) return { c: 1, s: 0 };
  if (d === 90) return { c: 0, s: 1 };
  if (d === 180) return { c: -1, s: 0 };
  if (d === 270) return { c: 0, s: -1 };
  const r = (d * Math.PI) / 180;
  return { c: Math.cos(r), s: Math.sin(r) };
}

// --------------------------------------------------------------------------------- rooms/furniture

export function defaultRoom(overrides = {}) {
  return { name: 'わたしの部屋', width: 360, depth: 270, height: 240, floor: 'oak', wall: '#e6e3dc', order: 0, ...(overrides || {}) };
}

// Preset rows ({ h, kinds, w?, labels? }) → layout rows with fresh cell ids.
function presetRows(rows, taken) {
  return rows.map((r) => ({
    h: r.h,
    cells: r.kinds.map((kind, i) => {
      const cell = { id: mintCellId(taken), kind, w: r.w?.[i] ?? 1 };
      if (r.labels?.[i]) cell.label = r.labels[i];
      return cell;
    }),
  }));
}

export function createFurniture(type, overrides = {}) {
  const key = has(PRESETS, type) ? type : 'custom';
  const d = PRESETS[key].defaults;
  const taken = new Set();
  const layout = { rows: presetRows(d.rows, taken) };
  if (d.desk) layout.desk = { ...d.desk };
  if (d.blocks) {
    const blockIds = new Set();
    layout.blocks = d.blocks.map(({ rows, ...b }) => ({ id: mintBlockId(blockIds), ...b, rows: presetRows(rows, taken) }));
  }
  const extra = { ...(overrides || {}) };
  if (extra.layout) extra.layout = normalizeLayout(extra.layout);
  return {
    roomId: null, name: d.name, type: key, x: 0, z: 0, rotation: 0,
    ...(PRESETS[key].wall === true ? { y: wallY(key) } : {}),
    width: d.width, depth: d.depth, height: d.height, color: d.color, layout,
    ...extra,
  };
}

// ------------------------------------------------------------------- wall pieces (design 2026-11-05 §2.4)
// A wall piece (preset `wall: true`, 壁に付ける棚) hangs on a wall at `y` (cm from the floor to its bottom) and rests on
// nothing; like any piece with y > 0 it holds nothing (standsOnFloor).

// True for a piece (or a type key) whose preset hangs on a wall.
export function isWallPiece(f) {
  return presetOf(f).wall === true;
}

// Where a new piece of this type hangs (cm, its bottom above the floor): the preset's defaults.y, else 0.
export function wallY(type) {
  const p = presetOf(type);
  return p.wall === true && finite(p.defaults.y) && p.defaults.y > 0 ? p.defaults.y : 0;
}

// The highest `y` a piece may have in this room (its top at the ceiling), ≥ 0.
export function maxY(f, room) {
  return Math.max(0, dimOf(room?.height) - dimOf(f?.height));
}

// `y` kept between the floor and the ceiling (maxY); anything that is not a number counts as 0.
export function clampY(f, room, y) {
  return clamp(finite(+y) ? +y : 0, 0, maxY(f, room));
}

// Sanitised read-only view of layout rows for geometry (never mints ids, never throws).
// `idPrefix` names the placeholder ids of cells stored without one (desk parts use their own).
function layoutRows(layout, idPrefix = 'cell') {
  const out = [];
  for (const r of Array.isArray(layout?.rows) ? layout.rows : []) {
    const cells = (Array.isArray(r?.cells) ? r.cells : []).filter((c) => c && typeof c === 'object');
    if (!cells.length) continue;
    const ri = out.length;
    out.push({
      h: weightOf(r.h),
      cells: cells.map((c, ci) => ({
        id: typeof c.id === 'string' && c.id ? c.id : `${idPrefix}-${ri}-${ci}`,
        kind: kindOf(c.kind),
        w: weightOf(c.w),
        label: typeof c.label === 'string' ? c.label.trim() : '',
      })),
    });
  }
  return out;
}

// The new bed styles' frames are mostly bed (top = deck, mattress, the upper bunk): fitFrame scales them per axis.
const FREE_FIT = new Set(['liftbed', 'pipebed', 'bunkbed', 'lidbed']);
const FREE_FIT_KEEP = 8;                              // cm of under-bed space their vertical fit keeps

// Small pieces: shrink every board together so the carcass never takes more than half of a dimension.
// `left` / `right` default to `side` (desk parts may have a different side board on each side, or none).
// `fitBack` false: the back is depth kept free rather than a board (the L字 wing's), so it takes no part in the
// shrinking and is only kept inside the depth.
// `style` in FREE_FIT (liftbed, pipebed, bunkbed, lidbed): each axis on its own — the vertical boards only when they
// would leave less than FREE_FIT_KEEP cm, the sides by the horizontal half rule, the back by the depth half rule; a
// divider by the smaller of the two. Every other style keeps the one scale for all boards (pinned).
function fitFrame(base, W, H, D, rows, fitBack = true, style = null) {
  const left = base.left ?? base.side, right = base.right ?? base.side;
  const rowCount = Math.max(1, rows.length);
  const maxCols = Math.max(1, ...rows.map((r) => r.cells.length));
  const horiz = left + right + (maxCols - 1) * base.divider;
  const vert = base.top + base.bottom + (rowCount - 1) * base.divider;
  if (FREE_FIT.has(style)) {
    const sh = horiz > 0 ? Math.min(1, (W * 0.5) / horiz) : 1;
    const sv = vert > 0 && vert > H - FREE_FIT_KEEP ? Math.max(0, H - FREE_FIT_KEEP) / vert : 1;
    const sd = fitBack && base.back > 0 ? Math.min(1, (D * 0.5) / base.back) : 1;
    return {
      left: left * sh, right: right * sh, top: base.top * sv, bottom: base.bottom * sv,
      back: fitBack ? base.back * sd : clamp(base.back, 0, D), divider: base.divider * Math.min(sh, sv),
      side: base.side * sh,
    };
  }
  const s = Math.min(
    1,
    horiz > 0 ? (W * 0.5) / horiz : 1,
    vert > 0 ? (H * 0.5) / vert : 1,
    fitBack && base.back > 0 ? (D * 0.5) / base.back : 1,
  );
  return {
    left: left * s, right: right * s, top: base.top * s, bottom: base.bottom * s,
    back: fitBack ? base.back * s : clamp(base.back, 0, D), divider: base.divider * s, side: base.side * s,
  };
}

// The frame a partFurniture() view carries for its part, or null. Only a view (with its `partKey`) has one: a stray
// `frame` on stored furniture or a template is ignored.
function ownFrame(f) {
  const fr = f?.frame;
  if (!fr || typeof fr !== 'object' || typeof f.partKey !== 'string' || f.partKey === '') return null;
  const base = presetFrame(f);
  const num = (v, fallback) => (finite(v) && v >= 0 ? v : fallback);
  const side = num(fr.side, base.side);
  return {
    side, left: num(fr.left, side), right: num(fr.right, side), top: num(fr.top, base.top),
    bottom: num(fr.bottom, base.bottom), back: num(fr.back, base.back), divider: num(fr.divider, base.divider),
  };
}

// A partFurniture() view keeps its part's exact size, even 0 (a part squeezed to nothing by odd sizes).
const viewDim = (v) => (finite(v) && v >= 0 ? v : dimOf(v));

// Carcass thickness (cm) of the main grid: the preset's frame (a view's `f.frame` wins), scaled for small pieces.
// A view's frame was fitted to its part already; its back stays as it is (the wing's is not a board).
export function frameMetrics(f) {
  const own = ownFrame(f);
  if (own && f.partRole === 'miya') return { ...own };   // the 宮棚's frame is exact (bedGeometry), never fitted
  const dim = own ? viewDim : dimOf;
  const W = dim(f?.width), H = dim(f?.height), D = dim(f?.depth);
  const m = fitFrame(own ?? presetFrame(f), W, H, D, layoutRows(f?.layout), !own, styleOf(f));
  if (own) return m;
  return { side: m.side, top: m.top, bottom: m.bottom, back: m.back, divider: m.divider };
}

// Every cell (void included) of every part, in part order (SPEC §4, §13.3).
export function computeCells(f) {
  if (!f) return [];
  const out = [];
  const parts = furnitureParts(f);
  for (const part of parts) pushPartCells(out, part);
  const arm = cornerArm(f);                             // a コーナーハンガーラック's L (null for every other piece)
  if (arm) cornerCells(out, arm, parts[0]);
  return out;
}

// ---------------------------------------------------------------- ハンガーラックの形 (design 2026-11-18)
// The コーナーハンガーラック (look 'corner') is L-shaped: an arm along the left side (from the back to the front) and
// one along the back (from the left side to the right). Its rows' first cell is the side arm; the other cells of a row
// share the back arm. The arms are `t` cm thick (CORNER_ARM, less on a small rack). null — a plain ハンガーラック's
// cells — for every other piece, a part view, and a corner rack with a row of one cell or an arm too thin for a cell.
const CORNER_ARM = 45;
export function cornerArm(f) {
  if (!f || typeof f !== 'object' || styleOf(f) !== 'hanger' || presetOf(f).look !== 'corner' || ownFrame(f)) return null;
  const rows = layoutRows(f.layout);
  if (!rows.length || !rows.every((r) => r.cells.length >= 2)) return null;
  const W = dimOf(f.width), D = dimOf(f.depth);
  const t = Math.min(CORNER_ARM, W / 2, D / 2);
  const m = frameMetrics(f);
  const min = LIMITS.minCell;
  const backCols = Math.max(...rows.map((r) => r.cells.length)) - 1;
  if (t - m.side < min || t - m.back < min || D - t < min || W - t - m.side - backCols * m.divider < min * backCols) return null;
  return { t, x0: -W / 2, x1: -W / 2 + t, z0: -D / 2, z1: -D / 2 + t };
}

// Moves the cells of a corner rack's part into its arms: each row's first cell on the side arm (x0…x1 the arm, z from
// the back arm's front to the front), the others across the back arm (from the side arm to the right side, split by
// their widths as usual; z from the back to the arm's front). Rows keep their heights.
function cornerCells(out, arm, part) {
  const { m } = part;
  const byRow = new Map();
  for (const c of out) {
    if (!byRow.has(c.row)) byRow.set(c.row, []);
    byRow.get(c.row).push(c);
  }
  for (const [ri, cells] of byRow) {
    const ws = part.rows[ri].cells.map((c) => c.w);
    const side = cells[0];
    Object.assign(side, { x0: part.x0 + m.left, x1: arm.x1, z0: arm.z1, z1: part.z1, depth: part.z1 - arm.z1 });
    const back = cells.slice(1);
    const left = arm.x1 + m.divider, right = part.x1 - m.right;
    const avail = right - left - (back.length - 1) * m.divider;
    const sum = ws.slice(1).reduce((s, w) => s + w, 0);
    let x0 = left;
    back.forEach((c, i) => {
      const x1 = i === back.length - 1 ? right : x0 + (avail * ws[i + 1]) / sum;
      Object.assign(c, { x0, x1, z0: part.z0 + m.back, z1: arm.z1, depth: arm.z1 - part.z0 - m.back });
      x0 = x1 + m.divider;
    });
  }
}

// One part's cells inside its box `x0…z1` and frame `m`; labels of a part other than the main one start with its name.
function pushPartCells(out, part) {
  const { rows, m } = part;
  if (!rows.length) return;
  const rowCount = rows.length;
  const top = part.y1 - m.top, bottom = part.y0 + m.bottom;
  const left = part.x0 + m.left, right = part.x1 - m.right;
  const availH = top - bottom - (rowCount - 1) * m.divider;
  const sumH = rows.reduce((s, r) => s + r.h, 0);
  const depth = part.z1 - part.z0 - m.back;
  const front = part.z1;
  const prefix = part.role === 'main' ? '' : part.name;
  let y1 = top;
  rows.forEach((row, ri) => {
    const y0 = ri === rowCount - 1 ? bottom : y1 - (availH * row.h) / sumH;
    const colCount = row.cells.length;
    const availW = right - left - (colCount - 1) * m.divider;
    const sumW = row.cells.reduce((s, c) => s + c.w, 0);
    let x0 = left;
    row.cells.forEach((cell, ci) => {
      const x1 = ci === colCount - 1 ? right : x0 + (availW * cell.w) / sumW;
      out.push({
        id: cell.id, kind: cell.kind,
        label: cell.label || defaultCellLabel(ri, rowCount, ci, colCount, cell.kind, prefix),
        row: ri, col: ci, rowCount, colCount,
        x0, x1, y0, y1, depth, z0: front - depth, z1: front,
        part: part.key, partRole: part.role,
      });
      x0 = x1 + m.divider;
    });
    y1 = y0 - m.divider;
  });
}

export function storageCells(f) {
  return computeCells(f).filter((c) => c.kind !== 'void');
}

export function findCell(f, cellId) {
  if (!f || cellId == null) return null;
  return computeCells(f).find((c) => c.id === cellId) ?? null;
}

// ------------------------------------------------------------------------- desk parts (SPEC §13.3)
// A desk whose layout has `blocks` (even an empty list) is built from parts: the main part 天板下 (`layout.rows`,
// under the top board) and pedestals 袖, a hutch 上棚, wagons, side racks and an L-shaped wing. A desk without
// `blocks` is a legacy grid with the old geometry. Every other style has one part, the whole box.

const DESK_TOP = 3;                                   // top board thickness (cm)
const PART_ROLES = deepFreeze({                       // `kind`: what a part's default row holds
  pedestal: { sided: true, kind: 'drawer' },
  hutch: { sided: false, kind: 'shelf' },
  wagon: { sided: true, kind: 'drawer' },
  rack: { sided: true, kind: 'shelf' },
  wing: { sided: true, kind: 'shelf' },
  miya: { sided: false, kind: 'shelf' },              // a bed's 宮棚 (design 2026-11-05 §2.3), never a desk's
  mirrorcab: { sided: false, kind: 'door' },          // a 洗面化粧台's mirror cabinet (design 2026-11-06 §3.4), never a desk's or a bed's
});
// Part order (= cell order everywhere). One block per slot: a role and its side, but one hutch, wing, 宮棚 and mirror
// cabinet. The cabinet comes after the 宮棚: its cells come after the base's.
const PART_ORDER = ['pedestal:left', 'pedestal:right', 'wing', 'wagon:left', 'wagon:right', 'rack:left', 'rack:right', 'hutch', 'miya',
  'mirrorcab'];
const partSlot = (role, side) => (role === 'hutch' || role === 'wing' || role === 'miya' || role === 'mirrorcab' ? role : `${role}:${side}`);
const PART_FRAMES = deepFreeze({
  main: { side: 2, top: 0, bottom: 0, back: 6, divider: 2 },           // sides are legs, only where nothing stands
  pedestal: { side: 1.8, top: 0, bottom: 5, back: 0.6, divider: 1.5 },
  wing: { side: 1.8, top: 0, bottom: 3, back: 0.6, divider: 1.8 },     // back: max(.6, D − 50), see deskGeometry
  wagon: { side: 1.5, top: 1.5, bottom: 7, back: 0.6, divider: 1.2 },   // bottom: casters
  rack: { side: 1.8, top: 1.8, bottom: 3, back: 0.6, divider: 1.8 },
  hutch: { side: 1.8, top: 1.8, bottom: 0, back: 0.6, divider: 1.8 },
  mirrorcab: { side: 1.5, top: 8, bottom: 10, back: 1, divider: 1.5 },  // top: the light; bottom: the faucet's band
});

const MAIN_NAME = '天板下';
const BED_MAIN_NAME = 'ベッド';                       // the main part of a parts bed
const VANITY_MAIN_NAME = '洗面台の下';                 // the base of a parts vanity (no label prefix, like ベッド)

// 左袖 / 右袖, 上棚, ワゴン, 左ラック / 右ラック, L字側, 宮棚, 鏡の裏; the main part is 天板下 (a parts bed's: ベッド, a
// parts vanity's: 洗面台の下).
export function partName(role, side) {
  const sided = (left, right, other) => (side === 'left' ? left : side === 'right' ? right : other);
  switch (role) {
    case 'main': return MAIN_NAME;
    case 'pedestal': return sided('左袖', '右袖', '袖');
    case 'hutch': return '上棚';
    case 'wagon': return 'ワゴン';
    case 'rack': return sided('左ラック', '右ラック', 'ラック');
    case 'wing': return 'L字側';
    case 'miya': return '宮棚';
    case 'mirrorcab': return '鏡の裏';
    default: return '';
  }
}

// True for a desk in parts mode (layout.blocks is a list); a legacy desk grid is not.
export function isPartsDesk(f) {
  return !!f && typeof f === 'object' && styleOf(f) === 'desk' && Array.isArray(f.layout?.blocks) && !ownFrame(f);
}

// Bed styles that can have a 宮棚 (not the ロフトベッド or the 二段ベッド).
const MIYA_STYLES = new Set(['bed', 'slatbed', 'pipebed', 'liftbed', 'lidbed']);
const MIYA_LABEL = '宮棚';                           // a new 宮棚's one cell
const MIYA_REFUSED = 'この家具には宮棚を付けられません';

// True when a piece of this type (or a piece) can have a 宮棚.
export function takesMiya(f) {
  return MIYA_STYLES.has(styleOf(f));
}

// True for a bed with a 宮棚 (a `miya` block in layout.blocks): a parts bed, built from parts like a parts desk.
export function isPartsBed(f) {
  return !!f && typeof f === 'object' && MIYA_STYLES.has(styleOf(f)) && Array.isArray(f.layout?.blocks)
    && !ownFrame(f) && layoutBlocks(f.layout).some((b) => b.role === 'miya');
}

// A piece built from parts (a parts desk, a parts bed or a parts vanity).
export function hasParts(f) {
  return isPartsDesk(f) || isPartsBed(f) || isPartsVanity(f);
}

// The mattress top of a bed (cm): H, or below the 宮棚's top for a parts bed (H is the 宮棚's top then).
export function bedTop(f) {
  return isPartsBed(f) ? bedGeometry(f).mainTop : dimOf(f?.height);
}

// The 宮棚's effective size { d, h } (cm, d along the length, h above the mattress top) for stored sizes on a bed
// W long and H high (H = the 宮棚's top).
function miyaSize(block, W, H) {
  const d = Math.max(0, clamp(block?.d ?? MIYA_DEFAULT.d, MIYA_RANGE.min, Math.min(MIYA_RANGE.max, W * 0.4)));
  const h = Math.max(0, clamp(block?.h ?? MIYA_DEFAULT.h, MIYA_RANGE.min, Math.min(MIYA_RANGE.max, H - 10)));
  return { d, h };
}
const MIYA_DEFAULT = deepFreeze({ d: 24, h: 22 });
const MIYA_RANGE = deepFreeze({ min: 10, max: 40 });

// The parts of a parts bed (design §2.3): the bed itself (main, the preset frame fitted to its box, the mattress
// top at H − h) and the 宮棚 at +x, from the floor to H, whose one cell is the shelf above the mattress top under its
// top board. The 宮棚's frame is exact: its bottom is the headboard below the shelf, most of its height on purpose.
function bedGeometry(f) {
  const W = dimOf(f.width), H = dimOf(f.height), D = dimOf(f.depth);
  const miya = layoutBlocks(f.layout).find((b) => b.role === 'miya');
  const { d, h } = miyaSize(miya, W, H);
  const xm = W / 2 - d, mainH = H - h;
  const mainRows = layoutRows(f.layout);
  const mm = fitFrame(presetFrame(f), W - d, mainH, D, mainRows, true, styleOf(f));
  const main = {
    key: 'main', role: 'main', side: null, name: BED_MAIN_NAME,
    x0: -W / 2, x1: xm, y0: 0, y1: mainH, z0: -D / 2, z1: D / 2, m: mm, rows: mainRows,
  };
  const top = 1.8;
  const miyaM = {
    left: 1.2, right: 1.5, top, bottom: clamp(mainH + 1.5, 0, Math.max(0, H - top - LIMITS.minCell)),
    back: 1.5, divider: 1.5, side: 1.5,
  };
  const shelf = {
    key: miya.key, role: 'miya', side: null, name: partName('miya'),
    x0: xm, x1: W / 2, y0: 0, y1: H, z0: -D / 2, z1: D / 2, m: miyaM, rows: miya.rows,
  };
  return { parts: [main, shelf], mainTop: mainH, d, h };
}

// ------------------------------------------------------- the 洗面化粧台's mirror cabinet (design 2026-11-06 §3.4, M6)
// A piece of style vanity can have a mirror cabinet: one `mirrorcab` block in layout.blocks, a part like a bed's 宮棚.
// With it H includes the cabinet (it stands on the counter's back edge, full width) and the base ends at the counter.

const MIRRORCAB_NAME = 'ミラーキャビネット';                    // the part as 部品 and the confirm name it
const MIRRORCAB_REFUSED = 'この家具にはミラーキャビネットを付けられません';
export const MIRRORCAB_DEFAULT = deepFreeze({ d: 17, h: 93 });
export const MIRRORCAB_RANGE = deepFreeze({ d: [10, 30], h: [30, 120] });
const MIRRORCAB_KEEP = deepFreeze({ d: 20, h: 30 });           // cm of the base it leaves: counter in front, height below

// True for a 洗面化粧台 with its mirror cabinet: a parts vanity, built from parts like a parts bed.
export function isPartsVanity(f) {
  return !!f && typeof f === 'object' && styleOf(f) === 'vanity' && Array.isArray(f.layout?.blocks)
    && !ownFrame(f) && layoutBlocks(f.layout).some((b) => b.role === 'mirrorcab');
}

// The cabinet's effective size { d, h } (cm) for stored sizes on a piece D deep and H high: kept within its range
// and what the base needs to keep (clamp lets the upper bound win, so a small piece gets a smaller cabinet, as a
// small bed gets a small 宮棚; 0 at the least).
function mirrorcabSize(block, D, H) {
  const d = Math.max(0, clamp(block?.d ?? MIRRORCAB_DEFAULT.d, MIRRORCAB_RANGE.d[0], Math.min(MIRRORCAB_RANGE.d[1], D - MIRRORCAB_KEEP.d)));
  const h = Math.max(0, clamp(block?.h ?? MIRRORCAB_DEFAULT.h, MIRRORCAB_RANGE.h[0], Math.min(MIRRORCAB_RANGE.h[1], H - MIRRORCAB_KEEP.h)));
  return { d, h };
}

// The parts of a parts vanity: the base (full width and depth, floor to the counter at H − h, the preset frame fitted
// to it; its frame top is the counter) and the cabinet on the counter's back (full width, d deep from the back,
// H − h … H, PART_FRAMES.mirrorcab fitted by the half rule — no exact-frame exception).
export function vanityGeometry(f) {
  const W = dimOf(f.width), H = dimOf(f.height), D = dimOf(f.depth);
  const blk = layoutBlocks(f.layout).find((b) => b.role === 'mirrorcab');
  const { d, h } = mirrorcabSize(blk, D, H);
  const counter = H - h;
  const mainRows = layoutRows(f.layout);
  const main = {
    key: 'main', role: 'main', side: null, name: VANITY_MAIN_NAME,
    x0: -W / 2, x1: W / 2, y0: 0, y1: counter, z0: -D / 2, z1: D / 2,
    m: fitFrame(presetFrame(f), W, counter, D, mainRows, true, 'vanity'), rows: mainRows,
  };
  const cab = {
    key: blk.key, role: 'mirrorcab', side: null, name: partName('mirrorcab'),
    x0: -W / 2, x1: W / 2, y0: counter, y1: H, z0: -D / 2, z1: -D / 2 + d,
    m: fitFrame(PART_FRAMES.mirrorcab, W, h, d, blk.rows, true, 'vanity'), rows: blk.rows,
  };
  return { parts: [main, cab], counter, d, h };
}

// Sanitised read-only view of a layout's blocks for geometry: the blocks normalizeLayout keeps (known roles, a sided
// role with side left or right, the first block of each slot), in part order. Never mints ids, never throws.
// Keys are handed out like normalizeBlocks hands out ids: in part order the first block with a stored id keeps it;
// a block without a valid unique id gets the placeholder `block-<stored index>` (partLayout / withPartLayout find
// its normalized block by slot).
function layoutBlocks(layout) {
  const picked = [];
  const slots = new Set();
  (Array.isArray(layout?.blocks) ? layout.blocks : []).forEach((b, i) => {
    if (!b || typeof b !== 'object' || Array.isArray(b) || !has(PART_ROLES, b.role)) return;
    const sided = PART_ROLES[b.role].sided;
    if (sided && b.side !== 'left' && b.side !== 'right') return;
    const side = sided ? b.side : null;
    const slot = partSlot(b.role, side);
    if (slots.has(slot)) return;
    slots.add(slot);
    picked.push({ b, i, side, slot, order: PART_ORDER.indexOf(slot) });
  });
  picked.sort((x, y) => x.order - y.order);
  const keys = new Set();
  for (const p of picked) {
    if (!validBlockId(p.b.id) || keys.has(p.b.id)) continue;
    p.key = p.b.id;
    keys.add(p.key);
  }
  for (const p of picked) {
    if (p.key) continue;
    p.key = `block-${p.i}`;
    while (keys.has(p.key)) p.key += '+';                // a stored id may look like a placeholder
    keys.add(p.key);
  }
  return picked.map(({ b, key, side, slot, order }) => ({
    key, role: b.role, side, slot, w: sizeOf(b.w), d: sizeOf(b.d), h: sizeOf(b.h),
    rows: layoutRows({ rows: b.rows }, key), order,
  }));
}

// Boxes and frames of a parts desk's parts and its top board (SPEC §13.3 geometry, cm, furniture-local).
// Sizes outside the ranges the editor produces are clamped so no box is ever turned inside out.
function deskGeometry(f) {
  const W = dimOf(f.width), H = dimOf(f.height), D = dimOf(f.depth);
  const blocks = layoutBlocks(f.layout);
  const pick = (role, side) => blocks.find((b) => b.role === role && (side === undefined || b.side === side)) ?? null;
  const pedL = pick('pedestal', 'left'), pedR = pick('pedestal', 'right');
  const rackL = pick('rack', 'left'), rackR = pick('rack', 'right');
  const hutch = pick('hutch'), wing = pick('wing');
  const wingLeft = wing?.side === 'left', wingRight = wing?.side === 'right';
  const desk = f.layout?.desk;
  const rwL = rackL ? clamp(rackL.w ?? 30, 15, W * 0.4) : 0;
  const rwR = rackR ? clamp(rackR.w ?? 30, 15, W * 0.4) : 0;
  const topY = hutch || rackL || rackR ? clamp(clamp(numOf(desk?.topH) ?? 72, 30, H - 10), Math.min(DESK_TOP, H), H) : H;
  const underY = Math.max(0, topY - DESK_TOP);
  const mainD = wing ? clamp(clamp(numOf(desk?.mainD) ?? 60, 30, D - 20), Math.min(1, D), D) : D;
  const zBack = -D / 2, zMain = zBack + mainD, zFront = D / 2;
  const dx0 = -W / 2 + rwL, dx1 = W / 2 - rwR;
  const span = dx1 - dx0;
  let pwL = pedL ? clamp(pedL.w ?? 40, 20, span * 0.45) : 0;
  let pwR = pedR ? clamp(pedR.w ?? 40, 20, span * 0.45) : 0;
  let ww = wing ? clamp(wing.w ?? 45, 25, W * 0.5) : 0;
  // Without a rack these ranges leave the knee space ≥ 5 % of the top; a rack (or odd data) can claim more than
  // the top is wide, then the pedestals and the wing shrink together and the knee space keeps that 5 %.
  const claimed = pwL + pwR + ww;
  if (claimed > span * 0.95) {
    const k = (span * 0.95) / claimed;
    pwL *= k; pwR *= k; ww *= k;
  }
  const parts = [];
  const add = (block, role, side, x0, x1, y0, y1, z0, z1, base, rows, fitBack = true) => {
    const part = {
      key: block ? block.key : 'main', role, side, name: partName(role, side),
      x0, x1, y0, y1, z0, z1, m: fitFrame(base, x1 - x0, y1 - y0, z1 - z0, rows, fitBack), rows,
    };
    parts.push(part);
    return part;
  };
  const leg = PART_FRAMES.main.side;
  const main = add(null, 'main', null,
    dx0 + pwL + (wingLeft ? ww : 0), dx1 - pwR - (wingRight ? ww : 0), 0, underY, zBack, zMain,
    { ...PART_FRAMES.main, left: pedL || wingLeft || rackL ? 0 : leg, right: pedR || wingRight || rackR ? 0 : leg },
    layoutRows(f.layout));
  // A pedestal on the wing's side (stored data only: the editor never makes it) stands inward of the wing, in the
  // room the main part leaves for both, so neither one's storage reaches into the other.
  const xL = dx0 + (wingLeft ? ww : 0), xR = dx1 - (wingRight ? ww : 0);
  if (pedL) add(pedL, 'pedestal', 'left', xL, xL + pwL, 0, underY, zBack, zMain, PART_FRAMES.pedestal, pedL.rows);
  if (pedR) add(pedR, 'pedestal', 'right', xR - pwR, xR, 0, underY, zBack, zMain, PART_FRAMES.pedestal, pedR.rows);
  if (wing) {
    // Full depth; the back (depth kept free, not a board) leaves the storage facing front at most 50 cm deep.
    add(wing, 'wing', wing.side, wingLeft ? dx0 : dx1 - ww, wingLeft ? dx0 + ww : dx1, 0, underY, zBack, zFront,
      { ...PART_FRAMES.wing, back: Math.max(PART_FRAMES.wing.back, D - 50) }, wing.rows, false);
  }
  const wagons = blocks.filter((b) => b.role === 'wagon');
  if (wagons.length) {
    // In the knee space against its side of the main part: 1 cm inside the leg, 2 cm below the lowest drawer
    // (or the top board), the front 1 cm behind the main part's front. Two wagons (stored data only: the editor
    // keeps one) share the knee space, 1 cm apart.
    const knee = kneeSpace(main, underY, mainD);
    const { in0, in1, z1, room } = knee;
    const widths = wagons.map((b) => Math.max(0, Math.min(b.w ?? 40, room)));
    const sum = widths.reduce((s, w) => s + w, 0);
    const k = wagons.length > 1 && sum > 0 && sum > room - 1 ? Math.max(0, room - 1) / sum : 1;
    wagons.forEach((b, i) => {
      const w = widths[i] * k;
      const h = clamp(Math.min(b.h ?? 60, knee.top - 2), 0, underY);
      const d = Math.max(0, Math.min(b.d ?? 45, knee.depth));
      const x0 = clamp(b.side === 'left' ? in0 + 1 : in1 - 1 - w, main.x0, main.x1);
      add(b, 'wagon', b.side, x0, Math.min(x0 + w, main.x1), 0, h, z1 - d, z1, PART_FRAMES.wagon, b.rows);
    });
  }
  if (rackL) add(rackL, 'rack', 'left', -W / 2, -W / 2 + rwL, 0, H, zBack, zMain, PART_FRAMES.rack, rackL.rows);
  if (rackR) add(rackR, 'rack', 'right', W / 2 - rwR, W / 2, 0, H, zBack, zMain, PART_FRAMES.rack, rackR.rows);
  if (hutch) {
    const hd = clamp(clamp(hutch.d ?? 25, 10, mainD - 10), 0, mainD);
    add(hutch, 'hutch', null, dx0, dx1, topY, H, zBack, zBack + hd, PART_FRAMES.hutch, hutch.rows);
  }
  const rects = [{ x0: dx0, x1: dx1, z0: zBack, z1: zMain }];
  if (wing && zMain < zFront) {
    rects.push({ x0: wingLeft ? dx0 : dx1 - ww, x1: wingLeft ? dx0 + ww : dx1, z0: zMain, z1: zFront });
  }
  return { parts, top: { y0: underY, y1: topY, rects }, topY, underY, mainD, dx0, dx1 };
}

// The knee space under a parts desk's main part, where a wagon rolls (cm): `top` is the lowest drawer's bottom (the
// top board's underside without one), `in0`…`in1` the room between the legs, `z1` 1 cm behind the main part's front;
// `room`, `depth` the widest and deepest a wagon there may be.
function kneeSpace(main, underY, mainD) {
  const cells = [];
  pushPartCells(cells, main);
  const solid = cells.filter((c) => c.kind !== 'void');
  const in0 = main.x0 + main.m.left, in1 = main.x1 - main.m.right;
  const zBack = main.z0, z1 = Math.max(zBack, main.z1 - 1);
  return {
    top: solid.length ? Math.min(...solid.map((c) => c.y0)) : underY,
    in0, in1, z1, room: in1 - in0 - 2, depth: Math.min(mainD - 5, z1 - zBack),
  };
}

// [{ key: 'main' | block id, role, side, name, x0, x1, y0, y1, z0, z1, m: frame, rows }] in part order.
// Anything but a parts desk, bed or vanity is one part `main`: the whole box with frameMetrics(f) (left = right = side).
export function furnitureParts(f) {
  if (!f || typeof f !== 'object') return [];
  if (isPartsDesk(f)) return deskGeometry(f).parts;
  if (isPartsBed(f)) return bedGeometry(f).parts;
  if (isPartsVanity(f)) return vanityGeometry(f).parts;
  const own = !!ownFrame(f);
  const dim = own ? viewDim : dimOf;
  const W = dim(f.width), H = dim(f.height), D = dim(f.depth);
  const fm = frameMetrics(f);
  // A partFurniture() view stands for its part: same key, role and name, so its cells match the real ones.
  const role = own && has(PART_ROLES, f.partRole) ? f.partRole : 'main';
  return [{
    key: own ? f.partKey : 'main', role,
    side: role !== 'main' && (f.partSide === 'left' || f.partSide === 'right') ? f.partSide : null,
    name: own && typeof f.partName === 'string' ? f.partName : '',
    x0: -W / 2, x1: W / 2, y0: 0, y1: H, z0: -D / 2, z1: D / 2,
    m: {
      left: fm.left ?? fm.side, right: fm.right ?? fm.side, top: fm.top, bottom: fm.bottom,
      back: fm.back, divider: fm.divider, side: fm.side,
    },
    rows: layoutRows(f.layout),
  }];
}

// The top board of a parts desk: { y0, y1, rects: [{ x0, x1, z0, z1 }] } (the wing adds a second rect); else null.
export function deskTop(f) {
  return isPartsDesk(f) ? deskGeometry(f).top : null;
}

// The drawn box of a parts desk's (first) wagon: { w, d, h } in cm (round1), or null without one.
export function wagonBox(f) {
  if (!isPartsDesk(f)) return null;
  const part = deskGeometry(f).parts.find((p) => p.role === 'wagon');
  return part ? { w: round1(part.x1 - part.x0), d: round1(part.z1 - part.z0), h: round1(part.y1 - part.y0) } : null;
}

function columnWord(colIdx, colCount) {
  if (colCount <= 1) return '';
  if (colCount === 2) return colIdx === 0 ? '左' : '右';
  if (colCount === 3) return ['左', '中', '右'][colIdx] ?? '';
  return `左から${colIdx + 1}`;
}

// `partName` (a desk part other than the main one) leads the label: 右袖・1段目, 上棚・左; a single cell is just ワゴン.
// The main part's labels never have one, so its name (a view's partName, 天板下, a parts bed's ベッド or a parts
// vanity's 洗面台の下) is no prefix.
export function defaultCellLabel(rowIdx, rowCount, colIdx, colCount, kind, partLabel) {
  const col = columnWord(colIdx, colCount);
  let label = rowCount <= 1 ? col : `${rowIdx + 1}段目${col ? '・' + col : ''}`;
  const part = typeof partLabel === 'string' ? partLabel.trim() : '';
  if (part && part !== MAIN_NAME && part !== BED_MAIN_NAME && part !== VANITY_MAIN_NAME) return label ? `${part}・${label}` : part;
  if (!label && kind) label = CELL_KINDS[kindOf(kind)].label;
  return label;
}

export function cellLabel(f, cellId) {
  return findCell(f, cellId)?.label ?? '';
}

export function furnitureName(f) {
  const name = typeof f?.name === 'string' ? f.name.trim() : '';
  return name || '名前のない家具';
}

// With the furniture lookup, a piece resting on another one is placed on it: "タンスの上 › 小物ケース › 2段目", and one
// standing in a compartment in that compartment: "押し入れ › 下段 › 引き出しケース › 2段目".
export function locationLabel(f, cellId, byId) {
  if (!f) return UNPLACED;
  const cell = findCell(f, cellId);
  const label = furnitureName(f) + SEP + (cell && cell.kind !== 'void' ? cell.label : UNPLACED);
  const support = byId ? supportOf(f, byId) : null;
  if (!support) return label;
  if (f.restsIn) return furnitureName(support) + SEP + findCell(support, f.restsIn).label + SEP + label;
  return `${furnitureName(support)}の上${SEP}${label}`;
}

export function formatCm(v) {
  const n = Math.round((Number.isFinite(+v) ? +v : 0) * 10) / 10;
  return String(n);
}

export function formatDims(f) {
  return `W${formatCm(f?.width)} × D${formatCm(f?.depth)} × H${formatCm(f?.height)} cm`;
}

// ------------------------------------------------------------------------------------ room geometry

export function localToRoom(f, lx, lz) {
  const { c, s } = rotCS(f?.rotation);
  return { x: (+f?.x || 0) + lx * c + lz * s, z: (+f?.z || 0) - lx * s + lz * c };
}

export function footprint(f) {
  const { c, s } = rotCS(f?.rotation);
  const hw = dimOf(f?.width) / 2, hd = dimOf(f?.depth) / 2;
  const hx = Math.abs(c) * hw + Math.abs(s) * hd;
  const hz = Math.abs(s) * hw + Math.abs(c) * hd;
  const x = Number.isFinite(+f?.x) ? +f.x : 0, z = Number.isFinite(+f?.z) ? +f.z : 0;
  return { x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz };
}

function clampAxis(v, lo, hi) {
  if (lo > hi) return (lo + hi) / 2; // bigger than the room: centre it
  return clamp(Number.isFinite(+v) ? +v : 0, lo, hi);
}

export function clampToRoom(f, room, x, z) {
  if (isShaped(room)) return clampToShape(f, room, x, z);
  const fp = footprint({ ...f, x: 0, z: 0 });
  const W = dimOf(room?.width) / 2, D = dimOf(room?.depth) / 2;
  return { x: clampAxis(x, -W + fp.x1, W - fp.x1), z: clampAxis(z, -D + fp.z1, D - fp.z1) };
}

const EPS = 1e-6;

// Whether two footprints overlap (touching is no overlap): their bounding boxes when both turns are multiples of 90°,
// else the turned rectangles themselves (separating axes, turnedOverlap; design 2026-11-05 §7.7).
export function overlaps(a, b) {
  if (!a || !b) return false;
  if (normalizeDeg(a.rotation) % 90 !== 0 || normalizeDeg(b.rotation) % 90 !== 0) return turnedOverlap(a, b);
  const A = footprint(a), B = footprint(b);
  return A.x0 < B.x1 - EPS && B.x0 < A.x1 - EPS && A.z0 < B.z1 - EPS && B.z0 < A.z1 - EPS;
}

// Grid search (5 cm) for the free spot closest to `origin`: by default the room centre, for a wall piece the middle of
// the back wall (its back against it). Pieces resting on another piece of the list are no obstacles on the floor, and
// neither are pieces above or below f (heightsOverlap: a wall shelf over a desk). A piece hanging above the floor (f
// with y > 0) also keeps clear of the boxes on tops and in compartments at its height. A wall piece keeps to the line
// its back is on while that has room (a second shelf goes beside the first, not in the air in front of it). In a room
// with an outline (design 2026-11-05 §7.7): an axis-aligned rectangle runs this in its bounds' frame
// (freeSpotInBounds), any other outline searches inside it with the same pieces to keep clear of (freeSpotInShape).
export function findFreeSpot(furnitureList, room, f, origin = null) {
  if (isShaped(room) && isRectRoom(room)) return freeSpotInBounds(furnitureList, room, f, origin);
  const list = (furnitureList || []).filter(Boolean);
  const byId = new Map(list.map((o) => [o.id, o]));
  const hangs = floorY(f) > 0;
  const others = list.filter((o) =>
    o !== f && (f.id == null || o.id !== f.id) && (!f.roomId || !o.roomId || o.roomId === f.roomId)
    && (supportOf(o, byId) ? hangs && spansMeet(floorY(f), f.height, effectiveY(o, byId), o.height) : heightsOverlap(f, o)));
  if (isShaped(room)) return freeSpotInShape(others, room, f, origin);
  const W = dimOf(room?.width) / 2, D = dimOf(room?.depth) / 2;
  const wall = isWallPiece(f);
  if (origin == null && wall) origin = { x: 0, z: -D + footprint({ ...f, x: 0, z: 0 }).z1 };
  const ox = Number.isFinite(+origin?.x) ? +origin.x : 0, oz = Number.isFinite(+origin?.z) ? +origin.z : 0;
  const turn = normalizeDeg(f.rotation);
  const line = !wall ? null : turn === 0 || turn === 180 ? 'z' : turn === 90 || turn === 270 ? 'x' : null;
  const start = line && clampToRoom(f, room, ox, oz);
  const STEP = 5;
  const seen = new Set();
  const candidates = [];
  for (let i = Math.floor((-W - ox) / STEP); i <= Math.ceil((W - ox) / STEP); i++) {
    for (let j = Math.floor((-D - oz) / STEP); j <= Math.ceil((D - oz) / STEP); j++) {
      const p = clampToRoom(f, room, ox + i * STEP, oz + j * STEP);
      const key = `${p.x},${p.z}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const off = line && Math.abs(p[line] - start[line]) > EPS ? 1 : 0;
      candidates.push({ ...p, d: (p.x - ox) ** 2 + (p.z - oz) ** 2, off });
    }
  }
  candidates.sort((a, b) => a.off - b.off || a.d - b.d);
  for (const p of candidates) {
    const probe = { ...f, x: p.x, z: p.z };
    if (!others.some((o) => overlaps(probe, o))) return { x: p.x, z: p.z };
  }
  return clampToRoom(f, room, ox, oz);
}

// True when the piece's footprint (its turn included) is no bigger than the room; in a room with an outline, when it
// fits somewhere inside it as it is turned (fitsShape).
export function fitsRoom(f, room) {
  if (isShaped(room)) return fitsShape(f, room);
  const fp = footprint({ ...f, x: 0, z: 0 });
  return fp.x1 * 2 <= dimOf(room?.width) + EPS && fp.z1 * 2 <= dimOf(room?.depth) + EPS;
}

// The smallest room width / depth that still holds every piece as it stands, and the pieces that set them.
export function minRoomSize(furnitureList) {
  const out = { width: 0, depth: 0, wide: null, deep: null };
  const up = (v) => Math.ceil(v * 10 - 1e-6) / 10;
  for (const f of furnitureList || []) {
    if (!f) continue;
    const fp = footprint({ ...f, x: 0, z: 0 });
    const w = up(fp.x1 * 2), d = up(fp.z1 * 2);
    if (w > out.width) { out.width = w; out.wide = f; }
    if (d > out.depth) { out.depth = d; out.deep = f; }
  }
  return out;
}

// Where a piece ends up after turning: a side that was against a wall stays against it (so four quarter turns
// bring it back), otherwise it turns about its centre; either way it is kept inside the room. In a room with an
// outline see turnInShape.
export function rotateInRoom(f, room, rotation) {
  if (isShaped(room)) return turnInShape(f, room, rotation);
  const turned = { ...f, rotation };
  if (!room) return { x: f?.x, z: f?.z };
  const before = footprint(f);
  const half = footprint({ ...turned, x: 0, z: 0 });
  const W = dimOf(room.width) / 2, D = dimOf(room.depth) / 2;
  const TOUCH = 0.5;
  const axis = (v, lo, hi, limit, h) => {
    const atMin = lo <= -limit + TOUCH, atMax = hi >= limit - TOUCH;
    if (atMin && !atMax) return -limit + h;
    if (atMax && !atMin) return limit - h;
    return v;
  };
  const x = axis(Number.isFinite(+f.x) ? +f.x : 0, before.x0, before.x1, W, half.x1);
  const z = axis(Number.isFinite(+f.z) ? +f.z : 0, before.z0, before.z1, D, half.z1);
  return clampToRoom(turned, room, x, z);
}

// ------------------------------------------------------------- rooms with an outline (design 2026-11-05 §7.6–§7.7)
// A room's outline (js/roomshape.js) takes the place of ±width/2, ±depth/2: a piece is inside when its footprint,
// turned, lies inside the outline (touching a wall is allowed, within 1e-6). clampToRoom, findFreeSpot, fitsRoom and
// rotateInRoom take these paths only in a room that has an outline; a room without one runs the code above as before.

const SPOT_STEP = 5; // cm between the spots tried, as findFreeSpot's grid

// The corners of f's footprint in the room (at x, z, turned by rotation): back left, back right, front right, front left.
export function footprintCorners(f, x = f?.x, z = f?.z, rotation = f?.rotation) {
  const g = { ...f, x, z, rotation };
  const hw = dimOf(f?.width) / 2, hd = dimOf(f?.depth) / 2;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([lx, lz]) => localToRoom(g, lx, lz));
}

// True when f's footprint at (x, z), turned by rotation, lies inside the room: inside the outline of a room that has
// one, else inside ±width/2, ±depth/2 (EPS), where clampToRoom keeps it.
export function fitsAt(f, room, x = f?.x, z = f?.z, rotation = f?.rotation) {
  if (isShaped(room)) {
    const cx = Number.isFinite(+x) ? +x : 0, cz = Number.isFinite(+z) ? +z : 0;
    return rectInOutline(room.outline, cx, cz, dimOf(f?.width) / 2, dimOf(f?.depth) / 2, rotation);
  }
  const fp = footprint({ ...f, x, z, rotation });
  const W = dimOf(room?.width) / 2, D = dimOf(room?.depth) / 2;
  return fp.x0 >= -W - EPS && fp.x1 <= W + EPS && fp.z0 >= -D - EPS && fp.z1 <= D + EPS;
}

// Separating axes for two footprints: apart when, along one of the four edge directions, one of them ends where the
// other begins, or before it (EPS).
function turnedOverlap(a, b) {
  const A = cornerCoords(a), B = cornerCoords(b);
  for (let piece = 0; piece < 2; piece++) {
    const { c, s } = rotCS((piece ? b : a).rotation);
    for (let axis = 0; axis < 2; axis++) {
      const ax = axis ? s : c, az = axis ? c : -s;
      const a0 = A[0] * ax + A[1] * az, a1 = A[2] * ax + A[3] * az, a2 = A[4] * ax + A[5] * az, a3 = A[6] * ax + A[7] * az;
      const b0 = B[0] * ax + B[1] * az, b1 = B[2] * ax + B[3] * az, b2 = B[4] * ax + B[5] * az, b3 = B[6] * ax + B[7] * az;
      if (Math.max(a0, a1, a2, a3) <= Math.min(b0, b1, b2, b3) + EPS || Math.max(b0, b1, b2, b3) <= Math.min(a0, a1, a2, a3) + EPS) {
        return false;
      }
    }
  }
  return true;
}

// footprintCorners(f) as [x, z, x, z, …], worked out the same way without copying f (overlaps asks it of every pair).
function cornerCoords(f) {
  const { c, s } = rotCS(f?.rotation);
  const x = +f?.x || 0, z = +f?.z || 0, hw = dimOf(f?.width) / 2, hd = dimOf(f?.depth) / 2;
  return [x + -hw * c + -hd * s, z - -hw * s + -hd * c, x + hw * c + -hd * s, z - hw * s + -hd * c,
    x + hw * c + hd * s, z - hw * s + hd * c, x + -hw * c + hd * s, z - -hw * s + hd * c];
}

// (x, z) moved along the wall's inward normal until no corner of f's footprint is behind the wall's line.
function pushOut(f, w, x, z) {
  let d = 0;
  for (const p of footprintCorners(f, x, z)) d = Math.min(d, (p.x - w.a.x) * w.nx + (p.z - w.a.z) * w.nz);
  return { x: x - d * w.nx, z: z - d * w.nz };
}

// The centres where f, as it is turned, can lie inside the bounds b (1e-3 to spare): rectInOutline refuses a footprint
// (each half more than 1e-3) that reaches past the outline's bounds, so the grids below skip the other centres unasked.
function centreRange(f, b) {
  if (!(dimOf(f?.width) / 2 > 1e-3 && dimOf(f?.depth) / 2 > 1e-3)) return { x0: -Infinity, x1: Infinity, z0: -Infinity, z1: Infinity };
  const fp = footprint({ ...f, x: 0, z: 0 });
  return { x0: b.x0 + fp.x1 - 1e-3, x1: b.x1 - fp.x1 + 1e-3, z0: b.z0 + fp.z1 - 1e-3, z1: b.z1 - fp.z1 + 1e-3 };
}

// The 5 cm ring of distance of a spot d2 (cm²) away, for firstInOrder (kept below 2^29).
const ringOf = (d2) => Math.min(Math.floor(Math.sqrt(d2) / SPOT_STEP), 2 ** 29);

// The first spot (0 … ring.length − 1) in the order `order` (a sort's comparator, no two spots equal) that `ok` takes,
// else -1: what sorting them all and finding the first would give. ring[k], a whole number that never decreases along
// the order (the spot's ring, ringOf), lets the rings go in turn: the answer is the earliest spot that `ok` takes in the
// first ring that has one, so nothing is sorted.
function firstInOrder(ring, order, ok) {
  const n = ring.length;
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < n; k++) {
    lo = Math.min(lo, ring[k]);
    hi = Math.max(hi, ring[k]);
  }
  if (!n) return -1;
  if (!(hi - lo <= 2 * n + 1000)) return Array.from(ring, (_, k) => k).sort(order).find(ok) ?? -1;
  const start = new Int32Array(hi - lo + 2);
  for (let k = 0; k < n; k++) start[ring[k] - lo + 1]++;
  for (let r = 1; r < start.length; r++) start[r] += start[r - 1];
  const next = start.slice(), byRing = new Int32Array(n);
  for (let k = 0; k < n; k++) byRing[next[ring[k] - lo]++] = k;
  for (let r = 0; r + 1 < start.length; r++) {
    let first = -1;
    for (let g = start[r]; g < start[r + 1]; g++) {
      const k = byRing[g];
      if ((first < 0 || order(k, first) < 0) && ok(k)) first = k;
    }
    if (first >= 0) return first;
  }
  return -1;
}

// A test of whether f at (x, z) overlaps none of `others` (overlaps, given a probe with the five fields it reads). A
// piece whose bounding box is more than 1e-5 from f's is passed by without asking: rectangles that far apart meet along
// no axis, whatever their turns.
function keepsClear(f, others) {
  const h = footprint({ ...f, x: 0, z: 0 });
  const boxes = others.map((o) => (Number.isFinite(+o.x) && Number.isFinite(+o.z) ? footprint(o) : null));
  return (x, z) => {
    let probe = null;
    for (let k = 0; k < others.length; k++) {
      const B = boxes[k];
      if (B && (x + h.x1 < B.x0 - 1e-5 || B.x1 < x + h.x0 - 1e-5 || z + h.z1 < B.z0 - 1e-5 || B.z1 < z + h.z0 - 1e-5)) continue;
      probe ??= { x, z, rotation: f.rotation, width: f.width, depth: f.depth };
      if (overlaps(probe, others[k])) return false;
    }
    return true;
  };
}

// fitsRoom's spots, in its order, each handed to `stop` until it returns true (then true, else false): for each corner,
// f pushed from the corner's two walls in turn three times each, starting at the corner; then the points of the 5 cm grid
// over the bounds, from their back left corner, where f can lie inside the bounds (centreRange).
function shapeSpots(f, room, stop) {
  const outline = room.outline, walls = wallsOf(outline), n = walls.length;
  for (let k = 0; k < n; k++) {
    let p = { x: outline[k].x, z: outline[k].z };
    for (let t = 0; t < 3; t++) {
      p = pushOut(f, walls[(k + n - 1) % n], p.x, p.z);
      p = pushOut(f, walls[k], p.x, p.z);
    }
    if (stop(p.x, p.z)) return true;
  }
  const b = outlineBounds(outline), r = centreRange(f, b);
  for (let i = 0; b.x0 + SPOT_STEP * i <= b.x1 + EPS; i++) {
    const x = b.x0 + SPOT_STEP * i;
    if (x < r.x0 || x > r.x1) continue;
    for (let j = 0; b.z0 + SPOT_STEP * j <= b.z1 + EPS; j++) {
      const z = b.z0 + SPOT_STEP * j;
      if (z >= r.z0 && z <= r.z1 && stop(x, z)) return true;
    }
  }
  return false;
}

// clampToRoom in a room with an outline: (x, z) as it is when f fits there. Else, of (x, z) pushed out of each wall
// and (x, z) pushed out of each wall and the next one by turns (three times each), the nearest that fits (ties: the
// earlier). Else the 5 cm grid round (x, z) over the bounds (±5), nearest first (ties: smaller x, then smaller z): the
// first spot that fits, brought nearer on a 1 cm grid round it. Else, as that grid can miss a narrow place, the
// nearest of fitsRoom's spots that fits (shapeSpots; ties: smaller x, then smaller z). When f fits nowhere, each axis
// is kept inside the bounds (an axis too long is centred), as for a piece bigger than a room without an outline.
// A spot it moves f to is to 1e-6, and f fits there as it is returned (roundIn).
function clampToShape(f, room, x, z) {
  x = Number.isFinite(+x) ? +x : 0;
  z = Number.isFinite(+z) ? +z : 0;
  if (fitsAt(f, room, x, z)) return { x, z };
  const walls = wallsOf(room.outline), n = walls.length;
  const candidates = walls.map((w) => pushOut(f, w, x, z));
  for (let k = 0; k < n; k++) {
    let p = { x, z };
    for (let t = 0; t < 3; t++) {
      p = pushOut(f, walls[k], p.x, p.z);
      p = pushOut(f, walls[(k + 1) % n], p.x, p.z);
    }
    candidates.push(p);
  }
  let best = null, bestD = Infinity;
  for (const p of candidates) {
    const d = Math.hypot(p.x - x, p.z - z);
    const q = d < bestD - 1e-9 && fitsAt(f, room, p.x, p.z) && roundIn(f, room, p.x, p.z);
    if (q) { best = q; bestD = d; }
  }
  if (best) return best;
  // The grid in offsets (dx, dz) from (x, z), so that the distances and their ties are exact; only the centres where f
  // can lie inside the bounds (centreRange), tried in order without sorting them all (firstInOrder).
  const b = outlineBounds(room.outline), range = centreRange(f, b);
  const order = (p, q) => p.dx ** 2 + p.dz ** 2 - (q.dx ** 2 + q.dz ** 2) || p.dx - q.dx || p.dz - q.dz;
  const fits = (p) => fitsAt(f, room, round6(x + p.dx), round6(z + p.dz));
  const dxs = [], dzs = [];
  for (let i = Math.ceil((b.x0 - SPOT_STEP - x) / SPOT_STEP - 1e-9); i <= Math.floor((b.x1 + SPOT_STEP - x) / SPOT_STEP + 1e-9); i++) {
    if (x + SPOT_STEP * i >= range.x0 && x + SPOT_STEP * i <= range.x1) dxs.push(SPOT_STEP * i);
  }
  for (let j = Math.ceil((b.z0 - SPOT_STEP - z) / SPOT_STEP - 1e-9); j <= Math.floor((b.z1 + SPOT_STEP - z) / SPOT_STEP + 1e-9); j++) {
    if (z + SPOT_STEP * j >= range.z0 && z + SPOT_STEP * j <= range.z1) dzs.push(SPOT_STEP * j);
  }
  const nz = dzs.length, dx = (k) => dxs[(k / nz) | 0], dz = (k) => dzs[k % nz], d2 = (k) => dx(k) ** 2 + dz(k) ** 2;
  const ring = new Int32Array(dxs.length * nz);
  for (let k = 0; k < ring.length; k++) ring[k] = ringOf(d2(k));
  const hit = firstInOrder(ring, (p, q) => d2(p) - d2(q) || dx(p) - dx(q) || dz(p) - dz(q),
    (k) => fits({ dx: dx(k), dz: dz(k) }));
  if (hit >= 0) {
    const first = { dx: dx(hit), dz: dz(hit) };
    let nearest = first;
    for (let i = -SPOT_STEP; i <= SPOT_STEP; i++) {
      for (let j = -SPOT_STEP; j <= SPOT_STEP; j++) {
        const p = { dx: first.dx + i, dz: first.dz + j };
        if (order(p, nearest) < 0 && fits(p)) nearest = p;
      }
    }
    return { x: round6(x + nearest.dx), z: round6(z + nearest.dz) };
  }
  let near = null;
  shapeSpots(f, room, (sx, sz) => {
    const d = (sx - x) ** 2 + (sz - z) ** 2;
    if ((!near || d < near.d || (d === near.d && (sx < near.sx || (sx === near.sx && sz < near.sz)))) && fitsAt(f, room, sx, sz)) {
      const q = roundIn(f, room, sx, sz);
      if (q) near = { ...q, sx, sz, d };
    }
    return false;
  });
  if (near) return { x: near.x, z: near.z };
  const fp = footprint({ ...f, x: 0, z: 0 });
  return { x: clampAxis(x, b.x0 + fp.x1, b.x1 - fp.x1), z: clampAxis(z, b.z0 + fp.z1, b.z1 - fp.z1) };
}

// (x, z), where f fits, to 1e-6 with f still fitting: pushed into a corner that is not square, a piece can be left up to
// fitsAt's 1e-6 past one wall, and rounding can take it a little further; then the nearest of the points 1e-6 round it
// where f fits. null when none does.
function roundIn(f, room, x, z) {
  const rx = round6(x), rz = round6(z);
  if (fitsAt(f, room, rx, rz)) return { x: rx, z: rz };
  let best = null;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const q = { x: round6(rx + i * 1e-6), z: round6(rz + j * 1e-6) }, d = (q.x - x) ** 2 + (q.z - z) ** 2;
      if ((!best || d < best.d) && fitsAt(f, room, q.x, q.z)) best = { ...q, d };
    }
  }
  return best && { x: best.x, z: best.z };
}

// findFreeSpot in a room whose outline is still an axis-aligned rectangle: findFreeSpot's own code in the bounds'
// frame (the pieces, the origin and the result measured from the bounds' centre, the size the bounds' size), so its
// spots flush with the walls and a new wall piece's start at the middle of the back wall stay as they are.
function freeSpotInBounds(furnitureList, room, f, origin) {
  const b = outlineBounds(room.outline), cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  const from = (v, c) => (Number.isFinite(+v) ? +v : 0) - c;
  const list = (furnitureList || []).map((o) => (o && o !== f ? { ...o, x: from(o.x, cx), z: from(o.z, cz) } : o));
  const at = origin == null ? null : { x: +origin.x - cx, z: +origin.z - cz };
  const p = findFreeSpot(list, { width: b.x1 - b.x0, depth: b.z1 - b.z0 }, f, at);
  return { x: round6(p.x + cx), z: round6(p.z + cz) };
}

// findFreeSpot in any other outline, keeping clear of `others` (findFreeSpot's choice, its height rules included).
// The origin is the one given; with none, a wall piece starts from the wall that faces the front (frontWall), its
// back on that wall's middle, and anything else, or a wall piece when no wall faces the front, from the bounds'
// centre. A wall piece keeps to a line through its start (the origin kept in the room) while that has room: z kept at
// 0/180, x at 90/270, and at any other turn its own left-right line (a copy on a slanted wall stays on it); one that
// found no wall facing the front keeps to no line. Then the 5 cm grid over the bounds where f fits (on the line first,
// through its start), nearest the origin first (ties: smaller x, then smaller z); else clampToRoom of the origin.
function freeSpotInShape(others, room, f, origin) {
  const b = outlineBounds(room.outline);
  let keepsLine = isWallPiece(f);
  if (origin == null) {
    const back = keepsLine ? frontWall(room.outline) : null;
    if (back) origin = { x: (back.a.x + back.b.x) / 2, z: (back.a.z + back.b.z) / 2 + footprint({ ...f, x: 0, z: 0 }).z1 };
    else keepsLine = false;
  }
  const ox = Number.isFinite(+origin?.x) ? +origin.x : (b.x0 + b.x1) / 2;
  const oz = Number.isFinite(+origin?.z) ? +origin.z : (b.z0 + b.z1) / 2;
  const turn = normalizeDeg(f.rotation);
  const line = !keepsLine ? null : turn === 0 || turn === 180 ? 'z' : turn === 90 || turn === 270 ? 'x' : null;
  const start = keepsLine ? clampToRoom(f, room, ox, oz) : null;
  const clear = keepsClear(f, others);
  if (keepsLine && !line) {
    const r = (turn * Math.PI) / 180, ux = Math.cos(r), uz = -Math.sin(r);
    const reach = Math.ceil(Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / SPOT_STEP) + 1;
    const along = [];
    for (let k = -reach; k <= reach; k++) {
      const p = { x: round6(start.x + SPOT_STEP * k * ux), z: round6(start.z + SPOT_STEP * k * uz), k: Math.abs(k) };
      if (fitsAt(f, room, p.x, p.z)) along.push(p);
    }
    const spot = along.sort((p, q) => p.k - q.k || p.x - q.x || p.z - q.z).find((p) => clear(p.x, p.z));
    if (spot) return { x: spot.x, z: spot.z };
  }
  // The grid where f can lie inside the bounds (centreRange): spot a·nz + c at (xs[a], zs[c]), tried in order without
  // sorting them all (firstInOrder; the spots off the line in rings after all of those on it).
  const gx = line ? start.x : ox, gz = line ? start.z : oz, range = centreRange(f, b);
  const xs = [], zs = [];
  for (let i = Math.ceil((b.x0 - gx) / SPOT_STEP - 1e-9); i <= Math.floor((b.x1 - gx) / SPOT_STEP + 1e-9); i++) {
    const x = round6(gx + SPOT_STEP * i);
    if (x >= range.x0 && x <= range.x1) xs.push(x);
  }
  for (let j = Math.ceil((b.z0 - gz) / SPOT_STEP - 1e-9); j <= Math.floor((b.z1 - gz) / SPOT_STEP + 1e-9); j++) {
    const z = round6(gz + SPOT_STEP * j);
    if (z >= range.z0 && z <= range.z1) zs.push(z);
  }
  const nz = zs.length, ring = new Int32Array(xs.length * nz);
  const sx = (k) => xs[(k / nz) | 0], sz = (k) => zs[k % nz], d = (k) => (sx(k) - ox) ** 2 + (sz(k) - oz) ** 2;
  const off = (k) => (line && Math.abs((line === 'x' ? sx(k) : sz(k)) - start[line]) > EPS ? 1 : 0);
  let last = 0;
  for (let k = 0; k < ring.length; k++) last = Math.max(last, (ring[k] = ringOf(d(k))));
  if (line) for (let k = 0; k < ring.length; k++) ring[k] += off(k) * (last + 1);
  const hit = firstInOrder(ring, (p, q) => off(p) - off(q) || d(p) - d(q) || sx(p) - sx(q) || sz(p) - sz(q),
    (k) => clear(sx(k), sz(k)) && fitsAt(f, room, sx(k), sz(k)));
  return hit >= 0 ? { x: sx(hit), z: sz(hit) } : clampToRoom(f, room, ox, oz);
}

// The wall whose inward normal is (0, 1) within 1e-9, facing the front: the farthest back (smallest z), then the
// longest, then the earlier in the outline; null when there is none.
function frontWall(outline) {
  let best = null;
  for (const w of wallsOf(outline)) {
    if (Math.abs(w.nx) >= 1e-9 || Math.abs(w.nz - 1) >= 1e-9) continue;
    if (!best || w.a.z < best.a.z - 1e-9 || (Math.abs(w.a.z - best.a.z) <= 1e-9 && w.length > best.length + 1e-9)) best = w;
  }
  return best;
}

// fitsRoom in a room with an outline: f, as it is turned, fits somewhere: pushed from a corner's two walls in turn three
// times each, starting at the corner, or at a point of the 5 cm grid over the bounds (shapeSpots).
function fitsShape(f, room) {
  return shapeSpots(f, room, (x, z) => fitsAt(f, room, x, z));
}

// rotateInRoom in a room with an outline: an axis-aligned rectangle keeps the rule above in its bounds' frame (a side
// against a wall stays against it), any other outline turns the piece about its centre; then clampToRoom.
function turnInShape(f, room, rotation) {
  const turned = { ...f, rotation };
  const x = Number.isFinite(+f?.x) ? +f.x : 0, z = Number.isFinite(+f?.z) ? +f.z : 0;
  if (!isRectRoom(room)) return clampToRoom(turned, room, x, z);
  const b = outlineBounds(room.outline), cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  const p = rotateInRoom({ ...f, x: x - cx, z: z - cz }, { width: b.x1 - b.x0, depth: b.z1 - b.z0 }, rotation);
  return clampToRoom(turned, room, p.x + cx, p.z + cz);
}

// 壁に沿わせる: the wall nearest the piece's centre (as segments; a tie keeps the earlier wall), the piece turned to face
// away from it with its back on the wall's line, along it where its centre is (kept a half width from the wall's ends,
// the wall's middle when the wall is narrower than the piece), then kept in the room. Any room (one without an outline
// through its rectangle) and any piece; it gives x, z and rotation only, so a piece's y stays as it is.
export function alignToWall(f, room) {
  const x = Number.isFinite(+f?.x) ? +f.x : 0, z = Number.isFinite(+f?.z) ? +f.z : 0;
  let best = null;
  for (const w of wallsOf(roomOutline(room))) {
    const t = (x - w.a.x) * w.ux + (z - w.a.z) * w.uz;
    const tc = clamp(t, 0, w.length);
    const d = Math.hypot(x - w.a.x - tc * w.ux, z - w.a.z - tc * w.uz);
    if (!best || d < best.d - 1e-9) best = { w, t, d };
  }
  const { w, t } = best;
  const rotation = normalizeDeg((Math.atan2(w.nx, w.nz) * 180) / Math.PI);
  const hw = dimOf(f?.width) / 2, hd = dimOf(f?.depth) / 2;
  const along = w.length < 2 * hw ? w.length / 2 : clamp(t, hw, w.length - hw);
  const p = clampToRoom({ ...f, rotation }, room,
    round6(w.a.x + along * w.ux + hd * w.nx), round6(w.a.z + along * w.uz + hd * w.nz));
  return { x: p.x, z: p.z, rotation };
}

// The distances shown as 左・奥・右・手前: from the footprint (its turn included) to the room's bounds; in a room without
// an outline the distances from its walls, as before.
export function roomGaps(f, room) {
  const b = roomBounds(room), fp = footprint(f);
  return { left: fp.x0 - b.x0, back: fp.z0 - b.z0, right: b.x1 - fp.x1, front: b.z1 - fp.z1 };
}

// The room with a new outline (its width and depth from the outline's bounds); the pieces of the room resting on
// nothing (on the floor, wall pieces, lifted by y) that would no longer fit it, in list order, each with the spot
// clampToRoom gives it (x and z only: its y stays as it is); and the first piece of the room resting on nothing that
// fits the room now but would fit nowhere in the new outline as it is turned (stuck), else null. What rests on or in a
// moved piece follows it (the controller's carryWrites).
export function reshapeRoom(room, outline, list) {
  const b = outlineBounds(outline);
  const next = { ...room, outline, width: round6(b.x1 - b.x0), depth: round6(b.z1 - b.z0) };
  const pieces = (list || []).filter(Boolean);
  const byId = new Map(pieces.map((o) => [o.id, o]));
  const resting = pieces.filter((f) => f.roomId === room?.id && !supportOf(f, byId));
  const moves = [];
  for (const f of resting) if (!fitsAt(f, next)) moves.push({ f, ...clampToRoom(f, next, f.x, f.z) });
  const stuck = resting.find((f) => fitsRoom(f, room) && !fitsRoom(f, next)) ?? null;
  if (Array.isArray(room?.slopes)) next.slopes = slopesAfterReshape(room, outline);
  if (Array.isArray(room?.drops)) next.drops = dropsAfterReshape(room, outline);
  if (Array.isArray(room?.cornerHeights)) next.cornerHeights = cornerHeightsAfterReshape(room, outline);
  return { room: next, moves, stuck };
}

// -------------------------------------------------------------- sloped ceilings (design 2026-11-11 §2–§3)
// rooms.slopes: [{ wall, low, run }]: over wall `wall` (a wall id of roomOutline) the ceiling is `low` cm high at the
// wall and rises to the room's height (its flat part) `run` cm into the room. The ceiling anywhere is the least of the
// flat height and every slope's plane there.

export const SLOPE_LIMITS = deepFreeze({ lowMin: 30, runMin: 10, runMax: 2000 });

// True when the whole outline lies on the inner side of wall `wallId`'s line (1e-6): only such a wall can slope (the
// line of a wall of an L's notch runs through the room).
export function slopeWallOk(outline, wallId) {
  const w = Array.isArray(outline) ? wallsOf(outline).find((v) => v.id === wallId) : null;
  if (!w) return false;
  return outline.every((p) => (p.x - w.a.x) * w.nx + (p.z - w.a.z) * w.nz >= -1e-6);
}

// Stored slopes repaired: entries with a wall of the outline (the first one for each wall), finite low and run within
// SLOPE_LIMITS, in the outline's order; null when none is left. (A low at or above the height is kept: the slope does
// nothing until the room is made higher, and validateRoom refuses saving it so.)
export function normalizeSlopes(raw, outline) {
  if (!Array.isArray(raw) || !Array.isArray(outline)) return null;
  const L = SLOPE_LIMITS;
  const byWall = new Map();
  for (const s of raw) {
    if (!s || typeof s !== 'object' || typeof s.wall !== 'string' || byWall.has(s.wall)) continue;
    const low = +s.low, run = +s.run;
    if (!Number.isFinite(low) || !Number.isFinite(run) || low < L.lowMin || run < L.runMin || run > L.runMax) continue;
    byWall.set(s.wall, { wall: s.wall, low: round6(low), run: round6(run) });
  }
  const out = outline.map((c) => byWall.get(c.id)).filter(Boolean);
  return out.length ? out : null;
}

// Why this slope cannot be saved in this room (Japanese), or null.
export function slopeProblem(room, slope) {
  const outline = roomOutline(room);
  const H = dimOf(room?.height);
  if (!slope || !outline.some((c) => c.id === slope.wall)) return '壁が見つかりませんでした。';
  if (!slopeWallOk(outline, slope.wall)) return 'この壁の線が部屋の中を通るため、天井を斜めにできません。';
  const low = +slope.low, run = +slope.run;
  const hi = Math.max(SLOPE_LIMITS.lowMin, Math.floor(H - 1));
  if (!Number.isFinite(low) || !Number.isFinite(run)) return '数字で入力してください';
  if (low < SLOPE_LIMITS.lowMin || low > hi) return `壁ぎわの高さは${SLOPE_LIMITS.lowMin}〜${hi}cmで入力してください`;
  if (run < SLOPE_LIMITS.runMin || run > SLOPE_LIMITS.runMax) {
    return `斜めの幅は${SLOPE_LIMITS.runMin}〜${SLOPE_LIMITS.runMax}cmで入力してください`;
  }
  return null;
}

// The least height (cm) a room with these slopes may have: each low must be at most floor(height − 1), so the height
// at least ceil(low) + 1. 0 with no slopes.
export function slopeHeightMin(slopes) {
  const lows = (Array.isArray(slopes) ? slopes : []).map((v) => +v?.low).filter(Number.isFinite);
  return lows.length ? Math.ceil(Math.max(...lows)) + 1 : 0;
}

const slopeCache = new WeakMap();
// The slopes that shape the ceiling of `room` now (their wall there and able to slope, low below the height), each
// with its wall's line: a (a point on it), nx/nz (its inward normal) and k (the rise per cm in).
export function roomSlopes(room) {
  if (!room || typeof room !== 'object' || !Array.isArray(room.slopes) || !room.slopes.length) return [];
  const hit = slopeCache.get(room);
  if (hit && hit.slopes === room.slopes && hit.height === room.height && hit.outline === room.outline
    && hit.width === room.width && hit.depth === room.depth) return hit.list;
  const outline = roomOutline(room);
  const H = dimOf(room.height);
  const walls = new Map(wallsOf(outline).map((w) => [w.id, w]));
  const list = [];
  for (const s of normalizeSlopes(room.slopes, outline) || []) {
    const w = walls.get(s.wall);
    if (!w || s.low >= H || !slopeWallOk(outline, s.wall)) continue;
    list.push({ ...s, a: w.a, b: w.b, nx: w.nx, nz: w.nz, ux: w.ux, uz: w.uz, length: w.length, k: (H - s.low) / s.run });
  }
  slopeCache.set(room, { slopes: room.slopes, height: room.height, outline: room.outline, width: room.width, depth: room.depth, list });
  return list;
}


// ------------------------------------------------------- 角の高さ (design 2026-11-20)
// rooms.cornerHeights: [{ corner, height }]: the ceiling at corner `corner` (an outline corner id) lowered to `height`
// cm (the top of that upright edge of the walls). Only a corner on the outline's convex hull can be lowered (an inner,
// dented one cannot: no concave ceiling could reach it). The ceiling is then the upper convex hull of the corners'
// tops (the others at the room's height): the least of its faces' planes, as the slopes, so everything that reads the
// ceiling as the least of planes (the 3D view, ceilingOver) takes it as it is.

// Stored corner heights repaired: entries of a corner of the outline (the first for each), a finite height of at
// least SLOPE_LIMITS.lowMin, in the outline's order; null when none is left.
export function normalizeCornerHeights(raw, outline) {
  if (!Array.isArray(raw) || !Array.isArray(outline)) return null;
  const by = new Map();
  for (const v of raw) {
    if (!v || typeof v !== 'object' || typeof v.corner !== 'string' || by.has(v.corner)) continue;
    const h = +v.height;
    if (!Number.isFinite(h) || h < SLOPE_LIMITS.lowMin) continue;
    by.set(v.corner, { corner: v.corner, height: round6(h) });
  }
  const out = outline.map((c) => by.get(c.id)).filter(Boolean);
  return out.length ? out : null;
}

// The ids of the corners of outline that are corners of its convex hull (not dented in, not in the middle of a
// straight run).
export function hullCornerIds(outline) {
  if (!Array.isArray(outline) || outline.length < 3) return new Set();
  const pts = outline.map((c) => ({ id: c.id, x: +c.x, z: +c.z })).sort((p, q) => p.x - q.x || p.z - q.z);
  const cross = (o, a, b) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const half = (list) => {
    const h = [];
    for (const p of list) {
      // (relative: a corner a hair off a straight wall's line is no corner of the hull)
      while (h.length >= 2) {
        const o = h[h.length - 2], a = h[h.length - 1];
        if (cross(o, a, p) > 1e-4 * Math.hypot(a.x - o.x, a.z - o.z) * Math.hypot(p.x - o.x, p.z - o.z)) break;
        h.pop();
      }
      h.push(p);
    }
    h.pop();
    return h;
  };
  return new Set([...half(pts), ...half(pts.slice().reverse())].map((p) => p.id));
}

// The corner heights after the room takes `outline`: those of a corner still there and still on its convex hull.
export function cornerHeightsAfterReshape(room, outline) {
  const hull = hullCornerIds(outline);
  return (normalizeCornerHeights(room?.cornerHeights, outline) ?? []).filter((v) => hull.has(v.corner));
}

export const CORNER_NOT_HULL = '内側にへこんだ角や、まっすぐな壁の途中の角は、高さを変えられません';

// The least room height (cm) these corner heights allow: ceil(highest) + 1; 0 with none.
export function cornerHeightMin(list) {
  const hs = (Array.isArray(list) ? list : []).map((v) => +v?.height).filter(Number.isFinite);
  return hs.length ? Math.ceil(Math.max(...hs)) + 1 : 0;
}

// Why corner `corner` of room cannot be `height` cm high (Japanese), or null.
export function cornerHeightProblem(room, corner, height) {
  const outline = roomOutline(room);
  if (!outline.some((c) => c.id === corner)) return '角が見つかりません';
  if (!hullCornerIds(outline).has(corner)) return CORNER_NOT_HULL;
  const h = +height;
  if (!Number.isFinite(h)) return '数字で入力してください';
  const H = dimOf(room?.height);
  const hi = Math.max(SLOPE_LIMITS.lowMin, Math.floor(H - 1));
  if (h < SLOPE_LIMITS.lowMin || h > hi) return `角の高さは${SLOPE_LIMITS.lowMin}〜${formatCm(hi)}cmで入力してください（天井の高さと同じにするときは${formatCm(H)}）`;
  return null;
}

const cornerCache = new WeakMap();
// The planes ([a, b, c]: y = a·x + b·z + c, cm) of the ceiling the lowered corners make (none: []): the faces of the
// upper convex hull of the hull corners' tops, each corner at its height (below the room's) or else at the room's.
export function roomCornerPlanes(room) {
  if (!room || typeof room !== 'object' || !Array.isArray(room.cornerHeights) || !room.cornerHeights.length) return [];
  const hit = cornerCache.get(room);
  if (hit && hit.ch === room.cornerHeights && hit.height === room.height && hit.outline === room.outline
    && hit.width === room.width && hit.depth === room.depth) return hit.list;
  const outline = roomOutline(room);
  const H = dimOf(room.height);
  const hull = hullCornerIds(outline);
  const low = new Map((normalizeCornerHeights(room.cornerHeights, outline) ?? [])
    .filter((v) => hull.has(v.corner) && v.height < H).map((v) => [v.corner, v.height]));
  let list = [];
  if (low.size) {
    const pts = outline.filter((c) => hull.has(c.id)).map((c) => ({ x: +c.x, z: +c.z, y: low.get(c.id) ?? H }));
    const seen = new Set();
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        for (let k = j + 1; k < pts.length; k++) {
          const p = pts[i], q = pts[j], r = pts[k];
          const det = (q.x - p.x) * (r.z - p.z) - (r.x - p.x) * (q.z - p.z);
          if (Math.abs(det) < 1e-6) continue;
          const a = ((q.y - p.y) * (r.z - p.z) - (r.y - p.y) * (q.z - p.z)) / det;
          const b = ((q.x - p.x) * (r.y - p.y) - (r.x - p.x) * (q.y - p.y)) / det;
          const c = p.y - a * p.x - b * p.z;
          if (!pts.every((m) => m.y <= a * m.x + b * m.z + c + 1e-6)) continue;
          const key = [a, b, c].map((v) => Math.round(v * 1e6)).join();
          if (seen.has(key)) continue;
          seen.add(key);
          list.push([a, b, c]);
        }
      }
    }
  }
  cornerCache.set(room, { ch: room.cornerHeights, height: room.height, outline: room.outline, width: room.width, depth: room.depth, list });
  return list;
}

// The height (cm) of the top of corner `corner` (the ceiling right at it).
export function cornerTop(room, corner) {
  const c = roomOutline(room).find((v) => v.id === corner);
  return c ? ceilingAt(room, +c.x, +c.z) : dimOf(room?.height);
}

// The ceiling's height (cm) over room point (x, z).
export function ceilingAt(room, x, z) {
  let c = dimOf(room?.height);
  for (const s of roomSlopes(room)) {
    const d = Math.max(0, (x - s.a.x) * s.nx + (z - s.a.z) * s.nz);
    c = Math.min(c, s.low + d * s.k);
  }
  for (const q of roomCornerPlanes(room)) c = Math.min(c, q[0] * x + q[1] * z + q[2]);
  for (const d of roomDrops(room)) {
    if (x >= d.x0 - 1e-6 && x <= d.x1 + 1e-6 && z >= d.z0 - 1e-6 && z <= d.z1 + 1e-6) c = Math.min(c, d.low);
  }
  return c;
}

// True when the ceiling is not one flat height: sloped parts or 下がり天井 boxes.
export function shapedCeiling(room) {
  return roomSlopes(room).length > 0 || roomDrops(room).length > 0 || roomCornerPlanes(room).length > 0;
}

// The lowest the ceiling comes over f's footprint (at x, z, turned by rotation): the least at its four corners (the
// ceiling is the least of planes, so over a rectangle it is lowest at a corner).
export function ceilingOver(room, f, x = f?.x, z = f?.z, rotation = f?.rotation) {
  if (!shapedCeiling(room)) return dimOf(room?.height);
  const pts = footprintCorners(f, +x || 0, +z || 0, rotation);
  let c = Math.min(...pts.map((p) => ceilingAt(room, p.x, p.z)));
  // a 下がり天井 box may hang over the middle of the footprint without being over a corner
  for (const d of roomDrops(room)) if (polyMeetsBox(pts, d)) c = Math.min(c, d.low);
  return c;
}

// True when convex polygon pts (room cm) and box { x0, x1, z0, z1 } overlap by more than 0.05 cm (separating axes).
export function polyMeetsBox(pts, b, gap = 0.05) {
  const axes = [{ x: 1, z: 0 }, { x: 0, z: 1 }];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    if (len > 1e-9) axes.push({ x: -(q.z - p.z) / len, z: (q.x - p.x) / len });
  }
  const box = [{ x: b.x0, z: b.z0 }, { x: b.x1, z: b.z0 }, { x: b.x1, z: b.z1 }, { x: b.x0, z: b.z1 }];
  for (const a of axes) {
    const proj = (list) => list.map((v) => v.x * a.x + v.z * a.z);
    const u = proj(pts), v = proj(box);
    if (Math.max(...u) <= Math.min(...v) + gap || Math.max(...v) <= Math.min(...u) + gap) return false;
  }
  return true;
}

// True when f's top (its bottom: on the floor, lifted by y, on a top or in a compartment, plus its height) is more
// than 0.05 cm above the ceiling over it. `pose` ({ x, z, rotation, y }) puts it elsewhere (a drag).
export function hitsCeiling(f, room, byId, pose = null) {
  if (!f || !room) return false;
  const p = { ...f, ...(pose || {}) };
  const y = pose && finite(pose.y) ? pose.y : effectiveY(f, byId);
  return y + dimOf(f.height) > ceilingOver(room, p) + 0.05;
}

// The pieces of the room (list) that hit the ceiling.
export function ceilingHits(room, list) {
  const pieces = (list || []).filter((f) => f && f.roomId === room?.id);
  const byId = new Map(pieces.map((o) => [o.id, o]));
  return pieces.filter((f) => hitsCeiling(f, room, byId));
}

// ------------------------------------------------------- 下がり天井 (design 2026-11-18)
// rooms.drops: [{ id, x, z, width, depth, low }]: a box hanging from the ceiling, seen from above a rectangle along the
// room's axes, centred at (x, z) room cm, `width` × `depth` cm; its underside `low` cm above the floor. The ceiling
// there is no higher than `low` (as the slopes, the least wins). A box outside the room's bounds is moved in.

export const DROP_LIMITS = deepFreeze({ sizeMin: 10, sizeMax: 2000, lowMin: 30, max: 10 });

// Stored boxes repaired: entries with an id (the first of each), finite numbers, sizes within DROP_LIMITS and low at
// least lowMin; the first `max`; null when none is left.
export function normalizeDrops(raw) {
  if (!Array.isArray(raw)) return null;
  const L = DROP_LIMITS;
  const ids = new Set();
  const out = [];
  for (const d of raw) {
    if (out.length >= L.max) break;
    if (!d || typeof d !== 'object' || typeof d.id !== 'string' || !d.id || ids.has(d.id)) continue;
    const v = ['x', 'z', 'width', 'depth', 'low'].map((k) => +d[k]);
    if (!v.every(Number.isFinite)) continue;
    const [x, z, width, depth, low] = v;
    if (width < L.sizeMin || width > L.sizeMax || depth < L.sizeMin || depth > L.sizeMax || low < L.lowMin) continue;
    ids.add(d.id);
    out.push({ id: d.id, x: round6(x), z: round6(z), width: round6(width), depth: round6(depth), low: round6(low) });
  }
  return out.length ? out : null;
}

// How much of box x0 … x1, z0 … z1 lies inside `outline`: 'all', 'some' or 'none', from a 5 × 5 grid of points kept
// 0.5 cm in from its sides (an L-shaped or corner-cut room is not its bounds).
export function boxInOutline(outline, x0, x1, z0, z1) {
  let n = 0;
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 5; j++) {
      const x = x0 + 0.5 + ((x1 - x0 - 1) * i) / 4, z = z0 + 0.5 + ((z1 - z0 - 1) * j) / 4;
      if (pointInOutline(outline, x, z)) n++;
    }
  }
  return n === 25 ? 'all' : n ? 'some' : 'none';
}

const dropCache = new WeakMap();
// The boxes that lower the ceiling of `room` now (low below its height), each with its sides x0 … x1, z0 … z1 kept
// inside the room's bounds.
export function roomDrops(room) {
  if (!room || typeof room !== 'object' || !Array.isArray(room.drops) || !room.drops.length) return [];
  const hit = dropCache.get(room);
  if (hit && hit.drops === room.drops && hit.height === room.height && hit.outline === room.outline
    && hit.width === room.width && hit.depth === room.depth) return hit.list;
  const H = dimOf(room.height);
  const b = outlineBounds(roomOutline(room));
  const list = [];
  for (const d of normalizeDrops(room.drops) || []) {
    if (d.low >= H) continue;
    const x0 = Math.max(b.x0, d.x - d.width / 2), x1 = Math.min(b.x1, d.x + d.width / 2);
    const z0 = Math.max(b.z0, d.z - d.depth / 2), z1 = Math.min(b.z1, d.z + d.depth / 2);
    if (x1 - x0 < 1 || z1 - z0 < 1) continue;
    if (boxInOutline(roomOutline(room), x0, x1, z0, z1) === 'none') continue;
    list.push({ ...d, x0, x1, z0, z1 });
  }
  dropCache.set(room, { drops: room.drops, height: room.height, outline: room.outline, width: room.width, depth: room.depth, list });
  return list;
}

// Why box d cannot be saved in this room (Japanese), or null.
// strict (a box being placed or changed): one partly outside the room is refused too; a stored one (moved by a new
// shape) may stick out, and is drawn up to the bounds.
export function dropProblem(room, d, { strict = false } = {}) {
  const L = DROP_LIMITS;
  const H = dimOf(room?.height);
  if (!d || typeof d !== 'object' || typeof d.id !== 'string' || !d.id) return '下がり天井のデータが正しくありません';
  const v = ['x', 'z', 'width', 'depth', 'low'].map((k) => +d[k]);
  if (!v.every(Number.isFinite)) return '数字で入力してください';
  const [x, z, width, depth, low] = v;
  if (width < L.sizeMin || width > L.sizeMax) return `横幅は${L.sizeMin}〜${L.sizeMax}cmで入力してください`;
  if (depth < L.sizeMin || depth > L.sizeMax) return `奥行きは${L.sizeMin}〜${L.sizeMax}cmで入力してください`;
  const hi = Math.max(L.lowMin, Math.floor(H - 1));
  if (low < L.lowMin || low > hi) return `下がり天井の下の高さは${L.lowMin}〜${hi}cmで入力してください`;
  const b = outlineBounds(roomOutline(room));
  if (x + width / 2 <= b.x0 || x - width / 2 >= b.x1 || z + depth / 2 <= b.z0 || z - depth / 2 >= b.z1) return '部屋の外になります。位置を直してください';
  const x0 = Math.max(b.x0, x - width / 2), x1 = Math.min(b.x1, x + width / 2);
  const z0 = Math.max(b.z0, z - depth / 2), z1 = Math.min(b.z1, z + depth / 2);
  if (x1 - x0 < 1 || z1 - z0 < 1) return '部屋の外になります。位置を直してください';
  const inside = boxInOutline(roomOutline(room), x0, x1, z0, z1);
  if (inside === 'none') return '部屋の外になります。位置を直してください';
  if (strict && inside === 'some') return '部屋からはみ出しています。位置か大きさを直してください';
  return null;
}

// A new id: `d` and five of [a-z0-9], one the list does not use.
export function newDropId(list, rand = Math.random) {
  const taken = new Set((Array.isArray(list) ? list : []).map((d) => d?.id));
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  for (let n = 0; n < 1000; n++) {
    let id = 'd';
    for (let i = 0; i < 5; i++) id += abc[Math.min(abc.length - 1, Math.floor(rand() * abc.length))];
    if (!taken.has(id)) return id;
  }
  let k = taken.size;
  while (taken.has(`d${k}`)) k += 1;
  return `d${k}`;
}

// A new box: 90 × 90 cm (no more than half the room) in the middle of the room, 30 cm under the ceiling (no lower
// than lowMin); null when the room is too low for one.
export function defaultDrop(room, { rand } = {}) {
  const H = dimOf(room?.height);
  const b = outlineBounds(roomOutline(room));
  const low = Math.max(DROP_LIMITS.lowMin, H - 30);
  if (low > H - 1) return null;
  const width = round6(Math.max(DROP_LIMITS.sizeMin, Math.min(90, (b.x1 - b.x0) / 2)));
  const depth = round6(Math.max(DROP_LIMITS.sizeMin, Math.min(90, (b.z1 - b.z0) / 2)));
  const outline = roomOutline(room);
  // the middle of the bounds, else (an L-shaped room's notch) the first spot on a 10 × 10 grid that lies wholly inside
  let x = (b.x0 + b.x1) / 2, z = (b.z0 + b.z1) / 2;
  if (boxInOutline(outline, x - width / 2, x + width / 2, z - depth / 2, z + depth / 2) !== 'all') {
    let best = null;
    for (let i = 0; i <= 10 && !best; i++) {
      for (let j = 0; j <= 10 && !best; j++) {
        const cx = b.x0 + width / 2 + ((b.x1 - b.x0 - width) * i) / 10, cz = b.z0 + depth / 2 + ((b.z1 - b.z0 - depth) * j) / 10;
        if (boxInOutline(outline, cx - width / 2, cx + width / 2, cz - depth / 2, cz + depth / 2) === 'all') best = [cx, cz];
      }
    }
    if (best) [x, z] = best;
  }
  return { id: newDropId(room?.drops, rand), x: round6(x), z: round6(z), width, depth, low };
}

// The least height a room with these boxes may have (each low at most floor(height − 1)); 0 with none.
export function dropHeightMin(drops) {
  const lows = (Array.isArray(drops) ? drops : []).map((v) => +v?.low).filter(Number.isFinite);
  return lows.length ? Math.ceil(Math.max(...lows)) + 1 : 0;
}

// The boxes after the room takes `outline`: each moved in where the new bounds cut it, one with nothing left inside
// them dropped.
export function dropsAfterReshape(room, outline) {
  const list = normalizeDrops(room?.drops);
  if (!list) return room?.drops == null ? undefined : [];
  const b = outlineBounds(outline);
  const out = [];
  for (const d of list) {
    const x0 = Math.max(b.x0, d.x - d.width / 2), x1 = Math.min(b.x1, d.x + d.width / 2);
    const z0 = Math.max(b.z0, d.z - d.depth / 2), z1 = Math.min(b.z1, d.z + d.depth / 2);
    if (x1 - x0 < DROP_LIMITS.sizeMin || z1 - z0 < DROP_LIMITS.sizeMin) continue;
    if (boxInOutline(outline, x0, x1, z0, z1) === 'none') continue;
    out.push({ ...d, x: round6((x0 + x1) / 2), z: round6((z0 + z1) / 2), width: round6(x1 - x0), depth: round6(z1 - z0) });
  }
  return out;
}

// A slope's angle in degrees (0.1), with the room's height.
export function slopeAngle(room, slope) {
  const rise = dimOf(room?.height) - (+slope?.low || 0);
  return Math.round((Math.atan2(Math.max(0, rise), Math.max(1e-9, +slope?.run || 0)) * 180) / Math.PI * 10) / 10;
}

// The slopes after the room takes `outline`: those on a wall that is still there and can still slope; a new wall on
// the line of a sloped wall (same direction, within 1e-6: a wall split by 角を足す) takes its slope.
export function slopesAfterReshape(room, outline) {
  const before = new Map(wallsOf(roomOutline(room)).map((w) => [w.id, w]));
  const own = new Map((normalizeSlopes(room?.slopes, roomOutline(room)) || []).map((s) => [s.wall, s]));
  const out = [];
  for (const w of wallsOf(outline)) {
    let s = own.get(w.id) ?? null;
    if (!s) {
      for (const [id, t] of own) {
        const v = before.get(id);
        if (!v || before.has(w.id)) continue;
        const sameDir = Math.abs(v.ux - w.ux) < 1e-6 && Math.abs(v.uz - w.uz) < 1e-6;
        const onLine = Math.abs((w.a.x - v.a.x) * v.nx + (w.a.z - v.a.z) * v.nz) < 1e-6;
        if (sameDir && onLine) {
          s = t;
          break;
        }
      }
    }
    if (s && slopeWallOk(outline, w.id)) out.push({ wall: w.id, low: s.low, run: s.run });
  }
  return out;
}

// The slope 天井を斜めに starts a wall with: 壁ぎわの高さ half the room's height (at least 30), 斜めの幅 where the
// slope rises at 40° (to 10 cm), at most 80% of how far the room reaches in from that wall (rounded down to 10 cm).
export function defaultSlope(room, wallId) {
  const outline = roomOutline(room);
  const w = wallsOf(outline).find((v) => v.id === wallId);
  const H = dimOf(room?.height);
  const low = Math.min(Math.max(SLOPE_LIMITS.lowMin, Math.round(H / 2)), Math.max(SLOPE_LIMITS.lowMin, Math.floor(H - 1)));
  const reach = w ? Math.max(...outline.map((p) => (p.x - w.a.x) * w.nx + (p.z - w.a.z) * w.nz)) : 0;
  const ideal = Math.round((H - low) / Math.tan((40 * Math.PI) / 180) / 10) * 10;
  const run = clamp(Math.min(ideal, Math.floor((0.8 * reach) / 10) * 10), SLOPE_LIMITS.runMin, SLOPE_LIMITS.runMax);
  return { low, run };
}

// この壁の高さ (design 2026-11-19): wall `wallId` made `height` cm high. At or above the room's height the wall is as
// high as the flat ceiling (null: no slope); lower, the ceiling slopes from it: its own 斜めの幅 kept when it has a
// slope, else across the room, to the farthest point from the wall (a shed roof).
export function wallHeightSlope(room, wallId, height) {
  const H = dimOf(room?.height);
  if (!(height < H)) return null;
  const outline = roomOutline(room);
  const had = (normalizeSlopes(room?.slopes, outline) ?? []).find((v) => v.wall === wallId);
  const run = had ? had.run : clamp(Math.floor(wallReach(outline, wallId)), SLOPE_LIMITS.runMin, SLOPE_LIMITS.runMax);
  return { low: height, run };
}

// The part of the floor under a slope's slanted ceiling (within `run` of its wall's line): the outline cut there, in
// its order ([] when the wall is not in it).
export function slopeArea(outline, slope) {
  const w = Array.isArray(outline) ? wallsOf(outline).find((v) => v.id === slope?.wall) : null;
  if (!w) return [];
  const g = (p) => (+slope.run || 0) - ((p.x - w.a.x) * w.nx + (p.z - w.a.z) * w.nz);
  const out = [];
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i];
    const q = outline[(i + 1) % outline.length];
    const gp = g(p);
    const gq = g(q);
    if (gp >= 0) out.push({ x: p.x, z: p.z });
    if ((gp > 0 && gq < 0) || (gp < 0 && gq > 0)) {
      const t = gp / (gp - gq);
      out.push({ x: round6(p.x + t * (q.x - p.x)), z: round6(p.z + t * (q.z - p.z)) });
    }
  }
  return out.length >= 3 ? out : [];
}

// The slopes of a ceiling template over the room as it is: 'one' (屋根裏・片側が斜め) slopes the wall facing the front
// exactly, farthest back; 'two' (両側) that one and the wall facing the back exactly, farthest front. { slopes } or
// { error } (Japanese).
export function atticSlopes(room, kind) {
  const outline = roomOutline(room);
  const H = dimOf(room?.height);
  const ws = wallsOf(outline);
  const facing = (nz) => ws.filter((w) => Math.abs(w.nx) < 1e-9 && Math.abs(w.nz - nz) < 1e-9 && slopeWallOk(outline, w.id))
    .sort((p, q) => (nz > 0 ? p.a.z - q.a.z : q.a.z - p.a.z) || q.length - p.length)[0] ?? null;
  const back = facing(1);
  const front = kind === 'two' ? facing(-1) : null;
  const fail = { error: 'この形では屋根裏のひな形を使えません。' };
  if (!back || (kind === 'two' && !front)) return fail;
  const b = outlineBounds(outline);
  const D = b.z1 - b.z0;
  const low = Math.max(SLOPE_LIMITS.lowMin, Math.round(H / 2));
  if (low >= H) return fail;
  const ideal = Math.round((H - low) / Math.tan((40 * Math.PI) / 180) / 10) * 10;
  const cap = Math.floor(((kind === 'two' ? 0.45 : 0.8) * D) / 10) * 10;
  const run = clamp(Math.min(ideal, cap), SLOPE_LIMITS.runMin, SLOPE_LIMITS.runMax);
  const walls = kind === 'two' ? [back.id, front.id] : [back.id];
  return { slopes: outline.filter((c) => walls.includes(c.id)).map((c) => ({ wall: c.id, low, run })) };
}

// ----------------------------------------------------------------------- on top of other furniture
// A piece can rest on the top board of a floor-standing piece, or stand in one of its compartments (a shelf, behind a
// door or a slide, under a hanger rail): `restsOn` holds the support's id and `restsIn` the compartment's cell id
// (null = on the top). No stacks. x / z / rotation stay room coordinates; its bottom is at the support's height on the
// top and on the compartment's floor in it. A support that is gone, in another room or not on the floor itself counts
// as no support, and so does one the piece is no longer over (moved away without it on another device, or by a write
// that failed), a compartment that is gone or holds no boxes (made a drawer elsewhere …) and one its centre has left:
// the piece stands on the floor. `byId` is a Map, an array or an id-keyed object.

const round6 = (v) => Math.round(v * 1e6) / 1e6 + 0; // + 0 turns -0 into 0
const standsOnFloor = (f) => !!f && !f.restsOn && !(f.y > 0);
const presetIn = (type, presets) => (has(presets, type) ? presets[type] : undefined);
const HOLDING_KINDS = ['shelf', 'door', 'slide', 'hang'];
// Kept free in a compartment (cm): in front of a box, so that a door or a slide still closes; above it, for a rail and
// the hangers on it.
const KEEP_FRONT = deepFreeze({ door: 2, slide: 5 });
const KEEP_TOP = deepFreeze({ hang: 23 });

// f rests on s, the piece its restsOn names: the one place that decides it, for supportOf and childrenOf alike. On the
// top its centre has to be over the top (a box sticking out a little stays up there; one whose middle is past the edge
// would fall); in a compartment (restsIn) the cell has to be there and hold boxes, and its centre has to be inside it.
function rests(f, s) {
  if (!f?.restsOn || !s || s === f || (f.id != null && s.id === f.id)) return false;
  if (s.roomId !== f.roomId || !standsOnFloor(s)) return false;
  const x = +f.x || 0, z = +f.z || 0;
  if (!f.restsIn) return flatTop(s) && pointOnTop(s, x, z);
  const cell = findCell(s, f.restsIn);
  if (!holdsInCell(s, cell)) return false;
  const { lx, lz } = toLocal(s, x, z);
  return lx >= cell.x0 - EPS && lx <= cell.x1 + EPS && lz >= cell.z0 - EPS && lz <= cell.z1 + EPS;
}

// A desk with 上棚, サイドラック or L字 has no flat top at its overall height (its work surface is lower, or L-shaped),
// so nothing rests on it yet: a box there would float in the air. Every other piece's top is its whole footprint.
function flatTop(s) {
  return !isPartsDesk(s) || !layoutBlocks(s.layout).some((p) => p.role === 'hutch' || p.role === 'rack' || p.role === 'wing');
}

// False for the presets nothing can be put on (ベッド, ラック, and boxes or baskets themselves).
export function holdsOnTop(type, presets = PRESETS) {
  return presetIn(type, presets)?.holdsOnTop !== false;
}

// True for the presets (boxes, baskets) that go onto the selected piece when they are added.
export function placesOnTop(type, presets = PRESETS) {
  return presetIn(type, presets)?.placeOnTop === true;
}

// Whether boxes can stand in this cell of `support`: a shelf, behind a door or a slide, or under a hanger rail, of a
// floor-standing piece that is no box itself (no stacks). The hanger cell of a ハンガーラック has no floor. A wall
// piece holds nothing, even let down to the floor (boxes on wall pieces are for later: design 2026-11-05 §9).
// A preset may also say that its compartments hold no boxes (`holdsInCells: false`: a wagon that slides out whole, an
// umbrella stand).
export function holdsInCell(support, cell) {
  return !!cell && HOLDING_KINDS.includes(cell.kind) && standsOnFloor(support) && !placesOnTop(support.type)
    && !(styleOf(support) === 'hanger' && cell.kind === 'hang') && !isWallPiece(support)
    && presetOf(support).holdsInCells !== false;
}

// The cells of `support` that boxes can stand in, in computeCells order.
export function holdingCells(support) {
  return computeCells(support).filter((c) => holdsInCell(support, c));
}

// The room a box has in `cell` (a computeCells cell of `support`), in the support's frame: the cell's inner width and
// depth, less 2 cm in front of a door and 5 cm in front of a slide (at least the preset's `keepFront` in any cell: the
// カバー付きハンガーラック's front panel); its floor y0 and the height above it, less 23 cm
// under a hanger rail, and up to the lowest fixed shelf board behind a ガラスの引き戸 (glassBoardsOf) (never below
// nothing, for a very shallow or low cell).
export function cellSpace(support, cell) {
  const keep = presetOf(support).keepFront;
  const front = Math.max(has(KEEP_FRONT, cell.kind) ? KEEP_FRONT[cell.kind] : 0, finite(keep) ? keep : 0);
  const top = has(KEEP_TOP, cell.kind) ? KEEP_TOP[cell.kind] : 0;
  const boards = glassBoardsOf(support, cell);   // behind glass 引き戸: under the lowest fixed shelf board
  const y1 = boards.length ? boards[0].y0 : cell.y1;
  return {
    x0: round6(cell.x0), x1: round6(cell.x1), z0: round6(cell.z0), z1: round6(Math.max(cell.z0, cell.z1 - front)),
    y0: round6(cell.y0), height: round6(Math.max(0, y1 - cell.y0 - top)),
  };
}

export function supportOf(f, byId) {
  if (!f?.restsOn) return null;
  const s = lookupFn(byId)(f.restsOn);
  return rests(f, s) ? s : null;
}

export function surfaceOf(f, byId) {
  return supportOf(f, byId)?.id ?? null;
}

// The compartment a piece stands in, or null (on a top, on the floor, or a restsIn that counts as none).
export function cellOf(f, byId) {
  const s = f?.restsIn ? supportOf(f, byId) : null;
  return s ? findCell(s, f.restsIn) : null;
}

// Where a piece is, as one key: '' on the floor, the support's id on its top, 'supportId|cellId' in a compartment.
export function placeKey(f, byId) {
  if (!supportOf(f, byId)) return '';
  return f.restsIn ? `${f.restsOn}|${f.restsIn}` : f.restsOn;
}

// The pieces resting on `support` or standing in its compartments (those supportOf gives it as their support), in
// list order.
export function childrenOf(support, list) {
  if (support?.id == null) return [];
  return (list || []).filter((c) => c?.restsOn === support.id && rests(c, support));
}

// The part of childrenOf on the top, and the part in one compartment.
export function topChildrenOf(support, list) {
  return childrenOf(support, list).filter((c) => !c.restsIn);
}

export function cellChildrenOf(support, cellId, list) {
  return cellId == null ? [] : childrenOf(support, list).filter((c) => c.restsIn === cellId);
}

// Height of the piece's bottom above the floor (cm): the support's height on its top, the compartment's floor in it.
export function effectiveY(f, byId) {
  const s = supportOf(f, byId);
  if (s) return f.restsIn ? round6(findCell(s, f.restsIn).y0) : dimOf(s.height);
  return finite(f?.y) && f.y > 0 ? f.y : 0;
}

// The inward door of the room whose swing piece f stands in (a placed opening, js/openings.js), or null: f's footprint
// reaches into the quarter circle the leaf sweeps, at a height the door passes (a piece above the door is clear).
export function swingBlocked(f, room, byId) {
  if (!f || !room || f.roomId !== room.id || !Array.isArray(room.openings)) return null;
  const y0 = effectiveY(f, byId);
  return swingHit(room, footprintCorners(f), y0, y0 + dimOf(f.height));
}

// Whether something can be put on this piece (with a room: at least LIMITS.dimMin cm below the ceiling).
export function canHold(support, room) {
  if (!support || !holdsOnTop(support.type) || !standsOnFloor(support) || !flatTop(support)) return false;
  return !room || dimOf(room.height) - dimOf(support.height) >= LIMITS.dimMin - EPS;
}

// Room point → the piece's local frame (inverse of localToRoom).
export function toLocal(f, x, z) {
  const dx = x - (+f?.x || 0), dz = z - (+f?.z || 0);
  const { c, s } = rotCS(f?.rotation);
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}

// Half extents of f on the support's top, in the support's frame.
function halfOnTop(f, support) {
  const turn = (Number(f?.rotation) || 0) - (Number(support?.rotation) || 0);
  const fp = footprint({ width: f?.width, depth: f?.depth, rotation: turn, x: 0, z: 0 });
  return { hx: fp.x1, hz: fp.z1 };
}

export function pointOnTop(support, x, z) {
  if (!support) return false;
  const { lx, lz } = toLocal(support, x, z);
  return Math.abs(lx) <= dimOf(support.width) / 2 + EPS && Math.abs(lz) <= dimOf(support.depth) / 2 + EPS;
}

export function fitsOnTop(f, support) {
  if (!f || !support) return false;
  const { hx, hz } = halfOnTop(f, support);
  return 2 * hx <= dimOf(support.width) + EPS && 2 * hz <= dimOf(support.depth) + EPS;
}

// The closest position keeping f's footprint on the top (an axis where it is too big is centred).
export function clampOnTop(f, support, x, z) {
  const { hx, hz } = halfOnTop(f, support);
  const W = dimOf(support?.width) / 2, D = dimOf(support?.depth) / 2;
  const { lx, lz } = toLocal(support, x, z);
  const cx = clampAxis(lx, -W + hx, W - hx), cz = clampAxis(lz, -D + hz, D - hz);
  if (Math.abs(cx - lx) <= EPS && Math.abs(cz - lz) <= EPS) return { x, z };
  const p = localToRoom(support, cx, cz);
  return { x: round6(p.x), z: round6(p.z) };
}

// The free spot on the top closest to `origin` where f overlaps no other piece resting there, or null (what stands in
// the compartments below the top is not in the way).
export function findSpotOnTop(list, support, f, origin = { x: support?.x, z: support?.z }) {
  if (!fitsOnTop(f, support)) return null;
  const others = topChildrenOf(support, list).filter((o) => o !== f && (f.id == null || o.id !== f.id));
  const ox = Number.isFinite(+origin?.x) ? +origin.x : +support.x || 0;
  const oz = Number.isFinite(+origin?.z) ? +origin.z : +support.z || 0;
  const free = (p) => !others.some((o) => overlaps({ ...f, x: p.x, z: p.z }, o));
  const first = clampOnTop(f, support, ox, oz);
  if (free(first)) return { x: first.x, z: first.z };
  const W = dimOf(support.width) / 2, D = dimOf(support.depth) / 2;
  const spot = gridSpots(f, support, { x0: -W, x1: W, z0: -D, z1: D }, ox, oz).find(free);
  return spot ? { x: spot.x, z: spot.z } : null;
}

// The spots for f in the box x0…x1 / z0…z1 of the support's frame on a grid (a step of about 1/120 of the box, at
// least 1 cm; a spot at an end has f against that side), 0.1 cm apart, nearest (ox, oz) first.
function gridSpots(f, support, box, ox, oz) {
  const { hx, hz } = halfOnTop(f, support);
  const W = box.x1 - box.x0, D = box.z1 - box.z0;
  const step = Math.max(1, Math.ceil(Math.max(W, D) / 120));
  const seen = new Set();
  const candidates = [];
  for (let i = 0; i <= Math.ceil(W / step); i++) {
    for (let j = 0; j <= Math.ceil(D / step); j++) {
      const lx = clampAxis(box.x0 + i * step, box.x0 + hx, box.x1 - hx);
      const lz = clampAxis(box.z0 + j * step, box.z0 + hz, box.z1 - hz);
      const q = localToRoom(support, lx, lz);
      const p = { x: round6(q.x), z: round6(q.z) };
      const key = `${Math.round(p.x * 10)},${Math.round(p.z * 10)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({ ...p, d: (p.x - ox) ** 2 + (p.z - oz) ** 2 });
    }
  }
  return candidates.sort((a, b) => a.d - b.d);
}

// f's footprint, turned relative to the support, and its height fit the cell's space (cellSpace).
export function fitsInCell(f, support, cell) {
  if (!f || !support || !cell) return false;
  const sp = cellSpace(support, cell);
  const { hx, hz } = halfOnTop(f, support);
  return 2 * hx <= sp.x1 - sp.x0 + EPS && 2 * hz <= sp.z1 - sp.z0 + EPS && dimOf(f.height) <= sp.height + EPS;
}

// The closest position keeping f's footprint inside the cell's space (an axis where it is too big is centred).
export function clampInCell(f, support, cell, x, z) {
  const sp = cellSpace(support, cell);
  const { hx, hz } = halfOnTop(f, support);
  const { lx, lz } = toLocal(support, x, z);
  const cx = clampAxis(lx, sp.x0 + hx, sp.x1 - hx), cz = clampAxis(lz, sp.z0 + hz, sp.z1 - hz);
  if (Math.abs(cx - lx) <= EPS && Math.abs(cz - lz) <= EPS) return { x, z };
  const p = localToRoom(support, cx, cz);
  return { x: round6(p.x), z: round6(p.z) };
}

// The legs of a bed that stand in its ベッド下: a すのこベッド or パイプベッド (宮棚付きベッド too) whose main part is longer
// than 150 cm has a middle pair, front and back, and the すのこベッド a post under its centre beam as well. Boxes
// { x0, z0, x1, z1, y1 } in the bed's frame, from the floor up to y1, with the numbers js/scene.js draws them with
// (buildSlatBed, buildPipeBed: keep the two in step); [] for any other piece. Only findSpotInCell looks at them.
export function bedLegs(f) {
  const style = f && typeof f === 'object' ? styleOf(f) : null;
  if (style !== 'slatbed' && style !== 'pipebed') return [];
  const parts = furnitureParts(f);
  const main = parts.find((p) => p.role === 'main') ?? parts[0];
  if (!main || !(main.x1 - main.x0 > 150)) return [];
  const { m } = main;
  const D = dimOf(f.depth), zb = -D / 2, zf = D / 2;
  const xc = (main.x0 + main.x1) / 2;
  const deck = main.y1 - m.top;
  if (style === 'slatbed') {
    const leg = clamp(m.side * 1.4, 3, 7);
    const ry = deck - clamp(deck * 0.3, 4, 11);           // under the rails
    return [
      ...[zb, zf - leg].map((z0) => ({ x0: xc - leg / 2, z0, x1: xc + leg / 2, z1: z0 + leg, y1: ry })),
      { x0: xc - 2, z0: -2, x1: xc + 2, z1: 2, y1: deck - 7.5 },
    ];
  }
  const r = clamp(m.side * 0.6, 1.3, 2.1);
  const foot = r * 1.12;                                  // the cap each leg stands on
  const ry = deck + 0.4 + r * 0.85;                       // up to the rails' axis
  return [zb + r, zf - r].map((z) => ({ x0: xc - foot, z0: z - foot, x1: xc + foot, z1: z + foot, y1: ry }));
}

// Where a box goes into a cell unless told otherwise: its front at the front of the space, in the middle of the
// space's width; in a slide cell (a 押し入れ) in the middle of the half facing the room centre, the half the 3D view
// opens, so the slide hides none of it.
function cellFront(f, support, cell) {
  const sp = cellSpace(support, cell);
  const { hz } = halfOnTop(f, support);
  let lx = (sp.x0 + sp.x1) / 2;
  if (cell.kind === 'slide') lx = toLocal(support, 0, 0).lx >= 0 ? (lx + sp.x1) / 2 : (sp.x0 + lx) / 2;
  const p = localToRoom(support, lx, sp.z1 - hz);
  return { x: round6(p.x), z: round6(p.z) };
}

// The free spot in the cell closest to `origin` (the cell's front, see cellFront, by default) where f overlaps no
// other piece standing in that cell, or null (also when f does not fit the cell at all). A spot it picks also keeps
// clear of the bed's legs standing in the cell (bedLegs); when a leg is in the way of the cell's front, f goes beside
// it (and the boxes there) with its front still at the front while there is room along it. An `origin` asked for
// (a drag, a typed distance) that no other piece is in the way of stays as asked, legs or not, as clampInCell puts it.
export function findSpotInCell(list, support, cell, f, origin = null) {
  if (!fitsInCell(f, support, cell)) return null;
  const others = cellChildrenOf(support, cell.id, list).filter((o) => o !== f && (f.id == null || o.id !== f.id));
  const sp = cellSpace(support, cell);
  const { hx, hz } = halfOnTop(f, support);
  const legs = bedLegs(support).filter((l) => l.y1 > sp.y0 + EPS);
  const local = (p) => toLocal(support, p.x, p.z);
  const clear = (p) => {
    if (!legs.length) return true;
    const { lx, lz } = local(p);
    return !legs.some((l) => lx - hx < l.x1 - EPS && lx + hx > l.x0 + EPS && lz - hz < l.z1 - EPS && lz + hz > l.z0 + EPS);
  };
  const asked = origin != null;
  const front = cellFront(f, support, cell);
  const ox = Number.isFinite(+origin?.x) ? +origin.x : front.x;
  const oz = Number.isFinite(+origin?.z) ? +origin.z : front.z;
  const free = (p) => !others.some((o) => overlaps({ ...f, x: p.x, z: p.z }, o));
  const first = clampInCell(f, support, cell, ox, oz);
  if (free(first) && (asked || clear(first))) return { x: first.x, z: first.z };
  const ok = (p) => free(p) && clear(p);
  const spots = gridSpots(f, support, sp, ox, oz);
  const lz = local(first).lz;
  const along = !asked && !clear(first) ? spots.find((p) => Math.abs(local(p).lz - lz) < 0.05 && ok(p)) : null;
  const spot = along || spots.find(ok);
  return spot ? { x: spot.x, z: spot.z } : null;
}

// A wall piece hangs on a wall: never on or in another piece (design 2026-11-05 §2.4).
const wallRefusal = (f) => `「${furnitureName(f)}」は壁に付ける家具のため、ほかの家具の上や中には置けません。`;

// f as it stands in `list`, for what it holds: a copy turned like the new support for the check (置き場所) holds what the
// piece holds, even a box no longer over or in the turned copy.
const asListed = (f, list) => (f.id != null && (list || []).find((o) => o?.id === f.id)) || f;

// Why f cannot rest on `support` (Japanese, for the person), or null when it can.
export function placementProblem(f, support, room, list) {
  if (!f || !support || support === f || (f.id != null && support.id === f.id) || support.roomId !== f.roomId) {
    return '置き場所の家具が見つかりませんでした。';
  }
  const F = furnitureName(f), S = furnitureName(support), self = asListed(f, list);
  if (isWallPiece(f)) return wallRefusal(f);
  if (!holdsOnTop(support.type) || !standsOnFloor(support)) return `「${S}」の上には置けません。`;
  if (!flatTop(support)) return `「${S}」は上棚・サイドラック・L字があるため、上には置けません。`;
  if (topChildrenOf(self, list).length > 0) return `「${F}」の上に箱などが載っているため、ほかの家具の上には置けません。`;
  if (childrenOf(self, list).length > 0) return `「${F}」の中に箱などが入っているため、ほかの家具の上には置けません。`;
  if (!fitsOnTop(f, support)) {
    return `「${F}」は「${S}」の天板（幅${formatCm(support.width)}cm・奥行き${formatCm(support.depth)}cm）からはみ出すため、載せられません。`;
  }
  if (room && dimOf(support.height) + dimOf(f.height) > dimOf(room.height) + EPS) {
    return `「${S}」の上に置くと天井（高さ${formatCm(room.height)}cm）にぶつかるため、載せられません。`;
  }
  return null;
}

// Why f cannot stand in `cell` (a computeCells cell of `support`; Japanese, for the person), or null when it can.
export function cellPlacementProblem(f, support, cell, list) {
  if (!f || !support || support === f || (f.id != null && support.id === f.id) || support.roomId !== f.roomId) {
    return '置き場所の家具が見つかりませんでした。';
  }
  if (!cell) return '置き場所の段が見つかりませんでした。';
  const F = furnitureName(f), S = furnitureName(support), C = cell.label;
  if (isWallPiece(f)) return wallRefusal(f);
  if (!holdsInCell(support, cell)) return `「${S}」の「${C}」には置けません。`;
  if (childrenOf(asListed(f, list), list).length > 0) return `「${F}」の上や中に箱などがあるため、ほかの家具の中には置けません。`;
  if (!fitsInCell(f, support, cell)) {
    const sp = cellSpace(support, cell);
    const size = `幅${formatCm(sp.x1 - sp.x0)}cm・奥行き${formatCm(sp.z1 - sp.z0)}cm・高さ${formatCm(sp.height)}cm`;
    return `「${F}」は「${S}」の「${C}」（${size}）に入らないため、置けません。`;
  }
  return null;
}

// Where the pieces on a support end up when it moves to `next` ({ x, z, rotation? }): same spot on the top.
export function carryChildren(support, next, children) {
  const from = Number(support?.rotation) || 0;
  const delta = (next?.rotation ?? from) - from;
  const pose = { x: next?.x, z: next?.z, rotation: delta };
  return (children || []).filter(Boolean).map((c) => {
    const p = localToRoom(pose, (+c.x || 0) - (+support.x || 0), (+c.z || 0) - (+support.z || 0));
    return { id: c.id, x: round6(p.x), z: round6(p.z), rotation: normalizeDeg((Number(c.rotation) || 0) + delta) };
  });
}

// Overlap that matters: two pieces in the same place (placeKey: the floor, one top or one compartment). A box and its
// support never conflict. On the floor level the heights count too: a wall shelf above a desk is in nobody's way. A
// piece hanging above the floor (resting on nothing, y > 0) and a box on a top or in a compartment are in each other's
// way where both their footprints and their heights meet; pieces at y 0 keep the rules they had.
export function conflicts(a, b, byId) {
  if (!a || !b || a === b || (a.id != null && a.id === b.id)) return false;
  const ka = placeKey(a, byId), kb = placeKey(b, byId);
  if (ka === kb) return overlaps(a, b) && (ka !== '' || heightsOverlap(a, b));
  const hangs = (key, f) => key === '' && floorY(f) > 0;
  return ((hangs(ka, a) && kb !== '') || (hangs(kb, b) && ka !== '')) && overlaps(a, b)
    && spansMeet(effectiveY(a, byId), a.height, effectiveY(b, byId), b.height);
}

// Where a piece that rests on nothing has its bottom (cm): its y when above the floor, else 0 (as effectiveY).
const floorY = (f) => (finite(f?.y) && f.y > 0 ? f.y : 0);

// True when the height ranges [ya, ya + ha] and [yb, yb + hb] overlap (touching is no overlap).
const spansMeet = (ya, ha, yb, hb) => ya < yb + dimOf(hb) - EPS && yb < ya + dimOf(ha) - EPS;

// True when the height ranges [y, y + H] of two pieces resting on nothing overlap. Two pieces on the floor always do
// (as before heights counted, whatever their H).
function heightsOverlap(a, b) {
  const ya = floorY(a), yb = floorY(b);
  if (ya === 0 && yb === 0) return true;
  return spansMeet(ya, a.height, yb, b.height);
}

// "小物ケース（タンスの上）" for a resting piece, "引き出しケース（押し入れの下段）" for one in a compartment, else its name.
export function furnitureTitle(f, byId) {
  const s = supportOf(f, byId);
  if (!s) return furnitureName(f);
  return `${furnitureName(f)}（${furnitureName(s)}の${f.restsIn ? findCell(s, f.restsIn).label : '上'}）`;
}

// Floor-standing pieces in list order, each followed by the pieces resting on it or standing in it (a support missing
// from the list leaves its pieces where they are).
export function orderBySupport(list, byId) {
  const pieces = (list || []).filter(Boolean);
  const ids = new Set(pieces.map((f) => f.id));
  const parent = new Map();
  for (const f of pieces) {
    const s = supportOf(f, byId ?? pieces);
    if (s && ids.has(s.id)) parent.set(f, s.id);
  }
  const out = [];
  for (const f of pieces) {
    if (parent.has(f)) continue;
    out.push(f);
    for (const c of pieces) if (parent.get(c) === f.id) out.push(c);
  }
  return out;
}

// --------------------------------------------------------------------------------------- search

export function normalizeText(s) {
  if (s == null) return '';
  return String(s)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶヽヾ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .replace(/[\s\p{P}\p{S}]/gu, '');
}

function compareJa(a, b) {
  return String(a ?? '').localeCompare(String(b ?? ''), 'ja');
}

export function searchItems(items, furnitureById, query) {
  const tokens = String(query ?? '').normalize('NFKC').split(/\s+/).map(normalizeText).filter(Boolean);
  if (!tokens.length || !Array.isArray(items)) return [];
  const getF = lookupFn(furnitureById);
  // furnitureId → { name, cells: Map(cellId → normalized label), support: the name of the piece it rests on or stands
  // in, home: the label of the compartment it stands in } (normalized; '' for none)
  const places = new Map();
  const placeOf = (f) => {
    let p = places.get(f.id);
    if (!p) {
      const s = supportOf(f, furnitureById);
      const home = s && f.restsIn ? findCell(s, f.restsIn).label : '';
      p = {
        name: normalizeText(f.name), cells: new Map(storageCells(f).map((c) => [c.id, normalizeText(c.label)])),
        support: s ? normalizeText(s.name) : '', home: normalizeText(home),
      };
      places.set(f.id, p);
    }
    return p;
  };
  const results = [];
  for (const item of items) {
    if (!item) continue;
    const name = normalizeText(item.name);
    const note = normalizeText(item.note);
    const f = item.furnitureId ? getF(item.furnitureId) : undefined;
    const place = f ? placeOf(f) : null;
    const cell = place ? place.cells.get(item.cellId) ?? '' : '';
    const status = itemStatus(item);
    const words = status ? STATUS_WORDS[status] : null;
    const lender = status === 'lent' ? normalizeText(item.lentTo) : '';
    let score = 0;
    for (const t of tokens) {
      let s = 0;
      if (name === t) s = 100;
      else if (name.startsWith(t)) s = 80;
      else if (name.includes(t)) s = 60;
      if (place && place.name.includes(t)) s = Math.max(s, place.name === t ? 40 : 30);
      // A box on a top or in a compartment is found by its support's name too, and by its compartment's label.
      if (place?.support.includes(t)) s = Math.max(s, place.support === t ? 40 : 30);
      if (cell && cell.includes(t)) s = Math.max(s, 25);
      if (place?.home.includes(t)) s = Math.max(s, 25);
      if (note.includes(t)) s = Math.max(s, 15);
      // Marks: 「貸し出し中」「使用中」 (and their other spellings), and the person a thing is lent to.
      if (lender && lender.includes(t)) s = Math.max(s, lender === t ? 55 : 50);
      if (words && words.some((w) => w.includes(t))) s = Math.max(s, 20);
      if (!s) { score = 0; break; }
      score += s;
    }
    if (score > 0) results.push({ item, score });
  }
  results.sort((a, b) => b.score - a.score
    || (b.item.updatedAt ?? 0) - (a.item.updatedAt ?? 0)
    || compareJa(a.item.name, b.item.name));
  return results;
}

export function itemCounts(items) {
  const out = {};
  for (const it of items || []) {
    if (!it || !it.furnitureId) continue;
    const byCell = out[it.furnitureId] ??= { _total: 0 };
    byCell._total += 1;
    if (it.cellId) byCell[it.cellId] = (byCell[it.cellId] ?? 0) + 1;
  }
  return out;
}

// True when the item's furniture or storage cell no longer exists (shown as 場所が未設定).
export function isOrphan(item, furnitureById) {
  const f = item?.furnitureId ? lookupFn(furnitureById)(item.furnitureId) : undefined;
  if (!f) return true;
  const cell = findCell(f, item.cellId);
  return !cell || cell.kind === 'void';
}

// The room an item shows up in: its furniture's room when that exists, else its own roomId.
export function effectiveRoomId(item, furnitureById) {
  const f = item?.furnitureId ? lookupFn(furnitureById)(item.furnitureId) : undefined;
  return f?.roomId ?? item?.roomId ?? null;
}

export function sortRooms(rooms) {
  return [...(rooms || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)
    || (a.createdAt ?? 0) - (b.createdAt ?? 0)
    || String(a.id).localeCompare(String(b.id)));
}

// "本棚" → "本棚 2" → "本棚 3"; a name that already ends in a number keeps counting from it.
export function uniqueName(base, existingNames) {
  const name = String(base ?? '').trim();
  const taken = new Set((existingNames || []).map((n) => String(n ?? '').trim()));
  if (!taken.has(name)) return name;
  const m = /^(.*\S)\s+(\d+)$/.exec(name);
  const stem = m ? m[1] : name;
  for (let n = m ? Number(m[2]) + 1 : 2; ; n++) if (!taken.has(`${stem} ${n}`)) return `${stem} ${n}`;
}

// ---------------------------------------------------------------------------------- item status

// 使用中 / 貸し出し中: items/{id}.status, one per thing; null (or anything else) = しまってある. While a thing is lent,
// `lentTo` names the person (as typed, may be empty); `statusSince` is when it was marked (使用中) or the chosen
// 貸した日 at 12:00 local time (貸し出し中), 0 = not known.
export const ITEM_STATUS = deepFreeze({ inUse: { label: '使用中' }, lent: { label: '貸し出し中' } });

// What a search finds marked things by (normalised once): a word that contains the search word.
const STATUS_WORDS = deepFreeze({
  inUse: ['使用中', '使用', 'しようちゅう'].map(normalizeText),
  lent: ['貸し出し中', '貸出中', '貸出し中', '貸し出し', '貸出', 'かしだし', 'かしだしちゅう'].map(normalizeText),
});

const sinceOf = (item) => (finite(item?.statusSince) && item.statusSince > 0 ? item.statusSince : 0);

// 'inUse' | 'lent' | null.
export function itemStatus(item) {
  const s = item?.status;
  return typeof s === 'string' && has(ITEM_STATUS, s) ? s : null;
}

// '使用中' | '貸し出し中' | ''.
export function statusLabel(item) {
  const s = itemStatus(item);
  return s ? ITEM_STATUS[s].label : '';
}

// A day as '11/1' in now's year and '2025/11/1' in any other (local calendar); '' for no date.
export function formatShortDate(ms, now = Date.now()) {
  if (!finite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  const day = `${d.getMonth() + 1}/${d.getDate()}`;
  return d.getFullYear() === new Date(now).getFullYear() ? day : `${d.getFullYear()}/${day}`;
}

// What goes with the label: '11/1から' (使用中); '田中さん・11/1から', '11/1から' or '田中さん' (貸し出し中); '' otherwise.
export function statusDetail(item, now = Date.now()) {
  const s = itemStatus(item);
  if (!s) return '';
  const parts = [];
  const who = s === 'lent' ? textOf(item.lentTo).trim() : '';
  if (who) parts.push(who);
  const day = formatShortDate(sinceOf(item), now);
  if (day) parts.push(`${day}から`);
  return parts.join('・');
}

// The mark as one line: '使用中・11/1から', '貸し出し中・田中さん・11/1から', '貸し出し中'; '' for しまってある.
export function statusText(item, now = Date.now()) {
  const label = statusLabel(item);
  if (!label) return '';
  const detail = statusDetail(item, now);
  return detail ? `${label}・${detail}` : label;
}

// [] or what is wrong (Japanese), first failing first. `since`: ms of the 貸した日 (required while lent) or of marking.
export function validateStatus({ status = null, lentTo = '', since = null } = {}, now = Date.now()) {
  const errors = [];
  if (status != null && !(typeof status === 'string' && has(ITEM_STATUS, status))) errors.push('状態が正しくありません');
  if (textLength(textOf(lentTo).trim()) > LIMITS.lentToMax) errors.push(`相手の名前は${LIMITS.lentToMax}文字以内にしてください`);
  if (status === 'lent' && !(finite(since) && since > 0)) errors.push('貸した日を入力してください');
  const today = new Date(now);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).getTime();
  if (finite(since) && since >= tomorrow) errors.push('貸した日は今日までの日付にしてください');
  return errors;
}

// 出ている物: the marked things, the oldest mark first (unknown dates last), then by name. A new array.
export function outItems(items) {
  const marked = (Array.isArray(items) ? items : []).filter((it) => itemStatus(it));
  return marked.sort((a, b) => {
    const sa = sinceOf(a);
    const sb = sinceOf(b);
    if (!sa !== !sb) return sa ? -1 : 1;
    return sa - sb || compareJa(a.name, b.name);
  });
}

// ----------------------------------------------------------------------------------- validation

const DIM_FIELDS = [['width', '幅'], ['depth', '奥行き'], ['height', '高さ']];

export function validateFurniture(f) {
  if (!f || typeof f !== 'object') return ['家具のデータが正しくありません'];
  const errors = [];
  const name = typeof f.name === 'string' ? f.name.trim() : '';
  if (!name) errors.push('名前を入力してください');
  else if (textLength(name) > LIMITS.nameMax) errors.push(`名前は${LIMITS.nameMax}文字以内にしてください`);
  const dimsOk = checkDims(f, errors);
  for (const [key, label] of [['x', '位置（X）'], ['z', '位置（Z）'], ['rotation', '向き']]) {
    if (f[key] != null && !finite(f[key])) errors.push(`${label}の値が正しくありません`);
  }
  if (f.color != null && !/^#[0-9a-f]{6}$/i.test(String(f.color))) errors.push('色の値が正しくありません');
  checkLayout(f, errors, dimsOk);
  return [...new Set(errors)];
}

// Only the size and layout problems (the ones a desk part change can cause).
function shapeErrors(f) {
  const errors = [];
  checkLayout(f, errors, checkDims(f, errors));
  return [...new Set(errors)];
}

// A partFurniture() view is as big as its part, whatever that is; the piece's own size is checked on the piece.
function checkDims(f, errors) {
  const view = !!ownFrame(f);
  let ok = true;
  for (const [key, label] of DIM_FIELDS) {
    const v = f[key];
    if (!finite(v) || (view && v < 0)) { errors.push(`${label}を数字で入力してください`); ok = false; }
    else if (!view && (v < LIMITS.dimMin || v > LIMITS.dimMax)) {
      errors.push(`${label}は${LIMITS.dimMin}〜${LIMITS.dimMax}cmの範囲で入力してください`);
      ok = false;
    }
  }
  return ok;
}

// Rows, cells and ids of every part (a parts desk's blocks, a bed's 宮棚 and a vanity's mirror cabinet too), and ≥ 1
// storage cell over all of them. A view checks its own part only: the storage may be in another part of the piece
// (天板下 is often only knee space), so that rule is left to the whole piece. The 3 cm minimum allows for rounding
// (part boxes are sums of sizes). A bed that can have a 宮棚 holds that one block and no desk part, and a vanity its
// mirror cabinet and nothing else; a 宮棚 or a mirror cabinet anywhere else is refused.
function checkLayout(f, errors, dimsOk) {
  const ids = new Set();
  let storage = 0;
  let layoutOk = true;
  const checkRows = (rows, noRows) => {
    if (!Array.isArray(rows) || !rows.length) { errors.push(noRows); layoutOk = false; return; }
    if (rows.length > LIMITS.maxRows) errors.push(`段は${LIMITS.maxRows}段までにしてください`);
    for (const row of rows) {
      const cells = row?.cells;
      if (!Array.isArray(cells) || !cells.length) { errors.push('区画のない段があります'); layoutOk = false; continue; }
      if (cells.length > LIMITS.maxCols) errors.push(`1つの段の区画は${LIMITS.maxCols}つまでにしてください`);
      if (!finite(row.h) || row.h <= 0) { errors.push('段の高さの値が正しくありません'); layoutOk = false; }
      for (const c of cells) {
        if (!c || typeof c !== 'object') { errors.push('区画のデータが正しくありません'); layoutOk = false; continue; }
        if (!has(CELL_KINDS, c.kind)) { errors.push('区画の種類が正しくありません'); layoutOk = false; }
        else if (c.kind !== 'void') storage += 1;
        if (!finite(c.w) || c.w <= 0) { errors.push('区画の幅の値が正しくありません'); layoutOk = false; }
        if (!validCellId(c.id) || ids.has(c.id)) {
          errors.push('区画のIDが正しくありません');
          layoutOk = false;
        }
        ids.add(c.id);
        if (c.label != null && String(c.label).length > LIMITS.labelMax) {
          errors.push(`区画の名前は${LIMITS.labelMax}文字以内にしてください`);
        }
      }
    }
  };
  checkRows(f.layout?.rows, '段を1つ以上作ってください');
  const desk = isPartsDesk(f);
  const bed = !desk && takesMiya(f) && Array.isArray(f.layout?.blocks) && !ownFrame(f);
  const vanity = !desk && !bed && styleOf(f) === 'vanity' && Array.isArray(f.layout?.blocks) && !ownFrame(f);
  if (desk || bed || vanity) {
    const blocks = f.layout.blocks;
    if (blocks.length > LIMITS.maxBlocks) errors.push(`部品は${LIMITS.maxBlocks}つまでにしてください`);
    const slots = new Set();
    const blockIds = new Set();
    for (const b of blocks) {
      if (!b || typeof b !== 'object' || !has(PART_ROLES, b.role)) {
        errors.push('部品の種類が正しくありません');
        layoutOk = false;
        continue;
      }
      const own = bed ? 'miya' : vanity ? 'mirrorcab' : null;
      const special = b.role === 'miya' || b.role === 'mirrorcab' ? b.role : null;
      if (special !== own) {                           // a desk part on a bed or vanity; a 宮棚 or a cabinet elsewhere
        errors.push(own ? '部品の種類が正しくありません' : special === 'miya' ? MIYA_REFUSED : MIRRORCAB_REFUSED);
        layoutOk = false;
        continue;
      }
      const sided = PART_ROLES[b.role].sided;
      if (sided ? b.side !== 'left' && b.side !== 'right' : b.side != null) {
        errors.push('部品の左右の指定が正しくありません');
        layoutOk = false;
      }
      const slot = partSlot(b.role, b.side);
      if (slots.has(slot)) { errors.push('同じ部品が2つあります'); layoutOk = false; }
      slots.add(slot);
      if (!validBlockId(b.id) || blockIds.has(b.id)) { errors.push('部品のIDが正しくありません'); layoutOk = false; }
      blockIds.add(b.id);
      if (['w', 'd', 'h'].some((k) => b[k] != null && !(finite(b[k]) && b[k] > 0))) {
        errors.push('部品の大きさの値が正しくありません');
        layoutOk = false;
      }
      checkRows(b.rows, '段のない部品があります');
      if (b.role === 'miya' && Array.isArray(b.rows) && b.rows.length) {
        // One shelf (or なし) across the headboard: the 宮棚 has no rows or cells to edit.
        const cells = b.rows[0]?.cells;
        if (b.rows.length !== 1 || !Array.isArray(cells) || cells.length !== 1) {
          errors.push('宮棚の段と区画は1つずつにしてください');
          layoutOk = false;
        } else if (has(CELL_KINDS, cells[0]?.kind) && !KIND_OFFERS.miya.includes(cells[0].kind)) {
          errors.push('区画の種類が正しくありません');
          layoutOk = false;
        }
      }
    }
    const sizes = f.layout.desk;
    if (desk && sizes != null && (typeof sizes !== 'object' || Object.values(sizes).some((v) => !finite(v)))) {
      errors.push('天板の高さや本体の奥行きの値が正しくありません');
    }
  } else if (Array.isArray(f.layout?.blocks) && !ownFrame(f)
    && f.layout.blocks.some((b) => b?.role === 'miya' || b?.role === 'mirrorcab')) {
    errors.push(f.layout.blocks.some((b) => b?.role === 'miya') ? MIYA_REFUSED : MIRRORCAB_REFUSED);
    layoutOk = false;
  }
  if (layoutOk && storage === 0 && !ownFrame(f)) {
    errors.push('引き出しや棚など、物をしまえる区画を1つ以上作ってください');
    layoutOk = false;
  }
  if (dimsOk && layoutOk) {
    const min = LIMITS.minCell - EPS;
    const tiny = storageCells(f).some((c) => c.x1 - c.x0 < min || c.y1 - c.y0 < min);
    if (tiny) errors.push('区画が小さすぎます。段や区画を減らすか、家具を大きくしてください');
  }
}

export function validateRoom(room) {
  if (!room || typeof room !== 'object') return ['部屋のデータが正しくありません'];
  const errors = [];
  const name = typeof room.name === 'string' ? room.name.trim() : '';
  if (!name) errors.push('部屋の名前を入力してください');
  else if (textLength(name) > LIMITS.nameMax) errors.push(`部屋の名前は${LIMITS.nameMax}文字以内にしてください`);
  for (const [key, label, lo, hi] of [
    ['width', '横幅', LIMITS.roomMin, LIMITS.roomMax],
    ['depth', '奥行き', LIMITS.roomMin, LIMITS.roomMax],
    ['height', '天井の高さ', LIMITS.roomHeightMin, LIMITS.roomHeightMax],
  ]) {
    const v = room[key];
    if (!finite(v)) errors.push(`${label}を数字で入力してください`);
    else if (v < lo || v > hi) errors.push(`${label}は${lo}〜${hi}cmの範囲で入力してください`);
  }
  if (room.floor != null && !has(FLOORS, room.floor)) errors.push('床の種類が正しくありません');
  if (room.wall != null && !/^#[0-9a-f]{6}$/i.test(String(room.wall))) errors.push('壁の色の値が正しくありません');
  if (has(room, 'outline')) {
    const problem = outlineProblem(room.outline);
    if (problem) errors.push(problem);
  }
  if (room.slopes != null && !errors.length) {
    if (!Array.isArray(room.slopes)) errors.push('斜めの天井のデータが正しくありません');
    else {
      const walls = new Set();
      // the bound slopeProblem keeps (low ≤ floor(height − 1)), told as the height's fault
      const need = slopeHeightMin(room.slopes);
      if (room.height < need) {
        const low = Math.max(...room.slopes.map((v) => +v?.low).filter(finite));
        errors.push(`斜めの天井の壁ぎわの高さが${formatCm(low)}cmなので、天井の高さは${formatCm(need)}cm以上にしてください`);
      } else {
        for (const v of room.slopes) {
          const problem = walls.has(v?.wall) ? '1つの壁に斜めの天井は1つまでです' : slopeProblem(room, v);
          walls.add(v?.wall);
          if (problem) {
            errors.push(problem);
            break;
          }
        }
      }
    }
  }
  if (room.cornerHeights != null && !errors.length) {
    if (!Array.isArray(room.cornerHeights)) errors.push('角の高さのデータが正しくありません');
    else {
      const need = cornerHeightMin(room.cornerHeights);
      if (room.height < need) {
        const hi = Math.max(...room.cornerHeights.map((v) => +v?.height).filter(finite));
        errors.push(`角の高さが${formatCm(hi)}cmなので、天井の高さは${formatCm(need)}cm以上にしてください`);
      } else {
        const seen = new Set();
        for (const v of room.cornerHeights) {
          const problem = seen.has(v?.corner) ? '1つの角に高さは1つまでです' : cornerHeightProblem(room, v?.corner, v?.height);
          seen.add(v?.corner);
          if (problem) {
            errors.push(problem);
            break;
          }
        }
      }
    }
  }
  if (room.drops != null && !errors.length) {
    if (!Array.isArray(room.drops) || room.drops.length > DROP_LIMITS.max) errors.push('下がり天井のデータが正しくありません');
    else {
      const need = dropHeightMin(room.drops);
      if (room.height < need) {
        const low = Math.max(...room.drops.map((v) => +v?.low).filter(finite));
        errors.push(`下がり天井の下の高さが${formatCm(low)}cmなので、天井の高さは${formatCm(need)}cm以上にしてください`);
      } else {
        const ids = new Set();
        for (const v of room.drops) {
          const problem = ids.has(v?.id) ? '下がり天井のデータが正しくありません' : dropProblem(room, v);
          ids.add(v?.id);
          if (problem) {
            errors.push(problem);
            break;
          }
        }
      }
    }
  }
  return errors;
}

export function validateItem(item) {
  const errors = [];
  const name = typeof item?.name === 'string' ? item.name.trim() : '';
  if (!name) errors.push('名前を入力してください');
  else if (textLength(name) > LIMITS.itemNameMax) errors.push(`名前は${LIMITS.itemNameMax}文字以内にしてください`);
  const note = item?.note == null ? '' : String(item.note);
  if (textLength(note.trim()) > LIMITS.noteMax) errors.push(`メモは${LIMITS.noteMax}文字以内にしてください`);
  return errors;
}

// ------------------------------------------------------------------------------- stored records

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const textOf = (v) => (typeof v === 'string' ? v : finite(v) ? String(v) : '');

// How many characters people see in a text, as the 文字 of a limit counts them: an emoji (even one joined from
// several, or a flag) or a letter with a combining mark is one. Code points where Intl.Segmenter is missing.
const graphemes = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('ja', { granularity: 'grapheme' }) : null;
export function textLength(value) {
  const s = textOf(value);
  if (!s) return 0;
  if (!graphemes) return [...s].length;
  let n = 0;
  for (const _ of graphemes.segment(s)) n += 1; // eslint-disable-line no-unused-vars
  return n;
}
// The first `n` of those characters (an emoji is never cut in two).
export function textStart(value, n) {
  const s = textOf(value);
  if (!graphemes) return [...s].slice(0, n).join('');
  let out = '';
  let k = 0;
  for (const { segment } of graphemes.segment(s)) {
    if (k >= n) break;
    out += segment;
    k += 1;
  }
  return out;
}
const refOf = (v) => (typeof v === 'string' && v ? v : null);
const timeOf = (v) => (finite(v) ? v : 0);
function numberOf(v, fallback, lo = -Infinity, hi = Infinity) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? clamp(n, lo, hi) : fallback;
}

// Fields only a partFurniture() view has; on a stored piece or template they would turn it into a one-part view.
const VIEW_FIELDS = ['frame', 'partKey', 'partName', 'partRole', 'partSide'];

// Repairs a document as stored (another app version, a half-finished write or a hand edit could leave anything
// there) so every screen can show it: text is text, sizes are numbers inside LIMITS, references are ids or null,
// a piece or template never carries a view's fields. Other fields, the layout included (geometry and the editor
// repair it themselves), are kept as they are.
export function normalizeRecord(collection, data) {
  const d = data !== null && typeof data === 'object' && !Array.isArray(data) ? { ...data } : {};
  if (collection === 'rooms') {
    const def = defaultRoom();
    d.name = textOf(d.name);
    d.width = numberOf(d.width, def.width, LIMITS.roomMin, LIMITS.roomMax);
    d.depth = numberOf(d.depth, def.depth, LIMITS.roomMin, LIMITS.roomMax);
    const outline = normalizeOutline(d.outline);
    if (outline) {
      const b = outlineBounds(outline);
      Object.assign(d, { outline, width: round6(b.x1 - b.x0), depth: round6(b.z1 - b.z0) });
    } else delete d.outline;
    // Doors and windows: the entries that have the form (js/openings.js); a room without any has no list.
    const openings = normalizeOpenings(d.openings);
    if (openings.length) d.openings = openings;
    else delete d.openings;
    d.height = numberOf(d.height, def.height, LIMITS.roomHeightMin, LIMITS.roomHeightMax);
    const slopes = normalizeSlopes(d.slopes, roomOutline(d));
    if (slopes) d.slopes = slopes;
    else delete d.slopes;
    const cornerHeights = normalizeCornerHeights(d.cornerHeights, roomOutline(d));
    if (cornerHeights) d.cornerHeights = cornerHeights;
    else delete d.cornerHeights;
    const drops = normalizeDrops(d.drops);
    if (drops) d.drops = drops;
    else delete d.drops;
    if (!has(FLOORS, d.floor)) d.floor = def.floor;
    if (!HEX_COLOR.test(String(d.wall ?? ''))) d.wall = def.wall;
    d.order = numberOf(d.order, 0);
  } else if (collection === 'furniture') {
    const type = has(PRESETS, d.type) ? d.type : 'custom';
    const def = PRESETS[type].defaults;
    d.type = type;
    d.name = textOf(d.name);
    d.roomId = refOf(d.roomId);
    d.restsOn = refOf(d.restsOn);
    d.restsIn = d.restsOn ? refOf(d.restsIn) : null;
    d.x = numberOf(d.x, 0);
    d.y = numberOf(d.y, 0, 0, LIMITS.roomHeightMax);
    d.z = numberOf(d.z, 0);
    d.rotation = normalizeDeg(numberOf(d.rotation, 0));
    for (const k of ['width', 'depth', 'height']) d[k] = numberOf(d[k], def[k], LIMITS.dimMin, LIMITS.dimMax);
    if (!HEX_COLOR.test(String(d.color ?? ''))) d.color = def.color;
    for (const k of VIEW_FIELDS) delete d[k];
  } else if (collection === 'templates') {
    // Like furniture, without a place (SPEC §13.4).
    const type = has(PRESETS, d.type) ? d.type : 'custom';
    const def = PRESETS[type].defaults;
    d.type = type;
    d.name = textOf(d.name);
    for (const k of ['width', 'depth', 'height']) d[k] = numberOf(d[k], def[k], LIMITS.dimMin, LIMITS.dimMax);
    if (!HEX_COLOR.test(String(d.color ?? ''))) d.color = def.color;
    for (const k of VIEW_FIELDS) delete d[k];
  } else if (collection === 'items') {
    d.name = textOf(d.name);
    d.note = textOf(d.note);
    d.roomId = refOf(d.roomId);
    d.furnitureId = refOf(d.furnitureId);
    d.cellId = refOf(d.cellId);
    // A photo is an asset id; anything path-like is not one.
    d.photo = typeof d.photo === 'string' && /^[\w-][\w.-]{0,199}$/.test(d.photo) ? d.photo : null;
    // 使用中 / 貸し出し中: the person only while lent, a date only while marked (older records: しまってある).
    d.status = itemStatus(d);
    d.lentTo = d.status === 'lent' ? textOf(d.lentTo) : '';
    d.statusSince = d.status ? timeOf(d.statusSince) : 0;
  }
  d.createdAt = timeOf(d.createdAt);
  d.updatedAt = timeOf(d.updatedAt);
  return d;
}

// ------------------------------------------------------------------------- マイ家具 (SPEC §13.4)

// Fields that tie a piece to one room and place (placement included); a template keeps everything else.
const PLACE_FIELDS = ['id', 'roomId', 'x', 'y', 'z', 'rotation', 'restsOn', 'restsIn', 'sample', 'createdAt', 'updatedAt'];

// A template (templates/{id}: name, type, size, colour, layout) from a piece; the layout keeps its cell ids.
export function templateFromFurniture(f) {
  const src = f && typeof f === 'object' ? f : {};
  const t = {};
  for (const [k, v] of Object.entries(src)) {
    if (PLACE_FIELDS.includes(k) || VIEW_FIELDS.includes(k) || k === 'layout' || v === undefined) continue;
    try { t[k] = v !== null && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v; } catch { /* not data: dropped */ }
  }
  t.layout = normalizeLayout(src.layout);
  return t;
}

// New furniture data (no id, like createFurniture) from a template, with fresh cell ids.
export function furnitureFromTemplate(t, overrides = {}) {
  const { name, type, width, depth, height, color, layout, ...more } = templateFromFurniture(normalizeRecord('templates', t));
  const extra = { ...(overrides || {}) };
  if (extra.layout) extra.layout = normalizeLayout(extra.layout);
  return {
    roomId: null, name: name.trim() || PRESETS[type].defaults.name, type, x: 0, z: 0, rotation: 0,
    ...(isWallPiece(type) ? { y: wallY(type) } : {}),     // a template keeps no y: a wall piece hangs where new ones do
    width, depth, height, color, layout: cloneLayoutWithNewIds(layout),
    ...more, ...extra,
  };
}

// ------------------------------------------------------------------- layout editing (immutable)
// Every helper returns a NEW normalized layout and never mutates its input (store records are frozen).
// Existing cell ids are kept; new cells get fresh ids unique within the layout.

// Repairs a layout: drops empty rows, fixes kinds/weights, re-mints missing or duplicate ids. A parts desk's
// `blocks` are repaired too (unknown roles or sides and second blocks of a slot dropped, part order, ≥ 1 row each,
// sizes clamped) and so is `desk` (finite numbers only); cell ids are unique across all parts, later duplicates
// (main rows first, then the parts in order) get new ids. A layout without `blocks` stays without.
export function normalizeLayout(layout) {
  const src = layout && typeof layout === 'object' ? layout : {};
  const blocks = Array.isArray(src.blocks) ? src.blocks : null;
  const taken = new Set();
  for (const rows of [src.rows, ...(blocks ?? []).map((b) => b?.rows)]) {
    for (const r of Array.isArray(rows) ? rows : []) {
      for (const c of Array.isArray(r?.cells) ? r.cells : []) if (validCellId(c?.id)) taken.add(c.id);
    }
  }
  const used = new Set();
  const rows = normalizeRows(src.rows, taken, used);
  if (!rows.length) rows.push({ h: 1, cells: [{ id: mintCellId(taken), kind: 'shelf', w: 1 }] });
  const out = { ...src, rows };
  if ('blocks' in out) {
    if (blocks) out.blocks = normalizeBlocks(blocks, taken, used);
    else delete out.blocks;
  }
  if ('desk' in out) {
    const desk = normalizeDesk(out.desk);
    if (desk) out.desk = desk;
    else delete out.desk;
  }
  return out;
}

// Rows as normalizeLayout keeps them; `taken` holds every id in use (new ids avoid them), `used` the ids kept so far.
function normalizeRows(srcRows, taken, used) {
  const rows = [];
  for (const r of Array.isArray(srcRows) ? srcRows : []) {
    const cells = [];
    for (const c of Array.isArray(r?.cells) ? r.cells : []) {
      if (!c || typeof c !== 'object') continue;
      const id = validCellId(c.id) && !used.has(c.id) ? c.id : mintCellId(taken);
      used.add(id);
      const cell = { ...c, id, kind: kindOf(c.kind), w: weightOf(c.w) };
      const label = typeof c.label === 'string' ? c.label.trim().slice(0, LIMITS.labelMax) : '';
      if (label) cell.label = label;
      else delete cell.label;
      cells.push(cell);
    }
    if (cells.length) rows.push({ ...r, h: weightOf(r.h), cells });
  }
  return rows;
}

function normalizeBlocks(src, taken, used) {
  const picked = [];
  const slots = new Set();
  for (const b of src) {
    if (!b || typeof b !== 'object' || Array.isArray(b) || !has(PART_ROLES, b.role)) continue;
    if (PART_ROLES[b.role].sided && b.side !== 'left' && b.side !== 'right') continue;
    const slot = partSlot(b.role, b.side);
    if (slots.has(slot)) continue;
    slots.add(slot);
    picked.push({ b, order: PART_ORDER.indexOf(slot) });
  }
  picked.sort((x, y) => x.order - y.order);
  const blockIds = new Set(picked.map(({ b }) => b.id).filter(validBlockId));
  const kept = new Set();
  return picked.map(({ b }) => {
    const block = { id: null, ...b };
    block.id = validBlockId(b.id) && !kept.has(b.id) ? b.id : mintBlockId(blockIds);
    kept.add(block.id);
    if (!PART_ROLES[b.role].sided) delete block.side;
    for (const k of ['w', 'd', 'h']) {
      if (!(k in block)) continue;
      const v = sizeOf(block[k]);
      if (v == null) delete block[k];
      else block[k] = clamp(v, LIMITS.dimMin, LIMITS.dimMax);
    }
    const rows = normalizeRows(b.rows, taken, used);
    if (!rows.length) rows.push({ h: 1, cells: [{ id: mintCellId(taken), kind: PART_ROLES[b.role].kind, w: 1 }] });
    block.rows = rows;
    return block;
  });
}

function normalizeDesk(desk) {
  if (!desk || typeof desk !== 'object' || Array.isArray(desk)) return null;
  const out = {};
  for (const [k, v] of Object.entries(desk)) {
    const n = numOf(v);
    if (n != null) out[k] = n;
  }
  return Object.keys(out).length ? out : null;
}

// Every cell id of a normalized layout, all parts included (new ids must avoid all of them).
function idsOf(layout) {
  const s = new Set();
  for (const r of layout.rows) for (const c of r.cells) s.add(c.id);
  for (const b of layout.blocks ?? []) for (const r of b.rows) for (const c of r.cells) s.add(c.id);
  return s;
}

function findCellRef(rows, cellId) {
  for (const row of rows) {
    const cell = row.cells.find((c) => c.id === cellId);
    if (cell) return { row, cell };
  }
  return null;
}

// All cell ids of a layout, top row first, then those of each desk part in part order.
export function layoutCellIds(layout) {
  const ids = layoutRows(layout).flatMap((r) => r.cells.map((c) => c.id));
  for (const b of layoutBlocks(layout)) for (const r of b.rows) for (const c of r.cells) ids.push(c.id);
  return ids;
}

// Ids present in `before` but gone from `after` (items there would become 場所が未設定).
export function removedCellIds(before, after) {
  const keep = new Set(layoutCellIds(after));
  return layoutCellIds(before).filter((id) => !keep.has(id));
}

// The kind shared by every cell of a row, or 'mixed'.
export function rowKind(row) {
  const kinds = new Set((row?.cells || []).map((c) => kindOf(c?.kind)));
  return kinds.size === 1 ? [...kinds][0] : 'mixed';
}

// Adds rows at the bottom (copying the bottom row's kinds/widths) or drops rows from the bottom.
export function setRowCount(layout, n) {
  const next = normalizeLayout(layout);
  const target = clampInt(n, 1, LIMITS.maxRows);
  const taken = idsOf(next);
  while (next.rows.length > target) next.rows.pop();
  while (next.rows.length < target) {
    const last = next.rows[next.rows.length - 1];
    next.rows.push({ h: last.h, cells: last.cells.map((c) => ({ id: mintCellId(taken), kind: c.kind, w: c.w })) });
  }
  return next;
}

// Sets how many cells a row has; new cells copy the row's last cell kind and width.
export function setRowColumns(layout, rowIdx, n) {
  const next = normalizeLayout(layout);
  const row = next.rows[rowIdx];
  if (!row) return next;
  const target = clampInt(n, 1, LIMITS.maxCols);
  const taken = idsOf(next);
  while (row.cells.length > target) row.cells.pop();
  while (row.cells.length < target) {
    const last = row.cells[row.cells.length - 1];
    row.cells.push({ id: mintCellId(taken), kind: last.kind, w: last.w });
  }
  return next;
}

// Alias kept for the name used in SPEC §4.
export const setRowCells = setRowColumns;

// Gives every cell in a row the same kind.
export function setRowKind(layout, rowIdx, kind) {
  const next = normalizeLayout(layout);
  const row = next.rows[rowIdx];
  if (row && has(CELL_KINDS, kind)) for (const c of row.cells) c.kind = kind;
  return next;
}

// Changes one cell's kind.
export function setCellKind(layout, cellId, kind) {
  const next = normalizeLayout(layout);
  const ref = findCellRef(next.rows, cellId);
  if (ref && has(CELL_KINDS, kind)) ref.cell.kind = kind;
  return next;
}

// Sets a cell's custom label; an empty string returns it to the automatic label.
export function setCellLabel(layout, cellId, label) {
  const next = normalizeLayout(layout);
  const ref = findCellRef(next.rows, cellId);
  if (ref) {
    const text = String(label ?? '').trim().slice(0, LIMITS.labelMax);
    if (text) ref.cell.label = text;
    else delete ref.cell.label;
  }
  return next;
}

// Sets a row's relative height weight (clamped to LIMITS.weightMin..weightMax).
export function setRowHeight(layout, rowIdx, h) {
  const next = normalizeLayout(layout);
  if (next.rows[rowIdx]) next.rows[rowIdx].h = clampWeight(h);
  return next;
}

// Sets a cell's relative width weight within its row.
export function setCellWidth(layout, cellId, w) {
  const next = normalizeLayout(layout);
  const ref = findCellRef(next.rows, cellId);
  if (ref) ref.cell.w = clampWeight(w);
  return next;
}

// Moves a row to another position (indices are clamped).
export function moveRow(layout, from, to) {
  const next = normalizeLayout(layout);
  const n = next.rows.length;
  if (!Number.isInteger(from) || from < 0 || from >= n) return next;
  const target = clampInt(to, 0, n - 1);
  const [row] = next.rows.splice(from, 1);
  next.rows.splice(target, 0, row);
  return next;
}

// Removes a row; the last remaining row is kept.
export function removeRow(layout, rowIdx) {
  const next = normalizeLayout(layout);
  if (next.rows.length > 1 && next.rows[rowIdx]) next.rows.splice(rowIdx, 1);
  return next;
}

// Inserts a row at `atIdx` (0 = top). Template: { kinds:[…] } or { kind, cols }, optional h / w:[…];
// without one it copies the structure of the row currently at that position (or the bottom row).
export function insertRow(layout, atIdx, template) {
  const next = normalizeLayout(layout);
  if (next.rows.length >= LIMITS.maxRows) return next;
  const at = clampInt(atIdx ?? next.rows.length, 0, next.rows.length);
  const neighbour = next.rows[Math.min(at, next.rows.length - 1)];
  const explicitKinds = Array.isArray(template?.kinds) && template.kinds.length > 0;
  const copy = !explicitKinds && !(template?.kind || template?.cols);
  let kinds;
  if (explicitKinds) kinds = template.kinds;
  else if (copy) kinds = neighbour.cells.map((c) => c.kind);
  else kinds = Array(clampInt(template.cols ?? 1, 1, LIMITS.maxCols)).fill(template.kind || 'shelf');
  kinds = kinds.slice(0, LIMITS.maxCols).map(kindOf);
  const widths = Array.isArray(template?.w) ? template.w : copy ? neighbour.cells.map((c) => c.w) : [];
  const taken = idsOf(next);
  const row = {
    h: template?.h != null ? clampWeight(template.h) : neighbour.h,
    cells: kinds.map((kind, i) => ({ id: mintCellId(taken), kind, w: clampWeight(widths[i] ?? 1) })),
  };
  next.rows.splice(at, 0, row);
  return next;
}

// Removes one cell; an emptied row disappears unless it is the only row.
export function removeCell(layout, cellId) {
  const next = normalizeLayout(layout);
  const ref = findCellRef(next.rows, cellId);
  if (!ref) return next;
  if (ref.row.cells.length > 1) ref.row.cells.splice(ref.row.cells.indexOf(ref.cell), 1);
  else if (next.rows.length > 1) next.rows.splice(next.rows.indexOf(ref.row), 1);
  return next;
}

// A copy with fresh ids everywhere, desk parts included (duplicates, templates; labels are kept).
export function cloneLayoutWithNewIds(layout) {
  const next = normalizeLayout(layout);
  const taken = new Set();
  const blockIds = new Set();
  for (const r of next.rows) for (const c of r.cells) c.id = mintCellId(taken);
  for (const b of next.blocks ?? []) {
    b.id = mintBlockId(blockIds);
    for (const r of b.rows) for (const c of r.cells) c.id = mintCellId(taken);
  }
  return next;
}

// -------------------------------------------------------------------- desk parts editing (SPEC §13.3)
// All pure: they never mutate their input, keep ids and return normalized layouts.

const CENTER_LABEL = 'センター引き出し';
const DESK_FIXED = 'この机は「段と仕切り」で自由に作られているため、部品の切り替えは使えません。';

// The block of normalized layout `next` that part key `key` of the source `layout` names (furnitureParts /
// computeCells keys): found by its slot, which both sides pick from the same stored block, so a block stored
// without a valid unique id (placeholder key, fresh id once normalized) is still the right one.
function blockOfKey(layout, next, key) {
  const part = layoutBlocks(layout).find((b) => b.key === key);
  return part ? (next.blocks ?? []).find((b) => partSlot(b.role, b.side) === part.slot) ?? null : null;
}

// `{ rows }` of one part ('main' or a part key) of a layout, or null when there is no such part.
export function partLayout(layout, key = 'main') {
  const next = normalizeLayout(layout);
  if (key === 'main') return { rows: next.rows };
  const block = blockOfKey(layout, next, key);
  return block ? { rows: block.rows } : null;
}

// The whole layout with one part's rows replaced; a new id that another part already uses gets a fresh one.
export function withPartLayout(layout, key, part) {
  const next = normalizeLayout(layout);
  const target = key === 'main' ? next : blockOfKey(layout, next, key);
  if (!target) return next;
  const others = new Set();
  for (const p of [next, ...(next.blocks ?? [])]) {
    if (p !== target) for (const r of p.rows) for (const c of r.cells) others.add(c.id);
  }
  const taken = new Set(others);
  for (const r of Array.isArray(part?.rows) ? part.rows : []) {
    for (const c of Array.isArray(r?.cells) ? r.cells : []) if (validCellId(c?.id)) taken.add(c.id);
  }
  const rows = normalizeRows(part?.rows, taken, new Set(others));
  if (!rows.length) {
    const kind = target === next ? 'shelf' : PART_ROLES[target.role].kind;
    rows.push({ h: 1, cells: [{ id: mintCellId(taken), kind, w: 1 }] });
  }
  target.rows = rows;
  return next;
}

// A virtual piece for one part, so the 段と仕切り editor (and computeCells / frameMetrics) can work on it alone:
// its size is the part's box and `frame` its carcass. Write changes back with withPartLayout(f.layout, key, …).
// The view is part-local: validateFurniture checks its rows, cells, ids and 3 cm minimum but not the piece's size
// range or its ≥ 1 storage cell (both belong to the whole piece, checked when it is saved); storageCells(view)
// lists this part's cells only, so item and orphan counts for the piece need the piece itself.
export function partFurniture(f, key = 'main') {
  const part = furnitureParts(f).find((p) => p.key === key);
  if (!part) return null;
  return {
    id: f.id, type: f.type, name: f.name, color: f.color,
    width: part.x1 - part.x0, depth: part.z1 - part.z0, height: part.y1 - part.y0,
    frame: { ...part.m }, partKey: part.key, partName: part.name, partRole: part.role, partSide: part.side,
    layout: { rows: (partLayout(f.layout, key) ?? { rows: part.rows }).rows },
  };
}

// The main part has a センター引き出し when its top row holds storage and is labelled so or is all drawers. A shelf
// or door row put under it in 段と仕切り (it moves up when the drawer is taken off) is not one: センター引き出し off
// leaves it alone and on puts the drawer back above it.
function hasCenter(rows) {
  const top = rows[0];
  if (!top || !top.cells.some((c) => c.kind !== 'void')) return false;
  return top.cells.some((c) => c.label === CENTER_LABEL) || top.cells.every((c) => c.kind === 'drawer');
}

// The kind every cell of a part has, or 'mixed' (a pedestal's kind in deskSummary).
function partKind(rows) {
  const kinds = new Set(rows.flatMap((r) => r.cells.map((c) => c.kind)));
  return kinds.size === 1 ? [...kinds][0] : 'mixed';
}

// What the 部品 section shows (null for anything but a desk). mode: 'parts', 'legacy' (an old grid that the first
// part change converts) or 'fixed' (an old grid that cannot be converted: no parts UI). Sizes are the effective cm
// (rounded to 0.1).
export function deskSummary(f) {
  if (!f || typeof f !== 'object' || styleOf(f) !== 'desk' || ownFrame(f)) return null;
  let desk = f;
  let mode = 'parts';
  if (!isPartsDesk(f)) {
    const layout = convertLegacyDesk(f.layout, f);
    if (!layout) {
      return {
        mode: 'fixed', center: false, topH: dimOf(f.height), mainD: dimOf(f.depth),
        pedestal: { left: null, right: null }, hutch: null, wagon: null, rack: null, wing: null,
      };
    }
    desk = { ...f, layout };
    mode = 'legacy';
  }
  const geo = deskGeometry(desk);
  const find = (role, side) => geo.parts.find((p) => p.role === role && (side === undefined || p.side === side));
  const pedestal = (side) => {
    const p = find('pedestal', side);
    return p ? { kind: partKind(p.rows), n: p.rows.length, w: round1(p.x1 - p.x0) } : null;
  };
  const hutch = find('hutch'), wagon = find('wagon'), rack = find('rack'), wing = find('wing');
  return {
    mode, center: hasCenter(geo.parts[0].rows), topH: round1(geo.topY), mainD: round1(geo.mainD),
    pedestal: { left: pedestal('left'), right: pedestal('right') },
    hutch: hutch ? { n: hutch.rows.length, d: round1(hutch.z1 - hutch.z0) } : null,
    wagon: wagon ? { side: wagon.side, n: wagon.rows.length } : null,
    rack: rack ? { side: rack.side, n: rack.rows.length, w: round1(rack.x1 - rack.x0) } : null,
    wing: wing ? { side: wing.side, w: round1(wing.x1 - wing.x0) } : null,
  };
}

// A legacy desk grid as parts, keeping every cell id, or null when it cannot be expressed that way. Every row must
// have the same number n ∈ {1, 2, 3} of cells: 1 → main only; 2 → an outer column without void cells becomes a
// pedestal on its side (the narrower one when both qualify) and the other stays in main; 3 → both outer columns
// become pedestals around the middle. Row heights, labels and the column's cm width are kept.
// Deliberately stricter than SPEC §13.3 says for n = 3: like n = 2, an outer column with a void cell is no pedestal
// (it would turn knee space into an empty 袖), so such a grid stays legacy ('fixed'). So does a grid whose parts
// would not pass validateFurniture where the grid does: a pedestal's plinth and dividers differ from the grid's, and
// a low row can end up under 3 cm (every part change would then be refused).
export function convertLegacyDesk(layout, f) {
  const src = normalizeLayout(layout);
  if (Array.isArray(src.blocks)) return src;
  const rows = src.rows;
  const n = rows[0].cells.length;
  if (n > 3 || rows.some((r) => r.cells.length !== n)) return null;
  const solid = (ci) => rows.every((r) => r.cells[ci].kind !== 'void');
  const type = styleOf(f) === 'desk' ? f.type : 'desk';
  const grid = { type, width: f?.width, depth: f?.depth, height: f?.height, layout: src };
  const geo = new Map(computeCells(grid).map((c) => [c.id, c.x1 - c.x0]));
  const widthOf = (ci) => round1(rows.reduce((s, r) => s + (geo.get(r.cells[ci].id) ?? 0), 0) / rows.length);
  let sides = [];
  if (n === 2) {
    const ok = [0, 1].filter(solid);
    if (!ok.length) return null;
    const ci = ok.length === 1 ? ok[0] : widthOf(0) < widthOf(1) ? 0 : 1;
    sides = [[ci, ci === 0 ? 'left' : 'right']];
  } else if (n === 3) {
    if (!solid(0) || !solid(2)) return null;
    sides = [[0, 'left'], [2, 'right']];
  }
  const inMain = [0, 1, 2].slice(0, n).find((ci) => !sides.some(([s]) => s === ci));
  const column = (ci) => rows.map((r) => ({ ...r, cells: [{ ...r.cells[ci], w: 1 }] }));
  const blockIds = new Set();
  const out = normalizeLayout({
    ...src,
    rows: column(inMain),
    blocks: sides.map(([ci, side]) => ({ id: mintBlockId(blockIds), role: 'pedestal', side, w: widthOf(ci), rows: column(ci) })),
  });
  const before = new Set(shapeErrors(grid));
  return shapeErrors({ ...grid, layout: out }).some((e) => !before.has(e)) ? null : out;
}

// Default rows of a new part: n rows of `cols` cells of `kind`; heights follow `hs` (its last value repeats).
function newPartRows(kind, n, taken, { cols = 1, hs = [1] } = {}) {
  return Array.from({ length: n }, (_, i) => ({
    h: hs[Math.min(i, hs.length - 1)],
    cells: Array.from({ length: cols }, () => ({ id: mintCellId(taken), kind, w: 1 })),
  }));
}

// Drops bottom rows, or adds copies of the bottom row with fresh ids, until there are n.
function setPartRowCount(rows, n, taken) {
  while (rows.length > n) rows.pop();
  while (rows.length < n) {
    const last = rows[rows.length - 1];
    rows.push({ h: last.h, cells: last.cells.map((c) => ({ id: mintCellId(taken), kind: c.kind, w: c.w })) });
  }
}

// Switches a desk part on or off or changes it (SPEC §13.3) → { patch, removed, note, errors }.
// `patch` = { layout, width?, depth?, height? } for actions.updateFurniture (a legacy grid is converted first);
// `removed` = cell ids that disappear; `note` = a short Japanese line when the piece's size changed
// (上棚を付けたので、高さを117cmにしました). A row count or size that would leave a compartment under 3 cm is
// lowered as far as needed; a change that still cannot pass validateFurniture gives patch null and `errors`.
// Pedestal: `{ part: 'pedestal', side, kind?, n?, w? }`: kind null removes it, a kind sets every cell, and a kind
// left out or equal to deskSummary's (the single kind, 'mixed' or 'void') keeps the kinds, e.g. for n or w alone.
// `{ part: 'mirror' }` swaps left and right for every part that has a side (ids and sizes kept).
export function applyDeskPart(f, change) {
  const fail = (errors) => ({ patch: null, removed: [], note: '', errors });
  if (!f || typeof f !== 'object' || styleOf(f) !== 'desk' || ownFrame(f)) return fail(['机の部品は机でだけ使えます']);
  const base = isPartsDesk(f) ? normalizeLayout(f.layout) : convertLegacyDesk(f.layout, f);
  if (!base) return fail([DESK_FIXED]);
  const c = change && typeof change === 'object' ? change : {};
  let res = deskChange(f, base, c);
  if (res.errors) return fail(res.errors);
  let errors = shapeErrors(resultPiece(f, res));
  if (errors.length) {
    const fitted = fitDeskChange(f, base, c);
    if (fitted) {
      res = fitted;
      errors = [];
    }
  }
  if (errors.length) return fail(errors);
  const patch = { layout: res.layout };
  for (const k of ['width', 'depth', 'height']) if (res[k] !== f[k]) patch[k] = res[k];
  const note = c.part === 'wagon' ? wagonNote(c, res.layout) : res.note;
  return { patch, removed: removedCellIds(f.layout, res.layout), note, errors: [] };
}

const resultPiece = (f, res) => ({ ...f, layout: res.layout, width: res.width, depth: res.depth, height: res.height });

const WAGON_SIZES = [['w', '幅'], ['d', '奥行き'], ['h', '高さ']];

// What a desk's wagon may measure (cm, 0.1 cm steps; design 2026-11-05 §2.2) → { w, d, h }: [min, max] each. At most
// what the knee space holds (deskGeometry draws a bigger stored size clamped to it), at least 15 wide, 20 deep and
// tall enough for its `n` rows of 3 cm between its top board and its casters. A knee space too small for that wins.
function wagonRange(geo, n) {
  const knee = kneeSpace(geo.parts.find((p) => p.role === 'main'), geo.underY, geo.mainD);
  const fr = PART_FRAMES.wagon;
  const rows = Math.max(1, n);
  const up = (v) => Math.ceil(v * 10 - 1e-6) / 10;
  const down = (v) => Math.floor(v * 10 + 1e-6) / 10;
  return {
    w: [15, down(knee.room)],
    d: [20, down(knee.depth)],
    h: [up(fr.top + fr.bottom + (rows - 1) * fr.divider + LIMITS.minCell * rows), down(Math.min(knee.top - 2, geo.underY))],
  };
}

// 入る大きさに合わせて、幅を36cmにしました: the wagon sizes of change `c` that were stored other than asked for.
function wagonNote(c, layout) {
  const wagon = (layout.blocks ?? []).find((b) => b.role === 'wagon');
  if (!wagon) return '';
  const words = WAGON_SIZES.filter(([k]) => numOf(c[k]) != null && wagon[k] !== round1(numOf(c[k])))
    .map(([k, label]) => `${label}を${formatCm(wagon[k])}cm`);
  return words.length ? `入る大きさに合わせて、${words.join('、')}にしました` : '';
}

// A wagon size that leaves a drawer under 3 cm (rows of unequal heights, several cells in a row): each size asked for
// is brought back toward one that fits, from the wagon's drawn size (a new wagon: the largest the knee space holds),
// by binary search on 0.1 cm. Its rows are never dropped. → the first result that validates, or null.
function fitWagonSizes(c, geo, ok, knobs) {
  const wagons = geo.parts.filter((p) => p.role === 'wagon');
  const to = c.side !== undefined ? c.side : wagons[0]?.side ?? null;
  const part = wagons.find((p) => p.side === to) ?? wagons[0] ?? null;
  const n = c.n != null ? clampInt(c.n, 1, LIMITS.partRowsMax) : part ? part.rows.length : 3;
  const range = wagonRange(geo, n);
  const fit = (k, v) => clamp(round1(v), range[k][0], range[k][1]);
  const target = Object.fromEntries(knobs.map((k) => [k, fit(k, numOf(c[k]))]));
  const drawn = part && { w: part.x1 - part.x0, d: part.z1 - part.z0, h: part.y1 - part.y0 };
  const largest = { w: range.w[1], d: range.d[1], h: range.h[1] };
  for (const anchor of [drawn, largest]) {
    if (!anchor) continue;
    const from = Object.fromEntries(knobs.map((k) => [k, fit(k, anchor[k])]));
    const at = (t) => ({ ...c, ...Object.fromEntries(knobs.map((k) => [k, round1(from[k] + (target[k] - from[k]) * t)])) });
    let best = ok(at(0));
    if (!best) continue;
    let lo = 0, hi = 1;
    for (let i = 0; i < 20; i += 1) {
      const mid = (lo + hi) / 2;
      const r = ok(at(mid));
      if (r) { lo = mid; best = r; } else hi = mid;
    }
    return best;
  }
  return null;
}

// One part change on a parts layout → { layout, width, depth, height, note } or { errors } for a bad request.
function deskChange(f, base, c) {
  // A working copy of what a change may touch (rows, cells, blocks, desk); any other value is shared as it is
  // (normalizeLayout keeps unknown fields, which need not be JSON: cycles, BigInt …).
  const copyRows = (rows) => rows.map((r) => ({ ...r, cells: r.cells.map((x) => ({ ...x })) }));
  const L = { ...base, rows: copyRows(base.rows), blocks: base.blocks.map((b) => ({ ...b, rows: copyRows(b.rows) })) };
  if (base.desk) L.desk = { ...base.desk };
  const blocks = L.blocks;
  const desk = (L.desk ??= {});
  const taken = new Set(layoutCellIds(L));
  const blockIds = new Set(blocks.map((b) => b.id));
  const geo = deskGeometry({ ...f, layout: base });
  const boxOf = (b) => geo.parts.find((p) => p.key === b.id);
  const find = (role, side) => blocks.find((b) => b.role === role && (side === undefined || b.side === side)) ?? null;
  const drop = (b) => blocks.splice(blocks.indexOf(b), 1);
  const add = (b) => {
    const block = { id: mintBlockId(blockIds), ...b };
    blocks.push(block);
    return block;
  };
  const W0 = dimOf(f.width), D0 = dimOf(f.depth), H0 = dimOf(f.height);
  let W = W0, D = D0, H = H0;
  let cause = '';
  const n = c.n == null ? null : clampInt(c.n, 1, LIMITS.partRowsMax);
  const cm = (v) => (v == null ? null : numOf(v));
  const side = c.side;
  const sided = (s) => s === 'left' || s === 'right';
  switch (c.part) {
    case 'center': {
      if (c.on == null) break;
      const on = !!c.on;
      if (on && !hasCenter(L.rows)) {
        L.rows.unshift({ h: 0.18, cells: [{ id: mintCellId(taken), kind: 'drawer', w: 1, label: CENTER_LABEL }] });
      } else if (!on && hasCenter(L.rows)) {
        L.rows.shift();
        if (!L.rows.length) L.rows.push({ h: 0.82, cells: [{ id: mintCellId(taken), kind: 'void', w: 1 }] });
      }
      break;
    }
    case 'pedestal': {
      if (!sided(side)) return { errors: ['袖の左右を選んでください'] };
      let b = find('pedestal', side);
      if (c.kind === null) {
        if (b) drop(b);
        break;
      }
      // `kind` left out, or the kind deskSummary shows for this pedestal ('mixed', 'void' …), keeps every cell's kind
      // (a 段数 or 幅 change sends what the select shows).
      const kind = c.kind === undefined || (b && c.kind === partKind(b.rows)) ? null : c.kind;
      if (kind != null && (!has(CELL_KINDS, kind) || kind === 'void')) return { errors: ['袖の種類が正しくありません'] };
      const wing = find('wing', side);
      if (wing) { // the editor never puts a pedestal on the wing's side
        drop(wing);
        D = geo.mainD;
        delete desk.mainD;
        cause = 'L字を外した';
      }
      if (!b) b = add({ role: 'pedestal', side, rows: newPartRows(kind ?? 'drawer', n ?? 3, taken, { hs: [1, 1, 1.3] }) });
      else {
        if (kind) for (const r of b.rows) for (const x of r.cells) x.kind = kind;
        if (n != null) setPartRowCount(b.rows, n, taken);
      }
      const w = cm(c.w);
      if (w != null) b.w = round1(clamp(w, 20, (geo.dx1 - geo.dx0) * 0.45));
      break;
    }
    case 'hutch': {
      let b = find('hutch');
      const on = c.on == null ? !!b : !!c.on;
      if (!on) {
        if (!b) break;
        drop(b);
        cause = '上棚を外した';
        if (!find('rack')) {
          H = geo.topY;
          delete desk.topH;
        }
        break;
      }
      if (!b) {
        if (!find('rack')) {
          desk.topH = H;
          H += 45;
        } else {
          desk.topH = geo.topY;
          if (H - geo.topY < 20) H = geo.topY + 45;
        }
        b = add({ role: 'hutch', rows: newPartRows('shelf', n ?? 1, taken, { cols: 2 }) });
        cause = '上棚を付けた';
      } else if (n != null) setPartRowCount(b.rows, n, taken);
      const d = cm(c.d);
      if (d != null) b.d = round1(clamp(d, 10, geo.mainD - 10));
      break;
    }
    case 'wagon': {
      const wagons = blocks.filter((b) => b.role === 'wagon');
      const to = side !== undefined ? side : wagons[0]?.side ?? null;
      if (to == null) {
        for (const b of wagons) drop(b);
        break;
      }
      if (!sided(to)) return { errors: ['ワゴンの左右を選んでください'] };
      const keep = wagons.find((b) => b.side === to) ?? wagons[0] ?? null;
      for (const b of wagons) if (b !== keep) drop(b);
      const wagon = keep ?? add({ role: 'wagon', side: to, rows: newPartRows('drawer', n ?? 3, taken) });
      if (keep) {
        keep.side = to;
        if (n != null) setPartRowCount(keep.rows, n, taken);
      }
      // Sizes asked for are stored (0.1 cm) within what the knee space holds and what the rows need; a wagon
      // without them keeps the default size (40 × 45 × 60, drawn as far as the knee space allows).
      const range = wagonRange(geo, wagon.rows.length);
      for (const k of ['w', 'd', 'h']) {
        const v = cm(c[k]);
        if (v != null) wagon[k] = clamp(round1(v), range[k][0], range[k][1]);
      }
      break;
    }
    case 'rack': {
      const racks = blocks.filter((b) => b.role === 'rack');
      const to = side !== undefined ? side : racks[0]?.side ?? null;
      const widthOf = (b) => {
        const p = boxOf(b);
        return p ? p.x1 - p.x0 : 0;
      };
      if (to == null) {
        if (!racks.length) break;
        for (const b of racks) {
          W -= widthOf(b);
          drop(b);
        }
        cause = 'サイドラックを外した';
        if (!find('hutch')) {
          H = geo.topY;
          delete desk.topH;
        }
        break;
      }
      if (!sided(to)) return { errors: ['サイドラックの左右を選んでください'] };
      const keep = racks.find((b) => b.side === to) ?? racks[0] ?? null;
      for (const b of racks) {
        if (b === keep) continue;
        W -= widthOf(b);
        drop(b);
      }
      const w = cm(c.w);
      if (!keep) {
        const rw = round1(clamp(w ?? 30, 15, (W * 2) / 3)); // ≤ 0.4 of the new width, so it is kept as given
        const top = find('hutch') ? geo.topY : H;
        W += rw;
        desk.topH = top;
        H = Math.max(H, top + 36);
        add({ role: 'rack', side: to, w: rw, rows: newPartRows('shelf', n ?? 4, taken) });
        cause = 'サイドラックを付けた';
      } else {
        keep.side = to;
        if (w != null) {
          const before = widthOf(keep);
          const rw = round1(clamp(w, 15, ((W - before) * 2) / 3));
          W += rw - before;
          keep.w = rw;
          cause = 'サイドラックの幅を変えた';
        }
        if (n != null) setPartRowCount(keep.rows, n, taken);
      }
      break;
    }
    case 'wing': {
      let b = find('wing');
      const to = side !== undefined ? side : b?.side ?? null;
      if (to == null) {
        if (!b) break;
        drop(b);
        D = geo.mainD;
        delete desk.mainD;
        cause = 'L字を外した';
        break;
      }
      if (!sided(to)) return { errors: ['L字の左右を選んでください'] };
      const pedestal = find('pedestal', to);
      if (pedestal) drop(pedestal);
      if (!b) {
        desk.mainD = D;
        D += 40;
        b = add({ role: 'wing', side: to, rows: newPartRows('shelf', 2, taken) });
        cause = 'L字を付けた';
      } else b.side = to;
      const w = cm(c.w);
      if (w != null) b.w = round1(clamp(w, 25, W * 0.5));
      break;
    }
    case 'topH': {
      const v = cm(c.value);
      if (v == null) return { errors: ['天板の高さを数字で入力してください'] };
      desk.topH = round1(clamp(v, 30, H - 10));
      break;
    }
    case 'mainD': {
      const v = cm(c.value);
      if (v == null) return { errors: ['本体の奥行きを数字で入力してください'] };
      desk.mainD = round1(clamp(v, 30, D - 20));
      break;
    }
    case 'mirror': { // 左右を入れ替える: every sided part moves to the other side; ids and sizes stay
      for (const b of blocks) if (sided(b.side)) b.side = b.side === 'left' ? 'right' : 'left';
      break;
    }
    default:
      return { errors: ['部品の指定が正しくありません'] };
  }
  const size = (v, v0) => (v === v0 ? v0 : clamp(round1(v), LIMITS.dimMin, LIMITS.dimMax));
  const out = { layout: normalizeLayout(L), width: size(W, W0), depth: size(D, D0), height: size(H, H0) };
  out.note = sizeNote({ width: W0, depth: D0, height: H0 }, out, cause);
  return out;
}

function sizeNote(before, after, cause) {
  const words = [['width', '幅'], ['depth', '奥行き'], ['height', '高さ']]
    .filter(([k]) => after[k] !== before[k])
    .map(([k, label]) => `${label}を${formatCm(after[k])}cm`);
  return cause && words.length ? `${cause}ので、${words.join('、')}にしました` : '';
}

// A change that leaves a compartment too small: a size asked for is brought back toward one that fits (the current
// size, else either end of its range; binary search on 0.1 cm), or else a new or re-counted part gets fewer rows.
// → the first result that validates, or null.
function fitDeskChange(f, base, c) {
  const ok = (cc) => {
    const r = deskChange(f, base, cc);
    return !r.errors && !shapeErrors(resultPiece(f, r)).length ? r : null;
  };
  const geo = deskGeometry({ ...f, layout: base });
  if (c.part === 'wagon') {
    const knobs = WAGON_SIZES.map(([k]) => k).filter((k) => numOf(c[k]) != null);
    if (knobs.length) return fitWagonSizes(c, geo, ok, knobs);
  }
  const part = (role, side) => geo.parts.find((p) => p.role === role && (side === undefined || p.side === side));
  const knob = c.part === 'topH' || c.part === 'mainD' ? 'value' : c.part === 'hutch' ? 'd' : 'w';
  const to = numOf(c[knob]);
  const W = dimOf(f.width), D = dimOf(f.depth), H = dimOf(f.height);
  const span = geo.dx1 - geo.dx0;
  const p = c.part === 'rack' ? part('rack', c.side) ?? part('rack') : part(c.part, c.part === 'hutch' ? undefined : c.side);
  const width = p ? p.x1 - p.x0 : null;
  const ranges = {                             // [current size, range ends]
    topH: [geo.topY, 30, H - 10],
    mainD: [geo.mainD, 30, D - 20],
    hutch: [p ? p.z1 - p.z0 : null, 10, geo.mainD - 10],
    pedestal: [width, 20, span * 0.45],
    rack: [width, 15],
    wing: [width, 25, W * 0.5],
  };
  for (const anchor of to != null && has(ranges, c.part) ? ranges[c.part] : []) {
    if (anchor == null || !(anchor > 0)) continue;
    const from = round1(anchor);
    let best = from === to ? null : ok({ ...c, [knob]: from });
    if (!best) continue;
    let lo = 0, hi = 1;
    for (let i = 0; i < 20; i += 1) {
      const mid = (lo + hi) / 2;
      const r = ok({ ...c, [knob]: round1(from + (to - from) * mid) });
      if (r) { lo = mid; best = r; } else hi = mid;
    }
    return best;
  }
  const rowsOf = { pedestal: 3, hutch: 1, wagon: 3, rack: 4 };
  if (has(rowsOf, c.part)) {
    const existing = c.part === 'hutch' ? part('hutch') : part(c.part, c.side) ?? (c.part === 'pedestal' ? null : part(c.part));
    const start = c.n != null ? clampInt(c.n, 1, LIMITS.partRowsMax) : existing ? null : rowsOf[c.part];
    if (start != null) {
      for (let k = start - 1; k >= 1; k -= 1) {
        const r = ok({ ...c, n: k });
        if (r) return r;
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------- bed parts editing (design 2026-11-05 §2.3)
// The beds of style bed, slatbed, pipebed, liftbed and lidbed can have a 宮棚 (headboard shelf) at their head end
// (+x): one `miya` block in layout.blocks. With it W and H include the 宮棚 (H is its top) and the mattress lies at
// bedTop(f); putting it on, taking it off or resizing it moves W and H by its size, so the mattress stays as it was.

// What the 部品 section of a bed shows: null for a piece that cannot have a 宮棚 (not a bed, the ロフトベッド, the
// 二段ベッド) and for a part view; else { miya: { d, h } | null } with the 宮棚's effective size (cm, 0.1).
export function bedSummary(f) {
  if (!f || typeof f !== 'object' || !takesMiya(f) || ownFrame(f)) return null;
  if (!isPartsBed(f)) return { miya: null };
  const { d, h } = bedGeometry(f);
  return { miya: { d: round1(d), h: round1(h) } };
}

// Puts a 宮棚 on a bed, takes it off or changes its size → { patch, removed, note, errors } like applyDeskPart:
// `patch` = { layout, width?, height? } for actions.updateFurniture, `removed` = the 宮棚's cell ids when it goes,
// `note` = a short Japanese line about the size (宮棚を付けたので、幅を219cm・高さを67cmにしました).
// `{ part: 'miya', on?, d?, h? }` (on left out: as it is). On adds its d to the length and its h to the height, off
// takes them away, a new d or h moves them by the difference. d and h are kept within 10–40 cm and what the bed
// allows (d ≤ ⅔ of the mattress length, furnitureParts' limit), with a note when a size was changed to fit; a result
// past LIMITS is refused (patch null, errors). Turned off, the bed is a plain bed again (no `blocks`).
export function applyBedPart(f, change) {
  const fail = (errors) => ({ patch: null, removed: [], note: '', errors });
  if (!f || typeof f !== 'object' || !takesMiya(f) || ownFrame(f)) return fail([MIYA_REFUSED]);
  const c = change && typeof change === 'object' ? change : {};
  if (c.part !== 'miya') return fail(['部品の指定が正しくありません']);
  const base = normalizeLayout(f.layout);
  const unchanged = { patch: { layout: base }, removed: [], note: '', errors: [] };
  const W0 = dimOf(f.width), H0 = dimOf(f.height);
  const now = isPartsBed(f) ? bedGeometry(f) : null;
  const length = now ? W0 - now.d : W0;                // the bed without its 宮棚
  const range = {
    d: [MIYA_RANGE.min, Math.min(MIYA_RANGE.max, Math.floor(((length * 2) / 3) * 10 + 1e-6) / 10)],
    h: [MIYA_RANGE.min, MIYA_RANGE.max],
  };
  const clamped = [];
  const fitted = (k) => {
    const v = c[k] == null ? null : numOf(c[k]);
    if (v == null) return null;
    const s = clamp(round1(v), range[k][0], range[k][1]);
    if (s !== round1(v)) clamped.push(k);
    return s;
  };
  const on = c.on == null ? !!now : !!c.on;
  const others = (base.blocks ?? []).filter((b) => b.role !== 'miya');
  let layout, W = W0, H = H0, d = 0, h = 0, what, verb, cause = '';
  if (!on) {
    if (!now) return unchanged;
    layout = { ...base, blocks: others };
    if (!others.length) delete layout.blocks;
    W = W0 - now.d;
    H = H0 - now.h;
    [what, verb, cause] = ['宮棚を外す', '外せません', '宮棚を外した'];
  } else if (!now) {
    d = fitted('d') ?? clamp(MIYA_DEFAULT.d, range.d[0], range.d[1]);   // a short bed gets a smaller one
    h = fitted('h') ?? MIYA_DEFAULT.h;
    const taken = new Set(layoutCellIds(base));
    const block = {
      id: mintBlockId(new Set(others.map((b) => b.id))), role: 'miya', d, h,
      rows: [{ h: 1, cells: [{ id: mintCellId(taken), kind: 'shelf', w: 1, label: MIYA_LABEL }] }],
    };
    layout = { ...base, blocks: [...others, block] };
    W = W0 + d;
    H = H0 + h;
    [what, verb, cause] = ['宮棚を付ける', '付けられません', '宮棚を付けた'];
  } else {
    const nd = fitted('d'), nh = fitted('h');
    if (nd == null && nh == null) return unchanged;
    const miya = base.blocks.find((b) => b.role === 'miya');
    const next = { ...miya, ...(nd != null ? { d: nd } : {}), ...(nh != null ? { h: nh } : {}) };
    layout = { ...base, blocks: base.blocks.map((b) => (b === miya ? next : b)) };
    d = nd ?? now.d;
    h = nh ?? now.h;
    W = W0 + d - now.d;
    H = H0 + h - now.h;
    what = `宮棚の${nd != null && nh != null ? '大きさ' : nd != null ? '奥行き' : '高さ'}を変える`;
    verb = '変えられません';
  }
  layout = normalizeLayout(layout);
  W = round1(W);
  H = round1(H);
  const limits = [];
  for (const [label, v] of [['幅', W], ['高さ', H]]) {
    if (v > LIMITS.dimMax + EPS) limits.push(`${what}と${label}が${LIMITS.dimMax}cmを超えるため、${verb}。`);
    else if (v < LIMITS.dimMin - EPS) limits.push(`${what}と${label}が${LIMITS.dimMin}cmより小さくなるため、${verb}。`);
  }
  if (limits.length) return fail(limits);
  const piece = { ...f, layout, width: W, height: H };
  const errors = shapeErrors(piece);
  if (errors.length) return fail(errors);
  if (on) {
    // A bed too small for these sizes would have its 宮棚 drawn smaller, and its mattress would move.
    const g = bedGeometry(piece);
    if (Math.abs(g.d - d) > 1e-6 || Math.abs(g.h - h) > 1e-6) {
      return fail([`ベッドが小さすぎるため、${now ? '宮棚の大きさを変えられません' : '宮棚を付けられません'}。`]);
    }
  }
  const patch = { layout };
  if (W !== f.width) patch.width = W;
  if (H !== f.height) patch.height = H;
  const sizes = [W !== W0 && `幅を${formatCm(W)}cm`, H !== H0 && `高さを${formatCm(H)}cm`].filter(Boolean).join('・');
  let note = '';
  if (clamped.length && now && on) {
    note = `入る大きさに合わせて、${clamped.map((k) => (k === 'd' ? `奥行きを${formatCm(d)}cm` : `高さを${formatCm(h)}cm`)).join('、')}にしました`;
  } else if (sizes) {
    note = `${cause || what.replace(/る$/, 'た')}ので、${sizes}にしました`;
  }
  return { patch, removed: removedCellIds(f.layout, layout), note, errors: [] };
}

// ------------------------------------------------------------ vanity parts editing (design 2026-11-06 §3.4)
// The twins of bedSummary / applyBedPart for the 洗面化粧台's mirror cabinet. Putting it on, taking it off or changing
// its height moves H by its h, so the counter stays where it is; its depth changes only the cabinet.

// What 部品 shows: null for anything but a style-vanity piece (and for a part view); else
// { mirrorcab: { d, h } | null } with the cabinet's effective size (cm, 0.1).
export function vanitySummary(f) {
  if (!f || typeof f !== 'object' || styleOf(f) !== 'vanity' || ownFrame(f)) return null;
  if (!isPartsVanity(f)) return { mirrorcab: null };
  const { d, h } = vanityGeometry(f);
  return { mirrorcab: { d: round1(d), h: round1(h) } };
}

// The number of doors a new cabinet gets on a piece W wide.
export function mirrorcabColumns(W) { return W >= 70 ? 3 : W >= 45 ? 2 : 1; }

// Puts the mirror cabinet on a vanity, takes it off or changes its size → { patch, removed, note, errors } like
// applyBedPart. `{ part: 'mirrorcab', on?, d?, h? }` (on left out: as it is). On adds h to H (the base keeps its
// height), off takes it away, a new h moves H by the difference; d changes only the cabinet. d and h are kept within
// MIRRORCAB_RANGE and what the base allows, with a note when a size was changed to fit; a result past LIMITS is
// refused (patch null, errors). Turned off, the vanity is one plain part (no `blocks`).
export function applyVanityPart(f, change) {
  const fail = (errors) => ({ patch: null, removed: [], note: '', errors });
  if (!f || typeof f !== 'object' || styleOf(f) !== 'vanity' || ownFrame(f)) return fail([MIRRORCAB_REFUSED]);
  const c = change && typeof change === 'object' ? change : {};
  if (c.part !== 'mirrorcab') return fail(['部品の指定が正しくありません']);
  const base = normalizeLayout(f.layout);
  const unchanged = { patch: { layout: base }, removed: [], note: '', errors: [] };
  const W0 = dimOf(f.width), D0 = dimOf(f.depth), H0 = dimOf(f.height);
  const now = isPartsVanity(f) ? vanityGeometry(f) : null;
  const range = { d: [MIRRORCAB_RANGE.d[0], Math.min(MIRRORCAB_RANGE.d[1], D0 - MIRRORCAB_KEEP.d)], h: MIRRORCAB_RANGE.h };
  const clamped = [];
  const fitted = (k) => {
    const v = c[k] == null ? null : numOf(c[k]);
    if (v == null) return null;
    const s = clamp(round1(v), range[k][0], Math.max(range[k][0], range[k][1]));
    if (s !== round1(v)) clamped.push(k);
    return s;
  };
  const on = c.on == null ? !!now : !!c.on;
  const others = (base.blocks ?? []).filter((b) => b.role !== 'mirrorcab');
  let layout, H = H0, d = 0, h = 0, what, verb, cause = '';
  if (!on) {
    if (!now) return unchanged;
    layout = { ...base, blocks: others };
    if (!others.length) delete layout.blocks;
    H = H0 - now.h;
    [what, verb, cause] = [MIRRORCAB_NAME + 'を外す', '外せません', MIRRORCAB_NAME + 'を外した'];
  } else if (!now) {
    d = fitted('d') ?? clamp(MIRRORCAB_DEFAULT.d, range.d[0], Math.max(range.d[0], range.d[1]));
    h = fitted('h') ?? MIRRORCAB_DEFAULT.h;
    const taken = new Set(layoutCellIds(base));
    const cells = [];
    for (let i = 0; i < mirrorcabColumns(W0); i++) {
      const id = mintCellId(taken);
      taken.add(id);
      cells.push({ id, kind: 'door', w: 1 });
    }
    const block = { id: mintBlockId(new Set(others.map((b) => b.id))), role: 'mirrorcab', d, h, rows: [{ h: 1, cells }] };
    layout = { ...base, blocks: [...others, block] };
    H = H0 + h;
    [what, verb, cause] = [MIRRORCAB_NAME + 'を付ける', '付けられません', MIRRORCAB_NAME + 'を付けた'];
  } else {
    const nd = fitted('d'), nh = fitted('h');
    if (nd == null && nh == null) return unchanged;
    const cab = base.blocks.find((b) => b.role === 'mirrorcab');
    const next = { ...cab, ...(nd != null ? { d: nd } : {}), ...(nh != null ? { h: nh } : {}) };
    layout = { ...base, blocks: base.blocks.map((b) => (b === cab ? next : b)) };
    d = nd ?? now.d;
    h = nh ?? now.h;
    H = H0 + h - now.h;
    what = MIRRORCAB_NAME + 'の' + (nd != null && nh != null ? '大きさ' : nd != null ? '奥行き' : '高さ') + 'を変える';
    verb = '変えられません';
  }
  layout = normalizeLayout(layout);
  H = round1(H);
  const limits = [];
  if (H > LIMITS.dimMax + EPS) limits.push(what + 'と高さが' + LIMITS.dimMax + 'cmを超えるため、' + verb + '。');
  else if (H < LIMITS.dimMin - EPS) limits.push(what + 'と高さが' + LIMITS.dimMin + 'cmより小さくなるため、' + verb + '。');
  if (limits.length) return fail(limits);
  const piece = { ...f, layout, height: H };
  const errors = shapeErrors(piece);
  if (errors.length) return fail(errors);
  if (on) {
    // A vanity too small for these sizes would have its cabinet drawn smaller than asked for.
    const g = vanityGeometry(piece);
    if (Math.abs(g.d - d) > 1e-6 || Math.abs(g.h - h) > 1e-6) {
      return fail(['洗面台が小さすぎるため、' + (now ? MIRRORCAB_NAME + 'の大きさを変えられません' : MIRRORCAB_NAME + 'を付けられません') + '。']);
    }
  }
  const patch = { layout };
  if (H !== f.height) patch.height = H;
  let note = '';
  if (clamped.length && now && on) {
    note = '入る大きさに合わせて、' + clamped.map((k) => (k === 'd' ? '奥行きを' + formatCm(d) + 'cm' : '高さを' + formatCm(h) + 'cm')).join('、') + 'にしました';
  } else if (H !== H0) {
    note = (cause || what.replace(/る$/, 'た')) + 'ので、高さを' + formatCm(H) + 'cmにしました';
  }
  return { patch, removed: removedCellIds(f.layout, layout), note, errors: [] };
}

// ------------------------------------------------------------------ fronts (design 2026-11-06 §3.2, M1–M4)
// Read from the preset only (never stored), shared by the 3D view and both front views. A leaf is one door over one or
// more door cells of one column: each cell keeps its own compartment, the cells share one mover.

export const LEAF_X_TOL = 0.5;   // cm: door cells of one column line up within this (as round 1 §4.3 shipped)
const HANDLE_Y = 100;            // cm above the floor: a wooden leaf's handle sits here when the door reaches it
const HANDLE_EDGE = 3.25;        // cm from the cell's top/bottom (3 cm from the door's edge, scene GAP 0.25)
const MIRROR_MIN_W = 20;         // cm: a narrower or lower door keeps a wooden face (not for full mirrors)
const MIRROR_MIN_H = 30;

// The front rule of a piece on the v1 box path (M1–M4 and round 1's glass doors), or null for today's fronts. Read
// from the preset only; `presets` lets a test pass a fake catalog (as holdsOnTop does).
export function frontRule(f, presets = PRESETS) {
  const p = presets[has(presets, f?.type) ? f.type : 'custom'] ?? {};
  if ((p.style ?? 'box') !== 'box') return null;
  const glass = p.look === 'glass' ? 'all' : p.look === 'cupboard' ? 'top' : null;
  const mirror = p.mirrorDoors === 'left' || p.mirrorDoors === 'all' ? p.mirrorDoors : null;
  const merge = p.tallDoors === true;
  const closed = p.closedVoids === true;
  if (!glass && !mirror && !merge && !closed) return null;
  return { merge, glass, mirror, closed, mirrorFull: false, cx: 0, round1Glass: glass === 'all' && !mirror && !merge && !closed };
}

// The leaves of one part's cells: [{ key, part, cells (ids, top → bottom), x0, x1, y0, y1, hinge, face, knob, full? }].
// hangY: a wall piece's preset height (wallY), so its handles sit at its lower edge.
export function leavesOf(cells, rule, hangY = 0) {
  if (!rule) return [];
  const doors = cells.filter((c) => c.kind === 'door');
  if (!doors.length) return [];
  const rows = Math.max(...cells.map((c) => c.row)) + 1;
  let zone = 0;                                    // rows (from the top) whose doors are glass
  if (rule.glass === 'all') zone = rows;
  else if (rule.glass === 'top') while (zone < rows && cells.filter((c) => c.row === zone).every((c) => c.kind === 'door')) zone += 1;
  const runs = [];
  let above = [];
  for (let r = 0; r < rows; r++) {
    const here = [];
    for (const c of doors.filter((d) => d.row === r).sort((a, b) => a.col - b.col)) {
      const glass = c.row < zone;
      const merges = glass || rule.merge;
      let run = merges ? above.find((u) => u.glass === glass && Math.abs(u.last.x0 - c.x0) <= LEAF_X_TOL && Math.abs(u.last.x1 - c.x1) <= LEAF_X_TOL) : null;
      if (run) above = above.filter((u) => u !== run);
      else runs.push((run = { cells: [], glass }));
      run.cells.push(c);
      run.last = c;
      if (merges) here.push(run);
    }
    above = here;
  }
  const out = [];
  for (const run of runs) {
    const top = run.cells[0];
    const bottom = run.cells[run.cells.length - 1];
    const x0 = top.x0, x1 = top.x1, y0 = bottom.y0, y1 = top.y1;
    const want = !run.glass && (rule.mirror === 'all' || (rule.mirror === 'left' && top.col === 0));
    const face = run.glass ? 'glass' : want && (rule.mirrorFull || (x1 - x0 >= MIRROR_MIN_W && y1 - y0 >= MIRROR_MIN_H)) ? 'mirror' : 'wood';
    if (run.cells.length < 2 && face === 'wood' && !rule.merge) continue;     // today's plain door
    const outer = top.colCount > 1 && (top.col === 0 || top.col === top.colCount - 1);
    const hinge = outer ? (top.col === 0 ? 'left' : 'right') : (x0 + x1) / 2 <= rule.cx + 0.5 ? 'left' : 'right';
    let knob = (y0 + y1) / 2;                      // glass: the middle, as round 1 §4.3 shipped
    if (face !== 'glass') {
      const len = clamp((y1 - y0 - 0.5) * 0.2, 8, 22);                   // the bar handle the 3D gives the door
      const lo = y0 + HANDLE_EDGE + len / 2;
      const hi = y1 - HANDLE_EDGE - len / 2;
      if (lo <= hi) knob = rule.mirrorFull && face === 'mirror' ? lo : clamp(HANDLE_Y - hangY, lo, hi);
    }
    const part = top.part ?? 'main';
    const leaf = { key: `${part}:${top.id}`, part, cells: run.cells.map((c) => c.id), x0, x1, y0, y1, hinge, face, knob };
    if (rule.mirrorFull && face === 'mirror') leaf.full = true;
    out.push(leaf);
  }
  return out;
}

// Every door of a 洗面化粧台 as leaves, per part: under the counter wooden leaves (merge, handles by HANDLE_Y); on the
// mirror cabinet full mirrors (no MIRROR_MIN, a finger pull at the lower edge) and its 「なし」 cells closed (fixed
// mirrors, §4.4). [] for every other style. Works on a part view (its one part keeps its role).
export function vanityLeaves(f, cells = computeCells(f)) {
  if (styleOf(f) !== 'vanity') return [];
  return furnitureParts(f).flatMap((p) => {
    const cab = p.role === 'mirrorcab';
    const rule = { merge: true, glass: null, mirror: cab ? 'all' : null, closed: cab, mirrorFull: cab, cx: (p.x0 + p.x1) / 2, round1Glass: false };
    return leavesOf(cells.filter((c) => c.part === p.key), rule, 0);
  });
}

// The leaves the views and the 3D draw for a piece: [] for every older preset except コレクションケース.
export function doorLeaves(f, cells = computeCells(f)) {
  if (styleOf(f) === 'vanity') return vanityLeaves(f, cells);
  const rule = frontRule(f);
  return rule ? leavesOf(cells, rule, wallY(f.type)) : [];
}

// ------------------------------------------------------------- wagon looks (design 2026-11-06 §3.3, M8, M9)

// The geometry of a wagon look that holds for this piece, shared by the 3D view and the front views; null for any
// other piece. 'side' (すき間ワゴン): every storage cell a shelf, one per row (a 仕切り would shut the right-hand shelf in
// behind the closed side) — the front panel's bar handle, centred 4.5 cm above the lowest shelf space's top, 12 % of H
// long (8–20 cm), its ends 4 cm or more from the floor and the top; on a piece too low for that (under 16 cm) it is
// centred, at most H − 4 long. 'laundry' (ランドリーワゴン): every storage cell a drawer (a basket) or a shelf — the
// frame's top (a top row of baskets stands above it: the frame ends 10 % of that basket's height, 1.5–3 cm, above its
// bottom; else at H) and the bottoms of the baskets and shelves, where the frame has a ring.
export function wagonLook(f) {
  if (styleOf(f) !== 'wagon') return null;
  const look = presetOf(f).look;
  if (look !== 'side' && look !== 'laundry') return null;
  const all = computeCells(f);
  const cells = all.filter((c) => c.kind !== 'void');
  if (!cells.length) return null;
  const H = dimOf(f.height);
  if (look === 'side') {
    if (!cells.every((c) => c.kind === 'shelf' && c.colCount === 1)) return null;
    const low = cells.reduce((a, c) => (c.y0 < a.y0 ? c : a));
    const len = Math.min(clamp(H * 0.12, 8, 20), H - 4);
    const lo = len / 2 + 4;
    const hi = H - len / 2 - 4;
    const y = lo <= hi ? clamp(low.y1 + 4.5, lo, hi) : H / 2;
    return { look, handle: { y0: y - len / 2, y1: y + len / 2 } };
  }
  if (!cells.every((c) => c.kind === 'drawer' || c.kind === 'shelf')) return null;
  const top = all.filter((c) => c.row === 0);
  const basket = top.length && top.every((c) => c.kind === 'drawer') ? top[0] : null;
  const frameTop = basket ? basket.y0 + clamp((basket.y1 - basket.y0) * 0.1, 1.5, 3) : H;
  const rings = [...new Set(cells.map((c) => c.y0))].sort((a, b) => a - b);
  return { look, frameTop, rings };
}

// The look a piece is drawn with: its preset's, except a look whose rule does not hold for its cells, which is drawn
// plain: a wagon look (a すき間ワゴン with a drawer row, a ランドリーワゴン with a door: a plain wagon) and `slidefront` (a
// スライド式本棚 with a drawer: a plain bookcase).
export function lookOf(f) {
  const look = presetOf(f).look ?? null;
  if (look === 'slidefront') return slideFront(f) ? look : null;
  if (look === 'corner') return cornerArm(f) ? look : null;          // a corner rack off its rule: a plain rack
  return look === 'side' || look === 'laundry' ? (wagonLook(f)?.look ?? null) : look;
}

// ------------------------------------------------ 収納のしかたがちがう家具 (design 2026-11-12 §2, N1–N5)
// Like the fronts above: read from the preset and the cells, never stored (only the kind `flap` is), shared by the 3D
// view and both front views. None of them throws on odd input or rounds. For the 68 older presets all of them give
// [] / null, whatever their cells: each one starts at a gate those presets lack (§1).

// The cells handed in (any list, or nothing at all).
const cellList = (cells) => (Array.isArray(cells) ? cells.filter((c) => c && typeof c === 'object') : []);

// The main part's cells of a computeCells list, row by row from the top, each row left → right.
function mainRowsOf(cells) {
  const byRow = new Map();
  for (const c of cellList(cells)) {
    if ((c.partRole ?? 'main') !== 'main') continue;
    if (!byRow.has(c.row)) byRow.set(c.row, []);
    byRow.get(c.row).push(c);
  }
  return [...byRow.keys()].sort((a, b) => a - b).map((r) => byRow.get(r).sort((a, b) => a.col - b.col));
}

// フラップ扉 (N1): the panels over the `flap` cells, in cell order:
// [{ key: 'flap:<first cell id>', part, cells (ids, top → bottom), x0, x1, y0, y1, tilt }]. Every flap cell is in
// exactly one run. A run is one cell, except on a style-box piece with `tallDoors`: there the flap cells of one part
// in consecutive rows whose x0 and x1 agree within LEAF_X_TOL are one flap with the row lines as shelves inside (the
// test leavesOf makes for doors). `tilt`: the preset's flap tilts forward with a bin for shoes (`flapLook: 'tilt'`).
// For every style: a stored flap is drawn wherever it is.
export function flapRuns(f, cells = computeCells(f)) {
  const p = presetOf(f);
  const merge = p.tallDoors === true && styleOf(f) === 'box';
  const tilt = p.flapLook === 'tilt';
  const runs = [];
  for (const c of cellList(cells)) {
    if (c.kind !== 'flap') continue;
    const part = c.part ?? 'main';
    let run = merge ? runs.find((u) => u.part === part && u.last.row === c.row - 1
      && Math.abs(u.last.x0 - c.x0) <= LEAF_X_TOL && Math.abs(u.last.x1 - c.x1) <= LEAF_X_TOL) : null;
    if (!run) runs.push((run = { part, top: c, ids: [] }));
    run.ids.push(c.id);
    run.last = c;
  }
  return runs.map(({ part, top, last, ids }) => (
    { key: `flap:${top.id}`, part, cells: ids, x0: top.x0, x1: top.x1, y0: last.y0, y1: top.y1, tilt }));
}

// ベッドの床板下のふた (N2, style lidbed): what is under the deck of the main part, or null for every other style and for
// a view of another part. { top, u, drawerDepth, lids: [{ id, x0, x1, y0, y1, z0, z1 }], closed: [ids] } in piece cm:
// `top` the mattress top (the part's y1), `u` the top of the base box, where the cells end. A ふた cell of the top row
// is the band above the drawers in computeCells (its tap target, its strip in the front views); here it gets its real
// compartment under the deck: the cell's width, from the bottom board up to `u`, from the back to the front board —
// or, with one drawer or more in the part, to the partition behind the drawers, which are `drawerDepth` deep (half
// the depth, 20 cm or more, leaving 15 cm or more behind them where the depth allows). When that would leave a
// compartment under LID_MIN_DEPTH the drawers take the whole depth and no ふた opens. `closed`: the ふた cells without
// a compartment (below the top row, which the editor turns into drawers — tidyLidRows — or all of them in that
// shallow case); they are drawn as fixed panels.
const LID_FRONT = 1.8;           // cm: the front board a compartment without drawers ends at
const LID_PARTITION = 1.5;       // cm: the board between the drawers and the compartments behind them
const LID_MIN_DEPTH = 15;        // cm: a compartment behind drawers is at least this deep, or there is none
export function lidBedLayout(f) {
  if (!f || typeof f !== 'object' || styleOf(f) !== 'lidbed') return null;
  if (ownFrame(f) && f.partRole && f.partRole !== 'main') return null;
  const parts = furnitureParts(f);
  const main = parts.find((p) => p.role === 'main') ?? parts[0];
  if (!main) return null;
  const { m } = main;
  const cells = [];
  pushPartCells(cells, main);
  const depth = main.z1 - main.z0 - m.back;
  const z0 = main.z1 - depth;
  const drawers = cells.some((c) => c.kind === 'drawer');
  let drawerDepth = drawers ? clamp(depth * 0.5, 20, Math.max(20, depth - LID_MIN_DEPTH)) : null;
  let z1 = Math.max(z0, drawerDepth == null ? main.z1 - LID_FRONT : main.z1 - drawerDepth - LID_PARTITION);
  let open = cells.filter((c) => c.kind === 'lid' && c.row === 0);
  if (drawerDepth != null && z1 - z0 < LID_MIN_DEPTH) {
    drawerDepth = depth;
    z1 = z0;
    open = [];
  }
  const top = main.y1, u = top - m.top;
  return {
    top, u, drawerDepth,
    lids: open.map((c) => ({ id: c.id, x0: c.x0, x1: c.x1, y0: main.y0 + m.bottom, y1: u, z0, z1 })),
    closed: cells.filter((c) => c.kind === 'lid' && !open.includes(c)).map((c) => c.id),
  };
}

// A layout with every ふた below the top row of the main rows turned into a drawer (a 床板下のふた bed has its ふた in
// the top row only: the deck is one board). The same object when there is none; the 宮棚 is left alone. Rows are
// counted as computeCells counts them (a stored row without cells is no row). Nothing is normalised or minted here.
export function tidyLidRows(layout) {
  const rows = layout?.rows;
  if (!Array.isArray(rows)) return layout;
  const isCell = (c) => !!c && typeof c === 'object';
  let seen = 0;                                    // rows with cells so far
  let changed = false;
  const next = rows.map((r) => {
    const cells = Array.isArray(r?.cells) ? r.cells : [];
    if (!cells.some(isCell)) return r;
    seen += 1;
    if (seen === 1 || !cells.some((c) => isCell(c) && c.kind === 'lid')) return r;
    changed = true;
    return { ...r, cells: cells.map((c) => (isCell(c) && c.kind === 'lid' ? { ...c, kind: 'drawer' } : c)) };
  });
  return changed ? { ...layout, rows: next } : layout;
}

// スライド式本棚 (N3, look slidefront on style box): front units on rails before one back shelf as wide as the piece,
// or null when the rule does not hold (a plain bookcase): one row or more in the main part, every row the same
// k ≥ 2 cells, every cell a 棚, the columns lined up across the rows within LEAF_X_TOL. Column g = max(1, k − 2) is
// the gap: its cells are the back shelf seen through it (so computeCells' rectangles are what the closed piece
// shows). Every other column is a front unit, one tall unit per column. The mover is the unit right of the gap (it
// travels left), or with two columns the one left of it (it travels right); it must be no wider than the gap (+
// LEAF_X_TOL). { k, gap: { col, x0, x1 }, mover (its column), dx, zSplit, back: { x0, x1, cells },
// units: [{ col, x0, x1, cells, moves }] } — cells are ids top → bottom, `back.x0…x1` the whole inner width, `dx` the
// signed cm that put the mover's far edge on the gap's far edge, `zSplit` the middle of the depth (the back shelf
// behind it, the units in front).
export function slideFront(f, cells = computeCells(f)) {
  if (presetOf(f).look !== 'slidefront' || styleOf(f) !== 'box') return null;
  const rows = mainRowsOf(cells);
  const first = rows[0] ?? [];
  const k = first.length;
  if (k < 2) return null;
  const lined = (a, b) => Math.abs(a.x0 - b.x0) <= LEAF_X_TOL && Math.abs(a.x1 - b.x1) <= LEAF_X_TOL;
  for (const row of rows) {
    if (row.length !== k || !row.every((c, i) => c.kind === 'shelf' && lined(c, first[i]))) return null;
  }
  const g = Math.max(1, k - 2);
  const mover = g + 1 < k ? g + 1 : g - 1;
  const column = (i) => ({ col: i, x0: first[i].x0, x1: first[i].x1, cells: rows.map((r) => r[i].id) });
  const gap = column(g), unit = column(mover);
  if (!(unit.x1 - unit.x0 <= gap.x1 - gap.x0 + LEAF_X_TOL)) return null;
  return {
    k, gap: { col: g, x0: gap.x0, x1: gap.x1 }, mover,
    dx: mover > g ? gap.x0 - unit.x0 : gap.x1 - unit.x1,
    zSplit: first[0].z0 + first[0].depth * 0.5,
    back: { x0: first[0].x0, x1: first[k - 1].x1, cells: gap.cells },
    units: first.map((_, i) => i).filter((i) => i !== g).map((i) => ({ ...column(i), moves: i === mover })),
  };
}

// 折れ戸 (N4, `foldDoors` on style box): two-panel folding doors over the whole front, or null when the rule does not
// hold: the main part's storage cells (not 「なし」) are one or more, all 棚 or ハンガー掛け. { x0, x1, y0, y1 (the hull
// of those cells), cells (their ids), pairs: [{ key, x0, x1, hinge }] }: two pairs meeting in the middle (`fold:L`
// hinged left, `fold:R` hinged right) when the hull is FOLD_TWO_W wide or more, else one (`fold:L`). Opening any of
// the cells folds every pair.
const FOLD_TWO_W = 110;
export function foldRule(f, cells = computeCells(f)) {
  if (presetOf(f).foldDoors !== true || styleOf(f) !== 'box') return null;
  const inside = mainRowsOf(cells).flat().filter((c) => c.kind !== 'void');
  if (!inside.length || !inside.every((c) => c.kind === 'shelf' || c.kind === 'hang')) return null;
  const x0 = Math.min(...inside.map((c) => c.x0)), x1 = Math.max(...inside.map((c) => c.x1));
  const y0 = Math.min(...inside.map((c) => c.y0)), y1 = Math.max(...inside.map((c) => c.y1));
  const mid = (x0 + x1) / 2;
  const pairs = x1 - x0 >= FOLD_TWO_W
    ? [{ key: 'fold:L', x0, x1: mid, hinge: 'left' }, { key: 'fold:R', x0: mid, x1, hinge: 'right' }]
    : [{ key: 'fold:L', x0, x1, hinge: 'left' }];
  return { x0, x1, y0, y1, cells: inside.map((c) => c.id), pairs };
}

// ガラスの引き戸 (N5, `glassSlides` on style box): the main part's row indexes whose 引き戸 are glass — from the top down
// while every cell of the row is a 引き戸 (as the 食器棚's glass doors take the door rows at its top); else [].
export function glassSlideRows(f, cells = computeCells(f)) {
  if (presetOf(f).glassSlides !== true || styleOf(f) !== 'box') return [];
  const out = [];
  for (const row of mainRowsOf(cells)) {
    if (!row.every((c) => c.kind === 'slide')) break;
    out.push(row[0].row);
  }
  return out;
}

// The fixed shelf boards behind a ガラスの引き戸 (N5, design 2026-11-12 §3.2): about one every 28 cm of the cell's
// height (at most 4), evenly spaced, each clamp(2 % of the height, 1, 1.8) cm thick. [{ y0, y1 }] bottom → top, in
// piece cm, from the cell rectangle alone; the 3D view draws these, and cellSpace keeps a box under the lowest one.
export function glassBoardsIn(cell) {
  const hgt = cell.y1 - cell.y0;
  const n = clamp(Math.round(hgt / 28) - 1, 0, 4);
  const bt = clamp(hgt * 0.02, 1, 1.8);
  const out = [];
  for (let i = 1; i <= n; i++) {
    const y = cell.y0 + (hgt * i) / (n + 1);
    out.push({ y0: y - bt / 2, y1: y + bt / 2 });
  }
  return out;
}

// glassBoardsIn for a cell of f in one of its glassSlideRows (a main-part 引き戸), else [].
export function glassBoardsOf(f, cell) {
  if (!cell || cell.kind !== 'slide' || (cell.partRole ?? 'main') !== 'main') return [];
  if (presetOf(f).glassSlides !== true || !glassSlideRows(f).includes(cell.row)) return [];
  return glassBoardsIn(cell);
}

// The inner size the cell panel shows (内寸, cm, not rounded): the space that is really there, where it is not the
// cell rectangle — a 床板下のふた's compartment under the deck and the drawers' depth (lidBedLayout), the スライド式本棚's
// back shelf (the whole width, behind zSplit) and front units (in front of it) (slideFront), and a ガラスの引き戸 up to
// its lowest shelf board (glassBoardsOf). { w, h, d }.
export function cellInnerSize(f, cell) {
  let w = cell.x1 - cell.x0, h = cell.y1 - cell.y0, d = cell.depth;
  const main = (cell.partRole ?? 'main') === 'main';
  const lay = main ? lidBedLayout(f) : null;
  const lid = lay?.lids.find((l) => l.id === cell.id);
  if (lid) return { w: lid.x1 - lid.x0, h: lid.y1 - lid.y0, d: lid.z1 - lid.z0 };
  if (lay && cell.kind === 'drawer' && lay.drawerDepth != null) d = lay.drawerDepth;
  const sf = main && presetOf(f).look === 'slidefront' ? slideFront(f) : null;
  if (sf?.back.cells.includes(cell.id)) {
    w = sf.back.x1 - sf.back.x0;
    d = sf.zSplit - SLIDE_BACK_CLEAR - cell.z0;
  } else if (sf?.units.some((u) => u.cells.includes(cell.id))) {
    d = cell.z1 - sf.zSplit - SLIDE_UNIT_BACK;
  }
  const boards = glassBoardsOf(f, cell);
  if (boards.length) h = boards[0].y0 - cell.y0;
  return { w, h: Math.max(0, h), d: Math.max(0, d) };
}
const SLIDE_BACK_CLEAR = 0.4;    // cm: the back shelf's boards end this far behind zSplit (the units' backs stand there)
const SLIDE_UNIT_BACK = 0.5;     // cm: a front unit's back board and its gap to zSplit

// ------------------------------------------------------- counters and tables (design 2026-11-06 §3.5, §3.6, M5, M11)

// The counter of a piece whose preset has `top` (piece cm), or null: every other piece, and a part view of a part other
// than the main one. The 3D view draws all of it; the front views draw the slab. One function, so the painters agree.
// The sink is always over the first column and the cooktop over the last; a bowl is deep only over 「なし」 cells (its
// floor 1 cm above that row's bottom, clearing the divider), else 0.8 cm into the slab. No rounding in the result.
export function counterLayout(f) {
  if (!f || typeof f !== 'object') return null;
  const kind = presetOf(f).top;
  if (kind !== 'kitchen' && kind !== 'vanity') return null;
  if (ownFrame(f) && f.partRole && f.partRole !== 'main') return null;
  const parts = furnitureParts(f);
  const main = parts.find((p) => p.role === 'main') ?? parts[0];
  const cab = parts.find((p) => p.role === 'mirrorcab') ?? null;
  const m = main.m;
  const W = main.x1 - main.x0, D = main.z1 - main.z0, y1 = main.y1, y0 = y1 - m.top, zb = main.z0, zf = main.z1;
  const top = computeCells(f).filter((c) => c.part === main.key && c.row === 0).sort((a, b) => a.x0 - b.x0);
  // a bowl hangs into the cabinet only over row-0 cells that are all 「なし」 (a space that holds nothing)
  const deepUnder = (x0, x1) => {
    const under = top.filter((c) => c.x1 > x0 && c.x0 < x1);
    return under.length && under.every((c) => c.kind === 'void') ? Math.max(...under.map((c) => c.y0)) + 1 : null;
  };
  let sink = null, faucet = null, cooktop = null, grill = null;
  if (kind === 'kitchen') {
    const one = top.length < 2;
    const sc = one ? { x0: -W / 2 + m.side, x1: -W / 2 + W / 3 } : top[0];
    const sw = Math.min(80, sc.x1 - sc.x0 - 12);
    const sz1 = zf - 7;
    const sz0 = Math.max(zb + 15, sz1 - 45);
    if (sw >= 25 && sz1 - sz0 >= 18) {
      const cx = (sc.x0 + sc.x1) / 2;
      const deep = deepUnder(cx - sw / 2, cx + sw / 2);
      sink = { x0: cx - sw / 2, x1: cx + sw / 2, z0: sz0, z1: sz1, y: deep ?? y0 + 0.8, deep: deep != null, drain: { x: cx, z: sz0 + 10, r: 3.5 } };
      faucet = { type: 'gooseneck', x: cx, z: sz0 - 5, y0: y1, y1: y1 + 25.2, reach: 16 };
    }
    const cc = one ? (W >= 90 ? { x0: W / 2 - W / 3, x1: W / 2 - m.side } : null) : top[top.length - 1];
    if (cc) {
      const cw = Math.min(75, cc.x1 - cc.x0 - 6);
      const cd = Math.min(clamp(D - 15, 25, 50), D - 6);
      if (cw >= 28 && cd >= 20) {
        const cx = (cc.x0 + cc.x1) / 2;
        const z1 = zf - 5;
        const z0 = z1 - cd;
        const r = Math.min(9, cw * 0.14, cd * 0.18);
        cooktop = { x0: cx - cw / 2, x1: cx + cw / 2, z0, z1, burners: [
          { x: cx - cw * 0.27, z: z1 - cd * 0.3, r }, { x: cx + cw * 0.27, z: z1 - cd * 0.3, r }, { x: cx, z: z0 + cd * 0.3, r: r * 0.7 }] };
        const g = top.find((c) => c.x0 <= cx && cx <= c.x1);
        if (g && g.kind === 'void' && g.x1 - g.x0 >= 14 && g.y1 - g.y0 >= 8) grill = { x0: g.x0 + 6, x1: g.x1 - 6, y0: g.y0 + 3, y1: g.y1 - 3.5 };
      }
    }
  } else {
    const back = cab ? cab.z1 : null;
    const bw = Math.min(60, W - 2 * m.side - 12);
    const bz0 = back != null ? back + 4 : zb + 12;
    const bz1 = zf - 4.5;
    if (bw >= 25 && bz1 - bz0 >= 12) {                 // a compact basin down to 12 cm front to back (a sink needs 18)
      const deep = deepUnder(-bw / 2, bw / 2);
      sink = { x0: -bw / 2, x1: bw / 2, z0: bz0, z1: bz1, y: deep ?? y0 + 0.8, deep: deep != null, drain: { x: bw / 2 - 7, z: bz0 + 6, r: 1.8 } };
      faucet = cab
        ? { type: 'wall', x: 0, z: back, y0: y1 + 0.45 * cab.m.bottom, y1: y1 + 0.75 * cab.m.bottom, reach: 11 }
        : { type: 'deck', x: 0, z: bz0 - 4, y0: y1, y1: y1 + 15.5, reach: 9 };
    }
  }
  return { kind, x0: -W / 2, x1: W / 2, y0, y1, z0: zb, z1: zf + (kind === 'kitchen' ? 1.5 : 1), sink, faucet, cooktop, grill };
}

// センターテーブル (style table): its top board, the apron round the top row and the four legs (piece cm), or null for
// every other style. The 3D view and both front views draw from it. The apron is the top row only; a shelf put in a
// lower row (a 棚板付き table) gets its board and no side panels.
export function tableLayout(f) {
  if (!f || typeof f !== 'object' || styleOf(f) !== 'table') return null;
  const part = furnitureParts(f)[0];
  const { m } = part;
  const W = part.x1 - part.x0, D = part.z1 - part.z0, H = part.y1, yt = H - m.top;
  const top = computeCells(f).filter((c) => c.row === 0);
  const below = (top[0]?.rowCount ?? 1) > 1 ? m.divider : m.bottom;
  const ya = top.length ? Math.max(0, Math.min(...top.map((c) => c.y0)) - below) : yt;
  const ld = Math.min(m.left, m.right, D / 4);
  const leg = (x0, x1, z0) => ({ x0, x1, z0, z1: z0 + ld });
  return {
    top: { y0: yt, y1: H }, apron: { y0: ya, y1: yt },
    legs: [leg(-W / 2, -W / 2 + m.left, -D / 2), leg(W / 2 - m.right, W / 2, -D / 2),
      leg(-W / 2, -W / 2 + m.left, D / 2 - ld), leg(W / 2 - m.right, W / 2, D / 2 - ld)],
  };
}
