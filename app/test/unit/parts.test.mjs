// SPEC §13 (v2) model: catalog metadata, new kinds, desk parts, マイ家具 templates.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as m from '../../js/model.js';
import { OLD68, old68 } from './keys-lib.mjs';

const sample = JSON.parse(readFileSync(new URL('../fixtures/sample.json', import.meta.url), 'utf8'));
const withIds = (obj) => Object.entries(obj).map(([id, v]) => ({ ...v, id }));
const FURNITURE = withIds(sample.furniture);
const ITEMS = withIds(sample.items);
const byId = Object.fromEntries(FURNITURE.map((f) => [f.id, f]));
const frozenClone = (v) => m.deepFreeze(structuredClone(v));
const EPS = 1e-9;
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} ≉ ${b}`);
const near = (actual, expected, msg) => {
  assert.equal(actual.length, expected.length, msg);
  actual.forEach((v, i) => close(v, expected[i], `${msg ?? ''} [${i}]`));
};
const boxOf = (p) => [p.x0, p.x1, p.y0, p.y1, p.z0, p.z1];
const kindsOf = (rows) => rows.map((r) => r.cells.map((c) => c.kind));
const idsOf = (rows) => rows.flatMap((r) => r.cells.map((c) => c.id));
const blockOf = (layout, role, side) => (layout.blocks ?? []).find((b) => b.role === role && (side === undefined || b.side === side));
const partOf = (f, role, side) => m.furnitureParts(f).find((p) => p.role === role && (side === undefined || p.side === side));
const stripIds = (layout) => JSON.parse(JSON.stringify(layout, (k, v) => (k === 'id' ? undefined : v)));
const DESK_FIXED = 'この机は「段と仕切り」で自由に作られているため、部品の切り替えは使えません。';

// Applies a desk part change that must succeed; the result always passes validateFurniture.
function apply(f, change) {
  const res = m.applyDeskPart(f, change);
  assert.ok(res.patch, `${JSON.stringify(change)} refused: ${res.errors}`);
  assert.deepEqual(res.errors, []);
  const next = m.deepFreeze({ ...f, ...res.patch });
  assert.deepEqual(m.validateFurniture(next), [], JSON.stringify(change));
  assert.deepEqual(res.removed, m.removedCellIds(f.layout, next.layout), 'removed = ids that disappear');
  return { ...res, f: next };
}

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
    // (a コーナーハンガーラック's back arm ends at the arm's front, design 2026-11-18 §2: hangers93.test.mjs)
    const arm = m.cornerArm(f);
    close(c.z1, arm && c.col > 0 ? arm.z1 : p.z1, `${label}: ${c.label} front`);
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
  return { parts, cells };
}

// A parts desk from blocks (cell ids t1, t2, … unique in the test run).
let tid = 0;
const R = (kind, n = 1, cols = 1) => Array.from({ length: n }, () => ({
  h: 1, cells: Array.from({ length: cols }, () => ({ id: `t${++tid}`, kind, w: 1 })),
}));
const MAIN = () => [{ h: 0.18, cells: [{ id: `t${++tid}`, kind: 'drawer', w: 1, label: 'センター引き出し' }] }, { h: 0.82, cells: [{ id: `t${++tid}`, kind: 'void', w: 1 }] }];
function partsDesk(blocks, { width = 140, depth = 70, height = 72, desk, rows } = {}) {
  return m.deepFreeze({
    id: 'f-t', name: '机', type: 'desk', color: '#d4b48c', width, depth, height,
    layout: { rows: rows ?? MAIN(), ...(desk ? { desk } : {}), blocks },
  });
}

// ------------------------------------------------------------------------- v1 geometry (reference)
// The model before SPEC §13, verbatim: a piece without desk parts must keep exactly this geometry.
const V1_FRAMES = {
  bookshelf: { side: 1.8, top: 1.8, bottom: 6, back: 0.6, divider: 1.8 },
  colorbox: { side: 1.5, top: 1.5, bottom: 3, back: 0.3, divider: 1.5 },
  chest: { side: 2, top: 2.5, bottom: 7, back: 0.6, divider: 1.5 },
  closet: { side: 4, top: 4, bottom: 4, back: 1, divider: 4 },
  desk: { side: 2, top: 3, bottom: 0, back: 6, divider: 2 },
  wardrobe: { side: 1.8, top: 2, bottom: 6, back: 0.6, divider: 1.8 },
  cabinet: { side: 1.8, top: 2.2, bottom: 5, back: 0.6, divider: 1.8 },
  bed: { side: 5, top: 15, bottom: 3, back: 30, divider: 3 },
  custom: { side: 1.8, top: 1.8, bottom: 3, back: 0.6, divider: 1.8 },
};
const V1_KINDS = { drawer: '引き出し', shelf: '棚', door: '扉', slide: '引き戸', void: 'なし' };
const v1 = (() => {
  const has = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key);
  const dimOf = (v) => (Number.isFinite(+v) && +v > 0 ? +v : 1);
  const weightOf = (v) => (Number.isFinite(+v) && +v > 0 ? +v : 1);
  const kindOf = (k) => (has(V1_KINDS, k) ? k : 'shelf');
  function layoutRows(layout) {
    const out = [];
    for (const r of Array.isArray(layout?.rows) ? layout.rows : []) {
      const cells = (Array.isArray(r?.cells) ? r.cells : []).filter((c) => c && typeof c === 'object');
      if (!cells.length) continue;
      const ri = out.length;
      out.push({
        h: weightOf(r.h),
        cells: cells.map((c, ci) => ({
          id: typeof c.id === 'string' && c.id ? c.id : `cell-${ri}-${ci}`,
          kind: kindOf(c.kind), w: weightOf(c.w), label: typeof c.label === 'string' ? c.label.trim() : '',
        })),
      });
    }
    return out;
  }
  function frameMetrics(f) {
    const base = V1_FRAMES[f?.type] ?? V1_FRAMES.custom;
    const W = dimOf(f?.width), H = dimOf(f?.height), D = dimOf(f?.depth);
    const rows = layoutRows(f?.layout);
    const rowCount = Math.max(1, rows.length);
    const maxCols = Math.max(1, ...rows.map((r) => r.cells.length));
    const horiz = 2 * base.side + (maxCols - 1) * base.divider;
    const vert = base.top + base.bottom + (rowCount - 1) * base.divider;
    const s = Math.min(1, horiz > 0 ? (W * 0.5) / horiz : 1, vert > 0 ? (H * 0.5) / vert : 1, base.back > 0 ? (D * 0.5) / base.back : 1);
    return { side: base.side * s, top: base.top * s, bottom: base.bottom * s, back: base.back * s, divider: base.divider * s };
  }
  function columnWord(colIdx, colCount) {
    if (colCount <= 1) return '';
    if (colCount === 2) return colIdx === 0 ? '左' : '右';
    if (colCount === 3) return ['左', '中', '右'][colIdx] ?? '';
    return `左から${colIdx + 1}`;
  }
  function defaultCellLabel(rowIdx, rowCount, colIdx, colCount, kind) {
    const col = columnWord(colIdx, colCount);
    let label = rowCount <= 1 ? col : `${rowIdx + 1}段目${col ? '・' + col : ''}`;
    if (!label && kind) label = V1_KINDS[kindOf(kind)];
    return label;
  }
  function computeCells(f) {
    if (!f) return [];
    const rows = layoutRows(f.layout);
    if (!rows.length) return [];
    const W = dimOf(f.width), H = dimOf(f.height), D = dimOf(f.depth);
    const fm = frameMetrics(f);
    const rowCount = rows.length;
    const top = H - fm.top, bottom = fm.bottom;
    const left = -W / 2 + fm.side, right = W / 2 - fm.side;
    const availH = top - bottom - (rowCount - 1) * fm.divider;
    const sumH = rows.reduce((s, r) => s + r.h, 0);
    const depth = D - fm.back;
    const out = [];
    let y1 = top;
    rows.forEach((row, ri) => {
      const y0 = ri === rowCount - 1 ? bottom : y1 - (availH * row.h) / sumH;
      const colCount = row.cells.length;
      const availW = right - left - (colCount - 1) * fm.divider;
      const sumW = row.cells.reduce((s, c) => s + c.w, 0);
      let x0 = left;
      row.cells.forEach((cell, ci) => {
        const x1 = ci === colCount - 1 ? right : x0 + (availW * cell.w) / sumW;
        out.push({
          id: cell.id, kind: cell.kind, label: cell.label || defaultCellLabel(ri, rowCount, ci, colCount, cell.kind),
          row: ri, col: ci, rowCount, colCount, x0, x1, y0, y1, depth, z0: D / 2 - depth, z1: D / 2,
        });
        x0 = x1 + fm.divider;
      });
      y1 = y0 - fm.divider;
    });
    return out;
  }
  return { computeCells, frameMetrics };
})();

// The v1 desk preset grid (centre drawer + a pedestal column in one grid).
const V1_DESK_ROWS = [
  { h: 0.16, kinds: ['drawer', 'drawer'], w: [2, 1], labels: ['センター引き出し', '袖・1段目'] },
  { h: 0.42, kinds: ['void', 'drawer'], w: [2, 1], labels: [null, '袖・2段目'] },
  { h: 0.42, kinds: ['void', 'drawer'], w: [2, 1], labels: [null, '袖・3段目'] },
];

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function legacyCases() {
  const out = FURNITURE.map((f) => ({ ...f }));
  for (const key of Object.keys(V1_FRAMES)) {
    const d = m.PRESETS[key].defaults;
    const rows = key === 'desk' ? V1_DESK_ROWS : d.rows;
    let n = 0;
    out.push({
      id: `v1-${key}`, type: key, name: d.name, width: d.width, depth: d.depth, height: d.height,
      layout: { rows: rows.map((r) => ({ h: r.h, cells: r.kinds.map((kind, i) => ({ id: `${key}-${n++}`, kind, w: r.w?.[i] ?? 1, ...(r.labels?.[i] ? { label: r.labels[i] } : {}) })) })) },
    });
  }
  const rnd = mulberry(20261031);
  const types = [...Object.keys(V1_FRAMES), 'zzz', undefined];
  const kinds = ['drawer', 'shelf', 'door', 'slide', 'void', 'rocket', undefined];
  const num = () => { const r = rnd(); return r < 0.05 ? -1 : r < 0.08 ? 'x' : r < 0.1 ? undefined : r < 0.12 ? '40' : 1 + rnd() * 300; };
  for (let i = 0; i < 300; i++) {
    const rows = [];
    for (let r = 0, rc = Math.floor(rnd() * 8); r < rc; r++) {
      const cells = [];
      for (let c = 0, cc = Math.floor(rnd() * 5); c < cc; c++) {
        const x = rnd();
        if (x < 0.03) { cells.push(null); continue; }
        cells.push({
          id: x < 0.06 ? undefined : `r${i}-${r}-${c}`, kind: kinds[Math.floor(rnd() * kinds.length)],
          w: rnd() < 0.1 ? 'q' : 0.1 + rnd() * 3, ...(rnd() < 0.3 ? { label: rnd() < 0.5 ? ' ラベル ' : '' } : {}),
        });
      }
      rows.push(rnd() < 0.03 ? null : { h: rnd() < 0.1 ? -2 : 0.05 + rnd() * 4, cells });
    }
    const tiny = rnd() < 0.15;
    out.push({
      id: `fz${i}`, type: types[Math.floor(rnd() * types.length)],
      width: tiny ? rnd() * 8 : num(), depth: tiny ? rnd() * 6 : num(), height: tiny ? rnd() * 8 : num(),
      layout: rnd() < 0.03 ? null : { rows },
    });
  }
  return out;
}

test('legacy pieces keep the v1 geometry exactly (sample room, v1 presets, malformed data)', () => {
  const cases = legacyCases();
  assert.ok(cases.length > 300);
  for (const f of cases) {
    const now = m.computeCells(f);
    for (const c of now) {
      assert.equal(c.part, 'main', f.id);
      assert.equal(c.partRole, 'main', f.id);
    }
    assert.deepEqual(now.map(({ part, partRole, ...rest }) => rest), v1.computeCells(f), `${f.id} cells`);
    assert.deepEqual(m.frameMetrics(f), v1.frameMetrics(f), `${f.id} frame`);
    assert.equal(m.deskTop(f), null);
    assert.equal(m.isPartsDesk(f), false);
  }
  // The sample desk is a legacy grid: one part, the old desk frame.
  const parts = m.furnitureParts(byId['f-desk']);
  assert.equal(parts.length, 1);
  assert.deepEqual({ key: parts[0].key, role: parts[0].role, side: parts[0].side, name: parts[0].name }, { key: 'main', role: 'main', side: null, name: '' });
  near(boxOf(parts[0]), [-60, 60, 0, 72, -30, 30]);
  const fm = m.frameMetrics(byId['f-desk']);
  assert.deepEqual(parts[0].m, { left: fm.side, right: fm.side, top: fm.top, bottom: fm.bottom, back: fm.back, divider: fm.divider, side: fm.side });
});

// ------------------------------------------------------------------------------- catalog (§13.2)

// The 68 presets of rounds 0–2; design 2026-11-12's 20 come after them and have their own table (presets88).
test('preset catalog: 68 presets with the metadata of SPEC §13.2 and the designs 2026-11-05 / 2026-11-06 §1', () => {
  assert.deepEqual(m.CATEGORIES, [
    { key: 'desk', label: 'デスク' }, { key: 'bed', label: 'ベッド' }, { key: 'shelf', label: '棚・ラック' },
    { key: 'storage', label: '収納家具' }, { key: 'small', label: '小物入れ' }, { key: 'other', label: 'その他' },
    // design 2026-11-06 §2.1: the categories by place (家じゅうの収納), after その他
    { key: 'kitchen', label: 'キッチン', place: true }, { key: 'washroom', label: '洗面所・トイレ', place: true },
    { key: 'entrance', label: '玄関', place: true }, { key: 'living', label: 'リビング', place: true },
  ]);
  const table = {
    flatdesk: ['平机', 'デスク', 'desk', 'desk', [120, 60, 72], '#c9b08f', '引き出し1つ・足元が広い'],
    desk: ['片袖デスク', 'デスク', 'desk', 'desk', [120, 60, 72], '#d4b48c', '右に引き出し3段'],
    desk2: ['両袖デスク', 'デスク', 'desk', 'desk', [140, 70, 72], '#8b6a4e', '左右に引き出し'],
    studydesk: ['学習机', '学習机', 'desk', 'desk', [100, 60, 120], '#e3d3b8', '上棚・ワゴン付き'],
    ldesk: ['L字デスク', 'L字デスク', 'desk', 'desk', [140, 100, 72], '#6f5644', 'L字・足元ラック付き'],
    rackdesk: ['ラック付きデスク', 'ラック付きデスク', 'desk', 'desk', [120, 60, 108], '#ecebe6', '横に4段のラック'],
    wagondesk: ['ワゴン付きデスク', 'デスク', 'desk', 'desk', [132, 58, 76], '#f1f1ee', 'キャスター付きの大きなワゴン'],
    deskwagon: ['ワゴン', 'ワゴン', 'desk', 'wagon', [36, 58, 76], '#f1f1ee', 'キャスター付き・引き出し5段'],
    dresser: ['ドレッサー', 'ドレッサー', 'desk', 'dresser', [45, 41, 46], '#d9c3a0', '天板の裏に鏡・引き出し'],
    bed: ['収納ベッド', 'ベッド', 'bed', 'bed', [195, 95, 45], '#a67b5b', '下に引き出し2つ'],
    chestbed: ['チェストベッド', 'ベッド', 'bed', 'bed', [200, 100, 88], '#b08a64', '下に引き出し6つ'],
    slatbed: ['すのこベッド', 'ベッド', 'bed', 'slatbed', [196, 98, 55], '#cfb592', '下に収納ケースを置ける'],
    loftbed: ['ロフトベッド', 'ロフトベッド', 'bed', 'loftbed', [205, 105, 180], '#e8e6e1', '上で寝て、下を使える'],
    liftbed: ['跳ね上げ式ベッド', 'ベッド', 'bed', 'liftbed', [212, 120, 80], '#8b6a4e', '床板が上がり、下が大きな収納'],
    miyabed: ['宮棚付きベッド', 'ベッド', 'bed', 'pipebed', [232, 100, 73.5], '#3a3a3c', '頭の側に棚・下が空いている'],
    pipebed: ['パイプベッド', 'ベッド', 'bed', 'pipebed', [202, 98, 45], '#ecebe7', '金属の脚・下が空いている'],
    bunkbed: ['二段ベッド', '二段ベッド', 'bed', 'bunkbed', [208, 106, 148], '#c9a27c', '上と下に寝床・下に収納ケース'],
    bookshelf: ['本棚', '本棚', 'shelf', 'box', [80, 30, 180], '#b98a5e', '5段'],
    colorbox: ['カラーボックス', 'カラーボックス', 'shelf', 'box', [42, 29, 88], '#f2f1ec', '3段'],
    cubeshelf: ['オープンシェルフ', 'オープンシェルフ', 'shelf', 'box', [147, 39, 147], '#f2f1ec', 'マス目の棚（4×4）'],
    steelrack: ['スチールラック', 'スチールラック', 'shelf', 'rack', [90, 45, 180], '#c9ccd1', 'パイプの棚（5段）'],
    hangerrack: ['ハンガーラック', 'ハンガーラック', 'shelf', 'hanger', [110, 50, 170], '#ecebe7', '服を掛けるパイプ・下に棚'],
    doorshelf: ['扉付き本棚', '本棚', 'shelf', 'box', [80, 30, 180], '#d9c3a0', '上が棚・下が扉'],
    slimshelf: ['薄型本棚', '本棚', 'shelf', 'box', [90, 17, 180], '#f2f1ec', '奥行き17cm・8段'],
    glasscase: ['コレクションケース', 'コレクションケース', 'shelf', 'box', [78, 40, 180], '#5a4636', 'ガラスの扉・5段'],
    shelfwagon: ['3段ワゴン', 'ワゴン', 'shelf', 'wagon', [45, 30, 71.5], '#f2f1ec', 'キャスター付き・3段の棚'],
    wallshelf: ['壁に付ける棚', '壁の棚', 'shelf', 'box', [44, 15.5, 19], '#b98a5e', '床から浮かせて壁に付ける'],
    chest: ['タンス', 'タンス', 'storage', 'box', [90, 45, 110], '#8b5e3c', '引き出し5つ'],
    wardrobe: ['クローゼット', 'クローゼット', 'storage', 'box', [90, 58, 180], '#d9c3a0', '扉と引き出し'],
    cabinet: ['キャビネット', 'キャビネット', 'storage', 'box', [80, 40, 90], '#6e5242', '扉・引き出し・棚'],
    wallunit: ['壁面収納', '壁面収納', 'storage', 'box', [120, 40, 180], '#d9c3a0', '扉・棚・引き出し'],
    closet: ['押し入れ', '押し入れ', 'storage', 'closet', [170, 80, 240], '#c9a97e', '天袋・上段・下段'],
    lowchest: ['ローチェスト', 'チェスト', 'storage', 'box', [75, 40, 80], '#b98a5e', '引き出し4段・上に物を置ける'],
    highchest: ['ハイチェスト', 'チェスト', 'storage', 'box', [99, 42, 131], '#d9c3a0', '引き出し6段'],
    tallchest: ['細長いチェスト', 'チェスト', 'storage', 'box', [44, 40, 175], '#f2f1ec', '上が棚・下に引き出し4段'],
    nightstand: ['ナイトテーブル', 'ナイトテーブル', 'storage', 'box', [45, 35, 55], '#b08a64', '引き出しと棚'],
    storagebench: ['収納ベンチ', 'ベンチ', 'storage', 'lidbox', [76, 38, 38], '#a67b5b', '座れる・ふたを開けて使う'],
    lidbox: ['ふた付きの箱', 'ふた付きの箱', 'small', 'lidbox', [40, 30, 25], '#e8e2d6', 'ふたを開けて使う箱'],
    basket: ['ふた付きのかご', 'ふた付きのかご', 'small', 'lidbox', [38, 27, 24], '#b98c58', '編んだかご'],
    drawercase: ['引き出しケース', '引き出しケース', 'small', 'case', [26, 35, 30], '#eef0f2', '小物用・3段'],
    clothcase: ['衣装ケース', '衣装ケース', 'small', 'case', [34, 44.5, 30], '#eef0f2', '深い引き出し1つ'],
    longcase: ['押入れ用ケース', '衣装ケース', 'small', 'case', [40, 65, 24], '#eef0f2', '奥行き65cm・押し入れ向き'],
    lettercase: ['書類ケース', '書類ケース', 'small', 'case', [27.6, 33.5, 25.2], '#e9eaec', 'A4の引き出し5段'],
    openbox: ['収納ボックス', '収納ボックス', 'small', 'bin', [38.5, 26.4, 23.6], '#e9e7e2', 'ふたなし・棚に入れて使う'],
    filebox: ['ファイルボックス', 'ファイルボックス', 'small', 'bin', [10, 27.6, 31.8], '#f3f3f0', 'A4を立てて入れる'],
    custom: ['自由な家具', '家具', 'other', 'box', [60, 40, 90], '#c8a27c', '段や区画を自由に作る'],
    // design 2026-11-06 Appendix A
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
  assert.equal(m.PRESET_KEYS.length, 93);   // + ハンガーラックの形 (design 2026-11-18)
  assert.deepEqual(m.PRESET_KEYS.slice(0, 68), OLD68);
  assert.deepEqual(OLD68, Object.keys(table), 'catalog order');
  const categoryKeys = m.CATEGORIES.map((c) => c.key);
  for (const [key, [label, name, category, style, dims, color, note]] of Object.entries(table)) {
    const p = m.PRESETS[key];
    assert.deepEqual(
      [p.label, p.defaults.name, p.category, p.style, [p.defaults.width, p.defaults.depth, p.defaults.height], p.defaults.color, p.note],
      [label, name, category, style, dims, color, note], key);
    assert.ok(categoryKeys.includes(p.category), key);
    assert.ok(Array.isArray(p.keywords) && p.keywords.length >= 3 && p.keywords.every((k) => typeof k === 'string' && k), key);
    assert.deepEqual(Object.keys(p.frame).sort(), ['back', 'bottom', 'divider', 'side', 'top'], key);
    assert.ok(Object.isFrozen(p) && Object.isFrozen(p.keywords) && Object.isFrozen(p.frame), key);
    assert.equal(m.styleOf(key), style);
  }
  // Frames: the v1 numbers for the v1 keys, SPEC §13.2 for the new ones.
  for (const [key, frame] of Object.entries(V1_FRAMES)) assert.deepEqual(m.PRESETS[key].frame, frame, key);
  const f = (side, top, bottom, back, divider) => ({ side, top, bottom, back, divider });
  const frames = {
    flatdesk: f(2, 3, 0, 6, 2), desk2: f(2, 3, 0, 6, 2), studydesk: f(2, 3, 0, 6, 2), ldesk: f(2, 3, 0, 6, 2), rackdesk: f(2, 3, 0, 6, 2),
    chestbed: f(5, 26, 3, 30, 3), slatbed: f(4, 22, 0, 1, 3), loftbed: f(5, 46, 0, 1, 3), cubeshelf: f(1.6, 1.6, 1.6, 0.6, 1.6),
    steelrack: f(2, 2, 8, 0.3, 2), hangerrack: f(2.5, 5, 9, 0.3, 3), wallunit: f(1.8, 2, 6, 0.6, 1.8),
    lidbox: f(0.9, 2, 0.9, 0.9, 0.9), basket: f(0.9, 2, 0.9, 0.9, 0.9), drawercase: f(0.8, 0.8, 0.8, 0.6, 0.5),
    // design 2026-11-05 §1
    wagondesk: f(2, 3, 0, 6, 2), deskwagon: f(1.5, 1.5, 7, 0.6, 1.2), dresser: f(1.8, 2, 4, 0.6, 1.5),
    liftbed: f(4, 22, 2, 1, 2), miyabed: f(3, 17, 0, 1, 3), pipebed: f(3, 17, 0, 1, 3), bunkbed: f(5, 120, 0, 1, 3),
    doorshelf: f(1.8, 1.8, 6, 0.6, 1.8), slimshelf: f(1.5, 1.5, 4, 0.5, 1.5), glasscase: f(1.8, 2.5, 6, 0.6, 1.2),
    shelfwagon: f(1.5, 1.5, 7, 0.6, 1.5), wallshelf: f(1.2, 1.2, 1.2, 0.5, 1.2),
    lowchest: f(2, 2.5, 7, 0.6, 1.5), highchest: f(2, 2.5, 7, 0.6, 1.5), tallchest: f(1.8, 1.8, 6, 0.6, 1.5),
    nightstand: f(1.8, 2, 5, 0.6, 1.5), storagebench: f(1.5, 2.5, 1.5, 1.5, 1.5),
    clothcase: f(0.8, 0.8, 0.8, 0.6, 0.5), longcase: f(0.8, 0.8, 0.8, 0.6, 0.5), lettercase: f(0.8, 0.8, 0.8, 0.6, 0.4),
    openbox: f(0.8, 0, 0.8, 0.8, 0.8), filebox: f(0.8, 0, 0.8, 0.8, 0.8),
    // design 2026-11-06 Appendix A
    cupboard: f(1.8, 3, 9, 2.5, 2.5), kitchenboard: f(2.5, 6, 8, 2, 2), systemkitchen: f(1.8, 4, 10, 8, 1),
    wallcabinet: f(1.8, 1.8, 1.8, 0.6, 1.8), kitchencounter: f(1.5, 2.5, 7, 7, 1.5), gapwagon: f(2.25, 2, 10.5, 5.5, 3),
    binrack: f(2, 2, 1, 3, 2), pantry: f(1.8, 2, 8, 0.6, 1.8), vanity: f(1.8, 12, 8, 0.6, 1.8),
    laundryrack: f(2, 2, 2, 0.3, 2), sanitarychest: f(1.8, 1.8, 0, 0.6, 1.5), laundrywagon: f(0.5, 0, 8, 0.5, 0),
    toiletrack: f(1.5, 1.8, 2.2, 0.5, 1.5), shoebox: f(1.8, 2, 10, 0.6, 1.5), tallshoebox: f(1.8, 2, 10, 1.5, 1.5),
    shoerack: f(2, 1.8, 3, 0.3, 1.2), umbrellastand: f(0.8, 0, 0.8, 0.8, 0.8), tvboard: f(1.8, 2.5, 5.5, 3.2, 1.8),
    centertable: f(4, 2.5, 0, 1, 1.5), undercounter: f(1.5, 2.5, 3, 0.6, 1.5), randoseru: f(1.5, 1.8, 5.5, 1.5, 1.5),
    toyrack: f(1.8, 1.8, 3.6, 0.6, 1.8),
  };
  for (const [key, frame] of Object.entries(frames)) assert.deepEqual(m.PRESETS[key].frame, frame, key);
  // Placement hints (omitted = holdsOnTop true / placeOnTop false), the looks and the one wall piece. A top that is a
  // lid (ドレッサー, 収納ベンチ) holds nothing, nor does any bed; the new cases and bins are boxes.
  const noTop = ['bed', 'chestbed', 'slatbed', 'loftbed', 'steelrack', 'hangerrack', 'lidbox', 'basket', 'drawercase',
    'dresser', 'liftbed', 'miyabed', 'pipebed', 'bunkbed', 'wallshelf', 'storagebench',
    'clothcase', 'longcase', 'lettercase', 'openbox', 'filebox',
    'wallcabinet', 'gapwagon', 'vanity', 'laundryrack', 'laundrywagon', 'umbrellastand'];   // design 2026-11-06 §1.6
  const onTop = ['lidbox', 'basket', 'drawercase', 'clothcase', 'longcase', 'lettercase', 'openbox', 'filebox'];
  const looks = { basket: 'basket', glasscase: 'glass', storagebench: 'wood', filebox: 'file',
    cupboard: 'cupboard', gapwagon: 'side', laundrywagon: 'laundry', toyrack: 'bins' };
  for (const key of OLD68) {
    assert.equal(m.PRESETS[key].holdsOnTop ?? true, !noTop.includes(key), `${key} holdsOnTop`);
    assert.equal(m.PRESETS[key].placeOnTop ?? false, onTop.includes(key), `${key} placeOnTop`);
    assert.equal(m.PRESETS[key].look, looks[key], `${key} look`);
    assert.equal(m.PRESETS[key].wall, ['wallshelf', 'wallcabinet'].includes(key) ? true : undefined, `${key} wall`);
  }
  assert.equal(m.PRESETS.wallshelf.defaults.y, 120);
  assert.equal(m.PRESETS.wallcabinet.defaults.y, 150);
  // Compositions of the new presets (rows top → bottom).
  const comp = (k) => m.PRESETS[k].defaults.rows.map((r) => [r.h, r.kinds.join('+'), (r.labels ?? []).filter(Boolean).join('+')]);
  assert.deepEqual(comp('flatdesk'), [[0.18, 'drawer', 'センター引き出し'], [0.82, 'void', '']]);
  assert.deepEqual(comp('chestbed'), [[1, 'drawer+drawer+drawer', ''], [1, 'drawer+drawer+drawer', '']]);
  assert.deepEqual(comp('slatbed'), [[1, 'shelf', 'ベッド下']]);
  assert.deepEqual(comp('loftbed'), [[1, 'shelf', 'ベッド下']]);
  assert.deepEqual(comp('cubeshelf'), Array(4).fill([1, 'shelf+shelf+shelf+shelf', '']));
  assert.deepEqual(comp('steelrack'), Array(5).fill([1, 'shelf', '']));
  assert.deepEqual(comp('hangerrack'), [[5, 'hang', 'ハンガー'], [1, 'shelf', '下の棚']]);
  assert.deepEqual(comp('wallunit'), [[1.6, 'door+door', ''], [1.2, 'shelf+shelf', ''], [0.8, 'drawer+drawer', '']]);
  assert.deepEqual(comp('lidbox'), [[1, 'lid', '箱の中']]);
  assert.deepEqual(comp('basket'), [[1, 'lid', 'かごの中']]);
  assert.deepEqual(comp('drawercase'), Array(3).fill([1, 'drawer', '']));
  // design 2026-11-05 §1
  const drawers5 = [[0.8, 'drawer', ''], [1, 'drawer', ''], [1, 'drawer', ''], [1, 'drawer', ''], [1.1, 'drawer', '']];
  assert.deepEqual(comp('wagondesk'), [[1, 'void', '']]);
  assert.deepEqual(comp('deskwagon'), drawers5);
  assert.deepEqual(comp('dresser'), [[0.32, 'lid', '天板の下'], [0.3, 'drawer', ''], [0.38, 'shelf', '']]);
  assert.deepEqual(comp('liftbed'), [[1, 'lid+lid', '足側+頭側']]);
  for (const k of ['miyabed', 'pipebed', 'bunkbed']) assert.deepEqual(comp(k), [[1, 'shelf', 'ベッド下']], k);
  assert.deepEqual(comp('doorshelf'), [...Array(4).fill([1, 'shelf', '']), [1.6, 'door+door', '']]);
  assert.deepEqual(comp('slimshelf'), Array(8).fill([1, 'shelf', '']));
  assert.deepEqual(comp('glasscase'), Array(5).fill([1, 'door+door', '']));
  assert.deepEqual(comp('shelfwagon'), Array(3).fill([1, 'shelf', '']));
  assert.deepEqual(comp('wallshelf'), [[1, 'shelf', '']]);
  assert.deepEqual(comp('lowchest'), [[0.8, 'drawer+drawer', ''], [1, 'drawer', ''], [1, 'drawer', ''], [1.1, 'drawer', '']]);
  assert.deepEqual(comp('highchest'),
    [[0.8, 'drawer', ''], [0.8, 'drawer', ''], [0.9, 'drawer+drawer', ''], [1, 'drawer', ''], [1, 'drawer', ''], [1.1, 'drawer', '']]);
  assert.deepEqual(comp('tallchest'),
    [[1.2, 'shelf', ''], [1.2, 'shelf', ''], [0.8, 'drawer', ''], [0.8, 'drawer', ''], [0.8, 'drawer', ''], [0.9, 'drawer', '']]);
  assert.deepEqual(comp('nightstand'), [[0.4, 'drawer', ''], [0.6, 'shelf', '']]);
  assert.deepEqual(comp('storagebench'), [[1, 'lid', 'ベンチの中']]);
  for (const k of ['clothcase', 'longcase']) assert.deepEqual(comp(k), [[1, 'drawer', '']], k);
  assert.deepEqual(comp('lettercase'), Array(5).fill([1, 'drawer', '']));
  for (const k of ['openbox', 'filebox']) assert.deepEqual(comp(k), [[1, 'shelf', '箱の中']], k);
  const blocks = (k) => (m.PRESETS[k].defaults.blocks ?? []).map((b) => [b.role, b.side ?? null, b.w ?? null, b.d ?? null, b.h ?? null, b.rows.map((r) => `${r.h}:${r.kinds.join('+')}`)]);
  assert.deepEqual(blocks('flatdesk'), []);
  assert.deepEqual(blocks('desk'), [['pedestal', 'right', 40, null, null, ['1:drawer', '1:drawer', '1.3:drawer']]]);
  assert.deepEqual(blocks('desk2'), [['pedestal', 'left', 40, null, null, ['1:drawer', '1:drawer', '1.3:drawer']], ['pedestal', 'right', 40, null, null, ['1:drawer', '1:drawer', '1.3:drawer']]]);
  assert.deepEqual(blocks('studydesk'), [['wagon', 'right', 40, 45, 58, ['1:drawer', '1:drawer', '1:drawer']], ['hutch', null, null, 25, null, ['1:shelf+shelf']]]);
  assert.deepEqual(blocks('ldesk'), [['pedestal', 'left', 35, null, null, ['1:shelf', '1:shelf']], ['wing', 'right', 45, null, null, ['1:shelf', '1:shelf']]]);
  assert.deepEqual(blocks('rackdesk'), [['rack', 'right', 30, null, null, ['1:shelf', '1:shelf', '1:shelf', '1:shelf']]]);
  assert.deepEqual(blocks('wagondesk'), [['wagon', 'right', 36, 53, 71, ['0.8:drawer', '1:drawer', '1:drawer', '1:drawer', '1.1:drawer']]]);
  assert.deepEqual(blocks('liftbed'), [['miya', null, null, 16, 20, ['1:shelf']]]);
  assert.deepEqual(blocks('miyabed'), [['miya', null, null, 30, 22, ['1:shelf']]]);
  for (const k of ['liftbed', 'miyabed']) assert.deepEqual(m.PRESETS[k].defaults.blocks[0].rows[0].labels, ['宮棚'], k);
  const withBlocks = ['desk', 'desk2', 'studydesk', 'ldesk', 'rackdesk', 'wagondesk', 'liftbed', 'miyabed', 'vanity'];
  for (const k of OLD68) assert.equal(blocks(k).length > 0, withBlocks.includes(k), `${k} parts`);
  assert.deepEqual(m.PRESETS.studydesk.defaults.desk, { topH: 72 });
  assert.deepEqual(m.PRESETS.ldesk.defaults.desk, { mainD: 60 });
  assert.deepEqual(m.PRESETS.rackdesk.defaults.desk, { topH: 70 });
});

test('every preset: valid, ≥ 1 storage cell, cells nested in their parts, parts in the piece', () => {
  for (const key of m.PRESET_KEYS) {
    const f = m.createFurniture(key);
    assert.deepEqual(m.validateFurniture(f), [], key);
    assert.ok(m.storageCells(f).length >= 1, key);
    const { parts, cells } = checkNesting(f, key);
    const ids = m.layoutCellIds(f.layout);
    assert.equal(new Set(ids).size, ids.length, `${key} ids unique across parts`);
    assert.deepEqual(new Set(cells.map((c) => c.id)), new Set(ids), `${key} computeCells covers every part`);
    assert.equal(parts.length, 1 + (f.layout.blocks?.length ?? 0), key);
    assert.equal(m.isPartsDesk(f), m.styleOf(f) === 'desk', key);
    // (floorbed, longchestbed: round 3's beds with a 宮棚, design 2026-11-12 Appendix A)
    assert.equal(m.isPartsBed(f), ['liftbed', 'miyabed', 'floorbed', 'longchestbed'].includes(key), key);
    assert.equal(m.hasParts(f), m.isPartsDesk(f) || m.isPartsBed(f) || m.isPartsVanity(f), key);
    // ≥ 9 cm, but for the thin presets of design 2026-11-05 §1 (as sold) and the ふた of three beds of design
    // 2026-11-12 (the cell is the band above the drawers; its compartment is lidBedLayout's); never under
    // LIMITS.minCell.
    const side = { lettercase: 4, filebox: 8, floorbed: 6, longchestbed: 5, tatamibed: 6 }[key] ?? 9;
    for (const c of m.storageCells(f)) {
      assert.ok(c.x1 - c.x0 >= side && c.y1 - c.y0 >= side, `${key} ${c.label} is usable`);
      assert.ok(c.x1 - c.x0 >= m.LIMITS.minCell && c.y1 - c.y0 >= m.LIMITS.minCell, `${key} ${c.label} ≥ minCell`);
    }
  }
});

test('createFurniture builds desk and blocks with fresh ids', () => {
  const a = m.createFurniture('studydesk');
  const b = m.createFurniture('studydesk');
  assert.deepEqual(a.layout.desk, { topH: 72 });
  assert.notEqual(a.layout.desk, m.PRESETS.studydesk.defaults.desk);
  for (const block of a.layout.blocks) assert.match(block.id, /^b[a-z0-9]{8}$/);
  assert.notDeepEqual(a.layout.blocks.map((x) => x.id), b.layout.blocks.map((x) => x.id));
  assert.deepEqual(a.layout.blocks.map((x) => [x.role, x.side ?? null, x.w ?? null, x.d ?? null, x.h ?? null]),
    [['wagon', 'right', 40, 45, 58], ['hutch', null, null, 25, null]]);
  assert.equal(new Set([...m.layoutCellIds(a.layout), ...m.layoutCellIds(b.layout)]).size, 2 * m.layoutCellIds(a.layout).length);
  assert.deepEqual(m.normalizeLayout(a.layout), a.layout, 'already normalized');
  assert.equal(m.createFurniture('bookshelf').layout.blocks, undefined);
  assert.equal(m.createFurniture('flatdesk').layout.blocks.length, 0);
});

test('kindsFor, styleOf, partName, defaultCellLabel and the new kinds', () => {
  assert.deepEqual(m.CELL_KINDS.hang, { label: 'ハンガー掛け' });
  assert.deepEqual(m.CELL_KINDS.lid, { label: 'ふた' });
  const ALL = ['drawer', 'shelf', 'door', 'slide', 'hang', 'void'];
  const expect = {
    lidbox: ['lid', 'shelf'], basket: ['lid', 'shelf'], drawercase: ['drawer', 'shelf'], hangerrack: ['hang', 'shelf', 'void'],
    bookshelf: ALL, desk: ALL, studydesk: ALL, bed: ALL, slatbed: ALL, loftbed: ALL, steelrack: ALL, closet: ALL, custom: ALL,
    // design 2026-11-05 §2.1: the new styles; the new pieces of the old styles offer what their style does.
    deskwagon: ['drawer', 'shelf', 'door', 'void'], shelfwagon: ['drawer', 'shelf', 'door', 'void'],
    openbox: ['shelf'], filebox: ['shelf'], liftbed: ['lid', 'void'], pipebed: ['shelf', 'void'], miyabed: ['shelf', 'void'],
    bunkbed: ['shelf', 'void'], dresser: ['lid', 'drawer', 'shelf', 'door', 'void'],
    storagebench: ['lid', 'shelf'], clothcase: ['drawer', 'shelf'], longcase: ['drawer', 'shelf'], lettercase: ['drawer', 'shelf'],
    wagondesk: ALL, chestbed: ALL, doorshelf: ALL, slimshelf: ALL, glasscase: ALL, wallshelf: ALL, lowchest: ALL,
    highchest: ALL, tallchest: ALL, nightstand: ALL,
  };
  for (const [type, kinds] of Object.entries(expect)) {
    assert.deepEqual(m.kindsFor({ type }), kinds, type);
    assert.deepEqual(m.kindsFor(m.createFurniture(type), 'b12345678', 3), kinds, `${type} part/row`);
  }
  assert.deepEqual(m.kindsFor({ type: 'zzz' }), ALL);
  assert.deepEqual(m.kindsFor(null), ALL);
  const offered = m.kindsFor({ type: 'lidbox' });
  offered.push('door');
  assert.deepEqual(m.kindsFor({ type: 'lidbox' }), ['lid', 'shelf'], 'a fresh list each time');
  // A stored kind outside the list still renders.
  const box = { ...m.createFurniture('lidbox'), layout: { rows: [{ h: 1, cells: [{ id: 'x', kind: 'door', w: 1 }] }] } };
  assert.equal(m.computeCells(box)[0].kind, 'door');

  assert.equal(m.styleOf('basket'), 'lidbox');
  assert.equal(m.styleOf({ type: 'hangerrack' }), 'hanger');
  assert.equal(m.styleOf({ type: 'nope' }), 'box');
  assert.equal(m.styleOf(null), 'box');
  assert.equal(m.styleOf(undefined), 'box');

  assert.equal(m.partName('main'), '天板下');
  assert.equal(m.partName('pedestal', 'left'), '左袖');
  assert.equal(m.partName('pedestal', 'right'), '右袖');
  assert.equal(m.partName('hutch'), '上棚');
  assert.equal(m.partName('wagon', 'left'), 'ワゴン');
  assert.equal(m.partName('rack', 'left'), '左ラック');
  assert.equal(m.partName('rack', 'right'), '右ラック');
  assert.equal(m.partName('wing', 'right'), 'L字側');
  assert.equal(m.partName('rocket'), '');

  const L = m.defaultCellLabel;
  assert.equal(L(0, 3, 0, 1, 'drawer', '右袖'), '右袖・1段目');
  assert.equal(L(0, 1, 0, 2, 'shelf', '上棚'), '上棚・左');
  assert.equal(L(1, 2, 1, 3, 'shelf', 'L字側'), 'L字側・2段目・中');
  assert.equal(L(0, 1, 0, 1, 'drawer', 'ワゴン'), 'ワゴン');
  assert.equal(L(0, 1, 0, 1, 'drawer', '  '), '引き出し');
  assert.equal(L(0, 1, 0, 1, 'hang'), 'ハンガー掛け');
  assert.equal(L(0, 1, 0, 1, 'lid'), 'ふた');
  assert.equal(L(2, 3, 0, 1, 'shelf'), '3段目', 'main-part labels unchanged');
});

test('searchPresets: label > keyword > category > note, catalog order on ties', () => {
  assert.deepEqual(m.searchPresets(''), [...m.PRESET_KEYS]);
  assert.deepEqual(m.searchPresets('   '), [...m.PRESET_KEYS]);
  assert.deepEqual(m.searchPresets(null), [...m.PRESET_KEYS]);
  m.searchPresets('').pop();
  assert.equal(m.searchPresets('').length, 93, 'a fresh list each time');
  assert.deepEqual(m.searchPresets('').slice(0, 68), OLD68);
  // The pins of older words read the 68 older keys of a result (design 2026-11-12 §2.6: a round-3 preset may match
  // an older word; the older ones keep their order). presets88 pins whole results.
  const search = (q) => old68(m.searchPresets(q));
  assert.deepEqual(search('机'), ['flatdesk', 'studydesk', 'desk', 'desk2', 'ldesk', 'rackdesk', 'wagondesk', 'deskwagon']);
  const beds = ['bed', 'chestbed', 'slatbed', 'loftbed', 'liftbed', 'miyabed', 'pipebed', 'bunkbed', 'nightstand'];
  assert.deepEqual(search('ベッド'), beds, 'ナイトテーブル by its keyword ベッドサイド');
  assert.deepEqual(search('べっど'), beds, 'kana-insensitive');
  assert.deepEqual(search('ラック').slice(0, 3), ['rackdesk', 'steelrack', 'hangerrack'], 'label prefix, then labels');
  assert.equal(m.searchPresets('ラック').at(-1), 'ldesk', 'a note match comes last');
  assert.deepEqual(search('箱'), ['lidbox', 'binrack', 'shoebox', 'tallshoebox', 'basket', 'drawercase', 'clothcase',
    'longcase', 'lettercase', 'openbox', 'filebox', 'bookshelf', 'shoerack', 'toyrack'], 'design 2026-11-06 §1.5');
  assert.deepEqual(search('ふた かご'), ['basket'], 'every word must match');
  assert.deepEqual(search('小物'),
    ['drawercase', 'lidbox', 'basket', 'clothcase', 'longcase', 'lettercase', 'openbox', 'filebox'], 'keyword before category');
  assert.deepEqual(search('服'), ['hangerrack', 'chest', 'wardrobe', 'lowchest', 'highchest', 'clothcase', 'longcase']);
  assert.ok(m.searchPresets('たな').includes('bookshelf') && m.searchPresets('たな').includes('steelrack'));
  assert.deepEqual(search('ｌ字'), ['ldesk'], 'NFKC + lower case');
  assert.deepEqual(search('すのこ'), ['slatbed']);
  assert.deepEqual(m.searchPresets('zzz'), []);
  assert.deepEqual(m.searchPresets({}), []);
});

// ------------------------------------------------------------------------- desk parts geometry

test('desk parts geometry follows SPEC §13.3 for every desk preset', () => {
  const frame = (p) => [p.m.left, p.m.right, p.m.top, p.m.bottom, p.m.back, p.m.divider];
  // 片袖デスク: knee space with legs on the left, pedestal against the right edge.
  const desk = m.createFurniture('desk');
  let parts = m.furnitureParts(desk);
  assert.deepEqual(parts.map((p) => [p.role, p.side, p.name]), [['main', null, '天板下'], ['pedestal', 'right', '右袖']]);
  assert.equal(parts[0].key, 'main');
  assert.equal(parts[1].key, desk.layout.blocks[0].id);
  near(boxOf(parts[0]), [-60, 20, 0, 69, -30, 30], 'main');
  near(frame(parts[0]), [2, 0, 0, 0, 6, 2], 'main frame: a leg only where nothing stands');
  near(boxOf(parts[1]), [20, 60, 0, 69, -30, 30], 'pedestal');
  near(frame(parts[1]), [1.8, 1.8, 0, 5, 0.6, 1.5], 'pedestal frame');
  assert.deepEqual(m.deskTop(desk), { y0: 69, y1: 72, rects: [{ x0: -60, x1: 60, z0: -30, z1: 30 }] });
  const cells = m.computeCells(desk);
  assert.deepEqual(cells.map((c) => [c.label, c.part === 'main' ? 'main' : 'block', c.row, c.rowCount]),
    [['センター引き出し', 'main', 0, 2], ['2段目', 'main', 1, 2], ['右袖・1段目', 'block', 0, 3], ['右袖・2段目', 'block', 1, 3], ['右袖・3段目', 'block', 2, 3]]);
  const knee = cells[1];
  near([knee.x0, knee.x1, knee.y0, knee.y1], [-58, 20, 0, 54.94], 'knee space');
  near([cells[2].z0, cells[2].z1, cells[2].depth], [-29.4, 30, 59.4], 'pedestal drawer depth');
  near([cells[4].y0], [5], 'plinth under the pedestal');

  // 両袖デスク
  const desk2 = m.createFurniture('desk2');
  parts = m.furnitureParts(desk2);
  assert.deepEqual(parts.map((p) => p.name), ['天板下', '左袖', '右袖']);
  near(boxOf(parts[0]), [-30, 30, 0, 69, -35, 35]);
  near(frame(parts[0]).slice(0, 2), [0, 0], 'no legs between two pedestals');
  near(boxOf(parts[1]), [-70, -30, 0, 69, -35, 35]);
  near(boxOf(parts[2]), [30, 70, 0, 69, -35, 35]);

  // 学習机: the hutch stands on the top board, the wagon rolls in the knee space.
  const study = m.createFurniture('studydesk');
  parts = m.furnitureParts(study);
  assert.deepEqual(parts.map((p) => p.name), ['天板下', 'ワゴン', '上棚']);
  near(boxOf(parts[0]), [-50, 50, 0, 69, -30, 30], 'main');
  near(boxOf(parts[1]), [7, 47, 0, 54.94, -16, 29], 'wagon: 1 cm in from the leg, 2 cm under the drawer, 1 cm behind the front');
  near(frame(parts[1]), [1.5, 1.5, 1.5, 7, 0.6, 1.2], 'wagon frame (casters)');
  near(boxOf(parts[2]), [-50, 50, 72, 120, -30, -5], 'hutch');
  near(frame(parts[2]), [1.8, 1.8, 1.8, 0, 0.6, 1.8], 'hutch frame');
  assert.deepEqual(m.deskTop(study), { y0: 69, y1: 72, rects: [{ x0: -50, x1: 50, z0: -30, z1: 30 }] });
  assert.deepEqual(m.computeCells(study).map((c) => c.label),
    ['センター引き出し', '2段目', 'ワゴン・1段目', 'ワゴン・2段目', 'ワゴン・3段目', '上棚・左', '上棚・右']);

  // L字デスク: the wing reaches the front, its storage ≤ 50 cm deep; the top has a second rect.
  const ldesk = m.createFurniture('ldesk');
  parts = m.furnitureParts(ldesk);
  assert.deepEqual(parts.map((p) => p.name), ['天板下', '左袖', 'L字側']);
  near(boxOf(parts[0]), [-35, 25, 0, 69, -50, 10], 'main');
  near(frame(parts[0]).slice(0, 2), [0, 0]);
  near(boxOf(parts[1]), [-70, -35, 0, 69, -50, 10], 'pedestal');
  near(boxOf(parts[2]), [25, 70, 0, 69, -50, 50], 'wing');
  near(frame(parts[2]), [1.8, 1.8, 0, 3, 50, 1.8], 'wing frame');
  const wingCell = m.computeCells(ldesk).find((c) => c.partRole === 'wing');
  near([wingCell.depth, wingCell.z1], [50, 50]);
  assert.deepEqual(m.deskTop(ldesk), { y0: 69, y1: 72, rects: [{ x0: -70, x1: 70, z0: -50, z1: 10 }, { x0: 25, x1: 70, z0: 10, z1: 50 }] });

  // ラック付きデスク: the rack stands on the floor beside the top, full height.
  const rackdesk = m.createFurniture('rackdesk');
  parts = m.furnitureParts(rackdesk);
  assert.deepEqual(parts.map((p) => p.name), ['天板下', '右ラック']);
  near(boxOf(parts[0]), [-60, 30, 0, 67, -30, 30], 'main');
  near(frame(parts[0]).slice(0, 2), [2, 0]);
  near(boxOf(parts[1]), [30, 60, 0, 108, -30, 30], 'rack');
  near(frame(parts[1]), [1.8, 1.8, 1.8, 3, 0.6, 1.8], 'rack frame');
  assert.deepEqual(m.deskTop(rackdesk), { y0: 67, y1: 70, rects: [{ x0: -60, x1: 30, z0: -30, z1: 30 }] });

  // 平机: parts mode without parts; legs on both sides.
  const flat = m.createFurniture('flatdesk');
  parts = m.furnitureParts(flat);
  assert.equal(parts.length, 1);
  near(boxOf(parts[0]), [-60, 60, 0, 69, -30, 30]);
  near(frame(parts[0]).slice(0, 2), [2, 2]);
  assert.deepEqual(m.deskTop(flat), { y0: 69, y1: 72, rects: [{ x0: -60, x1: 60, z0: -30, z1: 30 }] });
});

test('every part role and side: left mirrors right, everything nests', () => {
  const flip = (s) => (s === 'left' ? 'right' : s === 'right' ? 'left' : s);
  const combos = [
    { blocks: () => [{ id: 'p', role: 'pedestal', side: 'left', w: 30, rows: R('door', 2) }] },
    { blocks: () => [{ id: 'g', role: 'wagon', side: 'left', rows: R('drawer', 3) }] },
    { blocks: () => [{ id: 'r', role: 'rack', side: 'left', w: 25, rows: R('shelf', 4) }, { id: 'h', role: 'hutch', d: 30, rows: R('shelf', 2, 3) }], desk: { topH: 75 }, height: 120 },
    { blocks: () => [{ id: 'w', role: 'wing', side: 'left', w: 50, rows: R('shelf', 2) }, { id: 'p', role: 'pedestal', side: 'right', rows: R('drawer', 3) }], desk: { mainD: 60 }, depth: 110 },
    {
      blocks: () => [
        { id: 'p', role: 'pedestal', side: 'right', rows: R('drawer', 3) }, { id: 'w', role: 'wing', side: 'left', rows: R('shelf', 2) },
        { id: 'g', role: 'wagon', side: 'left', rows: R('drawer', 2) }, { id: 'r', role: 'rack', side: 'right', rows: R('shelf', 5) },
        { id: 'h', role: 'hutch', rows: R('shelf', 1, 2) },
      ],
      desk: { topH: 72, mainD: 65 }, width: 200, depth: 105, height: 125,
    },
    { blocks: () => [{ id: 'p', role: 'pedestal', side: 'left', rows: R('drawer', 3) }, { id: 'q', role: 'pedestal', side: 'right', rows: R('shelf', 2) }, { id: 'g', role: 'wagon', side: 'right', rows: R('drawer', 3) }], width: 160 },
  ];
  for (const [i, combo] of combos.entries()) {
    const blocks = combo.blocks();
    const left = partsDesk(blocks, combo);
    const right = partsDesk(blocks.map((b) => ({ ...b, ...(b.side ? { side: flip(b.side) } : {}) })), { ...combo, rows: left.layout.rows });
    for (const f of [left, right]) {
      assert.deepEqual(m.validateFurniture(f), [], `combo ${i}`);
      checkNesting(f, `combo ${i}`);
    }
    const a = m.furnitureParts(left), b = m.furnitureParts(right);
    assert.equal(a.length, blocks.length + 1);
    for (const p of a) {
      const q = b.find((x) => x.key === p.key);
      assert.equal(q.role, p.role);
      assert.equal(q.side, flip(p.side));
      assert.equal(q.name, m.partName(p.role, flip(p.side)));
      near(boxOf(q), [-p.x1, -p.x0, p.y0, p.y1, p.z0, p.z1], `combo ${i} ${p.role}`);
      near([q.m.left, q.m.right, q.m.top, q.m.bottom, q.m.back, q.m.divider], [p.m.right, p.m.left, p.m.top, p.m.bottom, p.m.back, p.m.divider]);
    }
    const ta = m.deskTop(left), tb = m.deskTop(right);
    assert.deepEqual([ta.y0, ta.y1], [tb.y0, tb.y1]);
    ta.rects.forEach((r, j) => near([tb.rects[j].x0, tb.rects[j].x1, tb.rects[j].z0, tb.rects[j].z1], [-r.x1, -r.x0, r.z0, r.z1]));
    // Cell order = part order: main, pedestal L, pedestal R, wing, wagon, rack L, rack R, hutch.
    const ORDER = ['main', 'pedestal:left', 'pedestal:right', 'wing', 'wagon', 'rack:left', 'rack:right', 'hutch'];
    const rank = (c) => {
      const p = a.find((x) => x.key === c.part);
      return ORDER.indexOf(p.role === 'pedestal' || p.role === 'rack' ? `${p.role}:${p.side}` : p.role);
    };
    const ranks = m.computeCells(left).map(rank);
    assert.deepEqual(ranks, [...ranks].sort((x, y) => x - y), `combo ${i} part order`);
  }
  // Together: parts sit side by side, the wagon under the main part's drawers, the hutch above the top board.
  const all = partsDesk(combos[4].blocks(), combos[4]);
  const parts = m.furnitureParts(all);
  const top = m.deskTop(all);
  near([top.y0, top.y1], [69, 72]);
  const p = (role) => parts.find((x) => x.role === role);
  close(p('rack').x0, 100 - 30);
  close(p('pedestal').x1, p('rack').x0, 'pedestal against the rack');
  close(p('wing').x0, -100);
  close(p('main').x0, p('wing').x1);
  close(p('main').x1, p('pedestal').x0);
  assert.ok(p('wagon').x0 >= p('main').x0 && p('wagon').x1 <= p('main').x1 && p('wagon').y1 <= 69);
  close(p('wagon').x0, p('main').x0 + 1, 'wagon 1 cm from the main part side (no leg next to the wing)');
  close(p('hutch').y0, 72);
  near([p('hutch').x0, p('hutch').x1], [-100, 70]);
  assert.deepEqual(top.rects.length, 2);
});

test('odd stored parts data still gives well-formed geometry', () => {
  // A pedestal on the wing's side (the editor never makes it) and sizes far outside every range.
  const odd = partsDesk([
    { id: 'p', role: 'pedestal', side: 'left', w: 500, rows: R('drawer', 2) },
    { id: 'w', role: 'wing', side: 'left', w: 500, rows: R('shelf', 2) },
    { id: 'q', role: 'pedestal', side: 'right', w: 500, rows: R('drawer', 2) },
    { id: 'r', role: 'rack', side: 'right', w: 500, rows: R('shelf', 2) },
    { id: 'h', role: 'hutch', d: 500, rows: R('shelf', 1) },
    { id: 'g', role: 'wagon', side: 'right', w: 500, d: 500, h: 500, rows: R('drawer', 1) },
  ], { desk: { topH: 5000, mainD: -20 }, width: 150, depth: 90, height: 150 });
  const { parts } = checkNesting(odd, 'odd');
  const main = parts[0];
  assert.ok(main.x1 - main.x0 > 0, 'the knee space keeps some width');
  const top = m.deskTop(odd);
  assert.ok(top.y1 <= 150 - 10 + EPS && top.y0 >= 0);
  // Tiny pieces: nothing turns inside out.
  for (const [w, d, h] of [[5, 5, 5], [20, 8, 12], [600, 600, 600]]) {
    const f = { ...odd, width: w, depth: d, height: h };
    for (const part of m.furnitureParts(f)) {
      assert.ok(part.x0 <= part.x1 && part.y0 <= part.y1 && part.z0 <= part.z1, `${w}×${d}×${h} ${part.role}`);
      assert.ok(part.x0 >= -w / 2 - EPS && part.x1 <= w / 2 + EPS && part.y1 <= h + EPS && part.z1 <= d / 2 + EPS);
    }
    for (const c of m.computeCells(f)) assert.ok([c.x0, c.x1, c.y0, c.y1, c.z0, c.z1].every(Number.isFinite));
  }
  // Unknown roles and sides, a second block of a slot and missing ids are left out or given placeholders.
  const messy = partsDesk([{ role: 'pedestal', side: 'left', rows: [{ cells: [{ kind: 'drawer' }] }] }, { role: 'pedestal', side: 'left', rows: R('shelf') }, { role: 'rocket' }, { role: 'rack', side: 'up' }, null]);
  const parts2 = m.furnitureParts(messy);
  assert.deepEqual(parts2.map((x) => x.role), ['main', 'pedestal']);
  assert.equal(parts2[1].key, 'block-0');
  assert.equal(m.computeCells(messy).find((c) => c.part === 'block-0').kind, 'drawer');
});

// ------------------------------------------------------------------------------- desk parts editing

test('applyDeskPart: センター引き出し and 袖 (ids kept, removed reported)', () => {
  const desk = m.deepFreeze(m.createFurniture('desk'));
  const ped = blockOf(desk.layout, 'pedestal', 'right');
  const pedIds = idsOf(ped.rows);
  const center = desk.layout.rows[0].cells[0].id;

  let r = apply(desk, { part: 'center', on: false });
  assert.deepEqual(kindsOf(r.patch.layout.rows), [['void']]);
  assert.deepEqual(r.removed, [center]);
  assert.equal(r.note, '');
  assert.deepEqual(Object.keys(r.patch), ['layout'], 'no size change');
  assert.equal(m.deskSummary(r.f).center, false);
  const back = apply(r.f, { part: 'center', on: true });
  assert.deepEqual(kindsOf(back.patch.layout.rows), [['drawer'], ['void']]);
  assert.equal(back.patch.layout.rows[0].h, 0.18);
  assert.equal(m.computeCells(back.f)[0].label, 'センター引き出し');
  r = apply(desk, { part: 'center', on: true });
  assert.deepEqual(r.patch.layout, desk.layout, 'already there: nothing changes');
  assert.deepEqual(r.removed, []);

  r = apply(desk, { part: 'pedestal', side: 'right', kind: 'shelf' });
  const shelf = blockOf(r.patch.layout, 'pedestal', 'right');
  assert.deepEqual(idsOf(shelf.rows), pedIds, 'a kind change keeps ids');
  assert.ok(shelf.rows.every((row) => row.cells.every((c) => c.kind === 'shelf')));
  assert.equal(shelf.id, ped.id);

  r = apply(desk, { part: 'pedestal', side: 'right', n: 5 });
  const five = blockOf(r.patch.layout, 'pedestal', 'right');
  assert.equal(five.rows.length, 5);
  assert.deepEqual(idsOf(five.rows).slice(0, 3), pedIds);
  assert.deepEqual(r.removed, []);
  r = apply(desk, { part: 'pedestal', side: 'right', n: 2 });
  assert.deepEqual(r.removed, [pedIds[2]], 'bottom rows go');
  r = apply(desk, { part: 'pedestal', side: 'right', n: 99 });
  assert.equal(blockOf(r.patch.layout, 'pedestal', 'right').rows.length, 6, 'n is clamped to 6');

  r = apply(desk, { part: 'pedestal', side: 'right', kind: null });
  assert.deepEqual(r.patch.layout.blocks, []);
  assert.deepEqual(r.removed, pedIds);

  r = apply(desk, { part: 'pedestal', side: 'left', kind: 'door' });
  const added = blockOf(r.patch.layout, 'pedestal', 'left');
  assert.deepEqual(kindsOf(added.rows), [['door'], ['door'], ['door']]);
  assert.deepEqual(added.rows.map((row) => row.h), [1, 1, 1.3]);
  assert.match(added.id, /^b[a-z0-9]{8}$/);
  assert.deepEqual(r.removed, []);
  assert.deepEqual(r.patch.layout.blocks.map((b) => b.side), ['left', 'right'], 'part order');
  near(boxOf(partOf(r.f, 'pedestal', 'left')), [-60, -20, 0, 69, -30, 30], 'default width 40');
  assert.deepEqual(m.computeCells(r.f).filter((c) => c.part === added.id).map((c) => c.label), ['左袖・1段目', '左袖・2段目', '左袖・3段目']);
  r = apply(desk, { part: 'pedestal', side: 'left', kind: 'drawer', w: 100 });
  assert.equal(blockOf(r.patch.layout, 'pedestal', 'left').w, 54, 'w ≤ 45 % of the top');
  r = apply(desk, { part: 'pedestal', side: 'right', w: 30 });
  assert.equal(blockOf(r.patch.layout, 'pedestal', 'right').w, 30);
  assert.deepEqual(m.deskSummary(r.f).pedestal.right, { kind: 'drawer', n: 3, w: 30 });
});

test('applyDeskPart: 上棚 and サイドラック change the size as SPEC §13.3 says', () => {
  const desk = m.deepFreeze(m.createFurniture('desk'));
  // 上棚 without a rack: the old top height stays, the piece grows by 45 cm.
  let r = apply(desk, { part: 'hutch', on: true });
  assert.deepEqual([r.patch.height, r.patch.width, r.patch.depth], [117, undefined, undefined]);
  assert.deepEqual(r.patch.layout.desk, { topH: 72 });
  assert.equal(r.note, '上棚を付けたので、高さを117cmにしました');
  const hutch = blockOf(r.patch.layout, 'hutch');
  assert.deepEqual(kindsOf(hutch.rows), [['shelf', 'shelf']]);
  assert.equal('side' in hutch, false);
  near(boxOf(partOf(r.f, 'hutch')), [-60, 60, 72, 117, -30, -5]);
  assert.deepEqual(m.computeCells(r.f).filter((c) => c.partRole === 'hutch').map((c) => c.label), ['上棚・左', '上棚・右']);
  const withHutch = r.f;
  r = apply(withHutch, { part: 'hutch', on: false });
  assert.equal(r.patch.height, 72);
  assert.equal(r.patch.layout.desk, undefined, 'topH removed with the last part that needs it');
  assert.deepEqual(r.removed, idsOf(hutch.rows));
  assert.equal(r.note, '上棚を外したので、高さを72cmにしました');
  r = apply(withHutch, { part: 'hutch', n: 3, d: 30 });
  assert.deepEqual(kindsOf(blockOf(r.patch.layout, 'hutch').rows), [['shelf', 'shelf'], ['shelf', 'shelf'], ['shelf', 'shelf']]);
  assert.equal(blockOf(r.patch.layout, 'hutch').d, 30);
  assert.deepEqual(idsOf(blockOf(r.patch.layout, 'hutch').rows).slice(0, 2), idsOf(hutch.rows));
  assert.equal(r.patch.height, undefined);
  r = apply(withHutch, { part: 'hutch', d: 100 });
  assert.equal(blockOf(r.patch.layout, 'hutch').d, 50, 'd ≤ mainD − 10');

  // サイドラック: the piece grows by the rack width and is at least topH + 36 tall.
  r = apply(desk, { part: 'rack', side: 'right' });
  assert.deepEqual([r.patch.width, r.patch.height], [150, 108]);
  assert.deepEqual(r.patch.layout.desk, { topH: 72 });
  assert.equal(r.note, 'サイドラックを付けたので、幅を150cm、高さを108cmにしました');
  const rack = blockOf(r.patch.layout, 'rack', 'right');
  assert.deepEqual([rack.w, rack.rows.length], [30, 4]);
  near(boxOf(partOf(r.f, 'rack')), [45, 75, 0, 108, -30, 30]);
  near(boxOf(partOf(r.f, 'pedestal')), [5, 45, 0, 69, -30, 30], 'the pedestal moves in next to the rack');
  near([m.deskTop(r.f).y0, m.deskTop(r.f).y1], [69, 72], 'the top board stays where it was');
  const withRack = r.f;
  r = apply(withRack, { part: 'rack', side: null });
  assert.deepEqual([r.patch.width, r.patch.height, r.patch.layout.desk], [120, 72, undefined]);
  assert.deepEqual(r.removed, idsOf(rack.rows));
  assert.equal(r.note, 'サイドラックを外したので、幅を120cm、高さを72cmにしました');
  r = apply(withRack, { part: 'rack', side: 'left' });
  assert.deepEqual(idsOf(blockOf(r.patch.layout, 'rack', 'left').rows), idsOf(rack.rows), 'moving keeps ids');
  assert.deepEqual([r.patch.width, r.patch.height, r.removed], [undefined, undefined, []]);
  r = apply(withRack, { part: 'rack', w: 40 });
  assert.deepEqual([r.patch.width, blockOf(r.patch.layout, 'rack').w], [160, 40]);
  assert.equal(r.note, 'サイドラックの幅を変えたので、幅を160cmにしました');
  r = apply(withRack, { part: 'rack', n: 6 });
  assert.equal(blockOf(r.patch.layout, 'rack').rows.length, 6);
  // 上棚 next to a rack: the size stays when there is room above the top (≥ 20 cm), else height = topH + 45.
  r = apply(withRack, { part: 'hutch', on: true });
  assert.deepEqual([r.patch.height, r.patch.layout.desk], [undefined, { topH: 72 }]);
  r = apply(m.deepFreeze({ ...m.createFurniture('rackdesk'), height: 80 }), { part: 'hutch', on: true });
  assert.equal(r.patch.height, 115);
  assert.equal(r.note, '上棚を付けたので、高さを115cmにしました');
  // A rack kept: taking the hutch off keeps topH and the height.
  const both = apply(withRack, { part: 'hutch', on: true }).f;
  r = apply(both, { part: 'hutch', on: false });
  assert.deepEqual([r.patch.height, r.patch.layout.desk], [undefined, { topH: 72 }]);
  r = apply(both, { part: 'rack', side: null });
  assert.deepEqual([r.patch.width, r.patch.height, r.patch.layout.desk], [120, undefined, { topH: 72 }], 'the hutch still needs topH');
});

test('applyDeskPart: L字, ワゴン, 天板の高さ and 本体の奥行き', () => {
  const desk = m.deepFreeze(m.createFurniture('desk'));
  const pedIds = idsOf(blockOf(desk.layout, 'pedestal', 'right').rows);
  let r = apply(desk, { part: 'wing', side: 'right' });
  assert.equal(r.patch.depth, 100);
  assert.deepEqual(r.patch.layout.desk, { mainD: 60 });
  assert.deepEqual(r.removed, pedIds, 'the pedestal on the wing side goes');
  assert.equal(r.note, 'L字を付けたので、奥行きを100cmにしました');
  const wing = blockOf(r.patch.layout, 'wing');
  assert.deepEqual([wing.side, wing.rows.length], ['right', 2]);
  near(boxOf(partOf(r.f, 'wing')), [15, 60, 0, 69, -50, 50]);
  near(boxOf(partOf(r.f, 'main')), [-60, 15, 0, 69, -50, 10]);
  const withWing = r.f;
  r = apply(withWing, { part: 'wing', side: null });
  assert.deepEqual([r.patch.depth, r.patch.layout.desk], [60, undefined]);
  assert.deepEqual(r.removed, idsOf(wing.rows));
  assert.equal(r.note, 'L字を外したので、奥行きを60cmにしました');
  r = apply(withWing, { part: 'wing', side: 'left' });
  assert.deepEqual([blockOf(r.patch.layout, 'wing').side, r.removed, r.patch.depth], ['left', [], undefined]);
  r = apply(withWing, { part: 'wing', w: 300 });
  assert.equal(blockOf(r.patch.layout, 'wing').w, 60, 'w ≤ half the width');
  r = apply(withWing, { part: 'mainD', value: 70 });
  assert.deepEqual(r.patch.layout.desk, { mainD: 70 });
  r = apply(withWing, { part: 'mainD', value: 90 });
  assert.deepEqual(r.patch.layout.desk, { mainD: 80 }, 'mainD ≤ D − 20');
  r = apply(withWing, { part: 'pedestal', side: 'right', kind: 'drawer' });
  assert.deepEqual([r.patch.depth, r.removed.length, r.note], [60, 2, 'L字を外したので、奥行きを60cmにしました'], 'a pedestal on the wing side replaces the wing');

  const flat = m.deepFreeze(m.createFurniture('flatdesk'));
  r = apply(flat, { part: 'wagon', side: 'left' });
  const wagon = blockOf(r.patch.layout, 'wagon');
  assert.deepEqual([wagon.side, kindsOf(wagon.rows)], ['left', [['drawer'], ['drawer'], ['drawer']]]);
  assert.deepEqual(Object.keys(r.patch), ['layout']);
  near(boxOf(partOf(r.f, 'wagon')), [-57, -17, 0, 54.94, -16, 29]);
  const withWagon = r.f;
  r = apply(withWagon, { part: 'wagon', side: 'right' });
  assert.deepEqual([blockOf(r.patch.layout, 'wagon').side, idsOf(blockOf(r.patch.layout, 'wagon').rows), r.removed], ['right', idsOf(wagon.rows), []]);
  r = apply(withWagon, { part: 'wagon', side: null });
  assert.deepEqual(r.removed, idsOf(wagon.rows));
  r = apply(withWagon, { part: 'wagon', n: 1 });
  assert.deepEqual(m.computeCells(r.f).filter((c) => c.partRole === 'wagon').map((c) => c.label), ['ワゴン'], 'a single cell is named after its part');

  const study = m.deepFreeze(m.createFurniture('studydesk'));
  assert.deepEqual(apply(study, { part: 'topH', value: 80 }).patch.layout.desk, { topH: 80 });
  assert.deepEqual(apply(study, { part: 'topH', value: '75.25' }).patch.layout.desk, { topH: 75.3 }, 'numbers as typed, 0.1 cm');
  assert.deepEqual(apply(study, { part: 'topH', value: 200 }).patch.layout.desk, { topH: 110 }, 'topH ≤ H − 10');
  assert.deepEqual(apply(study, { part: 'topH', value: 10 }).patch.layout.desk, { topH: 30 }, 'topH ≥ 30');
  const low = apply(study, { part: 'topH', value: 80 }).f;
  near(boxOf(partOf(low, 'hutch')), [-50, 50, 80, 120, -30, -5]);
  near([m.deskTop(low).y0, m.deskTop(low).y1], [77, 80]);
});

test('applyDeskPart fits what does not fit and refuses what cannot work', () => {
  // A hutch of 20 cm cannot hold 6 rows of ≥ 3 cm: it gets as many as fit.
  const study = apply(m.deepFreeze(m.createFurniture('studydesk')), { part: 'topH', value: 100 }).f;
  let r = apply(study, { part: 'hutch', n: 6 });
  assert.equal(blockOf(r.patch.layout, 'hutch').rows.length, 4);
  // A pedestal width that leaves cells too narrow is brought back as far as needed.
  const base = m.createFurniture('desk');
  const pk = base.layout.blocks[0].id;
  const narrow = m.deepFreeze({ ...base, layout: m.withPartLayout(base.layout, pk, { rows: R('drawer', 1, 6) }) });
  assert.deepEqual(kindsOf(blockOf(narrow.layout, 'pedestal').rows), [Array(6).fill('drawer')]);
  assert.deepEqual(m.validateFurniture(narrow), []);
  r = apply(narrow, { part: 'pedestal', side: 'right', w: 20 });
  const w = blockOf(r.patch.layout, 'pedestal', 'right').w;
  assert.ok(w > 20 && w < 40, `fitted width ${w}`);
  assert.ok(m.storageCells(r.f).filter((c) => c.part === pk).every((c) => c.x1 - c.x0 >= 3));

  const refused = (f, change, message) => {
    const res = m.applyDeskPart(f, change);
    assert.deepEqual(res, { patch: null, removed: [], note: '', errors: [message] }, JSON.stringify(change));
  };
  const desk = m.deepFreeze(m.createFurniture('desk'));
  refused(m.createFurniture('bookshelf'), { part: 'hutch', on: true }, '机の部品は机でだけ使えます');
  refused(null, { part: 'hutch', on: true }, '机の部品は机でだけ使えます');
  refused(m.partFurniture(desk, 'main'), { part: 'hutch', on: true }, '机の部品は机でだけ使えます');
  refused(desk, { part: 'nope' }, '部品の指定が正しくありません');
  refused(desk, null, '部品の指定が正しくありません');
  refused(desk, { part: 'pedestal' }, '袖の左右を選んでください');
  refused(desk, { part: 'pedestal', side: 'left', kind: 'void' }, '袖の種類が正しくありません');
  refused(desk, { part: 'wagon', side: 'up' }, 'ワゴンの左右を選んでください');
  refused(desk, { part: 'rack', side: 'up' }, 'サイドラックの左右を選んでください');
  refused(desk, { part: 'wing', side: 'up' }, 'L字の左右を選んでください');
  refused(desk, { part: 'topH', value: 'x' }, '天板の高さを数字で入力してください');
  refused(desk, { part: 'mainD' }, '本体の奥行きを数字で入力してください');
  refused(m.createFurniture('flatdesk'), { part: 'center', on: false }, '引き出しや棚など、物をしまえる区画を1つ以上作ってください');
  const fixed = { ...byId['f-desk'], layout: { rows: [{ h: 1, cells: [{ id: 'a', kind: 'drawer', w: 1 }, { id: 'b', kind: 'void', w: 1 }, { id: 'c', kind: 'drawer', w: 1 }, { id: 'd', kind: 'drawer', w: 1 }] }] } };
  refused(fixed, { part: 'hutch', on: true }, DESK_FIXED);
  // A wagon with no knee space under the main part's drawers cannot be added.
  const full = partsDesk([], { rows: R('drawer', 3), width: 120 });
  assert.equal(m.applyDeskPart(full, { part: 'wagon', side: 'left' }).patch, null);
});

test('applyDeskPart converts a legacy desk first and keeps every cell id', () => {
  const legacy = frozenClone(byId['f-desk']);
  const before = m.layoutCellIds(legacy.layout);
  const r = apply(legacy, { part: 'hutch', on: true });
  assert.deepEqual(r.removed, []);
  assert.equal(r.patch.height, 117);
  const after = m.layoutCellIds(r.patch.layout);
  for (const id of before) assert.ok(after.includes(id), id);
  for (const item of ITEMS.filter((i) => i.furnitureId === 'f-desk')) assert.ok(after.includes(item.cellId), item.name);
  const ped = blockOf(r.patch.layout, 'pedestal', 'right');
  assert.deepEqual([ped.w, idsOf(ped.rows)], [38, ['dk2', 'dk3', 'dk4']]);
  const labels = Object.fromEntries(m.computeCells(r.f).map((c) => [c.id, c.label]));
  assert.deepEqual([labels.dk1, labels.dk2, labels.dk3, labels.dk4], ['センター引き出し', '袖・1段目', '袖・2段目', '袖・3段目']);
  assert.equal(m.locationLabel(r.f, 'dk1'), 'デスク › センター引き出し');
  assert.equal(m.deskSummary(r.f).mode, 'parts');
});

test('convertLegacyDesk and deskSummary', () => {
  const sampleDesk = frozenClone(byId['f-desk']);
  const conv = m.convertLegacyDesk(sampleDesk.layout, sampleDesk);
  assert.deepEqual(stripIds(conv), {
    rows: [
      { h: 0.22, cells: [{ kind: 'drawer', w: 1, label: 'センター引き出し' }] },
      { h: 0.39, cells: [{ kind: 'void', w: 1 }] },
      { h: 0.39, cells: [{ kind: 'void', w: 1 }] },
    ],
    blocks: [{
      role: 'pedestal', side: 'right', w: 38,
      rows: [
        { h: 0.22, cells: [{ kind: 'drawer', w: 1, label: '袖・1段目' }] },
        { h: 0.39, cells: [{ kind: 'drawer', w: 1, label: '袖・2段目' }] },
        { h: 0.39, cells: [{ kind: 'drawer', w: 1, label: '袖・3段目' }] },
      ],
    }],
  });
  assert.deepEqual(idsOf(conv.rows), ['dk1', 'dkv1', 'dkv2']);
  assert.match(conv.blocks[0].id, /^b[a-z0-9]{8}$/);
  assert.deepEqual(m.removedCellIds(sampleDesk.layout, conv), []);
  assert.deepEqual(m.deskSummary(sampleDesk), {
    mode: 'legacy', center: true, topH: 72, mainD: 60, pedestal: { left: null, right: { kind: 'drawer', n: 3, w: 38 } },
    hutch: null, wagon: null, rack: null, wing: null,
  });

  const grid = (rows) => ({ rows: rows.map((kinds, i) => ({ h: 1, cells: kinds.map((k, j) => ({ id: `g${i}${j}`, kind: k.replace('*', ''), w: k.endsWith('*') ? 2 : 1 })) })) });
  const f = { type: 'desk', width: 120, depth: 60, height: 72 };
  // n = 2, both columns solid: the narrower becomes the pedestal (a tie: the right one).
  let c = m.convertLegacyDesk(grid([['drawer*', 'drawer'], ['shelf*', 'drawer']]), f);
  assert.deepEqual([c.blocks[0].side, idsOf(c.blocks[0].rows), idsOf(c.rows)], ['right', ['g01', 'g11'], ['g00', 'g10']]);
  c = m.convertLegacyDesk(grid([['drawer', 'drawer*'], ['shelf', 'drawer*']]), f);
  assert.deepEqual([c.blocks[0].side, idsOf(c.blocks[0].rows)], ['left', ['g00', 'g10']]);
  c = m.convertLegacyDesk(grid([['drawer', 'drawer'], ['drawer', 'drawer']]), f);
  assert.equal(c.blocks[0].side, 'right');
  c = m.convertLegacyDesk(grid([['drawer', 'drawer'], ['drawer', 'void']]), f);
  assert.equal(c.blocks[0].side, 'left', 'only the solid column');
  assert.equal(m.convertLegacyDesk(grid([['void', 'drawer'], ['drawer', 'void']]), f), null);
  // n = 3: both outer columns.
  c = m.convertLegacyDesk(grid([['drawer', 'drawer', 'drawer'], ['shelf', 'void', 'door']]), f);
  assert.deepEqual(c.blocks.map((b) => [b.side, idsOf(b.rows)]), [['left', ['g00', 'g10']], ['right', ['g02', 'g12']]]);
  assert.deepEqual(idsOf(c.rows), ['g01', 'g11']);
  assert.equal(m.convertLegacyDesk(grid([['void', 'drawer', 'drawer']]), f), null);
  // n = 1: the main part only.
  c = m.convertLegacyDesk(grid([['drawer'], ['void']]), f);
  assert.deepEqual([c.blocks, idsOf(c.rows)], [[], ['g00', 'g10']]);
  // Not convertible: uneven rows, more than 3 columns.
  assert.equal(m.convertLegacyDesk(grid([['drawer', 'drawer'], ['void']]), f), null);
  assert.equal(m.convertLegacyDesk(grid([['drawer', 'drawer', 'drawer', 'drawer']]), f), null);
  // Already parts: just normalized.
  const study = m.createFurniture('studydesk');
  assert.deepEqual(m.convertLegacyDesk(study.layout, study), m.normalizeLayout(study.layout));
  assert.equal(m.convertLegacyDesk(null, null).blocks.length, 0, 'garbage → the default main row');

  assert.deepEqual(m.deskSummary(study), {
    mode: 'parts', center: true, topH: 72, mainD: 60, pedestal: { left: null, right: null },
    hutch: { n: 1, d: 25 }, wagon: { side: 'right', n: 3 }, rack: null, wing: null,
  });
  assert.deepEqual(m.deskSummary(m.createFurniture('ldesk')), {
    mode: 'parts', center: false, topH: 72, mainD: 60, pedestal: { left: { kind: 'shelf', n: 2, w: 35 }, right: null },
    hutch: null, wagon: null, rack: null, wing: { side: 'right', w: 45 },
  });
  assert.deepEqual(m.deskSummary(m.createFurniture('rackdesk')).rack, { side: 'right', n: 4, w: 30 });
  assert.equal(m.deskSummary(m.createFurniture('rackdesk')).topH, 70);
  assert.deepEqual(m.deskSummary(m.createFurniture('desk2')).pedestal, { left: { kind: 'drawer', n: 3, w: 40 }, right: { kind: 'drawer', n: 3, w: 40 } });
  const mixed = apply(m.createFurniture('desk'), { part: 'pedestal', side: 'right', n: 4 }).f;
  const mixedLayout = m.withPartLayout(mixed.layout, mixed.layout.blocks[0].id, { rows: [...mixed.layout.blocks[0].rows.slice(0, 3), { h: 1, cells: [{ id: 'zz', kind: 'door', w: 1 }] }] });
  assert.equal(m.deskSummary({ ...mixed, layout: mixedLayout }).pedestal.right.kind, 'mixed');
  assert.deepEqual(m.deskSummary({ ...byId['f-desk'], layout: grid([['drawer', 'void', 'void', 'drawer']]) }), {
    mode: 'fixed', center: false, topH: 72, mainD: 60, pedestal: { left: null, right: null }, hutch: null, wagon: null, rack: null, wing: null,
  });
  assert.equal(m.deskSummary(m.createFurniture('bookshelf')), null);
  assert.equal(m.deskSummary(null), null);
  assert.equal(m.deskSummary(m.partFurniture(study, 'main')), null);
});

// ---------------------------------------------------------------------------- layout helpers

test('normalizeLayout repairs desk parts and dedupes ids across parts', () => {
  const raw = frozenClone({
    note: 'kept',
    rows: [{ h: 1, cells: [{ id: 'a', kind: 'drawer', w: 1 }, { id: 'dup', kind: 'void', w: 1 }] }],
    desk: { topH: '80', mainD: 'x', junk: null, extra: 5 },
    blocks: [
      { id: 'h1', role: 'hutch', side: 'left', d: 1000, rows: [{ h: 1, cells: [{ id: 'dup', kind: 'shelf', w: 1 }] }] },
      { id: 'p1', role: 'pedestal', side: 'right', w: -3, rows: [] },
      { id: 'p2', role: 'pedestal', side: 'right', rows: [{ cells: [{ id: 'z', kind: 'drawer' }] }] },
      { id: 'x', role: 'shelfie', rows: [] },
      { id: 'w', role: 'wagon', side: 'up', rows: [] },
      null, 'str', [],
      { id: 'main', role: 'rack', side: 'left', w: '25', rows: [{ h: 1, cells: [{ id: 'a', kind: 'shelf', w: 1 }, { id: 'r2', kind: 'rocket', w: 'x' }] }] },
    ],
  });
  const out = m.normalizeLayout(raw);
  assert.equal(out.note, 'kept');
  assert.deepEqual(idsOf(out.rows), ['a', 'dup'], 'the main part keeps its ids');
  assert.deepEqual(out.desk, { topH: 80, extra: 5 });
  assert.deepEqual(out.blocks.map((b) => b.role), ['pedestal', 'rack', 'hutch'], 'unknown roles, bad sides and a second block of a slot dropped; part order');
  const [ped, rack, hutch] = out.blocks;
  assert.equal(ped.id, 'p1');
  assert.equal('w' in ped, false, 'a bad size is dropped');
  assert.deepEqual(kindsOf(ped.rows), [['drawer']], 'an empty part gets one row of its kind');
  assert.match(rack.id, /^b[a-z0-9]{8}$/, '"main" is not a block id');
  assert.equal(rack.w, 25);
  assert.notEqual(rack.rows[0].cells[0].id, 'a', 'an id used by an earlier part is re-minted');
  assert.deepEqual([rack.rows[0].cells[1].id, rack.rows[0].cells[1].kind, rack.rows[0].cells[1].w], ['r2', 'shelf', 1]);
  assert.equal(hutch.id, 'h1');
  assert.equal('side' in hutch, false);
  assert.equal(hutch.d, 600, 'sizes clamped');
  assert.notEqual(hutch.rows[0].cells[0].id, 'dup');
  const ids = m.layoutCellIds(out);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(m.normalizeLayout(out), out, 'idempotent');
  assert.deepEqual(m.validateFurniture({ name: '机', type: 'desk', width: 150, depth: 60, height: 120, layout: out }), []);

  assert.equal('blocks' in m.normalizeLayout({ rows: [], blocks: 'x' }), false);
  assert.equal('blocks' in m.normalizeLayout({ rows: [] }), false, 'a legacy layout stays without blocks');
  assert.equal('desk' in m.normalizeLayout({ desk: {} }), false);
  assert.equal('desk' in m.normalizeLayout({ desk: 'x' }), false);
  assert.deepEqual(m.normalizeLayout({ blocks: [] }).blocks, []);
});

test('layoutCellIds, removedCellIds and cloneLayoutWithNewIds cover every part', () => {
  const study = m.deepFreeze(m.createFurniture('studydesk'));
  const ids = m.layoutCellIds(study.layout);
  const wagon = blockOf(study.layout, 'wagon'), hutch = blockOf(study.layout, 'hutch');
  assert.deepEqual(ids, [...idsOf(study.layout.rows), ...idsOf(wagon.rows), ...idsOf(hutch.rows)]);
  const clone = m.cloneLayoutWithNewIds(study.layout);
  const cloneIds = m.layoutCellIds(clone);
  assert.equal(cloneIds.length, ids.length);
  assert.equal(new Set([...ids, ...cloneIds]).size, 2 * ids.length, 'all cell ids fresh');
  assert.ok(clone.blocks.every((b, i) => /^b[a-z0-9]{8}$/.test(b.id) && b.id !== study.layout.blocks[i].id), 'block ids fresh');
  assert.deepEqual(stripIds(clone), stripIds(m.normalizeLayout(study.layout)), 'same structure, labels and sizes');
  assert.deepEqual(m.removedCellIds(study.layout, clone), ids);
  const noHutch = { ...study.layout, blocks: [wagon] };
  assert.deepEqual(m.removedCellIds(study.layout, noHutch), idsOf(hutch.rows));
  assert.deepEqual(m.removedCellIds(noHutch, study.layout), []);
  // The row helpers edit the main part and keep blocks and desk; new ids avoid every part.
  for (const next of [m.setRowCount(study.layout, 4), m.insertRow(study.layout, 0, { kind: 'drawer', cols: 2 }), m.setRowColumns(study.layout, 1, 3), m.removeRow(study.layout, 0)]) {
    assert.deepEqual(next.blocks, study.layout.blocks);
    assert.deepEqual(next.desk, study.layout.desk);
    const all = m.layoutCellIds(next);
    assert.equal(new Set(all).size, all.length);
  }
});

test('partLayout, withPartLayout and partFurniture (the 段と仕切り editor on one part)', () => {
  const study = m.deepFreeze(m.createFurniture('studydesk'));
  const parts = m.furnitureParts(study);
  const cells = m.computeCells(study);
  assert.deepEqual(m.partLayout(study.layout, 'main'), { rows: m.normalizeLayout(study.layout).rows });
  assert.deepEqual(m.partLayout(study.layout), { rows: m.normalizeLayout(study.layout).rows });
  assert.equal(m.partLayout(study.layout, 'nope'), null);
  for (const p of parts) {
    const view = m.partFurniture(study, p.key);
    assert.deepEqual(
      [view.id, view.type, view.name, view.color, view.partKey, view.partName, view.partRole, view.partSide ?? null],
      [study.id, 'studydesk', '学習机', study.color, p.key, p.name, p.role, p.side]);
    near([view.width, view.depth, view.height], [p.x1 - p.x0, p.z1 - p.z0, p.y1 - p.y0], p.role);
    assert.deepEqual(view.frame, p.m);
    assert.deepEqual(m.frameMetrics(view), p.m, 'an explicit frame wins');
    assert.equal(m.isPartsDesk(view), false);
    assert.deepEqual(m.validateFurniture(view), [], p.role);
    const vc = m.computeCells(view);
    const rc = cells.filter((c) => c.part === p.key);
    assert.deepEqual(vc.map((c) => [c.id, c.label, c.part, c.partRole]), rc.map((c) => [c.id, c.label, c.part, c.partRole]), p.role);
    const cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2;
    vc.forEach((c, i) => near([c.x0 + cx, c.x1 + cx, c.y0 + p.y0, c.y1 + p.y0, c.z0 + cz, c.z1 + cz], boxOf(rc[i]), `${p.role} ${c.label}`));
    assert.deepEqual(m.withPartLayout(study.layout, p.key, m.partLayout(study.layout, p.key)), m.normalizeLayout(study.layout), 'round trip');
  }
  assert.equal(m.partFurniture(study, 'nope'), null);
  assert.equal(m.partFurniture(null), null);

  // The editor works on the view and writes back.
  const hutch = parts.find((p) => p.role === 'hutch');
  const hutchView = m.partFurniture(study, hutch.key);
  const edited = m.setRowCount(hutchView.layout, 2);
  const layout = m.withPartLayout(study.layout, hutch.key, edited);
  assert.equal(blockOf(layout, 'hutch').rows.length, 2);
  assert.deepEqual(idsOf(blockOf(layout, 'hutch').rows).slice(0, 2), idsOf(blockOf(study.layout, 'hutch').rows));
  assert.deepEqual(layout.rows, study.layout.rows);
  assert.deepEqual(blockOf(layout, 'wagon'), blockOf(study.layout, 'wagon'));
  assert.deepEqual(m.validateFurniture({ ...study, layout }), []);
  // An id another part already uses is re-minted; an empty part gets one row of its kind.
  const mainId = study.layout.rows[0].cells[0].id;
  const clash = m.withPartLayout(study.layout, hutch.key, { rows: [{ h: 1, cells: [{ id: mainId, kind: 'shelf', w: 1 }] }] });
  assert.notEqual(blockOf(clash, 'hutch').rows[0].cells[0].id, mainId);
  assert.equal(clash.rows[0].cells[0].id, mainId);
  const emptied = m.withPartLayout(study.layout, blockOf(study.layout, 'wagon').id, { rows: [] });
  assert.deepEqual(kindsOf(blockOf(emptied, 'wagon').rows), [['drawer']]);
  const main = m.withPartLayout(study.layout, 'main', { rows: [{ h: 1, cells: [{ id: 'm', kind: 'void', w: 1 }] }] });
  assert.deepEqual(idsOf(main.rows), ['m']);
  assert.deepEqual(main.blocks, study.layout.blocks);
  assert.deepEqual(m.withPartLayout(study.layout, 'nope', { rows: [] }), m.normalizeLayout(study.layout));

  // Any other piece has one part, the whole piece.
  const shelf = m.createFurniture('bookshelf');
  const view = m.partFurniture(shelf, 'main');
  assert.deepEqual([view.width, view.depth, view.height, view.partName], [80, 30, 180, '']);
  assert.deepEqual(m.computeCells(view).map((c) => c.id), m.computeCells(shelf).map((c) => c.id));
  m.computeCells(view).forEach((c, i) => near(boxOf(c), boxOf(m.computeCells(shelf)[i])));
});

test('validateFurniture checks every part of a desk', () => {
  const desk = m.createFurniture('desk');
  const ped = desk.layout.blocks[0];
  const withBlocks = (blocks, extra = {}) => ({ ...desk, layout: { ...desk.layout, blocks, ...extra } });
  const errorsOf = (f) => m.validateFurniture(f);
  assert.deepEqual(errorsOf(desk), []);
  const dupId = { ...ped, rows: [{ h: 1, cells: [{ id: desk.layout.rows[0].cells[0].id, kind: 'drawer', w: 1 }] }] };
  assert.ok(errorsOf(withBlocks([dupId])).includes('区画のIDが正しくありません'), 'ids unique across parts');
  const nine = Array.from({ length: 9 }, (_, i) => ({ id: `b${i}`, role: 'hutch', rows: R('shelf') }));
  assert.ok(errorsOf(withBlocks(nine)).includes('部品は8つまでにしてください'));
  assert.ok(errorsOf(withBlocks(nine)).includes('同じ部品が2つあります'));
  assert.ok(errorsOf(withBlocks([{ ...ped, role: 'rocket' }])).includes('部品の種類が正しくありません'));
  assert.ok(errorsOf(withBlocks([null])).includes('部品の種類が正しくありません'));
  assert.ok(errorsOf(withBlocks([{ ...ped, side: 'up' }])).includes('部品の左右の指定が正しくありません'));
  assert.ok(errorsOf(withBlocks([{ id: 'h', role: 'hutch', side: 'left', rows: R('shelf') }])).includes('部品の左右の指定が正しくありません'));
  assert.ok(errorsOf(withBlocks([{ ...ped, id: 'main' }])).includes('部品のIDが正しくありません'));
  assert.ok(errorsOf(withBlocks([{ ...ped, w: -4 }])).includes('部品の大きさの値が正しくありません'));
  assert.ok(errorsOf(withBlocks([{ ...ped, rows: [] }])).includes('段のない部品があります'));
  assert.ok(errorsOf(withBlocks([ped], { desk: { topH: 'x' } })).includes('天板の高さや本体の奥行きの値が正しくありません'));
  // Storage may live in any part; none at all is an error.
  const voidMain = { ...desk, layout: { ...desk.layout, rows: [{ h: 1, cells: [{ id: 'v', kind: 'void', w: 1 }] }] } };
  assert.deepEqual(errorsOf(voidMain), []);
  assert.ok(errorsOf({ ...voidMain, layout: { ...voidMain.layout, blocks: [] } }).includes('引き出しや棚など、物をしまえる区画を1つ以上作ってください'));
  // Tiny cells in a part.
  const tiny = withBlocks([{ id: 'p', role: 'pedestal', side: 'left', w: 20, rows: R('drawer', 1, 6) }]);
  assert.ok(errorsOf(tiny).includes('区画が小さすぎます。段や区画を減らすか、家具を大きくしてください'));
  // A legacy desk is checked as before.
  assert.deepEqual(errorsOf(byId['f-desk']), []);
});

// --------------------------------------------------------------------------------- マイ家具

test('templates: round trip, fresh ids, repair (SPEC §13.4)', () => {
  const study = m.createFurniture('studydesk');
  const placed = frozenClone({
    ...study, id: 'f1', roomId: 'r1', x: 10, y: 20, z: 5, rotation: 90, restsOn: 'f0', restsIn: 'c0', sample: true, createdAt: 1, updatedAt: 2,
  });
  const t = m.templateFromFurniture(placed);
  for (const k of ['id', 'roomId', 'x', 'y', 'z', 'rotation', 'restsOn', 'restsIn', 'sample', 'createdAt', 'updatedAt']) assert.equal(k in t, false, k);
  assert.deepEqual([t.name, t.type, t.width, t.depth, t.height, t.color], ['学習机', 'studydesk', 100, 60, 120, study.color]);
  assert.deepEqual(t.layout, m.normalizeLayout(study.layout), 'the layout keeps its ids');
  assert.deepEqual(JSON.parse(JSON.stringify(t)), t, 'plain data');
  const legacy = m.templateFromFurniture(frozenClone(byId['f-desk']));
  assert.deepEqual(legacy.layout, m.normalizeLayout(byId['f-desk'].layout));
  assert.equal('blocks' in legacy.layout, false, 'a legacy desk stays legacy');

  const g = m.furnitureFromTemplate(t);
  assert.deepEqual([g.roomId, g.x, g.z, g.rotation, g.name, g.type, g.width, g.depth, g.height, g.color],
    [null, 0, 0, 0, '学習机', 'studydesk', 100, 60, 120, study.color]);
  assert.equal(g.id, undefined);
  assert.deepEqual(m.validateFurniture(g), []);
  const tIds = m.layoutCellIds(t.layout), gIds = m.layoutCellIds(g.layout);
  assert.equal(new Set([...tIds, ...gIds]).size, tIds.length + gIds.length, 'fresh cell ids');
  assert.deepEqual(stripIds(g.layout), stripIds(t.layout));
  const h = m.furnitureFromTemplate(t, { roomId: 'r2', x: 30, name: '机2' });
  assert.deepEqual([h.roomId, h.x, h.name], ['r2', 30, '机2']);
  // Templates as stored are repaired.
  const stored = m.normalizeRecord('templates', { name: 5, type: 'nope', width: 'x', depth: -3, height: '1e9', color: 'red', layout: 'junk', roomId: 'r', createdAt: 'x' });
  assert.deepEqual([stored.name, stored.type, stored.width, stored.depth, stored.height, stored.color, stored.createdAt, stored.updatedAt],
    ['5', 'custom', 60, 5, 600, '#c8a27c', 0, 0]);
  assert.equal('x' in stored, false, 'no position is added');
  const fromJunk = m.furnitureFromTemplate({ name: '  ', type: 'nope' });
  assert.deepEqual([fromJunk.name, fromJunk.type, fromJunk.roomId], ['家具', 'custom', null]);
  assert.deepEqual(m.validateFurniture(fromJunk), []);
  assert.deepEqual(m.validateFurniture(m.furnitureFromTemplate(null)), []);
  const empty = m.templateFromFurniture(null);
  assert.deepEqual(Object.keys(empty), ['layout']);
  assert.deepEqual(kindsOf(empty.layout.rows), [['shelf']]);
});

test('desk part helpers never throw on malformed data', () => {
  const garbage = [
    null, undefined, 0, 'x', [], {}, { layout: null }, { type: 'desk' }, { type: 'desk', layout: { blocks: 'x' } },
    { type: 'desk', width: 'a', layout: { rows: 'x', blocks: [null, 1, { role: 'hutch', rows: 'x' }, { role: 'wagon', side: 'left', w: 'q', rows: [{ cells: [null, { kind: 'zz' }] }] }] } },
    { type: 'desk', width: -1, depth: 0, height: NaN, layout: { rows: [], blocks: [{ role: 'rack', side: 'right', w: 1e9, rows: [] }, { role: 'wing', side: 'left', w: -3 }], desk: { topH: 'x', mainD: Infinity } } },
    { type: 'desk', width: 5, depth: 5, height: 5, layout: { rows: [{ cells: [{ id: 'a' }] }], blocks: ['hutch', 'rack:left', 'rack:right', 'wing:right', 'pedestal:left', 'pedestal:right', 'wagon:left', 'wagon:right'].map((s) => ({ role: s.split(':')[0], side: s.split(':')[1] })), desk: { topH: 1, mainD: 1 } } },
    { type: 'desk', frame: 'x', layout: { blocks: [] } }, { type: 'desk', frame: { side: -1, top: 'x' }, partKey: 5, layout: { rows: [{ cells: [{}] }] } },
  ];
  for (const g of garbage) {
    const f = typeof g === 'object' && g ? frozenClone(g) : g;
    const label = JSON.stringify(g) ?? String(g);
    assert.doesNotThrow(() => {
      m.furnitureParts(f); m.deskTop(f); m.deskSummary(f); m.computeCells(f); m.storageCells(f); m.frameMetrics(f);
      m.partFurniture(f, 'main'); m.partFurniture(f, 'block-0'); m.isPartsDesk(f); m.validateFurniture(f);
      m.kindsFor(f); m.styleOf(f); m.templateFromFurniture(f); m.furnitureFromTemplate(f); m.normalizeRecord('templates', f);
      m.applyDeskPart(f, { part: 'hutch', on: true }); m.applyDeskPart(f, { part: 'wing', side: 'left' });
      m.convertLegacyDesk(f?.layout, f); m.searchPresets(f);
      const layout = f?.layout ?? f;
      m.normalizeLayout(layout); m.layoutCellIds(layout); m.cloneLayoutWithNewIds(layout); m.removedCellIds(layout, null);
      m.partLayout(layout, 'main'); m.withPartLayout(layout, 'main', f);
    }, label);
    for (const p of m.furnitureParts(f)) assert.ok([p.x0, p.x1, p.y0, p.y1, p.z0, p.z1].every(Number.isFinite), label);
  }
});

// ------------------------------------------------------------------- review fixes (SPEC §13.3)

// Two boxes share a volume (touching faces do not count).
const overlapping = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > EPS && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > EPS
  && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > EPS;
// No two parts share a volume; the wagon stands in the main part's knee space.
function partsApart(f, label) {
  const parts = m.furnitureParts(f);
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      if (parts[i].role === 'main' && parts[j].role === 'wagon') continue;
      assert.ok(!overlapping(parts[i], parts[j]), `${label}: ${parts[i].name} / ${parts[j].name}`);
    }
  }
}

test('L字: the wing keeps its boards and ≤ 50 cm of storage however deep the desk is', () => {
  for (const D of [50, 60, 100, 110, 120, 150]) {
    const f = m.deepFreeze({ ...m.createFurniture('ldesk'), depth: D });
    const wing = partOf(f, 'wing');
    near([wing.m.left, wing.m.right, wing.m.bottom, wing.m.divider], [1.8, 1.8, 3, 1.8], `D ${D}: boards not thinned by the back`);
    close(wing.m.back, Math.max(0.6, D - 50), `D ${D}: back = max(.6, D − 50)`);
    const cells = m.computeCells(f).filter((c) => c.partRole === 'wing');
    for (const c of cells) close(c.depth, Math.min(50, D - 0.6), `D ${D}: storage depth`);
    // The 段と仕切り view of the wing has the very same cells.
    const view = m.partFurniture(f, wing.key);
    assert.deepEqual(m.frameMetrics(view), wing.m);
    m.computeCells(view).forEach((c, i) => close(c.depth, cells[i].depth, `D ${D}: view depth`));
    checkNesting(f, `ldesk D ${D}`);
  }
  // 両袖デスク + L字 makes the desk 110 cm deep.
  const r = apply(m.deepFreeze(m.createFurniture('desk2')), { part: 'wing', side: 'right' });
  assert.equal(r.f.depth, 110);
  const wing = partOf(r.f, 'wing');
  near([wing.m.side, wing.m.bottom, wing.m.divider, wing.m.back], [1.8, 3, 1.8, 60]);
  assert.deepEqual(m.computeCells(r.f).filter((c) => c.partRole === 'wing').map((c) => c.depth), [50, 50]);
});

test('センター引き出し: only a drawer row counts, so off and on undo each other and off twice takes nothing more', () => {
  // 段と仕切り put a shelf row under the centre drawer.
  const desk = m.createFurniture('desk');
  const view = m.partFurniture(desk, 'main');
  const f = m.deepFreeze({ ...desk, layout: m.withPartLayout(desk.layout, 'main', m.insertRow(view.layout, 1, { kind: 'shelf', cols: 1, h: 0.15 })) });
  assert.deepEqual(kindsOf(f.layout.rows), [['drawer'], ['shelf'], ['void']]);
  const [centerId, shelfId] = idsOf(f.layout.rows);
  const off = apply(f, { part: 'center', on: false });
  assert.deepEqual(off.removed, [centerId]);
  assert.deepEqual(kindsOf(off.patch.layout.rows), [['shelf'], ['void']]);
  assert.equal(m.deskSummary(off.f).center, false, 'the shelf that moved up is no centre drawer');
  const twice = apply(off.f, { part: 'center', on: false });
  assert.deepEqual([twice.removed, twice.patch.layout], [[], off.f.layout], 'off again keeps the shelf');
  const on = apply(off.f, { part: 'center', on: true });
  assert.deepEqual(kindsOf(on.patch.layout.rows), [['drawer'], ['shelf'], ['void']]);
  assert.deepEqual([on.patch.layout.rows[0].cells[0].label, on.patch.layout.rows[1].cells[0].id], ['センター引き出し', shelfId]);
  assert.equal(m.deskSummary(on.f).center, true);
  // What counts as one: storage in the top row, labelled センター引き出し or all drawers.
  const centerOf = (cells) => m.deskSummary(partsDesk([], { rows: [{ h: 0.2, cells }, { h: 0.8, cells: [{ id: `t${++tid}`, kind: 'void', w: 1 }] }] })).center;
  const cell = (kind, label) => ({ id: `t${++tid}`, kind, w: 1, ...(label ? { label } : {}) });
  assert.equal(centerOf([cell('drawer', '文房具')]), true, 'a relabelled drawer');
  assert.equal(centerOf([cell('drawer'), cell('drawer')]), true, 'two drawers side by side');
  assert.equal(centerOf([cell('shelf', 'センター引き出し')]), true, 'labelled, whatever its kind');
  assert.equal(centerOf([cell('door')]), false);
  assert.equal(centerOf([cell('drawer'), cell('shelf')]), false);
  assert.equal(centerOf([cell('void', 'センター引き出し')]), false, 'no storage');
});

test('the 3 cm minimum allows for rounding: a part change keeps the size asked for, every time', () => {
  // The main part's four shelves are exactly 3 cm; with a 20.3 cm rack they come out a hair under in floating point.
  const ped = (id, side, w) => ({ id, role: 'pedestal', side, w, rows: [{ h: 1, cells: [{ id: `${id}1`, kind: 'drawer', w: 1 }] }] });
  const f = m.deepFreeze({
    id: 'f', name: '机', type: 'desk', color: '#d4b48c', width: 100, depth: 60, height: 72,
    layout: { rows: [{ h: 1, cells: ['a', 'b', 'c', 'd'].map((id) => ({ id, kind: 'shelf', w: 1 })) }], blocks: [ped('pl', 'left', 37), ped('pr', 'right', 45)] },
  });
  assert.deepEqual(m.validateFurniture(f), []);
  const r = apply(f, { part: 'rack', side: 'right', w: 20.3 });
  assert.deepEqual([blockOf(r.patch.layout, 'rack').w, r.patch.width], [20.3, 120.3], 'not fitted down to 19');
  const shelves = m.computeCells(r.f).filter((c) => c.part === 'main');
  assert.ok(shelves.some((c) => c.x1 - c.x0 < 3) && shelves.every((c) => Math.abs(c.x1 - c.x0 - 3) < 1e-9), 'noise only');
  const again = apply(r.f, { part: 'rack', side: 'right', w: 20.3 });
  assert.deepEqual([blockOf(again.patch.layout, 'rack').w, again.patch.width], [20.3, undefined], 'the same request changes nothing');
  // A view and its piece agree: a 5-row 上棚 of exactly 3 cm shelves on a 88 × 60 × 96 学習机.
  const study = m.createFurniture('studydesk');
  const hk = blockOf(study.layout, 'hutch').id;
  const s = m.deepFreeze({ ...study, id: 's', width: 88, depth: 60, height: 96, layout: m.withPartLayout(study.layout, hk, m.setRowCount(m.partLayout(study.layout, hk), 5)) });
  const hutchView = m.partFurniture(s, hk);
  for (const c of m.computeCells(hutchView)) close(c.y1 - c.y0, 3, 'view shelf');
  assert.deepEqual([m.validateFurniture(s), m.validateFurniture(hutchView)], [[], []]);
  // A real shortfall is still refused.
  assert.ok(m.validateFurniture({ ...s, height: 95.9 }).includes('区画が小さすぎます。段や区画を減らすか、家具を大きくしてください'));
});

test('a legacy grid whose parts would have a compartment under 3 cm stays legacy (fixed)', () => {
  // The pedestal's plinth and dividers differ from the grid's: a 3.1 cm grid row would become 2.9 cm.
  const v1 = (height) => m.deepFreeze({
    id: 'v', type: 'desk', name: 'デスク', color: '#d4b48c', width: 120, depth: 60, height,
    layout: { rows: V1_DESK_ROWS.map((r, i) => ({ h: r.h, cells: r.kinds.map((kind, j) => ({ id: `v${i}${j}`, kind, w: r.w[j], ...(r.labels[j] ? { label: r.labels[j] } : {}) })) })) },
  });
  const low = v1(28);
  assert.deepEqual(m.validateFurniture(low), []);
  assert.equal(m.convertLegacyDesk(low.layout, low), null);
  assert.equal(m.deskSummary(low).mode, 'fixed');
  for (const change of [{ part: 'hutch', on: true }, { part: 'center', on: true }, { part: 'wagon', side: 'left' }]) {
    assert.deepEqual(m.applyDeskPart(low, change).errors, [DESK_FIXED], JSON.stringify(change));
  }
  // A little taller, the same grid converts and part changes work.
  const tall = v1(30);
  assert.equal(m.deskSummary(tall).mode, 'legacy');
  const r = apply(tall, { part: 'hutch', on: true });
  assert.deepEqual(r.removed, []);
  // The reviewers' grid: 2 columns, a door row of 3.2 cm in the grid.
  const grid = (rows) => ({ rows: rows.map(([h, ...cells], i) => ({ h, cells: cells.map(([kind, w], j) => ({ id: `L${i}${j}`, kind, w })) })) });
  const f = m.deepFreeze({
    id: 'd', type: 'desk', name: 'デスク', color: '#d4b48c', width: 120, depth: 70, height: 60,
    layout: grid([[0.39, ['drawer', 1], ['drawer', 1]], [0.16, ['drawer', 1.5], ['door', 2]], [1, ['drawer', 1], ['shelf', 2]], [1, ['void', 1.5], ['shelf', 1.5]]]),
  });
  assert.deepEqual(m.validateFurniture(f), []);
  assert.equal(m.deskSummary(f).mode, 'fixed');
  assert.equal(m.deskSummary({ ...f, height: 64 }).mode, 'legacy');
  // The sample desk still converts.
  assert.equal(m.deskSummary(byId['f-desk']).mode, 'legacy');
});

test('a part view is part-local: it validates on its own and gets the labels computeCells gives', () => {
  // 天板下 that is only knee space (L字デスク, ラック付きデスク): the storage is in the other parts.
  for (const key of ['ldesk', 'rackdesk']) {
    const f = m.deepFreeze({ id: 'f', ...m.createFurniture(key) });
    const v = m.partFurniture(f, 'main');
    assert.deepEqual(m.validateFurniture(v), [], `${key} 天板下`);
    for (const next of [m.setRowHeight(v.layout, 0, 2), m.insertRow(v.layout, 1, { kind: 'void' }), m.setCellLabel(v.layout, v.layout.rows[0].cells[0].id, 'あし元')]) {
      assert.deepEqual(m.validateFurniture({ ...v, layout: next }), [], `${key} edit on the view`);
      assert.deepEqual(m.validateFurniture({ ...f, layout: m.withPartLayout(f.layout, 'main', next) }), [], `${key} written back`);
    }
  }
  // The piece's own rules stay with the piece: ≥ 1 storage cell over all parts, its size range.
  const flat = m.deepFreeze({ id: 'f', ...m.createFurniture('flatdesk') });
  const fv = m.partFurniture(flat, 'main');
  const emptied = m.setCellKind(fv.layout, fv.layout.rows[0].cells[0].id, 'void');
  assert.deepEqual(m.validateFurniture({ ...fv, layout: emptied }), []);
  assert.ok(m.validateFurniture({ ...flat, layout: m.withPartLayout(flat.layout, 'main', emptied) }).includes('引き出しや棚など、物をしまえる区画を1つ以上作ってください'));
  const narrow = m.deepFreeze({ id: 'd', ...m.createFurniture('desk2'), width: 45 });
  const nv = m.partFurniture(narrow, 'main');
  assert.ok(nv.width < 5);
  assert.deepEqual([m.validateFurniture(narrow), m.validateFurniture(nv)], [[], []]);
  // Rows, cells, ids and the 3 cm minimum are still checked on a view.
  assert.ok(m.validateFurniture({ ...fv, layout: { rows: [] } }).includes('段を1つ以上作ってください'));
  assert.ok(m.validateFurniture({ ...fv, layout: { rows: [{ h: 1, cells: [{ id: 'a', kind: 'shelf', w: 1 }, { id: 'a', kind: 'shelf', w: 1 }] }] } }).includes('区画のIDが正しくありません'));
  const pk = blockOf(narrow.layout, 'pedestal', 'left').id;
  assert.ok(m.validateFurniture({ ...m.partFurniture(narrow, pk), layout: { rows: R('drawer', 1, 6) } }).includes('区画が小さすぎます。段や区画を減らすか、家具を大きくしてください'));
  assert.ok(m.validateFurniture({ ...fv, width: -1 }).includes('幅を数字で入力してください'));
  // The automatic label the editor shows for a view's cell is the label computeCells gives it (天板下 has no prefix).
  const study = m.createFurniture('studydesk');
  for (const p of m.furnitureParts(study)) {
    const view = m.partFurniture(study, p.key);
    const own = new Map(view.layout.rows.flatMap((r) => r.cells).map((c) => [c.id, c.label]));
    for (const c of m.computeCells(view).filter((x) => !own.get(x.id))) {
      assert.equal(m.defaultCellLabel(c.row, c.rowCount, c.col, c.colCount, c.kind, view.partName), c.label, `${p.name} ${c.label}`);
    }
  }
  assert.equal(m.defaultCellLabel(1, 2, 0, 1, 'void', '天板下'), '2段目');
  assert.equal(m.defaultCellLabel(0, 1, 0, 1, 'void', '天板下'), 'なし');
});

test('stored-only part combinations do not overlap: two wagons, a pedestal on the wing side', () => {
  // Two wagons in a knee space too narrow for both at full width share it, 1 cm apart.
  const wagons = () => [{ id: 'gl', role: 'wagon', side: 'left', rows: R('drawer', 3) }, { id: 'gr', role: 'wagon', side: 'right', rows: R('drawer', 3) }];
  const two = partsDesk(wagons(), { width: 80 });
  assert.deepEqual(m.validateFurniture(two), []);
  checkNesting(two, 'two wagons');
  partsApart(two, 'two wagons');
  const main = partOf(two, 'main');
  const [gl, gr] = m.furnitureParts(two).filter((p) => p.role === 'wagon');
  near([gl.x0, gr.x1, gr.x0 - gl.x1], [main.x0 + main.m.left + 1, main.x1 - main.m.right - 1, 1]);
  close(gl.x1 - gl.x0, gr.x1 - gr.x0, 'the same share each');
  // With room for both they keep their widths; one wagon is placed as before.
  const wide = m.furnitureParts(partsDesk(wagons(), { width: 160 })).filter((p) => p.role === 'wagon');
  near(wide.map((p) => p.x1 - p.x0), [40, 40]);
  near(boxOf(partOf(apply(m.deepFreeze(m.createFurniture('flatdesk')), { part: 'wagon', side: 'left' }).f, 'wagon')), [-57, -17, 0, 54.94, -16, 29]);
  // A pedestal on the wing's side stands inward of the wing; the main part starts after both (both sides).
  for (const side of ['left', 'right']) {
    const f = partsDesk([{ id: 'p', role: 'pedestal', side, rows: R('drawer', 3) }, { id: 'w', role: 'wing', side, rows: R('shelf', 2) }], { width: 140, depth: 100, desk: { mainD: 60 } });
    assert.deepEqual(m.validateFurniture(f), [], side);
    checkNesting(f, side);
    partsApart(f, side);
    const sign = side === 'left' ? -1 : 1;
    const ped = partOf(f, 'pedestal'), wing = partOf(f, 'wing'), mid = partOf(f, 'main');
    near(side === 'left' ? [wing.x0, ped.x0, mid.x0] : [wing.x1, ped.x1, mid.x1], [70 * sign, (70 - 45) * sign, (70 - 45 - 40) * sign], side);
  }
});

test('a sided part stored without a side is no part anywhere (drawn, listed and normalized alike)', () => {
  for (const role of ['wing', 'wagon', 'pedestal', 'rack']) {
    const f = partsDesk([{ id: 'bN', role, side: null, rows: [{ h: 1, cells: [{ id: 'X', kind: 'drawer', w: 1 }] }] }], { width: 140, depth: 100, height: 110, desk: { topH: 72, mainD: 60 } });
    assert.deepEqual(m.furnitureParts(f).map((p) => p.role), ['main'], role);
    assert.equal(m.findCell(f, 'X'), null, role);
    assert.equal(m.layoutCellIds(f.layout).includes('X'), false, role);
    assert.equal(m.isOrphan({ furnitureId: f.id, cellId: 'X' }, [f]), true, role);
    assert.deepEqual(m.normalizeLayout(f.layout).blocks, [], role);
    assert.ok(m.validateFurniture(f).includes('部品の左右の指定が正しくありません'), role);
    // Unrelated edits report nothing as removed.
    assert.deepEqual(m.applyDeskPart(f, { part: 'center', on: true }).removed, [], role);
    assert.deepEqual(m.removedCellIds(f.layout, m.setRowHeight(f.layout, 0, 0.2)), [], role);
    assert.deepEqual(m.removedCellIds(f.layout, m.withPartLayout(f.layout, 'main', m.partLayout(f.layout, 'main'))), [], role);
  }
  // A side-less wing before a left one: the left one, on screen and once normalized.
  const both = partsDesk([{ id: 'n', role: 'wing', side: null, rows: R('shelf') }, { id: 'l', role: 'wing', side: 'left', rows: R('shelf') }], { depth: 100, desk: { mainD: 60 } });
  assert.deepEqual(m.furnitureParts(both).filter((p) => p.role === 'wing').map((p) => [p.key, p.side]), [['l', 'left']]);
  assert.deepEqual(m.normalizeLayout(both.layout).blocks.map((b) => b.id), ['l']);
});

test('part keys name the same block in furnitureParts, partLayout and withPartLayout (ids duplicated or missing)', () => {
  // Two blocks share an id: the first in part order keeps it, as normalizeLayout keeps it as the block id.
  const dup = m.deepFreeze({
    id: 'f1', type: 'desk', name: '机', color: '#d4b48c', width: 140, depth: 70, height: 110,
    layout: {
      rows: [{ h: 1, cells: [{ id: 'm1', kind: 'drawer', w: 1 }] }], desk: { topH: 72 },
      blocks: [
        { id: 'bSame', role: 'rack', side: 'right', rows: [{ h: 1, cells: [{ id: 'R1', kind: 'shelf', w: 1 }] }] },
        { id: 'bSame', role: 'pedestal', side: 'left', rows: [{ h: 1, cells: [{ id: 'P1', kind: 'drawer', w: 1 }] }, { h: 1, cells: [{ id: 'P2', kind: 'drawer', w: 1 }] }] },
      ],
    },
  });
  const parts = m.furnitureParts(dup);
  assert.deepEqual(parts.map((p) => [p.key, p.name]), [['main', '天板下'], ['bSame', '左袖'], ['block-0', '右ラック']]);
  assert.equal(blockOf(m.normalizeLayout(dup.layout), 'pedestal', 'left').id, 'bSame');
  const cells = m.computeCells(dup);
  for (const p of parts) {
    const view = m.partFurniture(dup, p.key);
    assert.deepEqual(m.computeCells(view).map((c) => [c.id, c.label]), cells.filter((c) => c.part === p.key).map((c) => [c.id, c.label]), p.name);
    assert.deepEqual(idsOf(m.partLayout(dup.layout, p.key).rows), idsOf(p.rows), p.name);
  }
  // An edit made on one part is written back to that part.
  const shrunk = m.withPartLayout(dup.layout, 'bSame', m.removeRow(m.partFurniture(dup, 'bSame').layout, 1));
  assert.deepEqual(m.removedCellIds(dup.layout, shrunk), ['P2']);
  assert.deepEqual(idsOf(blockOf(shrunk, 'rack').rows), ['R1']);
  const grown = m.withPartLayout(dup.layout, 'block-0', m.setRowCount(m.partFurniture(dup, 'block-0').layout, 3));
  assert.deepEqual([blockOf(grown, 'rack').rows.length, blockOf(grown, 'pedestal').rows.length], [3, 2]);
  assert.deepEqual(m.removedCellIds(dup.layout, grown), []);
  // Blocks stored without ids: the placeholder key still reaches the block, the edit is not lost.
  const desk = m.createFurniture('desk');
  const noIds = m.deepFreeze({ ...desk, layout: { ...desk.layout, blocks: desk.layout.blocks.map(({ id, ...b }) => b) } });
  assert.deepEqual(m.furnitureParts(noIds).map((p) => p.key), ['main', 'block-0']);
  assert.deepEqual(idsOf(m.partLayout(noIds.layout, 'block-0').rows), idsOf(desk.layout.blocks[0].rows));
  const five = m.withPartLayout(noIds.layout, 'block-0', m.setRowCount(m.partFurniture(noIds, 'block-0').layout, 5));
  assert.equal(blockOf(five, 'pedestal', 'right').rows.length, 5);
  assert.deepEqual(idsOf(blockOf(five, 'pedestal').rows).slice(0, 3), idsOf(desk.layout.blocks[0].rows));
  assert.deepEqual(m.validateFurniture({ ...noIds, layout: five }), []);
  assert.equal(m.partLayout(noIds.layout, 'block-1'), null);
});

test('applyDeskPart keeps working with layout values JSON cannot copy', () => {
  const desk = m.createFurniture('desk');
  const loop = {};
  loop.self = loop;
  const f = m.deepFreeze({ ...desk, layout: { ...desk.layout, meta: loop } });
  const r = m.applyDeskPart(f, { part: 'center', on: false });
  assert.ok(r.patch, String(r.errors));
  assert.equal(r.patch.layout.meta, loop, 'kept as it is');
  assert.deepEqual(r.removed, [desk.layout.rows[0].cells[0].id]);
  const flat = m.createFurniture('flatdesk');
  const big = m.deepFreeze({ ...flat, layout: { ...flat.layout, rows: [{ ...flat.layout.rows[0], cells: [{ ...flat.layout.rows[0].cells[0], big: 10n }] }, flat.layout.rows[1]] } });
  for (const change of [{ part: 'wagon', side: 'left' }, { part: 'hutch', on: true }, { part: 'pedestal', side: 'right', kind: 'drawer' }]) {
    const res = m.applyDeskPart(big, change);
    assert.ok(res.patch, JSON.stringify(change));
    assert.equal(res.patch.layout.rows[0].cells[0].big, 10n);
  }
});

test('a stray view field on a stored piece or template is ignored and dropped', () => {
  const desk = m.deepFreeze({ ...m.createFurniture('desk'), id: 'f1' });
  const ped = desk.layout.blocks[0].rows[0].cells[0].id;
  const VIEW = { frame: { side: 10 }, partKey: 'main', partName: '天板下', partRole: 'main', partSide: null };
  // A `frame` without a view's partKey changes nothing, even before the record is repaired.
  assert.deepEqual(m.computeCells({ ...desk, frame: {} }), m.computeCells(desk));
  assert.deepEqual(m.deskSummary({ ...desk, frame: {} }), m.deskSummary(desk));
  const chest = frozenClone(byId['f-chest']);
  assert.deepEqual(m.computeCells({ ...chest, frame: { side: 10 } }).map(({ part, partRole, ...rest }) => rest), v1.computeCells(chest), 'v1 geometry');
  // Stored records and templates lose the view fields.
  for (const [collection, data] of [['furniture', { ...desk, ...VIEW }], ['templates', { ...m.templateFromFurniture(desk), ...VIEW }]]) {
    const rec = m.normalizeRecord(collection, data);
    for (const k of Object.keys(VIEW)) assert.equal(k in rec, false, `${collection} ${k}`);
    assert.deepEqual(m.computeCells(rec), m.computeCells(desk), collection);
  }
  const rec = m.normalizeRecord('furniture', { ...desk, ...VIEW });
  assert.equal(m.isOrphan({ furnitureId: 'f1', cellId: ped }, [rec]), false);
  assert.equal(m.deskSummary(rec).mode, 'parts');
  const t = m.templateFromFurniture(m.partFurniture(desk, desk.layout.blocks[0].id));
  for (const k of Object.keys(VIEW)) assert.equal(k in t, false, `template ${k}`);
  assert.equal(m.furnitureFromTemplate({ ...m.templateFromFurniture(desk), ...VIEW }).frame, undefined);
});

test('pedestal: the kind deskSummary shows (mixed, void) keeps the kinds for a 段数 or 幅 change', () => {
  const desk = { id: 'd', ...m.createFurniture('desk') };
  const k = desk.layout.blocks[0].id;
  const v = m.partFurniture(desk, k);
  const mixed = m.deepFreeze({ ...desk, layout: m.withPartLayout(desk.layout, k, m.setCellKind(v.layout, v.layout.rows[1].cells[0].id, 'shelf')) });
  assert.deepEqual(m.deskSummary(mixed).pedestal.right, { kind: 'mixed', n: 3, w: 40 });
  let r = apply(mixed, { part: 'pedestal', side: 'right', kind: 'mixed', n: 4 });
  assert.deepEqual(kindsOf(blockOf(r.patch.layout, 'pedestal').rows), [['drawer'], ['shelf'], ['drawer'], ['drawer']]);
  r = apply(mixed, { part: 'pedestal', side: 'right', kind: 'mixed', w: 35 });
  assert.deepEqual([kindsOf(blockOf(r.patch.layout, 'pedestal').rows), blockOf(r.patch.layout, 'pedestal').w], [[['drawer'], ['shelf'], ['drawer']], 35]);
  r = apply(mixed, { part: 'pedestal', side: 'right', n: 2 });
  assert.deepEqual(kindsOf(blockOf(r.patch.layout, 'pedestal').rows), [['drawer'], ['shelf']], 'kind left out keeps the kinds');
  const empty = m.deepFreeze({ ...desk, layout: m.withPartLayout(desk.layout, k, { rows: v.layout.rows.map((row) => ({ ...row, cells: row.cells.map((c) => ({ ...c, kind: 'void' })) })) }) });
  assert.deepEqual(m.deskSummary(empty).pedestal.right, { kind: 'void', n: 3, w: 40 });
  r = apply(empty, { part: 'pedestal', side: 'right', kind: 'void', n: 2 });
  assert.deepEqual(kindsOf(blockOf(r.patch.layout, 'pedestal').rows), [['void'], ['void']]);
  // A kind sets every cell as before; 'mixed' or 'void' that the pedestal does not show is still refused.
  r = apply(mixed, { part: 'pedestal', side: 'right', kind: 'door', n: 3 });
  assert.deepEqual(kindsOf(blockOf(r.patch.layout, 'pedestal').rows), [['door'], ['door'], ['door']]);
  for (const change of [{ part: 'pedestal', side: 'right', kind: 'void' }, { part: 'pedestal', side: 'left', kind: 'mixed' }, { part: 'pedestal', side: 'left', kind: 'void' }]) {
    assert.deepEqual(m.applyDeskPart(mixed, change).errors, ['袖の種類が正しくありません'], JSON.stringify(change));
  }
});

test('random part changes on the desk presets and the sample desk keep every invariant', () => {
  const rnd = mulberry(1031);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const randomChange = () => pick([
    () => ({ part: 'center', on: pick([true, false]) }),
    () => ({ part: 'pedestal', side: pick(['left', 'right']), kind: pick(['drawer', 'shelf', 'door', null, undefined, 'mixed']), n: pick([undefined, 1, 3, 6]), w: pick([undefined, 20, 35, 80]) }),
    () => ({ part: 'hutch', on: pick([true, false, undefined]), n: pick([undefined, 1, 2, 6]), d: pick([undefined, 15, 40]) }),
    () => ({ part: 'wagon', side: pick(['left', 'right', null]), n: pick([undefined, 2, 5]) }),
    () => ({ part: 'rack', side: pick(['left', 'right', null, undefined]), n: pick([undefined, 2, 6]), w: pick([undefined, 15, 20.3, 45]) }),
    () => ({ part: 'wing', side: pick(['left', 'right', null]), w: pick([undefined, 30, 80]) }),
    () => ({ part: 'topH', value: pick([40, 72, 90, 200]) }),
    () => ({ part: 'mainD', value: pick([35, 60, 90]) }),
  ])();
  const starts = [...['flatdesk', 'desk', 'desk2', 'studydesk', 'ldesk', 'rackdesk'].map((k) => m.createFurniture(k)), byId['f-desk']];
  let applied = 0;
  for (let s = 0; s < 80; s++) {
    let f = m.deepFreeze({ ...structuredClone(pick(starts)), id: 'f-r' });
    for (let k = 0; k < 8; k++) {
      const change = randomChange();
      const label = `${s}/${k} ${JSON.stringify(change)}`;
      const res = m.applyDeskPart(f, change);
      if (!res.patch) {
        assert.ok(res.errors.length && !res.removed.length, label);
        continue;
      }
      applied += 1;
      const next = m.deepFreeze({ ...f, ...res.patch });
      assert.deepEqual(m.validateFurniture(next), [], label);
      assert.deepEqual(res.removed, m.removedCellIds(f.layout, next.layout), label);
      const { parts } = checkNesting(next, label);
      partsApart(next, label);
      for (const p of parts) {
        if (p.role === 'wing') assert.ok(p.z1 - p.z0 - p.m.back <= 50 + EPS, `${label}: wing storage ≤ 50 cm`);
        assert.deepEqual(m.validateFurniture(m.partFurniture(next, p.key)), [], `${label}: ${p.name} view`);
        assert.deepEqual(idsOf(m.partLayout(next.layout, p.key).rows), idsOf(p.rows), `${label}: ${p.name} key`);
      }
      // The same change again changes nothing (センター引き出し off may find a second drawer row under the first,
      // and a 段数 lowered to fit may fit once the new rows copy the others).
      const lowered = change.n != null && parts.some((p) => p.role === change.part && p.rows.length < change.n);
      if (!(change.part === 'center' && !change.on) && !lowered) {
        const again = m.applyDeskPart(next, change);
        assert.ok(again.patch, `${label}: again ${again.errors}`);
        assert.deepEqual([again.patch.layout, again.patch.width, again.patch.depth, again.patch.height], [next.layout, undefined, undefined, undefined], `${label}: again`);
      }
      f = next;
    }
  }
  assert.ok(applied > 300, `only ${applied} changes applied`);
});

test('applyDeskPart mirror: every sided part changes side, ids and sizes stay, twice is the original', () => {
  for (const key of ['desk', 'desk2', 'studydesk', 'ldesk', 'rackdesk']) {
    const f = m.deepFreeze({ id: 'f', ...m.createFurniture(key) });
    const r = apply(f, { part: 'mirror' });
    assert.deepEqual(Object.keys(r.patch), ['layout'], `${key}: no size change`);
    assert.deepEqual(r.removed, [], `${key}: nothing removed`);
    assert.deepEqual(m.layoutCellIds(r.patch.layout).sort(), m.layoutCellIds(f.layout).sort(), `${key}: same ids`);
    const flip = { left: 'right', right: 'left' };
    for (const b of f.layout.blocks) {
      const moved = r.patch.layout.blocks.find((x) => x.id === b.id);
      assert.equal(moved.side, b.side ? flip[b.side] : b.side, `${key}: ${b.role} side`);
    }
    for (const p of m.furnitureParts(f)) {
      const q = m.furnitureParts(r.f).find((x) => x.key === p.key);
      close(q.x0, -p.x1, `${key}: ${p.role} mirrored x0`);
      close(q.x1, -p.x0, `${key}: ${p.role} mirrored x1`);
    }
    checkNesting(r.f, `${key} mirrored`);
    const back = apply(r.f, { part: 'mirror' });
    assert.deepEqual(back.patch.layout.blocks.map((b) => [b.id, b.side]).sort(), f.layout.blocks.map((b) => [b.id, b.side]).sort(), `${key}: twice`);
  }
  const flat = m.deepFreeze(m.createFurniture('flatdesk'));
  assert.deepEqual(apply(flat, { part: 'mirror' }).removed, [], 'a desk without sided parts is unchanged');
});

test('furniture on top: a desk holds boxes only while its top is one flat board at its full height', () => {
  const room = { id: 'r', name: '部屋', width: 400, depth: 400, height: 240 };
  const desk = (key) => ({ id: 'd', roomId: 'r', x: 0, z: 0, rotation: 0, ...m.createFurniture(key) });
  const box = { id: 'b', roomId: 'r', x: 0, z: 0, rotation: 0, restsOn: 'd', ...m.createFurniture('lidbox') };
  for (const key of ['flatdesk', 'desk', 'desk2']) {
    const d = desk(key);
    assert.equal(m.canHold(d, room), true, key);
    assert.equal(m.placementProblem({ ...box, restsOn: null }, d, room, [d]), null, key);
    assert.equal(m.supportOf(box, [d, box]), d, `${key}: the box rests on it`);
  }
  const sample = byId['f-desk'];
  assert.equal(m.canHold({ ...sample, roomId: 'r' }, room), true, 'the legacy desk grid holds boxes as before');
  for (const key of ['studydesk', 'ldesk', 'rackdesk']) {
    const d = desk(key);
    assert.equal(m.canHold(d, room), false, key);
    assert.match(m.placementProblem({ ...box, restsOn: null }, d, room, [d]), /上棚・サイドラック・L字があるため/, key);
    assert.equal(m.supportOf(box, [d, box]), null, `${key}: a box stored on it stands on the floor`);
  }
  const flat = desk('desk');
  const withHutch = { ...flat, ...m.applyDeskPart(flat, { part: 'hutch', on: true }).patch };
  assert.equal(m.canHold(withHutch, room), false, 'adding a 上棚 takes the flat top away');
  const withWagon = { ...flat, ...m.applyDeskPart(flat, { part: 'wagon', side: 'left' }).patch };
  assert.equal(m.canHold(withWagon, room), true, 'a wagon stays under the top');
});

test('furniture on top: a スチールラック holds nothing (its top shelf is far below its height)', () => {
  const room = { id: 'r', name: '部屋', width: 400, depth: 400, height: 240 };
  const rack = { ...m.createFurniture('steelrack'), id: 'k', roomId: 'r', x: 0, z: 0 };
  const box = { ...m.createFurniture('lidbox'), id: 'b', roomId: 'r', x: 0, z: 0 };
  // The scene draws the open top row as the space on the top shelf, at that row's y0 (the posts end just above it).
  const top = m.computeCells(rack).find((c) => c.row === 0);
  assert.ok(top.kind === 'shelf' && rack.height - top.y0 > 30, `top shelf at ${top.y0} cm, height ${rack.height} cm`);
  assert.equal(m.holdsOnTop('steelrack'), false);
  assert.equal(m.canHold(rack, room), false, 'no この上に置く, no 置き場所 entry, no drop target while dragging');
  assert.equal(m.canHold(rack, { ...room, height: 400 }), false, 'whatever the headroom');
  assert.equal(m.placementProblem(box, rack, room, [rack, box]), '「スチールラック」の上には置けません。');
  assert.equal(m.placementProblem(box, rack, { ...room, height: 200 }, [rack, box]), '「スチールラック」の上には置けません。',
    'the reason, not a ceiling worked out from its overall height');
});
